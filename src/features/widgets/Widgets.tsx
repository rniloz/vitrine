/** The widgets on the desktop layer. Drag one to move it, right-click to edit. */
import { emitTo } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import type { BarConfig, Widget } from "@/core/config";
import { native, on } from "@/core/native";
import { Shell } from "./faces";

const clamp = (v: number) => Math.min(1, Math.max(0, v));
function Item({ w, bar, idle, onLayout }: { w: Widget; bar: BarConfig; idle: boolean; onLayout: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const grab = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  // The saved position arrives a moment after letting go.
  useEffect(() => setAt(null), [w.x, w.y]);
  useEffect(() => {
    const ro = new ResizeObserver(onLayout);
    ro.observe(el.current!);
    return () => { ro.disconnect(); onLayout(); };
  }, [onLayout]);
  const x = at?.x ?? w.x, y = at?.y ?? w.y;
  useEffect(onLayout, [x, y, onLayout]);
  const move = (e: React.PointerEvent) => {
    const g = grab.current, b = el.current;
    if (!g || !b) return;
    // Positions are shares of the free space, so a widget never leaves the screen.
    const free = { x: Math.max(1, innerWidth - b.offsetWidth), y: Math.max(1, innerHeight - b.offsetHeight) };
    const snap = (v: number, f: number) => (Math.abs(v - 0.5) * f < 10 ? 0.5 : v);
    setAt({ x: snap(clamp(g.x + (e.clientX - g.px) / free.x), free.x), y: snap(clamp(g.y + (e.clientY - g.py) / free.y), free.y) });
  };
  const drop = () => {
    const g = grab.current;
    grab.current = null;
    if (g && at && (at.x !== g.x || at.y !== g.y)) void emitTo("overlay", "widget-move", { id: w.id, ...at });
  };
  return (
    <div ref={el} className="wgat" data-id={w.id} data-moving={(!!at && !!grab.current) || undefined} style={{ left: `${x * 100}%`, top: `${y * 100}%`, transform: `translate(${-x * 100}%, ${-y * 100}%)` }}
      onPointerDown={(e) => { if (e.button || (e.target as HTMLElement).closest("button")) return; e.currentTarget.setPointerCapture(e.pointerId); grab.current = { px: e.clientX, py: e.clientY, x, y }; }}
      onPointerMove={move} onPointerUp={drop} onPointerCancel={() => { grab.current = null; setAt(null); }}
      onContextMenu={(e) => { e.preventDefault(); void emitTo("overlay", "widget-edit", w.id); }}>
      <Shell w={w} bar={bar} idle={idle} />
    </div>
  );
}
export function Widgets({ list, bar }: { list: Widget[]; bar: BarConfig }) {
  const [idle, setIdle] = useState(false), box = useRef<HTMLDivElement>(null), wait = useRef(0);
  useEffect(() => {
    const stop = on<boolean>("covered", setIdle);
    return () => void stop.then((f) => f());
  }, []);
  // Tells Windows where the pointer belongs to a widget instead of the desktop.
  const report = useCallback(() => {
    cancelAnimationFrame(wait.current);
    wait.current = requestAnimationFrame(() => {
      const k = devicePixelRatio;
      const r = [...(box.current?.querySelectorAll(".wgat") ?? [])].map((e) => e.getBoundingClientRect());
      void native.stageRegions(r.map((b) => ({ x: Math.floor(b.x * k), y: Math.floor(b.y * k), w: Math.ceil(b.width * k), h: Math.ceil(b.height * k) }))).catch(() => {});
    });
  }, []);
  useEffect(() => {
    window.addEventListener("resize", report);
    return () => window.removeEventListener("resize", report);
  }, [report]);
  return <div ref={box} className="wgs">{list.map((w) => <Item key={w.id} w={w} bar={bar} idle={idle} onLayout={report} />)}</div>;
}
