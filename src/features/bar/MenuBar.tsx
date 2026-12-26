import { Activity, BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Bluetooth, LayoutGrid, Lock, Moon, Palette, Pause, Play, Power, Search, Settings, SlidersHorizontal, Volume1, Volume2, VolumeX, Wifi, WifiOff } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { Glass, useTheme } from "@/components/Glass";
import { appMenu, attempt } from "@/core/actions";
import { windowsOf } from "@/core/apps";
import { toneAt } from "@/core/backdrop";
import { dateText, timeText, useNow } from "@/core/clock";
import { contrast, mix, onColor } from "@/core/color";
import type { BarConfig } from "@/core/config";
import { native, type RunningWindow, type Status } from "@/core/native";
import { openMenu, useRt } from "@/core/runtime";
import { flushAll, useSection } from "@/core/store";
import { openWindow } from "@/core/wm";
import { toggleCalendar } from "./Calendar";

const act = (n: string) => () => void attempt(native.action(n));
const uri = (page: string) => void attempt(native.open(`ms-settings:${page}`));
function vitrineMenu(e: React.MouseEvent) {
  const r = e.currentTarget.getBoundingClientRect();
  openMenu(r.x, r.bottom + 6, [
    { label: "App Library", icon: LayoutGrid, run: () => openWindow("library") }, { label: "Appearance Studio", icon: Palette, run: () => openWindow("studio") }, { label: "Settings", icon: Settings, run: () => openWindow("settings") },
    { label: "", separator: true }, { label: "Task Manager", icon: Activity, run: act("task-manager") }, { label: "Lock", icon: Lock, run: act("lock") }, { label: "Sleep", icon: Moon, run: act("sleep") },
    { label: "", separator: true }, { label: "Quit Vitrine", icon: Power, run: () => void flushAll().then(() => native.quit()) },
  ], "Vitrine");
}
function useBarStatus(b: BarConfig) {
  const [st, setSt] = useState<Partial<Status>>({});
  const parts = useMemo(() => [b.showVolume && "volume", b.showNetwork && "wifi", b.showNetwork && "bluetooth", b.showBattery && "battery", b.showMedia && "mediaInfo"].filter(Boolean) as (keyof Status)[], [b.showVolume, b.showNetwork, b.showBattery, b.showMedia]);
  const read = useRef<() => void>(() => {});
  useEffect(() => {
    if (!parts.length) return;
    read.current = () => void native.status(parts).then((s) => setSt((o) => ({ ...o, ...s }))).catch(() => {});
    read.current();
    const t = setInterval(read.current, 4000);
    return () => clearInterval(t);
  }, [parts]);
  return { st, setSt, refresh: () => read.current() };
}
/** The app in front. Vitrine itself never counts, so the name stays put while its panels are used. */
function useFront(): RunningWindow | null {
  const front = useRt((s) => s.running.find((w) => w.foreground) ?? null);
  const any = useRt((s) => s.running.some((w) => !w.minimized));
  const last = useRef<RunningWindow | null>(null);
  if (front) last.current = front;
  return any ? last.current : null;
}
const stem = (p: string) => p.split("\\").pop()?.replace(/\.exe$/i, "") ?? "";

function Content({ b }: { b: BarConfig }) {
  const apps = useRt((s) => s.apps);
  const front = useFront();
  const app = useMemo(() => (front ? apps.find((a) => windowsOf(a, [front]).length) : undefined), [apps, front]);
  const { st, setSt, refresh } = useBarStatus(b);
  const now = useNow(b.seconds);
  const v = st.volume?.value, bat = st.battery?.value, m = st.mediaInfo?.value;
  const Vol = !v || v.muted || v.level === 0 ? VolumeX : v.level < 0.5 ? Volume1 : Volume2;
  const Bat = !bat ? BatteryFull : bat.charging ? BatteryCharging : bat.percent > 70 ? BatteryFull : bat.percent > 25 ? BatteryMedium : BatteryLow;
  const text = [dateText(now, b), timeText(now, b)].filter(Boolean).join("  ");
  return (
    <>
      <button type="button" className="bar__logo" aria-label="Vitrine menu" onClick={vitrineMenu}><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M5 6.5 12 19l7-12.5" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /><circle cx="12" cy="6.6" r="1.9" fill="currentColor" /></svg></button>
      {b.showApp && <button type="button" className="bar__app" disabled={!app} title={front?.title} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); if (app) appMenu(app, { clientX: r.x, clientY: r.bottom + 6 }); }}>{app?.name ?? (front ? stem(front.exe) : "Desktop")}</button>}
      <span className="bar__gap" />
      {b.showMedia && m && m.title && <button type="button" className="bar__media" title={`${m.title}${m.artist ? `, ${m.artist}` : ""}`} aria-label={`${m.playing ? "Pause" : "Play"} ${m.title}`} onClick={() => void attempt(native.media("toggle")).then(() => setTimeout(refresh, 300))}>{m.playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}<span>{m.title}</span></button>}
      {b.showNetwork && st.bluetooth?.value?.on && <button type="button" aria-label="Bluetooth" title={st.bluetooth.value.devices.join(", ") || "Bluetooth is on"} onClick={() => uri("bluetooth")}><Bluetooth size={15} /></button>}
      {b.showNetwork && st.wifi?.available && <button type="button" aria-label="Wi-Fi" title={st.wifi.value?.ssid ?? (st.wifi.value?.on ? "Wi-Fi is on" : "Wi-Fi is off")} onClick={() => uri("network-wifi")}>{st.wifi.value?.on ? <Wifi size={15} /> : <WifiOff size={15} />}</button>}
      {b.showVolume && v && <button type="button" aria-label={v.muted ? "Unmute" : "Mute"} title={`Volume ${Math.round(v.level * 100)}%. Scroll to change.`}
        onWheel={(e) => { const level = Math.min(1, Math.max(0, v.level + (e.deltaY < 0 ? 0.02 : -0.02))); setSt((o) => ({ ...o, volume: { ...o.volume!, value: { ...v, level, muted: false } } })); void attempt(native.setVolume(level, false)); }}
        onClick={() => { setSt((o) => ({ ...o, volume: { ...o.volume!, value: { ...v, muted: !v.muted } } })); void attempt(native.setVolume(null, !v.muted)); }}><Vol size={16} /></button>}
      {b.showBattery && bat && <button type="button" aria-label={`Battery ${bat.percent}%`} onClick={() => uri("powersleep")}><Bat size={17} /><span>{bat.percent}%</span></button>}
      {b.showSearch && <button type="button" aria-label="Search" title="Search" onClick={() => useRt.setState((s) => ({ search: !s.search, control: false, calendar: null }))}><Search size={15} /></button>}
      {b.showControl && <button type="button" aria-label="Control Center" title="Control Center" onClick={() => useRt.setState((s) => ({ control: !s.control, controlTop: true, search: false, calendar: null }))}><SlidersHorizontal size={15} /></button>}
      {b.showClock && <button type="button" className="bar__clock" aria-label={`${text}, opens calendar`} onClick={(e) => toggleCalendar(e.currentTarget.getBoundingClientRect())}>{text}</button>}
    </>
  );
}
export function MenuBar() {
  const b = useSection("bar");
  const t = useTheme();
  const inset = useRt((s) => s.metrics?.insets.top ?? 0) / useRt((s) => s.metrics?.scale ?? 1);
  useRt((s) => s.tones);
  if (!b.on) return null;
  const tone = toneAt(0, 0, 1, 0.04);
  const under = tone && (b.look === "clear" ? tone : mix(t.tint, tone, t.glass.transparency));
  const ink = under && contrast(under, t.text) < 3.6 ? onColor(under) : t.text;
  const style = { "--ink": ink, height: b.height, top: inset + (b.look === "floating" ? 6 : 0) } as CSSProperties;
  return b.look === "clear"
    ? <div className="bar bar--clear" data-hit role="toolbar" aria-label="Menu bar" style={style}><Content b={b} /></div>
    : <Glass hit radius={b.look === "floating" ? b.height / 2 : 0} className={`bar bar--${b.look}`} role="toolbar" aria-label="Menu bar" style={{ ...style, position: "fixed" }}><Content b={b} /></Glass>;
}
