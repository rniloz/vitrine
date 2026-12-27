/** One wallpaper for light, another for dark. */
import type { WallpaperConfig } from "./config";
import { errorText, native } from "./native";
import { toast, useRt } from "./runtime";

export const isVideo = (id: string) => /\.(mp4|webm)$/.test(id);
/** The wallpaper to show now; the adjustments apply to both. */
export function wallpaperFor(w: WallpaperConfig, dark: boolean): WallpaperConfig {
  if (!dark || !w.night || (w.source !== "image" && w.source !== "video")) return w;
  const video = isVideo(w.night);
  if (video && w.target === "windows") return w;
  return { ...w, asset: w.night, source: video ? "video" : "image" };
}
/** Makes it the real Windows wallpaper. */
export async function bakeWallpaper(w: WallpaperConfig) {
  const m = useRt.getState().metrics;
  await native.applyWallpaper({ asset: w.source === "image" ? w.asset : null, colors: w.source === "gradient" ? [w.from, w.to] : null, angle: w.angle, width: m?.width ?? 1920, height: m?.height ?? 1080, x: w.x, y: w.y, zoom: w.zoom, brightness: w.brightness, saturation: w.saturation, blur: w.blur });
  await native.systemWallpaper().then((systemWallpaper) => useRt.setState({ systemWallpaper })).catch(() => {});
}
const KEY = "vitrine.wall";
export interface Applied { w: string; dark: boolean }
export function rememberWallpaper(w: WallpaperConfig, dark: boolean) {
  try { localStorage.setItem(KEY, JSON.stringify({ w: JSON.stringify(w), dark } satisfies Applied)); } catch { /* it is only applied once more */ }
}
/** Whether Windows still shows the other half. `switched`: light and dark just
 *  changed. Otherwise only what Vitrine applied itself is ever replaced, so a
 *  wallpaper chosen in Windows survives a restart. */
export function needsSwitch(w: WallpaperConfig, dark: boolean, switched: boolean, last: Applied | null): boolean {
  if (!w.night || w.source !== "image" || w.target !== "windows" || !w.asset || isVideo(w.night)) return false;
  const same = last?.w === JSON.stringify(w);
  return same ? last!.dark !== dark : switched;
}
export async function applyDayNight(w: WallpaperConfig, dark: boolean, switched: boolean) {
  let last: Applied | null = null;
  try { last = JSON.parse(localStorage.getItem(KEY) ?? "null") as Applied | null; } catch { /* nothing remembered */ }
  if (!needsSwitch(w, dark, switched, last)) return;
  rememberWallpaper(w, dark);
  await bakeWallpaper(wallpaperFor(w, dark)).catch((e) => toast(errorText(e), "error"));
}
