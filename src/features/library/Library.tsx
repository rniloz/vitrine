import { Clock3, EyeOff, FolderPlus, Grid3x3, Plus, RefreshCw, Search, Settings2, Star, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { AppIcon, FolderTile } from "@/components/AppIcon";
import { Button, ColorField, IconButton, Popover, Row, Segmented, Select, Slider, TextField, Toggle, px } from "@/components/controls";
import { GLYPHS } from "@/components/glyphs";
import { appMenu, createFolder, launch, removeFromFolders } from "@/core/actions";
import { scanApps, sortApps } from "@/core/apps";
import type { Folder, LibraryConfig } from "@/core/config";
import { startDrag, useDnd, wasDragged } from "@/core/dnd";
import { rank } from "@/core/rank";
import { type App, openMenu, useRt } from "@/core/runtime";
import { update, useSection } from "@/core/store";
import { useWm } from "@/core/wm";
import { pickApps } from "../dock/Dock";

type View = "all" | "favorites" | "recent" | "hidden" | `cat:${string}` | `folder:${string}`;
const SORT_NAMES = [{ id: "name", name: "Name" }, { id: "category", name: "Category" }, { id: "recent", name: "Recently used" }, { id: "favorites", name: "Favorites first" }, { id: "custom", name: "My order" }] as const;

const Tile = memo(function Tile({ app, size, labels, inFolder }: { app: App; size: number; labels: boolean; inFolder: boolean }) {
  const over = useDnd((s) => (s.over === `app:${app.id}` ? "into" : s.over === `before:${app.id}` ? "before" : undefined));
  const fav = useSection("library").favorites.includes(app.id);
  return (
    <button type="button" className="tile" data-drop={inFolder ? undefined : `app:${app.id}`} data-over={over} data-missing={app.missing || undefined} title={app.missing ? `${app.name} (file not found)` : app.name}
      onPointerDown={(e) => startDrag(e, app.id, inFolder ? "folder" : "library", size)} onClick={() => { if (!wasDragged()) void launch(app); }} onContextMenu={(e) => { e.preventDefault(); appMenu(app, e); }}>
      <span className="tile__icon"><AppIcon id={app.id} size={size} />{fav && <Star className="tile__fav" size={12} fill="currentColor" />}</span>
      {labels && <span className="tile__name">{app.name}</span>}
    </button>
  );
});
function FolderButton({ folder, size, labels, open }: { folder: Folder; size: number; labels: boolean; open: () => void }) {
  const over = useDnd((s) => s.over === `folder:${folder.id}`);
  return (
    <button type="button" className="tile" data-drop={`folder:${folder.id}`} data-over={over ? "into" : undefined} onClick={open} onContextMenu={(e) => { e.preventDefault(); folderMenu(folder, e, open); }}>
      <span className="tile__icon"><FolderTile folder={folder} size={size} /></span>{labels && <span className="tile__name">{folder.name}</span>}
    </button>
  );
}
const folderMenu = (f: Folder, e: React.MouseEvent, open: () => void) => openMenu(e.clientX, e.clientY, [
  { label: "Open and edit", run: open },
  { label: "Delete folder", icon: Trash2, danger: true, note: "Apps stay", run: () => update("library", (l) => ({ folders: l.folders.filter((x) => x.id !== f.id) })) },
], f.name);

function FolderHeader({ folder, done }: { folder: Folder; done: () => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const edit = (p: Partial<Folder>) => update("library", (l) => ({ folders: l.folders.map((f) => (f.id === folder.id ? { ...f, ...p } : f)) }));
  const close = useCallback(() => setAnchor(null), []);
  return (
    <div className="folderhead">
      <button type="button" className="folderhead__icon" aria-label="Change folder icon" onClick={(e) => setAnchor(e.currentTarget)}><FolderTile folder={folder} size={44} /></button>
      <TextField aria-label="Folder name" value={folder.name} maxLength={60} onCommit={(name) => name.trim() && edit({ name: name.trim() })} />
      <ColorField label="Folder color" value={folder.color} onChange={(color) => edit({ color })} />
      <Button kind="danger" onClick={() => { update("library", (l) => ({ folders: l.folders.filter((x) => x.id !== folder.id) })); done(); }}>Delete folder</Button>
      {anchor && <Popover anchor={anchor} onClose={close}><GlyphGrid value={folder.icon} onPick={(icon) => { edit({ icon }); close(); }} none="Show app icons" /></Popover>}
    </div>
  );
}
export function GlyphGrid({ value, onPick, none }: { value: string | null; onPick: (g: string | null) => void; none?: string }) {
  const [q, setQ] = useState("");
  const names = q ? rank(q, Object.keys(GLYPHS), (n) => [n.replace(/([a-z])([A-Z0-9])/g, "$1 $2")]) : Object.keys(GLYPHS);
  return (
    <div className="glyphs">
      <div className="glyphs__top"><input className="field" placeholder="Search icons" aria-label="Search icons" value={q} onChange={(e) => setQ(e.target.value)} />{none && <Button onClick={() => onPick(null)}>{none}</Button>}</div>
      <div className="glyphs__grid">{names.map((n) => { const G = GLYPHS[n]; return <button type="button" key={n} aria-label={n} title={n} aria-pressed={n === value} onClick={() => onPick(n)}><G size={19} strokeWidth={1.8} /></button>; })}</div>
      {!names.length && <p className="empty">No icon matches "{q}".</p>}
    </div>
  );
}
function ViewOptions({ lib }: { lib: LibraryConfig }) {
  const set = (p: Partial<LibraryConfig>) => update("library", p);
  return (
    <div className="viewopts">
      <Row label="Icon size"><Slider label="Icon size" value={lib.iconSize} min={32} max={112} step={2} format={px} onChange={(iconSize) => set({ iconSize })} /></Row>
      <Row label="Spacing"><Slider label="Grid spacing" value={lib.gap} min={2} max={48} step={1} format={px} onChange={(gap) => set({ gap })} /></Row>
      <Row label="Density"><Segmented label="Grid density" value={lib.density} options={[{ id: "compact", name: "Compact" }, { id: "regular", name: "Regular" }, { id: "airy", name: "Airy" }]} onChange={(density) => set({ density })} /></Row>
      <Row label="Background"><Slider label="Grid background" value={lib.background} onChange={(background) => set({ background })} /></Row>
      <Row label="Show names"><Toggle label="Show names" on={lib.labels} onChange={(labels) => set({ labels })} /></Row>
    </div>
  );
}

export default function Library({ win }: { win: string; p: Record<string, string> }) {
  const lib = useSection("library");
  const { apps, usage, scan, scanError } = useRt();
  const [view, setView] = useState<View>("all");
  const [q, setQ] = useState("");
  const query = useDeferredValue(q);
  const [opts, setOpts] = useState<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null), grid = useRef<HTMLDivElement>(null);
  const over = useDnd((s) => s.over);
  const dragging = useDnd((s) => !!s.drag);
  const active = useWm((s) => s.active === win && !s.aside);
  useEffect(() => { if (active) input.current?.focus({ preventScroll: true }); }, [active]);

  const visible = useMemo(() => apps.filter((a) => !lib.hidden.includes(a.id)), [apps, lib.hidden]);
  const cats = useMemo(() => {
    const m = new Map<string, number>();
    visible.forEach((a) => m.set(a.category, (m.get(a.category) ?? 0) + 1));
    return [...m].sort((a, b) => (a[0] === "Other" ? 1 : b[0] === "Other" ? -1 : a[0].localeCompare(b[0])));
  }, [visible]);
  const folder = view.startsWith("folder:") ? lib.folders.find((f) => f.id === view.slice(7)) : undefined;
  const foldered = useMemo(() => new Set(lib.folders.flatMap((f) => f.apps)), [lib.folders]);
  const shown = useMemo(() => {
    if (query.trim()) return rank(query, visible, (a) => [a.name, a.originalName, a.category]);
    const pick = view === "favorites" ? visible.filter((a) => lib.favorites.includes(a.id))
      : view === "recent" ? visible.filter((a) => usage.some((u) => u.id === a.id))
      : view === "hidden" ? apps.filter((a) => lib.hidden.includes(a.id))
      : view.startsWith("cat:") ? visible.filter((a) => a.category === view.slice(4))
      : folder ? visible.filter((a) => folder.apps.includes(a.id))
      : visible.filter((a) => !foldered.has(a.id) && (lib.sort === "category" || a.category !== "Documents & Links"));
    return sortApps(pick, view === "recent" ? "recent" : lib.sort, lib, usage);
  }, [query, view, visible, apps, lib, usage, folder, foldered]);

  const sections = lib.sort === "category" && view === "all" && !query ? cats.map(([c]) => [c, shown.filter((a) => a.category === c)] as const).filter(([, l]) => l.length) : [["", shown] as const];
  const links = cats.find(([c]) => c === "Documents & Links")?.[1] ?? 0;
  const cell = lib.iconSize + { compact: 22, regular: 42, airy: 70 }[lib.density];
  const nav = (e: React.KeyboardEvent) => {
    const tiles = [...(grid.current?.querySelectorAll<HTMLElement>(".tile") ?? [])];
    const i = tiles.indexOf(document.activeElement as HTMLElement);
    if (document.activeElement === input.current) {
      if (e.key === "ArrowDown") { e.preventDefault(); tiles[0]?.focus(); }
      if (e.key === "Enter" && query && shown[0]) void launch(shown[0]);
      if (e.key === "Escape" && q) { e.stopPropagation(); setQ(""); }
      return;
    }
    if (i < 0) return;
    const top = tiles[0].offsetTop, cols = Math.max(1, tiles.findIndex((t) => t.offsetTop > top + 4));
    const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (d) { e.preventDefault(); if (i + d < 0) input.current?.focus(); else tiles[Math.min(tiles.length - 1, i + d)].focus(); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && e.key !== " ") input.current?.focus();
  };
  const Nav = ({ id, name, icon, count, drop }: { id: View; name: string; icon: React.ReactNode; count?: number; drop?: string }) => (
    <button type="button" className="nav" aria-current={view === id && !q ? "page" : undefined} data-drop={drop} data-over={(drop && over === drop) || undefined} onClick={() => { setView(id); setQ(""); }}>{icon}<span>{name}</span>{count !== undefined && <small>{count}</small>}</button>
  );
  return (
    <div className="library" onKeyDown={nav} data-files="apps">
      <nav className="side" aria-label="Library sections">
        <Nav id="all" name="All apps" icon={<Grid3x3 size={16} />} count={visible.length - links} drop="all" />
        <Nav id="favorites" name="Favorites" icon={<Star size={16} />} count={lib.favorites.length} drop="favorites" />
        <Nav id="recent" name="Recent" icon={<Clock3 size={16} />} />
        <h4>Folders<IconButton label="New folder" onClick={() => setView(`folder:${createFolder().id}`)}><FolderPlus size={15} /></IconButton></h4>
        {lib.folders.map((f) => <Nav key={f.id} id={`folder:${f.id}`} name={f.name} icon={<i className="dot" style={{ background: f.color }} />} count={f.apps.length} drop={`folder:${f.id}`} />)}
        {!lib.folders.length && <p className="side__hint">Drop one app onto another to make a folder.</p>}
        <h4>Categories</h4>
        {cats.map(([c, n]) => <Nav key={c} id={`cat:${c}`} name={c} icon={<i className="dot dot--ring" />} count={n} />)}
        {lib.hidden.length > 0 && <Nav id="hidden" name="Hidden" icon={<EyeOff size={16} />} count={lib.hidden.length} />}
      </nav>
      <div className="library__main">
        <div className="toolbar">
          <label className="searchbox"><Search size={16} /><input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search apps" aria-label="Search apps" spellCheck={false} /></label>
          <Select label="Sort by" value={lib.sort} options={SORT_NAMES} onChange={(sort) => update("library", { sort })} />
          <IconButton label="View options" onClick={(e) => setOpts(opts ? null : e.currentTarget)}><Settings2 size={17} /></IconButton>
          <IconButton label="Scan for apps again" disabled={scan === "loading"} data-spin={scan === "loading" || undefined} onClick={() => void scanApps(true)}><RefreshCw size={16} /></IconButton>
          <Button kind="primary" onClick={() => void pickApps()}><Plus size={16} />Add app</Button>
          {opts && <Popover anchor={opts} onClose={() => setOpts(null)}><ViewOptions lib={lib} /></Popover>}
        </div>
        {folder && !q && <FolderHeader folder={folder} done={() => setView("all")} />}
        <div ref={grid} className="grid-scroll" data-drop={dragging && (view === "all" || folder) ? "all" : undefined} style={{ "--cell": `${cell}px`, "--gap": `${lib.gap}px`, "--gridbg": lib.background } as CSSProperties}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div key={view + (query ? "?" : "")} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
              {view === "all" && !query && lib.folders.length > 0 && <div className="grid">{lib.folders.map((f) => <FolderButton key={f.id} folder={f} size={lib.iconSize} labels={lib.labels} open={() => setView(`folder:${f.id}`)} />)}</div>}
              {sections.map(([title, list]) => <section key={title}>{title && <h3 className="grid__title">{title}</h3>}<div className="grid">{list.map((a) => <Tile key={a.id} app={a} size={lib.iconSize} labels={lib.labels} inFolder={!!folder} />)}</div></section>)}
              {!shown.length && (scan === "loading" && !apps.length ? <p className="empty" role="status">Finding your apps</p>
                : scan === "error" ? <div className="empty"><p>Windows didn't return the app list. {scanError}</p><Button onClick={() => void scanApps(true)}>Try again</Button></div>
                : <p className="empty">{query ? `No app matches "${query}".` : folder ? "Drag apps here from All apps, or onto the folder's name in the sidebar." : view === "favorites" ? "Right-click an app and choose Add to favorites, or drag it here." : view === "recent" ? "Apps you open from Vitrine show up here." : "Nothing here."}</p>)}
              {folder && shown.length > 0 && !q && <p className="side__hint">Drag an app onto "All apps" to take it out. <button type="button" className="link" onClick={() => folder.apps.forEach(removeFromFolders)}>Empty this folder</button></p>}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
