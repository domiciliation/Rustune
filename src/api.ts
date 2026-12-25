import { invoke } from "@tauri-apps/api/core";
import { QueryClient } from "@tanstack/react-query";
import { freeGet, freeSend, isFree } from "./catalog";

export const get = <T = any>(path: string, ttl = 60, tag?: string): Promise<T> => (isFree() ? freeGet(path) : invoke<T>("api_get", { path, ttl, tag: tag ?? null }));
export const send = (method: string, path: string, body?: unknown) =>
  isFree() ? freeSend(method, path, body) : invoke<any>("api_send", { method, path, body: body ?? null });

export const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (n, e) => n < 1 && !/^4\d\d/.test(String(e)),
    },
  },
});

export function niceError(e: unknown): string {
  const s = String(e);
  const quota = s.match(/429: ?(\d+)/);
  if (quota) {
    const sec = +quota[1];
    const wait = sec < 90 ? `${sec} s` : sec < 5400 ? `${Math.ceil(sec / 60)} min` : `${Math.ceil(sec / 3600)} h`;
    return `Spotify limite les demandes de Rustune pour le moment. Réessaie dans ${wait}.`;
  }
  if (/error sending request|dns|timed out/i.test(s)) return "Spotify est injoignable. Vérifie ta connexion Internet.";
  return s;
}

export type Img = { url: string; width?: number | null };
export function img(images: Img[] | undefined, want = 64): string {
  if (!images?.length) return "";
  const sorted = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (sorted.find((i) => (i.width ?? 0) >= want) ?? sorted[sorted.length - 1]).url;
}

export function readCache<T>(key: string): T | undefined {
  try {
    const s = localStorage.getItem("rc:" + key);
    return s ? (JSON.parse(s) as T) : undefined;
  } catch {
    return undefined;
  }
}
export function writeCache(key: string, v: unknown) {
  try {
    localStorage.setItem("rc:" + key, JSON.stringify(v));
  } catch {
  }
}

const TAGGED = 30 * 86_400;
export async function getAllPages(path: string, max = 1000, pageSize = 50, tag?: string): Promise<any[]> {
  const sep = path.includes("?") ? "&" : "?";
  const first = await get(`${path}${sep}limit=${pageSize}&offset=0`, tag ? TAGGED : 120, tag);
  const items: any[] = [...(first.items ?? [])];
  const total: number = Math.min(first.total ?? items.length, max);
  const offsets: number[] = [];
  for (let o = pageSize; o < total; o += pageSize) offsets.push(o);
  const rest = await Promise.all(
    offsets.map((o) => get(`${path}${sep}limit=${pageSize}&offset=${o}`, tag ? TAGGED : 120, tag)),
  );
  rest.forEach((p) => items.push(...(p.items ?? [])));
  return items;
}

export const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
