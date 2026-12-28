import { AppWindow, Plus, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Glass } from "@/components/Glass";
import { attempt, launch } from "@/core/actions";
import { canOpen, windowsOf } from "@/core/apps";
import { clamp } from "@/core/color";
import { native, type RunningWindow } from "@/core/native";
import { type App, useRt } from "@/core/runtime";
import { useSection } from "@/core/store";
import { wake } from "@/core/surfaces";
import { usePreview } from "@/core/usePreview";
import { stepAside, workArea } from "@/core/wm";

const close = () => useRt.setState({ picker: null });
const refresh = () => native.windows().then((running) => useRt.setState({ running })).catch(() => {});

function Card({ w, chosen }: { w: RunningWindow; chosen: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (chosen) box.current?.scrollIntoView({ block: "nearest" }); }, [chosen]);
  const src = usePreview(w.hwnd, w.minimized);
  return (
    <div ref={box} className="pick" data-sel={chosen || undefined}>
      <button type="button" className="pick__open" title={w.title} aria-label={`${w.title}${w.minimized ? ", minimized" : ""}`} onClick={() => { close(); stepAside(); void attempt(native.windowAction(w.hwnd, "focus")); }}>
        <span className="pick__view">{src ? <img src={src} alt="" /> : <><AppWindow size={30} strokeWidth={1.4} />{w.minimized && <small>Minimized</small>}</>}</span>
        <span className="pick__title">{w.title}</span>
      </button>
      <button type="button" className="pick__close" aria-label={`Close ${w.title}`} title="Close window" onClick={() => void attempt(native.windowAction(w.hwnd, "close")).then(() => setTimeout(() => void refresh(), 350))}><X size={13} /></button>
    </div>
  );
}
function Panel({ app, x, y, hover, sel }: { app: App; x: number; y: number; hover: boolean; sel?: number }) {
  const d = useSection("dock");
  const running = useRt((s) => s.running);
  const ref = useRef<HTMLDivElement>(null);
  const wins = windowsOf(app, running).sort((a, b) => a.hwnd - b.hwnd);
  const vertical = d.edge === "left" || d.edge === "right";
  const a = workArea(), off = ((d.iconSize + d.padding * 2) * d.scale) / 2 + 14;
  const cols = Math.min(wins.length, vertical ? 1 : Math.max(1, Math.floor((a.w - 60) / 236)));
  const width = cols * 224 + (cols - 1) * 8 + 24;
  const left = d.edge === "left" ? x + off : d.edge === "right" ? x - off - width : clamp(x - width / 2, a.x + 10, a.x + a.w - width - 10);
  const [h, setH] = useState(200);
  useEffect(() => {
    if (ref.current) setH(ref.current.offsetHeight);
    wake(400);
  }, [wins.length, cols]);
  const top = d.edge === "bottom" ? y - off - h : d.edge === "top" ? y + off : clamp(y - h / 2, a.y + 10, a.y + a.h - h - 10);
  useEffect(() => { if (!hover) ref.current?.querySelector<HTMLElement>(".pick__open")?.focus({ preventScroll: true }); }, [hover]);
  // A hover preview goes away once the pointer has left both icon and preview.
  useEffect(() => {
    if (!hover) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const leave = () => { t ??= setTimeout(close, 260); };
    const move = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest(".pickwrap") || el.closest(".dock__item")) { clearTimeout(t); t = undefined; } else leave();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("vitrine:pointer-out", leave);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("vitrine:pointer-out", leave);
    };
  }, [hover]);
  useEffect(() => { if (!wins.length) close(); }, [wins.length]);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); return close(); }
    const step = { ArrowRight: 1, ArrowDown: vertical ? 1 : cols, ArrowLeft: -1, ArrowUp: vertical ? -1 : -cols }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...ref.current!.querySelectorAll<HTMLElement>(".pick__open")];
    all[clamp(all.indexOf(document.activeElement as HTMLElement) + step, 0, all.length - 1)]?.focus();
  };
  return (
    <motion.div className="pickwrap" style={{ left, top, width }} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ type: "spring", stiffness: 560, damping: 38 }}>
      {hover && <span className="pickwrap__bridge" data-hit />}
      <Glass innerRef={ref} hit solid="pop" radius={22} className="picks" role="dialog" aria-label={`Windows of ${app.name}`} onKeyDown={key}>
        <header><b>{app.name}</b>{canOpen(app) && <button type="button" onClick={() => { close(); void launch(app); }}><Plus size={14} />New window</button>}</header>
        <div className="picks__grid" style={{ gridTemplateColumns: `repeat(${cols}, 224px)`, maxHeight: a.h * 0.7 }}>{wins.map((w) => <Card key={w.hwnd} w={w} chosen={w.hwnd === sel} />)}</div>
      </Glass>
    </motion.div>
  );
}
export function WindowPicker() {
  const p = useRt((s) => s.picker);
  const app = useRt((s) => (s.picker ? s.byId.get(s.picker.id) : undefined));
  return <AnimatePresence>{p && app && <Panel key={p.id} app={app} x={p.x} y={p.y} hover={!!p.hover} sel={p.sel} />}</AnimatePresence>;
}
