import { Check } from "lucide-react";
import { IconTile } from "@/components/AppIcon";
import { ColorField, Group, Row, Segmented } from "@/components/controls";
import type { IconStyle } from "@/core/config";
import { ICON_COLORS, PRESETS, SHAPES, tinted } from "@/core/iconStyle";

type Art = { image: string | null; mask: string | null; glyph?: string | null };
const LOOKS = [{ id: "original", name: "Default" }, { id: "dark", name: "Dark" }, { id: "clear", name: "Transparent" }, { id: "tinted", name: "Tinted" }] as const;
/** One-click icon looks: colour, style and shape. */
export function QuickLook({ style: s, art, onChange }: { style: IconStyle; art: Art; onChange: (s: IconStyle) => void }) {
  // Changing the look keeps the shape the user picked.
  const keep = (next: IconStyle) => onChange({ ...next, radius: s.radius });
  const one = s.preset === "tinted" ? s.tint : null;
  const shape = SHAPES.find((x) => x.set.radius === s.radius)?.id ?? ("" as never);
  return (
    <Group title="Quick look">
      <Row label="Color">
        <div className="swatches" role="radiogroup" aria-label="Icon color">
          <button type="button" role="radio" aria-checked={!one} aria-label="Original colors" title="Original colors" className="swatches__all" onClick={() => keep(PRESETS.original.style)}>{!one && <Check size={13} />}</button>
          {ICON_COLORS.map((c) => <button type="button" key={c.value} role="radio" aria-checked={one === c.value} aria-label={c.name} title={c.name} style={{ background: c.value }} onClick={() => keep(tinted(c.value))}>{one === c.value && <Check size={13} />}</button>)}
          <ColorField label="Custom icon color" value={one ?? "#3a78f2"} onChange={(c) => keep(tinted(c))} />
        </div>
      </Row>
      <div className="looks" role="radiogroup" aria-label="Icon look">
        {LOOKS.map((l) => { const st = { ...(l.id === "tinted" ? tinted(one ?? "#3a78f2") : PRESETS[l.id].style), radius: s.radius }; return <button type="button" key={l.id} role="radio" aria-checked={s.preset === l.id} onClick={() => onChange(st)}><IconTile size={44} style={st} {...art} /><span>{l.name}</span></button>; })}
      </div>
      <Row label="Shape"><Segmented label="Icon shape" value={shape} options={SHAPES.map((x) => ({ id: x.id, name: x.name }))} onChange={(id) => onChange({ ...s, ...SHAPES.find((x) => x.id === id)!.set, bg: s.bg })} /></Row>
    </Group>
  );
}
