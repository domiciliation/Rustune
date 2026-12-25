import { useEffect } from "react";
import { createPortal } from "react-dom";
import { img } from "./api";
import { usePlayer } from "./player";
import { useSoftCover, vividColor } from "./data";
import { setCoverHex, useSettings } from "./settings";

export function CoverTheme() {
  const images = usePlayer((s) => s.track?.album.images);
  const { coverAccent, coverBg } = useSettings();
  const small = img(images, 64), big = img(images, 300);
  useEffect(() => {
    if (!coverAccent || !small) { setCoverHex(null); return; }
    let live = true;
    vividColor(small).then((h) => live && setCoverHex(h)).catch(() => live && setCoverHex(null));
    return () => { live = false; };
  }, [coverAccent, small]);
  useEffect(() => () => setCoverHex(null), []);
  const soft = useSoftCover(coverBg.on ? big : undefined, 5, 0.75, 1.6);
  if (!coverBg.on || !soft) return null;
  return createPortal(<div className="cbg" key={soft} style={{ backgroundImage: `url("${soft}")`, opacity: coverBg.level / 100 }} />, document.body);
}
