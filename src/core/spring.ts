/** Critically tunable spring, integrated in fixed sub-steps for stability. */
export interface Spring { x: number; v: number; to: number }
export const spring = (x = 0): Spring => ({ x, v: 0, to: x });
export function step(s: Spring, dt: number, stiffness = 420, damping = 32): boolean {
  let left = Math.min(dt, 0.064);
  while (left > 0) {
    const h = Math.min(left, 1 / 240);
    s.v += (stiffness * (s.to - s.x) - damping * s.v) * h;
    s.x += s.v * h;
    left -= h;
  }
  if (Math.abs(s.to - s.x) < 0.02 && Math.abs(s.v) < 0.5) {
    s.x = s.to;
    s.v = 0;
    return false;
  }
  return true;
}
/** Dock magnification: raised cosine around the pointer. */
export const magnify = (distance: number, reach: number, max: number) =>
  Math.abs(distance) >= reach ? 1 : 1 + (max - 1) * 0.5 * (1 + Math.cos((Math.PI * distance) / reach));
