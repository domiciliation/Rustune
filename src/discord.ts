import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { get, img, qc } from "./api";
import { getPos, usePlayer } from "./player";
import { DISCORD_APP, useSettings } from "./settings";

export const appId = (own: string) => { const id = own.trim() || DISCORD_APP; return /^\d{17,20}$/.test(id) ? id : ""; };

const photoOf = (id: string) => qc.fetchQuery({ queryKey: ["artist", id], queryFn: () => get(`/artists/${id}`, 86_400), staleTime: 86_400_000 }).then((a: any) => img(a.images, 250)).catch(() => "");

export function useDiscord() {
  const { discord: d } = useSettings();
  const track = usePlayer((s) => s.track);
  const live = usePlayer((s) => s.mode === "youtube" && !s.paused);
  const duration = usePlayer((s) => s.duration);
  const begin = usePlayer((s) => (s.mode === "youtube" && !s.paused ? Math.round((s.ts - s.position) / 3000) : 0));
  const [photo, setPhoto] = useState<{ id: string; url: string }>();
  const app = appId(d.app), artist = track?.artists[0]?.id;
  const on = d.show && !!app && live && !!track;
  useEffect(() => {
    if (!on || !d.photo || !artist) return;
    let here = true;
    photoOf(artist).then((url) => here && setPhoto({ id: artist, url }));
    return () => { here = false; };
  }, [on, d.photo, artist]);
  useEffect(() => {
    if (!on) { invoke("set_presence", { presence: null }).catch(() => {}); return; }
    const timer = setTimeout(() => {
      const start = Math.round(Date.now() - getPos());
      invoke("set_presence", { presence: {
        app, title: track!.name, artist: track!.artists.map((a) => a.name).join(", "), cover: img(track!.album.images, 500),
        photo: d.photo && photo?.id === artist ? photo!.url : "", start: d.time ? start : 0, end: d.time ? start + Math.round(duration) : 0, buttons: d.buttons,
      } }).catch(() => {});
    }, 700);
    return () => clearTimeout(timer);
  }, [on, app, track?.uri, track?.album.images, begin, duration, photo, d.photo, d.time, d.buttons]);
}
