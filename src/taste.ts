import { useSyncExternalStore } from "react";
import type { Track } from "./player";

type Taste = { tracks: Record<string, 1>; artists: Record<string, number> };
const load = (): Taste => { try { return { tracks: {}, artists: {}, ...JSON.parse(localStorage.getItem("taste") ?? "{}") }; } catch { return { tracks: {}, artists: {} }; } };
let taste = load();
const subs = new Set<() => void>();
const save = (next: Taste) => {
  taste = next;
  localStorage.setItem("taste", JSON.stringify(next));
  subs.forEach((f) => f());
};
export const useTaste = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => taste);
export const resetTaste = () => save({ tracks: {}, artists: {} });

const who = (a: { id?: string; uri?: string }) => a.id ?? a.uri?.split(":")[2] ?? "";
const keyOf = (t: Track) => `${t.name.toLowerCase().replace(/\s*[([].*$/, "")}|${who(t.artists[0] ?? {})}`;
const chance = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

export const isDisliked = (t: Track) => !!taste.tracks[keyOf(t)];
export const avoidsArtist = (id: string, from = 1) => (taste.artists[id] ?? 0) >= from;
export const avoided = () => Object.keys(taste.artists).filter((id) => taste.artists[id] > 0);
export function wanted(t: Track) {
  if (isDisliked(t)) return false;
  const n = Math.max(0, ...t.artists.map((a) => taste.artists[who(a)] ?? 0));
  return n === 0 || (n < 3 && chance(keyOf(t)) < 1 / (1 + 2 * n));
}

function shift(t: Track, on: boolean, near: string[]) {
  const tracks = { ...taste.tracks }, artists = { ...taste.artists };
  if (on) tracks[keyOf(t)] = 1; else delete tracks[keyOf(t)];
  const add = (id: string, n: number) => {
    if (!id) return;
    const v = Math.max(0, (artists[id] ?? 0) + (on ? n : -n));
    if (v) artists[id] = v; else delete artists[id];
  };
  add(who(t.artists[0] ?? {}), 1);
  near.forEach((id) => add(id, 0.25));
  save({ tracks, artists });
}
export async function dislike(t: Track, on: boolean, related: (id: string) => Promise<string[]>) {
  if (isDisliked(t) === on) return;
  const id = who(t.artists[0] ?? {});
  shift(t, on, id ? await related(id).catch(() => []) : []);
}
