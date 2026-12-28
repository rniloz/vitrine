import { AppWindow } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { Glass } from "@/components/Glass";
import { windowsOf } from "@/core/apps";
import type { SwitcherConfig } from "@/core/config";
import { native, on, type RunningWindow } from "@/core/native";
import { useRt } from "@/core/runtime";
import { useConfig, useSection } from "@/core/store";
import { wake } from "@/core/surfaces";
import { usePreview } from "@/core/usePreview";
import { workArea } from "@/core/wm";

interface State { open: boolean; index: number; windows: RunningWindow[] }
const stem = (p: string) => p.split("\\").pop()?.replace(/\.exe$/i, "") ?? "";

function Entry({ w, i, on: selected, cfg, moved }: { w: RunningWindow; i: number; on: boolean; cfg: SwitcherConfig; moved: (e: React.PointerEvent) => boolean }) {
  const apps = useRt((s) => s.apps);
  const app = useMemo(() => apps.find((a) => windowsOf(a, [w]).length), [apps, w]);
  const src = usePreview(w.hwnd, w.minimized || cfg.layout !== "previews");
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [selected]);
  const icon = (n: number) => (app ? <AppIcon id={app.id} size={n} /> : <AppWindow size={n * 0.8} strokeWidth={1.5} />);
  const name = app?.name ?? stem(w.exe);
  return (
    <button ref={ref} type="button" role="option" aria-selected={selected} aria-label={`${w.title}, ${name}`} className="sw__item" data-dim={w.minimized || undefined} onPointerMove={(e) => { if (!selected && moved(e)) void native.switcherPick(i, false); }} onClick={() => void native.switcherPick(i, true)}>
      {cfg.layout === "previews" && <>
        {cfg.titles && <span className="sw__head">{icon(20)}<b>{w.title}</b></span>}
        <span className="sw__view">{src ? <img src={src} alt="" /> : icon(56)}{!cfg.titles && src && <span className="sw__badge">{icon(26)}</span>}</span>
      </>}
      {cfg.layout === "icons" && <>{icon(68)}{cfg.titles && <span className="sw__name">{name}</span>}</>}
      {cfg.layout === "list" && <>{icon(30)}<span className="sw__text"><b>{w.title}</b>{cfg.titles && <small>{name}</small>}</span>{w.minimized && <small>Minimized</small>}</>}
    </button>
  );
}
export function Switcher() {
  const cfg = useSection("switcher");
  const booted = useConfig((s) => s.profile > 0);
  const [s, setS] = useState<State>({ open: false, index: 0, windows: [] });
  const [shown, setShown] = useState(false);
  useEffect(() => { if (booted) void native.switcherOptions({ on: cfg.on, group: cfg.group, minimized: cfg.minimized }).catch(() => {}); }, [booted, cfg.on, cfg.group, cfg.minimized]);
  useEffect(() => {
    const stop = on<{ open: boolean; index?: number; windows?: RunningWindow[] }>("switcher", (e) => {
      if (e.open) useRt.setState({ picker: null, more: null, menu: null, search: false, control: false, calendar: null });
      setS((o) => ({ open: e.open, index: e.index ?? o.index, windows: e.windows ?? o.windows }));
    });
    return () => void stop.then((f) => f());
  }, []);
  // The panel often opens under a resting pointer; only real movement selects.
  const rest = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { rest.current = null; }, [s.open]);
  const moved = (e: React.PointerEvent) => {
    rest.current ??= { x: e.screenX, y: e.screenY };
    return Math.hypot(e.screenX - rest.current.x, e.screenY - rest.current.y) > 8;
  };
  // A quick tap switches without showing anything, like Windows does.
  useEffect(() => {
    if (!s.open) return setShown(false);
    const t = setTimeout(() => { setShown(true); wake(700); }, 110);
    return () => clearTimeout(t);
  }, [s.open]);
  const a = workArea(), k = cfg.scale;
  const unit = { previews: 236 * k, icons: 116 * k, list: 460 * k }[cfg.layout];
  const cols = cfg.layout === "list" ? 1 : Math.min(s.windows.length, Math.max(1, Math.floor((a.w * 0.88) / (unit + 10))));
  const place: CSSProperties = cfg.place === "top" ? { top: a.y + 60 } : cfg.place === "bottom" ? { bottom: window.innerHeight - a.y - a.h + 100 } : { top: a.y + a.h / 2, translate: "-50% -50%" };
  return (
    <AnimatePresence>
      {shown && s.windows.length > 0 && (
        <motion.div key="sw" className="swwrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.09 } }} transition={{ duration: 0.12 }}>
          <div className="sw__dim" style={{ background: `rgb(0 0 0 / ${cfg.dim})` }} />
          <div className="sw__place" style={{ left: a.x + a.w / 2, ...place }}>
            <Glass hit solid="pop" radius={28} className={`sw sw--${cfg.layout}`} role="listbox" aria-label="Switch windows" style={{ "--u": `${unit}px`, "--k": k, gridTemplateColumns: `repeat(${cols}, ${unit}px)`, maxHeight: a.h * 0.8 } as CSSProperties}>
              {s.windows.map((w, i) => <Entry key={w.hwnd} w={w} i={i} on={i === s.index} cfg={cfg} moved={moved} />)}
            </Glass>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
