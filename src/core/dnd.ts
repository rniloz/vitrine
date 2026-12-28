/** Pointer-based drag and drop for app icons, across dock and windows. */
import type { PointerEvent as RPointerEvent } from "react";
import { create } from "zustand";
import { addToFolder, createFolder, pin, removeFromFolders, toggleIn, unpin } from "./actions";
import { canPin, isStray, moveBefore, sortApps } from "./apps";
import { useRt } from "./runtime";
import { update, useConfig } from "./store";
import { holdPointer } from "./surfaces";

interface Drag { id: string; source: "dock" | "library" | "folder"; x: number; y: number; size: number }
interface DndState { drag: Drag | null; over: string | null; hint: string | null; dockIndex: number | null }
export const useDnd = create<DndState>(() => ({ drag: null, over: null, hint: null, dockIndex: null }));
/** Set briefly after a drag so the release doesn't count as a click. */
export let justDragged = false;

/** Zones are elements with data-drop: dock, favorites, all, folder:ID, app:ID. */
function zoneAt(x: number, y: number, id: string) {
  for (const el of document.elementsFromPoint(x, y)) {
    const z = (el as HTMLElement).closest<HTMLElement>("[data-drop]");
    if (!z || z.dataset.drop === `app:${id}`) continue;
    const r = z.getBoundingClientRect();
    return { zone: z.dataset.drop!, part: (x - r.x) / r.width };
  }
  return null;
}
function hintFor(zone: string | null, source: Drag["source"]) {
  if (!zone) return source === "dock" ? "Remove" : null;
  if (zone === "dock") return source === "dock" ? null : "Pin";
  if (zone === "favorites") return "Add to favorites";
  if (zone.startsWith("folder:")) return "Add to folder";
  if (zone.startsWith("app:")) return "New folder";
  return source === "folder" && zone === "all" ? "Move out of folder" : null;
}
function drop(d: Drag, over: string | null, dockIndex: number | null) {
  const lib = useConfig.getState().config.library;
  if (over === "dock") return pin(d.id, dockIndex ?? undefined);
  if (over === "favorites") return void (lib.favorites.includes(d.id) || toggleIn("favorites", d.id));
  if (over?.startsWith("folder:")) return addToFolder(over.slice(7), d.id);
  if (over?.startsWith("app:")) return void createFolder([over.slice(4), d.id]);
  if (over?.startsWith("before:")) {
    const all = sortApps(useRt.getState().apps, lib.sort, lib, useRt.getState().usage).map((a) => a.id);
    return update("library", { sort: "custom", order: moveBefore(all, d.id, over.slice(7)) });
  }
  if (d.source === "folder" && over === "all") return removeFromFolders(d.id);
  if (d.source === "dock" && !over) unpin(d.id);
}
export function startDrag(e: RPointerEvent, id: string, source: Drag["source"], size: number) {
  if (e.button !== 0) return;
  const [x0, y0] = [e.clientX, e.clientY];
  let release: (() => void) | null = null;
  const move = (ev: PointerEvent) => {
    if (!release) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      release = holdPointer();
    }
    const hit = zoneAt(ev.clientX, ev.clientY, id);
    let over = hit?.zone ?? null;
    // Edges of a tile reorder, its centre makes a folder.
    if (over?.startsWith("app:") && hit && (hit.part < 0.28 || hit.part > 0.86)) over = `before:${over.slice(4)}`;
    // An app outside the app list can only go to the dock.
    if (isStray(id)) { const app = useRt.getState().byId.get(id); if (over !== "dock" || !app || !canPin(app)) over = null; }
    useDnd.setState({ drag: { id, source, size, x: ev.clientX, y: ev.clientY }, over, hint: hintFor(over, source) });
  };
  const end = (commit: boolean) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    release?.();
    const { drag, over, dockIndex } = useDnd.getState();
    useDnd.setState({ drag: null, over: null, hint: null, dockIndex: null });
    if (!drag) return;
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 60);
    if (commit) drop(drag, over, dockIndex);
  };
  const up = () => end(true);
  const cancel = () => end(false);
  const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); end(false); } };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
}
export const wasDragged = () => justDragged;
