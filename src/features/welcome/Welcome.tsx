/** Full-screen presentation: the introduction and what's new. */
import { Bluetooth, Check, ChevronLeft, ChevronRight, Moon, Search as SearchIcon, Sun, SunMoon, Volume2, Wifi, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { PhoneImage } from "@/components/Phone";
import { funnel, reversed } from "@/core/funnel";
import { native } from "@/core/native";
import { endShow, NEWS, type Show } from "@/core/news";
import { useRt } from "@/core/runtime";
import { update, useSection } from "@/core/store";
import { wake } from "@/core/surfaces";
import { CallCard, DeviceCard, TimerCard } from "@/features/island/cards";

/** Counts up while the slide is shown, to drive its little film. */
function useBeat(ms: number) {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => x + 1), ms); return () => clearInterval(t); }, [ms]);
  return n;
}
const ink = { "--isl": "#fff", "--hue": "#b79cff" } as CSSProperties;
/** A stand-in for the island, with made-up content. */
function Pill({ w, h, notch, id, children }: { w: number; h: number; notch?: boolean; id: string; children?: ReactNode }) {
  const r = Math.min(h / 2, 32), up = notch ? 0 : r;
  return (
    <motion.div className="show__pill" initial={false} animate={{ y: notch ? 0 : 14 }}>
      <i className="isl__ear isl__ear--l" style={{ opacity: notch ? 1 : 0 }} /><i className="isl__ear isl__ear--r" style={{ opacity: notch ? 1 : 0 }} />
      <motion.div className="isl isl--black" style={ink} initial={false} animate={{ width: w, height: h, borderTopLeftRadius: up, borderTopRightRadius: up, borderBottomLeftRadius: r, borderBottomRightRadius: r }} transition={{ type: "spring", stiffness: 430, damping: 31, mass: 0.9 }}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={id} className="isl__view" inert style={{ width: w, height: h }} initial={{ opacity: 0, scale: 0.86, filter: "blur(6px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, scale: 0.9, filter: "blur(6px)" }} transition={{ duration: 0.24 }}>{children}</motion.div>
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
const Bars = () => <span className="isl__bars" data-on aria-hidden><i /><i /><i /><i /></span>;
const Art = () => <span className="isl__cover show__art" />;
const Screen = ({ children }: { children: ReactNode }) => <div className="show__screen">{children}</div>;

function TimerDemo() {
  const n = useBeat(1000), s = Math.max(0, 272 - n), small = n % 6 > 3;
  return (
    <Screen>
      <Pill id={small ? "s" : "b"} w={small ? 132 : 340} h={small ? 36 : 68}>
        {small ? <div className="isl__small"><span /><small className="isl__tag">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</small></div> : <TimerCard ms={s * 1000} total={300_000} paused={false} />}
      </Pill>
    </Screen>
  );
}
function CallDemo() {
  const n = useBeat(1000), id = useRt((s) => s.apps.find((a) => a.name === "Discord")?.id ?? null);
  return <Screen><Pill id="c" w={352} h={68}><CallCard app="Discord" icon={id} time={`12:${35 + (n % 20)}`} muted={n % 6 > 3} /></Pill></Screen>;
}
function BatteryDemo() {
  const idle = useBeat(1500) % 3 === 0;
  return <Screen><Pill id={idle ? "i" : "d"} w={idle ? 118 : 310} h={idle ? 34 : 62}>{!idle && <DeviceCard name="AirPods Pro" joined battery={75} />}</Pill></Screen>;
}
const Song = () => <div className="isl__music"><Art /><span>Your music</span><Bars /></div>;
function NotchDemo() {
  const shape = useSection("island").shape;
  return (
    <>
      <Screen><Pill id="m" w={260} h={42} notch={shape === "notch"}><Song /></Pill></Screen>
      <Choice label="Island shape" value={shape} options={[{ id: "pill", name: "Island" }, { id: "notch", name: "Notch" }]} onPick={(v) => update("island", { shape: v })} />
    </>
  );
}
function FunnelDemo() {
  const n = useBeat(1500), f = useMemo(() => funnel(300, 180, 150, 262), []), back = useMemo(() => reversed(f), [f]);
  return (
    <Screen>
      <motion.div className="show__win" initial={false} animate={{ ...(n % 2 ? f : back) }} transition={{ duration: 0.62, ease: "linear" }}><header><i /><i /><i /></header><p /><p /><p /></motion.div>
      <div className="show__tray" />
    </Screen>
  );
}
function DockDemo() {
  const items = useSection("dock").items, all = useRt((s) => s.apps), n = useBeat(420);
  const mine = items.filter((i) => all.some((a) => a.id === i)), ids = (mine.length > 3 ? mine : all.map((a) => a.id)).slice(0, 8);
  // The pointer that isn't there wanders to the end and back.
  const lap = Math.max(1, ids.length * 2 - 2), at = n % lap, focus = at < ids.length ? at : lap - at;
  const near = (i: number) => Math.max(0, 1 - Math.abs(i - focus) / 2);
  return <div className="show__dock">{ids.map((id, i) => <motion.span key={id} animate={{ scale: 1 + 0.5 * near(i), y: -14 * near(i) }} transition={{ type: "spring", stiffness: 260, damping: 24 }}><AppIcon id={id} size={54} /></motion.span>)}</div>;
}
function IslandDemo() {
  const n = useBeat(2100) % 4;
  const { w, h } = [{ w: 214, h: 36 }, { w: 244, h: 38 }, { w: 340, h: 68 }, { w: 310, h: 62 }][n];
  return (
    <Screen>
      <Pill id={`v${n}`} w={w} h={h}>
        {n === 0 ? <Song /> : n === 1 ? <div className="isl__line"><Volume2 size={17} /><span className="isl__meter"><i style={{ transform: "scaleX(0.6)" }} /></span><small>60</small></div> : n === 2 ? <TimerCard ms={272_000} total={300_000} paused={false} /> : <DeviceCard name="Headphones" joined battery={80} />}
      </Pill>
    </Screen>
  );
}
const WORDS = ["spotify", "timer 5", "2 + 2 * 10"];
function SearchDemo() {
  const n = useBeat(150);
  return <div className="show__search"><SearchIcon size={24} /><span>{WORDS[Math.floor(n / 18) % WORDS.length].slice(0, n % 18)}<i /></span></div>;
}
function ControlDemo() {
  const n = useBeat(1100);
  return (
    <div className="show__cc">
      <div data-on={n % 4 !== 0 || undefined}><span><Wifi size={19} /></span>Wi-Fi</div>
      <div data-on={n % 4 !== 2 || undefined}><span><Bluetooth size={19} /></span>Bluetooth</div>
      <div className="show__level"><Volume2 size={18} /><span><motion.i initial={false} animate={{ scaleX: [0.4, 0.8, 0.55][n % 3] }} transition={{ type: "spring", stiffness: 120, damping: 18 }} /></span></div>
    </div>
  );
}
function Choice<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: { id: T; name: string; icon?: ReactNode }[]; onPick: (v: T) => void }) {
  return <div className="show__choice" role="radiogroup" aria-label={label}>{options.map((o) => <button type="button" role="radio" key={o.id} aria-checked={value === o.id} onClick={() => onPick(o.id)}>{o.icon}{o.name}</button>)}</div>;
}
function LookDemo() {
  const mode = useSection("appearance").mode;
  return <><DockDemo /><Choice label="Appearance" value={mode} options={[{ id: "light", name: "Light", icon: <Sun size={16} /> }, { id: "dark", name: "Dark", icon: <Moon size={16} /> }, { id: "auto", name: "Like Windows", icon: <SunMoon size={16} /> }]} onPick={(v) => update("appearance", { mode: v })} /></>;
}
function PhoneDemo() {
  const p = useRt((s) => s.phone);
  return <motion.div className="show__phone" initial={{ y: 60, rotate: -6 }} animate={{ y: 0, rotate: 0 }} transition={{ type: "spring", stiffness: 90, damping: 14 }}><PhoneImage model={p?.model ?? null} height={250} /></motion.div>;
}

interface Slide { title: string; text: string; demo: ReactNode; keys?: string[] }
const SLIDES: Record<Show, Slide[]> = {
  intro: [
    { title: "This is Vitrine.", text: "A glass desktop for Windows. Here’s a quick tour.", demo: <DockDemo /> },
    { title: "Dock.", text: "Your apps, one click away. Drop a program on it to add it, or right-click it for options.", demo: <DockDemo /> },
    { title: "Search.", text: "Finds apps, files and settings. It also does sums and starts timers.", demo: <SearchDemo />, keys: ["Alt", "Space"] },
    { title: "Island.", text: "Music, volume, timers, calls and headphones. Rest the pointer on it to open it.", demo: <IslandDemo /> },
    { title: "Control.", text: "Wi-Fi, Bluetooth, sound and brightness in one place.", demo: <ControlDemo />, keys: ["Alt", "Shift", "C"] },
    { title: "iPhone.", text: "Pair it in Settings to see its battery when you open the island.", demo: <PhoneDemo /> },
    { title: "Yours.", text: "Pick a look now. The Appearance Studio changes everything else.", demo: <LookDemo />, keys: ["Alt", "Shift", "S"] },
  ],
  news: [
    { title: "What’s new.", text: "Vitrine 2.0 gives the island a lot more to do.", demo: <IslandDemo /> },
    { title: "Timers.", text: "Open the island and press the clock, or type \u201ctimer 5\u201d in Search.", demo: <TimerDemo /> },
    { title: "Calls.", text: "See how long you’ve been in a voice chat, jump back to it or mute your microphone.", demo: <CallDemo /> },
    { title: "Headphones.", text: "AirPods and other Bluetooth devices show their battery when they connect.", demo: <BatteryDemo /> },
    { title: "Or notch.", text: "Choose a shape. You can change it later in the Appearance Studio.", demo: <NotchDemo /> },
    { title: "Windows.", text: "Vitrine’s own windows now pour into the dock when you minimize them.", demo: <FunnelDemo /> },
  ],
};

function Deck({ show }: { show: Show }) {
  const slides = SLIDES[show], [i, setI] = useState(0), [dir, setDir] = useState(1);
  const last = i === slides.length - 1, next = useRef<HTMLButtonElement>(null);
  const go = useCallback((n: number) => { setDir(n); setI((x) => Math.max(0, Math.min(slides.length - 1, x + n))); }, [slides.length]);
  const done = useCallback(() => { endShow(); void native.releaseFocus().catch(() => {}); }, []);
  useEffect(() => {
    wake(900);
    void native.focus().then(() => next.current?.focus({ preventScroll: true })).catch(() => {});
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); done(); }
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [go, done]);
  const s = slides[i];
  return (
    <motion.div className="show" data-hit role="dialog" aria-modal aria-label={show === "intro" ? "Introduction" : "What's new"} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.25 } }} transition={{ duration: 0.45 }}>
      <button type="button" className="show__close" aria-label="Close" onClick={done}><X size={18} /></button>
      <AnimatePresence mode="wait">
        <motion.section key={i} className="show__page" aria-live="polite" initial={{ opacity: 0, x: dir * 70, filter: "blur(10px)" }} animate={{ opacity: 1, x: 0, filter: "blur(0px)" }} exit={{ opacity: 0, x: dir * -70, filter: "blur(10px)", transition: { duration: 0.16 } }} transition={{ type: "spring", stiffness: 210, damping: 27 }}>
          <h2>{s.title}</h2>
          <p className="show__text">{s.text}</p>
          {s.keys && <div className="show__keys">{s.keys.map((k) => <kbd key={k}>{k}</kbd>)}</div>}
          <div className="show__demo">{s.demo}</div>
        </motion.section>
      </AnimatePresence>
      <footer>
        <button type="button" className="show__nav" aria-label="Previous" disabled={!i} onClick={() => go(-1)}><ChevronLeft size={20} /></button>
        <div className="show__dots" role="img" aria-label={`Slide ${i + 1} of ${slides.length}`}>{slides.map((x, n) => <i key={x.title} data-on={n === i || undefined} />)}</div>
        <button type="button" ref={next} className="show__next" onClick={() => (last ? done() : go(1))}>{last ? (show === "intro" ? "Start using Vitrine" : "Done") : "Next"}{last ? <Check size={17} /> : <ChevronRight size={18} />}</button>
      </footer>
      {show === "news" && <small className="show__version">Version {NEWS.replace(/\.0$/, "")}</small>}
    </motion.div>
  );
}
export function Welcome() {
  const show = useRt((s) => s.show), covered = useRt((s) => s.fullscreen);
  return <AnimatePresence>{show && !covered && <Deck key={show} show={show} />}</AnimatePresence>;
}
