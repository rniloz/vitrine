import { MotionConfig } from "motion/react";
import { useEffect, useMemo, useRef } from "react";
import { useAssetPath, useTheme } from "./components/Glass";
import { ContextMenu, DragLayer, Toasts } from "./components/Layers";
import { UpdateCard } from "./components/UpdateCard";
import { Calendar } from "./features/bar/Calendar";
import { Island } from "./features/island/Island";
import { MenuBar } from "./features/bar/MenuBar";
import { ControlCenter } from "./features/control/ControlCenter";
import { Dock, toggleLibrary } from "./features/dock/Dock";
import { WindowPicker } from "./features/dock/WindowPicker";
import { Search } from "./features/search/Search";
import { Welcome } from "./features/welcome/Welcome";
import { Switcher } from "./features/switcher/Switcher";
import { Windows } from "./features/windows/Windows";
import { importApps, refreshImported, scanApps } from "./core/apps";
import { measureTones, sceneOf } from "./core/backdrop";
import { applyDayNight, wallpaperFor } from "./core/daynight";
import { FONT_STACKS } from "./core/config";
import { errorText, native, on } from "./core/native";
import { closeMenu, toast, useRt } from "./core/runtime";
import { applyBoot, flushAll, update, useConfig, useSection } from "./core/store";
import { setLive, setPainter, startCompositor, wake } from "./core/surfaces";
import { activeTheme, themeVars } from "./core/theme";
import { maybePresent } from "./core/news";
import { editWidget } from "./core/widgets";
import { startUpdateChecks } from "./core/updates";
import { useBackdropImage } from "./core/useBackdrop";
import { startVideoGlass } from "./core/videoGlass";
import { openWindow, relayout, useWm } from "./core/wm";

const refreshMetrics = () => native.metrics().then((metrics) => { useRt.setState({ metrics }); relayout(); wake(); });
const refreshRunning = () => native.windows().then((running) => {
  if (JSON.stringify(running) !== JSON.stringify(useRt.getState().running)) useRt.setState({ running });
}).catch(() => {});

function hotkey(name: string) {
  const rt = useRt.getState();
  const focus = () => void native.focus().catch(() => {});
  if (name === "search") return useRt.setState({ search: !rt.search, control: false, menu: null, picker: null, calendar: null });
  if (name === "control") { if (!rt.control) focus(); return useRt.setState({ control: !rt.control, controlTop: false, search: false, menu: null, picker: null, calendar: null }); }
  if (name === "dock") return useRt.setState({ dockHidden: !rt.dockHidden });
  focus();
  if (name === "library") toggleLibrary();
  if (name === "studio") openWindow("studio");
  if (name === "settings") openWindow("settings");
}
/** Files dropped from Explorer go to whatever is under the pointer. */
function dropFiles(paths: string[], x: number, y: number) {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-files]");
  if (!el || !paths.length) return;
  if (el.dataset.files === "apps") void importApps(paths);
  else if (el.dataset.files === "dock") void importApps(paths).then((ids) => ids.length && update("dock", (d) => ({ items: [...new Set([...d.items, ...ids])] })));
  else el.dispatchEvent(new CustomEvent("vitrine:files", { detail: paths }));
}

function useLauncher() {
  useEffect(() => {
    let dead = false;
    const stops: (() => void)[] = [startCompositor(), startUpdateChecks()];
    const sub = <T,>(e: string, f: (p: T) => void) => void on<T>(e, f).then((s) => (dead ? s() : stops.push(s)));
    void (async () => {
      let fresh: boolean | null = null;
      try {
        const boot = await native.boot();
        fresh = !Object.keys(boot.sections).length && !boot.usage.length;
        applyBoot(boot);
        await refreshMetrics();
      } catch (e) {
        toast(`Vitrine couldn't load your settings. ${errorText(e)}`, "error");
      }
      await native.systemWallpaper().then((systemWallpaper) => useRt.setState({ systemWallpaper })).catch(() => {});
      await native.ready().catch(() => {});
      await Promise.all([scanApps(), refreshImported()]);
      if (fresh !== null && !dead) maybePresent(fresh);
      void refreshRunning();
    })();
    sub<string>("hotkey", hotkey);
    sub("metrics", () => void refreshMetrics());
    sub<{ id: string; x: number; y: number }>("widget-move", ({ id, x, y }) => editWidget(id, { x, y }));
    sub<string>("widget-edit", (widget) => { useRt.setState({ widget }); openWindow("settings", { props: { page: "widgets" } }); });
    sub<boolean>("pointer-inside", (inside) => {
      document.documentElement.toggleAttribute("data-outside", !inside);
      if (!inside) window.dispatchEvent(new Event("vitrine:pointer-out"));
    });
    sub<boolean>("fullscreen", (fullscreen) => { useRt.setState({ fullscreen }); wake(900); });
    sub<{ own: boolean; desktop: boolean }>("foreground", (f) => {
      useRt.setState({ ownFront: f.own });
      void refreshRunning();
      if (f.own) return;
      useRt.setState({ search: false, control: false, calendar: null });
      closeMenu();
      useRt.setState({ picker: null, more: null });
      if (f.desktop) useWm.setState({ aside: false });
      else if (useConfig.getState().config.windows.stepAside) useWm.setState({ aside: true });
    });
    sub<{ paths: string[]; position: { x: number; y: number } }>("tauri://drag-drop", (p) => dropFiles(p.paths, p.position.x / devicePixelRatio, p.position.y / devicePixelRatio));
    const fast = setInterval(() => void refreshRunning(), 1500);
    const slow = setInterval(() => {
      native.status(["dark"]).then((s) => s.dark !== useRt.getState().systemDark && useRt.setState({ systemDark: s.dark })).catch(() => {});
      native.systemWallpaper().then((p) => JSON.stringify(p) !== JSON.stringify(useRt.getState().systemWallpaper) && useRt.setState({ systemWallpaper: p })).catch(() => {});
    }, 4000);
    const resize = () => void refreshMetrics();
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (useRt.getState().control) { useRt.setState({ control: false }); void native.releaseFocus(); }
    };
    // A press on bare glass or a window dismisses the transient panels.
    const press = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      const s = useRt.getState();
      if (t.closest(".dock, .menuwrap, .popover, .toasts")) return;
      if (s.picker && !t.closest(".picks")) useRt.setState({ picker: null });
      if (s.more && !t.closest(".more")) useRt.setState({ more: null });
      if (s.calendar && !t.closest(".cal, .bar__clock")) useRt.setState({ calendar: null });
      if (s.control && !t.closest(".cc, .bar")) useRt.setState({ control: false });
      if (s.search && !t.closest(".search, .bar")) useRt.setState({ search: false });
    };
    const context = (e: Event) => { if (!(e.target as HTMLElement).closest("input")) e.preventDefault(); };
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", esc);
    window.addEventListener("pointerdown", press);
    window.addEventListener("contextmenu", context);
    window.addEventListener("beforeunload", () => void flushAll());
    return () => {
      dead = true;
      stops.forEach((s) => s());
      clearInterval(fast);
      clearInterval(slow);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", esc);
      window.removeEventListener("pointerdown", press);
      window.removeEventListener("contextmenu", context);
    };
  }, []);
}

/** Applies theme, backdrop and window options whenever they change. */
function Effects() {
  const theme = useTheme();
  const a = useSection("appearance"), dock = useSection("dock");
  // The desktop itself only changes on Apply, never while previewing.
  const chosen = useConfig((s) => s.config.wallpaper), systemDark = useRt((s) => s.systemDark);
  const night = useConfig((s) => activeTheme(s.config.appearance, systemDark).mode === "dark");
  const wall = useMemo(() => wallpaperFor(chosen, night), [chosen, night]);
  const general = useConfig((s) => s.config.general), shortcuts = useConfig((s) => s.config.shortcuts), saved = useConfig((s) => s.config.dock);
  const islandFullscreen = useConfig((s) => s.config.island.on && s.config.island.fullscreen);
  const { systemWallpaper, animations, metrics } = useRt();
  const booted = useConfig((s) => s.profile > 0);
  const wasNight = useRef<boolean | null>(null);
  useEffect(() => {
    if (!booted) return;
    const before = wasNight.current;
    wasNight.current = night;
    void applyDayNight(chosen, night, before !== null && before !== night);
  }, [booted, chosen, night]);
  const bar = useSection("bar"), savedBar = useConfig((s) => s.config.bar);
  useEffect(() => { relayout(); wake(900); }, [bar]);
  const barPx = savedBar.on && savedBar.reserve ? Math.round((savedBar.height + (savedBar.look === "floating" ? 6 : 0)) * (metrics?.scale ?? 1)) : 0;
  useEffect(() => {
    const r = document.documentElement;
    const font = FONT_STACKS[a.font].css;
    for (const k of ["--font", "--font-display"]) if (font) r.style.setProperty(k, `${font}, "Segoe UI", sans-serif`); else r.style.removeProperty(k);
    r.style.setProperty("--ts", String(a.textSize));
  }, [a.font, a.textSize]);
  // Re-read only when the wallpaper really changed.
  const wallKey = wall.source === "image" && wall.target === "live" ? wall.asset : systemWallpaper.path;
  useEffect(() => {
    if (!a.autoAccent || !booted) return;
    native.palette(wall.source === "image" && wall.target === "live" ? wall.asset : null).then((palette) => useRt.setState({ palette })).catch(() => {});
  }, [a.autoAccent, booted, wallKey, wall.source, wall.target, wall.asset]);
  const reduced = a.motion === "reduced" || (a.motion === "system" && !animations);
  const assetPath = useAssetPath();
  const scene = sceneOf(wall, systemWallpaper, assetPath);
  const w = metrics ? metrics.width / metrics.scale : 0, h = metrics ? metrics.height / metrics.scale : 0;
  const url = useBackdropImage(scene, theme.glass.blur, theme.glass.saturation, w, h);

  useEffect(() => {
    const r = document.documentElement;
    Object.entries(themeVars(theme)).forEach(([k, v]) => r.style.setProperty(k, v));
    r.style.setProperty("--g-blur", `${theme.glass.blur}px`);
    r.style.setProperty("--g-sat", String(theme.glass.saturation));
    r.style.colorScheme = theme.mode;
    wake();
  }, [theme]);
  useEffect(() => { document.documentElement.toggleAttribute("data-reduced", reduced); }, [reduced]);
  useEffect(() => {
    if (!url) return;
    document.documentElement.style.setProperty("--wall", `url("${url}")`);
    measureTones(url).then(() => useRt.setState((s) => ({ tones: s.tones + 1 }))).catch(() => {});
  }, [url]);

  const video = scene.video ? scene.url : null;
  const live = a.blurBehind;
  const sceneKey = JSON.stringify(scene);
  useEffect(() => {
    if (!live && !video) return;
    document.documentElement.dataset.glass = "canvas";
    let stop = () => {};
    if (live) {
      setLive(true, (t) => { if (t !== useRt.getState().liveTone) useRt.setState({ liveTone: t }); }).catch((e) => { toast(errorText(e), "error"); delete document.documentElement.dataset.glass; });
      stop = () => { useRt.setState({ liveTone: null }); void setLive(false).catch(() => {}); };
    } else if (video) {
      stop = startVideoGlass(JSON.parse(sceneKey));
    }
    return () => {
      stop();
      setPainter(null);
      delete document.documentElement.dataset.glass;
    };
  }, [live, video, sceneKey]);

  const solid = booted && wall.source !== "system" && wall.target === "live" && (wall.source === "gradient" || !!wall.asset);
  const stage = useConfig((s) => s.config.widgets.on && !!s.config.widgets.list.length) || solid;
  useEffect(() => { if (booted) native.stage(stage, solid).catch((e) => toast(errorText(e), "error")); }, [stage, solid, booted, general.monitor]);
  // Hiding the dock with its shortcut gives the Windows taskbar back.
  const dockHidden = useRt((s) => s.dockHidden);
  const replaceTaskbar = general.replaceTaskbar && !dockHidden;
  const px = (saved.reserve || replaceTaskbar) && !saved.autoHide && !dockHidden ? Math.round(((saved.iconSize + saved.padding * 2) * saved.scale + saved.margin * 2) * (metrics?.scale ?? 1)) : 0;
  useEffect(() => {
    if (booted) native.overlayOptions({ hideFullscreen: general.hideFullscreen, islandFullscreen, replaceTaskbar, monitor: general.monitor, reserveEdge: saved.edge, reservePx: px, barPx }).then(refreshMetrics).catch(() => {});
  }, [booted, general.hideFullscreen, islandFullscreen, general.monitor, replaceTaskbar, saved.edge, px, barPx]);
  useEffect(() => {
    if (!booted) return;
    const f = () => void native.applyShortcuts(useConfig.getState().config.shortcuts).then((shortcutErrors) => useRt.setState({ shortcutErrors })).catch(() => {});
    f();
    window.addEventListener("vitrine:shortcuts", f);
    return () => window.removeEventListener("vitrine:shortcuts", f);
  }, [booted, shortcuts]);
  useEffect(() => wake(900), [dock]);
  return null;
}
export function App() {
  useLauncher();
  const motionPref = useSection("appearance").motion, animations = useRt((s) => s.animations);
  const ready = useRt((s) => !!s.metrics);
  const fullscreen = useRt((s) => s.fullscreen);
  // Windows stay mounted, so nothing in them is lost meanwhile.
  const away = useRt((s) => s.fullscreen && !s.ownFront);
  const reduced = motionPref === "reduced" || (motionPref === "system" && !animations);
  return (
    <MotionConfig reducedMotion={reduced ? "always" : "never"}>
      <Effects />
      {ready && <>{!fullscreen && <MenuBar />}<div style={{ display: away ? "none" : "contents" }}><Windows /></div>{!fullscreen && <><Dock /><WindowPicker /></>}<ControlCenter /><Calendar /><Search /><Island /><Switcher />{!fullscreen && <UpdateCard />}<ContextMenu /><Toasts /><DragLayer /><Welcome /></>}
    </MotionConfig>
  );
}
