import { Maximize2, Minimize2, Minus, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotionConfig } from "motion/react";
import { lazy, memo, Suspense, useMemo, useRef } from "react";
import { Glass } from "@/components/Glass";
import { funnel, reversed } from "@/core/funnel";
import { openMenu, useRt } from "@/core/runtime";
import { useConfig, useSection } from "@/core/store";
import { holdPointer, wake } from "@/core/surfaces";
import { applySnap, closeWindow, focusWindow, minimizeWindow, moveWindow, type Rect4, type Snap, SPEC, settle, snapRect, snapZone, toggleMax, useWm, type Win, type WinKind, workArea } from "@/core/wm";

const VIEWS: Record<WinKind, React.LazyExoticComponent<React.ComponentType<{ win: string; p: Record<string, string> }>>> = {
  library: lazy(() => import("../library/Library")),
  studio: lazy(() => import("../studio/Studio")),
  settings: lazy(() => import("../settings/Settings")),
  icon: lazy(() => import("../icons/IconEditor")),
  app: lazy(() => import("../library/AppDetails")),
};
const Content = memo(function Content({ kind, id, props }: { kind: WinKind; id: string; props: Record<string, string> }) {
  const View = VIEWS[kind];
  return <Suspense fallback={<div className="loading" role="status">Loading</div>}><View win={id} p={props} /></Suspense>;
});
const SNAPS: { id: Snap; label: string }[] = [
  { id: "max", label: "Maximize" }, { id: "left", label: "Left half" }, { id: "right", label: "Right half" }, { id: "tl", label: "Top left" }, { id: "tr", label: "Top right" }, { id: "bl", label: "Bottom left" }, { id: "br", label: "Bottom right" },
];
const HANDLES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const;

function track(e: React.PointerEvent, move: (e: PointerEvent) => void, done: (e: PointerEvent) => void) {
  const release = holdPointer();
  const up = (ev: PointerEvent) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    release();
    done(ev);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  e.preventDefault();
}

function Frame({ w }: { w: Win }) {
  const active = useWm((s) => s.active === w.id && !s.aside);
  const aside = useWm((s) => s.aside);
  const el = useRef<HTMLDivElement>(null);
  const spec = SPEC[w.kind];
  const look = useSection("appearance");
  const shown = !w.minimized && !aside;

  const drag = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const snapOn = useConfig.getState().config.windows.snap;
    const [x0, y0] = [e.clientX, e.clientY];
    let base: Rect4 | null = null;
    let zone: Snap | null = null;
    track(e, (ev) => {
      if (!base) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        const cur = useWm.getState().wins.find((x) => x.id === w.id) ?? w;
        base = cur;
        if (cur.snap && cur.restore) {
          // Pull a snapped window loose under the pointer.
          const k = (x0 - cur.x) / cur.w;
          base = { ...cur.restore, x: x0 - cur.restore.w * k, y: cur.y };
          moveWindow(w.id, { ...base });
          useWm.setState((s) => ({ wins: s.wins.map((v) => (v.id === w.id ? { ...v, snap: null, restore: null } : v)) }));
        }
        el.current?.setAttribute("data-moving", "");
      }
      moveWindow(w.id, { x: base.x + ev.clientX - x0, y: Math.max(workArea().y, base.y + ev.clientY - y0) });
      zone = snapOn ? snapZone(ev.clientX, ev.clientY, workArea()) : null;
      if (useWm.getState().preview !== zone) useWm.setState({ preview: zone });
    }, () => {
      el.current?.removeAttribute("data-moving");
      useWm.setState({ preview: null });
      if (zone) applySnap(w.id, zone);
      else if (base) settle(w.id);
    });
  };
  const resize = (dir: string) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const b = { ...w }, [x0, y0] = [e.clientX, e.clientY];
    el.current?.setAttribute("data-moving", "");
    track(e, (ev) => {
      const [dx, dy] = [ev.clientX - x0, ev.clientY - y0];
      const r = { x: b.x, y: b.y, w: b.w, h: b.h };
      if (dir.includes("e")) r.w = Math.max(spec.minW, b.w + dx);
      if (dir.includes("s")) r.h = Math.max(spec.minH, b.h + dy);
      if (dir.includes("w")) { r.w = Math.max(spec.minW, b.w - dx); r.x = b.x + b.w - r.w; }
      if (dir.includes("n")) { r.h = Math.max(spec.minH, Math.min(b.h - dy, b.y + b.h - workArea().y)); r.y = b.y + b.h - r.h; }
      moveWindow(w.id, r);
      if (w.snap) useWm.setState((s) => ({ wins: s.wins.map((v) => (v.id === w.id ? { ...v, snap: null, restore: null } : v)) }));
    }, () => {
      el.current?.removeAttribute("data-moving");
      settle(w.id);
    });
    e.stopPropagation();
  };
  // Poured into the dock when minimized, and back out of it again.
  const effect = useSection("windows").minimize, reduced = useReducedMotionConfig();
  const was = useRef(false);
  const pour = useMemo(() => {
    const before = was.current;
    was.current = w.minimized;
    if (effect !== "funnel" || reduced || aside || w.minimized === before) return null;
    const a = workArea(), at = w.kind === "library" ? document.querySelector('.dock__item[aria-label="App Library"]')?.getBoundingClientRect() : null;
    const f = funnel(w.w, w.h, (at ? at.x + at.width / 2 : a.x + a.w / 2) - w.x, (at ? at.y : a.y + a.h - 90) - w.y);
    wake(900);
    return w.minimized ? f : reversed(f);
    // Only a change of state starts it, never a move or resize.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w.minimized, aside]);
  const down = { y: Math.max(60, window.innerHeight - w.y - w.h * 0.6), scale: 0.3, opacity: 0 };
  return (
    <div ref={el} className="win" data-active={active || undefined} style={{ transform: `translate(${w.x}px, ${w.y}px)`, width: w.w, height: w.h, zIndex: w.z, pointerEvents: shown ? undefined : "none" }}
      onPointerDownCapture={() => focusWindow(w.id)} inert={!shown}>
      <motion.div className="win__in" initial={{ scale: 0.92, opacity: 0, y: 14 }} exit={{ scale: 0.94, opacity: 0, transition: { duration: 0.15 } }}
        animate={w.minimized ? (pour ? { ...pour, scale: 1, transitionEnd: { visibility: "hidden" } } : { ...down, transitionEnd: { visibility: "hidden" } }) : aside ? { scale: 0.98, opacity: 0, y: 0, transitionEnd: { visibility: "hidden" } } : pour ? { ...pour, scale: 1, visibility: "visible", transitionEnd: { clipPath: "none" } } : { scale: 1, opacity: 1, y: 0, visibility: "visible", clipPath: "none" }}
        transition={pour && !aside ? { duration: 0.46, ease: "linear" } : { type: "spring", stiffness: 380, damping: 34, opacity: { duration: 0.18 } }}>
        <Glass hit={shown} radius={w.snap === "max" ? Math.min(14, look.winRadius) : look.winRadius} solid="pane" className="win__glass" role="dialog" aria-label={spec.title}>
          <header className="win__bar" data-buttons={look.buttons} onPointerDown={drag} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest("button")) toggleMax(w.id); }}
            onContextMenu={(e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [...SNAPS.map((s) => ({ label: s.label, checked: w.snap === s.id, run: () => applySnap(w.id, w.snap === s.id ? null : s.id) })), { label: "", separator: true }, { label: "Minimize", run: () => minimizeWindow(w.id) }, { label: "Close", run: () => closeWindow(w.id) }], "Window"); }}>
            <h2>{spec.title}</h2>
            <div className="win__buttons">
              <button type="button" aria-label="Minimize" onClick={() => minimizeWindow(w.id)}><Minus size={15} /></button>
              <button type="button" aria-label={w.snap === "max" ? "Restore" : "Maximize"} onClick={() => toggleMax(w.id)}>{w.snap === "max" ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
              <button type="button" className="win__close" aria-label="Close" onClick={() => closeWindow(w.id)}><X size={16} /></button>
            </div>
          </header>
          <div className="win__body"><Content kind={w.kind} id={w.id} props={w.props} /></div>
          {w.snap !== "max" && HANDLES.map((h) => <span key={h} className={`win__h win__h--${h}`} onPointerDown={resize(h)} />)}
        </Glass>
      </motion.div>
    </div>
  );
}
function SnapPreview() {
  const zone = useWm((s) => s.preview);
  const r = zone ? snapRect(zone, workArea()) : null;
  return <AnimatePresence>{r && <motion.div className="snap" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1, x: r.x, y: r.y, width: r.w, height: r.h }} exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 36 }}><Glass radius={20} style={{ width: "100%", height: "100%" }} /></motion.div>}</AnimatePresence>;
}
export function Windows() {
  const wins = useWm((s) => s.wins);
  const min = wins.filter((w) => w.minimized && w.kind !== "library");
  const dock = useSection("dock");
  useRt((s) => s.metrics);
  const a = workArea();
  const lift = dock.edge === "bottom" ? (dock.iconSize + dock.padding * 2) * dock.scale + dock.margin + 14 : 14;
  return (
    <>
      <SnapPreview />
      <AnimatePresence>{wins.map((w) => <Frame key={w.id} w={w} />)}</AnimatePresence>
      <div className="shelf" style={{ bottom: window.innerHeight - a.y - a.h + lift }}>
        <AnimatePresence>{min.map((w) => (
          <motion.button type="button" key={w.id} data-hit layout initial={{ opacity: 0, y: 20, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} onClick={() => focusWindow(w.id)}>
            <Glass radius={14} solid="pop" lens={false}>{SPEC[w.kind].title}</Glass>
          </motion.button>
        ))}</AnimatePresence>
      </div>
    </>
  );
}
