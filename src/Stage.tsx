import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { WallpaperView } from "./components/WallpaperView";
import { sceneOf } from "./core/backdrop";
import { type Appearance, type BarConfig, SCHEMA, type WallpaperConfig, type WidgetsConfig } from "./core/config";
import { wallpaperFor } from "./core/daynight";
import { type Asset, native, on } from "./core/native";
import { activeTheme } from "./core/theme";
import { Widgets } from "./features/widgets/Widgets";

/** The layer on the desktop, beneath every window: live wallpaper and widgets. */
export function Stage() {
  const [w, setW] = useState<WallpaperConfig | null>(null);
  const [look, setLook] = useState<Appearance | null>(null), [dark, setDark] = useState(false);
  const [bar, setBar] = useState<BarConfig | null>(null), [widgets, setWidgets] = useState<WidgetsConfig | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  useEffect(() => {
    const load = () => native.boot().then((b) => { setAssets(b.assets); setDark(b.dark); setLook(SCHEMA.appearance(b.sections.appearance)); setBar(SCHEMA.bar(b.sections.bar)); setWidgets(SCHEMA.widgets(b.sections.widgets)); setW(SCHEMA.wallpaper(b.sections.wallpaper)); }).catch(() => {});
    void load();
    const stop = on<{ section: string; value: unknown }>("config", (e) => {
      if (e.section === "widgets") setWidgets(SCHEMA.widgets(e.value));
      else if (e.section === "bar") setBar(SCHEMA.bar(e.value));
      else if (e.section === "wallpaper" || e.section === "appearance") void load();
    });
    const menu = (e: Event) => e.preventDefault();
    window.addEventListener("contextmenu", menu);
    return () => { window.removeEventListener("contextmenu", menu); void stop.then((f) => f()); };
  }, []);
  const follow = !!w?.night && look?.mode === "auto";
  useEffect(() => {
    if (!follow) return;
    const t = setInterval(() => void native.status(["dark"]).then((s) => setDark(s.dark)).catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [follow]);
  if (!w || !look || !bar || !widgets) return null;
  const live = w.source !== "system" && w.target === "live" && (w.source === "gradient" || !!w.asset);
  const scene = live ? sceneOf(wallpaperFor(w, activeTheme(look, dark).mode === "dark"), { path: null, foreign: false, color: "#000000" }, (id) => assets.find((a) => a.id === id)?.path ?? null) : null;
  return (
    <>
      <AnimatePresence initial={false}>
        {scene && <motion.div key={scene.url ?? "plain"} className="stage__layer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1, delay: 0.9 } }} transition={{ duration: 0.8 }}><WallpaperView scene={scene} /></motion.div>}
      </AnimatePresence>
      {widgets.on && <Widgets list={widgets.list} bar={bar} />}
    </>
  );
}
