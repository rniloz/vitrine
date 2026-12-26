import { Group, px, pct, Row, Segmented, Select, Slider, Toggle } from "@/components/controls";
import { type Appearance, type BarConfig, type IslandConfig, type SwitcherConfig, FONT_STACKS, FONTS } from "@/core/config";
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
export function IslandPage({ i }: { i: IslandConfig }) {
  const set = (p: Partial<IslandConfig>) => editDraft("island", p);
  const t = (k: "music" | "volume" | "devices" | "phone" | "calls" | "messages", label: string, hint: string) => <Row label={label} hint={hint}><Toggle label={label} on={i[k]} onChange={(v) => set({ [k]: v })} /></Row>;
  return (
    <>
      <Group title="Dynamic Island">
        <Row label="Show the island" hint="A pill at the top center that grows when something happens"><Toggle label="Show the island" on={i.on} onChange={(on) => set({ on })} /></Row>
        {i.on && <>
          <Row label="Look"><Segmented label="Island look" value={i.look} options={[{ id: "black", name: "Black" }, { id: "glass", name: "Glass" }, { id: "accent", name: "Accent" }]} onChange={(look) => set({ look })} /></Row>
          <Row label="Shape" hint="The notch hangs from the top edge of the screen"><Segmented label="Island shape" value={i.shape} options={[{ id: "pill", name: "Island" }, { id: "notch", name: "Notch" }]} onChange={(shape) => set({ shape })} /></Row>
          <Row label="When nothing happens"><Segmented label="When nothing happens" value={i.idle} options={[{ id: "pill", name: "Small pill" }, { id: "hidden", name: "Hidden" }]} onChange={(idle) => set({ idle })} /></Row>
          <Row label="Show over full-screen apps" hint="Keeps only the island over games and videos. Games in exclusive full screen still cover it; use borderless there."><Toggle label="Show over full-screen apps" on={i.fullscreen} onChange={(fullscreen) => set({ fullscreen })} /></Row>
          <Row label="Opens on"><Segmented label="Opens on" value={i.open} options={[{ id: "hover", name: "Hover" }, { id: "click", name: "Click" }]} onChange={(open) => set({ open })} /></Row>
          <Row label="Size"><Slider label="Island size" value={i.scale} min={0.8} max={1.5} step={0.05} format={pct} onChange={(scale) => set({ scale })} /></Row>
          <Row label="Distance from the top" hint="Used for the island shape when the menu bar is off"><Slider label="Distance from the top" value={i.offset} min={0} max={60} step={1} format={px} onChange={(offset) => set({ offset })} /></Row>
        </>}
      </Group>
      {i.on && <Group title="Show in the island">
        {t("music", "Music", "Cover, title and controls for whatever is playing")}
        {t("volume", "Volume changes", "Also when you use the keys on your keyboard")}
        {t("devices", "Bluetooth devices", "When one connects or disconnects, with its battery if it tells")}
        {t("calls", "Voice chats", "The app that uses your microphone, how long, and a button to mute it")}
        {t("phone", "iPhone", "Picture, name and battery on hover, and a message when it connects or runs low. Pair it in Settings > iPhone.")}
        {t("messages", "Vitrine's messages", "Instead of a notification below the top edge")}
      </Group>}
    </>
  );
}
export function SwitcherPage({ s }: { s: SwitcherConfig }) {
  const set = (p: Partial<SwitcherConfig>) => editDraft("switcher", p);
  return (
    <>
      <p className="lead">Hold Alt and press Tab to try your changes right away. Shift goes back, arrow keys move, Delete closes a window, Esc cancels.</p>
      <Group title="Alt+Tab">
        <Row label="Use Vitrine's switcher" hint="Full-screen apps keep the Windows one"><Toggle label="Use Vitrine's switcher" on={s.on} onChange={(on) => set({ on })} /></Row>
        {s.on && <>
          <Row label="Layout"><Segmented label="Switcher layout" value={s.layout} options={[{ id: "previews", name: "Previews" }, { id: "icons", name: "Icons" }, { id: "list", name: "List" }]} onChange={(layout) => set({ layout })} /></Row>
          <Row label="Position"><Segmented label="Switcher position" value={s.place} options={[{ id: "top", name: "Top" }, { id: "center", name: "Center" }, { id: "bottom", name: "Bottom" }]} onChange={(place) => set({ place })} /></Row>
          <Row label="Size"><Slider label="Switcher size" value={s.scale} min={0.7} max={1.5} step={0.05} format={pct} onChange={(scale) => set({ scale })} /></Row>
          <Row label="Dim the screen"><Slider label="Dim the screen" value={s.dim} max={0.7} step={0.05} format={pct} onChange={(dim) => set({ dim })} /></Row>
          <Row label="Show names"><Toggle label="Show names in the switcher" on={s.titles} onChange={(titles) => set({ titles })} /></Row>
        </>}
      </Group>
      {s.on && <Group title="Windows in the list">
        <Row label="One entry per app" hint="Off: every window gets its own"><Toggle label="One entry per app" on={s.group} onChange={(group) => set({ group })} /></Row>
        <Row label="Include minimized windows"><Toggle label="Include minimized windows" on={s.minimized} onChange={(minimized) => set({ minimized })} /></Row>
      </Group>}
    </>
  );
}
