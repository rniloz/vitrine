import { Group, px, pct, Row, Segmented, Select, Slider, Toggle } from "@/components/controls";
import { type Appearance, type BarConfig, FONT_STACKS, FONTS } from "@/core/config";
import { editDraft } from "@/core/store";

export function InterfacePage({ a }: { a: Appearance }) {
  const set = (p: Partial<Appearance>) => editDraft("appearance", p);
  return (
    <>
      <Group title="Windows">
        <Row label="Window buttons"><Segmented label="Window buttons" value={a.buttons} options={[{ id: "right", name: "Right" }, { id: "left", name: "Left, colored" }]} onChange={(buttons) => set({ buttons })} /></Row>
        <Row label="Corner radius"><Slider label="Window corner radius" value={a.winRadius} min={0} max={40} step={1} format={px} onChange={(winRadius) => set({ winRadius })} /></Row>
      </Group>
      <Group title="Text">
        <Row label="Font"><Select label="Font" value={a.font} options={FONTS.map((id) => ({ id, name: FONT_STACKS[id].name }))} onChange={(font) => set({ font })} /></Row>
        <Row label="Text size"><Slider label="Text size" value={a.textSize} min={0.85} max={1.25} step={0.05} format={pct} onChange={(textSize) => set({ textSize })} /></Row>
      </Group>
      <Group title="Motion"><Row label="Animation"><Segmented label="Animation" value={a.motion} options={[{ id: "system", name: "Follow Windows" }, { id: "full", name: "Full" }, { id: "reduced", name: "Reduced" }]} onChange={(motion) => set({ motion })} /></Row></Group>
    </>
  );
}
export function BarPage({ b }: { b: BarConfig }) {
  const set = (p: Partial<BarConfig>) => editDraft("bar", p);
  const t = (k: "reserve" | "showApp" | "showMedia" | "showNetwork" | "showVolume" | "showBattery" | "showSearch" | "showControl" | "showClock" | "seconds" | "weekday" | "date", label: string, hint?: string) => <Row key={k} label={label} hint={hint}><Toggle label={label} on={b[k]} onChange={(v) => set({ [k]: v })} /></Row>;
  return (
    <>
      <Group title="Menu bar">
        <Row label="Show the menu bar" hint="A thin bar along the top of the screen"><Toggle label="Show the menu bar" on={b.on} onChange={(on) => set({ on })} /></Row>
        {b.on && <>
          <Row label="Style"><Segmented label="Menu bar style" value={b.look} options={[{ id: "clear", name: "Clear" }, { id: "glass", name: "Glass" }, { id: "floating", name: "Floating" }]} onChange={(look) => set({ look })} /></Row>
          <Row label="Height"><Slider label="Menu bar height" value={b.height} min={24} max={44} step={1} format={px} onChange={(height) => set({ height })} /></Row>
          {t("reserve", "Keep space free for the bar", "Maximized apps start below it")}
        </>}
      </Group>
      {b.on && <Group title="Show in the bar">{t("showApp", "Current app")}{t("showMedia", "Now playing")}{t("showNetwork", "Wi-Fi and Bluetooth")}{t("showVolume", "Volume")}{t("showBattery", "Battery")}{t("showSearch", "Search")}{t("showControl", "Control Center")}{t("showClock", "Clock")}</Group>}
      <Group title="Clock">
        <Row label="Hours"><Segmented label="Hours" value={b.hours} options={[{ id: "system", name: "Follow Windows" }, { id: "12", name: "12-hour" }, { id: "24", name: "24-hour" }]} onChange={(hours) => set({ hours })} /></Row>
        {t("seconds", "Seconds")}{t("weekday", "Day of the week")}{t("date", "Date")}
      </Group>
    </>
  );
}
