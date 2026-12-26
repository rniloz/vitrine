/** Prepares the wallpaper that glass surfaces sample: positioned, colour
 *  graded and pre-blurred once, so moving glass costs no blur per frame. */
import type { GlassMaterial, WallpaperConfig } from "./config";
import { type DesktopPicture, fileUrl } from "./native";

export interface Scene { url: string | null; colors: [string, string] | null; angle: number; x: number; y: number; zoom: number; brightness: number; saturation: number; blur: number; video: boolean }
/** Which picture is behind the launcher for a given configuration. */
export function sceneOf(w: WallpaperConfig, system: DesktopPicture, assetPath: (id: string) => string | null, forceOwn = false): Scene {
  const own = w.source !== "system" && (forceOwn || w.target === "live");
  const path = own && w.asset ? assetPath(w.asset) : null;
  if (!own || (w.source !== "gradient" && !path)) return { url: system.path ? fileUrl(system.path) : null, colors: system.path ? null : [system.color, system.color], angle: 160, x: 0.5, y: 0.5, zoom: 1, brightness: 1, saturation: 1, blur: 0, video: false };
  return { url: path && fileUrl(path), colors: w.source === "gradient" ? [w.from, w.to] : null, angle: w.angle, x: w.x, y: w.y, zoom: w.zoom, brightness: w.brightness, saturation: w.saturation, blur: w.blur, video: w.source === "video" };
}
const images = new Map<string, Promise<ImageBitmap>>();
async function videoFrame(url: string): Promise<ImageBitmap> {
  const v = Object.assign(document.createElement("video"), { crossOrigin: "anonymous", muted: true, preload: "auto", src: url });
  await new Promise((ok, no) => { v.onseeked = ok; v.onerror = () => no(new Error("The video can't be read.")); v.onloadeddata = () => { v.currentTime = Math.min(0.2, v.duration / 2); }; });
  return createImageBitmap(v);
}
function load(url: string, video = false) {
  let p = images.get(url);
  if (!p) {
    p = video ? videoFrame(url) : fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("The wallpaper can't be read.")))).then((b) => createImageBitmap(b));
    images.set(url, p);
    p.catch(() => images.delete(url));
    if (images.size > 4) images.delete(images.keys().next().value!);
  }
  return p;
}
export function coverRect(sw: number, sh: number, w: number, h: number, s: Pick<Scene, "x" | "y" | "zoom">) {
  const k = Math.max(w / sw, h / sh) * s.zoom;
  return { x: (w - sw * k) * s.x, y: (h - sh * k) * s.y, w: sw * k, h: sh * k };
}
export async function renderBackdrop(scene: Scene, g: Pick<GlassMaterial, "blur" | "saturation">, width: number, height: number): Promise<string> {
  const blur = Math.hypot(g.blur, scene.blur);
  const k = Math.min(1, blur >= 10 ? 0.4 : blur >= 4 ? 0.6 : 1);
  const [w, h] = [Math.max(2, Math.round(width * k)), Math.max(2, Math.round(height * k))];
  const c = new OffscreenCanvas(w, h);
  const x = c.getContext("2d")!;
  x.filter = `blur(${(blur * k).toFixed(1)}px) saturate(${(g.saturation * scene.saturation).toFixed(2)}) brightness(${scene.brightness})`;
  const pad = blur * k * 2; // overdraw so blurred edges don't fade out
  if (scene.url) {
    const img = await load(scene.url, scene.video);
    const r = coverRect(img.width, img.height, w + pad * 2, h + pad * 2, scene);
    x.drawImage(img, r.x - pad, r.y - pad, r.w, r.h);
  } else {
    const [a, b] = scene.colors ?? ["#33415c", "#0d1321"];
    const t = ((scene.angle - 90) * Math.PI) / 180, l = (w * Math.abs(Math.cos(t)) + h * Math.abs(Math.sin(t))) / 2;
    const grad = x.createLinearGradient(w / 2 - Math.cos(t) * l, h / 2 - Math.sin(t) * l, w / 2 + Math.cos(t) * l, h / 2 + Math.sin(t) * l);
    grad.addColorStop(0, a);
    grad.addColorStop(1, b);
    x.fillStyle = grad;
    x.fillRect(-pad, -pad, w + pad * 2, h + pad * 2);
  }
  return URL.createObjectURL(await c.convertToBlob({ type: "image/webp", quality: 0.92 }));
}

/** Coarse brightness map of the current backdrop, for choosing readable ink. */
let tones: { px: Uint8ClampedArray; w: number; h: number } | null = null;
export async function measureTones(url: string) {
  const img = await load(url);
  const [w, h] = [32, 18];
  const x = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
  x.drawImage(img, 0, 0, w, h);
  tones = { px: x.getImageData(0, 0, w, h).data, w, h };
}
/** Average colour behind a rect given in fractions of the screen. */
export function toneAt(x0: number, y0: number, x1: number, y1: number): string | null {
  if (!tones) return null;
  const { px, w, h } = tones, s = [0, 0, 0];
  let n = 0;
  for (let y = Math.max(0, Math.floor(y0 * h)); y < Math.min(h, Math.max(y1 * h, Math.floor(y0 * h) + 1)); y++) for (let x = Math.max(0, Math.floor(x0 * w)); x < Math.min(w, x1 * w); x++) {
    const i = (y * w + x) * 4;
    s[0] += px[i]; s[1] += px[i + 1]; s[2] += px[i + 2];
    n++;
  }
  return n ? "#" + s.map((v) => Math.round(v / n).toString(16).padStart(2, "0")).join("") : null;
}
