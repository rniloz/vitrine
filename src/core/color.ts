export type RGB = [number, number, number];
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const hexToRgb = (h: string): RGB => {
  const n = parseInt(h.slice(1, 7), 16) || 0;
  return [n >> 16, (n >> 8) & 255, n & 255];
};
export const rgbToHex = (c: RGB) => "#" + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
/** Accepts "#abc", "aabbcc", "rgb(1, 2, 3)" and "1 2 3". */
export function parseColor(s: string): string | null {
  const t = s.trim().toLowerCase();
  const h = t.replace(/^#/, "");
  if (/^[0-9a-f]{6}$/.test(h)) return "#" + h;
  if (/^[0-9a-f]{3}$/.test(h)) return "#" + [...h].map((c) => c + c).join("");
  const n = t.match(/^(?:rgb\()?\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*\)?$/);
  if (n) {
    const c = n.slice(1, 4).map(Number) as RGB;
    if (c.every((v) => v <= 255)) return rgbToHex(c);
  }
  return null;
}
export const alpha = (hex: string, a: number) => `rgb(${hexToRgb(hex).join(" ")} / ${+clamp(a).toFixed(3)})`;
export const mix = (a: string, b: string, t: number) => {
  const [x, y] = [hexToRgb(a), hexToRgb(b)];
  return rgbToHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
};
const lin = (v: number) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
export const luminance = (h: string) => {
  const [r, g, b] = hexToRgb(h).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** Black or white, whichever reads better on `bg`. */
export const onColor = (bg: string) => (contrast(bg, "#ffffff") >= 3 ? "#ffffff" : "#17161b");
export function rgbToHsv([r, g, b]: RGB): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z), d = max - Math.min(x, y, z);
  const h = d === 0 ? 0 : max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, max ? d / max : 0, max];
}
export function hsvToRgb(h: number, s: number, v: number): RGB {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return [f(5), f(3), f(1)];
}
/** Picks an accent from extracted colours: vivid, and legible in the mode. */
export function accentFrom(palette: string[], mode: "light" | "dark"): string | null {
  const scored = palette.map((c) => {
    const [, s, v] = rgbToHsv(hexToRgb(c));
    return { c, k: s * (0.4 + v) };
  }).sort((a, b) => b.k - a.k);
  if (!scored.length) return null;
  const [h, s, v] = rgbToHsv(hexToRgb(scored[0].c));
  return rgbToHex(hsvToRgb(h, clamp(Math.max(s, 0.45), 0, 0.85), mode === "dark" ? Math.max(v, 0.85) : clamp(v, 0.45, 0.72)));
}
