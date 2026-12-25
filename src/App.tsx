import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { get, getAllPages, img, niceError } from "./api";
import * as P from "./player";
import { usePlayer } from "./player";
import { Btn, Cover, Icon, LikedCover, GlyphCover, useLikedName, type IconName, NowPanel, PlayerBar, QueuePanel, Scroller, WindowControls } from "./components";
import { forgetLiked, Nav, parseSpotifyLink, prefetch, useCachedQuery, useMe, type Route } from "./data";
import { SettingsView } from "./SettingsView";
import { FullPlayer } from "./Full";
import { CoverTheme } from "./CoverTheme";
import { YtLink, useYtSetup } from "./YtLink";
import { useYtKey, ytKey } from "./yt";
import { setFree, setYtOnly, ytOnly } from "./catalog";
import { useDiscord } from "./discord";
import { SpotPanel } from "./NowSpot";
import { installUpdate, startUpdates, useUpdate } from "./update";
import { MenuLayer, openDialog } from "./Menu";
import { enterMini, leaveMini, MiniPlayer } from "./Mini";
import { setTheme, useSpot, restoreMixer, useSettings } from "./settings";
import { AlbumView, ArtistView, HomeView, LikedView, LocalView, MixView, MoodView, PlaylistView, SearchView } from "./views";

export default function App() {
  const [phase, setPhase] = useState<"boot" | "login" | "ready">("boot");
  useEffect(() => {
    invoke<boolean>("restore_session").then((ok) => { if (ok) setYtOnly(false); setPhase(ok || ytOnly() ? "ready" : "login"); }).catch(() => setPhase(ytOnly() ? "ready" : "login"));
  }, []);
  useEffect(() => { if (phase === "ready") P.initPlayer(); }, [phase]);
  if (phase === "boot") return null;
  return phase === "login" ? <Login onDone={() => setPhase("ready")} /> : <Shell />;
}

const Logo = ({ s }: { s: number }) => (
  <svg width={s} height={s} viewBox="0 0 64 64" aria-hidden style={{ flex: "none" }}>
    <defs><linearGradient id="lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: "var(--accent-hi)" }} /><stop offset="1" style={{ stopColor: "var(--accent)" }} /></linearGradient></defs>
    <rect width="64" height="64" rx="14.5" fill="url(#lg)" />
    <path transform="translate(32 32) scale(.7) translate(-32 -32.5)" style={{ fill: "var(--ink)" }} d="M32 62C16 62 4 51 4 36 4 27 8 21 13 15 14 19 16 21 18 22 18 13 23 6 31 2 30 8 33 12 37 15 39 12 40 10 40 7 47 11 50 17 50 23 52 22 53 20 54 18 58 24 60 29 60 36 60 51 48 62 32 62z" />
    <g style={{ fill: "var(--accent)" }}><rect x="21" y="35.5" width="3.8" height="8" rx="1.9" /><rect x="27.1" y="30" width="3.8" height="18" rx="1.9" /><rect x="33.2" y="33" width="3.8" height="12" rx="1.9" /><rect x="39.3" y="36.5" width="3.8" height="6" rx="1.9" /></g>
  </svg>
);

const SPOTIFY = "M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z";
const YOUTUBE = "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z";
const Brand = ({ d, c }: { d: string; c: string }) => <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden><path d={d} fill={c} /></svg>;

function Login({ onDone }: { onDone: () => void }) {
  const yts = useYtSetup();
  const key = useYtKey();
  const [tube, setTube] = useState(false);
  const enter = useCallback(() => { setYtOnly(true); setFree(true); P.set({ blocked: true }); onDone(); }, [onDone]);
  useEffect(() => { if (tube && key) enter(); }, [tube, key, enter]);
  const [has, setHas] = useState<boolean | null>(null);
  const [step, setStep] = useState<"idle" | "setup" | "auth">("idle");
  const [err, setErr] = useState("");
  const [cid, setCid] = useState("");

  const run = useCallback(async (setup: boolean, manual?: string) => {
    setErr("");
    try {
      if (manual) await invoke("set_client_id", { id: manual });
      if (setup) {
        setStep("setup");
        await invoke("setup_spotify_app");
      }
      setHas(true);
      setStep("auth");
      await invoke("login");
      setYtOnly(false);
      onDone();
    } catch (e) {
      setErr(String(e) === "setup_closed" ? "La fenêtre Spotify a été fermée avant la fin." : String(e));
      setStep("idle");
    }
  }, [onDone]);

  useEffect(() => {
    invoke<string | null>("get_client_id").then((c) => setHas(!!c));
  }, []);

  if (has === null) return null;
  const busy = step !== "idle";
  const manualOk = /^[0-9a-f]{32}$/i.test(cid.trim());
  return (
    <div className="login">
      <header className="topbar" data-tauri-drag-region><span className="grow" data-tauri-drag-region /><WindowControls /></header>
      <div className="lbox">
        <Logo s={92} />
        <h1>Rustune</h1>
        {step === "setup" && <p>Dans la fenêtre Spotify, connecte-toi. Rustune cherche ton app ou remplit le formulaire. Il te reste à cocher les conditions et à cliquer sur « Save ».</p>}
        {step === "auth" && <p>Autorise Rustune dans la page Spotify pour terminer.</p>}
        {!busy && !tube && <>
          <p>Choisis comment écouter ta musique.</p>
          <div className="lways">
            <button className="lway" onClick={() => run(!has)}><Brand d={SPOTIFY} c="#1ed760" /><span><b>Continuer avec Spotify</b><small>Compte Premium</small></span><Icon n="fwd" s={14} /></button>
            <button className="lway" onClick={() => { setErr(""); setTube(true); if (!ytKey()) yts.start(); }}><Brand d={YOUTUBE} c="#ff0033" /><span><b>Continuer avec YouTube</b><small>Sans abonnement, avec une clé API gratuite</small></span><Icon n="fwd" s={14} /></button>
          </div>
        </>}
        {tube && !key && <>
          <p role="status">{yts.msg || "Relie ton compte Google pour créer ta clé gratuite."}</p>
          <button className="lway solo" disabled={yts.busy} onClick={yts.start}><Brand d={YOUTUBE} c="#ff0033" /><span><b>Lier YouTube</b></span></button>
          <input className="ytpaste" type="password" aria-label="Clé API YouTube" placeholder="J'ai déjà une clé : la coller ici" onChange={(e) => yts.link(e.target.value)} />
          <div className="lalt"><button className="more" onClick={yts.browser}>Ouvrir dans mon navigateur</button><button className="more" onClick={() => setTube(false)}>Retour</button></div>
        </>}
        {err && <p className="err" role="alert">{err}</p>}
        {!busy && !tube && (
          <details>
            <summary>Options Spotify<Icon n="down" s={12} /></summary>
            {has && <button className="more" onClick={() => run(true)}>Utiliser une autre app Spotify</button>}
            <p>Redirect URI à déclarer dans l'app Spotify : <code>http://127.0.0.1:8888/callback</code></p>
            <div className="manual">
              <input aria-label="Client ID" placeholder="Client ID (32 caractères)" value={cid} onChange={(e) => setCid(e.target.value)} />
              <button className="pill" disabled={!manualOk} onClick={() => run(false, cid.trim())}>Valider</button>
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

const LibIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M4 3v18M10 3v18" /><path d="M16 3.6v16.8h4.4V6.2z" strokeLinejoin="round" /></svg>;
function AppMenu({ go, onMini }: { go: (r: Route) => void; onMini: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);
  return (
    <div className="acct amenu" onClick={(e) => { if (!open) e.stopPropagation(); }}>
      <Btn n="more" s={20} label="Menu" onClick={() => setOpen(!open)} />
      {open && <div className="menu">
        <button onClick={() => openDialog({ kind: "create" })}>Nouvelle playlist</button>
        <button onClick={onMini}>Mini-lecteur</button>
        <button onClick={() => setTheme("apple")}>Passer au thème Apple Music</button>
        <button onClick={() => go({ k: "settings" })}>Paramètres</button>
      </div>}
    </div>
  );
}
const startPanel = () => { const p = useSettings.getInitial().panel; return p === "none" || innerWidth <= 1100 ? null : p; };
type RailProps = { lib: Record<Group, any[]>; route: Route; go: (r: Route) => void };
function SpotRail({ lib, route, go }: RailProps) {
  const [open, setOpenRaw] = useState(localStorage.getItem("rail") === "1");
  const setOpen = (v: boolean) => { localStorage.setItem("rail", v ? "1" : "0"); setOpenRaw(v); };
  const [tab, setTab] = useState<Group | null>(null);
  const liked = useLikedName();
  const row = (key: string, cover: ReactNode, name: string, sub: string, r: Route, cur: boolean, hover?: () => void) => (
    <button key={key} className={"si" + (cur ? " cur" : "")} title={name} aria-label={name} onClick={() => go(r)} onMouseEnter={hover}>
      {cover}{open && <span className="meta"><span className="title">{name}</span><span className="sub">{sub}</span></span>}
    </button>
  );
  const rows = (g: Group) => lib[g].filter(Boolean).map((x) => row(x.id, <Cover images={x.images} cls={g === "artists" ? "round" : ""} />, x.name,
    g === "playlists" ? `Playlist • ${x.owner?.display_name ?? ""}` : g === "albums" ? `Album • ${(x.artists ?? []).map((a: any) => a.name).join(", ")}` : "Artiste",
    { k: GROUPS[g][1], id: x.id }, "id" in route && route.id === x.id));
  return (
    <nav className={"side srail" + (open ? "" : " mini")} aria-label="Bibliothèque">
      <div className="rtop">
        <button className="rlib" title={open ? "Réduire la bibliothèque" : "Ouvrir la bibliothèque"} aria-expanded={open} aria-label="Bibliothèque" onClick={() => setOpen(!open)}><LibIcon />{open && <b>Bibliothèque</b>}</button>
        <Btn n="plus" s={18} className="rplus" label="Créer une playlist" onClick={() => openDialog({ kind: "create" })} />
      </div>
      {open && <div className="chips">{(Object.keys(GROUPS) as Group[]).map((g) => <button key={g} className={"chip" + (tab === g ? " on" : "")} onClick={() => setTab(tab === g ? null : g)}>{GROUPS[g][0]}</button>)}</div>}
      <div className="sitems">
        {(!tab || tab === "playlists") && <>
          {row("liked", <LikedCover />, liked, "Playlist • Épinglée", { k: "liked" }, route.k === "liked", prefetch.liked)}
          {rows("playlists")}
          {row("local", <GlyphCover n="folder" cls="loc" />, "Fichiers locaux", "Sur ce PC", { k: "local" }, route.k === "local")}
        </>}
        {(!tab || tab === "albums") && rows("albums")}
        {(!tab || tab === "artists") && rows("artists")}
      </div>
    </nav>
  );
}

const GROUPS = { playlists: ["Playlists", "playlist"], albums: ["Albums", "album"], artists: ["Artistes", "artist"] } as const;
type Group = keyof typeof GROUPS;
type SideProps = { lib: Record<Group, any[]>; route: Route; go: (r: Route) => void; open: boolean; setOpen: (v: boolean) => void; search: ReactNode; onSearch: () => void };
function Sidebar({ lib, route, go, open, setOpen, search, onSearch }: SideProps) {
  const [shut, setShut] = useState<string[]>(() => JSON.parse(localStorage.getItem("side-shut") ?? '["albums","artists"]'));
  const flip = (g: Group) => { const l = shut.includes(g) ? shut.filter((x) => x !== g) : [...shut, g]; localStorage.setItem("side-shut", JSON.stringify(l)); setShut(l); };
  const item = (n: IconName, label: string, r: Route, hover?: () => void) => (
    <button className={"si" + (route.k === r.k ? " cur" : "")} title={open ? undefined : label} aria-label={label} aria-current={route.k === r.k ? "page" : undefined} onClick={() => go(r)} onMouseEnter={hover}>
      <span className="ic"><Icon n={n} s={20} /></span>{open && <span className="title">{label}</span>}
    </button>
  );
  return (
    <nav className={"side" + (open ? "" : " mini")}>
      <div className="brand" data-tauri-drag-region>
        {open && <><Logo s={26} /><span>Rustune</span></>}
        <Btn n="side" s={20} label={open ? "Réduire la barre latérale" : "Agrandir la barre latérale"} onClick={() => setOpen(!open)} />
      </div>
      {open && search}
      <div className="sitems">
        {!open && <button className="si" title="Rechercher (Ctrl K)" aria-label="Rechercher" onClick={onSearch}><span className="ic"><Icon n="search" s={20} /></span></button>}
        {item("home", "Accueil", { k: "home" })}
        {open ? <div className="sgroup">Bibliothèque</div> : <div className="sep" />}
        {item("star", "Titres favoris", { k: "liked" }, prefetch.liked)}
        {item("folder", "Fichiers locaux", { k: "local" })}
        {(Object.keys(GROUPS) as Group[]).map((g) => {
          const [label, k] = GROUPS[g];
          const list = lib[g].filter(Boolean);
          if (!list.length && g !== "playlists") return null;
          return (
            <div key={g}>
              {open ? <div className="sline"><button className="sgroup" aria-expanded={!shut.includes(g)} onClick={() => flip(g)}>{label}<Icon n="down" s={13} /></button>{g === "playlists" && <Btn n="plus" s={16} label="Nouvelle playlist" onClick={() => openDialog({ kind: "create" })} />}</div> : !shut.includes(g) && <div className="sep" />}
              {!shut.includes(g) && list.map((x) => (
                <button key={x.id} className={"si" + ("id" in route && route.id === x.id ? " cur" : "")} title={x.name} aria-label={x.name}
                  onClick={() => go({ k, id: x.id })}>
                  <Cover images={x.images} cls={"c28" + (k === "artist" ? " round" : "")} />{open && <span className="title">{x.name}</span>}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <div className="sfoot">
        <Account name={open} />
        <Btn n="gear" s={20} on={route.k === "settings"} label="Paramètres" onClick={() => go({ k: "settings" })} />
      </div>
    </nav>
  );
}

function Account({ name }: { name: boolean }) {
  const [open, setOpen] = useState(false);
  const me = useMe();
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);
  const pic = img(me.data?.images, 64);
  const alone = ytOnly();
  const reconnect = () => alone ? logout() : invoke("login").then(() => location.reload()).catch((e) => P.set({ error: String(e) }));
  const logout = async () => {
    await invoke("logout").catch(() => {});
    setYtOnly(false);
    setFree(false);
    Object.keys(localStorage).filter((k) => k.startsWith("rc:")).forEach((k) => localStorage.removeItem(k));
    await forgetLiked();
    location.reload();
  };
  return (
    <div className="acct">
      <button className="who" title="Compte" aria-label="Compte" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>
        <span className="avatar">{pic ? <img src={pic} alt="" /> : (me.data?.display_name ?? "?").slice(0, 1).toUpperCase()}</span>
        {name && <span className="title">{me.data?.display_name}</span>}
      </button>
      {open && (
        <div className="menu">
          <button onClick={reconnect}>{alone ? "Se connecter à Spotify" : "Reconnecter Spotify"}</button>
          {!alone && <button onClick={logout}>Se déconnecter</button>}
        </div>
      )}
    </div>
  );
}

function Shell() {
  const [nav, setNav] = useState<{ list: Route[]; at: number }>({ list: [{ k: "home" }], at: 0 });
  const route = nav.list[nav.at];
  const [text, setText] = useState("");
  const [panel, setPanel] = useState<"now" | "queue" | null>(() => { return startPanel(); });
  const [full, setFull] = useState<"cover" | "lyrics" | null>(null);
  const [side, setSideRaw] = useState(localStorage.getItem("side") !== "0");
  const setSide = useCallback((v: boolean) => { localStorage.setItem("side", v ? "1" : "0"); setSideRaw(v); }, []);
  const error = usePlayer((s) => s.error);
  const upd = useUpdate();
  useEffect(startUpdates, []);
  const key = useYtKey();
  const blocked = usePlayer((s) => s.blocked) && !key;
  const needKey = usePlayer((s) => s.needKey);
  const scroller = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const go = useCallback((r: Route) => startTransition(() => setNav((n) => {
    if (JSON.stringify(n.list[n.at]) === JSON.stringify(r)) return n;
    const list = [...n.list.slice(0, n.at + 1), r].slice(-50);
    return { list, at: list.length - 1 };
  })), []);
  const move = (d: number) => startTransition(() => setNav((n) => ({ ...n, at: Math.max(0, Math.min(n.list.length - 1, n.at + d)) })));
  useLayoutEffect(() => { scroller.current?.scrollTo(0, 0); }, [nav]);

  const [mini, setMini] = useState(false);
  const miniNow = useRef(false), miniBusy = useRef(false), scrollAt = useRef(0);
  const toggleMini = useCallback(async () => {
    if (miniBusy.current) return;
    miniBusy.current = true;
    const on = !miniNow.current;
    try {
      if (on) { scrollAt.current = scroller.current?.scrollTop ?? 0; await enterMini(); } else await leaveMini();
      miniNow.current = on;
      setMini(on);
    } catch (e) {
      if (on) await leaveMini().catch(() => {});
      P.set({ error: "Mini-lecteur : " + String(e) });
    } finally { miniBusy.current = false; }
  }, []);
  useLayoutEffect(() => { if (!mini) scroller.current?.scrollTo(0, scrollAt.current); }, [mini]);
  useEffect(() => {
    const no = (e: MouseEvent) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); };
    window.addEventListener("contextmenu", no);
    return () => window.removeEventListener("contextmenu", no);
  }, []);

  const focusSearch = useCallback(() => { if (useSettings.getInitial().theme !== "spotify") flushSync(() => setSide(true)); searchRef.current?.focus(); }, [setSide]);

  const typed = (v: string) => {
    const link = parseSpotifyLink(v);
    if (link && link.k !== "track") { setText(""); go({ k: link.k, id: link.id }); return; }
    setText(v);
    go({ k: "search" });
  };

  const { tray, zoom, theme } = useSettings();
  const spot = useSpot();
  const lastTheme = useRef(theme);
  useEffect(() => { if (lastTheme.current !== theme) { lastTheme.current = theme; setPanel(startPanel()); } }, [theme]);
  useEffect(() => { getCurrentWebview().setZoom(mini ? 1 : zoom / 100).catch(() => {}); }, [zoom, mini]);
  useEffect(() => { invoke("set_background", { on: tray }).catch(() => {}); }, [tray]);
  useEffect(() => {
    const off = getCurrentWebviewWindow().listen<string>("tray", ({ payload: k }) => { if (k === "toggle") P.toggle(); else if (k === "next") P.next(); else if (k === "prev") P.prev(); });
    return () => { off.then((f) => f()).catch(() => {}); };
  }, []);
  const label = usePlayer((s) => (s.track ? `${s.track.name} · ${s.track.artists.map((a) => a.name).join(", ")}` : "Rustune"));
  useEffect(() => { invoke("set_tray_title", { title: label }).catch(() => {}); }, [label]);

  useEffect(restoreMixer, []);
  useDiscord();
  useEffect(() => {
    const id = setTimeout(prefetch.liked, 1200);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === "TEXTAREA" || (el instanceof HTMLInputElement && el.type !== "range");
      if (e.ctrlKey && e.key.toLowerCase() === "k") { e.preventDefault(); if (!miniNow.current) focusSearch(); }
      else if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
      else if (e.code === "Space") { e.preventDefault(); if (!e.repeat) P.toggle(); }
      else if (e.key.toLowerCase() === "k" && !e.repeat) P.toggleMute();
      else if (e.key.toLowerCase() === "m" && !e.repeat) toggleMini();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const closeFull = useCallback(() => setFull(null), []);
  const playlists = useCachedQuery<any[]>("playlists", () => getAllPages("/me/playlists", 500));
  const albums = useCachedQuery<any[]>("albums", async () => (await getAllPages("/me/albums", 500)).map(({ album: a }: any) => ({ id: a.id, uri: a.uri, name: a.name, images: a.images, artists: a.artists })));
  const artists = useCachedQuery<any[]>("artists", async () => (await get("/me/following?type=artist&limit=50", 300)).artists.items);
  const lib = { playlists: playlists.data ?? [], albums: albums.data ?? [], artists: artists.data ?? [] };

  return (
    <Nav.Provider value={go}>
      <div className={"app" + (mini ? " away" : "")}>
        {spot ? <>
          <header className="topbar stop" data-tauri-drag-region>
            <div className="tl" data-tauri-drag-region>
              <AppMenu go={go} onMini={toggleMini} />
              <Btn n="back" label="Précédent" disabled={nav.at === 0} onClick={() => move(-1)} />
              <Btn n="fwd" label="Suivant" disabled={nav.at === nav.list.length - 1} onClick={() => move(1)} />
            </div>
            <div className="tm">
              <Btn n="home" s={24} className={"rhome" + (route.k === "home" ? " cur" : "")} label="Accueil" onClick={() => go({ k: "home" })} />
              <label className="search"><Icon n="search" s={22} />
                <input ref={searchRef} placeholder="Que souhaites-tu écouter ?" aria-label="Rechercher" value={text}
                  onFocus={() => text && go({ k: "search" })} onChange={(e) => typed(e.target.value)} />
              </label>
            </div>
            <div className="tr" data-tauri-drag-region>
              <Btn n="gear" s={20} label="Paramètres" onClick={() => go({ k: "settings" })} />
              <Account name={false} />
              <WindowControls />
            </div>
          </header>
          <SpotRail lib={lib} route={route} go={go} />
        </> : <>
        <header className="topbar" data-tauri-drag-region>
          <Btn n="back" label="Précédent" disabled={nav.at === 0} onClick={() => move(-1)} />
          <Btn n="fwd" label="Suivant" disabled={nav.at === nav.list.length - 1} onClick={() => move(1)} />
          <span className="grow" data-tauri-drag-region />
          <WindowControls />
        </header>
        <Sidebar lib={lib} route={route} go={go} open={side} setOpen={setSide} onSearch={focusSearch} search={
          <label className="search"><Icon n="search" s={17} />
            <input ref={searchRef} placeholder="Rechercher" aria-label="Rechercher" value={text}
              onFocus={() => text && go({ k: "search" })} onChange={(e) => typed(e.target.value)} />
          </label>
        } />
        </>}
        <main className="main">
          {error && !/not registered|Authentification/i.test(error) && <button className="banner" title="Fermer" onClick={P.clearError}>{niceError(error)}</button>}
          {upd.update && <button className="banner update" disabled={upd.busy} onClick={installUpdate}>{upd.busy ? "Mise à jour en cours, Rustune va redémarrer…" : `Rustune ${upd.update.version} est disponible. Clique ici pour l'installer et redémarrer.`}</button>}
          <div className="view" ref={scroller}>
            <Scroller.Provider value={scroller}>
              <div className="enter" key={JSON.stringify(route)}>
              {blocked && route.k !== "settings" && route.k !== "local" && <YtLink />}
              {!blocked && route.k === "home" && <HomeView {...lib} />}
              {!blocked && route.k === "search" && <SearchView q={text} />}
              {!blocked && route.k === "liked" && <LikedView />}
              {route.k === "local" && <LocalView />}
              {!blocked && route.k === "mix" && <MixView key={route.id} id={route.id} />}
              {!blocked && route.k === "mood" && <MoodView key={route.id} id={route.id} />}
              {!blocked && route.k === "playlist" && <PlaylistView key={route.id} id={route.id} />}
              {!blocked && route.k === "album" && <AlbumView key={route.id} id={route.id} />}
              {!blocked && route.k === "artist" && <ArtistView key={route.id} id={route.id} />}
                {route.k === "settings" && <SettingsView />}
              </div>
            </Scroller.Provider>
          </div>
        </main>
        {full && <FullPlayer start={full} onClose={closeFull} />}
        <CoverTheme />
        {needKey && !blocked && <YtLink overlay />}
        {panel === "now" && (spot ? <SpotPanel still={!!full || mini} onQueue={() => setPanel("queue")} onFull={() => setFull("cover")} onLyrics={() => setFull("lyrics")} onClose={() => setPanel(null)} /> : <NowPanel still={!!full || mini} onQueue={() => setPanel("queue")} onFull={() => setFull("cover")} onClose={() => setPanel(null)} />)}
        {panel === "queue" && <QueuePanel onClose={() => setPanel(null)} />}
        <PlayerBar panel={panel} onPanel={(p) => setPanel(panel === p ? null : p)} onLyrics={() => setFull("lyrics")} onCover={() => setFull("cover")} onMini={toggleMini} />
      </div>
      {mini && <MiniPlayer onExpand={toggleMini} />}
      <MenuLayer />
    </Nav.Provider>
  );
}

