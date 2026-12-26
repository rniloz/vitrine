/**
 * Glass compositor. Each glass surface shows the backdrop that sits exactly
 * behind it. One loop measures all surfaces, aligns their backdrop, reports
 * clickable regions to the OS layer and feeds video/live frames. It only runs
 * at display rate while something is moving.
 */
import { native, type Rect } from "./native";

export interface Surface { id: number; el: HTMLElement; wall: HTMLElement; canvas: HTMLCanvasElement; origin: () => HTMLElement | null }
const surfaces = new Map<number, Surface>();
let nextId = 1, awakeUntil = 0, raf = 0;
let captureAll = 0;
let lastHits = "", lastLive = "";
let live = false;
let onTone: ((tone: string) => void) | null = null;
let toneAt = 0;
let painter: ((s: Surface, r: DOMRect, origin: DOMRect) => void) | null = null;
export const BLEED = 48;

export function wake(ms = 500) {
  awakeUntil = Math.max(awakeUntil, performance.now() + ms);
  if (!raf) raf = requestAnimationFrame(loop);
}
export function registerSurface(s: Omit<Surface, "id">) {
  const id = nextId++;
  surfaces.set(id, { ...s, id });
  wake(900);
  return () => {
    surfaces.delete(id);
    wake(200);
  };
}
/** While held, the whole overlay receives the pointer (drags, resizes). */
export function holdPointer() {
  captureAll++;
  wake();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    captureAll--;
    wake();
  };
}
const screenRect = () => new DOMRect(0, 0, window.innerWidth, window.innerHeight);

function align(s: Surface) {
  const r = s.el.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const o = s.origin()?.getBoundingClientRect() ?? screenRect();
  const k = r.width / (s.el.offsetWidth || 1);
  const t = `scale(${(1 / k).toFixed(5)}) translate(${(o.x - r.x).toFixed(2)}px, ${(o.y - r.y).toFixed(2)}px)`;
  if (s.wall.dataset.t !== t + o.width) {
    s.wall.dataset.t = t + o.width;
    s.wall.style.transform = t;
    s.wall.style.width = `${o.width}px`;
    s.wall.style.height = `${o.height}px`;
  }
  return { r, o };
}
function reportHits() {
  const dpr = window.devicePixelRatio;
  const hits: Rect[] = [];
  document.querySelectorAll<HTMLElement>("[data-hit]").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    hits.push({ x: Math.floor(r.x * dpr), y: Math.floor(r.y * dpr), w: Math.ceil(r.width * dpr), h: Math.ceil(r.height * dpr) });
  });
  const key = JSON.stringify(hits) + captureAll;
  if (key !== lastHits) {
    lastHits = key;
    native.regions(hits, captureAll > 0).catch(() => { lastHits = ""; });
  }
}
function tick() {
  const rects: { id: number; rect: Rect }[] = [];
  const dpr = window.devicePixelRatio;
  surfaces.forEach((s) => {
    const m = align(s);
    if (!m) return;
    if (painter) painter(s, m.r, m.o);
    if (live && !s.origin()) rects.push({ id: s.id, rect: { x: Math.round((m.r.x - BLEED) * dpr), y: Math.round((m.r.y - BLEED) * dpr), w: Math.round((m.r.width + BLEED * 2) * dpr), h: Math.round((m.r.height + BLEED * 2) * dpr) } });
  });
  if (live) {
    const key = JSON.stringify(rects);
    if (key !== lastLive) {
      lastLive = key;
      native.liveSurfaces(rects).catch(() => {});
    }
  }
  reportHits();
}
function loop(now: number) {
  tick();
  raf = now < awakeUntil || captureAll || painter ? requestAnimationFrame(loop) : 0;
}
export function startCompositor() {
  // Safety net for layout changes nothing announced.
  const t = setInterval(() => { if (!raf) tick(); }, 400);
  const w = () => wake();
  const events = ["pointermove", "pointerdown", "pointerup", "wheel", "keydown", "resize", "transitionrun", "animationstart"] as const;
  events.forEach((e) => window.addEventListener(e, w, { passive: true, capture: true }));
  return () => {
    clearInterval(t);
    events.forEach((e) => window.removeEventListener(e, w, { capture: true }));
  };
}
export function setPainter(p: typeof painter) {
  painter = p;
  wake();
}
/** Live glass: frames of the real desktop, one per surface. */
export async function setLive(on: boolean, tone: ((t: string) => void) | null = null) {
  live = on;
  onTone = tone;
  lastLive = "";
  await native.liveGlass(on, (buf) => {
    if (!(buf instanceof ArrayBuffer) || buf.byteLength < 12) return;
    const [id, w, h] = new Uint32Array(buf, 0, 3);
    const c = surfaces.get(id)?.canvas;
    if (!c || w * h * 4 !== buf.byteLength - 12) return;
    if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
    const px = new Uint8ClampedArray(buf, 12);
    c.getContext("2d")?.putImageData(new ImageData(px, w, h), 0, 0);
    // The dock's ink follows what is really behind it, a few times a second.
    if (onTone && performance.now() - toneAt > 300 && c.closest(".dock__pill")) {
      toneAt = performance.now();
      const s = [0, 0, 0];
      let n = 0;
      for (let i = 0; i < px.length; i += 148, n++) for (let k = 0; k < 3; k++) s[k] += px[i + k];
      onTone("#" + s.map((v) => Math.round(v / n / 8) * 8).map((v) => Math.min(255, v).toString(16).padStart(2, "0")).join(""));
    }
  });
  wake();
}
