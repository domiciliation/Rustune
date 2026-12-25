import { useSyncExternalStore } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { getBlob } from "./local";
import { get, qc, send, type Img } from "./api";
import { coverQuery, isFree, needsCover, remember, setFree, ytOnly } from "./catalog";
import { NOKEY, findVideo, ytInit, ytKey, ytLength, ytOn, ytPause, ytPlay, ytResume, ytSeek, ytStop, ytTime, ytVolume } from "./yt";

export type Track = {
  uri: string;
  id?: string;
  name: string;
  artists: { name: string; uri?: string; id?: string }[];
  album: { name: string; uri?: string; id?: string; images: Img[] };
  duration_ms: number;
  explicit?: boolean;
  added_at?: string;
  local?: { path?: string; blob?: number };
};

export type PS = {
  ready: boolean;
  deviceId?: string;
  track?: Track;
  next: Track[];
  paused: boolean;
  position: number;
  ts: number;
  duration: number;
  shuffle: boolean;
  repeat: number;
  volume: number;
  mode: "spotify" | "local" | "youtube";
  blocked?: boolean;
  video?: string;
  official?: boolean;
  needKey?: boolean;
  sleep?: number | "track";
  error?: string;
};

let state: PS = {
  ready: false,
  next: [],
  paused: true,
  position: 0,
  ts: Date.now(),
  duration: 0,
  shuffle: false,
  repeat: 0,
  volume: Number(localStorage.getItem("vol") ?? 0.5),
  mode: "spotify",
  blocked: isFree(),
};

type Ctx = { context?: string; uris?: string[] };
let lastCtx: Ctx | undefined;
let restored = false;
try {
  const l = JSON.parse(localStorage.getItem("last") ?? "null");
  if (l?.track?.uri) {
    state = { ...state, track: l.track, position: l.position ?? 0, duration: l.track.duration_ms, paused: true };
    lastCtx = l.ctx;
    restored = true;
  }
} catch { }
const persist = () => {
  if (state.track) localStorage.setItem("last", JSON.stringify({ track: state.track, position: getPos(), ctx: lastCtx }));
};
setInterval(() => { if (!state.paused) persist(); }, 3000);
addEventListener("pagehide", persist);
const subs = new Set<() => void>();
export function set(p: Partial<PS>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
  if ("track" in p || "paused" in p) persist();
  if (p.track && needsCover(p.track)) dress(p.track);
}
const dressed = new Set<string>();
function dress(t: Track) {
  if (dressed.has(t.uri)) {
    const known = qc.getQueryData<Img[]>(coverQuery(t).queryKey);
    if (!known?.length || t.album.images === known) return;
  }
  dressed.add(t.uri);
  qc.fetchQuery(coverQuery(t)).then((images) => {
    if (images.length && state.track?.uri === t.uri && state.track.album.images !== images) set({ track: { ...state.track, album: { ...state.track.album, images } } });
  }).catch(() => {});
}
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => subs.delete(cb);
};

export function usePlayer<T>(sel: (s: PS) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state));
}
export const getPos = (s: PS = state) =>
  s.paused ? s.position : Math.min(s.duration || Infinity, s.position + (Date.now() - s.ts));

let player: any;
export type Fade = { on: boolean; sec: number; fadeIn: boolean; curve: "douce" | "lineaire" | "tardive"; pause: boolean; max: number };
let fade: Fade = { on: false, sec: 6, fadeIn: true, curve: "douce", pause: true, max: 100 };
let hush = 1;
let ramping = 0;
let stopping = false;
let sent = -1;
const gain = (v: number) => (v > 0 ? 0.0015 + 0.9985 * (v * fade.max / 100) ** 2 : 0);
const SHAPES = { douce: (x: number) => Math.sin((x * Math.PI) / 2), lineaire: (x: number) => x, tardive: (x: number) => 1 - (1 - x) ** 3 };
export function fadeAt(pos: number, dur: number, f: Fade = fade): number {
  if (!f.on || dur < 10_000) return 1;
  const len = Math.min(f.sec * 1000, dur / 4);
  const out = Math.max(0, Math.min(1, (dur - pos) / len));
  const into = f.fadeIn ? Math.max(0.05, Math.min(1, pos / (len / 2))) : 1;
  return SHAPES[f.curve](Math.min(out, into));
}
let level = 1;
function attenuate(v: number) {
  if (v === level) return;
  level = v;
  invoke("set_level", { level: v }).catch(() => {});
}
function applyVolume(force = false) {
  const v = gain(state.volume) * hush * (state.track ? fadeAt(getPos(), state.duration) : 1);
  if (!force && Math.abs(v - sent) < Math.min(0.0015, sent * 0.1) && (v > 0 || sent === 0)) return;
  sent = v;
  player?.setVolume(v);
  if (audio) audio.volume = v;
  const yt = state.mode === "youtube";
  if (yt) ytVolume(v);
  attenuate(yt && v > 0 && v < 0.01 ? v * 100 : 1);
}
export function setFade(f: Fade) { fade = f; applyVolume(); }
async function keepVolume() {
  const want = sent;
  const v = await player?.getVolume?.();
  if (typeof v === "number" && sent === want && Math.abs(v - want) > 0.004) applyVolume(true);
}
async function ramp(to: number, ms: number) {
  const my = ++ramping, start = hush, t0 = Date.now();
  for (;;) {
    const k = Math.min(1, (Date.now() - t0) / ms);
    hush = start + (to - start) * k;
    applyVolume(k === 1);
    if (k === 1) return true;
    await new Promise((r) => setTimeout(r, 30));
    if (my !== ramping) return false;
  }
}
const unhush = () => { ramping++; hush = 1; };

export function setSleep(v: number | "track" | undefined) {
  set({ sleep: typeof v === "number" ? Date.now() + v * 60_000 : v });
}
setInterval(() => {
  if (state.paused) return;
  applyVolume();
  if (state.sleep === undefined) return;
  const done = state.sleep === "track" ? state.duration > 0 && state.duration - getPos() < 700 : Date.now() >= state.sleep;
  if (done) { const slow = state.sleep !== "track"; set({ sleep: undefined }); stop(slow ? 4000 : 300); }
}, 100);

let pending: { uri: string; until: number } | undefined;
localStorage.removeItem("nopremium");
let noPremium = false;
const PREMIUM = "Spotify refuse la lecture : ce compte n'est pas Premium. Tu peux activer YouTube dans les Paramètres, section « Sans Premium ».";
const useYt = () => state.blocked || (noPremium && ytOn());

function peek() {
  const t = state.track;
  if (!t || t.local || !useYt() || !ytKey() || state.video || state.mode !== "spotify") return;
  findVideo(t).then(({ id, official }) => { if (state.track?.uri === t.uri && !state.video) set({ video: id, official }); }).catch(() => {});
}
const HEARD = 30_000;
let heard = { ms: Infinity, at: Date.now() };

export function initPlayer() {
  if (player) return;
  const switchTo = (on: boolean) => {
    setFree(on);
    if (!!state.blocked === on) return;
    set({ blocked: on, error: undefined, video: undefined, official: undefined });
    qc.resetQueries();
    if (on) peek();
  };
  peek();
  invoke<any>("api_get", { path: "/me", ttl: 0, tag: null }).then((m) => {
    switchTo(false);
    if (typeof m?.product !== "string") return;
    noPremium = m.product !== "premium";
    if (noPremium) peek();
  }).catch((e) => {
    if (!/not registered|403/i.test(String(e))) return;
    noPremium = true;
    switchTo(true);
  });
  ytInit({
    state: (c) => {
      if (state.mode !== "youtube" || hunt.busy || hunt.failed) return;
      if (c === 1) set({ paused: false, position: ytTime(), ts: Date.now(), duration: ytLength() || state.duration });
      else if (c === 2) set({ paused: true, position: ytTime(), ts: Date.now() });
      else if (c === 0) stepYt(1, true);
    },
    error: () => {
      if (hunt.busy || hunt.failed) return;
      set({ error: "Vidéo indisponible : « " + (state.track?.name ?? "") + " ». Passage au titre suivant." });
      stepYt(1, true);
    },
  });
  setInterval(() => {
    const now = Date.now(), gap = now - heard.at;
    heard.at = now;
    if (state.mode !== "youtube" || state.paused || hunt.busy) return;
    set({ position: ytTime(), ts: now });
    if (heard.ms === Infinity || !state.track) return;
    heard.ms += gap;
    if (heard.ms >= Math.min(HEARD, state.duration / 2 || HEARD)) { heard.ms = Infinity; remember(state.track); qc.invalidateQueries({ queryKey: ["recent"] }); }
  }, 1000);
  (window as any).onSpotifyWebPlaybackSDKReady = () => {
    const S = (window as any).Spotify;
    player = new S.Player({
      name: "Rustune",
      volume: gain(state.volume),
      getOAuthToken: (cb: (t: string) => void) => {
        invoke<string>("access_token").then(cb);
      },
    });
    player.addListener("ready", ({ device_id }: any) => { set({ ready: true, deviceId: device_id, error: undefined }); applyVolume(true); });
    player.addListener("not_ready", () => set({ ready: false }));
    player.addListener("initialization_error", ({ message }: any) => {
      if (!useYt()) set({ error: "Lecture indisponible (Widevine/DRM ?) : " + message });
    },
    );
    player.addListener("authentication_error", ({ message }: any) => set({ error: "Authentification : " + message }));
    player.addListener("account_error", () => {
      noPremium = true;
      const t = state.track;
      if (state.mode !== "spotify") return;
      if (ytOn() && (!t || state.paused)) return peek();
      if (ytOn() && t) return void playFree(lastCtx?.context ? { context: lastCtx.context, offset: t.uri, track: t } : { uris: lastCtx?.uris ?? [t.uri], track: t });
      set({ paused: true, error: PREMIUM });
    });
    player.addListener("playback_error", ({ message }: any) => { if (state.mode === "spotify") set({ error: "Lecture : " + message }); });
    player.addListener("player_state_changed", (s: any) => {
      if (!s || state.mode !== "spotify" || stopping) return;
      keepVolume();
      const t = s.track_window.current_track;
      if (!t) return;
      if (pending && t.uri !== pending.uri && Date.now() < pending.until) return;
      pending = undefined;
      restored = false;
      if (!s.paused && state.paused && hush < 1) ramp(1, 200);
      set({
        track: t,
        next: s.track_window.next_tracks ?? [],
        paused: s.paused,
        position: s.position,
        ts: Date.now(),
        duration: s.duration,
        shuffle: s.shuffle,
        repeat: s.repeat_mode,
      });
    });
    player.connect();
  };
  if (ytOnly()) return;
  const sc = document.createElement("script");
  sc.src = "https://sdk.scdn.co/spotify-player.js";
  sc.async = true;
  document.body.appendChild(sc);
}

let asked = 0;
export const plays = () => asked;
export const now = () => state;
type PlayOpts = { uris?: string[]; context?: string; offset?: string; track?: Track; position?: number; list?: Track[] };
export function play(opts: PlayOpts) {
  if (useYt()) return playFree(opts);
  asked++;
  player?.activateElement?.();
  if (!state.deviceId) {
    set({ error: noPremium ? PREMIUM : "Le lecteur se connecte encore, réessaie dans un instant." });
    return Promise.resolve();
  }
  leaveLocal();
  unhush();
  restored = false;
  lastCtx = opts.context ? { context: opts.context } : { uris: opts.uris };
  if (opts.track) pending = { uri: opts.track.uri, until: Date.now() + 2500 };
  if (opts.track)
    set({ track: opts.track, video: undefined, mode: "spotify", paused: false, position: opts.position ?? 0, ts: Date.now(), duration: opts.track.duration_ms });
  applyVolume(true);
  const body: any = opts.context
    ? { context_uri: opts.context, offset: opts.offset ? { uri: opts.offset } : undefined }
    : { uris: opts.uris, offset: opts.offset ? { uri: opts.offset } : undefined };
  if (opts.position) body.position_ms = Math.round(opts.position);
  return send("PUT", `/me/player/play?device_id=${state.deviceId}`, body).catch((e) => {
    pending = undefined;
    set({ error: String(e) });
  });
}

function resume() {
  const t = state.track!, position = state.position;
  if (t.local) return playLocal([t], 0, position);
  const o = lastCtx?.context ? { context: lastCtx.context } : { uris: lastCtx?.uris ?? [t.uri] };
  return play({ ...o, offset: t.uri, track: t, position });
}
async function stop(ms: number) {
  stopping = true;
  const done = !ms || (await ramp(0, ms));
  stopping = false;
  if (!done) return;
  if (state.mode === "local") audio?.pause();
  else if (state.mode === "youtube") { set({ paused: true, position: getPos(), ts: Date.now() }); ytPause(); }
  else { set({ paused: true, position: getPos(), ts: Date.now() }); player?.pause(); }
}
export function toggle() {
  if (state.mode === "youtube") {
    if (hunt.failed) return void playYt(ytq.list, ytq.i, state.position);
    if (!state.paused) { set({ paused: true, position: getPos(), ts: Date.now() }); ytPause(); }
    else { set({ paused: false, ts: Date.now() }); ytResume(); }
    return;
  }
  if (restored) return void resume();
  const ms = fade.pause ? 260 : 0;
  if (!state.paused) {
    set({ paused: true, position: getPos(), ts: Date.now() });
    return void stop(ms);
  }
  if (ms) hush = Math.min(hush, 0.02); else unhush();
  set({ paused: false, ts: Date.now() });
  applyVolume(true);
  if (state.mode === "local") audio!.play(); else player?.resume();
  if (ms) ramp(1, ms);
}
export const next = () => (state.mode === "youtube" ? stepYt(1, false) : state.mode === "local" ? step(1, false) : restored ? undefined : player?.nextTrack());
export const prev = () => {
  if (state.mode === "youtube") return getPos() > 3000 ? seek(0) : stepYt(-1, false);
  if (state.mode === "local") return audio!.currentTime > 3 ? seek(0) : step(-1, false);
  if (!restored) player?.previousTrack();
};
export function seek(ms: number) {
  set({ position: ms, ts: Date.now() });
  if (state.mode === "local") audio!.currentTime = ms / 1000;
  else if (state.mode === "youtube") ytSeek(ms / 1000);
  else if (!restored) player?.seek(ms);
}
export function setVolume(v: number) {
  set({ volume: v });
  localStorage.setItem("vol", String(v));
  applyVolume(true);
}
let lastVol = 0.5;
export function toggleMute() {
  if (state.volume > 0) {
    lastVol = state.volume;
    setVolume(0);
  } else setVolume(lastVol);
}
export function toggleShuffle() {
  const s = !state.shuffle;
  set({ shuffle: s });
  if (state.mode !== "spotify") return;
  send("PUT", `/me/player/shuffle?state=${s}&device_id=${state.deviceId}`).catch(() => set({ shuffle: !s }));
}
export function cycleRepeat() {
  const r = (state.repeat + 1) % 3;
  set({ repeat: r });
  if (state.mode !== "spotify") return;
  send("PUT", `/me/player/repeat?state=${["off", "context", "track"][r]}&device_id=${state.deviceId}`).catch(() => {});
}
export async function addToQueue(t: Track): Promise<boolean> {
  if (state.mode === "youtube" && !t.local) { ytq.list.push(t); set({ next: ytq.list.slice(ytq.i + 1, ytq.i + 101) }); return true; }
  if (t.local) { await setQueue([...queue.list.slice(queue.i + 1), t]); return true; }
  if (state.mode === "local") { set({ error: "Lance d'abord un titre Spotify : sa file est séparée de celle de tes fichiers." }); return false; }
  if (!state.deviceId) { set({ error: noPremium ? PREMIUM : "Le lecteur se connecte encore, réessaie dans un instant." }); return false; }
  try {
    await send("POST", `/me/player/queue?uri=${encodeURIComponent(t.uri)}&device_id=${state.deviceId}`);
    return true;
  } catch (e) {
    set({ error: String(e) });
    return false;
  }
}
export const playNextLocal = (t: Track) => setQueue([t, ...queue.list.slice(queue.i + 1)]);
export const clearError = () => set({ error: undefined });
export const isShuffled = () => state.shuffle;

let audio: HTMLAudioElement | undefined;
let queue: { list: Track[]; i: number } = { list: [], i: 0 };
let blobUrl: string | undefined;

function engine() {
  if (audio) return audio;
  const a = (audio = new Audio());
  a.volume = gain(state.volume) * hush;
  const sync = () => set({ paused: a.paused, position: a.currentTime * 1000, ts: Date.now(), duration: isFinite(a.duration) ? a.duration * 1000 : state.duration });
  for (const e of ["play", "pause", "seeked", "loadedmetadata"]) a.addEventListener(e, sync);
  a.addEventListener("ended", () => step(1, true));
  a.addEventListener("error", () => set({ error: "Fichier audio illisible : " + (state.track?.name ?? "") }));
  return a;
}
function leaveLocal() {
  if (state.mode === "youtube") { ytStop(); set({ mode: "spotify", video: undefined }); return; }
  if (state.mode !== "local") return;
  audio?.pause();
  set({ mode: "spotify" });
}
export async function playLocal(list: Track[], i: number, position = 0, auto = false) {
  if (state.mode === "youtube") ytStop();
  if (!auto) asked++;
  const a = engine();
  const t = list[i];
  const spotifyPlaying = state.mode !== "local" && !restored && !state.paused && !!state.track;
  restored = false;
  pending = undefined;
  unhush();
  if (spotifyPlaying) player?.pause?.();
  queue = { list, i };
  set({ mode: "local", track: t, next: list.slice(i + 1, i + 101), paused: false, position, ts: Date.now(), duration: t.duration_ms });
  applyVolume(true);
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = undefined;
  try {
    if (t.local?.path) a.src = convertFileSrc(t.local.path);
    else {
      const b = await getBlob(t.local!.blob!);
      if (!b) throw new Error("Fichier introuvable");
      a.src = blobUrl = URL.createObjectURL(b);
    }
    if (position) a.currentTime = position / 1000;
    await a.play();
  } catch (e) {
    set({ error: "Lecture du fichier impossible : " + String(e) });
  }
}
function step(d: number, auto: boolean) {
  const { list, i } = queue;
  if (auto && state.repeat === 2) return void playLocal(list, i);
  let n = state.shuffle && list.length > 1 ? (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length : i + d;
  if (n >= list.length || n < 0) {
    if (state.repeat === 1 || !auto) n = (n + list.length) % list.length;
    else return void set({ paused: true });
  }
  return void playLocal(list, n, 0, true);
}

export async function setQueue(list: Track[]) {
  const cur = state.track;
  if (!cur) return;
  if (state.mode === "youtube") {
    ytq = { list: [cur, ...list], i: 0 };
    return set({ next: list });
  }
  if (state.mode === "local") {
    queue = { list: [cur, ...list], i: 0 };
    return set({ next: list });
  }
  const uris = [cur.uri, ...list.map((t) => t.uri)].slice(0, 100);
  const wasPaused = state.paused;
  lastCtx = { uris };
  pending = { uri: cur.uri, until: Date.now() + 3000 };
  set({ next: list });
  try {
    await send("PUT", `/me/player/play?device_id=${state.deviceId}`, { uris, position_ms: Math.round(getPos()) });
    if (wasPaused) player?.pause();
  } catch (e) {
    pending = undefined;
    set({ error: String(e) });
  }
}

const hunt = { turn: 0, busy: false, failed: false };
let ytq: { list: Track[]; i: number } = { list: [], i: 0 };
const trackId = (uri: string) => uri.split(":")[2];
async function listFor(o: PlayOpts): Promise<Track[]> {
  if (o.list?.length) return o.list;
  const d = await import("./data");
  if (o.context) {
    const [, kind, id] = o.context.split(":");
    if (kind === "album") return (await d.loadAlbum(id)).tracks;
    if (kind === "playlist") return (await d.loadPlaylist(id)).tracks;
    if (kind === "artist") return qc.fetchQuery(d.artistSongsQuery({ id, name: "" }));
  }
  const uris = (o.uris ?? []).filter((u) => u.startsWith("spotify:track:")).slice(0, 25);
  const known = o.track ? [o.track] : [];
  const rest = await Promise.all(uris.filter((u) => u !== o.track?.uri).map((u) => get<Track>("/tracks/" + trackId(u), 86_400).catch(() => null)));
  const all = [...known, ...rest.filter(Boolean) as Track[]];
  return uris.map((u) => all.find((t) => t.uri === u)).filter(Boolean) as Track[];
}
export async function playFree(o: PlayOpts) {
  asked++;
  try {
    const list = (await listFor(o)).filter((t) => /^(spotify:track|youtube):/.test(t?.uri ?? "") && !t.local).slice(0, 200);
    if (!list.length) throw new Error("Rien à lire dans cette liste.");
    const at = o.offset ?? o.track?.uri;
    const i = Math.max(0, at ? list.findIndex((t) => t.uri === at) : 0);
    lastCtx = o.context ? { context: o.context } : { uris: o.uris };
    await playYt(list, i, o.position ?? 0);
  } catch (e) {
    set({ error: String((e as Error)?.message ?? e) });
  }
}
async function playYt(list: Track[], i: number, position = 0, auto = false) {
  const t = list[i], turn = ++hunt.turn;
  hunt.busy = true;
  hunt.failed = false;
  if (state.mode === "local") audio?.pause();
  if (state.mode === "youtube") ytPause();
  if (state.mode === "spotify" && !state.paused) player?.pause?.();
  unhush();
  restored = false;
  pending = undefined;
  ytq = { list, i };
  heard = { ms: position ? Infinity : 0, at: Date.now() };
  set({ needKey: false, video: state.track?.uri === t.uri ? state.video : undefined, mode: "youtube", track: t, next: list.slice(i + 1, i + 101), paused: false, position, ts: Date.now(), duration: t.duration_ms, error: undefined });
  try {
    const { id, official } = await findVideo(t);
    if (turn !== hunt.turn || state.mode !== "youtube") return;
    hunt.busy = false;
    await ytPlay(id, position / 1000);
    set({ video: id, official });
    applyVolume(true);
  } catch (e) {
    if (turn !== hunt.turn || state.mode !== "youtube") return;
    hunt.busy = false;
    hunt.failed = true;
    ytStop();
    set({ video: undefined, position, duration: t.duration_ms, ts: Date.now() });
    if ((e as Error)?.message === NOKEY) return void set({ needKey: true, paused: true });
    set({ error: String((e as Error)?.message ?? e), paused: true });
    if (auto && ytq.i + 1 < ytq.list.length && !String((e as Error)?.message).includes("clé") && !String((e as Error)?.message).includes("Quota")) stepYt(1, true);
  }
}
function stepYt(d: number, auto: boolean) {
  const { list, i } = ytq;
  if (auto && state.repeat === 2) return void playYt(list, i);
  let n = state.shuffle && list.length > 1 ? (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length : i + d;
  if (n >= list.length || n < 0) {
    if (state.repeat === 1 || !auto) n = (n + list.length) % list.length;
    else return void set({ paused: true });
  }
  return void playYt(list, n, 0, true);
}
export const playYtList = (list: Track[], i: number) => playYt(list, i);
export const askKey = (v: boolean) => set({ needKey: v });
