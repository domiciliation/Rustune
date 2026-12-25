import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get, img } from "./api";
import { Artists, Btn, Cover, LikeButton, LiveCover } from "./components";
import { artistsOf, idOf, knownArtist, useCoverColor, useGo, useSaved } from "./data";
import { activeAt, useLyrics } from "./Full";
import { openTrackMenu } from "./Menu";
import * as P from "./player";
import { usePlayer, type Track } from "./player";

function LyricsCard({ track, onLyrics }: { track: Track; onLyrics: () => void }) {
  const { lines, plain } = useLyrics(track);
  const paused = usePlayer((s) => s.paused);
  const color = useCoverColor(img(track.album.images, 64));
  const [at, setAt] = useState(0);
  useEffect(() => {
    const tick = () => setAt(Math.max(0, activeAt(lines, P.getPos())));
    tick();
    if (paused || !lines.length) return;
    const id = setInterval(tick, 300);
    return () => clearInterval(id);
  }, [lines, paused, track.uri]);
  const shown = lines.length ? lines.slice(at, at + 3).map((l) => l.text || "♪") : (plain ?? "").split("\n").filter(Boolean).slice(0, 3);
  if (!shown.length) return null;
  return (
    <button className="nlyr" style={{ ["--c" as any]: color }} onClick={onLyrics}>
      <b>Aperçu des paroles</b>
      <span>{shown.map((l, i) => <span key={i + l} className={i ? "" : "cur"}>{l}</span>)}</span>
    </button>
  );
}

function ArtistCard({ a }: { a: { id?: string; uri?: string; name: string } }) {
  const go = useGo();
  const id = idOf(a);
  const known = knownArtist(id);
  const q = useQuery({ queryKey: ["artist", id], queryFn: () => get(`/artists/${id}`, 86_400), enabled: !!id && !known?.images?.length });
  const [on, toggle] = useSaved(`spotify:artist:${id}`);
  const photo = img(q.data?.images ?? known?.images, 300);
  return (
    <div className="nart" onClick={() => id && go({ k: "artist", id })}>
      <div className="ph">{photo && <img src={photo} alt="" draggable={false} />}<b>À propos de l'artiste</b></div>
      <div className="follow"><div className="meta"><div className="title">{a.name}</div></div>
        {on !== undefined && <button className="pill" onClick={(e) => { e.stopPropagation(); toggle(); }}>{on ? "Abonné" : "Suivre"}</button>}</div>
    </div>
  );
}

export function SpotPanel({ still, onQueue, onFull, onLyrics, onClose }: { still: boolean; onQueue: () => void; onFull: () => void; onLyrics: () => void; onClose: () => void }) {
  const track = usePlayer((s) => s.track);
  const next = usePlayer((s) => s.next);
  if (!track) return <aside className="panel nspot"><p className="empty">Lance un titre pour le voir ici.</p></aside>;
  return (
    <aside className="panel nspot">
      <Btn n="x" s={18} className="nclose" label="Fermer le panneau" onClick={onClose} />
      <div className="nbig" key={track.uri} onClick={onFull} title="Pochette en grand" onContextMenu={(e) => openTrackMenu(e, track)}>
        <LiveCover track={track} still={still} />
        <div className="ncap" onClick={(e) => e.stopPropagation()}>
          <div className="meta"><div className="name">{track.name}</div><div className="sub"><Artists list={track.artists} /></div></div>
          <LikeButton track={track} s={22} />
        </div>
      </div>
      <div className="nbody">
        <LyricsCard key={track.uri} track={track} onLyrics={onLyrics} />
        {!track.local && track.artists[0] && <ArtistCard key={idOf(track.artists[0])} a={track.artists[0]} />}
        {next[0] && (
          <div className="nnext">
            <div className="shead"><b>Suivant dans la file d'attente</b><button className="all" onClick={onQueue}>Ouvrir la file</button></div>
            <div className="qi"><Cover images={next[0].album?.images} cls="c40" /><div className="meta"><div className="title">{next[0].name}</div><div className="sub">{artistsOf(next[0])}</div></div></div>
          </div>
        )}
      </div>
    </aside>
  );
}
