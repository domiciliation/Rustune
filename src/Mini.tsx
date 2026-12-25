import { availableMonitors, currentMonitor, getCurrentWindow, LogicalSize, PhysicalPosition, PhysicalSize } from "@tauri-apps/api/window";
import { img, niceError } from "./api";
import { Artists, Btn, Cover, LikeButton, Seek, Transport } from "./components";
import { useSoftCover, useCoverColor } from "./data";
import { usePlayer } from "./player";
import { useSettings } from "./settings";

const W = 372, H = 124, MARGIN = 20;
let before: { max: boolean; pos: PhysicalPosition; size: PhysicalSize } | undefined;

export async function enterMini() {
  const w = getCurrentWindow();
  if (await w.isFullscreen()) await w.setFullscreen(false);
  const max = await w.isMaximized();
  if (max) await w.unmaximize();
  before = { max, pos: await w.outerPosition(), size: await w.innerSize() };
  const mon = await currentMonitor();
  await w.setMinSize(new LogicalSize(W, H));
  await w.setSize(new LogicalSize(W, H));
  await w.setResizable(false);
  await w.setAlwaysOnTop(useSettings.getInitial().miniTop);
  let at: { x: number; y: number } | null = null;
  try { at = JSON.parse(localStorage.getItem("mini-pos") ?? "null"); } catch { }
  const seen = at && (await availableMonitors()).some(({ workArea: a }) => at!.x >= a.position.x && at!.y >= a.position.y && at!.x < a.position.x + a.size.width - 80 && at!.y < a.position.y + a.size.height - 40);
  if (!seen && mon) {
    const { position: p, size: s } = mon.workArea, k = mon.scaleFactor;
    at = { x: Math.round(p.x + s.width - (W + MARGIN) * k), y: Math.round(p.y + s.height - (H + MARGIN) * k) };
  }
  if (at) await w.setPosition(new PhysicalPosition(at.x, at.y));
}

export async function leaveMini() {
  const w = getCurrentWindow();
  const p = await w.outerPosition();
  localStorage.setItem("mini-pos", JSON.stringify({ x: p.x, y: p.y }));
  await w.setAlwaysOnTop(false);
  await w.setResizable(true);
  if (before) {
    await w.setPosition(before.pos);
    await w.setSize(before.size);
  }
  await w.setMinSize(new LogicalSize(900, 600));
  if (before?.max) await w.maximize();
  before = undefined;
}

export function MiniPlayer({ onExpand }: { onExpand: () => void }) {
  const track = usePlayer((s) => s.track);
  const error = usePlayer((s) => s.error);
  const color = useCoverColor(img(track?.album.images, 64));
  const soft = useSoftCover(img(track?.album.images, 300), 6, 0.5, 1.7);
  const drag = { "data-tauri-drag-region": true };
  return (
    <div className="miniw" style={{ ["--c" as any]: color, ["--cv" as any]: soft ? `url("${soft}")` : "none" }} {...drag}>
      <div className="minia" onDoubleClick={onExpand} title="Double-clic : agrandir"><Cover images={track?.album.images} size={300} /></div>
      <div className="minib" {...drag}>
        <div className="minit" {...drag}>
          <div className="meta" {...drag}>
            <div className="title" {...drag}>{track?.name ?? "Rien en lecture"}</div>
            <div className="sub" title={error && niceError(error)} {...drag}>{(error && niceError(error)) ?? (track && <Artists list={track.artists} plain />)}</div>
          </div>
          {track && <LikeButton track={track} s={16} />}
          <Btn n="min" s={15} label="Réduire" onClick={() => getCurrentWindow().minimize()} />
          <Btn n="grow" s={15} label="Agrandir (M)" onClick={onExpand} />
        </div>
        <Seek />
        <Transport />
      </div>
    </div>
  );
}
