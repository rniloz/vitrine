/** Floating window manager: geometry, stacking, snapping and focus. */
import { create } from "zustand";
import { clamp } from "./color";
import { useRt } from "./runtime";
import { pick, update, useConfig } from "./store";

export type WinKind = "library" | "studio" | "settings" | "icon" | "app";
export interface Rect4 { x: number; y: number; w: number; h: number }
export type Snap = "left" | "right" | "tl" | "tr" | "bl" | "br" | "max";
export interface Win extends Rect4 { id: string; kind: WinKind; props: Record<string, string>; z: number; minimized: boolean; snap: Snap | null; restore: Rect4 | null }

export const SPEC: Record<WinKind, { title: string; w: number; h: number; minW: number; minH: number }> = {
  library: { title: "App Library", w: 980, h: 660, minW: 560, minH: 380 },
  studio: { title: "Appearance Studio", w: 1120, h: 720, minW: 820, minH: 480 },
  settings: { title: "Settings", w: 860, h: 620, minW: 640, minH: 420 },
  icon: { title: "Icon Editor", w: 760, h: 620, minW: 620, minH: 460 },
  app: { title: "App Details", w: 420, h: 440, minW: 360, minH: 360 },
};
interface WmState { wins: Win[]; active: string | null; aside: boolean; preview: Snap | null }
export const useWm = create<WmState>(() => ({ wins: [], active: null, aside: false, preview: null }));
const G = 10;
/** Usable area in CSS pixels: the screen minus the taskbar and menu bar. */
export function workArea(): Rect4 {
  const m = useRt.getState().metrics;
  const s = m?.scale ?? 1;
  const i = m?.insets ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const b = pick(useConfig.getState(), "bar"), top = i.top / s + (b.on ? b.height + (b.look === "floating" ? 6 : 0) : 0);
  return { x: i.left / s, y: top, w: window.innerWidth - (i.left + i.right) / s, h: window.innerHeight - top - i.bottom / s };
}
export function snapRect(s: Snap, a: Rect4): Rect4 {
  const [hw, hh] = [(a.w - G * 3) / 2, (a.h - G * 3) / 2];
  const [l, r, t, b] = [a.x + G, a.x + G * 2 + hw, a.y + G, a.y + G * 2 + hh];
  const full = a.h - G * 2;
  switch (s) {
    case "left": return { x: l, y: t, w: hw, h: full };
    case "right": return { x: r, y: t, w: hw, h: full };
    case "tl": return { x: l, y: t, w: hw, h: hh };
    case "tr": return { x: r, y: t, w: hw, h: hh };
    case "bl": return { x: l, y: b, w: hw, h: hh };
    case "br": return { x: r, y: b, w: hw, h: hh };
    case "max": return { x: a.x + 6, y: a.y + 6, w: a.w - 12, h: a.h - 12 };
  }
}
/** Which snap zone the pointer is in while dragging a window. */
export function snapZone(px: number, py: number, a: Rect4): Snap | null {
  const e = 14, corner = Math.min(160, a.h / 4);
  const [left, right, top] = [px <= a.x + e, px >= a.x + a.w - e, py <= a.y + e];
  const [hi, lo] = [py < a.y + corner, py > a.y + a.h - corner];
  if (left) return hi ? "tl" : lo ? "bl" : "left";
  if (right) return hi ? "tr" : lo ? "br" : "right";
  return top ? "max" : null;
}
/** Keeps a window reachable: its title bar always stays on screen. */
export function fit(r: Rect4, a: Rect4, minW: number, minH: number): Rect4 {
  const w = clamp(r.w, Math.min(minW, a.w), a.w), h = clamp(r.h, Math.min(minH, a.h), a.h);
  return { w, h, x: clamp(r.x, a.x - w + 120, a.x + a.w - 120), y: clamp(r.y, a.y, a.y + a.h - 48) };
}

const set = (id: string, f: (w: Win) => Partial<Win>) => useWm.setState((s) => ({ wins: s.wins.map((w) => (w.id === id ? { ...w, ...f(w) } : w)) }));
const topZ = () => Math.max(0, ...useWm.getState().wins.map((w) => w.z));
export function focusWindow(id: string) {
  const { wins, active, aside } = useWm.getState();
  const w = wins.find((x) => x.id === id);
  if (!w || (active === id && !w.minimized && !aside)) return;
  set(id, () => ({ z: topZ() + 1, minimized: false }));
  useWm.setState({ active: id, aside: false });
}
function remember(id: string) {
  const w = useWm.getState().wins.find((x) => x.id === id);
  if (!w) return;
  const r = w.snap && w.restore ? w.restore : w;
  update("windows", (c) => ({ remember: { ...c.remember, [w.kind]: { x: r.x, y: r.y, w: r.w, h: r.h, max: w.snap === "max" } } }));
}
/** Opens a window, or focuses it if the same one is already open. */
export function openWindow(kind: WinKind, o: { key?: string; props?: Record<string, string> } = {}) {
  const id = o.key ?? kind;
  useRt.setState({ search: false, control: false, menu: null });
  const { wins } = useWm.getState();
  if (wins.some((w) => w.id === id)) {
    if (o.props) set(id, () => ({ props: o.props! }));
    return focusWindow(id);
  }
  const s = SPEC[kind], a = workArea(), saved = useConfig.getState().config.windows.remember[kind];
  const same = wins.filter((w) => w.kind === kind).length;
  const size = { w: Math.min(saved?.w ?? s.w, a.w - 40), h: Math.min(saved?.h ?? s.h, a.h - 120) };
  const base = saved ?? { x: a.x + (a.w - size.w) / 2 + wins.length * 26, y: a.y + Math.max(20, (a.h - size.h) / 2 - 36) + wins.length * 26 };
  const r = fit({ ...size, x: base.x + same * 28, y: base.y + same * 28 }, a, s.minW, s.minH);
  const max = saved?.max && !same;
  const win: Win = { ...(max ? snapRect("max", a) : r), id, kind, props: o.props ?? {}, z: topZ() + 1, minimized: false, snap: max ? "max" : null, restore: max ? r : null };
  useWm.setState({ wins: [...wins, win], active: id, aside: false });
}
function focusNext() {
  const next = useWm.getState().wins.filter((w) => !w.minimized).sort((a, b) => b.z - a.z)[0];
  useWm.setState({ active: next?.id ?? null });
}
export function closeWindow(id: string) {
  remember(id);
  useWm.setState((s) => ({ wins: s.wins.filter((w) => w.id !== id) }));
  focusNext();
}
export function minimizeWindow(id: string) {
  set(id, () => ({ minimized: true }));
  focusNext();
}
export function applySnap(id: string, snap: Snap | null) {
  set(id, (w) => (snap ? { ...snapRect(snap, workArea()), snap, restore: w.snap ? w.restore : { x: w.x, y: w.y, w: w.w, h: w.h } } : { ...(w.restore ?? {}), snap: null, restore: null }));
  remember(id);
}
export const toggleMax = (id: string) => applySnap(id, useWm.getState().wins.find((w) => w.id === id)?.snap === "max" ? null : "max");
export const moveWindow = (id: string, r: Partial<Rect4>) => set(id, () => r);
export function settle(id: string) {
  const w = useWm.getState().wins.find((x) => x.id === id);
  if (!w || w.snap) return;
  set(id, () => fit(w, workArea(), SPEC[w.kind].minW, SPEC[w.kind].minH));
  remember(id);
}
/** Lets the user's own apps come forward without closing anything. */
export function stepAside() {
  if (useConfig.getState().config.windows.stepAside && useWm.getState().wins.some((w) => !w.minimized)) useWm.setState({ aside: true });
}
/** Re-applies snapping and bounds after a resolution or taskbar change. */
export function relayout() {
  const a = workArea();
  useWm.setState((s) => ({ wins: s.wins.map((w) => ({ ...w, ...(w.snap ? snapRect(w.snap, a) : fit(w, a, SPEC[w.kind].minW, SPEC[w.kind].minH)) })) }));
}
