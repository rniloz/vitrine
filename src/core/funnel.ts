/** The minimize effect: the window is poured into a point below it. */
import { clamp } from "./color";

const ROWS = 14, FRAMES = 12;
const ease = (t: number) => t * t * (3 - 2 * t);
export interface Funnel { clipPath: string[]; y: number[]; opacity: number[] }
/**
 * Keyframes for a window of `w` by `h`. The target is measured from the
 * window's top left corner. First the sides bend towards the target, then the
 * window slides down between them.
 */
export function funnel(w: number, h: number, tx: number, ty: number): Funnel {
  const out: Funnel = { clipPath: [], y: [], opacity: [] };
  const depth = Math.max(ty, h * 0.4), half = 26;
  for (let f = 0; f <= FRAMES; f++) {
    const p = f / FRAMES, bend = ease(clamp(p / 0.5, 0, 1)), slide = ease(clamp((p - 0.22) / 0.78, 0, 1)) * depth;
    const side = (y: number, from: number, to: number) => from + (to - from) * bend * ease(clamp(y / depth, 0, 1));
    const l: string[] = [], r: string[] = [];
    for (let i = 0; i <= ROWS; i++) {
      // Rows below the target have already gone in.
      const local = Math.min((i / ROWS) * h, Math.max(0, depth - slide)), y = local + slide;
      l.push(`${side(y, 0, tx - half).toFixed(1)}px ${local.toFixed(1)}px`);
      r.unshift(`${side(y, w, tx + half).toFixed(1)}px ${local.toFixed(1)}px`);
    }
    out.clipPath.push(`polygon(${[...l, ...r].join(", ")})`);
    out.y.push(slide);
    out.opacity.push(p > 0.9 ? 1 - (p - 0.9) * 10 : 1);
  }
  return out;
}
export const reversed = (f: Funnel): Funnel => ({ clipPath: [...f.clipPath].reverse(), y: [...f.y].reverse(), opacity: [...f.opacity].reverse() });