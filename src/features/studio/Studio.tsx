import { AppWindow, ArrowRightLeft, Blend, GalleryThumbnails, Image as ImageIcon, PaintBucket, PanelBottom, PanelTop, RectangleEllipsis, Shapes } from "lucide-react";
import { useEffect, useState } from "react";
import { useArtwork } from "@/components/AppIcon";
import { Button, Toggle } from "@/components/controls";
import { attempt } from "@/core/actions";
import { native } from "@/core/native";
import { toast, useRt } from "@/core/runtime";
import { beginDraft, commitDraft, defaultDraft, discardDraft, draftDirty, editDraft, revertDraft, update, useConfig } from "@/core/store";
import { activeTheme } from "@/core/theme";
import { closeWindow } from "@/core/wm";
import { StyleEditor } from "../icons/StyleEditor";
import { ColorPage, DockPage, GlassPage, ThemePage } from "./pages";
import { BarPage, InterfacePage, IslandPage, SwitcherPage } from "./interface";
import { Preview } from "./Preview";
import { WallpaperPage } from "./WallpaperPage";

const PAGES = [
  { id: "themes", name: "Themes", icon: GalleryThumbnails }, { id: "colors", name: "Colors", icon: PaintBucket }, { id: "glass", name: "Glass", icon: Blend },
  { id: "icons", name: "Icons", icon: Shapes }, { id: "dock", name: "Dock", icon: PanelBottom }, { id: "bar", name: "Menu bar", icon: PanelTop }, { id: "island", name: "Island", icon: RectangleEllipsis }, { id: "switcher", name: "Alt+Tab", icon: ArrowRightLeft }, { id: "interface", name: "Interface", icon: AppWindow }, { id: "wallpaper", name: "Wallpaper", icon: ImageIcon },
] as const;

/** Saves the draft and carries out the wallpaper change it implies. */
async function apply() {
  const { draft, config } = useConfig.getState();
  if (!draft) return;
  const w = draft.wallpaper;
  const changed = JSON.stringify(w) !== JSON.stringify(config.wallpaper);
  if (changed && w.target === "windows" && (w.source === "gradient" || (w.source === "image" && w.asset))) {
    const m = useRt.getState().metrics;
    const ok = await native.applyWallpaper({ asset: w.source === "image" ? w.asset : null, colors: w.source === "gradient" ? [w.from, w.to] : null, angle: w.angle, width: m?.width ?? 1920, height: m?.height ?? 1080, x: w.x, y: w.y, zoom: w.zoom, brightness: w.brightness, saturation: w.saturation, blur: w.blur }).then(() => true).catch((e) => { toast(String(e), "error"); return false; });
    if (!ok) return;
    const now = await attempt(native.systemWallpaper());
    if (now) useRt.setState({ systemWallpaper: now });
  }
  commitDraft();
  revertDraft();
  toast("Your changes are applied.");
}

export default function Studio({ win, p }: { win: string; p: Record<string, string> }) {
  const [page, setPage] = useState<string>(p.page ?? "themes");
  useEffect(() => { if (p.page) setPage(p.page); }, [p]);
  const draft = useConfig((s) => s.draft);
  const live = useConfig((s) => s.draftLive);
  const dirty = useConfig(draftDirty);
  const dark = useRt((s) => s.systemDark);
  const [busy, setBusy] = useState(false);
  const firstApp = useConfig((s) => s.config.dock.items[0]);
  const sample = useArtwork(useRt((s) => s.byId.get(firstApp) ?? s.apps[0]), null);
  useEffect(() => {
    beginDraft();
    return discardDraft;
  }, []);
  if (!draft) return null;
  const theme = activeTheme(draft.appearance, dark);
  const savePreset = () => {
    const n = draft.appearance.custom.length + 1;
    const t = { ...theme, id: `my-${Date.now().toString(36)}`, name: `My theme ${n}` };
    // Presets are kept right away; applying them stays a separate step.
    update("appearance", (a) => ({ custom: [...a.custom, t] }));
    editDraft("appearance", (a) => ({ custom: [...a.custom, t], [t.mode]: t }));
    setPage("themes");
    toast(`Saved as "${t.name}". Rename it under Themes.`);
  };
  return (
    <div className="studio">
      <nav className="side side--icons" aria-label="Studio sections">{PAGES.map((x) => <button type="button" className="nav" key={x.id} aria-current={page === x.id ? "page" : undefined} onClick={() => setPage(x.id)}><x.icon size={17} strokeWidth={1.8} /><span>{x.name}</span></button>)}</nav>
      <div className="studio__main">
        <div className="scroll" key={page}>
          {page === "themes" && <ThemePage a={draft.appearance} theme={theme} />}
          {page === "colors" && <ColorPage a={draft.appearance} theme={theme} />}
          {page === "glass" && <GlassPage a={draft.appearance} theme={theme} />}
          {page === "icons" && <><p className="lead">Applies to every icon. Apps you styled on their own keep their look.</p><StyleEditor style={draft.icons.global} art={sample} onChange={(global) => editDraft("icons", { global })} /><OverrideList /></>}
          {page === "dock" && <DockPage d={draft.dock} />}
          {page === "bar" && <BarPage b={draft.bar} />}
          {page === "island" && <IslandPage i={draft.island} />}
          {page === "switcher" && <SwitcherPage s={draft.switcher} />}
          {page === "interface" && <InterfacePage a={draft.appearance} />}
          {page === "wallpaper" && <WallpaperPage w={draft.wallpaper} />}
        </div>
      </div>
      <aside className="studio__side">
        <Preview draft={draft} />
        <label className="studio__live"><Toggle label="Show changes on the desktop" on={live} onChange={(draftLive) => useConfig.setState({ draftLive })} /><span>Show changes on the desktop</span></label>
        <div className="studio__more"><Button onClick={savePreset}>Save as preset</Button><Button onClick={defaultDraft}>Restore defaults</Button></div>
        <div className="actions actions--stack">
          <Button kind="primary" disabled={!dirty || busy} onClick={() => { setBusy(true); void apply().finally(() => setBusy(false)); }}>{busy ? "Applying" : "Apply"}</Button>
          <Button disabled={!dirty} onClick={revertDraft}>Reset</Button>
          <Button onClick={() => closeWindow(win)}>Cancel</Button>
        </div>
      </aside>
    </div>
  );
}
function OverrideList() {
  const o = useConfig((s) => s.draft?.icons.overrides ?? {});
  const byId = useRt((s) => s.byId);
  const ids = Object.keys(o);
  if (!ids.length) return null;
  return (
    <section className="group"><header><h3>Styled on their own</h3><Button kind="quiet" onClick={() => editDraft("icons", { overrides: {} })}>Clear all</Button></header>
      <div className="group__body">{ids.map((id) => <div className="row" key={id}><div className="row__label"><span>{byId.get(id)?.name ?? "App not installed"}</span></div><div className="row__control"><Button kind="quiet" onClick={() => editDraft("icons", (i) => ({ overrides: Object.fromEntries(Object.entries(i.overrides).filter(([k]) => k !== id)) }))}>Follow global style</Button></div></div>)}</div>
    </section>
  );
}
