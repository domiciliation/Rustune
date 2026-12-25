import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { set } from "./player";

const art = (h: number) => [{ width: 300, url: "data:image/svg+xml," + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><rect width='300' height='300' fill='hsl(${h} 45% 28%)'/><circle cx='${80 + (h % 140)}' cy='170' r='90' fill='hsl(${h + 40} 60% 55%)'/></svg>`) }];
const names = ["Nuit claire", "Béton", "Marée basse", "Orage", "Ligne 9", "Vertige", "Sable", "Minuit dix", "Sous la ville", "Écho"];
const artist = (i: number) => ({ id: "ar" + i, uri: "spotify:artist:ar" + i, name: ["Alba Noor", "Kaïs", "Les Hauts-Fonds", "Mira"][i % 4], images: art(i * 67) });
const album = (i: number) => ({ id: "al" + i, uri: "spotify:album:al" + i, name: names[i % 10], images: art(i * 37), artists: [artist(i)], release_date: `20${26 - (i % 9)}-12-11`, album_type: "album" });
const track = (i: number) => ({ id: "t" + i, uri: "spotify:track:t" + i, name: names[(i * 3) % 10], artists: [artist(i), ...(i % 3 ? [] : [artist(i + 1)])], album: album(i), duration_ms: 95000 + ((i * 17321) % 160000), explicit: i % 2 === 0 });
const list = <T,>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const playlist = (i: number) => ({ id: "pl" + i, uri: "spotify:playlist:pl" + i, name: ["Hiver", "Route de nuit", "Travail", "Été 2026"][i], images: art(i * 90 + 15), owner: { id: "moi", display_name: "Moi" } });

function api(path: string): any {
  if (location.search.includes("quota") && /^\/(artists|search)/.test(path)) throw "429: 1800";
  const [p, qs] = path.split("?");
  const q = new URLSearchParams(qs);
  const page = (n: number, f: (i: number) => any) => { const o = +(q.get("offset") ?? 0), l = +(q.get("limit") ?? 20); return { total: n, items: list(n, f).slice(o, o + l) }; };
  if (p === "/me" && location.search.includes("blocked")) throw "403: The user is not registered for this application.";
  if (p === "/me") return { id: "moi", display_name: "Moi" };
  if (p === "/me/playlists") return page(4, playlist);
  if (p === "/me/albums") return page(14, (i) => ({ album: album(i) }));
  if (p === "/me/tracks") return page(400, (i) => ({ track: track(i * 2), added_at: new Date(1.7e12 - i * 864e5).toISOString() }));
  if (p === "/me/following") return { artists: { items: list(4, artist) } };
  if (p === "/me/top/artists") return { items: list(4, artist) };
  if (p === "/me/top/tracks") return { items: list(10, track) };
  if (p === "/me/player/recently-played") return { items: list(12, (i) => ({ track: track(i + 3) })) };
  if (p === "/me/player/queue") return { queue: list(20, (i) => track(i + 1)) };
  if (p === "/me/library/contains") return [false];
  if (p === "/search") return { tracks: { items: list(5, (i) => ({ ...track(i), uri: "spotify:track:s" + i, name: names[i % 10] + " " + (i + 1) })) }, artists: { items: list(4, artist) }, albums: { items: list(8, album) }, playlists: { items: list(4, playlist) } };
  if (p === "/playlists/pl9") return { ...playlist(0), id: "pl9", images: [], name: "Nouvelle" };
  if (p === "/playlists/pl9/items") return page(0, track);
  let m;
  if ((m = p.match(/^\/playlists\/pl(\d+)\/items$/))) return page(300, (i) => ({ item: track(i), added_at: new Date(1.7e12 + ((i * 7919) % 300) * 864e5).toISOString() }));
  if ((m = p.match(/^\/playlists\/pl(\d+)$/))) return playlist(+m[1]);
  if ((m = p.match(/^\/artists\/ar(\d+)\/albums$/))) { const n = +m[1]; return { items: list(9, (i) => album(n + i * 4)) }; }
  if ((m = p.match(/^\/artists\/ar(\d+)$/))) return artist(+m[1]);
  if ((m = p.match(/^\/albums\/al(\d+)$/))) return { ...album(+m[1]), copyrights: [{ type: "C", text: "2026 Label fictif" }], total_tracks: 18, tracks: { total: 18, items: list(18, (i) => ({ ...track(i), id: `b${m![1]}x${i}`, uri: `spotify:track:b${m![1]}x${i}`, artists: [artist(+m![1] % 4)], name: `${names[i % 10]} ${m![1]}.${i + 1}` })) } };
  throw "404: " + path;
}

const sent: number[] = [];
async function catalog(path: string): Promise<any> {
  for (;;) {
    while (sent.length && Date.now() - sent[0] > 5500) sent.shift();
    if (sent.length < 45) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  sent.push(Date.now());
  const d: any = await new Promise((ok) => {
    const name = "dz" + Math.random().toString(36).slice(2), sc = document.createElement("script");
    (window as any)[name] = (x: any) => { ok(x); sc.remove(); };
    sc.src = `https://api.deezer.com${path}${path.includes("?") ? "&" : "?"}output=jsonp&callback=${name}`;
    document.head.appendChild(sc);
  });
  if (d.error?.code === 4) { await new Promise((r) => setTimeout(r, 1500)); return catalog(path); }
  if (d.error) throw "Catalogue musical : " + d.error.message;
  return d;
}

export function installMock() {
  const login = location.search.includes("login");
  mockWindows("main");
  mockIPC((cmd, a: any) => {
    if (cmd === "restore_session") return !login;
    if (cmd === "get_client_id") return null;
    if (cmd === "setup_spotify_app") return new Promise((_, no) => setTimeout(() => no("setup_closed"), 4000));
    if (cmd === "api_get") return api(a.path);
    if (cmd === "catalog_get") return catalog(a.path);
    if (cmd === "api_send") {
      if (location.search.includes("noauth")) throw '403: {"error":{"message":"Insufficient client scope"}}';
      return a.path === "/me/playlists" ? { ...playlist(0), id: "pl9", uri: "spotify:playlist:pl9", images: [], name: a.body.name } : null;
    }
    if (cmd === "set_presence") { (window as any).presence = a.presence; return null; }
    if (cmd === "presence_status") return (window as any).presence ? "on" : "";
    if (cmd === "get_autostart") return false;
    if (cmd === "access_token") return "mock";
    if (cmd === "audio_info") return { installed: true, devices: [{ id: "{a}", name: "Casque (fictif)", apo: true, default: true }, { id: "{b}", name: "Écran (fictif)", apo: false, default: false }] };
    if (cmd === "lyrics") return { synced: "[00:00.00] Première ligne\n[00:05.00] Une deuxième ligne\n[00:10.00] Encore une\n[00:15.00] La suite arrive\n[00:20.00] Dernier couplet", plain: null };
    if (cmd === "music_dir") return "C:\\Users\\moi\\Music";
    if (cmd === "pick_folder") return null;
    if (cmd === "scan_music") return Array.from({ length: 6 }, (_, i) => ({ path: "C:\\Music\\" + i + ".mp3", title: "Fichier " + (i + 1), artist: i % 2 ? "Artiste local" : "", album: "", duration_ms: 180000 + i * 7000 }));
    if (cmd === "audio_apply") { (window as any).lastMixer = a.mixer; return null; }
    if (cmd === "plugin:window|outer_position") return { x: 100, y: 100 };
    if (cmd === "plugin:window|inner_size") return { width: 1280, height: 800 };
    if (cmd === "plugin:window|available_monitors") return [];
    return null;
  });
  if (!location.search.includes("blocked")) set({ track: track(3), next: [track(4)], duration: track(3).duration_ms, position: 45000 });
}
