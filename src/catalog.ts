import { invoke } from "@tauri-apps/api/core";
import { avoidsArtist } from "./taste";

export const isFree = () => localStorage.getItem("spblocked") === "1";
export const setFree = (on: boolean) => localStorage.setItem("spblocked", on ? "1" : "0");

export const ytOnly = () => localStorage.getItem("ytonly") === "1";
export const setYtOnly = (on: boolean) => (on ? localStorage.setItem("ytonly", "1") : localStorage.removeItem("ytonly"));

type Store = { liked: any[]; albums: any[]; artists: any[]; playlists: any[]; recent: any[]; heard: any[] };
const EMPTY: Store = { liked: [], albums: [], artists: [], playlists: [], recent: [], heard: [] };
const FRANCE = "1109890291";
const read = (): Store => { try { return { ...EMPTY, ...JSON.parse(localStorage.getItem("free") ?? "{}") }; } catch { return { ...EMPTY }; } };
const write = (s: Store) => localStorage.setItem("free", JSON.stringify(s));
export const hasHistory = () => read().heard.length > 0;

const dz = (path: string) => invoke<any>("catalog_get", { path });
const pics = (o: any, k: "cover" | "picture") =>
  ([["small", 56], ["medium", 250], ["big", 500], ["xl", 1000]] as const).filter(([s]) => o?.[`${k}_${s}`]).map(([s, width]) => ({ url: o[`${k}_${s}`], width }));
const person = (a: any) => ({ id: String(a.id), uri: `spotify:artist:${a.id}`, name: a.name });
const artist = (a: any) => ({ ...person(a), type: "artist", images: pics(a, "picture"), genres: [], followers: { total: a.nb_fan ?? 0 } });
const album = (a: any, by?: any[]) => ({
  id: String(a.id),
  uri: `spotify:album:${a.id}`,
  type: "album",
  name: a.title,
  images: pics(a, "cover"),
  artists: by ?? (a.contributors?.length ? a.contributors : a.artist ? [a.artist] : []).map(person),
  release_date: a.release_date,
  album_type: !a.record_type || a.record_type === "album" ? "album" : "single",
  total_tracks: a.nb_tracks,
});
const track = (t: any, on?: any) => {
  const by = (t.contributors?.length ? t.contributors : [t.artist]).map(person);
  return {
    id: String(t.id),
    uri: `spotify:track:${t.id}`,
    type: "track",
    name: t.title,
    artists: by,
    album: on ?? album(t.album ?? {}, by.slice(0, 1)),
    duration_ms: t.duration * 1000,
    explicit: !!t.explicit_lyrics,
  };
};
const playlist = (p: any) => ({
  id: String(p.id),
  uri: `spotify:playlist:${p.id}`,
  type: "playlist",
  name: p.title,
  images: pics(p, "picture"),
  owner: { id: "deezer", display_name: p.user?.name ?? p.creator?.name ?? "Deezer" },
  description: p.description ?? "",
});
const own = (p: any) => ({ id: p.id, uri: p.uri, type: "playlist", name: p.name, images: p.tracks[0]?.album.images ?? [], owner: { id: "local", display_name: "Toi" }, description: "" });
const unique = <T extends { uri: string }>(l: T[]) => [...new Map(l.map((x) => [x.uri, x])).values()];
const ranked = (l: any[]) => {
  const n = new Map<string, { x: any; n: number }>();
  for (const x of l) { const c = n.get(x.uri); if (c) c.n++; else n.set(x.uri, { x, n: 1 }); }
  return [...n.values()].sort((a, b) => b.n - a.n).map((c) => c.x);
};
const slimTrack = (t: any) => ({ id: t.id, uri: t.uri, name: t.name, artists: t.artists, album: { id: t.album.id, uri: t.album.uri, name: t.album.name, images: t.album.images, artists: t.album.artists }, duration_ms: t.duration_ms, explicit: t.explicit });

export function remember(t: any) {
  if (!isFree() || !t.uri.startsWith("spotify:track:")) return;
  const s = read();
  s.heard = [slimTrack(t), ...s.heard].slice(0, 200);
  write(s);
}
const chart = async () => ((await dz(`/playlist/${FRANCE}/tracks?limit=100`)).data as any[]).map((t) => track(t));
const favourites = (s: Store) => ranked([...s.heard, ...s.liked].map((t) => t.artists[0])).filter((a) => !avoidsArtist(a.id));
export const relatedTo = async (id: string): Promise<string[]> => (isFree() ? ((await dz(`/artist/${id}/related?limit=8`)).data as any[]).map((a) => String(a.id)) : []);
const zip = <T,>(lists: T[][]) => Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.map((l) => l[i])).flat().filter(Boolean);
export const popularPlaylists = async () => ((await dz("/chart/0/playlists?limit=12")).data as any[]).map(playlist);
export type Blend = { tracks: any[]; faces: { id: string; name: string; images: any[] }[] };
export async function blend(id: string, turn: number): Promise<Blend> {
  const near = ((await dz(`/artist/${id}/related?limit=12`)).data as any[]).filter((a) => !avoidsArtist(String(a.id)));
  const second = near[turn % Math.max(1, Math.min(6, near.length))];
  const lists = await Promise.all([id, second?.id].filter(Boolean).map((x) => dz(`/artist/${x}/radio?limit=50&day=${turn}`).then((r) => r.data as any[])));
  const all = lists.flat();
  const faces = [...new Map(all.map((t) => [String(t.artist.id), { id: String(t.artist.id), name: t.artist.name, images: pics(t.artist, "picture") }])).values()];
  return { tracks: all.map((t) => track(t)), faces };
}
export const topSongs = async (id: string) => ((await dz(`/artist/${id}/top?limit=60`)).data as any[]).map((t) => track(t));

async function byGenre(genre: string, offset: number) {
  const found = ((await dz(`/search/playlist?q=${encodeURIComponent(genre)}&limit=15`)).data as any[]).filter((p) => p.nb_tracks >= 20);
  if (!found.length) return [];
  const step = offset / 10, p = found[step % found.length];
  const all = ((await dz(`/playlist/${p.id}/tracks?limit=100`)).data as any[]).map((t) => track(t));
  return all.slice((step * 7) % Math.max(1, all.length - 19)).slice(0, 20);
}
async function search(q: URLSearchParams) {
  const text = q.get("q") ?? "", limit = q.get("limit") ?? "10", offset = +(q.get("offset") ?? 0);
  const genre = text.match(/genre:"([^"]+)"/)?.[1];
  if (genre) return { tracks: { items: await byGenre(genre, offset) } };
  const kinds = (q.get("type") ?? "track").split(","), out: any = {};
  const at = `q=${encodeURIComponent(text)}&limit=${limit}&index=${offset}`;
  await Promise.all(kinds.map(async (k) => {
    const items = (await dz(k === "track" ? `/search?${at}` : `/search/${k}?${at}`)).data as any[];
    const once = k === "track" ? [...new Map([...items].reverse().map((x) => [`${x.title}|${x.artist.id}`.toLowerCase(), x])).values()].reverse() : items;
    out[k + "s"] = { items: once.map((x) => (k === "track" ? track(x) : k === "album" ? album(x) : k === "artist" ? artist(x) : playlist(x))) };
  }));
  return out;
}

export async function freeGet(path: string): Promise<any> {
  const [p, qs] = path.split("?"), q = new URLSearchParams(qs);
  const limit = +(q.get("limit") ?? 20), offset = +(q.get("offset") ?? 0), s = read();
  const page = (l: any[]) => ({ total: l.length, items: l.slice(offset, offset + limit) });
  if (p === "/me") return { id: "local", display_name: "Toi", product: "free" };
  if (p === "/me/tracks") return page(s.liked.map((t) => ({ track: t, added_at: t.added_at })));
  if (p === "/me/albums") return page(s.albums.map((a) => ({ album: a })));
  if (p === "/me/playlists") return page(s.playlists.map(own));
  if (p === "/me/following") return { artists: { items: s.artists } };
  if (p === "/me/player/recently-played") return { items: [...s.heard, ...s.recent].slice(0, limit).map((t) => ({ track: t })) };
  if (p === "/me/player/queue") return { queue: [] };
  if (p === "/me/top/tracks") {
    const close = await Promise.all(favourites(s).slice(0, 4).map((a) => topSongs(a.id).catch(() => [])));
    return page(unique([...ranked(s.heard), ...zip(close), ...await chart()]));
  }
  if (p === "/me/top/artists") {
    const mine = unique([...favourites(s), ...s.artists]);
    const close = await Promise.all(mine.slice(0, 4).map((a) => dz(`/artist/${a.id}/related?limit=6`).then((r) => r.data.map(artist), () => [])));
    const picked = unique([...mine.slice(0, 6), ...zip(close), ...ranked((await chart()).map((t) => t.artists[0]))]).slice(0, limit);
    return { items: await Promise.all(picked.map((a) => (a.images?.length ? a : dz(`/artist/${a.id}`).then(artist)))) };
  }
  if (p === "/me/library/contains") return (q.get("uris") ?? "").split(",").map((u) => [...s.liked, ...s.albums, ...s.artists].some((x) => x.uri === u));
  if (p === "/search") return search(q);
  const [, kind, id, sub] = p.split("/");
  if (!/^(\d+|local-\d+)$/.test(id ?? "")) throw "Les liens Spotify ne s'ouvrent qu'avec un compte autorisé. Cherche le titre par son nom.";
  if (kind === "tracks") return track(await dz(`/track/${id}`));
  if (kind === "artists") {
    if (!sub) return artist(await dz(`/artist/${id}`));
    const [who, list] = await Promise.all([dz(`/artist/${id}`), dz(`/artist/${id}/albums?limit=100`)]);
    const all = (list.data as any[]).map((a) => album(a, [person(who)])).sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? ""));
    return { items: q.get("include_groups") === "album" ? all.filter((a) => a.album_type === "album") : all.slice(0, 40) };
  }
  if (kind === "albums") {
    if (sub) return { total: 0, items: [] };
    const [a, l] = await Promise.all([dz(`/album/${id}`), dz(`/album/${id}/tracks?limit=300`)]);
    const base = album(a);
    const items = (l.data as any[]).map((t) => track(t, base));
    return { ...base, copyrights: a.label ? [{ type: "C", text: a.label }] : [], tracks: { total: items.length, items } };
  }
  if (kind === "playlists") {
    const mine = s.playlists.find((x) => x.id === id);
    if (mine) return sub ? page(mine.tracks.map((t: any) => ({ item: t, added_at: t.added_at }))) : own(mine);
    if (!sub) return playlist(await dz(`/playlist/${id}`));
    const r = await dz(`/playlist/${id}/tracks?limit=${limit}&index=${offset}`);
    return { total: r.total ?? r.data.length, items: r.data.map((t: any) => ({ item: track(t), added_at: t.time_add ? new Date(t.time_add * 1000).toISOString() : undefined })) };
  }
  throw "404: " + p;
}

export async function freeSend(method: string, path: string, body?: any): Promise<any> {
  const [p, qs] = path.split("?");
  const added_at = new Date().toISOString();
  if (p === "/me/library") {
    for (const uri of (new URLSearchParams(qs).get("uris") ?? "").split(",")) {
      const [, kind, id] = uri.split(":");
      const key = kind === "track" ? "liked" : kind === "album" ? "albums" : "artists";
      const item = method === "DELETE" ? null : await freeGet(`/${kind}s/${id}`);
      const s = read();
      s[key] = s[key].filter((x) => x.uri !== uri);
      if (item) {
        const { tracks, copyrights, ...rest } = item;
        s[key].unshift(kind === "track" ? { ...slimTrack(item), added_at } : rest);
      }
      write(s);
    }
    return null;
  }
  if (method === "POST" && p === "/me/playlists") {
    const s = read(), id = "local-" + Date.now();
    const made = { id, uri: `spotify:playlist:${id}`, name: body.name, tracks: [] };
    s.playlists.unshift(made);
    write(s);
    return own(made);
  }
  const m = p.match(/^\/playlists\/([^/]+)\/items$/);
  if (method === "POST" && m) {
    const add = await Promise.all((body.uris as string[]).map((u) => freeGet(`/tracks/${u.split(":")[2]}`)));
    const s = read(), to = s.playlists.find((x) => x.id === m[1]);
    if (!to) throw "Cette playlist n'est pas modifiable.";
    to.tracks.push(...add.map((t) => ({ ...slimTrack(t), added_at })));
    write(s);
    return null;
  }
  throw "Action indisponible sans compte Spotify autorisé.";
}

const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const cleanTitle = (s: string) => s.replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/\s+(feat|ft)\.?\s.*$/i, "").trim() || s;
const NOBODY = ["Fichier local", "Fichier ajouté", ""];
export function namesOf(t: { uri: string; name: string; artists: { name: string }[] }): { title: string; artist: string } {
  const who = t.artists[0]?.name ?? "", loose = NOBODY.includes(who) || t.uri.startsWith("youtube:");
  const [a, b] = loose && t.name.includes(" - ") ? t.name.split(/ - (.*)/s) : ["", t.name];
  return { title: cleanTitle(b), artist: a ? a.split(/\s+(?:x|&|feat\.?|ft\.?)\s+/i)[0].trim() : NOBODY.includes(who) ? "" : who };
}
export const needsCover = (t: any) => t.uri.startsWith("youtube:") || !t.album?.images?.length;
export async function findCover(t: any): Promise<{ url: string; width: number }[]> {
  const { title, artist: who } = namesOf(t);
  if (!title) return [];
  const list = (await dz(`/search?q=${encodeURIComponent(`${who} ${title}`.trim())}&limit=8`)).data as any[];
  const want = flat(title), by = flat(who);
  const hit = list.find((x) => {
    const name = flat(x.title), owner = flat(x.artist?.name ?? "");
    if (!name.includes(want) && !want.includes(name)) return false;
    return by ? owner.includes(by) || by.includes(owner) : Math.abs(x.duration * 1000 - t.duration_ms) < 4000;
  });
  return hit ? pics(hit.album, "cover") : [];
}
export const coverQuery = (t: any) => ({ queryKey: ["cover", t.uri], queryFn: () => findCover(t), staleTime: Infinity, gcTime: Infinity, retry: false });
