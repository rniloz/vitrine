import { Bluetooth, CircleAlert, Info, Lock, Music, Palette, Pause, Play, Search, SkipBack, SkipForward, SlidersHorizontal, Volume1, Volume2, VolumeX } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { Glass } from "@/components/Glass";
import { PhoneImage, phoneLine, Ring } from "@/components/Phone";
import { activate, attempt } from "@/core/actions";
import { dateText, timeText, useNow } from "@/core/clock";
import { clamp } from "@/core/color";
import { native, type Phone } from "@/core/native";
import { dismissToast, openMenu, type Toast, useRt } from "@/core/runtime";
import { update, useSection } from "@/core/store";
import { wake } from "@/core/surfaces";
import { openWindow, workArea } from "@/core/wm";
import { type Moment, type Song, useMoment, useSong } from "./useIsland";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const Bars = ({ playing }: { playing: boolean }) => <span className="isl__bars" data-on={playing || undefined} aria-hidden><i /><i /><i /><i /></span>;
const Cover = ({ src, size }: { src: string | null; size: number }) => <span className="isl__cover" style={{ width: size, height: size, borderRadius: size * 0.26 }}>{src ? <img src={src} alt="" /> : <Music size={size * 0.5} />}</span>;

function Progress({ s }: { s: Song }) {
  const now = useNow(true).getTime();
  if (s.position === null || !s.duration) return null;
  const at = clamp(s.position + (s.playing ? Math.max(0, now - s.at) / 1000 : 0), 0, s.duration);
  return <div className="isl__progress" role="progressbar" aria-label="Song progress" aria-valuemin={0} aria-valuemax={Math.round(s.duration)} aria-valuenow={Math.round(at)} aria-valuetext={`${mmss(at)} of ${mmss(s.duration)}`}><small>{mmss(at)}</small><span><i style={{ transform: `scaleX(${at / s.duration})` }} /></span><small>-{mmss(s.duration - at)}</small></div>;
}
function SongCard({ s, cover, refresh }: { s: Song; cover: string | null; refresh: () => void }) {
  const player = useRt((r) => r.apps.find((a) => a.aumid && a.aumid.toLowerCase() === s.app.toLowerCase()));
  const act = (a: "toggle" | "next" | "prev") => () => void attempt(native.media(a)).then(() => setTimeout(refresh, 250));
  return (
    <div className="isl__song">
      <Cover src={cover} size={56} />
      <button type="button" className="isl__title" disabled={!player} title={player ? `Open ${player.name}` : undefined} onClick={() => player && void activate(player)}><b>{s.title}</b><small>{s.artist}</small></button>
      <Bars playing={s.playing} />
      <Progress s={s} />
      <div className="isl__transport">
        <button type="button" aria-label="Previous" disabled={!s.canPrev} onClick={act("prev")}><SkipBack size={20} fill="currentColor" /></button>
        <button type="button" aria-label={s.playing ? "Pause" : "Play"} onClick={act("toggle")}>{s.playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}</button>
        <button type="button" aria-label="Next" disabled={!s.canNext} onClick={act("next")}><SkipForward size={20} fill="currentColor" /></button>
      </div>
    </div>
  );
}
function Glance({ close }: { close: () => void }) {
  const f = useSection("bar");
  const now = useNow(f.seconds);
  const b = (label: string, icon: React.ReactNode, run: () => void) => <button type="button" aria-label={label} title={label} onClick={() => { close(); run(); }}>{icon}</button>;
  return (
    <div className="isl__glance"><div><b>{timeText(now, f)}</b><small>{dateText(now, { ...f, weekday: true, date: true })}</small></div>
      {b("Search", <Search size={18} />, () => useRt.setState({ search: true, control: false }))}{b("Control Center", <SlidersHorizontal size={18} />, () => useRt.setState({ control: true, controlTop: true, search: false }))}{b("Appearance Studio", <Palette size={18} />, () => openWindow("studio"))}{b("Lock", <Lock size={18} />, () => void attempt(native.action("lock")))}</div>
  );
}
function PhoneCard({ p, state }: { p: Phone; state: string }) {
  return <div className="isl__phone"><PhoneImage model={p.model} height={50} /><div><b>{p.name}</b><small>{phoneLine(p, state)}</small></div>{p.battery !== null && <Ring value={p.battery} />}</div>;
}
function MomentLine({ m }: { m: Moment }) {
  if (m.kind === "device") return <div className="isl__line"><Bluetooth size={16} /><b>{m.name}</b><small>{m.joined ? "Connected" : "Disconnected"}</small></div>;
  if (m.kind === "phone") return <PhoneCard p={m.phone} state={m.joined ? "Connected" : "Battery low"} />;
  const I = m.muted || m.level === 0 ? VolumeX : m.level < 0.5 ? Volume1 : Volume2;
  const shown = m.muted ? 0 : m.level;
  return <div className="isl__line"><I size={17} /><span className="isl__meter" role="meter" aria-label="Volume" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown * 100)}><i style={{ transform: `scaleX(${shown})` }} /></span><small>{m.muted ? "Muted" : Math.round(shown * 100)}</small></div>;
}
/** Room a message needs, estimated from its length so the pill can grow to fit. */
export function messageSize(text: string): { w: number; h: number } {
  const w = clamp(text.length * 7 + 74, 220, 440);
  const lines = Math.ceil((text.length * 6.9) / (w - 74));
  return { w, h: lines < 2 ? 38 : 22 + lines * 18 };
}

export function Island() {
  const cfg = useSection("island"), bar = useSection("bar"), dock = useSection("dock");
  useRt((s) => s.metrics);
  const fullscreen = useRt((s) => s.fullscreen);
  const { song, cover, refresh } = useSong(cfg.on && cfg.music);
  const moment = useMoment(cfg);
  const found = useRt((s) => s.phone), phone = cfg.phone ? found : null;
  const toast = useRt((s): Toast | undefined => s.toasts[s.toasts.length - 1]);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const later = useCallback((v: boolean, ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(v), ms); }, []);
  const close = useCallback(() => { clearTimeout(timer.current); setOpen(false); }, []);
  useEffect(() => {
    const out = () => later(false, 160);
    window.addEventListener("vitrine:pointer-out", out);
    return () => { window.removeEventListener("vitrine:pointer-out", out); clearTimeout(timer.current); };
  }, [later]);

  const message = cfg.messages ? toast : undefined;
  const view = moment?.kind === "volume" && !open ? "moment" : message ? "message" : open ? (song ? "song" : "glance") : moment ? "moment" : song?.playing ? "music" : "idle";
  useEffect(() => wake(900), [view, message?.id]);
  if (!cfg.on) return null;
  const extra = phone ? 66 : 0;
  const size = {
    message: message ? messageSize(message.text) : { w: 0, h: 0 }, song: { w: 372, h: (song?.duration ? 172 : 142) + extra }, glance: { w: 372, h: 78 + extra },
    moment: moment?.kind === "phone" ? { w: 300, h: 60 } : { w: moment?.kind === "device" ? 300 : 244, h: 38 }, music: { w: 214, h: 36 }, idle: { w: 118, h: 34 },
  }[view];
  const hidden = view === "idle" && cfg.idle === "hidden";
  const a = workArea();
  const under = !fullscreen && dock.edge === "top" && !dock.autoHide ? (dock.iconSize + dock.padding * 2) * dock.scale + dock.margin : 0;
  // With the menu bar on, the pill sits inside it like a notch.
  const top = bar.on && !under ? a.y - bar.height + Math.max(1, (bar.height - 34 * cfg.scale) / 2) : a.y + under + cfg.offset;
  const ink = cfg.look === "black" ? "#ffffff" : cfg.look === "accent" ? "var(--on-accent)" : "var(--text)";
  const radius = Math.min(size.h / 2, view === "song" || extra ? 38 : 30);
  return (
    <div className="islwrap" style={{ top, left: a.x + a.w / 2, transform: `translateX(-50%) scale(${cfg.scale})` }}>
      <motion.div className={`isl isl--${cfg.look}`} data-view={view} data-hit={hidden ? undefined : ""} role="region" aria-label="Dynamic Island" initial={false}
        animate={{ width: size.w, height: size.h, borderRadius: radius, opacity: hidden ? 0 : 1, scale: hidden ? 0.6 : 1 }} transition={{ type: "spring", stiffness: 430, damping: 31, mass: 0.9 }}
        style={{ "--isl": ink, "--hue": cfg.look === "black" ? cover.color : ink, pointerEvents: hidden ? "none" : undefined } as CSSProperties}
        onPointerEnter={() => { if (cfg.open === "hover") later(true, 110); else clearTimeout(timer.current); }} onPointerLeave={() => later(false, 240)}
        onClick={(e) => { if ((e.target as HTMLElement).closest("button")) return; if (message) dismissToast(message.id); else setOpen((o) => (cfg.open === "click" ? !o : true)); }}
        // Hand the keyboard back to the game or video after a click here.
        onClickCapture={(e) => { if (fullscreen && !(e.target as HTMLElement).closest(".isl__glance button, .isl__title")) void native.releaseFocus().catch(() => {}); }}
        onContextMenu={(e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ label: "Customize island", icon: Palette, run: () => openWindow("studio", { props: { page: "island" } }) }, { label: "Hide the island", run: () => update("island", { on: false }) }], "Dynamic Island"); }}>
        {cfg.look === "glass" && <Glass radius={radius} lens={false} solid="pop" className="isl__glass" style={{ borderRadius: "inherit" }} aria-hidden />}
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={view === "message" ? `m${message!.id}` : view} className="isl__view" style={{ width: size.w, height: size.h }} initial={{ opacity: 0, scale: 0.86, filter: "blur(6px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, scale: 0.9, filter: "blur(6px)", transition: { duration: 0.12 } }} transition={{ duration: 0.24, delay: 0.05, ease: [0.22, 0.8, 0.24, 1] }}>
            {view === "message" && <div className="isl__line isl__line--text" role="status" aria-live="polite" title="Click to dismiss">{message!.kind === "error" ? <CircleAlert size={17} color="#ff8d92" /> : <Info size={17} />}<span>{message!.text}</span></div>}
            {view === "song" && song && <div className="isl__stack"><SongCard s={song} cover={cover.src} refresh={refresh} />{phone && <PhoneCard p={phone} state="Connected" />}</div>}
            {view === "glance" && <div className="isl__stack"><Glance close={close} />{phone && <PhoneCard p={phone} state="Connected" />}</div>}
            {view === "moment" && moment && <MomentLine m={moment} />}
            {view === "music" && song && <div className="isl__music" aria-label={`Playing ${song.title}`}><Cover src={cover.src} size={24} /><span>{song.title}</span><Bars playing /></div>}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
