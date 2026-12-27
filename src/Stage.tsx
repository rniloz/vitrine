import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { WallpaperView } from "./components/WallpaperView";
import { sceneOf } from "./core/backdrop";
import { type Appearance, SCHEMA, type WallpaperConfig } from "./core/config";
import { wallpaperFor } from "./core/daynight";
import { type Asset, native, on } from "./core/native";
import { activeTheme } from "./core/theme";

/** The live wallpaper layer: its own window beneath every other window. */
export function Stage() {
  const [w, setW] = useState<WallpaperConfig | null>(null);
  const [look, setLook] = useState<Appearance | null>(null), [dark, setDark] = useState(false);
  const [assets, setAssets] = useState<Asset[]>([]);
  useEffect(() => {
    const load = () => native.boot().then((b) => { setAssets(b.assets); setDark(b.dark); setLook(SCHEMA.appearance(b.sections.appearance)); setW(SCHEMA.wallpaper(b.sections.wallpaper)); }).catch(() => {});
    void load();
    const stop = on<{ section: string }>("config", (e) => { if (e.section === "wallpaper" || e.section === "appearance") void load(); });
    return () => void stop.then((f) => f());
  }, []);
  const follow = !!w?.night && look?.mode === "auto";
  useEffect(() => {
    if (!follow) return;
    const t = setInterval(() => void native.status(["dark"]).then((s) => setDark(s.dark)).catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [follow]);
  if (!w || !look) return null;
  const scene = sceneOf(wallpaperFor(w, activeTheme(look, dark).mode === "dark"), { path: null, foreign: false, color: "#000000" }, (id) => assets.find((a) => a.id === id)?.path ?? null);
  return (
    <AnimatePresence initial={false}>
      <motion.div key={scene.url ?? "plain"} className="stage__layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1, delay: 0.9 } }} transition={{ duration: 0.8 }}><WallpaperView scene={scene} /></motion.div>
    </AnimatePresence>
  );
}
