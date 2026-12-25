import { memo, useContext, createContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useQuery } from "@tanstack/react-query";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { get, img, fmtTime } from "./api";
import { useSettings, useSpot, type BarItem } from "./settings";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faBan, faTowerBroadcast, faBarsStaggered, faEllipsis, faHeart, faMicrophone, faMoon, faBackward, faBackwardStep, faForwardStep, faPlus, faCompactDisc, faDownLeftAndUpRightToCenter, faLink, faUpRightAndDownLeftFromCenter, faUser, faChevronDown, faChevronLeft, faChevronRight, faChevronUp, faCircleCheck, faCirclePlus, faExpand, faFolderOpen,
  faForward, faGear, faHouse, faListUl, faMagnifyingGlass, faMinus, faPause, faPlay, faRepeat, faShuffle, faSquarePlus, faStar, faTableColumns,
  faVolumeHigh, faVolumeLow, faVolumeXmark, faWindowRestore, faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { faClock, faMessage, faStar as faStarLine, faWindowMaximize } from "@fortawesome/free-regular-svg-icons";
import * as P from "./player";
import { usePlayer, type Track } from "./player";
import { openTrackMenu, queueTrack } from "./Menu";
import { useVisible, artistsOf, idOf, useGo, useSaved, useTrackLiked } from "./data";
import { ytLoop } from "./yt";

const ICONS = {
  back: faChevronLeft, fwd: faChevronRight, up: faChevronUp, down: faChevronDown, home: faHouse, search: faMagnifyingGlass, side: faTableColumns,
  shuffle: faShuffle, repeat: faRepeat, repeat1: faRepeat, queue: faListUl, panel: faWindowRestore,
  vol: faVolumeHigh, volLow: faVolumeLow, mute: faVolumeXmark, full: faExpand,
  add: faCirclePlus, check: faCircleCheck, addq: faSquarePlus, clock: faClock,
  play: faPlay, pause: faPause, next: faForward, prev: faBackward, star: faStar, starLine: faStarLine,
  gear: faGear, lyrics: faMessage, folder: faFolderOpen, top: faChevronUp,
  heart: faHeart, mic: faMicrophone, more: faEllipsis, moon: faMoon, radio: faTowerBroadcast, list: faBarsStaggered,
  stepNext: faForwardStep, stepPrev: faBackwardStep, arrowDown: faChevronDown, plus: faPlus,
  mini: faDownLeftAndUpRightToCenter, grow: faUpRightAndDownLeftFromCenter, disc: faCompactDisc, user: faUser, link: faLink,
  ban: faBan, x: faXmark, min: faMinus, max: faWindowMaximize,
} satisfies Record<string, IconDefinition>;
export type IconName = keyof typeof ICONS;
export const Icon = ({ n, s = 20 }: { n: IconName; s?: number | string }) => {
  const px = typeof s === "number" ? Math.round(s * 0.78) : s;
  const icon = <FontAwesomeIcon icon={ICONS[n]} style={{ width: px, height: px }} aria-hidden />;
  return n === "repeat1" ? <span className="rep1">{icon}<b>1</b></span> : icon;
};

export const Btn = ({ n, s, label, on, ...p }: { n: IconName; s?: number; label: string; on?: boolean; onClick?: () => void; disabled?: boolean; className?: string }) => (
  <button {...p} className={`ib ${p.className ?? ""}${on ? " on" : ""}`} title={label} aria-label={label}><Icon n={n} s={s} /></button>
);

export const Cover = memo(function Cover({ images, size = 64, cls = "" }: { images?: any[]; size?: number; cls?: string }) {
  const src = img(images, size);
  return src ? <img className={"cover " + cls} src={src} loading="lazy" decoding="async" draggable={false} alt="" /> : <div className={"cover " + cls} />;
});
export const LikedCover = ({ cls = "" }: { cls?: string }) => useSpot() ? <div className={"cover glyph likedg " + cls}><Icon n="heart" s="42%" /></div> : <GlyphCover n="star" cls={cls} />;
export const useLikedName = () => (useSpot() ? "Titres likés" : "Titres favoris");
export const GlyphCover = ({ n, cls = "" }: { n: IconName; cls?: string }) => <div className={"cover glyph " + cls}><Icon n={n} s="46%" /></div>;

export function Artists({ list, plain }: { list: { name: string; id?: string; uri?: string }[]; plain?: boolean }) {
  const go = useGo();
  if (plain) return <>{list.map((a) => a.name).join(", ")}</>;
  return (
    <>
      {list.map((a, k) => (
        <span key={k}>
          {k > 0 && ", "}
          <span className="link" onClick={(e) => { e.stopPropagation(); if (idOf(a)) go({ k: "artist", id: idOf(a) }); }}>{a.name}</span>
        </span>
      ))}
    </>
  );
}

export function LikeButton({ track, s = 18 }: { track: Track; s?: number }) {
  const [on, toggle] = useTrackLiked(track);
  const spot = useSpot(), name = useLikedName();
  if (track.local) return null;
  return <Btn n={spot ? (on ? "check" : "add") : on ? "star" : "starLine"} s={s} on={on} className="like" onClick={toggle} label={`${on ? "Retirer des" : "Ajouter aux"} ${name.replace(/^T/, "t")}`} />;
}

export const Scroller = createContext<RefObject<HTMLDivElement>>({ current: null });

type RowProps = { t: Track; i: number; onPlay: (i: number) => void; showAlbum: boolean; style?: CSSProperties };
const Row = memo(function Row({ t, i, onPlay, showAlbum, style }: RowProps) {
  const go = useGo();
  const spot = useSpot();
  const e = t.explicit && <span className="e" title="Explicite">E</span>;
  const active = usePlayer((s) => s.track?.uri === t.uri);
  const playing = usePlayer((s) => !s.paused && s.track?.uri === t.uri);
  return (
    <div className={`row${showAlbum ? " wide" : ""}${active ? " active" : ""}${i % 2 ? "" : " odd"}`} style={style} onDoubleClick={() => onPlay(i)} onContextMenu={(e) => openTrackMenu(e, t, () => onPlay(i))}>
      <button className="idx" onClick={() => (active ? P.toggle() : onPlay(i))} aria-label={playing ? "Pause" : `Lire ${t.name}`}>
        <span className="n">{playing ? <span className="eq" aria-hidden><i /><i /><i /></span> : i + 1}</span>
        <span className="p"><Icon n={playing ? "pause" : "play"} s={16} /></span>
      </button>
      <div className="cell">
        {showAlbum && <Cover images={t.album?.images} cls="c40" />}
        <div className="meta">
          <div className="title">{t.name}{!spot && e}</div>
          <div className="sub">{spot && e}<Artists list={t.artists} /></div>
        </div>
      </div>
      {showAlbum && <div className="sub"><span className="link" onClick={() => idOf(t.album) && go({ k: "album", id: idOf(t.album) })}>{t.album?.name}</span></div>}
      <div className="acts">
        {!t.local && <Btn n="addq" s={18} className="hov" label="Ajouter à la file" onClick={() => queueTrack(t)} />}
        <LikeButton track={t} />
        <span className="dur">{fmtTime(t.duration_ms)}</span>
      </div>
    </div>
  );
});

const ROW = { apple: [52, 42], spotify: [48, 38] };
export function TrackList({ tracks, context, showAlbum = true, header = false }: { tracks: Track[]; context?: string; showAlbum?: boolean; header?: boolean }) {
  const live = useRef({ tracks, context });
  live.current = { tracks, context };
  const onPlay = useRef((i: number) => {
    const { tracks, context } = live.current;
    const t = tracks[i];
    if (t.local) return void P.playLocal(tracks, i);
    P.play(context ? { context, offset: t.uri, track: t } : { uris: tracks.slice(i, i + 100).map((x) => x.uri), track: t });
  }).current;
  return (
    <div className="tracks">
      {header && (
        <div className={"row head" + (showAlbum ? " wide" : "")}>
          <span className="idx">#</span><span>Titre</span>{showAlbum && <span>Album</span>}
          <span className="acts"><span className="dur"><Icon n="clock" s={16} /></span></span>
        </div>
      )}
      {tracks.length > 60
        ? <VirtualRows tracks={tracks} showAlbum={showAlbum} onPlay={onPlay} />
        : tracks.map((t, i) => <Row key={t.uri + i} t={t} i={i} showAlbum={showAlbum} onPlay={onPlay} />)}
    </div>
  );
}

function VirtualRows({ tracks, showAlbum, onPlay }: { tracks: Track[]; showAlbum: boolean; onPlay: (i: number) => void }) {
  const scroller = useContext(Scroller);
  const ref = useRef<HTMLDivElement>(null);
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    const sc = scroller.current;
    if (sc && ref.current) setMargin(ref.current.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop);
  }, [scroller, tracks]);
  const look = useSettings();
  const row = ROW[look.theme][look.compact ? 1 : 0];
  const v = useVirtualizer({ count: tracks.length, getScrollElement: () => scroller.current, estimateSize: () => row, overscan: 8, scrollMargin: margin });
  useEffect(() => v.measure(), [row]);
  return (
    <div ref={ref} style={{ height: v.getTotalSize(), position: "relative" }}>
      {v.getVirtualItems().map((vi) => (
        <Row key={vi.index} t={tracks[vi.index]} i={vi.index} showAlbum={showAlbum} onPlay={onPlay}
          style={{ position: "absolute", inset: "0 0 auto", transform: `translateY(${vi.start - margin}px)` }} />
      ))}
    </div>
  );
}

export function Card({ images, cover, title, sub, onClick, onHover, onPlay, onMenu, round }: {
  images?: any[]; cover?: ReactNode; title?: string; sub?: string; onClick: () => void; onHover?: () => void; onPlay?: () => void; onMenu?: (e: MouseEvent) => void; round?: boolean;
}) {
  return (
    <div className={"card" + (round ? " center" : "")} onClick={onClick} onMouseEnter={onHover} onContextMenu={onMenu}>
      <div className="art">
        {cover ?? <Cover images={images} size={300} cls={round ? "round" : ""} />}
        {onPlay && <button className="cta" aria-label={`Lire ${title}`} onClick={(e) => { e.stopPropagation(); onPlay(); }}><Icon n="play" s={18} /></button>}
      </div>
      {title && <div className="title">{title}</div>}
      <div className={"sub" + (title ? "" : " two")}>{sub}</div>
    </div>
  );
}

export function Shelf({ title, kicker, children, tall }: { title: string; kicker?: string; children: ReactNode[]; tall?: boolean }) {
  const spot = useSpot();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  if (!children.length) return null;
  const more = children.length > (tall ? 3 : 4);
  const slide = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.8, behavior: useSettings.getInitial().animations ? "smooth" : "auto" });
  return (
    <section>
      <div className="shead">
        {spot ? <><div>{kicker && <span className="kicker">{kicker}</span>}<h2>{title}</h2></div>{more && <button className="all" onClick={() => setOpen(!open)}>{open ? "Réduire" : "Tout afficher"}</button>}</> : <h2>{more ? <button className="htog" title={open ? "Réduire" : "Tout afficher"} aria-expanded={open} onClick={() => setOpen(!open)}>{title}<Icon n="fwd" s={15} /></button> : title}</h2>}
      </div>
      <div className="shelfbox">
        <div ref={ref} className={(open ? "grid" : "shelf") + (tall ? " tall" : "")}>{children}</div>
        {more && !open && <>
          <button className="arrow l" aria-label={`${title} : reculer`} onClick={() => slide(-1)}><Icon n="back" s={16} /></button>
          <button className="arrow r" aria-label={`${title} : avancer`} onClick={() => slide(1)}><Icon n="fwd" s={16} /></button>
        </>}
      </div>
    </section>
  );
}

export function Seek({ times = true }: { times?: boolean }) {
  const playing = usePlayer((s) => !s.paused);
  const duration = usePlayer((s) => s.duration);
  const ts = usePlayer((s) => s.ts);
  const [pos, setPos] = useState(P.getPos());
  const drag = useRef<number | null>(null);
  useEffect(() => {
    if (drag.current === null) setPos(P.getPos());
    if (!playing) return;
    const id = setInterval(() => { if (drag.current === null && !document.hidden) setPos(P.getPos()); }, 1000);
    return () => clearInterval(id);
  }, [playing, duration, ts]);
  const max = duration || 1;
  const val = Math.min(pos, max);
  const commit = () => { if (drag.current !== null) P.seek(drag.current); drag.current = null; };
  return (
    <div className="seek">
      {times && <span>{fmtTime(val)}</span>}
      <input type="range" aria-label="Position" min={0} max={max} value={val} style={{ ["--p" as any]: `${(val / max) * 100}%` }}
        onChange={(e) => { drag.current = +e.target.value; setPos(+e.target.value); }} onPointerUp={commit} onKeyUp={commit} />
      {times && <span>{fmtTime(duration)}</span>}
    </div>
  );
}

export async function toggleFullscreen() {
  const w = getCurrentWindow();
  await w.setFullscreen(!(await w.isFullscreen()));
}

export function PlayerBar({ panel, onPanel, onLyrics, onCover, onMini }: { panel: "now" | "queue" | null; onPanel: (p: "now" | "queue") => void; onLyrics: () => void; onCover: () => void; onMini: () => void }) {
  const go = useGo();
  const { bar, theme } = useSettings();
  const shown = (k: string) => !bar.hidden.includes(k);
  const track = usePlayer((s) => s.track);
  const volume = usePlayer((s) => s.volume);
  const items: Record<BarItem, ReactNode> = {
    lyrics: <Btn key="lyrics" n={theme === "spotify" ? "mic" : "lyrics"} s={20} label="Paroles" onClick={onLyrics} />,
    panel: <Btn key="panel" n="panel" s={20} on={panel === "now"} label="Titre en cours" onClick={() => onPanel("now")} />,
    queue: <Btn key="queue" n="queue" s={20} on={panel === "queue"} label="File d'attente" onClick={() => onPanel("queue")} />,
    volume: (
      <span className="vol" key="volume">
        <Btn n={volume === 0 ? "mute" : volume < 0.5 ? "volLow" : "vol"} s={20} label={volume === 0 ? "Remettre le son (K)" : "Couper le son (K)"} onClick={P.toggleMute} />
        <input type="range" aria-label="Volume" min={0} max={1} step={0.01} value={volume} style={{ ["--p" as any]: `${volume * 100}%` }} onChange={(e) => P.setVolume(+e.target.value)} />
      </span>
    ),
    mini: <Btn key="mini" n="mini" s={18} label="Mini-lecteur (M)" onClick={onMini} />,
    full: <Btn key="full" n="full" s={20} label="Plein écran" onClick={toggleFullscreen} />,
  };
  if (theme === "spotify") return (
    <footer className="player">
      <div className="now">
        {track && (
          <div className="swap" key={track.uri} onContextMenu={(e) => openTrackMenu(e, track)}>
            <span onClick={onCover} title="Pochette en grand"><Cover images={track.album.images} cls="c56" /></span>
            <div className="meta">
              <div className="title"><span className="link" onClick={() => idOf(track.album) && go({ k: "album", id: idOf(track.album) })}>{track.name}</span></div>
              <div className="sub"><Artists list={track.artists} /></div>
            </div>
            {shown("like") && <LikeButton track={track} />}
          </div>
        )}
      </div>
      <div className="mid"><Transport /><Seek times={shown("times")} /></div>
      <div className="right">{bar.order.filter(shown).map((k) => items[k])}</div>
    </footer>
  );
  return (
    <footer className="player">
      <Transport />
      <div className="now">
        {track && (
          <div className="swap" key={track.uri} onContextMenu={(e) => openTrackMenu(e, track)}>
            <span onClick={onCover} title="Pochette en grand"><Cover images={track.album.images} cls="c44" /></span>
            <div className="meta">
              <div className="title"><span className="link" onClick={() => idOf(track.album) && go({ k: "album", id: idOf(track.album) })}>{track.name}</span></div>
              <div className="sub"><Artists list={track.artists} />{track.album.name && ` — ${track.album.name}`}</div>
              <Seek times={shown("times")} />
            </div>
            {shown("like") && <LikeButton track={track} />}
          </div>
        )}
      </div>
      <div className="right">{bar.order.filter(shown).map((k) => items[k])}</div>
    </footer>
  );
}

export function Transport({ big = false }: { big?: boolean }) {
  const { bar, theme } = useSettings();
  const spot = theme === "spotify";
  const shown = (k: string) => !bar.hidden.includes(k);
  const track = usePlayer((s) => s.track);
  const paused = usePlayer((s) => s.paused);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const k = big ? 1.5 : 1;
  return (
    <div className="ctrls">
      {shown("shuffle") && <Btn n="shuffle" s={18 * k} on={shuffle} label="Lecture aléatoire" onClick={P.toggleShuffle} />}
      <Btn n={spot ? "stepPrev" : "prev"} s={22 * k} label="Précédent" onClick={P.prev} />
      <button className="big" aria-label={paused ? "Lecture" : "Pause"} disabled={!track} onClick={P.toggle}><Icon n={paused ? "play" : "pause"} s={(spot ? 19 : 28) * k} /></button>
      <Btn n={spot ? "stepNext" : "next"} s={22 * k} label="Suivant" onClick={P.next} />
      {shown("repeat") && <Btn n={repeat === 2 ? "repeat1" : "repeat"} s={18 * k} on={repeat > 0} label={["Répéter", "Répéter le titre", "Ne plus répéter"][repeat]} onClick={P.cycleRepeat} />}
    </div>
  );
}

const PanelTop = ({ title, onClose }: { title: string; onClose: () => void }) => (
  <div className="ptop"><h3>{title}</h3><Btn n="x" s={18} label="Fermer le panneau" onClick={onClose} /></div>
);
const QItem = ({ t }: { t: Track }) => (
  <div className="qi">
    <Cover images={t.album?.images} cls="c40" />
    <div className="meta"><div className="title">{t.name}</div><div className="sub">{artistsOf(t)}</div></div>
  </div>
);

function FollowRow({ a }: { a: { name: string; id?: string; uri?: string } }) {
  const [on, toggle] = useSaved(a.uri ?? `spotify:artist:${a.id}`);
  return (
    <div className="follow">
      <div className="meta"><div className="title"><Artists list={[a]} /></div><div className="sub">Artiste</div></div>
      {on !== undefined && <button className="pill" onClick={toggle}>{on ? "Suivi" : "Suivre"}</button>}
    </div>
  );
}

export function LiveCover({ track, still }: { track: Track; still: boolean }) {
  const video = usePlayer((s) => (s.mode !== "local" && s.official ? s.video : undefined));
  const { clipLoop, animations } = useSettings();
  const spot = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const visible = useVisible();
  const run = !!video && clipLoop && animations && !still && visible;
  useEffect(() => {
    if (!run) return;
    const stop = ytLoop(spot.current!, video!, track.duration_ms / 1000, setOn);
    return () => { stop(); setOn(false); };
  }, [run, video]);
  return (
    <div className={"live" + (on ? " on" : "")}>
      <Cover images={track.album.images} size={640} />
      <div className="loop" ref={spot} aria-hidden />
    </div>
  );
}

export function NowPanel({ still, onQueue, onFull, onClose }: { still: boolean; onQueue: () => void; onFull: () => void; onClose: () => void }) {
  const track = usePlayer((s) => s.track);
  const next = usePlayer((s) => s.next);
  if (!track) return <aside className="panel"><PanelTop title="Titre en cours" onClose={onClose} /><p className="empty">Lance un titre pour le voir ici.</p></aside>;
  return (
    <aside className="panel nowp">
      <PanelTop title="Titre en cours" onClose={onClose} />
      <div className="bigart" key={track.uri} onClick={onFull} title="Pochette en grand">
        <LiveCover track={track} still={still} />
        <div className="cap" onClick={(e) => e.stopPropagation()}>
          <div className="meta"><div className="name">{track.name}</div><div className="sub"><Artists list={track.artists} /></div></div>
          <LikeButton track={track} s={18} />
        </div>
      </div>
      {!track.local && (
        <div className="box">
          <h3>Artistes</h3>
          {track.artists.map((a) => <FollowRow key={a.uri ?? a.name} a={a} />)}
        </div>
      )}
      {next.length > 0 && (
        <div className="box">
          <div className="shead"><h3>À suivre</h3><button className="more" onClick={onQueue}>Ouvrir la file</button></div>
          <QItem t={next[0]} />
        </div>
      )}
    </aside>
  );
}

function QRow({ t, i, onPlay, onTop, onRemove, drag }: { t: Track; i: number; onPlay: () => void; onTop: () => void; onRemove: () => void; drag: { from: number | null; start: (i: number) => void; drop: (i: number) => void } }) {
  return (
    <div className={"qi edit" + (drag.from === i ? " moving" : "")} draggable onDragStart={() => drag.start(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => drag.drop(i)} onDragEnd={() => drag.start(-1)}
      onContextMenu={(e) => openTrackMenu(e, t, onPlay, [{ icon: "top", label: "Lire en premier", run: onTop }, { icon: "x", label: "Retirer de la file", run: onRemove }])}>
      <span className="qn">{i + 1}</span><button className="qplay" aria-label={`Lire ${t.name}`} onClick={onPlay}><Cover images={t.album?.images} cls="c40" /><span><Icon n="play" s={16} /></span></button>
      <div className="meta"><div className="title">{t.name}</div><div className="sub">{artistsOf(t)}</div></div>
      <Btn n="top" s={16} className="hov" label="Lire en premier" onClick={onTop} />
      <Btn n="x" s={16} className="hov" label="Retirer de la file" onClick={onRemove} />
    </div>
  );
}

export function QueuePanel({ onClose }: { onClose: () => void }) {
  const track = usePlayer((s) => s.track);
  const mode = usePlayer((s) => s.mode);
  const localNext = usePlayer((s) => s.next);
  const q = useQuery({ queryKey: ["queue", track?.uri], queryFn: () => get("/me/player/queue", 0), staleTime: 0, enabled: !!track && mode === "spotify" });
  const [items, setItems] = useState<Track[]>([]);
  const [from, setFrom] = useState<number | null>(null);
  const timer = useRef<number>();
  useEffect(() => { setItems(mode !== "spotify" ? localNext.slice(0, 100) : ((q.data?.queue ?? []) as Track[]).slice(0, 100)); }, [q.data, mode, track?.uri]);
  const commit = (list: Track[]) => { setItems(list); clearTimeout(timer.current); timer.current = window.setTimeout(() => P.setQueue(list), 700); };
  const playAt = (i: number) => (mode === "local" ? P.playLocal(items, i) : mode === "youtube" ? P.playYtList(items, i) : P.play({ uris: items.slice(i, i + 100).map((t) => t.uri), track: items[i] }));
  const drag = {
    from,
    start: (i: number) => setFrom(i < 0 ? null : i),
    drop: (to: number) => {
      if (from === null || from === to) return setFrom(null);
      const l = items.slice();
      l.splice(to, 0, l.splice(from, 1)[0]);
      setFrom(null);
      commit(l);
    },
  };
  const shuffle = usePlayer((s) => s.shuffle), repeat = usePlayer((s) => s.repeat);
  const left = usePlayer((s) => Math.max(0, s.duration - s.position));
  const rest = left + items.reduce((n, t) => n + t.duration_ms, 0);
  const end = new Date(Date.now() + rest).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const h = Math.floor(rest / 3_600_000), m = Math.round((rest % 3_600_000) / 60_000);
  return (
    <aside className="panel qpanel">
      <PanelTop title="File d'attente" onClose={onClose} />
      <div className="qchips">
        <span className={"qchip" + (shuffle ? " on" : "")} title="Lecture aléatoire"><Icon n="shuffle" s={15} /></span>
        <span className={"qchip" + (repeat ? " on" : "")} title="Répétition"><Icon n="repeat" s={15} /></span>
        <span className="qchip wide">{items.length + (track ? 1 : 0)} titres</span>
      </div>
      <h3 className="qh">En cours</h3>
      {track ? <div className="qnow"><QItem t={track} /></div> : <p className="sub">Aucun titre en lecture.</p>}
      <div className="qhead"><h3 className="qh">À suivre</h3><span className="qcount">{items.length ? `${items.length} titres` : ""}</span></div>
      {items.length > 1 && <p className="qhint">Glisse un titre pour le déplacer, ou utilise la flèche pour le lire en premier.</p>}
      {items.map((t, i) => (
        <QRow key={t.uri + i} t={t} i={i} drag={drag} onPlay={() => playAt(i)}
          onTop={() => commit([items[i], ...items.filter((_, k) => k !== i)])} onRemove={() => commit(items.filter((_, k) => k !== i))} />
      ))}
      {!!track && <div className="qfoot"><span className="qtime"><Icon n="clock" s={14} />{h ? `${h} h ` : ""}{m} min · fin à {end}</span></div>}
    </aside>
  );
}

export function WindowControls() {
  const w = getCurrentWindow();
  return (
    <div className="winctl">
      <button aria-label="Réduire" onClick={() => w.minimize()}><Icon n="min" s={16} /></button>
      <button aria-label="Agrandir" onClick={() => w.toggleMaximize()}><Icon n="max" s={16} /></button>
      <button aria-label="Fermer" className="close" onClick={() => w.close()}><Icon n="x" s={16} /></button>
    </div>
  );
}
