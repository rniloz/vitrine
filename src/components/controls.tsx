import { Check, ChevronDown } from "lucide-react";
import { type ButtonHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clamp, hexToRgb, hsvToRgb, parseColor, type RGB, rgbToHex, rgbToHsv } from "@/core/color";
import type { Gradient } from "@/core/config";
import { openMenu } from "@/core/runtime";
import { holdPointer, wake } from "@/core/surfaces";

export function Button({ kind = "plain", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "plain" | "primary" | "quiet" | "danger" }) {
  return <button type="button" className={`btn btn--${kind} ${className}`} {...p} />;
}
export function IconButton({ label, className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} className={`iconbtn ${className}`} {...p} />;
}
export function Row({ label, hint, children, stack }: { label: string; hint?: ReactNode; children: ReactNode; stack?: boolean }) {
  return (
    <div className={`row ${stack ? "row--stack" : ""}`}>
      <div className="row__label"><span>{label}</span>{hint && <small>{hint}</small>}</div>
      <div className="row__control">{children}</div>
    </div>
  );
}
export function Group({ title, children, aside }: { title?: string; children: ReactNode; aside?: ReactNode }) {
  return <section className="group">{(title || aside) && <header><h3>{title}</h3>{aside}</header>}<div className="group__body">{children}</div></section>;
}
/** Drags a value along a track; the pointer may leave the element. */
export function dragValue(e: React.PointerEvent, move: (e: PointerEvent) => void, done?: () => void) {
  if (e.button !== 0) return;
  const release = holdPointer();
  const el = e.currentTarget as HTMLElement;
  el.setPointerCapture?.(e.pointerId);
  const m = (ev: PointerEvent) => move(ev);
  const up = () => {
    el.removeEventListener("pointermove", m);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", up);
    release();
    done?.();
  };
  el.addEventListener("pointermove", m);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  move(e.nativeEvent);
}
interface SliderProps { value: number; min?: number; max?: number; step?: number; onChange: (v: number) => void; onCommit?: (v: number) => void; label: string; format?: (v: number) => string; disabled?: boolean; bare?: boolean }
export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const px = (v: number) => `${Math.round(v)} px`;
export const deg = (v: number) => `${Math.round(v)}°`;
export function Slider({ value, min = 0, max = 1, step = (max - min) / 100, onChange, onCommit, label, format = pct, disabled, bare }: SliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const last = useRef(value);
  const snap = (v: number) => +clamp(Math.round((v - min) / step) * step + min, min, max).toFixed(4);
  const set = (v: number) => {
    last.current = snap(v);
    onChange(last.current);
  };
  const at = (e: { clientX: number }) => {
    const r = track.current!.getBoundingClientRect();
    set(min + clamp((e.clientX - r.x) / r.width) * (max - min));
  };
  const key = (e: KeyboardEvent) => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (d) set(value + d * step);
    else if (e.key === "Home") set(min);
    else if (e.key === "End") set(max);
    else return;
    e.preventDefault();
    e.stopPropagation();
    onCommit?.(last.current);
  };
  const f = (value - min) / (max - min);
  return (
    <div className="slider" data-disabled={disabled || undefined}>
      <div ref={track} className="slider__track" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={format(value)} aria-disabled={disabled}
        onKeyDown={disabled ? undefined : key} onPointerDown={disabled ? undefined : (e) => dragValue(e, at, () => onCommit?.(last.current))}>
        <span className="slider__fill" style={{ transform: `scaleX(${f})` }} />
        <span className="slider__thumb" style={{ left: `${f * 100}%` }} />
      </div>
      {!bare && <output>{format(value)}</output>}
    </div>
  );
}
export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="toggle" onClick={() => onChange(!on)}><span /></button>;
}
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly { id: T; name: string; icon?: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  const i = Math.max(0, options.findIndex((o) => o.id === value));
  return (
    <div className="seg" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span className="seg__thumb" style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${i * 100}%)` }} />
      {options.map((o) => <button type="button" key={o.id} role="radio" aria-checked={o.id === value} onClick={() => onChange(o.id)}>{o.icon}{o.name}</button>)}
    </div>
  );
}
export function Select<T extends string>({ value, options, onChange, label }: { value: T; options: readonly { id: T; name: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <button type="button" className="select" aria-label={label} aria-haspopup="menu" onClick={(e) => {
      const r = e.currentTarget.getBoundingClientRect();
      openMenu(r.x, r.bottom + 6, options.map((o) => ({ label: o.name, checked: o.id === value, run: () => onChange(o.id) })));
    }}>{options.find((o) => o.id === value)?.name ?? "Choose"}<ChevronDown size={14} /></button>
  );
}
export function TextField({ onCommit, value, className = "", ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { value: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return <input className={`field ${className}`} value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} onBlur={() => text !== value && onCommit(text)} onKeyDown={(e) => {
    if (e.key === "Enter") e.currentTarget.blur();
    if (e.key === "Escape") { e.stopPropagation(); setText(value); }
  }} {...p} />;
}

/** Anchored floating panel that stays on screen and closes on outside press. */
export function Popover({ anchor, onClose, children, className = "" }: { anchor: HTMLElement; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: -9999, y: 0 });
  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect(), r = ref.current!.getBoundingClientRect();
    const y = a.bottom + 8 + r.height > window.innerHeight - 8 ? a.top - r.height - 8 : a.bottom + 8;
    setPos({ x: clamp(a.x + a.width / 2 - r.width / 2, 8, window.innerWidth - r.width - 8), y: Math.max(8, y) });
    wake(300);
  }, [anchor]);
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose(); };
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [anchor, onClose]);
  return createPortal(<div ref={ref} data-hit className={`popover ${className}`} style={{ left: pos.x, top: pos.y }}>{children}</div>, document.body);
}

const SWATCHES = ["#ffffff", "#17161b", "#e4604e", "#f2a33c", "#e9d04b", "#4fae62", "#2fa7a0", "#3a7bd5", "#7a5bd6", "#d6569b"];
function ColorPanel({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [hsv, setHsv] = useState(() => rgbToHsv(hexToRgb(value)));
  const mine = useRef(value);
  useEffect(() => { if (value !== mine.current) { mine.current = value; setHsv(rgbToHsv(hexToRgb(value))); } }, [value]);
  const set = (h: number, s: number, v: number) => {
    setHsv([h, s, v]);
    mine.current = rgbToHex(hsvToRgb(h, s, v));
    onChange(mine.current);
  };
  const [h, s, v] = hsv;
  const rgb = hexToRgb(value);
  const area = useRef<HTMLDivElement>(null);
  return (
    <div className="picker">
      <div ref={area} className="picker__sv" style={{ background: `linear-gradient(transparent, #000), linear-gradient(90deg, #fff, hsl(${h} 100% 50%))` }} role="slider" tabIndex={0} aria-label="Saturation and brightness" aria-valuenow={Math.round(s * 100)} aria-valuetext={`Saturation ${pct(s)}, brightness ${pct(v)}`}
        onKeyDown={(e) => {
          const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
          if (!d) return;
          e.preventDefault();
          set(h, clamp(s + d[0] * 0.02), clamp(v + d[1] * 0.02));
        }}
        onPointerDown={(e) => dragValue(e, (ev) => { const r = area.current!.getBoundingClientRect(); set(h, clamp((ev.clientX - r.x) / r.width), 1 - clamp((ev.clientY - r.y) / r.height)); })}>
        <span style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: value }} />
      </div>
      <div className="picker__hue"><Slider bare label="Hue" value={h} min={0} max={359} step={1} format={deg} onChange={(n) => set(n, s, v)} /></div>
      <div className="picker__inputs">
        <label>HEX<TextField value={value.toUpperCase()} maxLength={22} onCommit={(t) => { const c = parseColor(t); if (c) onChange(c); }} /></label>
        {(["R", "G", "B"] as const).map((c, i) => (
          <label key={c}>{c}<TextField value={String(rgb[i])} inputMode="numeric" maxLength={3} onCommit={(t) => { const n = Number(t); if (Number.isInteger(n) && n >= 0 && n <= 255) onChange(rgbToHex(rgb.map((x, j) => (j === i ? n : x)) as RGB)); }} /></label>
        ))}
      </div>
      <div className="picker__swatches">{SWATCHES.map((c) => <button type="button" key={c} aria-label={c} style={{ background: c }} onClick={() => onChange(c)}>{c === value && <Check size={12} color={c === "#ffffff" ? "#000" : "#fff"} />}</button>)}</div>
    </div>
  );
}
export function ColorField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  return (
    <>
      <button type="button" className="color" aria-label={`${label}, ${value}`} aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}><span style={{ background: value }} />{value.toUpperCase()}</button>
      {anchor && <Popover anchor={anchor} onClose={close}><ColorPanel value={value} onChange={onChange} /></Popover>}
    </>
  );
}
export function GradientField({ value, onChange, label, toggle = true }: { value: Gradient; onChange: (g: Gradient) => void; label: string; toggle?: boolean }) {
  const id = useId();
  return (
    <>
      {toggle && <Row label={label}><Toggle label={label} on={value.on} onChange={(on) => onChange({ ...value, on })} /></Row>}
      {(value.on || !toggle) && (
        <div className="gradient" id={id}>
          <span className="gradient__bar" style={{ background: `linear-gradient(90deg, ${value.from}, ${value.to})` }} />
          <ColorField label="Gradient start" value={value.from} onChange={(from) => onChange({ ...value, from })} />
          <ColorField label="Gradient end" value={value.to} onChange={(to) => onChange({ ...value, to })} />
          <Slider label="Gradient angle" value={value.angle} min={0} max={360} step={1} format={deg} onChange={(angle) => onChange({ ...value, angle })} />
        </div>
      )}
    </>
  );
}
