import { ColorField, Group, Row, Segmented, Slider, Toggle, deg, pct } from "@/components/controls";
import { IconTile } from "@/components/AppIcon";
import type { IconStyle } from "@/core/config";
import { QuickLook } from "./QuickLook";
import { PRESETS } from "@/core/iconStyle";

/** Already offered above the grid. */
const IN_QUICK = ["original", "dark", "clear", "tinted"];
type Art = { image: string | null; mask: string | null; glyph?: string | null };
/** All icon style controls; used for one app and for the global style. */
export function StyleEditor({ style: s, art, onChange }: { style: IconStyle; art: Art; onChange: (s: IconStyle) => void }) {
  const set = (p: Partial<IconStyle>) => onChange({ ...s, ...p, preset: "custom" });
  return (
    <>
      <QuickLook style={s} art={art} onChange={onChange} />
      <div className="presets" role="radiogroup" aria-label="More icon styles">
        {Object.entries(PRESETS).filter(([id]) => !IN_QUICK.includes(id)).map(([id, p]) => (
          <button type="button" key={id} role="radio" aria-checked={s.preset === id} onClick={() => onChange(p.style)}><IconTile size={46} style={p.style} {...art} /><span>{p.name}</span></button>
        ))}
        <button type="button" role="radio" aria-checked={s.preset === "custom"} onClick={() => set({})}><IconTile size={46} style={s} {...art} /><span>Custom</span></button>
      </div>
      <Group title="Logo">
        <Row label="Artwork"><Segmented label="Artwork" value={s.render} options={[{ id: "image", name: "Full color" }, { id: "glyph", name: "Recolored" }]} onChange={(render) => set({ render })} /></Row>
        {(s.render === "glyph" || art.glyph) && <Row label="Use each app's own color"><Toggle label="Use each app's own color" on={s.logoAuto} onChange={(logoAuto) => set({ logoAuto })} /></Row>}
        {(s.render === "glyph" || art.glyph) && !s.logoAuto && <Row label="Logo color"><ColorField label="Logo color" value={s.logo} onChange={(logo) => set({ logo })} /></Row>}
        <Row label="Size"><Slider label="Logo size" value={s.size} min={0.3} max={1.3} step={0.01} onChange={(size) => set({ size })} /></Row>
        <Row label="Monochrome"><Toggle label="Monochrome" on={s.mono} onChange={(mono) => set({ mono })} /></Row>
        {s.render === "image" && !art.glyph && <Row label="Tint"><ColorField label="Tint color" value={s.tint} onChange={(tint) => set({ tint, tintAmount: s.tintAmount || 0.6 })} /><Slider label="Tint strength" value={s.tintAmount} onChange={(tintAmount) => set({ tintAmount })} /></Row>}
      </Group>
      <Group title="Background">
        <Row label="Fill"><Segmented label="Background fill" value={s.bg} options={[{ id: "none", name: "None" }, { id: "solid", name: "Color" }, { id: "gradient", name: "Gradient" }]} onChange={(bg) => set({ bg })} /></Row>
        {s.bg !== "none" && <Row label={s.bg === "gradient" ? "Colors" : "Color"}><ColorField label="Background color" value={s.bgColor} onChange={(bgColor) => set({ bgColor })} />{s.bg === "gradient" && <ColorField label="Second background color" value={s.bgColor2} onChange={(bgColor2) => set({ bgColor2 })} />}</Row>}
        {s.bg === "gradient" && <Row label="Angle"><Slider label="Gradient angle" value={s.bgAngle} min={0} max={360} step={1} format={deg} onChange={(bgAngle) => set({ bgAngle })} /></Row>}
        {s.bg !== "none" && <Row label="Glass transparency"><Slider label="Glass transparency" value={s.glass} onChange={(glass) => set({ glass })} /></Row>}
        <Row label="Corner radius"><Slider label="Corner radius" value={s.radius} min={0} max={50} step={1} format={(v) => pct(v / 50)} onChange={(radius) => set({ radius })} /></Row>
      </Group>
      <Group title="Light and shadow">
        <Row label="Reflection"><Slider label="Reflection" value={s.reflection} onChange={(reflection) => set({ reflection })} /></Row>
        <Row label="Border brightness"><Slider label="Border brightness" value={s.border} onChange={(border) => set({ border })} /></Row>
        <Row label="Shadow"><Slider label="Shadow" value={s.shadow} onChange={(shadow) => set({ shadow })} /></Row>
        <Row label="Glow"><ColorField label="Glow color" value={s.glowColor} onChange={(glowColor) => set({ glowColor, glow: s.glow || 0.6 })} /><Slider label="Glow strength" value={s.glow} onChange={(glow) => set({ glow })} /></Row>
      </Group>
    </>
  );
}
