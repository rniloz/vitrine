import type { IconOverride, IconPreset, IconStyle, IconStylePatch } from "./config";
import { iconStyle } from "./config";

const base = iconStyle(undefined);
/** What each preset sets. Choosing one replaces the style; edits make it "custom". */
export const PRESETS: Record<Exclude<IconPreset, "custom">, { name: string; style: IconStyle }> = {
  original: { name: "Original", style: base },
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
