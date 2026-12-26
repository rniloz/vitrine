import { mix } from "./color";
import type { IconOverride, IconPreset, IconStyle, IconStylePatch } from "./config";
import { iconStyle } from "./config";

const base = iconStyle(undefined);
/** Every icon in shades of one colour. */
export const tinted = (c: string): IconStyle => ({ ...base, preset: "tinted", render: "glyph", bg: "gradient", bgColor: mix(c, "#ffffff", 0.14), bgColor2: mix(c, "#000000", 0.14), tint: c, logo: mix(c, "#ffffff", 0.86), reflection: 0.3, border: 0.5 });
/** What each preset sets. Choosing one replaces the style; edits make it "custom". */
export const PRESETS: Record<Exclude<IconPreset, "custom">, { name: string; style: IconStyle }> = {
  original: { name: "Original", style: base },
  dark: { name: "Dark", style: { ...base, preset: "dark", render: "glyph", bg: "gradient", bgColor: "#34353b", bgColor2: "#17181b", logoAuto: true, reflection: 0.22, border: 0.4 } },
  clear: { name: "Transparent", style: { ...base, preset: "clear", render: "glyph", bg: "solid", bgColor: "#ffffff", glass: 0.8, logo: "#ffffff", reflection: 0.6, border: 0.95, shadow: 0.25 } },
  tinted: { name: "Tinted", style: tinted("#3a78f2") },
  minimal: { name: "Minimal", style: { ...base, preset: "minimal", render: "glyph", bg: "none", logo: "#ffffff", size: 1.1, shadow: 0.5 } },
  monochrome: { name: "Monochrome", style: { ...base, preset: "monochrome", mono: true, reflection: 0.15, border: 0.15 } },
  liquid: { name: "Liquid Glass", style: { ...base, preset: "liquid", render: "glyph", bg: "gradient", bgColor: "#f6f7fb", bgColor2: "#aab3c5", glass: 0.68, logo: "#ffffff", reflection: 0.9, border: 0.95, shadow: 0.5, radius: 28 } },
  neon: { name: "Neon", style: { ...base, preset: "neon", render: "glyph", bg: "solid", bgColor: "#0c0d14", logo: "#5ad1ff", glow: 0.8, glowColor: "#5ad1ff", border: 0.4, reflection: 0.12 } },
  gradient: { name: "Gradient", style: { ...base, preset: "gradient", render: "glyph", bg: "gradient", bgColor: "#ff9a76", bgColor2: "#a0408e", bgAngle: 150, logo: "#ffffff", reflection: 0.3, border: 0.3 } },
  frosted: { name: "Frosted Glass", style: { ...base, preset: "frosted", bg: "solid", bgColor: "#ffffff", glass: 0.45, size: 0.72, reflection: 0.35, border: 0.6, shadow: 0.4 } },
};
/** Individual settings win; everything they leave out follows the global style. */
export const resolveStyle = (global: IconStyle, o?: IconOverride): IconStyle => {
  const p = o?.style;
  if (!p) return global;
  return { ...(p.preset && p.preset !== "custom" ? PRESETS[p.preset].style : global), ...p };
};
/** Smallest patch that reproduces `next` on top of `global`. */
export function diffStyle(global: IconStyle, next: IconStyle): IconStylePatch | null {
  const e = Object.entries(next).filter(([k, v]) => global[k as keyof IconStyle] !== v);
  if (!e.length) return null;
  // A preset would re-resolve to its own base, so pin every value.
  return next.preset !== "custom" ? { ...next } : (Object.fromEntries(e) as IconStylePatch);
}

export const ICON_COLORS = [
  { name: "Blue", value: "#3a78f2" }, { name: "Purple", value: "#8a4fe8" }, { name: "Pink", value: "#e0459b" }, { name: "Red", value: "#e0414f" },
  { name: "Orange", value: "#ee8a3c" }, { name: "Yellow", value: "#d9ac1f" }, { name: "Green", value: "#3fae55" }, { name: "Gray", value: "#85858c" },
];
export const SHAPES = [
  { id: "glass", name: "Glass", set: { radius: 28, reflection: 0.5, border: 0.9 } }, { id: "rounded", name: "Rounded", set: { radius: 26, reflection: 0, border: 0 } },
  { id: "soft", name: "Soft", set: { radius: 38, reflection: 0.15, border: 0.3 } }, { id: "circle", name: "Circle", set: { radius: 50, reflection: 0.15, border: 0.3 } }, { id: "square", name: "Square", set: { radius: 6, reflection: 0, border: 0.2 } },
] as const;
