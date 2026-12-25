import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { set as setPlayer, setFade, type Fade } from "./player";

export const FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export type Mixer = {
  enabled: boolean; device: string; volume: number; auto: boolean; bands: number[];
  bass: number; bassFreq: number; treble: number; balance: number; width: number;
};
export const ACCENTS: Record<string, string> = { Rouge: "#fa2d48", Feu: "#ff7a45", Braise: "#ff4a2e", Ambre: "#ffb02e", Vert: "#1ed760", Bleu: "#4aa3ff", Violet: "#b06cff", Rose: "#ff5fa2" };
export type BarItem = "lyrics" | "panel" | "queue" | "volume" | "mini" | "full";
export const BAR_ITEMS: Record<BarItem, string> = { lyrics: "Paroles", panel: "Titre en cours", queue: "File d'attente", volume: "Volume", mini: "Mini-lecteur", full: "Plein écran" };
export type Bar = { order: BarItem[]; hidden: string[]; slider: "fine" | "epais" | "rond" };
export type Bg = { on: boolean; dim: number; blur: number };
export type Theme = "apple" | "spotify";
export const HOME: Record<string, string> = { picks: "Sélection pour toi", mixes: "Daily Mix", moods: "Mix par ambiance", recent: "Récents", top: "Tes titres du moment", fresh: "Nouveautés de tes artistes", artists: "Tes artistes préférés", old: "Réécoute tes anciens favoris", playlists: "Tes playlists", albums: "Tes albums", more: "Titres proposés" };
export type Lyr = { size: "petite" | "normale" | "grande"; blur: boolean };
export type Viz = { on: boolean; style: "bars" | "waves" };
export type CoverBg = { on: boolean; level: number };
export type Discord = { show: boolean; app: string; photo: boolean; time: boolean; buttons: boolean };
export const DISCORD_APP = "1586075231343083613";
export type Settings = { autoUpdate: boolean; discord: Discord; clipLoop: boolean; pageWash: boolean; coverAccent: boolean; coverBg: CoverBg; tr: "none" | "soft" | "vivid"; viz: Viz; theme: Theme; fade: Fade; home: string[]; compact: boolean; glass: boolean; zoom: number; lyr: Lyr; miniTop: boolean; look: number; animations: boolean; tray: boolean; fire: boolean; accent: string; panel: "now" | "queue" | "none"; bar: Bar; bg: Bg; mixer: Mixer };
export const BAR_HIDEABLE: Record<string, string> = { shuffle: "Lecture aléatoire", repeat: "Répétition", like: "Bouton favori", times: "Durées de la barre de progression" };

export const FLAT: Omit<Mixer, "enabled" | "device" | "auto"> = { volume: 0, bands: Array(10).fill(0), bass: 0, bassFreq: 100, treble: 0, balance: 0, width: 1 };
export const PRESETS: Record<string, Partial<Mixer>> = {
  Neutre: {},
  "Basses +": { bass: 6, bassFreq: 90 },
  "Basses ++": { bass: 10, bassFreq: 80, bands: [2, 1, 0, -1, -1, 0, 0, 0, 0, 0] },
  Rap: { bass: 5, bassFreq: 80, bands: [2, 2, 0, -1, -1, 0, 1, 2, 1, 0] },
  Électro: { bass: 5, bassFreq: 100, treble: 2, bands: [1, 1, 0, -1, -2, 0, 1, 1, 2, 1] },
  Rock: { bands: [3, 3, 1, 0, -1, 0, 1, 2, 3, 2] },
  Voix: { bass: -2, bands: [-2, -1, 0, 1, 1, 2, 3, 2, 0, 0] },
  Nuit: { bass: -5, bassFreq: 120, treble: -2, bands: [0, 0, 0, 0, 1, 1, 1, 0, 0, 0] },
};

function load(): Settings {
  let s: any = {};
  try { s = JSON.parse(localStorage.getItem("settings") ?? "{}"); } catch { }
  if (s.look === 2 && s.theme === "spotify" && s.panel === "none") delete s.panel;
  if (!(s.look >= 2)) {
    if (s.accent === "Feu") delete s.accent;
    if (s.panel === "now") delete s.panel;
    delete s.fire;
  }
  const bar: Bar = { order: ["lyrics", "panel", "queue", "volume", "mini", "full"], hidden: [], slider: "fine", ...s.bar };
  for (const k of Object.keys(BAR_ITEMS) as BarItem[]) if (!bar.order.includes(k)) bar.order.push(k);
  return { autoUpdate: true, clipLoop: true, pageWash: s.theme === "spotify", coverAccent: false, tr: "soft", animations: true, tray: true, theme: "apple", home: [], compact: false, glass: true, zoom: 100, miniTop: true, fire: false, accent: "Rouge", panel: s.theme === "spotify" ? "now" : "none", ...s, look: 3, bar, bg: { on: false, dim: 55, blur: 0, ...s.bg }, discord: { show: true, app: "", photo: true, time: true, buttons: true, ...s.discord }, coverBg: { on: false, level: 60, ...s.coverBg }, viz: { on: false, style: "bars", ...s.viz }, lyr: { size: "normale", blur: true, ...s.lyr }, fade: { on: false, sec: 6, fadeIn: true, curve: "douce", pause: true, max: 100, ...s.fade }, mixer: { enabled: false, device: "", auto: true, ...FLAT, ...s.mixer } };
}
let state = load();
const subs = new Set<() => void>();
export const accentOf = (s: Settings) => ACCENTS[s.accent] ?? (/^#[0-9a-f]{6}$/i.test(s.accent) ? s.accent : ACCENTS.Rouge);
export function hueOf(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 25;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
let coverHex: string | null = null;
export function setCoverHex(h: string | null) { if (h !== coverHex) { coverHex = h; root(); } }
export const bgImage = () => localStorage.getItem("bgimg");
const root = () => {
  const d = document.documentElement, a = state.coverAccent && coverHex ? coverHex : accentOf(state);
  d.toggleAttribute("data-still", !state.animations);
  d.dataset.slider = state.bar.slider;
  d.dataset.tr = state.tr;
  d.toggleAttribute("data-wash", state.pageWash);
  d.toggleAttribute("data-cbg", state.coverBg.on);
  d.dataset.theme = state.theme;
  d.dataset.lyr = state.lyr.size;
  d.toggleAttribute("data-sharp", !state.lyr.blur);
  d.toggleAttribute("data-compact", state.compact);
  d.toggleAttribute("data-flat", !state.glass);
  setFade(state.fade);
  const st = d.style;
  st.setProperty("--accent", a);
  st.setProperty("--accent-hi", `color-mix(in srgb, ${a} 78%, white)`);
  st.setProperty("--accent-txt", `color-mix(in srgb, ${a} 80%, white)`);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  st.setProperty("--ink", 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#1c1c1e" : "#fff");
  const img = state.bg.on ? bgImage() : null;
  d.toggleAttribute("data-bg", !!img);
  if (img) {
    st.setProperty("--bgimg", `url("${img}")`);
    st.setProperty("--bgdim", String(state.bg.dim / 100));
    st.setProperty("--blur", `${state.bg.blur}px`);
  }
};
root();

export const useSettings = Object.assign(
  () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state),
  { getInitial: () => state },
);
function commit(s: Settings) {
  state = s;
  localStorage.setItem("settings", JSON.stringify(s));
  root();
  subs.forEach((f) => f());
}
export const setSettings = (p: Partial<Omit<Settings, "mixer">>) => commit({ ...state, ...p });
export const useSpot = () => useSettings().theme === "spotify";
export const setTheme = (theme: Theme) => {
  const own: Record<Theme, string> = { apple: "Rouge", spotify: "Vert" };
  const side = { apple: "none", spotify: "now" } as const;
  if (theme !== state.theme) setSettings({ theme, accent: state.accent === own[state.theme] ? own[theme] : state.accent, panel: state.panel === side[state.theme] ? side[theme] : state.panel });
};
export const setFading = (p: Partial<Fade>) => setSettings({ fade: { ...state.fade, ...p } });
export const setBar = (p: Partial<Bar>) => commit({ ...state, bar: { ...state.bar, ...p } });
export const setCoverBg = (p: Partial<CoverBg>) => commit({ ...state, coverBg: { ...state.coverBg, ...p } });
export const setDiscord = (p: Partial<Discord>) => commit({ ...state, discord: { ...state.discord, ...p } });
export const setViz = (p: Partial<Viz>) => commit({ ...state, viz: { ...state.viz, ...p } });
export const setBg = (p: Partial<Bg>) => commit({ ...state, bg: { ...state.bg, ...p } });
export async function chooseBackground(file: File) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1920 / bmp.width);
  const cv = document.createElement("canvas");
  cv.width = Math.round(bmp.width * k);
  cv.height = Math.round(bmp.height * k);
  cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height);
  localStorage.setItem("bgimg", cv.toDataURL("image/jpeg", 0.82));
  setBg({ on: true });
}
export function clearBackground() {
  localStorage.removeItem("bgimg");
  setBg({ on: false });
}

let timer: number | undefined;
export function setMixer(p: Partial<Mixer>) {
  commit({ ...state, mixer: { ...state.mixer, ...p } });
  clearTimeout(timer);
  timer = window.setTimeout(applyMixer, 120);
}
export function applyMixer() {
  const { volume, auto, ...m } = state.mixer;
  return invoke("audio_apply", { mixer: { ...m, preamp: volume - (auto ? headroom(state.mixer) : 0) } })
    .catch((e) => setPlayer({ error: String(e) }));
}
export const restoreMixer = () => { if (state.mixer.enabled) applyMixer(); };

function gainAt(f: number, type: "pk" | "ls" | "hs", fc: number, db: number, q: number) {
  const A = 10 ** (db / 40), w0 = (2 * Math.PI * fc) / 48000, c = Math.cos(w0), al = Math.sin(w0) / (2 * q), r = 2 * Math.sqrt(A) * al;
  let b: number[], a: number[];
  if (type === "pk") { b = [1 + al * A, -2 * c, 1 - al * A]; a = [1 + al / A, -2 * c, 1 - al / A]; }
  else {
    const s = type === "ls" ? 1 : -1;
    b = [A * (A + 1 - s * (A - 1) * c + r), s * 2 * A * (A - 1 - s * (A + 1) * c), A * (A + 1 - s * (A - 1) * c - r)];
    a = [A + 1 + s * (A - 1) * c + r, -s * 2 * (A - 1 + s * (A + 1) * c), A + 1 + s * (A - 1) * c - r];
  }
  const w = (2 * Math.PI * f) / 48000;
  const mag = (k: number[]) => (k[0] + k[1] * Math.cos(w) + k[2] * Math.cos(2 * w)) ** 2 + (k[1] * Math.sin(w) + k[2] * Math.sin(2 * w)) ** 2;
  return 10 * Math.log10(mag(b) / mag(a));
}
export const POINTS = Array.from({ length: 121 }, (_, i) => 20 * 1000 ** (i / 120));
export const response = (m: Mixer) => POINTS.map((f) =>
  FREQS.reduce((s, fc, i) => s + (m.bands[i] ? gainAt(f, "pk", fc, m.bands[i], 1.41) : 0), 0) +
  (m.bass ? gainAt(f, "ls", m.bassFreq, m.bass, 0.71) : 0) + (m.treble ? gainAt(f, "hs", 8000, m.treble, 0.71) : 0));
export const headroom = (m: Mixer) => Math.max(0, ...response(m)) + 20 * Math.log10(Math.max(1, m.width)) + Math.max(0, m.volume);
