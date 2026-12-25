import { useEffect, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { get, qc, readCache } from "./api";
import { artistSongsQuery, idOf, songKey, unique, useLiked, useTopArtists, useTopTracks } from "./data";
import { blend, isFree, type Blend } from "./catalog";
import type { Track } from "./player";
import { avoided, avoidsArtist, useTaste, wanted } from "./taste";

export type Mix = { id: string; title: string; sub: string; images: any[]; faces: any[][]; tracks: Track[] };
type Seed = { id: string; name: string; images?: any[] };
const SEEDS = 10, SIZE = 100;

export const today = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
export function shuffled<T>(list: T[], seed: string): T[] {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rnd = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const l = list.slice();
  for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
  return l;
}
export function spread(l: Track[]) {
  const rest = l.slice(), out: Track[] = [];
  while (rest.length) {
    const last = out.at(-1)?.artists[0]?.name;
    const i = rest.findIndex((t) => t.artists[0]?.name !== last);
    out.push(rest.splice(Math.max(i, 0), 1)[0]);
  }
  return out;
}
export const by = (id: string) => (t: Track) => t.artists.some((a) => idOf(a) === id);

export function buildMixes(seeds: Seed[], found: Track[][], liked: Track[], day: string): Mix[] {
  const n = seeds.length;
  return seeds.slice(0, 6).map((s, i) => {
    const near = [...new Set(Array.from({ length: Math.min(n, 7) }, (_, k) => (i + k) % n))];
    const of = (k: number, max: number) => shuffled(unique([...liked.filter(by(seeds[k].id)), ...(found[k] ?? [])]), day + k).slice(0, max);
    let tracks = unique(near.flatMap((k, rank) => of(k, rank ? 13 : 22)));
    for (const k of [...near, ...seeds.keys()]) { if (tracks.length >= SIZE) break; tracks = unique([...tracks, ...of(k, 1000)]).slice(0, SIZE); }
    const names = near.slice(0, 4).map((k) => seeds[k].name);
    const faces = near.slice(0, 3).map((k) => (seeds[k].images?.length ? seeds[k].images! : [...(found[k] ?? []), ...liked.filter(by(seeds[k].id))][0]?.album.images ?? [])).filter((f) => f.length);
    return { sub: names.length > 1 ? `${names.join(", ")} et plus` : names[0], images: faces[0] ?? [], faces, tracks: spread(shuffled(tracks, day + "m" + i).slice(0, SIZE)) };
  }).filter((m) => m.tracks.length >= 5).map((m, i) => ({ id: String(i + 1), title: `Daily Mix ${i + 1}`, ...m }));
}

const SAME = 4, OWN = 6;
export function buildBlends(seeds: Seed[], blends: (Blend | undefined)[], known: Track[], day: string): Mix[] {
  const used = new Set<string>(), shown = new Set<string>(seeds.map((s) => s.id));
  return seeds.slice(0, blends.length).flatMap((s, i) => {
    const b = blends[i];
    if (!b) return [];
    const count = new Map<string, number>();
    const take = (l: Track[], max: number) => l.filter((t) => {
      const k = songKey(t), a = idOf(t.artists[0] ?? {}), n = count.get(a) ?? 0;
      if (used.has(k) || n >= max) return false;
      used.add(k);
      count.set(a, n + 1);
      return true;
    });
    const mine = shuffled(known.filter(by(s.id)), day + "own" + i).slice(0, OWN);
    const tracks = [...take(mine, OWN), ...take(shuffled(b.tracks as Track[], day + "b" + i), SAME)].slice(0, SIZE);
    const others = b.faces.filter((f) => f.id !== s.id && count.has(f.id) && f.images.length);
    const front = [...others.filter((f) => !shown.has(f.id)), ...others.filter((f) => shown.has(f.id))].slice(0, 3);
    front.slice(0, 2).forEach((f) => shown.add(f.id));
    const faces = [s.images?.length ? s.images : b.faces.find((f) => f.id === s.id)?.images ?? [], ...front.slice(0, 2).map((f) => f.images)].filter((f) => f.length);
    const rest = count.size - front.length - 1;
    return [{ sub: `${[s.name, ...front.map((f) => f.name)].join(", ")}${rest > 0 ? ` et ${rest} autres artistes` : ""}`, images: faces[0] ?? [], faces, tracks: spread(shuffled(tracks, day + "m" + i)) }];
  }).filter((m) => m.tracks.length >= 5).map((m, i) => ({ id: String(i + 1), title: `Daily Mix ${i + 1}`, ...m }));
}

const WILD = ["pop", "rock", "r&b", "soul", "jazz", "afrobeats", "reggae", "reggaeton", "latin", "electronic", "house", "indie", "funk", "disco", "chanson", "k-pop", "country", "blues", "dancehall", "amapiano", "alternative", "classical"];
const NEAR = 4, FAR = 3, FEAT = 4, PER_ARTIST = 8;
type Probe = { genre: string; offset: number; year?: number };

export function genresOf(artists: any[]): string[] {
  const n = new Map<string, number>();
  for (const a of artists) for (const g of (a?.genres ?? []) as string[]) n.set(g, (n.get(g) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([g]) => g);
}
const pickN = (seed: string, n: number) => shuffled(Array.from({ length: n }, (_, i) => i), seed)[0];
export function discoverPlan(genres: string[], day: string): Probe[] {
  const year = new Date().getFullYear();
  const probe = (genre: string, k: string): Probe => ({
    genre,
    offset: pickN(day + k + "o", 15) * 10,
    year: pickN(day + k + "y", 3) === 0 ? year - pickN(day + k + "n", 10) : undefined,
  });
  const near = shuffled(genres.slice(0, 6), day + "near").slice(0, NEAR).map((g, i) => probe(g, "n" + i));
  const mine = genres.join(" ");
  const far = shuffled(WILD.filter((g) => !mine.includes(g)), day + "far").slice(0, FAR).map((g, i) => probe(g, "f" + i));
  return [...near, ...far];
}
export const discoverQuery = (p: Probe) => ({
  queryKey: ["discover", p.genre, p.offset, p.year],
  staleTime: 24 * 3600_000,
  queryFn: async (): Promise<Track[]> => {
    const q = `genre:"${p.genre}"${p.year ? ` year:${p.year}` : ""}`;
    const r = await get(`/search?q=${encodeURIComponent(q)}&type=track&limit=10&offset=${p.offset}`, 86_400);
    return ((r.tracks?.items ?? []) as any[]).filter((t) => t?.uri && t.artists?.length);
  },
});

export function pickDiscovery(found: Track[][], excluded: Set<string>, day: string): Seed[] {
  const count = new Map<string, Seed & { n: number }>();
  for (const t of found.flat()) for (const a of t.artists) {
    const id = idOf(a);
    if (!id || excluded.has(id)) continue;
    const c = count.get(id);
    if (c) c.n++; else count.set(id, { id, name: a.name, n: 1 });
  }
  const pool = [...count.values()].sort((a, b) => b.n - a.n).slice(0, 30);
  return shuffled(pool, day + "discover").slice(0, FEAT);
}
export function buildMore(fresh: Track[][], excluded: Set<string>, known: Track[], day: string, fallback: Track[][] = []): Track[] {
  const have = new Set(known.map(songKey));
  const pick = (lists: Track[][], strict: boolean) =>
    unique(lists.flat()).filter((t) => !have.has(songKey(t)) && !(strict && excluded.has(idOf(t.artists[0] ?? {}))));
  let all = pick(fresh, true);
  if (all.length < 20) all = unique([...all, ...pick(fallback, false)]);
  const byArtist = new Map<string, Track[]>();
  for (const t of all) {
    const k = idOf(t.artists[0] ?? {}) || t.artists[0]?.name || "";
    const l = byArtist.get(k);
    if (l) l.push(t); else byArtist.set(k, [t]);
  }
  const lists = [...byArtist].map(([k, l]) => shuffled(l, day + "more" + k).slice(0, PER_ARTIST));
  const total = lists.reduce((n, l) => n + l.length, 0);
  const out: Track[] = [];
  for (let round = 0; out.length < total; round++)
    for (const l of shuffled(lists, day + "round" + round)) if (l[round]) out.push(l[round]);
  return out;
}

export function useMixes() {
  const top = useTopArtists(), topTracks = useTopTracks(), liked = useLiked(), taste = useTaste();
  const seeds = useMemo(() => {
    const list: Seed[] = (top.data ?? []).filter((a) => a && !avoidsArtist(a.id));
    const count = new Map<string, Seed & { n: number }>();
    for (const t of liked.data ?? []) for (const a of t.artists) { const id = idOf(a); if (id) { const c = count.get(id); if (c) c.n++; else count.set(id, { id, name: a.name, n: 1 }); } }
    const extra = [...count.values()].sort((a, b) => b.n - a.n).filter((a) => !avoidsArtist(a.id) && !list.some((x) => x.id === a.id));
    return [...list, ...extra].slice(0, SEEDS);
  }, [top.data, liked.data, taste]);
  const excluded = useMemo(() => {
    const s = new Set<string>(avoided());
    for (const t of liked.data ?? []) for (const a of t.artists) { const id = idOf(a); if (id) s.add(id); }
    for (const a of top.data ?? []) if (a?.id) s.add(a.id);
    for (const a of qc.getQueryData<any[]>(["artists"]) ?? readCache<any[]>("artists") ?? []) if (a?.id) s.add(a.id);
    return s;
  }, [liked.data, top.data, taste]);
  const settled = !top.isLoading && !liked.isLoading;
  const [open, setOpen] = useState(2);
  const res = useQueries({ queries: seeds.map((s, i) => ({ ...artistSongsQuery(s), enabled: settled && i < open })) });
  const done = res.filter((r) => !r.isPending).length;
  useEffect(() => setOpen(done + 2), [done]);
  const stamp = res.map((r) => r.dataUpdatedAt).join();
  const day = today();
  const loading = !settled || res.some((r) => r.isPending);

  const free = isFree();
  const res4 = useQueries({ queries: (free && settled ? seeds.slice(0, 6) : []).map((s) => ({ queryKey: ["blend", s.id, day], staleTime: 24 * 3600_000, gcTime: 24 * 3600_000, queryFn: () => blend(s.id, new Date().getDate()) })) });
  const stamp4 = res4.map((r) => r.dataUpdatedAt).join();
  const mixing = free ? !settled || res4.some((r) => r.isPending) : loading;

  const plan = useMemo(() => discoverPlan(genresOf(top.data ?? []), day), [top.data, day]);
  const res3 = useQueries({ queries: plan.map((p) => ({ ...discoverQuery(p), enabled: !top.isLoading })) });
  const stamp3 = res3.map((r) => r.dataUpdatedAt).join();

  const discovery = useMemo(
    () => (loading ? [] : pickDiscovery(res.map((r) => (r.data as Track[] | undefined) ?? []), excluded, day)),
    [loading, stamp, excluded, day],
  );
  const [openMore, setOpenMore] = useState(2);
  const res2 = useQueries({ queries: discovery.map((s, i) => ({ ...artistSongsQuery(s), enabled: i < openMore })) });
  const done2 = res2.filter((r) => !r.isPending).length;
  useEffect(() => setOpenMore(done2 + 2), [done2]);
  const stamp2 = res2.map((r) => r.dataUpdatedAt).join();

  return useMemo(() => {
    const found = res.map((r) => ((r.data as Track[] | undefined) ?? []).filter(wanted));
    const liking = (liked.data ?? []).filter(wanted);
    const blends = mixing ? [] : buildBlends(seeds, res4.map((r) => { const b = r.data as Blend | undefined; return b && { ...b, tracks: b.tracks.filter(wanted) }; }), unique([...liking, ...found.flat()]), day);
    if (loading) return { loading: mixing, mixes: blends, more: [] as Track[] };
    const fresh = [...res3, ...res2].map((r) => ((r.data as Track[] | undefined) ?? []).filter(wanted));
    return { loading: mixing, mixes: free ? blends : buildMixes(seeds, found, liking, day), more: buildMore(fresh, excluded, [...(liked.data ?? []), ...(topTracks.data ?? [])], day, found) };
  }, [seeds, stamp, stamp2, stamp3, stamp4, mixing, free, excluded, taste, loading, day, liked.data === undefined, topTracks.data === undefined]);
}
