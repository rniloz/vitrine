import { Bell, ChevronLeft, ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Glass } from "@/components/Glass";
import { IconButton } from "@/components/controls";
import { attempt } from "@/core/actions";
import { firstWeekday, monthDays, timeText, useNow } from "@/core/clock";
import { clamp } from "@/core/color";
import { native } from "@/core/native";
import { useRt } from "@/core/runtime";
import { useSection } from "@/core/store";
import { workArea } from "@/core/wm";

const [W, H] = [308, 400];
const close = () => useRt.setState({ calendar: null });
function Panel() {
  const bar = useSection("bar");
  const now = useNow(true);
  const [at, setAt] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const ref = useRef<HTMLDivElement>(null);
  const first = useMemo(firstWeekday, []);
  const days = monthDays(at.getFullYear(), at.getMonth(), first);
  const move = (n: number) => setAt((d) => new Date(d.getFullYear(), d.getMonth() + n, 1));
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  const today = now.toDateString();
  return (
    <Glass innerRef={ref} hit solid="pop" radius={26} className="cal" role="dialog" aria-label="Calendar" tabIndex={-1}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } else if (e.key === "PageUp" || e.key === "ArrowLeft") move(-1); else if (e.key === "PageDown" || e.key === "ArrowRight") move(1); }}>
      <div className="cal__now"><b>{timeText(now, { ...bar, seconds: true })}</b><button type="button" onClick={() => setAt(new Date(now.getFullYear(), now.getMonth(), 1))} title="Go to today">{now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</button></div>
      <header><h3>{at.toLocaleDateString([], { month: "long", year: "numeric" })}</h3><IconButton label="Previous month" onClick={() => move(-1)}><ChevronLeft size={17} /></IconButton><IconButton label="Next month" onClick={() => move(1)}><ChevronRight size={17} /></IconButton></header>
      <div className="cal__grid">
        {days.slice(0, 7).map((d) => <small key={d.getDay()}>{d.toLocaleDateString([], { weekday: "narrow" })}</small>)}
        {days.map((d) => <span key={d.getTime()} data-out={d.getMonth() !== at.getMonth() || undefined} data-today={d.toDateString() === today || undefined} aria-current={d.toDateString() === today ? "date" : undefined}>{d.getDate()}</span>)}
      </div>
      <button type="button" className="cal__more" onClick={() => { close(); void attempt(native.action("notifications")); }}><Bell size={15} />Open Windows notifications</button>
    </Glass>
  );
}
export function Calendar() {
  const c = useRt((s) => s.calendar);
  const a = workArea();
  const low = !!c && c.y > a.y + a.h / 2;
  return <AnimatePresence>{c && <motion.div key="cal" className="calwrap" style={{ width: W, left: clamp(c.x - W / 2, a.x + 12, a.x + a.w - W - 12), ...(low ? { bottom: window.innerHeight - a.y - a.h + Math.max(12, a.y + a.h - c.y + 44) } : { top: clamp(c.y + 24, a.y + 8, a.y + a.h - H) }), transformOrigin: low ? "50% 100%" : "50% 0" }} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }} transition={{ type: "spring", stiffness: 520, damping: 36 }}><Panel /></motion.div>}</AnimatePresence>;
}
export const toggleCalendar = (r: DOMRect) => useRt.setState((s) => ({ calendar: s.calendar ? null : { x: r.x + r.width / 2, y: r.y + r.height / 2 }, control: false, search: false, picker: null }));
