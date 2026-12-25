import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { get, getAllPages, qc, readCache, send, writeCache } from "./api";
import { isFree, topSongs } from "./catalog";
import * as P from "./player";
import type { Track } from "./player";

export type Route =
  | { k: "home" }
  | { k: "search" }
  | { k: "liked" }
  | { k: "settings" }
  | { k: "local" }
  | { k: "mix"; id: string }
  | { k: "mood"; id: string }
  | { k: "playlist"; id: string }
  | { k: "album"; id: string }
  | { k: "artist"; id: string };

export type SpotifyLink = { k: "track" | "album" | "artist" | "playlist"; id: string };
export function parseSpotifyLink(text: string): SpotifyLink | null {
  const m = text.trim().match(/^(?:https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?|spotify:)(track|album|artist|playlist)[/:]([A-Za-z0-9]{22})(?:[?#/].*)?$/);
  return m ? { k: m[1] as SpotifyLink["k"], id: m[2] } : null;
}

export const Nav = createContext<(r: Route) => void>(() => {});
export const useGo = () => useContext(Nav);

export const idOf = (x: { id?: string; uri?: string }) => x.id ?? x.uri?.split(":")[2] ?? "";
export const artistsOf = (t: { artists?: { name: string }[] }) => (t.artists ?? []).map((a) => a.name).join(", ");

export function useCachedQuery<T>(key: string, fn: () => Promise<T>) {
  return useQuery({
    queryKey: [key],
    queryFn: async () => {
      const d = await fn();
      writeCache(key, d);
      return d;
    },
    initialData: () => readCache<T>(key),
    initialDataUpdatedAt: 0,
  });
}

export async function loadPlaylist(id: string) {
  const meta = await get(`/playlists/${id}?fields=name,images,owner(id,display_name),description,uri,snapshot_id`, 60);
  const items = await getAllPages(`/playlists/${id}/items`, 1000, 100, meta.snapshot_id);
  const tracks: Track[] = items
    .filter((i: any) => (i.item ?? i.track)?.uri && (i.item ?? i.track).type !== "episode")
    .map((i: any) => ({ ...(i.item ?? i.track), added_at: i.added_at }));
  return { meta, tracks };
}

export async function loadAlbum(id: string) {
  const a = await get(`/albums/${id}`, 30 * 86_400);
  const album = { name: a.name, uri: a.uri, id: a.id, images: a.images };
  let items: any[] = a.tracks.items;
  if (a.tracks.total > items.length) items = await getAllPages(`/albums/${id}/tracks`, 500, 50);
  return { meta: a, tracks: items.map((t: any) => ({ ...t, album })) as Track[] };
}

const kv = new Promise<IDBDatabase>((ok, ko) => {
  const r = indexedDB.open("rustify-cache", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});
kv.catch(() => {});
type SavedLiked = { list: Track[]; dropped: number };
const readLiked = () => kv.then((d) => new Promise<SavedLiked | undefined>((ok) => {
  const r = d.transaction("kv").objectStore("kv").get("liked");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ok(undefined);
})).catch(() => undefined);
let dropped = 0;
const saveLiked = (list: Track[]) => kv.then((d) => { d.transaction("kv", "readwrite").objectStore("kv").put({ list, dropped }, "liked"); }).catch(() => {});
export const forgetLiked = () => kv.then((d) => new Promise<void>((ok) => {
  const t = d.transaction("kv", "readwrite");
  t.objectStore("kv").clear();
  t.oncomplete = t.onerror = () => ok();
})).catch(() => {});

const slim = (i: any): Track | null => {
  const t = i.track ?? i.item;
  return t?.uri ? { uri: t.uri, id: t.id, name: t.name, artists: t.artists.map((a: any) => ({ id: a.id, uri: a.uri, name: a.name })), album: { id: t.album.id, uri: t.album.uri, name: t.album.name, images: t.album.images }, duration_ms: t.duration_ms, explicit: t.explicit, added_at: i.added_at } : null;
};
const LIKED_MAX = 2000;
export async function loadLiked(): Promise<Track[]> {
  const saved = await readLiked();
  let first: any;
  try { first = await get("/me/tracks?limit=50&offset=0", 120); }
  catch (e) { if (saved) return saved.list; throw e; }
  const page = (first.items as any[]).map(slim);
  const total = Math.min(first.total, LIKED_MAX);
  if (saved) {
    const head = page.filter((t): t is Track => !!t);
    const at = new Map(saved.list.map((t, i) => [t.uri, i]));
    const k = head.findIndex((t) => at.has(t.uri));
    const merged = k < 0 ? null : [...head.slice(0, k), ...saved.list.slice(at.get(head[k].uri)!)];
    const same = merged && head.every((t, i) => merged[i]?.uri === t.uri) && merged.length + saved.dropped === total;
    if (same) {
      dropped = saved.dropped;
      if (k > 0) saveLiked(merged);
      return merged;
    }
  }
  const all = [...page];
  for (let o = 50; o < total; o += 200) {
    const part = await Promise.all([0, 50, 100, 150].map((d) => o + d).filter((x) => x < total).map((x) => get(`/me/tracks?limit=50&offset=${x}`, 120)));
    part.forEach((p) => all.push(...p.items.map(slim)));
  }
  const list = all.filter((t): t is Track => !!t);
  dropped = total - list.length;
  saveLiked(list);
  return list;
}
export const likedQuery = { queryKey: ["liked"], queryFn: loadLiked, staleTime: 10 * 60_000 };
export const useLiked = () => useQuery(likedQuery);

export const loadArtistAlbums = (id: string) =>
  get(`/artists/${id}/albums?include_groups=album,single&limit=10`, 86_400).then((r) => r.items as any[]);
export const loadDiscography = (id: string, name: string) =>
  loadArtistAlbums(id).catch(async (e) => {
    if (!String(e).startsWith("429")) throw e;
    const r = await get(`/search?q=${encodeURIComponent(`artist:"${name}"`)}&type=album&limit=10`, 86_400);
    return ((r.albums?.items ?? []) as any[]).filter((a) => a?.artists.some((x: any) => idOf(x) === id)).sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? ""));
  });

export const artistTopQuery = (a: { id: string; name: string } | undefined) => ({
  queryKey: ["artist-top", a?.id],
  staleTime: 6 * 3600_000,
  enabled: !!a,
  queryFn: async (): Promise<Track[]> =>
    ((await get(`/search?q=${encodeURIComponent(`artist:"${a!.name}"`)}&type=track&limit=10`, 86_400)).tracks?.items ?? []).filter((t: any) => t?.artists.some((x: any) => idOf(x) === a!.id)),
});
export const songKey = (t: Track) => `${t.name.toLowerCase().replace(/\s*[([].*$/, "")}|${idOf(t.artists[0] ?? {})}`;
export function unique(l: Track[]) {
  const seen = new Set<string>();
  return l.filter((t) => { const k = songKey(t); return !seen.has(k) && !!seen.add(k); });
}
export const uniqueAlbums = (l: any[]) => [...new Map(l.filter(Boolean).reverse().map((a) => [`${a.name.toLowerCase()}|${a.album_type}`, a])).values()].reverse();
const SONGS = 60, MAX_ALBUMS = 10;
export const artistSongsQuery = (a: { id: string; name: string } | undefined) => ({
  queryKey: ["artist-songs", a?.id],
  staleTime: 24 * 3600_000,
  enabled: !!a,
  queryFn: async (): Promise<Track[]> => {
    const { id, name } = a!;
    if (isFree()) return unique(await topSongs(id));
    const mine = (t: Track) => t.artists.some((x) => idOf(x) === id);
    let failure: unknown;
    const top = await qc.fetchQuery(artistTopQuery(a)).catch((e) => { failure = e; return [] as Track[]; });
    const liked = (await qc.fetchQuery(likedQuery).catch(() => [] as Track[])).filter(mine);
    let songs = unique(top);
    const done = new Set<string>();
    const fill = async (ids: string[]) => {
      for (const al of ids) {
        if (songs.length >= SONGS || done.size >= MAX_ALBUMS) return;
        if (!al || done.has(al)) continue;
        done.add(al);
        const t0 = Date.now();
        try { songs = unique([...songs, ...(await loadAlbum(al)).tracks.filter(mine)]); }
        catch (e) { failure = e; if (String(e).startsWith("429")) return; }
        if (Date.now() - t0 > 40) await new Promise((r) => setTimeout(r, 150));
      }
    };
    const n = new Map<string, number>();
    for (const t of [...top, ...liked]) if (idOf(t.artists[0]) === id && (t.album as any).album_type !== "single") { const k = idOf(t.album); n.set(k, (n.get(k) ?? 0) + 1); }
    await fill([...n].sort((x, y) => y[1] - x[1]).map(([k]) => k));
    if (songs.length < SONGS) {
      const sources = [() => get(`/artists/${id}/albums?include_groups=album&limit=10`, 7 * 86_400).then((r) => r.items as any[]), () => loadDiscography(id, name)];
      for (const load of sources) {
        if (songs.length >= SONGS) break;
        const albums = await load().catch((e) => { failure = e; return [] as any[]; });
        await fill(uniqueAlbums(albums).sort((x, y) => (y.total_tracks ?? 0) - (x.total_tracks ?? 0)).map(idOf));
      }
    }
    songs = unique([...songs, ...liked]);
    if (!songs.length && failure) throw failure;
    return songs;
  },
});
export const useTopArtists = () => useCachedQuery<any[]>("top-artists", async () => (await get("/me/top/artists?time_range=medium_term&limit=10", 21_600)).items);
export const topArtistsNow = (): { id: string; name: string }[] => (qc.getQueryData<any[]>(["top-artists"]) ?? readCache<any[]>("top-artists") ?? []).filter(Boolean);
export const useTopTracks = () => useCachedQuery<Track[]>("top-tracks", async () => (await get("/me/top/tracks?time_range=short_term&limit=10", 21_600)).items);

export const prefetch = { liked: () => qc.prefetchQuery(likedQuery) };

export function knownArtist(id: string): any {
  for (const k of ["artists", "top-artists"]) {
    const a = (qc.getQueryData<any[]>([k]) ?? readCache<any[]>(k))?.find((x) => x?.id === id);
    if (a) return a;
  }
  for (const t of qc.getQueryData<Track[]>(["liked"]) ?? []) {
    const a = t.artists.find((x) => idOf(x) === id);
    if (a) return { id, uri: `spotify:artist:${id}`, name: a.name, images: [] };
  }
}

export const useMe = () => useCachedQuery<any>("me", () => get("/me", 86_400));
export const canEdit = (p: any, me: any) => !!p && (p.collaborative || (!!me?.id && p.owner?.id === me.id));
export async function createPlaylist(name: string, isPublic: boolean, track?: Track): Promise<any> {
  const p = await send("POST", "/me/playlists", { name, public: isPublic });
  const list = [p, ...(qc.getQueryData<any[]>(["playlists"]) ?? [])];
  qc.setQueryData(["playlists"], list);
  writeCache("playlists", list);
  if (track) await addToPlaylist(p.id, track);
  return p;
}
export async function addToPlaylist(id: string, track: Track) {
  await send("POST", `/playlists/${id}/items`, { uris: [track.uri] });
  qc.invalidateQueries({ queryKey: ["playlist", id] });
}

const sets = new WeakMap<Track[], Set<string>>();
function uriSet(list: Track[]) {
  let s = sets.get(list);
  if (!s) sets.set(list, (s = new Set(list.map((t) => t.uri))));
  return s;
}

export function useTrackLiked(track: Track): [boolean, () => void] {
  const { data } = useQuery({ ...likedQuery, enabled: false });
  const on = !!data && uriSet(data).has(track.uri);
  const toggle = () => {
    const before = qc.getQueryData<Track[]>(["liked"]);
    if (!before) return;
    const after = on ? before.filter((t) => t.uri !== track.uri) : [{ ...track, added_at: new Date().toISOString() }, ...before];
    qc.setQueryData(["liked"], after);
    saveLiked(after);
    send(on ? "DELETE" : "PUT", `/me/library?uris=${encodeURIComponent(track.uri)}`).catch((e) => {
      qc.setQueryData(["liked"], before);
      saveLiked(before);
      P.set({ error: "Impossible de modifier tes titres favoris : " + e });
    });
  };
  return [on, toggle];
}

export function useSaved(uri: string): [boolean | undefined, () => void] {
  const key = ["saved", uri];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => !!(await get(`/me/library/contains?uris=${encodeURIComponent(uri)}`, 0))[0],
  });
  const toggle = () => {
    if (data === undefined) return;
    qc.setQueryData(key, !data);
    send(data ? "DELETE" : "PUT", `/me/library?uris=${encodeURIComponent(uri)}`)
      .then(() => qc.invalidateQueries({ queryKey: [uri.includes(":artist:") ? "artists" : "albums"] }))
      .catch((e) => {
        qc.setQueryData(key, data);
        P.set({ error: String(e).startsWith("403") ? "Autorisation manquante : menu du compte, puis « Reconnecter Spotify »." : String(e) });
      });
  };
  return [data, toggle];
}

const colors = new Map<string, string>();
const NEUTRAL = "#48484c";
export function useCoverColor(url: string | undefined): string {
  const [c, setC] = useState(() => (url && colors.get(url)) || NEUTRAL);
  useEffect(() => {
    if (!url) return setC(NEUTRAL);
    const known = colors.get(url);
    if (known) return setC(known);
    let live = true;
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      try {
        const cv = document.createElement("canvas");
        cv.width = cv.height = 12;
        const cx = cv.getContext("2d", { willReadFrequently: true })!;
        cx.drawImage(im, 0, 0, 12, 12);
        const d = cx.getImageData(0, 0, 12, 12).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const k = 8 + Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
          r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; w += k;
        }
        r /= w; g /= w; b /= w;
        const f = Math.min(2.2, Math.max(0.35, 95 / Math.max(1, 0.3 * r + 0.59 * g + 0.11 * b)));
        const css = `rgb(${[r, g, b].map((v) => Math.min(190, Math.round(v * f))).join(" ")})`;
        colors.set(url, css);
        if (live) setC(css);
      } catch {
      }
    };
    im.src = url;
    return () => { live = false; };
  }, [url]);
  return c;
}

const softs = new Map<string, Promise<string>>();
export function softCover(url: string, blur: number, light: number, sat: number): Promise<string> {
  const k = `${blur}|${light}|${sat}|${url}`, known = softs.get(k);
  if (known) return known;
  const made = new Promise<string>((ok, no) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onerror = () => no(new Error("pochette illisible"));
    im.onload = () => {
      try {
        const N = 96, cv = document.createElement("canvas");
        cv.width = cv.height = N;
        const cx = cv.getContext("2d")!, edge = blur * 2;
        cx.filter = `blur(${blur}px) saturate(${sat}) brightness(${light})`;
        cx.drawImage(im, -edge, -edge, N + edge * 2, N + edge * 2);
        ok(cv.toDataURL("image/png"));
      } catch (e) { no(e); }
    };
    im.src = url;
  });
  softs.set(k, made);
  if (softs.size > 12) softs.delete(softs.keys().next().value!);
  made.catch(() => softs.delete(k));
  return made;
}
export function useSoftCover(url: string | undefined, blur: number, light: number, sat: number): string | undefined {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!url) return setSrc(undefined);
    let live = true;
    softCover(url, blur, light, sat).then((s) => live && setSrc(s)).catch(() => live && setSrc(undefined));
    return () => { live = false; };
  }, [url, blur, light, sat]);
  return src;
}

let away = false;
const seen = (f: () => void) => {
  let timer = 0;
  const check = () => {
    clearTimeout(timer);
    if (document.hasFocus()) away = false;
    else timer = window.setTimeout(() => { away = !document.hasFocus(); f(); }, 5000);
    f();
  };
  window.addEventListener("focus", check);
  window.addEventListener("blur", check);
  document.addEventListener("visibilitychange", check);
  away = false;
  check();
  return () => {
    clearTimeout(timer);
    window.removeEventListener("focus", check);
    window.removeEventListener("blur", check);
    document.removeEventListener("visibilitychange", check);
  };
};
export const useVisible = () => useSyncExternalStore(seen, () => !document.hidden && !away);

export function vividColor(url: string): Promise<string> {
  return new Promise((ok, no) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onerror = () => no(new Error("pochette illisible"));
    im.onload = () => {
      try {
        const cv = document.createElement("canvas");
        cv.width = cv.height = 16;
        const cx = cv.getContext("2d", { willReadFrequently: true })!;
        cx.drawImage(im, 0, 0, 16, 16);
        const d = cx.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const k = ((mx - mn) / 255) ** 2 * (1 - Math.abs(mx + mn - 255) / 255) + 0.01;
          r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; w += k;
        }
        r /= w * 255; g /= w * 255; b /= w * 255;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dl = mx - mn;
        let h = 0;
        if (dl) h = mx === r ? ((g - b) / dl + 6) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4;
        h *= 60;
        const s = Math.max(0.6, Math.min(0.9, dl ? dl / (1 - Math.abs(mx + mn - 1)) : 0)), l = 0.58;
        const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
        const [R, G, B] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
        ok("#" + [R, G, B].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join(""));
      } catch (e) { no(e as Error); }
    };
    im.src = url;
  });
}
