import { avoidsArtist, useTaste, wanted } from "./taste";
import { hasHistory, isFree, popularPlaylists } from "./catalog";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { get, img, niceError } from "./api";
import * as P from "./player";
import { Fire } from "./Fire";
import { useMixes } from "./mixes";
import { MOODS, useMood } from "./moods";
import { useSettings, useSpot } from "./settings";
import { usePlayer, type Track } from "./player";
import { useEffect, useRef } from "react";
import { addFolder, refresh, setFolders, useLocal } from "./local";
import { openTrackMenu } from "./Menu";
import { Artists, Btn, Card, Cover, Icon, GlyphCover, LikedCover, useLikedName, Shelf, TrackList } from "./components";
import { parseSpotifyLink, artistsOf, artistSongsQuery, artistTopQuery, uniqueAlbums, idOf, knownArtist, loadAlbum, loadArtistAlbums, loadDiscography, loadPlaylist, prefetch, useCachedQuery, useMe, useTopArtists, useTopTracks, useCoverColor, useGo, useLiked, useSaved } from "./data";

const State = ({ q }: { q: { isError: boolean; error: unknown; refetch: () => unknown } }) => (
  <div className="empty">{q.isError ? <><p>{niceError(q.error)}</p><button className="pill" onClick={() => q.refetch()}>Réessayer</button></> : "Chargement…"}</div>
);

const plainText = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const byText = new Intl.Collator("fr", { sensitivity: "base", numeric: true }).compare;
const SORTS: Record<string, [string, ((a: Track, b: Track) => number) | null]> = {
  none: ["Ordre d'origine", null],
  title: ["Titre", (a, b) => byText(a.name, b.name)],
  artist: ["Artiste", (a, b) => byText(artistsOf(a), artistsOf(b)) || byText(a.album?.name ?? "", b.album?.name ?? "")],
  album: ["Album", (a, b) => byText(a.album?.name ?? "", b.album?.name ?? "")],
  added: ["Date d'ajout", (a, b) => (a.added_at ?? "").localeCompare(b.added_at ?? "")],
  time: ["Durée", (a, b) => a.duration_ms - b.duration_ms],
};
function FilterList({ tracks, context }: { tracks: Track[]; context?: string }) {
  const [text, setText] = useState("");
  const [sort, setSort] = useState("none");
  const [down, setDown] = useState(false);
  const words = useDeferredValue(plainText(text.trim()));
  const list = useMemo(() => {
    const parts = words.split(/\s+/).filter(Boolean);
    const l = parts.length ? tracks.filter((t) => { const s = plainText(`${t.name} ${artistsOf(t)} ${t.album?.name ?? ""}`); return parts.every((p) => s.includes(p)); }) : tracks;
    const cmp = SORTS[sort][1];
    if (cmp) return [...l].sort((a, b) => (down ? -cmp(a, b) : cmp(a, b)));
    return down ? [...l].reverse() : l;
  }, [tracks, words, sort, down]);
  if (tracks.length < 2) return <TrackList tracks={tracks} context={context} header />;
  const dated = tracks.some((t) => t.added_at);
  return <>
    <div className="tools">
      <label className="search"><Icon n="search" s={17} /><input placeholder="Rechercher dans la liste" aria-label="Rechercher dans la liste" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setText("")} /></label>
      {words && <span className="sub">{list.length} sur {tracks.length}</span>}
      <span className="grow" />
      <select aria-label="Trier par" value={sort} onChange={(e) => { setSort(e.target.value); setDown(e.target.value === "added"); }}>
        {Object.entries(SORTS).filter(([k]) => k !== "added" || dated).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
      </select>
      <Btn n={down ? "arrowDown" : "top"} s={18} label={down ? "Ordre décroissant" : "Ordre croissant"} onClick={() => setDown(!down)} />
    </div>
    {list.length ? <TrackList tracks={list} context={list === tracks ? context : undefined} header /> : <div className="empty">Aucun titre ne correspond à « {text.trim()} ».</div>}
  </>;
}

const fmtTotal = (ms: number) => {
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

function AlbumCard({ a, sub }: { a: any; sub?: string }) {
  const spot = useSpot();
  const go = useGo();
  return <Card images={a.images} title={a.name} sub={sub ?? (spot ? `Album • ${artistsOf(a)}` : artistsOf(a))} onClick={() => go({ k: "album", id: idOf(a) })} onPlay={() => P.play({ context: a.uri })} />;
}
function PlaylistCard({ p }: { p: any }) {
  const go = useGo();
  return <Card images={p.images} title={p.name} sub={p.owner?.display_name ? `Par ${p.owner.display_name}` : "Playlist"} onClick={() => go({ k: "playlist", id: p.id })} onPlay={() => P.play({ context: p.uri })} />;
}
function ArtistCard({ a }: { a: any }) {
  const go = useGo();
  return <Card round images={a.images} title={a.name} sub="Artiste" onClick={() => go({ k: "artist", id: a.id })} onPlay={() => P.play({ context: a.uri })} />;
}

type PageProps = { color?: string; kind?: string; wide?: boolean; tint?: string; cover?: ReactNode; title: string; by?: ReactNode; info?: ReactNode; onPlay?: () => void; extra?: ReactNode; children: ReactNode };
function Page({ color, kind, wide, tint, cover, title, by, info, onPlay, extra, children }: PageProps) {
  const shuffled = () => { if (!P.isShuffled()) P.toggleShuffle(); onPlay?.(); };
  const wash = useCoverColor(tint);
  const spot = useSpot();
  const shade = color ?? (tint === undefined ? "color-mix(in srgb, var(--accent) 50%, #000)" : wash);
  useEffect(() => { document.documentElement.style.setProperty("--pagewash", shade); return () => { document.documentElement.style.removeProperty("--pagewash"); }; }, [shade]);
  const shuffle = usePlayer((s) => s.shuffle);
  const mix = onPlay && <button className="act" onClick={shuffled}><Icon n="shuffle" s={17} />Aléatoire</button>;
  if (spot) return (
    <div className="page washed" style={{ ["--c" as any]: tint === undefined ? "#4b36a5" : wash }}>
      <div className="hero">
        {cover}
        <div className="htxt"><span className="kind">{kind}</span><h1 className={title.length > 34 ? "long" : title.length > 18 ? "mid" : ""}>{title}</h1><div className="info">{by && <b>{by}</b>}{by && info && " • "}{info}</div></div>
      </div>
      <div className={"body sbody" + (wide ? " wide" : "")}>
        <div className="sacts">
          {onPlay && <button className="cta" aria-label={`Lire ${title}`} onClick={onPlay}><Icon n="play" s={24} /></button>}
          <Btn n="shuffle" s={28} on={shuffle} label="Lecture aléatoire" onClick={P.toggleShuffle} />
          {extra}
        </div>
        {children}
      </div>
    </div>
  );
  return (
    <div className="page washed" style={{ ["--c" as any]: shade }}>
      <div className="hero">
        {cover}
        <div className="htxt">
          <h1 className={title.length > 40 ? "long" : ""}>{title}</h1>
          {by && <div className="by">{by}</div>}
          <div className="info">{kind && info ? `${kind} · ` : kind}{info}</div>
          <div className="actions">
            {onPlay && <button className="act fill" onClick={onPlay}><Icon n="play" s={17} />Lecture</button>}
            {mix}{extra}
          </div>
        </div>
      </div>
      <div className="body">{children}</div>
    </div>
  );
}

export function PlaylistView({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["playlist", id], queryFn: () => loadPlaylist(id) });
  if (!q.data) return <State q={q} />;
  const { meta, tracks } = q.data;
  return (
    <Page tint={img(meta.images, 64)} cover={<Cover images={meta.images} size={300} cls="xl" />} title={meta.name} by={meta.owner?.display_name}
      kind="Playlist" info={<>{tracks.length} titres, {fmtTotal(tracks.reduce((s, t) => s + t.duration_ms, 0))}</>}
      onPlay={tracks.length ? () => P.play({ context: meta.uri, list: tracks, track: P.isShuffled() ? undefined : tracks[0] }) : undefined}>
      {tracks.length ? <FilterList tracks={tracks} context={meta.uri} /> : <div className="empty">Cette playlist est vide. Fais un clic droit sur un titre, puis « Ajouter à une playlist ».</div>}
    </Page>
  );
}

function SaveAlbum({ uri }: { uri: string }) {
  const [on, toggle] = useSaved(uri);
  return <Btn n={on ? "check" : "add"} s={22} on={on} label={on ? "Retirer de ta bibliothèque" : "Ajouter à ta bibliothèque"} onClick={toggle} />;
}

export function AlbumView({ id }: { id: string }) {
  const spot = useSpot();
  const q = useQuery({ queryKey: ["album", id], queryFn: () => loadAlbum(id) });
  const artist = q.data?.meta.artists[0];
  const more = useQuery({ queryKey: ["artist-albums", artist?.id], queryFn: () => loadArtistAlbums(artist.id), enabled: !!artist });
  if (!q.data) return <State q={q} />;
  const { meta, tracks } = q.data;
  const date = meta.release_date?.length === 10 ? new Date(meta.release_date + "T12:00").toLocaleDateString("fr-FR", { dateStyle: "long" }) : meta.release_date;
  return (
    <Page tint={img(meta.images, 64)} cover={<Cover images={meta.images} size={300} cls="xl" />} title={meta.name} by={<Artists list={meta.artists} />}
      kind={meta.album_type === "single" ? "Single" : "Album"} info={<>{meta.release_date?.slice(0, 4)} {spot ? "•" : "·"} {tracks.length} titres, {fmtTotal(tracks.reduce((s, t) => s + t.duration_ms, 0))}</>}
      onPlay={() => P.play({ context: meta.uri, list: tracks, track: P.isShuffled() ? undefined : tracks[0] })} extra={<SaveAlbum uri={meta.uri} />}>
      <TrackList tracks={tracks} context={meta.uri} showAlbum={false} header />
      <div className="legal">{date}{(meta.copyrights ?? []).map((c: any, i: number) => <div key={i}>{c.type === "P" ? "℗ " : "© "}{c.text.replace(/^\s*(\([CP]\)|[©℗])\s*/i, "")}</div>)}</div>
      <Shelf title={`Plus de ${artist?.name}`}>{(more.data ?? []).filter((a) => a.id !== id).map((a) => <AlbumCard key={a.id} a={a} sub={a.release_date?.slice(0, 4)} />)}</Shelf>
    </Page>
  );
}

export function LikedView() {
  const q = useLiked();
  const likedName = useLikedName();
  if (!q.data) return <State q={q} />;
  const t = q.data;
  return (
    <Page kind="Playlist" cover={<LikedCover cls="xl" />} title={likedName} info={`${t.length} titres, ${fmtTotal(t.reduce((s, x) => s + x.duration_ms, 0))}`}
      onPlay={t.length ? () => P.play({ uris: t.slice(0, 100).map((x) => x.uri), list: t, track: P.isShuffled() ? undefined : t[0] }) : undefined}>
      <FilterList tracks={t} />
    </Page>
  );
}

export function LocalView() {
  const l = useLocal();
  const pick = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!l.scanned && !l.loading) refresh(); }, []);
  return (
    <Page cover={<GlyphCover n="folder" cls="xl" />} kind={"Playlist"} wide title="Fichiers locaux" by="Sur ce PC"
      info={l.loading ? "Analyse des dossiers…" : `${l.tracks.length} titres`}
      onPlay={l.tracks.length ? () => P.playLocal(l.tracks, 0) : undefined}
      extra={<>
        <button className="pill" onClick={addFolder}>Ajouter un dossier</button>
        <button className="pill" onClick={() => pick.current?.click()}>Ajouter des fichiers</button>
        <input ref={pick} type="file" multiple accept="audio/*,.mp3,.flac,.m4a,.ogg,.wav,.opus" hidden onChange={async (e) => { const f = e.target.files; if (f?.length) await (await import("./local")).addFiles(f); e.target.value = ""; }} />
      </>}>
      {l.error && <div className="empty">Erreur : {l.error}</div>}
      <div className="folders">
        {l.folders.map((d) => <span className="chip folder" key={d} title={d}>{d}<button aria-label={`Retirer ${d}`} onClick={() => setFolders(l.folders.filter((x) => x !== d))}>✕</button></span>)}
      </div>
      {!l.loading && !l.tracks.length && !l.error && <div className="empty">Aucun fichier audio trouvé. Ajoute un dossier ou des fichiers (mp3, flac, m4a, ogg, wav).</div>}
      {l.tracks.length > 0 && <FilterList tracks={l.tracks} />}
    </Page>
  );
}

function FollowButton({ uri }: { uri: string }) {
  const [on, toggle] = useSaved(uri);
  return on === undefined ? null : <button className="pill" onClick={toggle}>{on ? "Suivi" : "Suivre"}</button>;
}

export function ArtistView({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["artist", id], queryFn: () => get(`/artists/${id}`, 86_400) });
  const liked = useLiked();
  const known = useMemo(() => knownArtist(id), [id, liked.data]);
  const a = q.data ?? known;
  const seed = a && { id, name: a.name };
  const top = useQuery(artistTopQuery(seed));
  const songs = useQuery(artistSongsQuery(seed));
  const albums = useQuery({ queryKey: ["artist-albums", id], enabled: !!a, queryFn: () => loadDiscography(id, a.name) });
  const [all, setAll] = useState(false);
  if (!a) return <State q={q} />;
  const mine = (liked.data ?? []).filter((t) => t.artists.some((x) => idOf(x) === id));
  const list = songs.data ?? top.data ?? [];
  const failed = [songs, albums].filter((x) => x.isError);
  return (
    <Page kind="Artiste" tint={img(a.images, 64)} cover={<Cover images={a.images} size={300} cls="xl round" />} title={a.name}
      info={mine.length > 0 && `${mine.length} ${mine.length > 1 ? "titres favoris" : "titre favori"}`} onPlay={() => P.play({ context: a.uri })} extra={<FollowButton uri={a.uri} />}>
      {failed.length > 0 && <div className="notice"><span>Une partie de la page manque. {niceError(failed[0].error)}</span><button className="pill" onClick={() => failed.forEach((x) => x.refetch())}>Réessayer</button></div>}
      {list.length > 0 && <section><div className="shead"><h2>Titres populaires</h2></div><TrackList tracks={list} /></section>}
      {songs.isLoading && <div className="empty">Chargement des titres…</div>}
      <Shelf title="Discographie">{uniqueAlbums(albums.data ?? []).map((al) => <AlbumCard key={al.id} a={al} sub={al.release_date?.slice(0, 4)} />)}</Shelf>
      {mine.length > 0 && (
        <section>
          <div className="shead"><h2>Tes titres favoris</h2>{mine.length > 5 && <button className="more" onClick={() => setAll(!all)}>{all ? "Réduire" : "Tout afficher"}</button>}</div>
          <TrackList tracks={all ? mine : mine.slice(0, 5)} />
        </section>
      )}
    </Page>
  );
}

function LinkTrack({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["track", id], queryFn: () => get(`/tracks/${id}`, 30 * 86_400) });
  if (!q.data) return <State q={q} />;
  return (
    <div className="page"><div className="body">
      <div className="phead"><h1>Lien Spotify</h1></div>
      <TrackList tracks={[q.data as Track]} header />
    </div></div>
  );
}

export function SearchView({ q }: { q: string }) {
  const link = parseSpotifyLink(q);
  return link?.k === "track" ? <LinkTrack id={link.id} /> : <TextSearch q={q} />;
}

function TextSearch({ q }: { q: string }) {
  const dq = useDeferredValue(q.trim());
  const res = useQuery({
    queryKey: ["search", dq],
    queryFn: async () => {
      await new Promise((r) => setTimeout(r, 140));
      return get(`/search?q=${encodeURIComponent(dq)}&type=track,album,artist,playlist&limit=10`, 3600);
    },
    enabled: dq.length > 1,
    placeholderData: keepPreviousData,
  });
  if (dq.length < 2) return <div className="empty">Cherche un titre, un artiste, un album ou une playlist.</div>;
  const d = res.data;
  if (!d) return <State q={res} />;
  const of = (k: string): any[] => (d[k]?.items ?? []).filter(Boolean);
  return (
    <div className="page" style={{ opacity: res.isPlaceholderData ? 0.7 : 1 }}>
      <div className="body">
        <div className="phead"><h1>Recherche</h1></div>
        {of("tracks").length > 0 && <section><div className="shead"><h2>Titres</h2></div><TrackList tracks={of("tracks").slice(0, 6)} /></section>}
        <Shelf title="Artistes">{of("artists").map((a) => <ArtistCard key={a.id} a={a} />)}</Shelf>
        <Shelf title="Albums">{of("albums").map((a) => <AlbumCard key={a.id} a={a} />)}</Shelf>
        <Shelf title="Playlists">{of("playlists").map((p) => <PlaylistCard key={p.id} p={p} />)}</Shelf>
      </div>
    </div>
  );
}

const MIX_COLORS = [["#ff5a1f", "#c81e0e"], ["#ff4f8b", "#b3125a"], ["#8f5bff", "#4a1fb8"], ["#2f8dff", "#0f3fae"], ["#1fbf8a", "#0a6a55"], ["#ffb020", "#c8600a"]];
const TAGS = ["#1ef0f0", "#f4f13c", "#ff4a32", "#ff9fd8", "#cff56a", "#b4b0ff"];
const MixCover = ({ m, cls = "" }: { m: { id: string; faces: any[][] }; cls?: string }) => {
  if (useSpot()) return (
    <div className={"mixs " + cls} style={{ ["--t" as any]: TAGS[(+m.id - 1) % TAGS.length] }}>
      <Cover images={m.faces[0]} size={300} /><span className="mt">Daily Mix</span><span className="mn">{m.id.padStart(2, "0")}</span>
    </div>
  );
  const [a, b] = MIX_COLORS[(+m.id - 1) % MIX_COLORS.length];
  return (
    <div className={"mixc " + cls} style={{ background: `linear-gradient(165deg, ${a}, ${b})` }}>
      {m.faces.slice(0, 3).map((f, i) => <Cover key={i} images={f} size={i ? 160 : 300} cls={"face f" + (i + 1)} />)}
      <span className="mlogo">Rustune</span><b>Mix {m.id}</b>
    </div>
  );
};
export function MixView({ id }: { id: string }) {
  const spot = useSpot();
  const { mixes, loading } = useMixes();
  const m = mixes.find((x) => x.id === id);
  if (!m) return <div className="empty">{loading ? "Chargement…" : "Ce mix n'est pas disponible pour le moment."}</div>;
  return (
    <Page tint={img(m.images, 64)} color={MIX_COLORS[(+m.id - 1) % MIX_COLORS.length][0]} cover={<MixCover m={m} cls="xl" />} kind="Playlist" title={m.title} by={m.sub} info={`Renouvelé chaque jour ${spot ? "•" : "·"} ${m.tracks.length} titres, ${fmtTotal(m.tracks.reduce((s, t) => s + t.duration_ms, 0))}`}
      onPlay={() => P.play({ uris: m.tracks.map((t) => t.uri), list: m.tracks, track: P.isShuffled() ? undefined : m.tracks[0] })}>
      <FilterList tracks={m.tracks} />
    </Page>
  );
}

const MOOD_PHOTOS = import.meta.glob("./assets/moods/*.{svg,jpg,jpeg,png,webp}", { eager: true, import: "default" }) as Record<string, string>;
const photoOf = (id: string) => Object.entries(MOOD_PHOTOS).find(([k]) => k.split("/").pop()!.replace(/\.\w+$/, "") === id)?.[1];
const MoodCover = ({ m, cls = "" }: { m: { id: string; name: string; colors: [string, string] }; cls?: string }) => {
  const photo = photoOf(m.id);
  const tint = `linear-gradient(155deg, ${m.colors[0]}, ${m.colors[1]})`;
  return (
    <div className={"mixc mood " + cls} style={{ background: photo ? `linear-gradient(to top, #000b, #0000 50%), linear-gradient(to bottom, #0006, #0000 32%), url("${photo}") center / cover, ${tint}` : tint }}>
      <span className="mlogo">Rustune</span><b>{m.name}</b>
    </div>
  );
};
export function MoodView({ id }: { id: string }) {
  const { mood, tracks, loading, reroll } = useMood(id);
  if (!mood) return <div className="empty">Ambiance introuvable.</div>;
  if (!tracks.length) return <div className="empty">{loading ? "Préparation du mix…" : <><p>Spotify n'a rien renvoyé pour cette ambiance.</p><button className="pill" onClick={reroll}>Réessayer</button></>}</div>;
  return (
    <Page tint={undefined} color={mood.colors[0]} cover={<MoodCover m={mood} cls="xl" />} kind="Playlist" title={`Mix ${mood.name}`} by={mood.sub} info={`Tiré de tout Spotify · ${tracks.length} titres, ${fmtTotal(tracks.reduce((s, t) => s + t.duration_ms, 0))}`}
      onPlay={() => P.play({ uris: tracks.map((t) => t.uri), list: tracks, track: P.isShuffled() ? undefined : tracks[0] })}
      extra={<button className="act" onClick={reroll}>Changer</button>}>
      <FilterList tracks={tracks} />
    </Page>
  );
}

function Pick({ x }: { x: any }) {
  const go = useGo();
  const k = x.uri.includes(":playlist:") ? "playlist" : "album";
  return (
    <button className="pick" style={{ ["--c" as any]: useCoverColor(img(x.images, 64)) }} onClick={() => go({ k, id: idOf(x) })}>
      <Cover images={x.images} size={300} />
      <span className="cap"><b>{x.name}</b><span className="sub">{k === "playlist" ? "Playlist" : artistsOf(x) || "Album"}</span></span>
    </button>
  );
}
const FILTERS = { all: "Tout", playlists: "Playlists", albums: "Albums", artists: "Artistes" };
const uniq = <T extends { uri: string }>(l: T[]) => [...new Map(l.filter(Boolean).map((x) => [x.uri, x])).values()];

export function HomeView({ playlists, albums, artists }: { playlists: any[]; albums: any[]; artists: any[] }) {
  const go = useGo();
  const { fire, animations, home } = useSettings();
  const show = (k: string) => !home.includes(k);
  const fresher = isFree() && !hasHistory();
  const spot = useSpot(), likedName = useLikedName(), me = useMe();
  const [f, setF] = useState<keyof typeof FILTERS>("all");
  const recent = useCachedQuery<any[]>("recent", async () => uniq((await get("/me/player/recently-played?limit=50", 300)).items.map((i: any) => i.track?.album)));
  const topTracks = useTopTracks();
  const { mixes, more, loading: mixing } = useMixes();
  const [count, setCount] = useState(50);
  const oldTracks = useCachedQuery<any[]>("old-tracks", async () => uniq((await get("/me/top/tracks?time_range=long_term&limit=50", 21_600)).items.map((t: any) => t.album)));
  const topArtists = useTopArtists();
  const taste = useTaste();
  const ta = useMemo(() => (topArtists.data ?? []).filter((a) => a && !avoidsArtist(a.id)), [topArtists.data, taste]);

  const fresh = useQuery({
    queryKey: ["fresh", ta.slice(0, 6).map((a) => a.id).join()],
    enabled: ta.length > 0,
    queryFn: async () => {
      const res = await Promise.all(ta.slice(0, 6).map((a) => loadArtistAlbums(a.id).catch(() => [])));
      return uniq(res.flat()).sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? "")).slice(0, 12);
    },
  });

  const popular = useQuery({ queryKey: ["popular"], queryFn: popularPlaylists, enabled: isFree(), staleTime: 6 * 3600_000 });
  const all = f === "all";
  const recents = recent.data ?? [];
  const tiles = uniq([...recents.slice(0, 4), ...playlists, ...albums, ...(popular.data ?? [])]).slice(0, 7);
  const recentShelf = all && show("recent") && <Shelf title="Récents">{recents.slice(0, 14).map((a) => <AlbumCard key={a.uri} a={a} />)}</Shelf>;
  return (
    <div className="page home">
      {fire && <Fire moving={animations} />}
      <div className="body">
        <div className="phead"><h1>Accueil</h1><div className="chips">
          {(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((k) => <button key={k} className={"chip" + (f === k ? " on" : "")} onClick={() => setF(k)}>{FILTERS[k]}</button>)}
        </div></div>
        {all && (
          show("picks") && <Shelf title="Sélection pour toi" tall>{[
            <button key="liked" className="pick" style={{ ["--c" as any]: "var(--accent)" }} onClick={() => go({ k: "liked" })} onMouseEnter={prefetch.liked}>
              <LikedCover /><span className="cap"><b>{likedName}</b><span className="sub">Playlist</span></span>
            </button>,
            ...tiles.map((x) => <Pick key={x.uri} x={x} />),
          ]}</Shelf>
        )}
        {all && recent.isError && String(recent.error).startsWith("403") && (
          <div className="notice">
            <span>Reconnecte Spotify une fois pour afficher tes écoutes récentes et suivre des artistes.</span>
            <button className="pill" onClick={() => invoke("login").then(() => location.reload()).catch((e) => P.set({ error: String(e) }))}>Reconnecter</button>
          </div>
        )}
        {spot && recentShelf}
        {mixing && (all || f === "playlists") && show("mixes") && <div className="sub mixing">Préparation de tes Daily Mix…</div>}
        {(all || f === "playlists") && show("mixes") && <Shelf kicker="Conçu pour" title={spot ? me.data?.display_name ?? "toi" : "Tes Daily Mix"}>{mixes.map((m) => (
          <Card key={m.id} cover={<MixCover m={m} />} title={spot ? undefined : m.title} sub={m.sub} onClick={() => go({ k: "mix", id: m.id })} onPlay={() => P.play({ uris: m.tracks.map((t) => t.uri), list: m.tracks, track: P.isShuffled() ? undefined : m.tracks[0] })} />
        ))}</Shelf>}
        {(all || f === "playlists") && show("moods") && <Shelf kicker="Selon ton humeur" title="Mix par ambiance">{MOODS.map((m) => (
          <Card key={m.id} cover={<MoodCover m={m} />} title={`Mix ${m.name}`} sub={m.sub} onClick={() => go({ k: "mood", id: m.id })} />
        ))}</Shelf>}
        {!spot && recentShelf}
        {all && show("top") && <Shelf title={fresher ? "Titres du moment" : "Tes titres du moment"}>{(topTracks.data ?? []).filter((t) => t && wanted(t)).map((t, i, l) => (
          <Card key={t.uri} images={t.album.images} title={t.name} sub={artistsOf(t)} onClick={() => go({ k: "album", id: idOf(t.album) })}
            onPlay={() => P.play({ uris: l.slice(i).map((x) => x.uri), list: l.slice(i), track: t })}
            onMenu={(e) => openTrackMenu(e, t, () => P.play({ uris: l.slice(i).map((x) => x.uri), list: l.slice(i), track: t }))} />
        ))}</Shelf>}
        {(all || f === "albums") && show("fresh") && <Shelf title={fresher ? "Nouveautés" : "Nouveautés de tes artistes"}>{(fresh.data ?? []).map((a) => <AlbumCard key={a.uri} a={a} />)}</Shelf>}
        {(all || f === "artists") && show("artists") && <Shelf title={fresher ? "Artistes du moment" : "Tes artistes préférés"}>{ta.map((a) => <ArtistCard key={a.id} a={a} />)}</Shelf>}
        {(all || f === "albums") && show("old") && <Shelf title={isFree() ? "Albums du moment" : "Réécoute tes anciens favoris"}>{(oldTracks.data ?? []).slice(0, 14).map((a) => <AlbumCard key={a.uri} a={a} />)}</Shelf>}
        {(all || f === "playlists") && show("playlists") && <Shelf title="Tes playlists">{playlists.filter(Boolean).map((p) => <PlaylistCard key={p.id} p={p} />)}</Shelf>}
        {(all || f === "albums") && show("albums") && <Shelf title="Tes albums">{albums.filter(Boolean).map((a) => <AlbumCard key={a.id} a={a} />)}</Shelf>}
        {all && show("more") && more.length > 0 && (
          <section>
            <div className="shead"><div><h2>Titres proposés</h2><div className="sub">D'après les artistes que tu écoutes le plus. La liste change chaque jour.</div></div></div>
            <TrackList tracks={more.slice(0, count)} header />
            {more.length > count && <div className="morebtn"><button className="pill" onClick={() => setCount(count + 50)}>Afficher plus de titres</button></div>}
          </section>
        )}
        {f === "artists" && <Shelf title="Artistes suivis">{artists.filter(Boolean).map((a) => <ArtistCard key={a.id} a={a} />)}</Shelf>}
      </div>
    </div>
  );
}
