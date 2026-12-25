import { useSyncExternalStore } from "react";
import type { Track } from "./player";

export const NOKEY = "nokey";
const keySubs = new Set<() => void>();
export const ytKey = () => localStorage.getItem("ytkey") ?? "";
export const setYtKey = (k: string) => {
  if (k.trim()) localStorage.setItem("ytkey", k.trim()); else localStorage.removeItem("ytkey");
  keySubs.forEach((f) => f());
};
export const useYtKey = () => useSyncExternalStore((f) => { keySubs.add(f); return () => keySubs.delete(f); }, ytKey);
export const KEY_PATTERN = /AIza[0-9A-Za-z_-]{35}/;
export const ytOn = () => localStorage.getItem("yton") === "1";
export const setYtOn = (on: boolean) => localStorage.setItem("yton", on ? "1" : "0");

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\(.*?\)|\[.*?\]|feat\.?.*$/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const seconds = (iso: string) => {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso) ?? [];
  return (+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0);
};

const tight = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const EXTRA = /(officiel(?:le)?|official|vevo|topic|musique|music|channel|chaine|tv)$/;
function ownerOf(channel: string) {
  let c = tight(channel);
  for (let next = c.replace(EXTRA, ""); next && next !== c; next = c.replace(EXTRA, "")) c = next;
  return c;
}
export const isOfficial = (channel: string, artists: { name: string }[]) => {
  const c = tight(channel), o = ownerOf(channel);
  return artists.some((a) => { const n = tight(a.name); return !!n && (c === n || o === n || o === ownerOf(a.name)); });
};
const ask = async (path: string) => {
  const key = ytKey();
  if (!key) throw new Error(NOKEY);
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${key}`).then((x) => x.json());
  if (r.error) throw new Error(r.error.errors?.[0]?.reason === "quotaExceeded" ? "Quota YouTube du jour épuisé : réessaie demain." : "YouTube : " + (r.error.message ?? "erreur"));
  return r;
};
const decode = (s: string) => new DOMParser().parseFromString(s, "text/html").documentElement.textContent ?? s;
type Found = { id: string; name: string; channel: string; by: string };
const lookup = async (q: string, more = ""): Promise<Found[]> =>
  ((await ask(`search?part=snippet&type=video&videoEmbeddable=true&videoSyndicated=true&safeSearch=none&maxResults=25&q=${encodeURIComponent(q)}${more}`)).items ?? [])
    .map((i: any) => ({ id: i.id.videoId, name: decode(i.snippet.title), channel: decode(i.snippet.channelTitle), by: i.snippet.channelId }));

const slot = (artist: { name: string }) => "ychs:" + tight(artist.name);
const savedChannels = (artist: { name: string }) => (localStorage.getItem(slot(artist)) ?? "").split(",").filter(Boolean);
const saveChannels = (artist: { name: string }, ids: string[]) => { if (ids.length) localStorage.setItem(slot(artist), [...new Set(ids)].slice(0, 3).join(",")); };
async function findChannels(artist: { name: string }): Promise<string[]> {
  const r = await ask(`search?part=snippet&type=channel&safeSearch=none&maxResults=10&q=${encodeURIComponent(artist.name)}`);
  const ids = (r.items ?? []).filter((i: any) => !/ - topic$/i.test(i.snippet.title) && isOfficial(decode(i.snippet.title), [artist])).map((i: any) => i.id.channelId as string);
  if (ids.length) return ids.slice(0, 3);
  return [...new Set((await lookup(artist.name)).filter((v) => !/ - topic$/i.test(v.channel) && isOfficial(v.channel, [artist])).map((v) => v.by))].slice(0, 3);
}
const uploads = async (channels: string[]): Promise<Found[]> =>
  (await Promise.all(channels.map(async (c) => {
    const out: Found[] = [];
    let page = "";
    for (let n = 0; n < 2; n++) {
      const r = await ask(`playlistItems?part=snippet&maxResults=50&playlistId=UU${c.slice(2)}${page}`).catch(() => null);
      for (const i of r?.items ?? []) out.push({ id: i.snippet.resourceId.videoId, name: decode(i.snippet.title), channel: decode(i.snippet.videoOwnerChannelTitle ?? i.snippet.channelTitle), by: c });
      if (!r?.nextPageToken) break;
      page = "&pageToken=" + r.nextPageToken;
    }
    return out;
  }))).flat();

export type Video = { id: string; official: boolean };
export async function findVideo(t: Track): Promise<Video> {
  if (t.uri.startsWith("youtube:")) return { id: t.uri.slice(8), official: isOfficial(t.artists[0]?.name ?? "", t.artists) };
  const cached = localStorage.getItem("yo:" + t.uri);
  if (cached && cached[0] !== "0") return { id: cached.slice(2), official: cached[0] === "1" };
  const title = plain(t.name) || tight(t.name), want = t.duration_ms / 1000, lead = t.artists[0];
  const bad = /\b(live|concert|remix|cover|karaoke|reaction|slowed|sped|instrumental|teaser|extrait|8d)\b/i;
  const fits = (v: Found) => (plain(v.name) || tight(v.name)).includes(title) && (!bad.test(v.name) || bad.test(t.name));
  const good = (v: Found) => fits(v) && isOfficial(v.channel, t.artists);
  const named = (v: Found) => t.artists.some((a) => { const n = tight(a.name); return !!n && tight(v.name + v.channel).includes(n); });
  const best = async (list: Found[], official: boolean): Promise<Video | undefined> => {
    let pool = [...new Map(list.filter(official ? good : (v) => fits(v) || named(v)).map((v) => [v.id, v])).values()].slice(0, 50);
    if (!pool.length) return;
    const d = await ask(`videos?part=contentDetails,status&id=${pool.map((v) => v.id).join(",")}`);
    const len = new Map<string, number>((d.items ?? []).filter((v: any) => v.status?.embeddable !== false).map((v: any) => [v.id, seconds(v.contentDetails.duration)]));
    const gapOf = (v: Found) => Math.abs((len.get(v.id) ?? 0) - want);
    pool = pool.filter((v) => (len.get(v.id) ?? 0) >= want * 0.6 && (official || (fits(v) && named(v)) || gapOf(v) <= 3));
    if (!pool.length) return;
    const score = (v: Found) =>
      (fits(v) ? 0 : 60) + Math.min(gapOf(v) / 2, 60) + (/\bclip\b|official (music )?video|vevo/i.test(v.name + " " + v.channel) && official ? -14 : 0) + (/ - topic$/i.test(v.channel) ? 6 : 0) + (/\b(lyrics?|paroles|visualizer|audio)\b/i.test(v.name) ? 4 : 0);
    const top = pool.sort((a, b) => score(a) - score(b))[0];
    localStorage.setItem("yo:" + t.uri, (official ? "1:" : "2:") + top.id);
    if (official && lead && !/ - topic$/i.test(top.channel) && isOfficial(top.channel, [lead])) saveChannels(lead, [top.by, ...savedChannels(lead)]);
    return { id: top.id, official };
  };
  const known = lead ? savedChannels(lead) : [];
  let hit = known.length ? await best(await uploads(known), true) : undefined;
  if (hit) return hit;
  const list = await lookup(`${t.artists.slice(0, 2).map((a) => a.name).join(" ")} ${t.name}`);
  hit = await best(list, true);
  if (hit) return hit;
  if (lead) {
    const seen = list.filter((v) => !/ - topic$/i.test(v.channel) && isOfficial(v.channel, [lead])).map((v) => v.by);
    let channels = [...new Set([...known, ...seen])];
    if (!channels.length) channels = await findChannels(lead);
    saveChannels(lead, channels);
    const fresh = channels.filter((c) => !known.includes(c)).slice(0, 3);
    hit = fresh.length ? await best(await uploads(fresh), true) : undefined;
    if (!hit && channels.length) hit = await best(await lookup(t.name, `&channelId=${channels[0]}`), true);
    if (hit) return hit;
  }
  hit = await best(list, false);
  if (hit) return hit;
  throw new Error("Aucune vidéo trouvée pour « " + t.name + " ».");
}

type Events = { state: (s: number) => void; error: (code: number) => void };
let yt: any;
let ready: Promise<void> | undefined;
let box: HTMLDivElement | undefined;
let events: Events | undefined;
let queued: { id: string; at: number } | undefined;

function host() {
  if (box) return box;
  box = document.createElement("div");
  box.className = "ytbox";
  const inner = document.createElement("div");
  inner.id = "ytp";
  box.appendChild(inner);
  document.body.appendChild(box);
  return box;
}
function boot(): Promise<void> {
  if (ready) return ready;
  host();
  ready = new Promise((ok) => {
    const make = () => {
      yt = new (window as any).YT.Player("ytp", {
        width: 256,
        height: 144,
        playerVars: { autoplay: 1, controls: 0, disablekb: 1, iv_load_policy: 3, rel: 0, playsinline: 1, origin: location.origin },
        events: {
          onReady: () => { level(); ok(); if (queued) { yt.loadVideoById(queued.id, queued.at); queued = undefined; level(); } },
          onStateChange: (e: any) => { if (e.data === 1) { yt.unloadModule?.("captions"); level(); } events?.state(e.data); },
          onError: (e: any) => events?.error(e.data),
        },
      });
    };
    if ((window as any).YT?.Player) return make();
    (window as any).onYouTubeIframeAPIReady = make;
    const sc = document.createElement("script");
    sc.src = "https://www.youtube.com/iframe_api";
    sc.async = true;
    document.body.appendChild(sc);
  });
  return ready;
}
export function ytShow(spot: HTMLElement): () => void {
  const el = host();
  let raf = 0, last = "", settle = performance.now() + 900;
  const place = () => {
    raf = performance.now() < settle ? requestAnimationFrame(place) : 0;
    const r = spot.getBoundingClientRect(), css = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    if (css !== last) el.style.cssText = last = css;
    if (document.activeElement?.id === "ytp") setTimeout(() => (document.activeElement as HTMLElement | null)?.blur(), 200);
  };
  const again = () => { settle = performance.now() + 900; if (!raf) place(); };
  const size = new ResizeObserver(again);
  size.observe(spot);
  size.observe(document.body);
  const timer = setInterval(() => { if (!raf && !document.hidden) place(); }, 500);
  el.classList.add("on");
  place();
  return () => { cancelAnimationFrame(raf); clearInterval(timer); size.disconnect(); el.classList.remove("on"); el.style.cssText = ""; };
}
const LOOP = 10, LEAD = 5;
export function ytLoop(spot: HTMLElement, id: string, length: number, show: (on: boolean) => void): () => void {
  type Layer = { p: any; el: HTMLElement; ready: boolean; rolling: boolean };
  const layers: Layer[] = [];
  const fit = () => spot.style.setProperty("--k", String(Math.max(0.1, spot.clientHeight * 1.36 / 360)));
  const size = new ResizeObserver(fit);
  size.observe(spot);
  fit();
  const pick = (len: number) => Math.max(LEAD, Math.floor((len * 0.8 - LOOP - LEAD) * (0.15 + Math.random() * 0.85)));
  let dead = false, from = pick(length), front = -1, timer = 0, fitted = false;
  const roll = (l: Layer) => { l.rolling = true; l.p.mute(); l.p.seekTo(from - LEAD, true); l.p.playVideo(); };
  const add = () => {
    const lead = !layers.length;
    const el = document.createElement("div"), inner = document.createElement("div");
    el.className = lead ? "layer early" : "layer";
    el.appendChild(inner);
    spot.appendChild(el);
    const l: Layer = { p: null, el, ready: false, rolling: lead };
    l.p = new (window as any).YT.Player(inner, {
      videoId: id,
      playerVars: { autoplay: lead ? 1 : 0, start: lead ? from : 0, mute: 1, controls: 0, disablekb: 1, iv_load_policy: 3, rel: 0, playsinline: 1, origin: location.origin },
      events: {
        onReady: () => { l.ready = true; l.p.mute(); if (lead) l.p.playVideo(); },
        onStateChange: (e: any) => { if (e.data === 1) l.p.unloadModule?.("captions"); },
        onError: () => { clearInterval(timer); show(false); },
      },
    });
    layers.push(l);
  };
  const tick = () => {
    const first = layers[0];
    if (!fitted) {
      const len = first.ready ? first.p.getDuration?.() ?? 0 : 0;
      if (!len) return;
      fitted = true;
      if (len < LOOP + LEAD * 2) return clearInterval(timer);
      if (from + LOOP + 2 > len) { from = Math.min(pick(len), Math.floor(len) - LOOP - 2); roll(first); }
    }
    const at = (l: Layer): number => l.p.getCurrentTime?.() ?? 0;
    const inside = (l: Layer) => at(l) >= from && at(l) < from + LOOP;
    if (front < 0) {
      if (at(first) < from + 0.4 || !inside(first) || first.p.getPlayerState?.() !== 1) return;
      front = 0;
      setTimeout(() => first.el.classList.remove("early"), 3400);
      if (layers.length < 2) add();
      first.el.classList.add("on");
      return show(true);
    }
    const now = layers[front], other = layers[1 - front];
    if (!other?.ready) { if (at(now) >= from + LOOP * 2) { front = -1; now.el.classList.remove("on"); show(false); roll(now); } return; }
    if (!other.rolling && at(now) >= from + LOOP - LEAD) roll(other);
    if (other.rolling && inside(other) && other.p.getPlayerState?.() === 1 && at(now) >= from + LOOP - 0.5) {
      other.el.classList.add("on");
      now.el.classList.remove("on");
      now.rolling = false;
      front = 1 - front;
      setTimeout(() => { if (!dead && !now.rolling) now.p.pauseVideo?.(); }, 700);
    }
  };
  boot().then(() => {
    if (dead) return;
    add();
    timer = window.setInterval(tick, 200);
  });
  return () => { dead = true; size.disconnect(); clearInterval(timer); layers.forEach((l) => l.p?.destroy?.()); spot.replaceChildren(); };
}
export function ytInit(e: Events) { events = e; }
export async function ytPlay(id: string, at: number) {
  if (!yt?.loadVideoById) {
    queued = { id, at };
    await boot();
    return;
  }
  yt.loadVideoById(id, at);
  level();
}
export const ytPause = () => yt?.pauseVideo?.();
export const ytResume = () => yt?.playVideo?.();
export const ytSeek = (s: number) => yt?.seekTo?.(s, true);
let want = 100;
const level = () => yt?.setVolume?.(want);
export const ytVolume = (v: number) => { want = v > 0 ? Math.max(1, Math.round(Math.min(1, v) * 100)) : 0; level(); };
export const ytTime = (): number => (yt?.getCurrentTime?.() ?? 0) * 1000;
export const ytLength = (): number => (yt?.getDuration?.() ?? 0) * 1000;
export function ytStop() {
  queued = undefined;
  if (!yt) return;
  yt.destroy?.();
  yt = undefined;
  ready = undefined;
  box?.remove();
  box = undefined;
}

export async function checkYtKey(key: string): Promise<string | null> {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=id&chart=mostPopular&maxResults=1&key=${key}`).then((x) => x.json()).catch(() => null);
  if (!r) return "YouTube ne répond pas : vérifie ta connexion.";
  if (!r.error) return null;
  const why = r.error.errors?.[0]?.reason ?? "";
  if (why === "quotaExceeded") return null;
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(why + JSON.stringify(r.error.details ?? ""))) return "La clé existe, mais l'API YouTube n'est pas encore activée. Active-la, attends une minute, puis réessaie.";
  return "Google refuse cette clé : " + (r.error.message ?? "erreur");
}
