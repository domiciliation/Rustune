import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import * as P from "./player";
import { setYtOnly, ytOnly } from "./catalog";
import { appId } from "./discord";
import { resetTaste } from "./taste";
import { useYtSetup } from "./YtLink";
import { setYtKey, setYtOn, useYtKey, ytOn } from "./yt";
import { DISCORD_APP, setDiscord, ACCENTS, BAR_HIDEABLE, BAR_ITEMS, FLAT, FREQS, accentOf, bgImage, chooseBackground, clearBackground, headroom, POINTS, PRESETS, response, setBar, setBg, setCoverBg, setViz, setFading, setTheme, HOME, setMixer, setSettings, useSettings, type BarItem, type Mixer } from "./settings";
import { useRef } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { checkUpdate, installUpdate, useUpdate } from "./update";
import { qc } from "./api";
import { forgetLiked } from "./data";
import { Icon } from "./components";

const tool = (t: string) => invoke("open_audio_tool", { tool: t }).catch((e) => P.set({ error: String(e) }));
const db = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(Number.isInteger(v) ? 0 : 1)} dB`;
const hz = (f: number) => (f >= 1000 ? `${f / 1000}k` : String(f));

function Switch({ on, onChange, title, children }: { on: boolean; onChange: (v: boolean) => void; title: string; children?: ReactNode }) {
  return (
    <label className="opt">
      <span className="meta"><b>{title}</b>{children && <small>{children}</small>}</span>
      <input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function Slider({ label, value, min, max, step = 0.5, reset, show, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; reset: number; show: string; onChange: (v: number) => void;
}) {
  const at = (v: number) => ((v - min) / (max - min)) * 100;
  return (
    <label className="knob" title="Double-clic : valeur d'origine" onDoubleClick={() => onChange(reset)}>
      <span>{label}</span><output>{show}</output>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)}
        style={{ "--a": `${Math.min(at(value), at(reset))}%`, "--b": `${Math.max(at(value), at(reset))}%` } as CSSProperties} />
    </label>
  );
}

function Curve({ m }: { m: Mixer }) {
  const line = useMemo(() => {
    const y = (v: number) => 60 - Math.max(-18, Math.min(18, v)) * 3;
    return response(m).map((v, i) => `${i ? "L" : "M"}${((i / (POINTS.length - 1)) * 600).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  }, [m]);
  return (
    <svg className="curve" viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-label="Courbe de réponse du mixeur">
      <path d="M0 24H600M0 60H600M0 96H600" className="gridl" />
      <path d={`${line}L600 60L0 60Z`} className="area" />
      <path d={line} className="line" />
    </svg>
  );
}

const sameAs = (m: Mixer, p: Partial<Mixer>) => {
  const t = { ...FLAT, ...p };
  return m.bass === t.bass && m.treble === t.treble && (m.bass === 0 || m.bassFreq === t.bassFreq) && m.bands.every((b, i) => b === t.bands[i]);
};

function Choice<T extends string>({ title, value, options, onChange }: { title: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div className="opt"><span className="meta"><b>{title}</b></span>
      <select aria-label={title} value={value} onChange={(e) => onChange(e.target.value as T)}>{(Object.entries(options) as [T, string][]).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
  );
}

const DISCORD_STATE: Record<string, string> = {
  on: "Affiché sur ton profil Discord.",
  closed: "Discord n'est pas ouvert. Nouvel essai automatique.",
  bad_id: "Discord ne reconnaît pas cet identifiant d'application.",
};
function DiscordSettings() {
  const { discord: d } = useSettings();
  const app = appId(d.app);
  const state = useQuery({ queryKey: ["discord"], queryFn: () => invoke<string>("presence_status"), enabled: d.show && !!app, refetchInterval: 2000, staleTime: 0 });
  const said = state.data ?? "";
  const status = !app ? "Colle l'identifiant de ton application Discord pour activer l'affichage." : DISCORD_STATE[said] ?? (said.startsWith("error") ? "Discord a refusé l'affichage : " + said.slice(7) : "En attente d'un titre lu avec YouTube.");
  return (
    <section>
      <h2>Discord</h2>
      <div className="group">
        <Switch on={d.show} onChange={(show) => setDiscord({ show })} title="Afficher ce que j'écoute">{d.show ? status : "Le titre lu avec YouTube apparaît sur ton profil Discord."}</Switch>
        {d.show && <>
          <div className="opt"><span className="meta"><b>Identifiant de l'application</b><small>Laisse vide pour utiliser celle de Rustune.</small></span>
            <span className="dapp"><input aria-label="Identifiant de l'application Discord" inputMode="numeric" placeholder={DISCORD_APP ? "Par défaut" : "17 à 20 chiffres"} value={d.app} onChange={(e) => setDiscord({ app: e.target.value.replace(/\D/g, "").slice(0, 20) })} />
              <button className="pill" onClick={() => invoke("open_url", { url: "https://discord.com/developers/applications" })}>Ouvrir Discord</button></span></div>
          <Switch on={d.photo} onChange={(photo) => setDiscord({ photo })} title="Photo de l'artiste">En petit, sur le coin de la pochette.</Switch>
          <Switch on={d.time} onChange={(time) => setDiscord({ time })} title="Barre de progression">Le temps écoulé et la durée du titre.</Switch>
          <Switch on={d.buttons} onChange={(buttons) => setDiscord({ buttons })} title="Boutons">« Download Rustune » et « Join the Community », vers GitHub.</Switch>
        </>}
      </div>
    </section>
  );
}

const move = (a: BarItem[], i: number, d: number) => { const l = a.slice(); l.splice(i + d, 0, l.splice(i, 1)[0]); return l; };

export function SettingsView() {
  const [yon, setYon] = useState(ytOn());
  const ykey = useYtKey();
  const yts = useYtSetup();
  const bgPick = useRef<HTMLInputElement>(null);
  const s = useSettings();
  const m = s.mixer;
  const sleep = P.usePlayer((x) => x.sleep);
  const upd = useUpdate();
  const ver = useQuery({ queryKey: ["version"], queryFn: () => getVersion().catch(() => ""), staleTime: Infinity });
  const auto = useQuery({ queryKey: ["autostart"], queryFn: () => invoke<boolean>("get_autostart"), staleTime: 0 });
  const info = useQuery({ queryKey: ["audio-info"], queryFn: () => invoke<{ installed: boolean; devices: { id: string; name: string; apo: boolean; default: boolean }[] }>("audio_info"), staleTime: 0, refetchOnWindowFocus: true });
  const devices = info.data?.devices ?? [];
  const target = devices.find((d) => (m.device ? d.id === m.device : d.default));
  const cut = m.auto ? headroom(m) : 0;
  return (
    <div className="page settings">
      <div className="body">
        <div className="phead"><h1>Paramètres</h1></div>

        <section>
          <h2>Apparence</h2>
          <div className="group">
          <div className="opt"><span className="meta"><b>Thème</b><small>Change toute l'apparence de Rustune.</small></span>
            <span className="themes" role="radiogroup" aria-label="Thème">
              {(["apple", "spotify"] as const).map((t) => <button key={t} role="radio" aria-checked={s.theme === t} className={`th ${t}${s.theme === t ? " on" : ""}`} onClick={() => setTheme(t)}><i><u /><em /></i>{t === "apple" ? "Apple Music" : "Spotify"}</button>)}
            </span></div>
          <div className="opt"><span className="meta"><b>Couleur d'accent</b><small>Boutons, coches et curseurs.</small></span>
            <span className="swatches">
              {Object.entries(ACCENTS).map(([k, c]) => <button key={k} className={"sw" + (s.accent === k ? " on" : "")} style={{ background: c }} title={k} aria-label={k} aria-pressed={s.accent === k} onClick={() => setSettings({ accent: k })} />)}
              <label className={"sw pick" + (!(s.accent in ACCENTS) ? " on" : "")} title="Couleur libre" style={{ background: !(s.accent in ACCENTS) ? accentOf(s) : undefined }}>
                <input type="color" aria-label="Couleur libre" value={accentOf(s)} onChange={(e) => setSettings({ accent: e.target.value })} />
              </label>
            </span></div>
          <div className="opt"><span className="meta"><b>Panneau de droite au démarrage</b></span>
            <select aria-label="Panneau de droite" value={s.panel} onChange={(e) => setSettings({ panel: e.target.value as any })}><option value="now">Titre en cours</option><option value="queue">File d'attente</option><option value="none">Masqué</option></select></div>
          <Choice title="Taille de l'interface" value={String(s.zoom)} options={{ "80": "80 %", "90": "90 %", "100": "100 %", "110": "110 %", "125": "125 %" }} onChange={(z) => setSettings({ zoom: +z })} />
          <Switch on={s.compact} onChange={(compact) => setSettings({ compact })} title="Listes compactes">Affiche plus de titres à l'écran.</Switch>
          <Switch on={s.glass} onChange={(glass) => setSettings({ glass })} title="Effet de verre">Lecteur et menus translucides. À couper sur un PC peu puissant.</Switch>
          <Switch on={s.animations} onChange={(animations) => setSettings({ animations })} title="Animations">Changement de page, changement de titre et mouvement du feu.</Switch>
          <Switch on={s.fire} onChange={(fire) => setSettings({ fire })} title="Feu sur l'accueil">Sans les animations, il reste affiché mais immobile.</Switch>
          </div>
        </section>

        <section>
          <h2>Effets</h2>
          <div className="group">
          <Switch on={s.pageWash} onChange={(pageWash) => setSettings({ pageWash })} title="Fond de page aux couleurs de la pochette">Albums, playlists et mix : un dégradé de la couleur de la pochette derrière l'en-tête.</Switch>
          <Switch on={s.coverAccent} onChange={(coverAccent) => setSettings({ coverAccent })} title="Accent tiré de la pochette">La couleur d'accent suit la pochette du titre en cours.</Switch>
          <Switch on={s.coverBg.on} onChange={(on) => setCoverBg({ on })} title="Fond flou de la pochette">La pochette du titre en cours, floutée, derrière toute l'application.</Switch>
          {s.coverBg.on && <div className="knobs"><Slider label="Intensité" value={s.coverBg.level} min={10} max={100} step={1} reset={60} show={`${s.coverBg.level} %`} onChange={(level) => setCoverBg({ level })} /></div>}
          <Choice title="Transition entre les pages" value={s.tr} options={{ none: "Aucune", soft: "Douce", vivid: "Vive" }} onChange={(tr) => setSettings({ tr: tr as any })} />
          <Switch on={s.viz.on} onChange={(on) => setViz({ on })} title="Visualiseur dans la vue plein écran">Une animation rythmée au bas de l'écran. Spotify ne permet pas d'analyser son son : ce n'est pas le vrai spectre.</Switch>
          {s.viz.on && <Choice title="Style du visualiseur" value={s.viz.style} options={{ bars: "Barres", waves: "Ondes" }} onChange={(style) => setViz({ style: style as any })} />}
          </div>
        </section>

        <section>
          <h2>Sans Premium</h2>
          <div className="group">
          <Switch on={yon} onChange={(v) => { setYon(v); setYtOn(v); }} title="Lire via YouTube">Seulement si ton compte Spotify n'est pas Premium. Avec un compte Premium, Rustune utilise toujours le lecteur Spotify, sans clip.</Switch>
          <Switch on={s.clipLoop} onChange={(clipLoop) => setSettings({ clipLoop })} title="Extrait du clip">Dix secondes du clip en boucle, sans le son, à la place de la pochette dans « Titre en cours ».</Switch>
          <div className="opt"><span className="meta"><b>Compte YouTube</b><small>{ykey ? "YouTube est lié. La clé reste sur ce PC." : yts.msg || "Gratuit. Environ 100 nouveaux titres par jour."}</small></span>
            {ykey ? <button className="pill" onClick={() => setYtKey("")}>Délier</button> : <button className="pill" disabled={yts.busy} onClick={yts.start}>Lier YouTube</button>}</div>
          </div>
        </section>

        <DiscordSettings />

        <section>
          <h2>Fenêtre</h2>
          <div className="group">
          <Switch on={s.tray} onChange={(tray) => setSettings({ tray })} title="Continuer près de l'horloge">
            Fermer la fenêtre laisse la musique tourner. Clique sur l'icône près de l'horloge pour revenir, ou clic droit puis « Quitter ».
          </Switch>
          <Switch on={!!auto.data} onChange={(on) => invoke("set_autostart", { on }).catch((e) => P.set({ error: String(e) })).finally(() => auto.refetch())} title="Lancer avec Windows">Rustune s'ouvre au démarrage du PC.</Switch>
          <Switch on={s.autoUpdate} onChange={(autoUpdate) => setSettings({ autoUpdate })} title="Mises à jour automatiques">Rustune cherche une nouvelle version au lancement, puis te propose de l'installer en un clic.</Switch>
          <div className="opt"><span className="meta"><b>Version</b><small>{upd.checked && !upd.update ? "Tu as la dernière version." : upd.update ? `La version ${upd.update.version} est disponible.` : "Rustune " + (ver.data ?? "")}</small></span>
            {upd.update ? <button className="pill" disabled={upd.busy} onClick={installUpdate}>Installer</button> : <button className="pill" disabled={upd.busy} onClick={() => checkUpdate(true)}>Vérifier</button>}</div>
          <Switch on={s.miniTop} onChange={(miniTop) => setSettings({ miniTop })} title="Mini-lecteur au premier plan">Il reste visible par-dessus les autres fenêtres.</Switch>
          </div>
        </section>

        <section>
          <h2>Fond d'écran</h2>
          <div className="group">
          <div className="opt"><span className="meta"><b>Image de fond</b><small>Choisis une image de ton PC : elle apparaît derrière toute l'application.</small></span>
            <button className="pill" onClick={() => bgPick.current?.click()}>{bgImage() ? "Changer l'image" : "Choisir une image"}</button>
            {bgImage() && <button className="pill" onClick={clearBackground}>Retirer</button>}
            <input ref={bgPick} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) chooseBackground(f).catch((x) => P.set({ error: "Image impossible à utiliser : " + String(x) })); e.target.value = ""; }} /></div>
          {bgImage() && <>
            <Switch on={s.bg.on} onChange={(on) => setBg({ on })} title="Afficher le fond d'écran" />
            <div className="knobs"><Slider label="Assombrir" value={s.bg.dim} min={0} max={90} step={1} reset={55} show={`${s.bg.dim} %`} onChange={(dim) => setBg({ dim })} />
              <Slider label="Flou" value={s.bg.blur} min={0} max={30} step={1} reset={0} show={`${s.bg.blur} px`} onChange={(blur) => setBg({ blur })} /></div>
          </>}
          </div>
        </section>

        <section>
          <h2>Barre du lecteur</h2>
          <div className="group">
          <div className="opt"><span className="meta"><b>Style des barres (volume et progression)</b></span>
            <select aria-label="Style des barres" value={s.bar.slider} onChange={(e) => setBar({ slider: e.target.value as any })}><option value="fine">Fine</option><option value="epais">Épaisse</option><option value="rond">Ronde, toujours visible</option></select></div>
          <p className="hint">Boutons de droite : coche pour afficher, flèches pour changer l'ordre.</p>
          {s.bar.order.map((k, i) => (
            <div className="opt tight" key={k}>
              <label className="meta row-chk"><input type="checkbox" className="chk" checked={!s.bar.hidden.includes(k)} onChange={(e) => setBar({ hidden: e.target.checked ? s.bar.hidden.filter((x) => x !== k) : [...s.bar.hidden, k] })} /> {BAR_ITEMS[k]}</label>
              <button className="pill" disabled={i === 0} aria-label={`Monter ${BAR_ITEMS[k]}`} onClick={() => setBar({ order: move(s.bar.order, i, -1) })}><Icon n="up" s={14} /></button>
              <button className="pill" disabled={i === s.bar.order.length - 1} aria-label={`Descendre ${BAR_ITEMS[k]}`} onClick={() => setBar({ order: move(s.bar.order, i, 1) })}><Icon n="down" s={14} /></button>
            </div>
          ))}
          <p className="hint">Autres éléments :</p>
          {Object.entries(BAR_HIDEABLE).map(([k, label]) => (
            <label className="opt tight" key={k}><span className="meta row-chk"><input type="checkbox" className="chk" checked={!s.bar.hidden.includes(k)} onChange={(e) => setBar({ hidden: e.target.checked ? s.bar.hidden.filter((x) => x !== k) : [...s.bar.hidden, k] })} /> {label}</span></label>
          ))}
          </div>
        </section>

        <section>
          <h2>Lecture</h2>
          <div className="group">
            <Switch on={s.fade.on} onChange={(on) => setFading({ on })} title="Fondu entre les titres">
              Le son baisse doucement à la fin de chaque titre et remonte au début du suivant, pour Spotify comme pour tes fichiers.
            </Switch>
            {s.fade.on && <>
              <div className="knobs"><Slider label="Durée du fondu" value={s.fade.sec} min={1} max={12} step={1} reset={6} show={`${s.fade.sec} s`} onChange={(sec) => setFading({ sec })} /></div>
              <Choice title="Style du fondu" value={s.fade.curve} options={{ douce: "Doux", lineaire: "Régulier", tardive: "Tardif (garde le son plus longtemps)" }} onChange={(curve) => setFading({ curve })} />
              <Switch on={s.fade.fadeIn} onChange={(fadeIn) => setFading({ fadeIn })} title="Fondu au début du titre">Désactivé : le titre suivant commence directement à plein volume.</Switch>
            </>}
            <Switch on={s.fade.pause} onChange={(pause) => setFading({ pause })} title="Pause en douceur">Le son descend et remonte en un quart de seconde au lieu de couper net.</Switch>
            <div className="knobs"><Slider label="Volume maximum" value={s.fade.max} min={20} max={100} step={5} reset={100} show={`${s.fade.max} %`} onChange={(max) => setFading({ max })} /></div>
            <div className="opt"><span className="meta"><b>Minuterie de sommeil</b><small>{typeof sleep === "number" ? `La musique s'arrêtera à ${new Date(sleep).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.` : sleep ? "La musique s'arrêtera à la fin du titre." : "Arrête la musique toute seule, en douceur."}</small></span>
              <select aria-label="Minuterie de sommeil" value={sleep === undefined ? "" : sleep === "track" ? "track" : "on"} onChange={(e) => P.setSleep(e.target.value === "" ? undefined : e.target.value === "track" ? "track" : +e.target.value)}>
                <option value="">Désactivée</option>{typeof sleep === "number" && <option value="on" disabled>En cours</option>}
                <option value="track">À la fin du titre</option>{[15, 30, 45, 60, 90].map((n) => <option key={n} value={n}>Dans {n} min</option>)}
              </select></div>
          </div>
        </section>

        <section>
          <h2>Accueil</h2>
          <div className="group">
            <p className="hint">Rubriques à afficher :</p>
            {Object.entries(HOME).map(([k, label]) => (
              <label className="opt tight" key={k}><span className="meta row-chk"><input type="checkbox" className="chk" checked={!s.home.includes(k)} onChange={(e) => setSettings({ home: e.target.checked ? s.home.filter((x) => x !== k) : [...s.home, k] })} /> {label}</span></label>
            ))}
          </div>
        </section>

        <section>
          <h2>Paroles</h2>
          <div className="group">
            <Choice title="Taille du texte" value={s.lyr.size} options={{ petite: "Petite", normale: "Normale", grande: "Grande" }} onChange={(size) => setSettings({ lyr: { ...s.lyr, size } })} />
            <Switch on={s.lyr.blur} onChange={(blur) => setSettings({ lyr: { ...s.lyr, blur } })} title="Flouter les autres lignes">Met en avant la ligne chantée.</Switch>
          </div>
        </section>

        <section>
          <h2>Mixeur audio</h2>
          <div className="group">
          {info.data && !info.data.installed ? (
            <div className="notice"><span>Le mixeur utilise Equalizer APO, un logiciel gratuit qui traite le son de Windows. Installe-le, redémarre le PC, puis reviens ici.</span><button className="pill" onClick={() => tool("download")}>Page officielle</button></div>
          ) : (
            <>
              <Switch on={m.enabled} onChange={(enabled) => setMixer({ enabled })} title="Activer le mixeur">
                S'applique à toutes les applications qui passent par la sortie choisie, tant que Rustune est ouvert.
              </Switch>
              <div className="opt">
                <span className="meta"><b>Sortie à régler</b><small>Pour ne modifier que Rustune, donne-lui une sortie à part dans Windows, puis choisis-la ici.</small></span>
                <select aria-label="Sortie à régler" value={m.device} onChange={(e) => setMixer({ device: e.target.value })}>
                  <option value="">Par défaut{devices.find((d) => d.default) ? ` : ${devices.find((d) => d.default)!.name}` : ""}</option>
                  {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                <button className="pill" onClick={() => tool("windows")}>Sorties Windows</button>
              </div>
              {target && !target.apo && <div className="notice"><span>Equalizer APO n'est pas activé sur cette sortie : coche-la, puis redémarre le PC.</span><button className="pill" onClick={() => tool("devices")}>Choisir les sorties</button></div>}

              <div className={"mixer" + (m.enabled ? "" : " off")}>
                <div className="chips">
                  {Object.entries(PRESETS).map(([k, p]) => (
                    <button key={k} className={"chip" + (sameAs(m, p) ? " on" : "")} onClick={() => setMixer({ ...FLAT, volume: m.volume, balance: m.balance, width: m.width, ...p })}>{k}</button>
                  ))}
                </div>
                <Curve m={m} />
                <div className="bands">
                  {FREQS.map((f, i) => (
                    <label key={f} title="Double-clic : 0 dB" onDoubleClick={() => setMixer({ bands: m.bands.with(i, 0) })}>
                      <output>{m.bands[i] > 0 ? "+" : ""}{m.bands[i]}</output>
                      <input type="range" className="vert" aria-label={`${hz(f)} Hz`} min={-12} max={12} step={0.5} value={m.bands[i]}
                        style={{ "--a": `${50 + Math.min(0, m.bands[i]) * (50 / 12)}%`, "--b": `${50 + Math.max(0, m.bands[i]) * (50 / 12)}%` } as CSSProperties}
                        onChange={(e) => setMixer({ bands: m.bands.with(i, +e.target.value) })} />
                      <span>{hz(f)}</span>
                    </label>
                  ))}
                </div>
                <div className="knobs">
                  <Slider label="Gain des basses" value={m.bass} min={-12} max={15} reset={0} show={db(m.bass)} onChange={(bass) => setMixer({ bass })} />
                  <Slider label="Basses jusqu'à" value={m.bassFreq} min={40} max={200} step={5} reset={100} show={`${m.bassFreq} Hz`} onChange={(bassFreq) => setMixer({ bassFreq })} />
                  <Slider label="Aigus" value={m.treble} min={-12} max={12} reset={0} show={db(m.treble)} onChange={(treble) => setMixer({ treble })} />
                  <Slider label="Volume général" value={m.volume} min={-20} max={12} reset={0} show={db(m.volume)} onChange={(volume) => setMixer({ volume })} />
                  <Slider label="Balance" value={m.balance} min={-1} max={1} step={0.05} reset={0} show={Math.abs(m.balance) < 0.01 ? "Centre" : `${Math.round(Math.abs(m.balance) * 100)} % ${m.balance < 0 ? "gauche" : "droite"}`} onChange={(balance) => setMixer({ balance })} />
                  <Slider label="Largeur stéréo" value={m.width} min={0} max={2} step={0.05} reset={1} show={m.width < 0.01 ? "Mono" : `${Math.round(m.width * 100)} %`} onChange={(width) => setMixer({ width })} />
                </div>
                <Switch on={m.auto} onChange={(auto) => setMixer({ auto })} title="Éviter la saturation">
                  {m.auto ? (cut >= 0.05 ? `Baisse le volume de ${cut.toFixed(1)} dB pour que les fréquences renforcées ne grésillent pas.` : "Baisse le volume quand un réglage risque de faire grésiller le son.") : "Désactivé : le son peut grésiller avec beaucoup de basses."}
                </Switch>
                <button className="pill" onClick={() => setMixer(FLAT)}>Tout remettre à zéro</button>
              </div>
            </>
          )}
          </div>
        </section>

        <section>
          <h2>Raccourcis</h2>
          <div className="group">
          <dl className="keys"><dt><kbd>Espace</kbd></dt><dd>Lecture ou pause</dd><dt><kbd>K</kbd></dt><dd>Couper ou remettre le son</dd><dt><kbd>M</kbd></dt><dd>Mini-lecteur</dd><dt><kbd>Ctrl</kbd> <kbd>K</kbd></dt><dd>Rechercher</dd></dl>
          </div>
        </section>

        <section>
          <h2>Compte et données</h2>
          <div className="group">
          <div className="opt"><span className="meta"><b>Reconnecter Spotify</b><small>À faire si une fonction affiche « Autorisation manquante ».</small></span><button className="pill" onClick={() => (ytOnly() ? Promise.resolve(setYtOnly(false)) : invoke("login")).then(() => location.reload()).catch((e) => P.set({ error: String(e) }))}>Reconnecter</button></div>
          <div className="opt"><span className="meta"><b>Titres « Pas intéressé »</b><small>Oublie tout ce que tu as écarté des suggestions avec le clic droit.</small></span><button className="pill" onClick={resetTaste}>Oublier</button></div>
          <div className="opt"><span className="meta"><b>Vider le cache</b><small>Efface la bibliothèque mémorisée. Elle se recharge au prochain affichage.</small></span><button className="pill" onClick={() => { Object.keys(localStorage).filter((k) => k.startsWith("rc:")).forEach((k) => localStorage.removeItem(k)); qc.clear(); forgetLiked().then(() => location.reload()); }}>Vider</button></div>
          <div className="opt"><span className="meta"><b>Tout réinitialiser</b><small>Remet tous les réglages de Rustune à leur valeur d'origine.</small></span><button className="pill" onClick={() => { invoke("audio_apply", { mixer: { ...s.mixer, enabled: false, preamp: 0 } }).catch(() => {}).finally(() => { localStorage.removeItem("settings"); location.reload(); }); }}>Réinitialiser</button></div>
          </div>
        </section>
      </div>
    </div>
  );
}
