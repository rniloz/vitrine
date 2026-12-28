/** The dock's "..." popup: apps that don't fit in the dock. */
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";
import { AppIcon } from "@/components/AppIcon";
import { Glass } from "@/components/Glass";
import { activate, appMenu } from "@/core/actions";
import { clamp } from "@/core/color";
import { startDrag, wasDragged } from "@/core/dnd";
import { useRt } from "@/core/runtime";
import { useSection } from "@/core/store";
import { wake } from "@/core/surfaces";
import { workArea } from "@/core/wm";

export interface Extra { id: string; label: string; pinned?: boolean; dots?: number; active?: boolean }
const SIZE = 42, CELL = 56, PAD = 10, COLS = 5;
export const closeMore = () => useRt.setState({ more: null });

function Panel({ apps, at }: { apps: Extra[]; at: DOMRect }) {
  const d = useSection("dock"), ref = useRef<HTMLDivElement>(null);
  const a = workArea(), off = d.padding * d.scale + 14;
  const cols = Math.min(COLS, apps.length), rows = Math.ceil(apps.length / cols);
  const w = cols * CELL + PAD * 2, h = Math.min(rows * CELL + PAD * 2, a.h * 0.7);
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  const left = d.edge === "left" ? at.right + off : d.edge === "right" ? at.x - off - w : clamp(x - w / 2, a.x + 10, a.x + a.w - w - 10);
  const top = d.edge === "bottom" ? at.y - off - h : d.edge === "top" ? at.bottom + off : clamp(y - h / 2, a.y + 10, a.y + a.h - h - 10);
  useEffect(() => { ref.current?.querySelector("button")?.focus({ preventScroll: true }); }, []);
  useEffect(() => wake(400), [apps.length]);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); return closeMore(); }
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (!by) return;
    e.preventDefault();
    const all = [...ref.current!.querySelectorAll("button")];
    all[clamp(all.indexOf(document.activeElement as HTMLButtonElement) + by, 0, all.length - 1)]?.focus();
  };
  return (
    <motion.div className="morewrap" data-drop="more" style={{ left, top, width: w }} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ type: "spring", stiffness: 560, damping: 38 }}>
      <Glass innerRef={ref} hit solid="pop" radius={24} className="more" style={{ padding: PAD, height: h, gridTemplateColumns: `repeat(${cols}, ${CELL}px)`, gridAutoRows: CELL }} role="dialog" aria-label="More apps" onKeyDown={key}>
        {apps.map((i) => (
          <button type="button" key={i.id} className="more__app" data-active={i.active || undefined} aria-label={i.label} title={i.label}
            onPointerDown={(e) => startDrag(e, i.id, i.pinned ? "dock" : "library", SIZE)}
            onClick={() => {
              const app = useRt.getState().byId.get(i.id);
              if (wasDragged() || !app) return;
              closeMore();
              // Several windows: the choice opens where this popup was.
              void activate(app, at);
            }}
            onContextMenu={(e) => { const app = useRt.getState().byId.get(i.id); if (app) { e.preventDefault(); e.stopPropagation(); appMenu(app, e); } }}>
            <AppIcon id={i.id} size={SIZE} />
            {d.indicators && !!i.dots && <span className="more__dots">{Array.from({ length: Math.min(3, i.dots) }, (_, n) => <i key={n} />)}</span>}
          </button>
        ))}
      </Glass>
    </motion.div>
  );
}
export function More({ apps }: { apps: Extra[] }) {
  const at = useRt((s) => s.more);
  const other = useRt((s) => !!s.picker || s.control || s.search || !!s.calendar);
  useEffect(() => { if (at && (other || !apps.length)) closeMore(); }, [at, other, apps.length]);
  return <AnimatePresence>{at && apps.length > 0 && <Panel key="more" apps={apps} at={at} />}</AnimatePresence>;
}
