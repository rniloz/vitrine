/** App catalogue: merges detected and imported apps with the user's edits. */
import { shallow } from "zustand/shallow";
import type { LibraryConfig } from "./config";
import { type AppEntry, errorText, native, type RunningWindow, type Usage } from "./native";
import { type App, toast, useRt } from "./runtime";
import { update, useConfig } from "./store";

export function mergeApps(installed: AppEntry[], lib: LibraryConfig, icons: Record<string, { icon: string | null; mask: string | null } | null>): App[] {
  const imported: App[] = lib.imported.map((i) => ({
    id: i.id, name: lib.names[i.id] || i.name, originalName: i.name, kind: "imported", aumid: null, path: i.path, args: i.args || null, realPath: i.realPath,
    category: lib.categories[i.id] || i.category, icon: icons[i.id]?.icon ?? null, mask: icons[i.id]?.mask ?? null, missing: icons[i.id] === null,
  }));
  const found: App[] = installed.map((a) => ({ ...a, originalName: a.name, name: lib.names[a.id] || a.name, category: lib.categories[a.id] || a.category, realPath: a.path }));
  return [...imported, ...found];
}
function rebuild() {
  const { installed, importedIcons } = useRt.getState();
  const apps = mergeApps(installed, useConfig.getState().config.library, importedIcons);
  useRt.setState({ apps });
  index();
}
const index = () => useRt.setState((s) => ({ byId: new Map([...s.apps, ...s.strays].map((a) => [a.id, a])) }));
/** What Vitrine learned about open apps outside the app list; null while asking. */
const met = new Map<string, App | null>();
/** Gives every open window that no known app claims an entry of its own. */
function findStrays() {
  const { apps, running, scan, strays: old } = useRt.getState();
  if (scan === "loading") return;
  const strays: App[] = [];
  for (const w of strayWindows(apps, running)) {
    const id = strayId(w), app = met.get(id);
    if (app) strays.push(app);
    if (app !== undefined) continue;
    met.set(id, null);
    void native.windowApp(w.hwnd, id).then((a) => met.set(id, { ...a, originalName: a.name, realPath: a.path }), () => met.delete(id)).then(() => met.has(id) && findStrays());
  }
  if (shallow(strays, old)) return;
  useRt.setState({ strays });
  index();
}
useRt.subscribe((s, p) => { if (s.running !== p.running || s.apps !== p.apps || s.scan !== p.scan) findStrays(); });
useRt.subscribe((s, p) => { if (s.installed !== p.installed || s.importedIcons !== p.importedIcons) rebuild(); });
useConfig.subscribe((s, p) => {
  const [a, b] = [s.config.library, p.config.library];
  if (a !== b && !shallow([a.imported, a.names, a.categories], [b.imported, b.names, b.categories])) rebuild();
});

const POPULAR = [/^file explorer|eksplorator/i, /chrome|firefox|edge|opera|brave/i, /discord|teams|slack|whatsapp/i, /spotify/i, /steam$/i, /visual studio code|cursor/i, /^(settings|ustawienia)$/i, /terminal/i];
/** First run only: suggests apps that are actually installed. */
function seedDock(apps: AppEntry[]) {
  const { dock } = useConfig.getState().config;
  if (dock.seeded) return;
  const used = new Set<string>();
  for (const p of POPULAR) {
    const a = apps.find((x) => p.test(x.name) && !used.has(x.id) && x.category !== "Documents & Links");
    if (a) used.add(a.id);
  }
  update("dock", { items: [...used], seeded: true });
}
/** Extracts missing icons in batches, dock first, so the UI fills in quickly. */
async function loadIcons(installed: AppEntry[], all: boolean) {
  const dock = useConfig.getState().config.dock.items;
  const ids = installed.filter((a) => all || !a.icon).map((a) => a.id).sort((a, b) => +dock.includes(b) - +dock.includes(a));
  const tag = (p: string | null) => (p && all ? `${p}?r=${Date.now()}` : p);
  for (let i = 0; i < ids.length; i += 24) {
    const got = new Map((await native.appIcons(ids.slice(i, i + 24))).map(([id, icon, mask]) => [id, { icon: tag(icon), mask: tag(mask) }]));
    useRt.setState((s) => ({ installed: s.installed.map((a) => (got.has(a.id) ? { ...a, ...got.get(a.id) } : a)) }));
  }
}
export async function scanApps(refresh = false) {
  useRt.setState({ scan: "loading" });
  try {
    const installed = await native.scanApps();
    useRt.setState({ installed, scan: "ready", scanError: "" });
    seedDock(installed);
    await loadIcons(installed, refresh);
  } catch (e) {
    useRt.setState({ scan: "error", scanError: errorText(e) });
  }
}
/** Re-reads icons of imported apps and notices programs that were deleted. */
export async function refreshImported() {
  const list = useConfig.getState().config.library.imported;
  const entries = await Promise.all(list.map(async (i) => {
    try {
      const { entry } = await native.importApp(i.path);
      return [i.id, { icon: entry.icon, mask: entry.mask }] as const;
    } catch {
      return [i.id, null] as const;
    }
  }));
  useRt.setState({ importedIcons: Object.fromEntries(entries) });
}
export async function importApps(paths: string[]): Promise<string[]> {
  const added: string[] = [];
  for (const p of paths) {
    try {
      const { entry, realPath } = await native.importApp(p);
      const { library } = useConfig.getState().config;
      if (!library.imported.some((i) => i.id === entry.id)) {
        update("library", { imported: [...library.imported, { id: entry.id, name: entry.name, path: p, args: "", realPath, category: entry.category }] });
      }
      useRt.setState((s) => ({ importedIcons: { ...s.importedIcons, [entry.id]: { icon: entry.icon, mask: entry.mask } } }));
      added.push(entry.id);
    } catch (e) {
      toast(errorText(e), "error");
    }
  }
  if (added.length) toast(added.length === 1 ? `Added ${useRt.getState().byId.get(added[0])?.name ?? "the app"}.` : `Added ${added.length} apps.`);
  return added;
}
export function removeImported(id: string) {
  update("library", (l) => ({
    imported: l.imported.filter((i) => i.id !== id), favorites: l.favorites.filter((x) => x !== id), hidden: l.hidden.filter((x) => x !== id),
    folders: l.folders.map((f) => ({ ...f, apps: f.apps.filter((x) => x !== id) })), order: l.order.filter((x) => x !== id),
  }));
  update("dock", (d) => ({ items: d.items.filter((x) => x !== id) }));
}

const stem = (p: string) => (p.split(/[\\/]/).pop() ?? "").replace(/\.\w+$/, "").toLowerCase();
const folder = (p: string) => p.slice(0, p.lastIndexOf("\\") + 1).toLowerCase();
/** Programs that run other things: their path says nothing about the app. */
const HOSTS = new Set(["explorer", "cmd", "powershell", "pwsh", "rundll32", "mmc", "java", "javaw", "python", "pythonw", "wscript", "cscript", "msiexec", "control", "applicationframehost", "electron"]);
/** Apps outside the app list are told apart the way the taskbar does it. */
export const strayId = (w: RunningWindow) => `run:${(w.aumid || w.exe || String(w.hwnd)).toLowerCase()}`;
export const isStray = (id: string) => id.startsWith("run:");
/** One open window for each app that isn't in the list. */
export function strayWindows(apps: App[], running: RunningWindow[]): RunningWindow[] {
  const claimed = new Set(apps.filter((a) => a.category !== "Documents & Links").flatMap((a) => windowsOf(a, running).map((w) => w.hwnd)));
  const first = new Map<string, RunningWindow>();
  // By handle, so using a window doesn't reorder the dock.
  for (const w of running.filter((x) => !claimed.has(x.hwnd)).sort((a, b) => a.hwnd - b.hwnd)) if (!first.has(strayId(w))) first.set(strayId(w), w);
  return [...first.values()];
}
/** Whether an open app can be started again from its own file, and so be pinned. */
export const canPin = (app: App) => app.kind !== "running" || (!!app.path && !HOSTS.has(stem(app.path)) && !/\\windowsapps\\/i.test(app.path));
/** Whether Vitrine can start another copy of an app. */
export const canOpen = (app: App) => canPin(app) || !!app.aumid;
/** Finds an app's open windows by identity, then by program. */
export function windowsOf(app: App, running: RunningWindow[]): RunningWindow[] {
  if (app.kind === "running") return running.filter((w) => strayId(w) === app.id);
  if (app.aumid) {
    const id = app.aumid.toLowerCase();
    const exact = running.filter((w) => w.aumid?.toLowerCase() === id);
    if (exact.length) return exact;
    // Some Store apps open windows under a variant of their own id (Xbox: "...!Microsoft.Xbox.App" and "...AppL").
    if (id.includes("!")) {
      const variant = running.filter((w) => w.aumid?.toLowerCase().startsWith(id));
      if (variant.length) return variant;
    }
    if (id === "microsoft.windows.explorer") return running.filter((w) => stem(w.exe) === "explorer");
  }
  const path = (app.realPath ?? app.path)?.toLowerCase();
  if (!path?.endsWith(".exe") || HOSTS.has(stem(path))) return [];
  // Packaged web apps share the browser's exe but carry their own identity.
  const same = running.filter((w) => w.exe.toLowerCase() === path && (!app.args || !w.aumid));
  if (same.length) return same;
  // Updater-style launchers (Update.exe --processStart Discord.exe).
  const inner = app.args?.match(/([\w.-]+)\.exe/i)?.[1].toLowerCase();
  if (inner) return running.filter((w) => stem(w.exe) === inner);
  // Helper processes that own the visible window (steam.exe > steamwebhelper.exe).
  const [dir, name] = [folder(path), stem(path)];
  return name.length > 3 ? running.filter((w) => w.exe.toLowerCase().startsWith(dir) && stem(w.exe).startsWith(name)) : [];
}
export const launchesOf = (usage: Usage[], id: string) => usage.find((u) => u.id === id);

export type Sort = LibraryConfig["sort"];
export function sortApps(apps: App[], sort: Sort, lib: LibraryConfig, usage: Usage[]): App[] {
  const name = (a: App, b: App) => a.name.localeCompare(b.name);
  const last = new Map(usage.map((u) => [u.id, u.last]));
  const fav = new Set(lib.favorites);
  const pos = new Map(lib.order.map((id, i) => [id, i]));
  const by: Record<Sort, (a: App, b: App) => number> = {
    name,
    category: (a, b) => a.category.localeCompare(b.category) || name(a, b),
    recent: (a, b) => (last.get(b.id) ?? 0) - (last.get(a.id) ?? 0) || name(a, b),
    favorites: (a, b) => +fav.has(b.id) - +fav.has(a.id) || name(a, b),
    custom: (a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9) || name(a, b),
  };
  return [...apps].sort(by[sort]);
}
/** Moves `id` directly before `before` (or to the end) in a list of ids. */
export function moveBefore(list: string[], id: string, before: string | null): string[] {
  const rest = list.filter((x) => x !== id);
  const at = before ? rest.indexOf(before) : -1;
  return at < 0 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
}
/** How many of the dock's apps stay visible; the rest goes behind "...". */
export function visibleApps(total: number, limit: number, fits: (n: number) => boolean): number {
  let n = limit ? Math.min(total, limit) : total;
  while (n > 1 && !fits(n)) n--;
  return n;
}
/** The window one scroll step away; starts next to the one in front. */
export function stepWindow(wins: RunningWindow[], sel: number | undefined, by: 1 | -1): RunningWindow | undefined {
  const list = [...wins].sort((a, b) => a.hwnd - b.hwnd);
  if (!list.length) return undefined;
  let at = list.findIndex((w) => w.hwnd === sel);
  if (at < 0) at = list.findIndex((w) => w.foreground);
  if (at < 0) return by > 0 ? list[0] : list[list.length - 1];
  return list[(at + by + list.length) % list.length];
}
