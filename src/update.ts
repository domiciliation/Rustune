import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import * as P from "./player";
import { useSettings } from "./settings";

export type Update = { version: string; notes: string; url: string; sha256: string };
type State = { update: Update | null; busy: boolean; checked: boolean };
let state: State = { update: null, busy: false, checked: false };
const subs = new Set<() => void>();
const commit = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const useUpdate = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);

/** Cherche une nouvelle version ; `manual` affiche aussi les erreurs. */
export async function checkUpdate(manual = false) {
  if (state.busy) return;
  commit({ busy: true });
  try {
    commit({ update: await invoke<Update | null>("check_update"), checked: true });
  } catch (e) {
    if (manual) P.set({ error: "Recherche de mise à jour impossible : " + String(e) });
  } finally { commit({ busy: false }); }
}

export async function installUpdate() {
  const u = state.update;
  if (!u || state.busy) return;
  commit({ busy: true });
  try { await invoke("install_update", { url: u.url, sha256: u.sha256 }); }
  catch (e) { commit({ busy: false }); P.set({ error: String(e) }); }
}

let timer: number | undefined;
/** Vérifie peu après le lancement puis toutes les 6 heures. */
export function startUpdates() {
  const tick = () => { if (useSettings.getInitial().autoUpdate) checkUpdate(); };
  const first = window.setTimeout(tick, 10_000);
  timer = window.setInterval(tick, 6 * 3600_000);
  return () => { clearTimeout(first); clearInterval(timer); };
}
