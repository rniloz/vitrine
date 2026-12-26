import { BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, Bluetooth, BluetoothOff, ChevronRight, Eye, EyeOff, Maximize, MonitorCog, Moon, MoonStar, Pause, Play, Settings, SkipBack, SkipForward, Sun, SunDim, SunMedium, Volume1, Volume2, VolumeX, Wifi, WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Glass, useTheme } from "@/components/Glass";
import { ColorField, Slider } from "@/components/controls";
import { attempt } from "@/core/actions";
import { alpha, mix } from "@/core/color";
import { type PanelConfig, type PanelId, type PanelSize, defaultsOf } from "@/core/config";
import { type Cap, errorText, native, type Status } from "@/core/native";
import { toast, useRt } from "@/core/runtime";
import { update, useConfig, useSection } from "@/core/store";
import { holdPointer } from "@/core/surfaces";
import { openWindow, workArea } from "@/core/wm";

export const PANEL_NAMES: Record<PanelId, string> = { wifi: "Wi-Fi", bluetooth: "Bluetooth", media: "Now playing", theme: "Dark mode", dnd: "Do Not Disturb", display: "Display", battery: "Battery", settings: "Settings", brightness: "Brightness", volume: "Sound" };
const SIZES: Record<PanelId, PanelSize[]> = { wifi: ["s", "m", "l"], bluetooth: ["s", "m", "l"], media: ["m", "l", "w"], theme: ["s", "m"], dnd: ["s", "m"], display: ["s", "m", "l"], battery: ["s", "m"], settings: ["s", "m"], brightness: ["m", "w"], volume: ["m", "w"] };
const uri = (page: string) => void attempt(native.open(`ms-settings:${page}`));
type Live = Partial<Status>;

function useStatus(open: boolean) {
  const [st, setSt] = useState<Live>({});
  const quietUntil = useRef(0);
  const read = useCallback(async (parts: (keyof Status)[]) => {
    try {
      const s = await native.status(parts);
      // Don't let a stale reading fight a slider that is being dragged.
      setSt((old) => (performance.now() < quietUntil.current ? { ...old, ...s, volume: old.volume ?? s.volume, brightness: s.brightness ?? old.brightness } : { ...old, ...s }));
    } catch { /* the next poll tries again */ }
  }, []);
  useEffect(() => {
    if (!open) return;
    void read(["volume", "battery", "display", "media"]);
    void read(["wifi", "bluetooth"]);
    void read(["brightness"]);
    const fast = setInterval(() => void read(["volume", "media"]), 1200), slow = setInterval(() => void read(["wifi", "bluetooth", "battery"]), 5000);
    return () => { clearInterval(fast); clearInterval(slow); };
  }, [open, read]);
  const patch = useCallback(<K extends keyof Status>(k: K, v: Status[K]) => { quietUntil.current = performance.now() + 900; setSt((s) => ({ ...s, [k]: v })); }, []);
  return { st, read, patch };
}
/** Sends the latest value only, waiting for the previous call to finish. */
function useLatest(send: (v: number) => Promise<void>, failed: () => void) {
  const onFail = useRef(failed);
  onFail.current = failed;
  const next = useRef<number | null>(null), busy = useRef(false);
  return useCallback((v: number) => {
    next.current = v;
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      while (next.current !== null) {
        const n = next.current;
        next.current = null;
        await send(n).catch((e) => { toast(errorText(e), "error"); onFail.current(); });
      }
      busy.current = false;
    })();
  }, [send]);
}
const setVol = (v: number) => native.setVolume(v, v > 0 ? false : null);
const setBri = (v: number) => native.setBrightness(v);

interface PanelProps { p: PanelConfig; st: Live; patch: ReturnType<typeof useStatus>["patch"]; read: ReturnType<typeof useStatus>["read"] }
function Tile({ size, icon, on, title, sub, toggle, more, disabled, extra }: { size: PanelSize; icon: React.ReactNode; on?: boolean; title: string; sub: string; toggle?: () => void; more?: () => void; disabled?: string | null; extra?: React.ReactNode }) {
  const act = disabled ? more : toggle ?? more;
  const knob = <button type="button" className="cc__knob" data-on={on || undefined} aria-pressed={toggle && !disabled ? !!on : undefined} aria-label={`${title}: ${sub}`} title={disabled ?? `${title}: ${sub}`} disabled={!act} data-off={disabled ? "" : undefined} onClick={act}>{icon}</button>;
  if (size === "s") return <div className="cc__s">{knob}</div>;
  return (
    <div className={`cc__m cc__m--${size}`}>{knob}
      <button type="button" className="cc__text" disabled={!more} onClick={more} title={disabled ?? undefined}><b>{title}</b><small>{disabled ?? sub}</small></button>
      {size === "l" && extra}
    </div>
  );
}
const why = (c: Cap<unknown> | undefined) => (c && !c.available ? c.reason ?? "Not available on this PC." : null);

function Panel({ p, st, patch, read }: PanelProps) {
  const theme = useTheme();
  const volume = useLatest(setVol, () => void read(["volume"])), brightness = useLatest(setBri, () => void read(["brightness"]));
  const [pending, setPending] = useState(false);
  const radio = async (kind: "wifi" | "bluetooth", on: boolean) => {
    setPending(true);
    await attempt(native.setRadio(kind, on));
    await read([kind]);
    setPending(false);
  };
  switch (p.id) {
    case "wifi": {
      const v = st.wifi?.value;
      return <Tile size={p.size} title="Wi-Fi" on={v?.on} disabled={why(st.wifi)} icon={v?.on ? <Wifi size={20} /> : <WifiOff size={20} />} sub={!st.wifi ? "Checking" : pending ? "Changing" : !v?.on ? "Off" : v.ssid ?? (v.note ? "Connected" : "On, not connected")} toggle={v && !pending ? () => void radio("wifi", !v.on) : undefined} more={() => uri("network-wifi")}
        extra={<p>{v?.note ?? (v?.signal ? `Signal ${v.signal}%` : "")}</p>} />;
    }
    case "bluetooth": {
      const v = st.bluetooth?.value;
      return <Tile size={p.size} title="Bluetooth" on={v?.on} disabled={why(st.bluetooth)} icon={v?.on ? <Bluetooth size={20} /> : <BluetoothOff size={20} />} sub={!st.bluetooth ? "Checking" : pending ? "Changing" : !v?.on ? "Off" : v.devices[0] ?? "On"} toggle={v && !pending ? () => void radio("bluetooth", !v.on) : undefined} more={() => uri("bluetooth")}
        extra={<ul>{v?.devices.slice(0, 3).map((d) => <li key={d}>{d}</li>)}{v?.on && !v.devices.length && <li>No connected devices</li>}</ul>} />;
    }
    case "battery": {
      const v = st.battery?.value;
      const I = !v ? BatteryFull : v.charging ? BatteryCharging : v.percent > 70 ? BatteryFull : v.percent > 25 ? BatteryMedium : BatteryLow;
      return <Tile size={p.size} title={v ? `${v.percent}%` : "Battery"} disabled={why(st.battery)} icon={<I size={20} />} sub={!v ? "Checking" : v.charging ? "Charging" : v.minutes ? `${Math.floor(v.minutes / 60)} h ${v.minutes % 60} min left` : "On battery"} more={() => uri("powersleep")} />;
    }
    case "theme": {
      const dark = theme.mode === "dark";
      return <Tile size={p.size} title="Dark mode" on={dark} icon={dark ? <Moon size={20} /> : <Sun size={20} />} sub={dark ? "On" : "Off"} toggle={() => update("appearance", { mode: dark ? "light" : "dark" })} more={() => openWindow("studio", { props: { page: "themes" } })} />;
    }
    case "dnd": return <Tile size={p.size} title="Do Not Disturb" icon={<MoonStar size={20} />} sub="Unavailable" disabled="Windows has no public control for this. Open its settings." more={() => uri("notifications")} />;
    case "display": {
      const d = st.display?.value?.find((x) => x.primary) ?? st.display?.value?.[0];
      return <Tile size={p.size} title="Display" disabled={why(st.display)} icon={<MonitorCog size={20} />} sub={d ? `${d.width} × ${d.height}, ${d.hz} Hz` : "Checking"} more={() => uri("display")} extra={<ul>{st.display?.value?.slice(0, 3).map((x, i) => <li key={i}>{x.name}</li>)}</ul>} />;
    }
    case "settings": return <Tile size={p.size} title="Vitrine" sub="Settings" icon={<Settings size={20} />} more={() => openWindow("settings")} />;
    case "volume": {
      const v = st.volume?.value, off = why(st.volume);
      const I = !v || v.muted || v.level === 0 ? VolumeX : v.level < 0.5 ? Volume1 : Volume2;
      return (
        <div className="cc__w"><header><b>Sound</b><button type="button" className="cc__sub" onClick={() => uri("sound")}><span>{off ?? v?.device ?? ""}</span><ChevronRight size={14} /></button></header>
          <div><button type="button" className="cc__mini" aria-label={v?.muted ? "Unmute" : "Mute"} aria-pressed={v?.muted} disabled={!v} onClick={() => { if (!v) return; patch("volume", { ...st.volume!, value: { ...v, muted: !v.muted } }); void attempt(native.setVolume(null, !v.muted)); }}><I size={19} /></button>
            <Slider bare label="Volume" disabled={!v} value={v?.muted ? 0 : v?.level ?? 0} onChange={(level) => { patch("volume", { ...st.volume!, value: { ...v!, level, muted: level === 0 && v!.muted } }); volume(level); }} /><output>{v ? Math.round((v.muted ? 0 : v.level) * 100) : "–"}</output></div></div>
      );
    }
    case "brightness": {
      const v = st.brightness?.value, off = why(st.brightness);
      return (
        <div className="cc__w" data-off={off ? "" : undefined}><header><b>Brightness</b><button type="button" className="cc__sub" onClick={() => uri("display")}><span>{off ? "Unavailable" : v?.method ?? "Checking"}</span><ChevronRight size={14} /></button></header>
          {off ? <p>{off}</p> : <div><SunDim size={19} /><Slider bare label="Brightness" disabled={!v} value={v?.level ?? 0} onChange={(level) => { patch("brightness", { ...st.brightness!, value: { ...v!, level } }); brightness(level); }} /><SunMedium size={19} /></div>}</div>
      );
    }
    case "media": {
      const v = st.media?.value;
      const act = (a: "toggle" | "next" | "prev") => () => void attempt(native.media(a)).then(() => setTimeout(() => void read(["media"]), 250));
      return (
        <div className={`cc__media cc__media--${p.size}`}>
          <div className="cc__art">{v?.art ? <img src={v.art} alt="" /> : <Play size={18} />}</div>
          <div className="cc__track"><b>{v?.title || "Nothing playing"}</b><small>{v ? v.artist : "Start music or a video in any app"}</small></div>
          <div className="cc__transport"><button type="button" aria-label="Previous" disabled={!v?.canPrev} onClick={act("prev")}><SkipBack size={17} fill="currentColor" /></button><button type="button" aria-label={v?.playing ? "Pause" : "Play"} disabled={!v} onClick={act("toggle")}>{v?.playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}</button><button type="button" aria-label="Next" disabled={!v?.canNext} onClick={act("next")}><SkipForward size={17} fill="currentColor" /></button></div>
        </div>
      );
    }
  }
}
function Center() {
  const cfg = useSection("control");
  const theme = useTheme();
  const [edit, setEdit] = useState(false);
  const [held, setHeld] = useState<PanelId | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const { st, read, patch } = useStatus(true);
  const set = (id: PanelId, p: Partial<PanelConfig>) => update("control", (c) => ({ panels: c.panels.map((x) => (x.id === id ? { ...x, ...p } : x)) }));
  useEffect(() => { root.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true }); }, []);

  const grab = (e: React.PointerEvent, id: PanelId) => {
    if (!edit || e.button !== 0 || (e.target as HTMLElement).closest(".cc__edit button")) return;
    e.preventDefault();
    const release = holdPointer();
    setHeld(id);
    let last = "", at = 0;
    const move = (ev: PointerEvent) => {
      const over = document.elementsFromPoint(ev.clientX, ev.clientY).map((x) => (x as HTMLElement).closest<HTMLElement>("[data-panel]")?.dataset.panel).find((x) => x && x !== id);
      // Wait for the layout animation before considering the same swap again.
      if (!over || (over === last && performance.now() - at < 350)) return;
      [last, at] = [over, performance.now()];
      const { panels } = useConfig.getState().config.control;
      const [i, j] = [panels.findIndex((x) => x.id === id), panels.findIndex((x) => x.id === over)];
      const next = [...panels];
      next.splice(j, 0, ...next.splice(i, 1));
      update("control", { panels: next });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      release();
      setHeld(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const shift = (id: PanelId, d: number) => {
    const next = [...cfg.panels], i = next.findIndex((x) => x.id === id), j = Math.min(next.length - 1, Math.max(0, i + d));
    next.splice(j, 0, ...next.splice(i, 1));
    update("control", { panels: next });
  };
  const list = cfg.panels.filter((p) => p.visible);
  return (
    <div ref={root} className="cc" role="dialog" aria-label="Control Center" data-edit={edit || undefined}>
      <div className="cc__grid">
        {list.map((p, i) => (
          <motion.div key={p.id} layout data-panel={p.id} className={`cc__cell cc__cell--${p.size}`} data-held={held === p.id || undefined} initial={{ opacity: 0, scale: 0.86 }} animate={{ opacity: 1, scale: held === p.id ? 1.05 : 1 }} transition={{ type: "spring", stiffness: 480, damping: 34, delay: held || edit ? 0 : i * 0.018 }}
            onPointerDown={(e) => grab(e, p.id)} tabIndex={edit ? 0 : undefined} aria-label={edit ? `${PANEL_NAMES[p.id]}, arrow keys move it` : undefined}
            onKeyDown={(e) => { if (edit && e.target === e.currentTarget) { const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (d) { e.preventDefault(); shift(p.id, d); } } }}>
            <Glass hit radius={p.size === "s" ? 38 : p.size === "l" ? 28 : 32} className="cc__panel" style={p.color ? ({ "--g-fill": `linear-gradient(${alpha(p.color, 0.62)}, ${alpha(p.color, 0.5)})`, "--text": mix(p.color, theme.text, 0.94) } as React.CSSProperties) : undefined}>
              <div className="cc__inner" inert={edit}><Panel p={p} st={st} patch={patch} read={read} /></div>
              {edit && <div className="cc__edit">
                <button type="button" aria-label={`Hide ${PANEL_NAMES[p.id]}`} title="Hide" onClick={() => set(p.id, { visible: false })}><EyeOff size={13} /></button>
                <button type="button" aria-label={`Resize ${PANEL_NAMES[p.id]}`} title="Resize" onClick={() => set(p.id, { size: SIZES[p.id][(SIZES[p.id].indexOf(p.size) + 1) % SIZES[p.id].length] })}><Maximize size={13} /></button>
                {p.size !== "s" && <span onContextMenu={(e) => { e.preventDefault(); set(p.id, { color: null }); }} title="Panel color. Right-click to clear."><ColorField label={`${PANEL_NAMES[p.id]} color`} value={p.color ?? theme.tint} onChange={(color) => set(p.id, { color })} /></span>}
              </div>}
            </Glass>
          </motion.div>
        ))}
      </div>
      {edit && cfg.panels.some((p) => !p.visible) && <Glass hit radius={22} solid="pop" lens={false} className="cc__hidden">{cfg.panels.filter((p) => !p.visible).map((p) => <button type="button" key={p.id} onClick={() => set(p.id, { visible: true })}><Eye size={14} />{PANEL_NAMES[p.id]}</button>)}</Glass>}
      <div className="cc__foot"><Glass hit radius={17} lens={false}><button type="button" onClick={() => setEdit(!edit)}>{edit ? "Done" : "Edit controls"}</button></Glass>{edit && <Glass hit radius={17} lens={false}><button type="button" onClick={() => update("control", defaultsOf("control"))}>Reset layout</button></Glass>}</div>
    </div>
  );
}
export function ControlCenter() {
  const open = useRt((s) => s.control);
  const d = useSection("dock");
  useRt((s) => s.metrics);
  const a = workArea(), thick = (d.iconSize + d.padding * 2) * d.scale + d.margin + 14;
  const top = useRt((s) => s.controlTop) || d.edge !== "bottom";
  const pos = { right: window.innerWidth - a.x - a.w + (d.edge === "right" ? thick : 16), ...(top ? { top: a.y + (d.edge === "top" ? thick : 16) } : { bottom: window.innerHeight - a.y - a.h + thick }) };
  return <AnimatePresence>{open && <motion.div key="cc" className="ccwrap" style={{ ...pos, maxHeight: a.h - (d.edge === "bottom" || d.edge === "top" ? thick : 0) + 60, transformOrigin: top ? "top right" : "bottom right" }} initial={{ opacity: 0, scale: 0.94, y: top ? -12 : 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.13 } }} transition={{ type: "spring", stiffness: 480, damping: 36 }}><Center /></motion.div>}</AnimatePresence>;
}
