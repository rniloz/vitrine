import { CalendarDays, Clock, CloudSun, Copy, Cpu, Music, StickyNote, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, ColorField, Group, IconButton, pct, Row, Segmented, Select, Slider, TextField, Toggle } from "@/components/controls";
import { attempt } from "@/core/actions";
import { type Widget, WIDGET_FONTS, WIDGET_KINDS, WIDGET_STYLES, type WidgetKind } from "@/core/config";
import { useRt } from "@/core/runtime";
import { update, useSection } from "@/core/store";
import { addWidget, editWidget, findPlaces, MAX_WIDGETS, type Place, removeWidget, WIDGET_NAMES } from "@/core/widgets";

const ICONS: Record<WidgetKind, typeof Clock> = { clock: Clock, music: Music, calendar: CalendarDays, weather: CloudSun, pc: Cpu, note: StickyNote };
const XS = [0.04, 0.5, 0.96], YS = [0.1, 0.45, 0.86];
const PLACES = ["Top left", "Top", "Top right", "Left", "Center", "Right", "Bottom left", "Bottom", "Bottom right"];

function City({ w }: { w: Widget }) {
  const [found, setFound] = useState<Place[] | null>(null);
  return (
    <>
      <Row label="City" hint="Its position, rounded to about a kilometre, goes to Open-Meteo.com, which provides the weather. Nothing is sent without this widget.">
        <TextField aria-label="City" value={w.text} placeholder="Type a city" onCommit={(t) => { if (t.trim().length > 1 && t !== w.text) void attempt(findPlaces(t)).then((l) => l && setFound(l)); }} />
      </Row>
      {found && (found.length ? <div className="chips" role="group" aria-label="Cities found">{found.map((p) => <Button key={`${p.lat},${p.lon}`} onClick={() => { editWidget(w.id, { text: p.name, lat: p.lat, lon: p.lon }); setFound(null); }}>{p.name}</Button>)}</div> : <p className="lead">No city with that name.</p>)}
    </>
  );
}
function Editor({ w }: { w: Widget }) {
  const set = (p: Partial<Widget>) => editWidget(w.id, p);
  const styles = WIDGET_STYLES[w.kind], dated = w.kind === "clock" || w.kind === "calendar";
  return (
    <Group title={`Edit ${WIDGET_NAMES[w.kind].toLowerCase().replace("pc", "PC")}`} aside={<><IconButton label="Duplicate widget" onClick={() => addWidget(w.kind, { ...w, id: undefined, x: Math.min(1, w.x + 0.03), y: Math.min(1, w.y + 0.03) })}><Copy size={15} /></IconButton><IconButton label="Delete widget" onClick={() => removeWidget(w.id)}><Trash2 size={15} /></IconButton></>}>
      {styles.length > 1 && <Row label="Style"><Segmented label="Widget style" value={w.style} options={styles} onChange={(style) => set({ style })} /></Row>}
      {w.kind === "weather" && <City key={w.id} w={w} />}
      {w.kind === "note" && <Row label="Text" stack><textarea key={w.id} className="field notefield" aria-label="Note text" maxLength={500} rows={4} defaultValue={w.text} onChange={(e) => set({ text: e.target.value })} /></Row>}
      {w.kind === "clock" && w.style !== "analog" && w.style !== "stack" && <Row label="Seconds"><Toggle label="Show seconds" on={w.seconds} onChange={(seconds) => set({ seconds })} /></Row>}
      {dated && <Row label="Language"><Segmented label="Widget language" value={w.lang} options={[{ id: "system", name: "Like Windows" }, { id: "en", name: "English" }]} onChange={(lang) => set({ lang })} /></Row>}
      <Row label="Place" hint="Or drag the widget on your desktop"><div className="ninth" role="group" aria-label="Place">{PLACES.map((name, i) => { const x = XS[i % 3], y = YS[Math.floor(i / 3)]; return <button type="button" key={name} aria-label={name} title={name} aria-pressed={w.x === x && w.y === y} onClick={() => set({ x, y })} />; })}</div></Row>
      <Row label="Size"><Slider label="Widget size" value={w.scale} min={0.5} max={3} step={0.05} format={pct} onChange={(scale) => set({ scale })} /></Row>
      <Row label="Color"><ColorField label="Widget color" value={w.color} onChange={(color) => set({ color })} /></Row>
      <Row label="Opacity"><Slider label="Widget opacity" value={w.opacity} min={0.2} max={1} step={0.05} format={pct} onChange={(opacity) => set({ opacity })} /></Row>
      <Row label="Font"><Select label="Widget font" value={w.font} options={WIDGET_FONTS} onChange={(font) => set({ font })} /></Row>
      <Row label="Background"><Segmented label="Widget background" value={w.panel} options={[{ id: "none", name: "None" }, { id: "dark", name: "Dark" }, { id: "light", name: "Light" }]} onChange={(panel) => set({ panel })} /></Row>
      <Row label="Shadow" hint="Keeps text readable on a busy picture"><Toggle label="Widget shadow" on={w.shadow} onChange={(shadow) => set({ shadow })} /></Row>
    </Group>
  );
}
export function WidgetsPage() {
  const c = useSection("widgets"), wanted = useRt((s) => s.widget);
  const [sel, setSel] = useState<string | null>(wanted);
  useEffect(() => { if (wanted) { setSel(wanted); useRt.setState({ widget: null }); } }, [wanted]);
  const w = c.list.find((x) => x.id === sel) ?? c.list[c.list.length - 1];
  return (
    <>
      <p className="lead">Widgets sit on your wallpaper, behind your windows. Drag them on the desktop to move them, or right-click one to edit it.</p>
      <Group title="Add a widget">
        <div className="kinds">{WIDGET_KINDS.map((k) => { const I = ICONS[k]; return <button type="button" key={k} disabled={c.list.length >= MAX_WIDGETS} onClick={() => setSel(addWidget(k) ?? sel)}><I size={22} strokeWidth={1.7} />{WIDGET_NAMES[k]}</button>; })}</div>
      </Group>
      {!!c.list.length && <Group title="On your wallpaper">
        <Row label="Show widgets"><Toggle label="Show widgets" on={c.on} onChange={(on) => update("widgets", { on })} /></Row>
        <div className="chips" role="radiogroup" aria-label="Your widgets">{c.list.map((x) => { const I = ICONS[x.kind]; return <button type="button" role="radio" key={x.id} className="chip" aria-checked={x.id === w?.id} onClick={() => setSel(x.id)}><I size={15} />{WIDGET_NAMES[x.kind]}</button>; })}</div>
      </Group>}
      {w && <Editor key={w.id} w={w} />}
    </>
  );
}
