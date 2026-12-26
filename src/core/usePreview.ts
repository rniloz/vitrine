import { useEffect, useState } from "react";
import { native } from "./native";

/** Last picture of each window, so minimized ones still have something to show. */
const seen = new Map<number, string>();
export function usePreview(hwnd: number, minimized: boolean): string | null {
  const [src, setSrc] = useState<string | null>(() => seen.get(hwnd) ?? null);
  useEffect(() => {
    let live = true;
    setSrc(seen.get(hwnd) ?? null);
    if (minimized) return;
    native.windowPreview(hwnd).then((s) => {
      if (!s) return;
      seen.delete(hwnd); // re-insert as the newest
      seen.set(hwnd, s);
      if (seen.size > 40) seen.delete(seen.keys().next().value!);
      if (live) setSrc(s);
    }).catch(() => {});
    return () => { live = false; };
  }, [hwnd, minimized]);
  return src;
}
