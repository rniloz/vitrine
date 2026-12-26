import { useEffect, useState } from "react";
import { WallpaperView } from "./components/WallpaperView";
import { sceneOf } from "./core/backdrop";
import { SCHEMA, type WallpaperConfig } from "./core/config";
import { type Asset, native, on } from "./core/native";

/** The live wallpaper layer: its own window beneath every other window. */
export function Stage() {
  const [w, setW] = useState<WallpaperConfig | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  useEffect(() => {
    const load = () => native.boot().then((b) => { setAssets(b.assets); setW(SCHEMA.wallpaper(b.sections.wallpaper)); }).catch(() => {});
    void load();
    const stop = on<{ section: string }>("config", (e) => { if (e.section === "wallpaper") void load(); });
    return () => void stop.then((f) => f());
  }, []);
  if (!w) return null;
  return <WallpaperView scene={sceneOf(w, { path: null, foreign: false, color: "#000000" }, (id) => assets.find((a) => a.id === id)?.path ?? null)} />;
}
