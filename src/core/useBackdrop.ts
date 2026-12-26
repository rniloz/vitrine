import { useEffect, useState } from "react";
import { renderBackdrop, type Scene } from "./backdrop";

/** Keeps a pre-blurred backdrop image in sync with its inputs. */
export function useBackdropImage(scene: Scene, blur: number, saturation: number, w: number, h: number): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const key = JSON.stringify([scene, blur, saturation, w, h]);
  useEffect(() => {
    if (!w || !h) return;
    let live = true;
    const [s, b, sat, ww, hh] = JSON.parse(key) as [Scene, number, number, number, number];
    // Coalesces slider drags into at most one render per frame or two.
    const t = setTimeout(() => {
      renderBackdrop(s, { blur: b, saturation: sat }, ww, hh)
        .catch(() => renderBackdrop({ ...s, url: null, colors: ["#33415c", "#0d1321"] }, { blur: b, saturation: sat }, ww, hh))
        .then((u) => {
          if (!live) return URL.revokeObjectURL(u);
          setUrl((old) => { if (old) setTimeout(() => URL.revokeObjectURL(old), 1500); return u; });
        })
        .catch(() => {});
    }, 24);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key, w, h]);
  return url;
}
