/** Transient layers: context menu, notifications and the drag ghost. */
import { Check, CircleAlert, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { clamp } from "@/core/color";
import { useDnd } from "@/core/dnd";
import { closeMenu, dismissToast, useRt } from "@/core/runtime";
import { useSection } from "@/core/store";
import { wake } from "@/core/surfaces";
import { AppIcon } from "./AppIcon";
import { Glass } from "./Glass";

export function ContextMenu() {
  const menu = useRt((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPos(null);
    const [w, h] = [ref.current.offsetWidth, ref.current.offsetHeight];
    setPos({ x: clamp(menu.x, 8, window.innerWidth - w - 8), y: menu.y + h > window.innerHeight - 8 ? Math.max(8, menu.y - h) : menu.y });
    ref.current.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    wake(400);
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) closeMenu(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); return closeMenu(); }
      const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      const all = [...ref.current!.querySelectorAll<HTMLElement>("button:not(:disabled)")];
      all[(all.indexOf(document.activeElement as HTMLElement) + d + all.length) % all.length]?.focus();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [menu]);
  return (
    <AnimatePresence>
      {menu && (
        <motion.div key={`${menu.x},${menu.y},${menu.title}`} className="menuwrap" style={{ left: pos?.x ?? menu.x, top: pos?.y ?? menu.y, visibility: pos ? "visible" : "hidden" }}
          initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ type: "spring", stiffness: 620, damping: 38 }}>
          <Glass innerRef={ref} hit radius={16} solid="pop" lens={false} className="menu" role="menu">
            {menu.title && <div className="menu__title">{menu.title}</div>}
            {menu.items.map((m, i) => m.separator ? <hr key={i} /> : (
              <button type="button" role="menuitem" key={i} disabled={m.disabled} data-danger={m.danger || undefined} onClick={() => { closeMenu(); m.run?.(); }}>
                <span className="menu__icon">{m.checked ? <Check size={15} /> : m.icon ? <m.icon size={15} strokeWidth={1.9} /> : null}</span>
                <span className="menu__label">{m.label}</span>{m.note && <small>{m.note}</small>}
              </button>
            ))}
          </Glass>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
export function Toasts() {
  const all = useRt((s) => s.toasts);
  const island = useSection("island");
  // The island shows them instead when it is on.
  const toasts = island.on && island.messages ? [] : all;
  return (
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div key={t.id} layout="position" initial={{ opacity: 0, y: -14, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ type: "spring", stiffness: 500, damping: 34 }}>
            <Glass hit radius={18} solid="pop" className="toast">
              {t.kind === "error" && <CircleAlert size={17} className="toast__err" />}<span>{t.text}</span>
              <button type="button" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><X size={14} /></button>
            </Glass>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
export function DragLayer() {
  const drag = useDnd((s) => s.drag);
  const hint = useDnd((s) => s.hint);
  if (!drag) return null;
  return <div className="ghost" style={{ transform: `translate(${drag.x}px, ${drag.y}px)` }}><AppIcon id={drag.id} size={drag.size} />{hint && <span>{hint}</span>}</div>;
}
