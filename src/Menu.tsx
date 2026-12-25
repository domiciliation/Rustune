import { isFree, relatedTo } from "./catalog";
import { dislike, isDisliked } from "./taste";
import { skipToken } from "@tanstack/react-query";
import { useSpot } from "./settings";
import { useLikedName } from "./components";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";
import * as P from "./player";
import { usePlayer, type Track } from "./player";
import { addToPlaylist, canEdit, createPlaylist, idOf, useGo, useMe, useTrackLiked } from "./data";
import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { Cover, Icon, type IconName } from "./components";
import { niceError, qc } from "./api";
import { startRadio } from "./radio";

type Action = { icon: IconName; label: string; run: () => void; stay?: boolean };
type Dialog = { kind: "create" | "auth"; track?: Track };
let dialog: Dialog | null = null;
type Open = { x: number; y: number; track: Track; onPlay?: () => void; extra?: Action[]; from: HTMLElement | null };
let menu: Open | null = null;
let note: { text: string } | null = null;
let timer: number | undefined;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => subs.delete(f); };

export function openTrackMenu(e: MouseEvent, track: Track, onPlay?: () => void, extra?: Action[]) {
  e.preventDefault();
  e.stopPropagation();
  menu = { x: e.clientX, y: e.clientY, track, onPlay, extra, from: document.activeElement as HTMLElement | null };
  emit();
}
const close = () => { if (menu) { menu = null; emit(); } };

export const openDialog = (d: Dialog | null) => { dialog = d; emit(); };
const denied = (e: unknown) => /^40[13]/.test(String(e));

export function toast(text: string, ms = 2200) {
  note = { text };
  emit();
  clearTimeout(timer);
  timer = window.setTimeout(() => { note = null; emit(); }, ms);
}

export async function queueTrack(t: Track) {
  if (!(await P.addToQueue(t))) return;
  toast(`« ${t.name} » ajouté à la file`);
  qc.invalidateQueries({ queryKey: ["queue"] });
}

export function MenuLayer() {
  const m = useSyncExternalStore(subscribe, () => menu);
  const n = useSyncExternalStore(subscribe, () => note);
  const d = useSyncExternalStore(subscribe, () => dialog);
  return <>
    {m && <TrackMenu key={`${m.x},${m.y},${m.track.uri}`} m={m} />}
    {d && <DialogBox key={d.kind} d={d} />}
    <div className="toasts" role="status">{n && <div className="toast">{n.text}</div>}</div>
  </>;
}

function TrackMenu({ m }: { m: Open }) {
  const t = m.track;
  const go = useGo();
  const ref = useRef<HTMLDivElement>(null);
  const [liked, toggleLike] = useTrackLiked(t);
  const [picking, setPicking] = useState<"" | "list" | "sleep">("");
  const sleep = usePlayer((s) => s.sleep);
  const me = useMe();
  const playlists = useQuery<any[]>({ queryKey: ["playlists"], queryFn: skipToken });
  const spot = useSpot(), likedName = useLikedName();
  const localMode = usePlayer((s) => s.mode === "local");

  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.left = `${Math.max(8, Math.min(m.x, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(m.y, innerHeight - el.offsetHeight - 8))}px`;
    el.querySelector("button")?.focus({ preventScroll: true });
  }, [m, picking]);
  useEffect(() => {
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); };
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("wheel", out, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", out, true);
      window.removeEventListener("wheel", out, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, []);

  const key = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); close(); m.from?.focus(); return; }
    const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const all = [...ref.current!.querySelectorAll("button")];
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + d + all.length) % all.length].focus();
  };

  const album = idOf(t.album ?? {});
  const id = t.uri.startsWith("spotify:track:") ? t.uri.split(":")[2] : "";
  const groups: (Action | false | "" | undefined)[][] = [
    [
      m.onPlay && { icon: "play", label: "Lire", run: m.onPlay },
      !!t.local && localMode && { icon: "top", label: "Lire ensuite", run: () => P.playNextLocal(t) },
      (!t.local || localMode) && { icon: "addq", label: "Ajouter à la file", run: () => queueTrack(t) },
      !!id && { icon: "radio", label: "Lancer la radio du titre", run: () => { startRadio(t); } },
    ],
    m.extra ?? [],
    [!t.local && { icon: "plus", label: "Ajouter à une playlist…", stay: true, run: () => setPicking("list") }, !t.local && { icon: spot ? "heart" : liked ? "star" : "starLine", label: spot ? `${liked ? "Retirer des" : "Ajouter aux"} ${likedName}` : liked ? "Retirer des favoris" : "Ajouter aux favoris", run: toggleLike }],
    [!t.local && (isDisliked(t)
      ? { icon: "check", label: "Remettre dans les suggestions", run: () => { dislike(t, false, relatedTo).then(() => toast("Ce titre peut revenir dans tes suggestions")); } }
      : { icon: "ban", label: "Pas intéressé", run: () => {
        dislike(t, true, relatedTo).then(() => toast("Compris : moins de titres comme celui-ci", 3000));
        if (P.now().track?.uri === t.uri && P.now().next.length) P.next();
      } })],
    [{ icon: "moon", label: sleep === undefined ? "Minuteur de veille…" : "Minuteur de veille (actif)…", stay: true, run: () => setPicking("sleep") }],
    [
      album && { icon: "disc", label: "Aller à l'album", run: () => go({ k: "album", id: album }) },
      ...t.artists.filter((a) => idOf(a)).map((a): Action => ({ icon: "user", label: t.artists.length > 1 ? `Voir ${a.name}` : "Aller à l'artiste", run: () => go({ k: "artist", id: idOf(a) }) })),
    ],
    [id && { icon: "link", label: "Copier le lien", run: () => navigator.clipboard.writeText(`${isFree() ? "https://www.deezer.com" : "https://open.spotify.com"}/track/${id}`).then(() => toast("Lien copié"), () => P.set({ error: "Impossible de copier le lien." })) }],
  ];
  const shown = groups.map((g) => g.filter((a): a is Action => !!a)).filter((g) => g.length);
  if (picking === "sleep") return (
    <div className="ctx" ref={ref} role="menu" aria-label="Minuteur de veille" onKeyDown={key} onContextMenu={(e) => e.preventDefault()}>
      <div className="ctxg first">
        {([[15, "15 minutes"], [30, "30 minutes"], [45, "45 minutes"], [60, "1 heure"], ["track", "Fin du titre"]] as const).map(([v, l]) => <button key={l} role="menuitem" onClick={() => { close(); P.setSleep(v); toast(v === "track" ? "Arrêt à la fin du titre" : `Arrêt dans ${l}`); }}><Icon n="moon" s={17} /><span>{l}</span></button>)}
        {sleep !== undefined && <button role="menuitem" onClick={() => { close(); P.setSleep(undefined); toast("Minuteur désactivé"); }}><Icon n="x" s={17} /><span>Désactiver</span></button>}
      </div>
    </div>
  );
  if (picking) return (
    <div className="ctx" ref={ref} role="menu" aria-label="Ajouter à une playlist" onKeyDown={key} onContextMenu={(e) => e.preventDefault()}>
      <div className="ctxg first"><button role="menuitem" onClick={() => { close(); openDialog({ kind: "create", track: t }); }}><Icon n="plus" s={17} /><span>Nouvelle playlist…</span></button></div>
      <div className="ctxg scroll">
        {(playlists.data ?? []).filter((p) => canEdit(p, me.data)).map((p) => (
          <button key={p.id} role="menuitem" onClick={() => {
            close();
            addToPlaylist(p.id, t).then(() => toast(`Ajouté à « ${p.name} »`), (e) => (denied(e) ? openDialog({ kind: "auth" }) : P.set({ error: niceError(e) })));
          }}><Cover images={p.images} cls="c28" /><span>{p.name}</span></button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="ctx" ref={ref} role="menu" aria-label={t.name} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}>
      <div className="ctxh"><span className="title">{t.name}</span><span className="sub">{t.artists.map((a) => a.name).join(", ")}</span></div>
      {shown.map((g, i) => (
        <div className="ctxg" key={i}>
          {g.map((a) => <button key={a.label} role="menuitem" onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })} onClick={() => { if (!a.stay) close(); a.run(); }}><Icon n={a.icon} s={17} /><span>{a.label}</span></button>)}
        </div>
      ))}
    </div>
  );
}

function DialogBox({ d }: { d: Dialog }) {
  const go = useGo();
  const [kind, setKind] = useState(d.kind);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const shut = () => !busy && openDialog(null);
  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const p = await createPlaylist(name.trim(), open, d.track);
      openDialog(null);
      toast(d.track ? `« ${d.track.name} » ajouté à « ${p.name} »` : `Playlist « ${p.name} » créée`);
      if (!d.track) go({ k: "playlist", id: p.id });
    } catch (e) {
      if (denied(e)) setKind("auth"); else setErr(niceError(e));
      setBusy(false);
    }
  };
  const login = () => { setBusy(true); invoke("login").then(() => location.reload()).catch((e) => { setErr(niceError(e)); setBusy(false); }); };
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && shut()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") shut(); }}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg" onSubmit={(e) => { e.preventDefault(); if (kind === "auth") login(); else if (name.trim() && !busy) create(); }}>
        {kind === "create" ? <>
          <h2 id="dlg">Nouvelle playlist</h2>
          {d.track && <p>Le titre « {d.track.name} » y sera ajouté.</p>}
          <input className="field" autoFocus maxLength={100} placeholder="Nom de la playlist" aria-label="Nom de la playlist" value={name} onChange={(e) => setName(e.target.value)} />
          <label className="opt"><span className="meta"><b>Visible sur mon profil</b></span><input type="checkbox" role="switch" className="switch" checked={open} onChange={(e) => setOpen(e.target.checked)} /></label>
        </> : <>
          <h2 id="dlg">Autorisation à donner une fois</h2>
          <p>Spotify demande ton accord pour que Rustune puisse créer et modifier tes playlists. Une page va s'ouvrir dans ton navigateur : accepte, puis recommence.</p>
        </>}
        {err && <p className="err" role="alert">{err}</p>}
        <div className="dacts">
          <button type="button" className="pill" disabled={busy} onClick={shut}>Annuler</button>
          <button className="act fill" disabled={busy || (kind === "create" && !name.trim())} autoFocus={kind === "auth"}>{kind === "auth" ? (busy ? "En attente…" : "Continuer") : busy ? "Création…" : "Créer"}</button>
        </div>
      </form>
    </div>
  );
}
