/** Theme engine: turns a Theme into the CSS custom properties every surface uses. */
import type { CSSProperties } from "react";
import { accentFrom, alpha, mix, onColor } from "./color";
import type { Appearance, DockConfig, GlassMaterial, Gradient, Theme } from "./config";

type Vars = Record<`--${string}`, string>;
export const activeTheme = (a: Appearance, systemDark: boolean): Theme => (a.mode === "dark" || (a.mode === "auto" && systemDark) ? a.dark : a.light);
/** The active theme, with its accent taken from the wallpaper when asked to. */
export function shownTheme(a: Appearance, systemDark: boolean, palette: string[]): Theme {
  const t = activeTheme(a, systemDark);
  const accent = a.autoAccent ? accentFrom(palette, t.mode) : null;
  return accent ? { ...t, accent } : t;
}
export const gradientCss = (g: Gradient, a = 1) => `linear-gradient(${g.angle}deg, ${alpha(g.from, a)}, ${alpha(g.to, a)})`;

export function materialVars(g: GlassMaterial, tint: string, border: string, highlight: string, mode: "light" | "dark", grad?: Gradient): Vars {
  const a = 1 - g.transparency;
  const dark = mode === "dark";
  return {
    "--g-fill": grad?.on ? gradientCss(grad, Math.max(a, 0.04)) : `linear-gradient(${alpha(tint, a)}, ${alpha(tint, a * 0.9)})`,
    "--g-solid": tint,
    "--g-alpha": String(a),
    "--g-border": alpha(border, g.border * (dark ? 0.72 : 0.95)),
    "--g-border-soft": alpha(border, g.border * (dark ? 0.17 : 0.28)),
    "--g-high": alpha(highlight, g.highlight * (dark ? 0.55 : 0.85)),
    "--g-sheen": alpha(highlight, g.reflection * (dark ? 0.2 : 0.5)),
    "--g-sheen-soft": alpha(highlight, g.reflection * (dark ? 0.06 : 0.16)),
    "--g-iris": String(g.reflection * (dark ? 0.5 : 0.65)),
    "--g-shadow": `0 ${2 + g.shadow * 6}px ${6 + g.shadow * 14}px rgb(8 8 20 / ${(g.shadow * 0.2).toFixed(3)}), 0 ${8 + g.shadow * 26}px ${20 + g.shadow * 56}px rgb(8 8 20 / ${(g.shadow * (dark ? 0.55 : 0.34)).toFixed(3)})`,
  };
}
export function themeVars(t: Theme): Vars {
  const dark = t.mode === "dark";
  return {
    ...materialVars(t.glass, t.tint, t.border, t.highlight, t.mode, t.gradient),
    "--accent": t.accent,
    "--on-accent": onColor(t.accent),
    "--accent-soft": alpha(t.accent, dark ? 0.26 : 0.18),
    "--accent-text": mix(t.accent, t.text, dark ? 0.15 : 0.3),
    "--bg": t.background,
    "--text": t.text,
    "--text-2": alpha(t.text, 0.72),
    "--text-3": alpha(t.text, 0.54),
    "--icon": t.icon,
    "--line": alpha(t.text, dark ? 0.12 : 0.1),
    "--fill-1": alpha(t.text, dark ? 0.09 : 0.055),
    "--fill-2": alpha(t.text, dark ? 0.15 : 0.1),
    "--fill-3": alpha(t.text, dark ? 0.24 : 0.17),
    // Work surfaces keep a readable base no matter how clear the glass is.
    "--pane": alpha(mix(t.background, t.tint, 0.4), dark ? 0.6 : 0.62),
    "--pop": alpha(mix(t.background, t.tint, 0.5), dark ? 0.8 : 0.78),
    "--scheme": t.mode,
  };
}
export const dockVars = (d: DockConfig, t: Theme): Vars => (d.ownGlass ? materialVars(d.glass, d.color, t.border, t.highlight, t.mode, d.gradient) : {});
export const css = (v: Vars) => v as CSSProperties;
