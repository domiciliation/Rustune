import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { img } from "./api";
import * as P from "./player";
import { usePlayer, type Track } from "./player";
import { Artists, Btn, Cover, LikeButton, Seek, toggleFullscreen, Transport } from "./components";
import { namesOf } from "./catalog";
import { useCoverColor, useSoftCover } from "./data";
import { useSettings } from "./settings";
import { ytShow } from "./yt";

type Line = { t: number; text: string };
type Lyrics = { synced: string | null; plain: string | null };

export function parseLrc(src: string): Line[] {
  const out: Line[] = [];
  for (const row of src.split(/\r?\n/)) {
    const m = row.match(/^((?:\[\d+:\d+(?:[.:]\d+)?\])+)(.*)$/);
    if (!m) continue;
    for (const [, mm, ss] of m[1].matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)) out.push({ t: (+mm * 60 + parseFloat(ss.replace(":", "."))) * 1000, text: m[2].trim() });
  }
  return out.sort((a, b) => a.t - b.t);
}

const GENERIC = ["Fichier local", "Fichier ajouté"];
export function useLyrics(t?: Track) {
  const q = useQuery({
    queryKey: ["lyrics", t?.uri],
    enabled: !!t,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const ask = (title: string, artist: string) => invoke<Lyrics>("lyrics", { title, artist, album: t!.album?.name ?? "", duration: Math.round(t!.duration_ms / 1000) });
      const who = t!.artists[0]?.name ?? "", clean = namesOf(t!);
      const first = await ask(t!.name, GENERIC.includes(who) ? "" : who);
      return first.synced || first.plain || (clean.title === t!.name && clean.artist === who) ? first : ask(clean.title, clean.artist);
    },
  });
  const lines = useMemo(() => (q.data?.synced ? parseLrc(q.data.synced) : []), [q.data]);
  return { lines, plain: q.data?.plain ?? null, loading: q.isLoading, failed: q.isError };
}

export const activeAt = (lines: Line[], ms: number) => {
  let lo = 0, hi = lines.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (lines[m].t <= ms + 120) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
};

function Visualizer({ style, paused }: { style: "bars" | "waves"; paused: boolean }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const live = useRef({ paused, style });
  live.current = { paused, style };
  useEffect(() => {
    const c = cv.current!, g = c.getContext("2d")!;
    let raf = 0, amp = 0, t = 0, last = performance.now();
    const N = 56, ph = Array.from({ length: N }, (_, i) => Math.sin(i * 12.9898) * 43758.5453 % 1);
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 32) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const { paused: p, style: st } = live.current;
      amp += ((p ? 0.04 : 1) - amp) * Math.min(1, dt * 4);
      t += dt;
      const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio);
      const beat = 0.65 + 0.35 * Math.pow(Math.abs(Math.sin(t * Math.PI * 1.9)), 3);
      const lvl = (i: number) => {
        const x = i / (N - 1), body = Math.pow(1 - Math.abs(x - 0.5) * 1.15, 1.4);
        const wob = 0.5 + 0.5 * Math.sin(t * (1.3 + (Math.abs(ph[i]) * 3)) + ph[i] * 40) * Math.sin(t * 0.7 + i * 0.4);
        return amp * beat * (0.12 + 0.88 * body * (0.35 + 0.65 * wob));
      };
      g.clearRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,.55)";
      if (st === "bars") {
        const bw = w / N;
        for (let i = 0; i < N; i++) { const bh = Math.max(2, lvl(i) * h); g.beginPath(); g.roundRect(i * bw + bw * 0.18, h - bh, bw * 0.64, bh, bw * 0.3); g.fill(); }
      } else {
        for (let k = 0; k < 3; k++) {
          g.fillStyle = `rgba(255,255,255,${0.22 - k * 0.05})`;
          g.beginPath(); g.moveTo(0, h);
          for (let x = 0; x <= 80; x++) {
            const u = x / 80, i = Math.min(N - 1, Math.round(u * (N - 1)));
            const y = h - (lvl(i) * 0.7 + 0.05 * amp) * h * (1 - k * 0.22) - Math.sin(u * 7 + t * (1.2 + k * 0.5) + k) * 6 * devicePixelRatio * amp;
            g.lineTo(u * w, y);
          }
          g.lineTo(w, h); g.closePath(); g.fill();
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={cv} className="viz" aria-hidden />;
}

function Clip() {
  const spot = useRef<HTMLDivElement>(null);
  useEffect(() => ytShow(spot.current!), []);
  return <div className="clip" ref={spot} />;
}

export function FullPlayer({ start, onClose }: { start: "cover" | "lyrics"; onClose: () => void }) {
  const track = usePlayer((s) => s.track);
  const paused = usePlayer((s) => s.paused);
  const { animations, viz } = useSettings();
  const color = useCoverColor(img(track?.album.images, 64));
  const soft = useSoftCover(img(track?.album.images, 300), 5, 0.62, 1.8);
  const { lines, plain, loading, failed } = useLyrics(track);
  const youtube = usePlayer((s) => s.mode === "youtube" && !!s.video);
  const video = usePlayer((s) => s.mode === "youtube" && !!s.official);
  const [view, setView] = useState(start);
  const [clip, setClipRaw] = useState(localStorage.getItem("clip") === "1");
  const setClip = (v: boolean) => { localStorage.setItem("clip", v ? "1" : "0"); setClipRaw(v); };
  const showClip = video && clip;
  const [pos, setPos] = useState(P.getPos());
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  useEffect(() => {
    setPos(P.getPos());
    if (paused || !lines.length) return;
    const id = setInterval(() => { if (!document.hidden) setPos(P.getPos()); }, 150);
    return () => clearInterval(id);
  }, [paused, lines, track?.uri]);

  const at = lines.length ? activeAt(lines, pos) : -1;
  useEffect(() => {
    if (view !== "lyrics") return;
    box.current?.querySelector<HTMLElement>(".l.on")?.scrollIntoView({ block: "center", behavior: animations ? "smooth" : "auto" });
  }, [at, view, animations, lines]);

  if (!track) return null;
  const none = !loading && !lines.length && !plain;
  return (
    <div className={`full v-${view}${paused ? " paused" : ""}${showClip ? " withclip" : ""}`} style={{ ["--c" as any]: color, ["--cv" as any]: soft ? `url("${soft}")` : "none" }} role="dialog" aria-label="Pochette et paroles">
      {viz.on && animations && !showClip && <Visualizer style={viz.style} paused={paused} />}
      <header>
        <Btn n="x" s={22} label="Fermer (Échap)" onClick={onClose} />
        <span className="grow" />
        {youtube && !video && <span className="noclip">Pas de clip officiel trouvé</span>}
        {video && <button className="chip" onClick={() => { setClip(!clip); }}>{showClip ? "Masquer le clip" : "Afficher le clip"}</button>}
        <button className="chip" onClick={() => setView(view === "cover" ? "lyrics" : "cover")}>{view === "cover" ? "Afficher les paroles" : "Masquer les paroles"}</button>
        <Btn n="full" s={20} label="Plein écran Windows" onClick={toggleFullscreen} />
      </header>
      <div className="stage">
        <div className="fcol">
          {showClip ? <Clip /> : <div className="fart"><Cover images={track.album.images} size={640} /></div>}
          <div className="fmeta">
            <div className="meta"><div className="fname">{track.name}</div><div className="fsub"><Artists list={track.artists} /></div></div>
            <LikeButton track={track} s={20} />
          </div>
          <Seek />
          <Transport big />
          {view === "cover" && (
            <div className="now-line" aria-live="polite">
              {lines.length ? <><p className="cur" key={at}>{lines[Math.max(at, 0)]?.text || "♪"}</p><p>{lines[at + 1]?.text}</p></> : <p>{loading ? "Recherche des paroles…" : none || failed ? "Pas de paroles trouvées pour ce titre." : "Paroles non synchronisées : clique sur « Afficher les paroles »."}</p>}
            </div>
          )}
        </div>
        {view === "lyrics" && (
          <div className="lyrics" ref={box}>
            {lines.length
              ? lines.map((l, i) => <p key={i} className={"l" + (i === at ? " on" : "")} onClick={() => P.seek(l.t)}>{l.text || "♪"}</p>)
              : plain ? plain.split("\n").map((l, i) => <p key={i} className="l plain">{l || "\u00a0"}</p>)
              : <p className="l plain">{loading ? "Recherche des paroles…" : "Pas de paroles trouvées pour ce titre."}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
