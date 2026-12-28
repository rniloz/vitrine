import { Ellipsis, LayoutGrid, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { Glass, RefractionContext, useTheme } from "@/components/Glass";
import { activate, appMenu, attempt } from "@/core/actions";
import { importApps, stepWindow, visibleApps, windowsOf } from "@/core/apps";
import { startDrag, useDnd, wasDragged } from "@/core/dnd";
import { toneAt } from "@/core/backdrop";
import { contrast, mix, onColor } from "@/core/color";
import { dateText, timeText, useNow } from "@/core/clock";
import { native } from "@/core/native";
import { toggleCalendar } from "../bar/Calendar";
import { openMenu, useRt } from "@/core/runtime";
import { magnify, spring, type Spring, step } from "@/core/spring";
import { flushAll, update, useSection } from "@/core/store";
import { wake } from "@/core/surfaces";
import { css, dockVars } from "@/core/theme";
import { closeMore, More } from "./More";
import { closeWindow, openWindow, stepAside, useWm, workArea } from "@/core/wm";

interface Item { key: string; kind: "app" | "tool" | "sep" | "clock"; label: string; id?: string; pinned?: boolean; dots?: number; active?: boolean; body?: ReactNode; open?: (e: React.MouseEvent) => void; menu?: (e: React.MouseEvent) => void }
interface Phys { size: Spring; pos: Spring; seen: boolean }

function Clock({ vertical }: { vertical: boolean }) {
  const f = useSection("bar");
  const now = useNow(f.seconds);
  const date = dateText(now, f, vertical);
  return <span className="clock"><b>{timeText(now, f)}</b>{date && <small>{date}</small>}</span>;
}
const Tool = ({ icon: Icon }: { icon: typeof Search }) => <span className="dock__tool"><Icon size="46%" strokeWidth={1.9} /></span>;
/** Length of the clock for a given icon size. */
const clockLength = (s: number, vertical: boolean) => (vertical ? s : 92 * Math.max(0.8, Math.min(1.2, s / 46)));

export function Dock() {
  const d = useSection("dock");
  const theme = useTheme();
  const byId = useRt((s) => s.byId);
  const running = useRt((s) => s.running);
  const launching = useRt((s) => s.launching);
  const forcedHidden = useRt((s) => s.dockHidden);
  const busy = useRt((s) => !!s.menu || !!s.picker || s.control || s.search || !!s.calendar || !!s.more);
  const bar = useSection("bar"); // its height moves the dock
  const bin = useBin(d.showBin);
  const metrics = useRt((s) => s.metrics);
  const wins = useWm((s) => s.wins);
  const drag = useDnd((s) => s.drag);
  const over = useDnd((s) => s.over);

  const vertical = d.edge === "left" || d.edge === "right";
  const max = d.magnify;

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    const tool = (key: string, label: string, icon: typeof Search, open: Item["open"], menu?: Item["menu"], active?: boolean) => out.push({ key, kind: "tool", label, body: <Tool icon={icon} />, open, menu, dots: active ? 1 : 0, active });
    const libOpen = wins.some((w) => w.kind === "library");
    if (d.showStart) out.push({ key: "start", kind: "tool", label: "Start", body: <span className="dock__tool dock__start"><i /><i /><i /><i /></span>, open: () => void attempt(native.action("start")) });
    if (d.showLibrary) tool("library", "App Library", LayoutGrid, () => toggleLibrary(), undefined, libOpen);
    if (d.showSearch) tool("search", "Search", Search, () => useRt.setState((s) => ({ search: !s.search, control: false })));
    const start = out.length;
    const add = (id: string, pinned: boolean) => {
      const app = byId.get(id);
      if (!app) return;
      const w = windowsOf(app, running);
      out.push({ key: id, id, kind: "app", label: app.name, pinned, dots: w.length, active: w.some((x) => x.foreground), open: (e) => void activate(app, e.currentTarget.getBoundingClientRect()), menu: (e) => { useRt.setState({ picker: null }); appMenu(app, e); } });
    };
    d.items.forEach((id) => add(id, true));
    const open = [...byId.values()].filter((a) => !d.items.includes(a.id) && a.category !== "Documents & Links" && windowsOf(a, running).length);
    const claimed = new Set<number>();
    const extra = open.filter((a) => { const w = windowsOf(a, running); const fresh = w.some((x) => !claimed.has(x.hwnd)); w.forEach((x) => claimed.add(x.hwnd)); return fresh; });
    if (extra.length && d.items.length) out.push({ key: "sep-run", kind: "sep", label: "" });
    extra.forEach((a) => add(a.id, false));
    if (out.length > start && start) out.splice(start, 0, { key: "sep-apps", kind: "sep", label: "" });
    const min = wins.filter((w) => w.minimized && w.kind !== "library");
    if (d.showControl || d.showBin || d.showClock || min.length) out.push({ key: "sep-end", kind: "sep", label: "" });
    if (d.showControl) tool("control", "Control Center", SlidersHorizontal, () => useRt.setState((s) => ({ control: !s.control, controlTop: false, search: false, calendar: null })));
    if (d.showBin) tool("bin", bin.items ? `Recycle Bin, ${bin.items} item${bin.items === 1 ? "" : "s"}` : "Recycle Bin", Trash2, () => void attempt(native.action("recycle-open")), (e) => openMenu(e.clientX, e.clientY, [
      { label: "Open", run: () => void attempt(native.action("recycle-open")) },
      { label: "Empty Recycle Bin", icon: Trash2, danger: true, disabled: !bin.items, note: "Windows asks first", run: () => void native.action("recycle-empty").catch(() => {}).then(bin.refresh) },
    ], "Recycle Bin"));
    if (d.showClock) out.push({ key: "clock", kind: "clock", label: "", body: <Clock vertical={vertical} />, open: (e) => toggleCalendar(e.currentTarget.getBoundingClientRect()), menu: (e) => openMenu(e.clientX, e.clientY, [
      { label: "Notifications and calendar", run: () => void attempt(native.action("notifications")) },
      { label: "Windows quick settings", run: () => void attempt(native.action("quick-settings")) },
      { label: "Show tray icons for 10 seconds", run: () => void attempt(native.peekTaskbar(10)) },
    ], "Windows") });
    return out;
  }, [d, byId, running, wins, bin, vertical]);

  // Too many apps for the screen: icons shrink a little, then the last apps
  // move behind a "..." button. Leaves room for the length magnification adds.
  const { flow, extra, fit } = useMemo(() => {
    const all = items.filter((i) => !(drag?.source === "dock" && i.key === drag.id));
    const apps = all.filter((i) => i.kind === "app"), area = workArea();
    const scaleOf = (list: Item[]) => {
      const [s, g] = [d.iconSize * d.scale, d.spacing * d.scale];
      const icons = list.filter((i) => i.kind === "app" || i.kind === "tool").length, clock = list.some((i) => i.kind === "clock") ? clockLength(s, vertical) : 0;
      const need = icons * s + clock + Math.max(0, list.length - 1) * g + d.padding * d.scale * 2 + s * (max - 1) * 2.6;
      return ((vertical ? area.h : area.w) - 24) / need;
    };
    const first = (n: number) => {
      if (n >= apps.length) return all;
      const rest = apps.slice(n), gone = new Set(rest), list = all.filter((i) => !gone.has(i));
      const more: Item = { key: "more", kind: "tool", label: `${rest.length} more app${rest.length === 1 ? "" : "s"}`, body: <Tool icon={Ellipsis} />, dots: rest.some((i) => i.dots) ? 1 : 0, active: rest.some((i) => i.active), open: (e) => { const at = e.currentTarget.getBoundingClientRect(); useRt.setState((s) => ({ more: s.more ? null : at, picker: null, control: false, search: false, calendar: null })); } };
      list.splice(list.findLastIndex((i) => i.kind === "app") + 1, 0, more);
      // Without running apps after it, their separator has nothing to separate.
      return list.filter((i, k) => i.key !== "sep-run" || list[k + 1]?.kind === "app");
    };
    const n = visibleApps(apps.length, d.maxApps, (k) => scaleOf(first(k)) >= 0.85), flow = first(n);
    return { flow, extra: apps.slice(n).map((i) => ({ ...i, id: i.id! })), fit: Math.max(0.35, Math.min(1, scaleOf(flow))) };
    // The bar and the screen decide how much room workArea() finds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, drag?.id, drag?.source, d, vertical, max, metrics, bar]);
  const S = d.iconSize * d.scale * fit, gap = d.spacing * d.scale * fit, pad = d.padding * d.scale * fit;
  const thick = S + pad * 2, CLOCK = clockLength(S, vertical);
  const root = useRef<HTMLDivElement>(null), pill = useRef<HTMLDivElement>(null), reach = useRef<HTMLDivElement>(null), tip = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const phys = useRef(new Map<string, Phys>());
  const pointer = useRef<number | null>(null);
  const hide = useRef(spring(0)), length = useRef(spring(0));
  const frame = useRef(0), prev = useRef(0);
  const [hover, setHover] = useState<string | null>(null);
  const [inside, setInside] = useState(false);
  const hidden = forcedHidden || (d.autoHide && !inside && !busy && !drag);

  const run = useCallback(() => { if (!frame.current) { prev.current = performance.now(); frame.current = requestAnimationFrame((t) => tickRef.current(t)); } }, []);
  const tickRef = useRef<(t: number) => void>(() => {});
  tickRef.current = (now) => {
    const dt = Math.max(0.001, (now - prev.current) / 1000);
    prev.current = now;
    const still = document.documentElement.dataset.reduced === "";
    const a = workArea();
    const span = vertical ? a.h : a.w;
    const base = (i: Item) => (i.kind === "sep" ? 1 : i.kind === "clock" ? CLOCK : S);
    // Dragging an app over the dock opens a gap at the insertion point.
    const appsAt = flow.map((i, n) => (i.pinned ? n : -1)).filter((n) => n >= 0);
    const overDock = drag && over === "dock";
    const gapAt = overDock ? useDnd.getState().dockIndex : null;
    const gapPos = gapAt === null ? -1 : appsAt.length ? (gapAt < appsAt.length ? appsAt[gapAt] : appsAt[appsAt.length - 1] + 1) : flow.findIndex((i) => i.key === "sep-end");

    let rest = 0;
    const centers = flow.map((i, n) => {
      if (n === gapPos) rest += S + gap;
      const c = rest + base(i) / 2;
      rest += base(i) + gap;
      return c;
    });
    if (gapPos === flow.length) rest += S + gap;
    rest = Math.max(0, rest - gap);
    const mid = pointer.current === null ? null : pointer.current - (vertical ? pillCenter().y : pillCenter().x) + rest / 2;

    let moving = false;
    const soft = (s: Spring, k?: number, c?: number) => { if (still) { s.x = s.to; s.v = 0; } else if (step(s, dt, k, c)) moving = true; };
    let total = 0;
    flow.forEach((i, n) => {
      let p = phys.current.get(i.key);
      if (!p) phys.current.set(i.key, (p = { size: spring(i.kind === "sep" || phys.current.size === 0 ? 1 : 0.01), pos: spring(0), seen: false }));
      const mag = i.kind === "app" || i.kind === "tool";
      p.size.to = mid !== null && mag && !drag ? magnify(mid - centers[n], S * 2.9, max) : 1;
      soft(p.size);
      if (n === gapPos) total += S + gap;
      p.pos.to = total;
      total += base(i) * (i.kind === "sep" ? 1 : p.size.x) + gap;
    });
    if (gapPos === flow.length) total += S + gap;
    total = Math.max(0, total - gap);
    for (const k of phys.current.keys()) if (!flow.some((i) => i.key === k)) phys.current.delete(k);

    const min = (span * d.length) / 100 - pad * 2;
    length.current.to = Math.max(total, min);
    if (length.current.x === 0) length.current.x = length.current.to;
    // While magnifying, the pill must track the icons exactly; otherwise it glides.
    if (mid !== null) { length.current.x = length.current.to; length.current.v = 0; } else soft(length.current, 380, 34);
    const len = length.current.x + pad * 2;
    hide.current.to = hidden ? 1 : 0;
    soft(hide.current, 260, 30);

    const free = span - len;
    const start = (vertical ? a.y : a.x) + (d.align === "center" ? free / 2 : d.align === "start" ? Math.min(d.margin, free / 2) : free - Math.min(d.margin, free / 2));
    const off = hide.current.x * (thick + d.margin + 14);
    const cross = { bottom: a.y + a.h - d.margin - thick + off, top: a.y + d.margin - off, left: a.x + d.margin - off, right: a.x + a.w - d.margin - thick + off }[d.edge];
    const el = pill.current!;
    el.style.width = `${vertical ? thick : len}px`;
    el.style.height = `${vertical ? len : thick}px`;
    root.current!.style.transform = vertical ? `translate(${cross}px, ${start}px)` : `translate(${start}px, ${cross}px)`;
    root.current!.style.visibility = hide.current.x > 0.98 ? "hidden" : "visible";

    // Magnified icons rise out of the pill, so the clickable area grows with them.
    const room = mid !== null ? S * (max - 1) + 8 : 0;
    Object.assign(reach.current!.style, vertical ? { width: `${thick + room}px`, height: `${len}px`, left: d.edge === "right" ? `${-room}px` : "0", top: "0" } : { height: `${thick + room}px`, width: `${len}px`, top: d.edge === "bottom" ? `${-room}px` : "0", left: "0" });

    const lead = pad + (length.current.x - total) / 2;
    flow.forEach((i) => {
      const p = phys.current.get(i.key)!, node = nodes.current.get(i.key);
      if (!p.seen) { p.pos.x = p.pos.to; p.seen = true; }
      if (mid !== null && !drag) { p.pos.x = p.pos.to; p.pos.v = 0; } else soft(p.pos, 460, 36);
      if (!node) return;
      const m = p.size.x, at = lead + p.pos.x;
      node.style.transform = vertical ? `translate(${pad}px, ${at}px)` : `translate(${at}px, ${pad}px)`;
      const inner = node.firstElementChild as HTMLElement;
      if (i.kind === "app" || i.kind === "tool") inner.style.transform = `scale(${m / max})`;
      node.style.opacity = String(Math.min(1, m * 1.4));
      if (i.key === hover && tip.current) {
        const c = at + (S * m) / 2, lift = S * (m - 1) + 12;
        tip.current.style.transform = { bottom: `translate(calc(${c}px - 50%), calc(${pad - lift}px - 100%))`, top: `translate(calc(${c}px - 50%), ${pad + S + lift}px)`, left: `translate(${pad + S + lift}px, calc(${c}px - 50%))`, right: `translate(calc(${pad - lift}px - 100%), calc(${c}px - 50%))` }[d.edge];
      }
    });
    wake(120);
    frame.current = moving ? requestAnimationFrame((t) => tickRef.current(t)) : 0;
  };
  const pillCenter = () => {
    const a = workArea(), len = length.current.x + pad * 2, span = vertical ? a.h : a.w, free = span - len;
    const c = (vertical ? a.y : a.x) + (d.align === "center" ? span / 2 : d.align === "start" ? Math.min(d.margin, free / 2) + len / 2 : span - Math.min(d.margin, free / 2) - len / 2);
    return { x: c, y: c };
  };
  // Every render may change targets; the loop stops itself once settled.
  useLayoutEffect(() => run());
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useEffect(() => {
    if (!drag) return;
    const apps = flow.filter((i) => i.pinned);
    const main = vertical ? drag.y : drag.x;
    let idx = 0;
    for (const i of apps) {
      const r = nodes.current.get(i.key)?.getBoundingClientRect();
      if (r && main > (vertical ? r.y + r.height / 2 : r.x + r.width / 2)) idx++;
    }
    if (useDnd.getState().dockIndex !== idx) useDnd.setState({ dockIndex: idx });
  }, [drag, flow, vertical]);

  const enter = (e: React.PointerEvent) => {
    pointer.current = vertical ? e.clientY : e.clientX;
    if (!inside) setInside(true);
    run();
  };
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const leave = useCallback(() => {
    pointer.current = null;
    setHover(null);
    clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => setInside(false), 450);
    run();
  }, [run]);
  useEffect(() => {
    window.addEventListener("vitrine:pointer-out", leave);
    return () => window.removeEventListener("vitrine:pointer-out", leave);
  }, [leave]);

  useRt((s) => s.tones);
  const liveTone = useRt((s) => s.liveTone);
  const tint = d.ownGlass ? d.color : theme.tint, clear = d.ownGlass ? d.glass.transparency : theme.glass.transparency;
  const zone = ({ bottom: [0.2, 0.9, 0.8, 1], top: [0.2, 0, 0.8, 0.1], left: [0, 0.2, 0.06, 0.8], right: [0.94, 0.2, 1, 0.8] } satisfies Record<string, [number, number, number, number]>)[d.edge] as [number, number, number, number];
  const tone = liveTone ?? toneAt(...zone), under = tone && mix(tint, tone, clear);
  // Keep the theme ink while it reads well; otherwise switch to black or white.
  const ink = under && contrast(under, theme.icon) < 3.2 ? onColor(under) : theme.icon;

  // Scrolling on a running app walks through its windows; a click opens the chosen one.
  const rolled = useRef({ by: 0, at: 0 });
  const scroll = (i: Item, e: React.WheelEvent) => {
    const s = useRt.getState(), app = i.id ? s.byId.get(i.id) : undefined;
    if (!app || !i.dots || drag || s.menu) return;
    const now = performance.now(), roll = rolled.current, d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    // Touchpads send many small steps, a wheel one big one.
    if (now - roll.at > 250 || roll.by * d < 0) roll.by = 0;
    roll.at = now;
    roll.by += e.deltaMode ? d * 40 : d;
    if (Math.abs(roll.by) < 50) return;
    const by = roll.by > 0 ? 1 : -1;
    roll.by = 0;
    const next = stepWindow(windowsOf(app, s.running), s.picker?.id === app.id ? s.picker.sel : undefined, by), r = e.currentTarget.getBoundingClientRect();
    if (next) useRt.setState({ picker: { ...(s.picker?.id === app.id ? s.picker : { id: app.id, x: r.x + r.width / 2, y: r.y + r.height / 2 }), hover: true, sel: next.hwnd } });
  };
  const press = (i: Item, e: React.MouseEvent) => {
    const p = useRt.getState().picker;
    if (i.key !== "more") closeMore();
    if (!i.id || p?.id !== i.id || !p.sel) return i.open?.(e);
    useRt.setState({ picker: null });
    stepAside();
    void attempt(native.windowAction(p.sel, "focus"));
  };
  // Resting on a running app shows its windows, like the taskbar does.
  const hoverItem = flow.find((i) => i.key === hover);
  const peekId = d.hoverPreview && !drag && hoverItem?.dots ? hoverItem.id : undefined;
  useEffect(() => {
    if (!peekId) return;
    const t = setTimeout(() => {
      const s = useRt.getState(), r = nodes.current.get(peekId)?.getBoundingClientRect();
      if (r && !s.menu && !s.control && !s.search && !s.calendar && (!s.picker || (s.picker.hover && s.picker.id !== peekId))) useRt.setState({ picker: { id: peekId, x: r.x + r.width / 2, y: r.y + r.height / 2, hover: true } });
    }, 550);
    return () => clearTimeout(t);
  }, [peekId]);
  const picking = useRt((s) => !!s.picker);
  const opened = useRt((s) => !!s.more);
  const label = picking || (opened && hover === "more") ? undefined : hoverItem?.label;
  return (
    <>
      {d.autoHide && hidden && !forcedHidden && <div data-hit className={`dock__strip dock__strip--${d.edge}`} onPointerEnter={() => { clearTimeout(leaveTimer.current); setInside(true); }} />}
      <div ref={root} className="dock" data-edge={d.edge} data-dots={d.indicatorStyle} data-launch={d.launchEffect} style={{ ...css(dockVars(d, theme)), "--ink": ink } as CSSProperties} onPointerMove={(e) => { clearTimeout(leaveTimer.current); enter(e); }} onPointerLeave={leave}
        onContextMenu={(e) => { e.preventDefault(); if (e.target === reach.current || (e.target as HTMLElement).closest(".dock__pill")) dockMenu(e); }}>
        <div ref={reach} data-hit data-drop="dock" data-files="dock" className="dock__reach" />
        <RefractionContext.Provider value={d.ownGlass ? d.glass.refraction : null}><Glass innerRef={pill} className="dock__pill" radius={Math.min(d.radius * d.scale, thick / 2)} data-over={over === "dock" || undefined} /></RefractionContext.Provider>
        <div className="dock__items" role="toolbar" aria-label="Dock" aria-orientation={vertical ? "vertical" : "horizontal"}>
          {flow.map((i) => i.kind === "sep" ? (
            <span key={i.key} ref={(n) => void (n ? nodes.current.set(i.key, n) : nodes.current.delete(i.key))} className="dock__sep" style={vertical ? { width: S, height: 1 } : { height: S, width: 1 }}><i /></span>
          ) : (
            <button type="button" key={i.key} ref={(n) => void (n ? nodes.current.set(i.key, n) : nodes.current.delete(i.key))} className="dock__item" data-kind={i.kind} data-active={i.active || undefined} data-launching={(i.id && launching[i.id]) || undefined}
              style={{ width: i.kind === "clock" ? CLOCK : S, height: S, "--z": S * max } as CSSProperties & Record<string, unknown> as CSSProperties} aria-label={i.kind === "clock" ? "Clock, opens calendar" : i.label}
              onPointerEnter={() => setHover(i.key)} onFocus={(e) => e.currentTarget.matches(":focus-visible") && setHover(i.key)} onBlur={() => setHover(null)}
              onPointerDown={(e) => i.id && startDrag(e, i.id, i.pinned ? "dock" : "library", S)}
              onWheel={(e) => scroll(i, e)}
              onClick={(e) => { if (!wasDragged()) press(i, e); }}
              onContextMenu={(e) => { if (i.menu) { e.preventDefault(); e.stopPropagation(); setHover(null); i.menu(e); } }}>
              <span className="dock__zoom" style={i.kind === "clock" ? undefined : { width: S * max, height: S * max }}><span className="dock__bounce">{i.id ? <AppIcon id={i.id} size={S * max} /> : i.kind === "tool" ? <span className="dock__toolwrap" style={{ width: S, height: S, transform: `scale(${max})` }}>{i.body}</span> : i.body}</span></span>
              {d.indicators && !!i.dots && i.kind !== "clock" && <span className="dock__dots">{Array.from({ length: Math.min(3, i.dots) }, (_, n) => <i key={n} />)}</span>}
            </button>
          ))}
        </div>
        {d.labels && <div ref={tip} className="dock__tip" data-show={(label && !drag) || undefined}><Glass radius={11} lens={false} solid="pop">{label ?? " "}</Glass></div>}
      </div>
      <More apps={extra} />
    </>
  );
}
export function toggleLibrary() {
  const { wins, active, aside } = useWm.getState();
  const w = wins.find((x) => x.kind === "library");
  if (w && active === w.id && !w.minimized && !aside) return closeWindow(w.id);
  openWindow("library");
}
function dockMenu(e: React.MouseEvent) {
  const edge = (id: "bottom" | "top" | "left" | "right", label: string) => ({ label, run: () => update("dock", { edge: id }) });
  openMenu(e.clientX, e.clientY, [
    edge("bottom", "Move to bottom"), edge("top", "Move to top"), edge("left", "Move to left"), edge("right", "Move to right"),
    { label: "", separator: true },
    { label: "Turn auto-hide on or off", run: () => update("dock", (d) => ({ autoHide: !d.autoHide })) },
    { label: "Add an app from a file", run: () => void pickApps().then((ids) => update("dock", (d) => ({ items: [...new Set([...d.items, ...ids])] }))) },
    { label: "Desktop widgets", run: () => openWindow("settings", { props: { page: "widgets" } }) },
    { label: "Customize dock", run: () => openWindow("studio", { props: { page: "dock" } }) },
    { label: "Settings", run: () => openWindow("settings") },
    { label: "", separator: true },
    { label: "Show the Windows taskbar for 10 seconds", run: () => void attempt(native.peekTaskbar(10)) },
    { label: "Open Task Manager", run: () => void attempt(native.action("task-manager")) },
    { label: "Quit Vitrine", run: () => void flushAll().then(() => native.quit()) },
  ], "Dock");
}
export async function pickApps(): Promise<string[]> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: true, title: "Add apps", filters: [{ name: "Programs and shortcuts", extensions: ["exe", "lnk", "url", "appref-ms", "msc"] }] });
  return r ? importApps(r) : [];
}
function useBin(on: boolean) {
  const [items, setItems] = useState(0);
  const refresh = useCallback(() => void native.status(["recycle"]).then((s) => setItems(s.recycle.value?.items ?? 0)).catch(() => {}), []);
  useEffect(() => {
    if (!on) return;
    refresh();
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [on, refresh]);
  return useMemo(() => ({ items, refresh }), [items, refresh]);
}
