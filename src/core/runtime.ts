/** Session state: what is detected, open or in progress. Never persisted. */
import type { LucideIcon } from "lucide-react";
import { create } from "zustand";
import type { AppEntry, Asset, DesktopPicture, Metrics, Phone, RunningWindow, Usage } from "./native";

export interface MenuItem { label: string; icon?: LucideIcon; run?: () => void; danger?: boolean; disabled?: boolean; note?: string; checked?: boolean; separator?: boolean }
export interface Toast { id: number; text: string; kind: "info" | "error" }
export interface App extends AppEntry { originalName: string; realPath: string | null; missing?: boolean }
export interface UpdateInfo { version: string; page: string; notes: string }
export type BackdropMode = "image" | "canvas";

interface RtState {
  installed: AppEntry[];
  scan: "loading" | "ready" | "error";
  scanError: string;
  /** Icon files for imported apps; `null` entry means the file is gone. */
  importedIcons: Record<string, { icon: string | null; mask: string | null } | null>;
  apps: App[];
  /** Open apps that aren't in the app list, such as portable programs. Only the dock shows them. */
  strays: App[];
  /** All of `apps` and `strays`. */
  byId: Map<string, App>;
  running: RunningWindow[];
  usage: Usage[];
  assets: Asset[];
  metrics: Metrics | null;
  systemWallpaper: DesktopPicture;
  systemDark: boolean;
  animations: boolean;
  dataDir: string;
  search: boolean;
  control: boolean;
  dockHidden: boolean;
  /** A full-screen app is in front and only the island stays over it. */
  fullscreen: boolean;
  /** Vitrine itself has the focus. */
  ownFront: boolean;
  menu: { x: number; y: number; items: MenuItem[]; title?: string } | null;
  /** Window picker of an app, next to the dock icon it belongs to. */
  picker: { id: string; x: number; y: number; hover?: boolean; /** Window chosen by scrolling. */ sel?: number } | null;
  /** Where the dock's "..." button is, while its popup is open. */
  more: DOMRect | null;
  /** Anchor of the open calendar. */
  calendar: { x: number; y: number } | null;
  /** Opened from the menu bar, so it belongs at the top. */
  controlTop: boolean;
  /** Main colours of the current wallpaper. */
  palette: string[];
  /** The connected iPhone, while the island follows it. */
  phone: Phone | null;
  /** The presentation: the introduction or what's new. */
  show: "intro" | "news" | null;
  /** Widget to edit when the settings open. */
  widget: string | null;
  update: UpdateInfo | null;
  /** Percent downloaded while an update installs; 100 also covers the restart. */
  updating: number | null;
  toasts: Toast[];
  launching: Record<string, number>;
  /** Bumped when the backdrop brightness map changes. */
  tones: number;
  /** Average colour really behind the dock while blur-behind is on. */
  liveTone: string | null;
  shortcutErrors: Record<string, string>;
}
export const useRt = create<RtState>(() => ({
  installed: [], scan: "loading", scanError: "", importedIcons: {}, apps: [], strays: [], byId: new Map(), running: [], usage: [], assets: [], metrics: null,
  systemWallpaper: { path: null, foreign: false, color: "#1d2433" }, systemDark: false, animations: true, dataDir: "", search: false, control: false, dockHidden: false, fullscreen: false, ownFront: false, menu: null, picker: null, more: null, calendar: null, controlTop: false, palette: [], phone: null, show: null, widget: null, update: null, updating: null, toasts: [], launching: {}, tones: 0, liveTone: null, shortcutErrors: {},
}));

let toastId = 0;
export function toast(text: string, kind: Toast["kind"] = "info") {
  const id = ++toastId;
  useRt.setState((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-2), { id, text, kind }] }));
  setTimeout(() => dismissToast(id), kind === "error" ? 6500 : 3200);
}
export const dismissToast = (id: number) => useRt.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
export const openMenu = (x: number, y: number, items: MenuItem[], title?: string) => useRt.setState({ menu: { x, y, items, title } });
export const closeMenu = () => useRt.setState({ menu: null });
