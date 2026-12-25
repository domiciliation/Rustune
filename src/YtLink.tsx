import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import * as P from "./player";
import { toast } from "./Menu";
import { checkYtKey, KEY_PATTERN, setYtKey } from "./yt";

const PAGE = "https://console.cloud.google.com/apis/library/youtube.googleapis.com";

export function useYtSetup() {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [outside, setOutside] = useState(false);
  const last = useRef("");
  const link = useCallback(async (text: string) => {
    const k = text.match(KEY_PATTERN)?.[0];
    if (!k || k === last.current) return;
    last.current = k;
    setBusy(true);
    setMsg("Vérification de la clé…");
    const problem = await checkYtKey(k);
    setBusy(false);
    if (problem) { last.current = ""; return setMsg(problem); }
    setMsg("");
    setYtKey(k);
    P.askKey(false);
    toast("YouTube est lié");
  }, []);
  useEffect(() => {
    if (!outside) return;
    const read = () => { invoke<string>("read_clipboard").then(link).catch(() => {}); };
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [outside, link]);
  const browser = () => { setOutside(true); invoke("open_url", { url: PAGE }).catch((e) => setMsg(String(e))); };
  const start = async () => {
    setBusy(true);
    setMsg("Suis le bandeau rouge dans la fenêtre Google.");
    try {
      await link(await invoke<string>("setup_youtube"));
    } catch (e) {
      const why = String(e);
      if (why === "google_refused") {
        setMsg("Google refuse la connexion dans cette fenêtre. La page s'ouvre dans ton navigateur : copie la clé, puis reviens ici.");
        browser();
      } else setMsg(why === "setup_closed" ? "Fenêtre fermée avant la fin. Tu peux recommencer." : why === "already_open" ? "La fenêtre Google est déjà ouverte." : why);
    }
    setBusy(false);
  };
  return { msg, busy, start, browser, link };
}

export function YtLink({ overlay = false }: { overlay?: boolean }) {
  const { msg, busy, start, browser, link } = useYtSetup();
  return (
    <div className={"ytgate" + (overlay ? " over" : "")}>
      <div className="ytcard">
        <h2>Écoute sans Premium</h2>
        <p>Rustune joue la musique depuis YouTube. Relie ton compte Google une seule fois, c'est gratuit.</p>
        <button className="ytgo" disabled={busy} onClick={start}>Lier YouTube</button>
        {msg && <p className="ytmsg" role="status">{msg}</p>}
        <button className="ytalt" onClick={browser}>Ouvrir plutôt dans mon navigateur</button>
        <input className="ytpaste" type="password" aria-label="Clé API YouTube" placeholder="J'ai déjà une clé : la coller ici" onChange={(e) => link(e.target.value)} />
        {overlay && <button className="ytalt" onClick={() => P.askKey(false)}>Plus tard</button>}
      </div>
    </div>
  );
}
