import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, ColorField, GradientField, Group, IconButton, pct, px, Row, Segmented, Slider, TextField, Toggle } from "@/components/controls";
import { attempt } from "@/core/actions";
import { accentFrom, contrast, mix } from "@/core/color";
import { type Appearance, type DockConfig, EDGES, type GlassMaterial, type Theme, THEMES } from "@/core/config";
import { native } from "@/core/native";
import { toast, useRt } from "@/core/runtime";
import { editDraft, update, useConfig } from "@/core/store";
import { css, themeVars } from "@/core/theme";

type P = { a: Appearance; theme: Theme };
const patch = (t: Theme, p: Partial<Theme>) => editDraft("appearance", (a) => ({ [t.mode]: { ...a[t.mode], ...p } }));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function ThemeCard({ t, on, pick, remove }: { t: Theme; on: boolean; pick: () => void; remove?: () => void }) {
  return (
    <div className="themecard" data-on={on || undefined}>
      <button type="button" aria-pressed={on} aria-label={`${t.name}, ${t.mode}`} onClick={pick} style={css(themeVars(t))}><span className="themecard__glass"><i /><i /><i /></span></button>
      <div>{remove ? <TextField aria-label="Theme name" value={t.name} maxLength={60} onCommit={(name) => {
        const f = (l: Theme[]) => l.map((x) => (x.id === t.id ? { ...x, name: name.trim() || x.name } : x));
        update("appearance", (a) => ({ custom: f(a.custom) }));
        editDraft("appearance", (a) => ({ custom: f(a.custom) }));
      }} /> : <span>{t.name}</span>}{remove && <IconButton label={`Delete ${t.name}`} onClick={remove}><Trash2 size={14} /></IconButton>}</div>
    </div>
  );
}
export function ThemePage({ a, theme }: P) {
  const choose = (t: Theme) => editDraft("appearance", (x) => ({ [t.mode]: t, mode: x.mode === "auto" ? ("auto" as const) : t.mode }));
  const pickTheme = (t: Theme) => {
    choose(t);
    if (a.mode === "auto" && t.mode !== theme.mode) {
      editDraft("appearance", { mode: t.mode });
      toast(`Switched from Automatic to ${t.mode}, so you can see this theme.`);
    }
  };
  const same = (t: Theme) => theme.id === t.id;
  return (
    <>
      <Row label="Appearance" hint={a.mode === "auto" ? "Follows Windows" : undefined}><Segmented label="Appearance" value={a.mode} options={[{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }, { id: "auto", name: "Automatic" }]} onChange={(mode) => editDraft("appearance", { mode })} /></Row>
      {a.custom.length > 0 && <Group title="Your themes"><div className="themes">{a.custom.map((t) => <ThemeCard key={t.id} t={t} on={same(t)} pick={() => pickTheme(t)} remove={() => {
        update("appearance", (x) => ({ custom: x.custom.filter((c) => c.id !== t.id) }));
        editDraft("appearance", (x) => ({ custom: x.custom.filter((c) => c.id !== t.id) }));
      }} />)}</div></Group>}
      <Group title="Light"><div className="themes">{THEMES.filter((t) => t.mode === "light").map((t) => <ThemeCard key={t.id} t={t} on={same(t)} pick={() => pickTheme(t)} />)}</div></Group>
      <Group title="Dark"><div className="themes">{THEMES.filter((t) => t.mode === "dark").map((t) => <ThemeCard key={t.id} t={t} on={same(t)} pick={() => pickTheme(t)} />)}</div></Group>
      <Group title="Behavior">
        <Row label="Blur what's behind" hint="Blurs apps and videos behind the glass as they move. Uses more power. Off: the glass shows your wallpaper."><Toggle label="Blur what's behind" on={a.blurBehind} onChange={(blurBehind) => editDraft("appearance", { blurBehind })} /></Row>
      </Group>
    </>
  );
}
export function ColorPage({ a, theme: t }: P) {
  const auto = a.autoAccent;
  const w = useConfig((s) => s.draft!.wallpaper);
  const [pal, setPal] = useState<string[]>([]);
  const ratio = contrast(t.text, mix(t.background, t.tint, 0.4));
  const field = (k: "accent" | "background" | "tint" | "border" | "icon" | "text" | "highlight", label: string, hint?: string) => <Row label={label} hint={hint}><ColorField label={label} value={t[k]} onChange={(v) => patch(t, { [k]: v })} /></Row>;
  return (
    <>
      <p className="lead">Editing the {t.mode} theme.</p>
      <Group title="From your wallpaper" aside={<Button onClick={() => void attempt(native.palette(w.source === "image" ? w.asset : null)).then((p) => {
        if (!p) return;
        setPal(p);
        const accent = accentFrom(p, t.mode);
        if (accent) patch(t, { accent });
      })}>Match wallpaper</Button>}>
        {pal.length > 0 ? <div className="palette">{pal.map((c) => <button type="button" key={c} aria-label={`Use ${c} as accent`} title={c} style={{ background: c }} onClick={() => patch(t, { accent: c })} />)}</div> : <p className="hint">Picks an accent color out of the wallpaper.</p>}
      </Group>
      <Group title="Colors">
        <Row label="Accent follows the wallpaper" hint="Updates by itself when the wallpaper changes"><Toggle label="Accent follows the wallpaper" on={auto} onChange={(autoAccent) => editDraft("appearance", { autoAccent })} /></Row>
        {!auto && field("accent", "Accent")}{field("text", "Text", ratio < 4.5 ? `Low contrast (${ratio.toFixed(1)}:1) against the background color` : undefined)}{field("icon", "Interface icons")}{field("background", "Background")}{field("tint", "Glass tint")}{field("border", "Border")}{field("highlight", "Highlights")}
      </Group>
      <Group title="Gradient"><GradientField label="Tint the glass with a gradient" value={t.gradient} onChange={(gradient) => patch(t, { gradient })} /></Group>
    </>
  );
}
const GLASS: { k: keyof GlassMaterial; name: string; max?: number; f?: (v: number) => string; step?: number }[] = [
  { k: "transparency", name: "Transparency" }, { k: "blur", name: "Blur", max: 60, f: px, step: 1 }, { k: "refraction", name: "Edge refraction" }, { k: "saturation", name: "Saturation", max: 3 },
  { k: "reflection", name: "Reflection" }, { k: "border", name: "Border brightness" }, { k: "highlight", name: "Highlight" }, { k: "shadow", name: "Shadow" },
];
const GlassControls = ({ g, set }: { g: GlassMaterial; set: (g: Partial<GlassMaterial>) => void }) => GLASS.map((c) => <Row key={c.k} label={c.name}><Slider label={c.name} value={g[c.k]} max={c.max ?? 1} step={c.step ?? 0.01} format={c.f ?? pct} onChange={(v) => set({ [c.k]: v })} /></Row>);
export function GlassPage({ theme: t }: P) {
  return (
    <>
      <p className="lead">Every window, panel and menu shares this material. Editing the {t.mode} theme.</p>
      <Group title="Material"><GlassControls g={t.glass} set={(g) => patch(t, { glass: { ...t.glass, ...g } })} /><Row label="Tint"><ColorField label="Glass tint" value={t.tint} onChange={(tint) => patch(t, { tint })} /></Row></Group>
    </>
  );
}
export function DockPage({ d }: { d: DockConfig }) {
  const set = (p: Partial<DockConfig>) => editDraft("dock", p);
  const s = (k: "scale" | "iconSize" | "spacing" | "padding" | "length" | "radius" | "margin" | "magnify", label: string, min: number, max: number, step: number, f = px, hint?: string) => <Row label={label} hint={hint}><Slider label={label} value={d[k]} min={min} max={max} step={step} format={f} onChange={(v) => set({ [k]: v })} /></Row>;
  const t = (k: "autoHide" | "indicators" | "hoverPreview" | "labels" | "reserve" | "showStart" | "showLibrary" | "showSearch" | "showControl" | "showBin" | "showClock", label: string, hint?: string) => <Row label={label} hint={hint}><Toggle label={label} on={d[k]} onChange={(v) => set({ [k]: v })} /></Row>;
  const hasMonitor = !!useRt((r) => r.metrics);
  return (
    <>
      <Group title="Position">
        <Row label="Screen edge"><Segmented label="Screen edge" value={d.edge} options={EDGES.map((id) => ({ id, name: cap(id) }))} onChange={(edge) => set({ edge })} /></Row>
        <Row label="Alignment"><Segmented label="Alignment" value={d.align} options={[{ id: "start", name: "Start" }, { id: "center", name: "Center" }, { id: "end", name: "End" }]} onChange={(align) => set({ align })} /></Row>
        {s("margin", "Distance from edge", 0, 60, 1)}
      </Group>
      <Group title="Size">
        {s("scale", "Dock size", 0.6, 1.6, 0.05, pct)}{s("iconSize", "Icon size", 24, 88, 1)}{s("spacing", "Icon spacing", 0, 32, 1)}{s("padding", "Thickness", 2, 32, 1)}{s("length", "Minimum length", 0, 100, 1, (v) => `${v}%`)}{s("radius", "Corner radius", 0, 60, 1)}{s("magnify", "Magnification", 1, 2.4, 0.05, (v) => `${v.toFixed(2)}×`)}
      </Group>
      <Group title="Behavior">
        <Row label="Apps in the dock" hint="Auto shows all that fit. The rest opens from the ... button"><Slider label="Apps in the dock" value={d.maxApps} min={0} max={30} step={1} format={(v) => (v ? `Up to ${v}` : "Auto")} onChange={(maxApps) => set({ maxApps })} /></Row>
        {t("autoHide", "Hide automatically")}{hasMonitor && t("reserve", "Keep space free for the dock", "Maximized apps stop at the dock's edge")}{t("indicators", "Mark running apps")}{d.indicators && <Row label="Mark style"><Segmented label="Mark style" value={d.indicatorStyle} options={[{ id: "dot", name: "Dots" }, { id: "bar", name: "Bar" }, { id: "glow", name: "Glow" }]} onChange={(indicatorStyle) => set({ indicatorStyle })} /></Row>}
        <Row label="When an app opens"><Segmented label="When an app opens" value={d.launchEffect} options={[{ id: "bounce", name: "Bounce" }, { id: "pulse", name: "Pulse" }, { id: "none", name: "Nothing" }]} onChange={(launchEffect) => set({ launchEffect })} /></Row>
        {t("hoverPreview", "Show windows on hover", "Rest on a running app to see its windows")}{t("labels", "Show names on hover")}
      </Group>
      <Group title="Buttons">{t("showStart", "Start")}{t("showLibrary", "App Library")}{t("showSearch", "Search")}{t("showControl", "Control Center")}{t("showBin", "Recycle Bin")}{t("showClock", "Clock")}</Group>
      <Group title="Material">
        <Row label="Own glass" hint="Off: uses the theme's glass"><Toggle label="Own glass" on={d.ownGlass} onChange={(ownGlass) => set({ ownGlass })} /></Row>
        {d.ownGlass && <><Row label="Background color"><ColorField label="Dock background color" value={d.color} onChange={(color) => set({ color })} /></Row><GradientField label="Gradient" value={d.gradient} onChange={(gradient) => set({ gradient })} /><GlassControls g={d.glass} set={(g) => set({ glass: { ...d.glass, ...g } })} /></>}
      </Group>
    </>
  );
}
