/** Full-screen presentation: the introduction and what's new. */
import { Bluetooth, Check, ChevronLeft, ChevronRight, Moon, Search as SearchIcon, Sun, SunMoon, Volume2, Wifi, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { PhoneImage } from "@/components/Phone";
import { native } from "@/core/native";
import { endShow, NEWS, type Show, slidesSince } from "@/core/news";
import { addWidget, newWidget } from "@/core/widgets";
import { Shell } from "@/features/widgets/faces";
import { useRt } from "@/core/runtime";
import { update, useConfig, useSection } from "@/core/store";
import { wake } from "@/core/surfaces";
import { DeviceCard, TimerCard } from "@/features/island/cards";
import { OfferCard } from "@/features/island/photos";
import { openWindow } from "@/core/wm";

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

const Song = () => <div className="isl__music"><Art /><span>Your music</span><Bars /></div>;
/** A picture that needs no file: hills under a sky, by day or by night. */
const Hills = ({ night, className }: { night?: boolean; className?: string }) => <span className={`hills ${className ?? ""}`} data-night={night || undefined} aria-hidden><i /><i /><i /></span>;
function PhotosDemo() {
  const n = useBeat(700) % 9, got = Math.min(1, n / 4), open = () => { endShow(); openWindow("settings", { props: { page: "phone" } }); };
  return (
    <>
      <Screen><Pill id={got < 1 ? "r" : "d"} w={352} h={got < 1 ? 92 : 124}><OfferCard o={{ id: "demo", from: "iPhone", count: 1, name: "Sunrise.jpg", total: 2_400_000, got: 2_400_000 * got, ready: got === 1, thumb: null }} art={<Hills />} more={0} busy={false} onAnswer={() => {}} /></Pill></Screen>
      <button type="button" className="show__side" onClick={open}>Set it up now</button>
    </>
  );
}
function NightDemo() {
  const night = useBeat(1900) % 2 === 1;
  return <div className="show__sky"><Hills /><motion.div initial={false} animate={{ opacity: night ? 1 : 0 }} transition={{ duration: 0.8 }}><Hills night /></motion.div><span className="show__mode">{night ? <Moon size={18} /> : <Sun size={18} />}{night ? "Dark" : "Light"}</span></div>;
}
function ScrollDemo() {
  const at = useBeat(1000) % 3, id = useRt((s) => (s.apps.find((a) => /chrome|edge|explorer/i.test(a.name)) ?? s.apps[0])?.id);
  return (
    <div className="show__scroll">
      <div>{[0, 1, 2].map((i) => <motion.span key={i} data-on={i === at || undefined} initial={false} animate={{ y: i === at ? -10 : 0, scale: i === at ? 1.05 : 1 }} transition={{ type: "spring", stiffness: 300, damping: 24 }}><Hills night={i === 1} /></motion.span>)}</div>
      <div className="show__dock">{id && <AppIcon id={id} size={62} />}</div>
    </div>
  );
}
function MoreDemo() {
  const all = useRt((s) => s.apps), open = useBeat(1500) % 2 === 1, ids = all.filter((a) => a.category !== "Documents & Links").slice(0, 9).map((a) => a.id);
  return (
    <div className="show__more">
      <motion.div className="show__dock" initial={false} animate={{ opacity: open ? 1 : 0, y: open ? 0 : 18, scale: open ? 1 : 0.9 }} transition={{ type: "spring", stiffness: 320, damping: 26 }}>{ids.slice(5).map((id) => <AppIcon key={id} id={id} size={46} />)}</motion.div>
      <div className="show__dock">{ids.slice(0, 5).map((id) => <AppIcon key={id} id={id} size={54} />)}<span className="show__etc"><i /><i /><i /></span></div>
    </div>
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

const CLOCKS = [{ id: "day", name: "Big day" }, { id: "digital", name: "Digital" }, { id: "stack", name: "Stacked" }, { id: "analog", name: "Analog" }];
function ClockDemo() {
  const bar = useSection("bar"), mine = useConfig((s) => s.config.widgets.list), [style, setStyle] = useState("day"), [added, setAdded] = useState<string | null>(null);
  const w = useMemo(() => newWidget("clock", { style, scale: style === "day" ? 0.9 : 1 }), [style]), there = mine.some((x) => x.id === added);
  return (
    <>
      <div className="show__sky show__sky--center"><Hills night /><Shell w={w} bar={bar} idle={false} /></div>
      <Choice label="Clock style" value={style} options={CLOCKS} onPick={setStyle} />
      <button type="button" className="show__side" disabled={there} onClick={() => setAdded(addWidget("clock", { style }))}>{there ? "Added to your wallpaper" : "Add it to my wallpaper"}</button>
    </>
  );
}
function MusicDemo() {
  const at = 0.2 + (useBeat(1000) % 40) / 60;
  return <div className="show__sky show__sky--center"><Hills night /><div className="wg" data-font="round" data-shadow style={{ fontSize: 17, color: "#fff" }}><div className="wg__music" data-style="disc" data-playing><span className="wg__cover"><span className="show__art" /></span><div><b>Your music</b><small>From any player</small><div className="wg__bar" style={{ "--at": at } as CSSProperties}><i /><u /></div></div></div></div></div>;
}
function KindsDemo() {
  const bar = useSection("bar"), n = useBeat(2600) % 2;
  const w = useMemo(() => [newWidget("calendar"), newWidget("pc", { panel: "dark" })], []);
  return <div className="show__sky show__sky--center"><Hills /><AnimatePresence mode="wait"><motion.div key={n} className="show__face" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.25 }}><Shell w={w[n]} bar={bar} idle={false} base={15} /></motion.div></AnimatePresence></div>;
}

interface Slide { since: string; title: string; text: string; demo: ReactNode; keys?: string[] }
const SLIDES: Record<Show, Slide[]> = {
  intro: [
    { since: "", title: "This is Vitrine.", text: "A glass desktop for Windows. Here’s a quick tour.", demo: <DockDemo /> },
    { since: "", title: "Dock.", text: "Your apps, one click away. Drop a program on it to add it, or right-click it for options.", demo: <DockDemo /> },
    { since: "", title: "Search.", text: "Finds apps, files and settings. It also does sums and starts timers.", demo: <SearchDemo />, keys: ["Alt", "Space"] },
    { since: "", title: "Island.", text: "Music, volume, timers, calls and headphones. Rest the pointer on it to open it.", demo: <IslandDemo /> },
    { since: "", title: "Control.", text: "Wi-Fi, Bluetooth, sound and brightness in one place.", demo: <ControlDemo />, keys: ["Alt", "Shift", "C"] },
    { since: "", title: "iPhone.", text: "Pair it in Settings to see its battery, and send photos to this PC.", demo: <PhoneDemo /> },
    { since: "", title: "Yours.", text: "Pick a look now. The Appearance Studio changes everything else.", demo: <LookDemo />, keys: ["Alt", "Shift", "S"] },
  ],
  news: [
    { since: "2.4.0", title: "Every app.", text: "Anything with an open window now shows in the dock, even programs that aren’t in the Start menu.", demo: <DockDemo /> },
    { since: "2.3.0", title: "More apps.", text: "Apps that don’t fit in the dock now wait behind a ... button. Choose how many stay in Appearance Studio, under Dock.", demo: <MoreDemo /> },
    { since: "2.2.0", title: "Widgets.", text: "Put a clock, music, weather and more on your wallpaper, behind your windows.", demo: <KindsDemo /> },
    { since: "2.2.0", title: "Clock.", text: "Pick a style and add it. Drag it on the desktop to move it, or right-click it to edit.", demo: <ClockDemo /> },
    { since: "2.2.0", title: "Music.", text: "The song that’s playing, with its cover and controls. Find all widgets in Settings.", demo: <MusicDemo /> },
    { since: "2.1.0", title: "Photos.", text: "Send them from your iPhone and accept them on the island. No cable, no app.", demo: <PhotosDemo /> },
    { since: "2.1.0", title: "Day and night.", text: "Give dark mode its own wallpaper in the Appearance Studio.", demo: <NightDemo /> },
    { since: "2.1.0", title: "Scroll.", text: "Scroll on a dock icon to go through its windows, then click to open one.", demo: <ScrollDemo /> },
  ],
};

function Deck({ show }: { show: Show }) {
  const slides = useMemo(() => (show === "news" ? slidesSince(SLIDES.news) : SLIDES[show]), [show]), [i, setI] = useState(0), [dir, setDir] = useState(1);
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
