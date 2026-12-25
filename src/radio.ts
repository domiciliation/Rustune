import { niceError, qc } from "./api";
import { artistSongsQuery, idOf, likedQuery, songKey, topArtistsNow, unique } from "./data";
import { toast } from "./Menu";
import { by, shuffled, spread } from "./mixes";
import * as P from "./player";
import type { Track } from "./player";
import { wanted } from "./taste";

const SIZE = 100, NEAR = 5;
type Artist = { id: string; name: string };

export async function buildRadio(seed: Track): Promise<Track[]> {
  const own: Artist[] = seed.artists.map((a) => ({ id: idOf(a), name: a.name })).filter((a) => a.id);
  const liked = await qc.fetchQuery(likedQuery).catch(() => [] as Track[]);
  const found = new Map<string, Track[]>();
  const score = new Map<string, Artist & { n: number }>();
  let failure: unknown;
  const load = async (a: Artist, weight: number) => {
    const songs = await qc.fetchQuery(artistSongsQuery(a)).catch((e) => { failure = e; return [] as Track[]; });
    const all = unique([...songs, ...liked.filter(by(a.id))]);
    found.set(a.id, all);
    for (const t of all) for (const x of t.artists) {
      const id = idOf(x);
      if (!id || id === a.id) continue;
      const s = score.get(id) ?? { id, name: x.name, n: 0 };
      s.n += weight;
      score.set(id, s);
    }
  };
  const loadAll = async (list: Artist[], weight: number) => {
    for (let i = 0; i < list.length; i += 2) await Promise.all(list.slice(i, i + 2).map((a) => load(a, weight)));
  };
  await loadAll(own.slice(0, 3), 1);
  const near: Artist[] = [];
  while (near.length < NEAR) {
    const best = [...score.values()].filter((a) => !found.has(a.id)).sort((a, b) => b.n - a.n).slice(0, Math.min(2, NEAR - near.length));
    if (!best.length) break;
    near.push(...best);
    await loadAll(best, 0.2);
  }

  const day = seed.uri + Date.now();
  const not = (l: Track[]) => l.filter((t) => songKey(t) !== songKey(seed) && wanted(t));
  const of = (a: Artist, max: number) => shuffled(not(found.get(a.id) ?? []), day + a.id).slice(0, max);
  let list = unique([...own.slice(0, 3).flatMap((a, i) => of(a, i ? 15 : 28)), ...near.flatMap((a) => of(a, 16))]);
  const fill = (a: Artist) => { if (list.length < SIZE - 1) list = unique([...list, ...of(a, 1000)]); };
  [...near, ...own.slice(0, 3)].forEach(fill);
  if (list.length < SIZE - 1) for (const a of topArtistsNow()) {
    if (list.length >= SIZE - 1) break;
    if (!found.has(a.id)) { await load(a, 0); fill(a); }
  }
  if (!list.length) throw failure ?? "Aucun titre trouvé pour cette radio.";
  return [seed, ...spread(shuffled(list.slice(0, SIZE - 1), day))];
}

let asked = 0;
export async function startRadio(t: Track) {
  const me = ++asked, before = P.plays();
  toast(`Préparation de la radio de « ${t.name} »…`, 60_000);
  try {
    const list = await buildRadio(t);
    if (me !== asked) return;
    if (P.plays() !== before) return toast("Radio annulée : tu as lancé autre chose");
    P.set({ error: undefined });
    const s = P.now();
    if (s.mode === "spotify" && !s.paused && s.track?.uri === t.uri) await P.setQueue(list.slice(1));
    else await P.play({ uris: list.map((x) => x.uri), list, offset: t.uri, track: t });
    if (P.now().error) return toast("La radio n'a pas pu démarrer");
    toast(`Radio de « ${t.name} » : ${list.length} titres`);
    setTimeout(() => qc.invalidateQueries({ queryKey: ["queue"] }), 1500);
  } catch (e) {
    if (me === asked) toast(niceError(e), 5000);
  }
}
