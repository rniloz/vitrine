/** User-level actions shared by the dock, library, search and menus. */
import { AppWindow, ArrowDownToLine, EyeOff, Eye, FolderOpen, Minus, Palette, Pin, PinOff, Play, ShieldCheck, Star, StarOff, Trash2, X } from "lucide-react";
import { canOpen, canPin, importApps, isStray, removeImported, windowsOf } from "./apps";
import type { Folder } from "./config";
import { errorText, native } from "./native";
import { type App, type MenuItem, openMenu, toast, useRt } from "./runtime";
import { update, useConfig } from "./store";
import { openWindow, stepAside } from "./wm";

/** Runs a native call and reports a failure instead of swallowing it. */
export async function attempt<T>(p: Promise<T>): Promise<T | undefined> {
  try {
    return await p;
  } catch (e) {
    toast(errorText(e), "error");
    return undefined;
  }
}
export async function launch(app: App, admin = false) {
  if (app.missing) return toast(`${app.name} is no longer at its saved location.`, "error");
  useRt.setState((s) => ({ launching: { ...s.launching, [app.id]: Date.now() }, search: false, control: false }));
  const clear = () => useRt.setState((s) => ({ launching: Object.fromEntries(Object.entries(s.launching).filter(([k]) => k !== app.id)) }));
  try {
    const usage = await native.launch({ id: app.id, aumid: app.aumid, path: app.path, args: app.args, admin });
    useRt.setState({ usage });
    stepAside();
    const before = windowsOf(app, useRt.getState().running).length;
    // Bounce until a window shows up, or give up quietly after a few seconds.
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (windowsOf(app, useRt.getState().running).length > before) break;
    }
  } catch (e) {
    toast(`${app.name} didn't open. ${errorText(e)}`, "error");
  }
  clear();
}
/** Launches, brings forward or minimises. With several windows open and an
 *  icon to attach to, it lets the user choose. */
export async function activate(app: App, icon?: DOMRect) {
  const open = useRt.getState().picker;
  useRt.setState({ picker: null });
  // A preview opened by hovering isn't a choice yet, so the click still counts.
  if (icon && open?.id === app.id && !open.hover) return;
  const wins = windowsOf(app, (await native.windows().catch(() => useRt.getState().running)) ?? []);
  if (!wins.length) return launch(app);
  if (icon && wins.length > 1) return useRt.setState({ running: await native.windows().catch(() => wins), picker: { id: app.id, x: icon.x + icon.width / 2, y: icon.y + icon.height / 2 }, control: false, search: false });
  // Clicking the dock focuses Vitrine, so "in front" is the top of the z-order.
  const top = wins[0];
  const all = await native.windows().catch(() => []);
  const front = all.find((w) => !w.minimized);
  if (front && front.hwnd === top.hwnd && wins.length === 1) return attempt(native.windowAction(top.hwnd, "minimize"));
  const next = front && front.hwnd === top.hwnd ? wins[wins.length - 1] : top;
  stepAside();
  return attempt(native.windowAction(next.hwnd, "focus"));
}

export const isPinned = (id: string) => useConfig.getState().config.dock.items.includes(id);
/** An app that is only known because it's open joins the app list first. */
async function pinStray(id: string, at?: number) {
  const app = useRt.getState().byId.get(id);
  if (!app) return;
  if (!canPin(app) || !app.path) return toast(`${app.name} can't be pinned, because it can't be started by itself.`);
  for (const added of await importApps([app.path])) {
    update("library", (l) => ({ names: { ...l.names, [added]: l.names[added] ?? app.name } }));
    pin(added, at);
  }
}
export const pin = (id: string, at?: number): void =>
  isStray(id) ? void pinStray(id, at) : update("dock", (d) => {
    const rest = d.items.filter((x) => x !== id);
    const i = at ?? rest.length;
    return { items: [...rest.slice(0, i), id, ...rest.slice(i)] };
  });
export const unpin = (id: string) => update("dock", (d) => ({ items: d.items.filter((x) => x !== id) }));
export const toggleIn = (key: "favorites" | "hidden", id: string) =>
  update("library", (l) => ({ [key]: l[key].includes(id) ? l[key].filter((x) => x !== id) : [...l[key], id] }));
export const addToFolder = (folder: string, id: string) =>
  update("library", (l) => ({ folders: l.folders.map((f) => ({ ...f, apps: f.id === folder ? [...f.apps.filter((x) => x !== id), id] : f.apps.filter((x) => x !== id) })) }));
export const removeFromFolders = (id: string) => update("library", (l) => ({ folders: l.folders.map((f) => ({ ...f, apps: f.apps.filter((x) => x !== id) })) }));
const uid = () => Math.random().toString(36).slice(2, 10);
export function createFolder(apps: string[] = [], name = "New Folder"): Folder {
  const f: Folder = { id: uid(), name, color: "#8fa3bf", icon: null, apps };
  update("library", (l) => ({ folders: [...l.folders.map((x) => ({ ...x, apps: x.apps.filter((a) => !apps.includes(a)) })), f] }));
  return f;
}
export const editIcon = (id: string) => openWindow("icon", { key: `icon:${id}`, props: { id } });

export function appMenu(app: App, e: { clientX: number; clientY: number }) {
  const { config } = useConfig.getState();
  const wins = windowsOf(app, useRt.getState().running);
  const [fav, hid, pinned] = [config.library.favorites.includes(app.id), config.library.hidden.includes(app.id), config.dock.items.includes(app.id)];
  const sep: MenuItem = { label: "", separator: true };
  const file = app.realPath && /^[a-z]:\\/i.test(app.realPath) ? app.realPath : app.path && /^[a-z]:\\/i.test(app.path) ? app.path : null;
  // The library only holds apps from the app list.
  const known = !isStray(app.id);
  const items: MenuItem[] = [
    ...wins.slice(0, 6).map((w): MenuItem => ({ label: w.title, icon: w.minimized ? Minus : AppWindow, run: () => void attempt(native.windowAction(w.hwnd, "focus")) })),
    ...(wins.length ? [sep] : []),
    ...(canOpen(app) ? [{ label: wins.length ? "Open another window" : "Open", icon: Play, run: () => void launch(app) }] : []),
    ...(canOpen(app) && file?.toLowerCase().endsWith(".exe") ? [{ label: "Run as administrator", icon: ShieldCheck, note: "Windows asks first", run: () => void launch(app, true) }] : []),
    ...(file ? [{ label: "Show in Explorer", icon: FolderOpen, run: () => void attempt(native.reveal(file)) }] : []),
    ...(known || canPin(app) ? [sep] : []),
    ...(known ? [{ label: "Customize icon", icon: Palette, run: () => editIcon(app.id) }] : []),
    ...(pinned ? [{ label: "Remove from dock", icon: PinOff, run: () => unpin(app.id) }] : canPin(app) ? [{ label: "Pin to dock", icon: Pin, run: () => pin(app.id) }] : []),
    ...(known ? [
    fav ? { label: "Remove from favorites", icon: StarOff, run: () => toggleIn("favorites", app.id) } : { label: "Add to favorites", icon: Star, run: () => toggleIn("favorites", app.id) },
    { label: "Name, category and folder", icon: ArrowDownToLine, run: () => openWindow("app", { key: `app:${app.id}`, props: { id: app.id } }) },
    { label: hid ? "Show in library" : "Hide from library", icon: hid ? Eye : EyeOff, run: () => toggleIn("hidden", app.id) },
    ] : []),
    ...(wins.length ? [sep, { label: wins.length > 1 ? "Close all windows" : "Close window", icon: X, run: () => wins.forEach((w) => void attempt(native.windowAction(w.hwnd, "close"))) }] : []),
    ...(app.kind === "imported" ? [{ label: "Remove from Vitrine", icon: Trash2, danger: true, run: () => removeImported(app.id) }] : []),
  ];
  openMenu(e.clientX, e.clientY, items, app.name);
}
