import { invoke } from "@tauri-apps/api/core";
import { useSyncExternalStore } from "react";
import type { Track } from "./player";

type Scanned = { path: string; title: string; artist: string; album: string; duration_ms: number };
const empty = (): Track["album"] => ({ name: "", images: [] });

export const toTrack = (s: Scanned): Track => ({
  uri: "local:" + s.path, name: s.title, artists: [{ name: s.artist || "Fichier local" }],
  album: { ...empty(), name: s.album }, duration_ms: s.duration_ms, local: { path: s.path },
});

const db = () => new Promise<IDBDatabase>((ok, ko) => {
  const r = indexedDB.open("rustify", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("files", { keyPath: "id", autoIncrement: true });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ko(r.error);
});
const tx = async <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
  const d = await db();
  return new Promise<T>((ok, ko) => { const r = f(d.transaction("files", mode).objectStore("files")); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
};
type Stored = { id: number; name: string; title: string; artist: string; duration_ms: number; blob: Blob };
export const getBlob = async (id: number) => (await tx<Stored | undefined>("readonly", (s) => s.get(id)))?.blob;
export const removeUploaded = async (id: number) => { await tx("readwrite", (s) => s.delete(id)); refresh(); };

const meta = (f: File) => new Promise<number>((ok) => {
  const a = new Audio(), u = URL.createObjectURL(f);
  const done = (v: number) => { URL.revokeObjectURL(u); ok(v); };
  a.onloadedmetadata = () => done(isFinite(a.duration) ? Math.round(a.duration * 1000) : 0);
  a.onerror = () => done(0);
  setTimeout(() => done(0), 4000);
  a.src = u;
});
export async function addFiles(files: FileList | File[]) {
  for (const f of Array.from(files)) {
    const stem = f.name.replace(/\.[^.]+$/, "");
    const [artist, title] = stem.includes(" - ") ? stem.split(/ - (.*)/s) : ["", stem];
    const duration_ms = await meta(f);
    await tx("readwrite", (s) => s.add({ name: f.name, title, artist, duration_ms, blob: f }));
  }
  refresh();
}

type St = { folders: string[]; tracks: Track[]; loading: boolean; scanned: boolean; error?: string };
let st: St = { folders: JSON.parse(localStorage.getItem("folders") ?? "null") ?? [], tracks: [], loading: false, scanned: false };
const subs = new Set<() => void>();
const put = (p: Partial<St>) => { st = { ...st, ...p }; subs.forEach((f) => f()); };
export const useLocal = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => st);

let seq = 0;
export async function refresh() {
  const my = ++seq;
  put({ loading: true, error: undefined });
  try {
    let dirs = st.folders;
    if (localStorage.getItem("folders") === null) {
      const m = await invoke<string | null>("music_dir");
      dirs = m ? [m] : [];
      st = { ...st, folders: dirs };
      localStorage.setItem("folders", JSON.stringify(dirs));
    }
    const [scanned, stored] = await Promise.all([
      dirs.length ? invoke<Scanned[]>("scan_music", { dirs }) : Promise.resolve([]),
      tx<Stored[]>("readonly", (s) => s.getAll()).catch(() => [] as Stored[]),
    ]);
    if (my !== seq) return;
    const up: Track[] = stored.map((u) => ({
      uri: "local:blob:" + u.id, name: u.title, artists: [{ name: u.artist || "Fichier ajouté" }], album: empty(), duration_ms: u.duration_ms, local: { blob: u.id },
    }));
    put({ tracks: [...up, ...scanned.map(toTrack)], loading: false, scanned: true });
  } catch (e) {
    if (my === seq) put({ loading: false, scanned: true, error: String(e) });
  }
}
export function setFolders(folders: string[]) {
  localStorage.setItem("folders", JSON.stringify(folders));
  put({ folders });
  refresh();
}
export async function addFolder() {
  const d = await invoke<string | null>("pick_folder");
  if (d && !st.folders.includes(d)) setFolders([...st.folders, d]);
}
