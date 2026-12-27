import { Bluetooth, CircleAlert, Info, Lock, MicOff, Music, Palette, Pause, Phone as PhoneIcon, Play, Search, SkipBack, SkipForward, SlidersHorizontal, Timer as TimerIcon, Volume1, Volume2, VolumeX } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { Glass } from "@/components/Glass";
import { activate, attempt } from "@/core/actions";
import { dateText, timeText, useNow } from "@/core/clock";
import { clamp } from "@/core/color";
import { native } from "@/core/native";
import { dismissToast, toast as notify, openMenu, type Toast, useRt } from "@/core/runtime";
import { update, useConfig, useSection } from "@/core/store";
import { wake } from "@/core/surfaces";
import { addMinute, chime, clockText, finishTimer, left, startTimer, stopTimer, toggleTimer, useTimer } from "@/core/timer";
import { openWindow, workArea } from "@/core/wm";
import { CallCard, CARD, Countdown, DeviceCard, PhoneCard, TimerCard, TimerPicker } from "./cards";
import { OfferCard, SavedCard } from "./photos";
import { type Moment, type Song, useCall, useMoment, usePhotos, useSong } from "./useIsland";

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const Bars = ({ playing }: { playing: boolean }) => <span className="isl__bars" data-on={playing || undefined} aria-hidden><i /><i /><i /><i /></span>;
const Cover = ({ src, size }: { src: string | null; size: number }) => <span className="isl__cover" style={{ width: size, height: size, borderRadius: size * 0.26 }}>{src ? <img src={src} alt="" /> : <Music size={size * 0.5} />}</span>;

function Progress({ s }: { s: Song }) {
  const now = useNow(true).getTime();
  if (s.position === null || !s.duration) return null;
  const at = clamp(s.position + (s.playing ? Math.max(0, now - s.at) / 1000 : 0), 0, s.duration);
  return <div className="isl__progress" role="progressbar" aria-label="Song progress" aria-valuemin={0} aria-valuemax={Math.round(s.duration)} aria-valuenow={Math.round(at)} aria-valuetext={`${mmss(at)} of ${mmss(s.duration)}`}><small>{mmss(at)}</small><span><i style={{ transform: `scaleX(${at / s.duration})` }} /></span><small>-{mmss(s.duration - at)}</small></div>;
}
function SongCard({ s, cover, refresh, onTimer }: { s: Song; cover: string | null; refresh: () => void; onTimer?: () => void }) {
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
        {onTimer && <button type="button" className="isl__corner" aria-label="Timer" title="Timer" onClick={onTimer}><TimerIcon size={17} /></button>}
      </div>
    </div>
  );
}
function Glance({ close, onTimer }: { close: () => void; onTimer?: () => void }) {
  const f = useSection("bar");
  const now = useNow(f.seconds);
  const b = (label: string, icon: React.ReactNode, run: () => void) => <button type="button" aria-label={label} title={label} onClick={() => { close(); run(); }}>{icon}</button>;
  return (
    <div className="isl__glance"><div><b>{timeText(now, f)}</b><small>{dateText(now, { ...f, weekday: true, date: true })}</small></div>
      {onTimer && <button type="button" aria-label="Timer" title="Timer" onClick={onTimer}><TimerIcon size={18} /></button>}
      {b("Search", <Search size={18} />, () => useRt.setState({ search: true, control: false }))}{b("Control Center", <SlidersHorizontal size={18} />, () => useRt.setState({ control: true, controlTop: true, search: false }))}{b("Appearance Studio", <Palette size={18} />, () => openWindow("studio"))}{b("Lock", <Lock size={18} />, () => void attempt(native.action("lock")))}</div>
  );
}
function MomentLine({ m }: { m: Moment }) {
  if (m.kind === "device" && m.battery !== null) return <DeviceCard {...m} />;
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

/** The two little curves that join a notch to the top edge. */
const Ears = ({ shown }: { shown: boolean }) => <>{(["l", "r"] as const).map((s) => <i key={s} className={`isl__ear isl__ear--${s}`} style={{ opacity: shown ? 1 : 0 }} aria-hidden />)}</>;

export function Island() {
  const cfg = useSection("island"), bar = useSection("bar"), dock = useSection("dock");
  useRt((s) => s.metrics);
  const fullscreen = useRt((s) => s.fullscreen);
  const { song, cover, refresh } = useSong(cfg.on && cfg.music);
  const { call, refresh: refreshCall } = useCall(cfg.on && cfg.calls);
  const moment = useMoment(cfg);
  const { offer, waiting, saved, busy, answer, dismiss } = usePhotos();
  const photos = !!offer || !!saved;
  const found = useRt((s) => s.phone), phone = cfg.phone ? found : null;
  const toast = useRt((s): Toast | undefined => s.toasts[s.toasts.length - 1]);
  const timer = useTimer((s) => s.t);
  const callIcon = useRt((r) => (call ? r.apps.find((a) => a.name === call.name || a.originalName === call.name)?.id ?? null : null));
  const [open, setOpen] = useState(false), [picking, setPicking] = useState(false);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const later = useCallback((v: boolean, ms: number) => { clearTimeout(wait.current); wait.current = setTimeout(() => { setOpen(v); if (!v) setPicking(false); }, ms); }, []);
  const close = useCallback(() => { clearTimeout(wait.current); setOpen(false); setPicking(false); }, []);
  const now = useNow(!!timer || !!call).getTime();
  useEffect(() => {
    const out = () => later(false, 160);
    window.addEventListener("vitrine:pointer-out", out);
    return () => { window.removeEventListener("vitrine:pointer-out", out); clearTimeout(wait.current); };
  }, [later]);
  // Rings on time even if the last tick was late.
  useEffect(() => {
    if (!timer || timer.done || timer.paused !== null) return;
    const t = setTimeout(() => { finishTimer(); chime(); if (!useConfig.getState().config.island.on) notify("Your timer is done."); }, Math.max(0, timer.end - Date.now()));
    return () => clearTimeout(t);
  }, [timer]);
  useEffect(() => {
    if (!timer?.done) return;
    const t = setTimeout(stopTimer, 30_000);
    return () => clearTimeout(t);
  }, [timer]);

  const message = cfg.messages ? toast : undefined;
  const view = timer?.done ? "alarm" : photos ? "photos" : moment?.kind === "volume" && !open ? "moment" : message ? "message" : open ? (song ? "song" : "glance") : moment ? "moment" : song?.playing ? "music" : timer ? "timer" : call ? "call" : "idle";
  useEffect(() => wake(900), [view, message?.id, picking, offer?.id, offer?.ready, saved]);
  // Photos need an answer, so they show up even when the island is off.
  if (!cfg.on && !photos) return null;
  const card = moment?.kind === "phone" || (moment?.kind === "device" && moment.battery !== null);
  const extra = CARD * [phone, timer, call, picking].filter(Boolean).length;
  const size = {
    message: message ? messageSize(message.text) : { w: 0, h: 0 }, song: { w: 372, h: (song?.duration ? 172 : 142) + extra }, glance: { w: 372, h: 78 + extra }, alarm: { w: 340, h: 68 }, photos: { w: 352, h: offer && !offer.ready ? 92 : 124 },
    moment: card ? { w: 300, h: 60 } : { w: moment?.kind === "device" ? 300 : 244, h: 38 }, music: { w: 214, h: 36 }, timer: { w: 132, h: 36 }, call: { w: 132, h: 36 }, idle: { w: 118, h: 34 },
  }[view];
  const hidden = view === "idle" && cfg.idle === "hidden";
  const a = workArea();
  const under = !fullscreen && dock.edge === "top" && !dock.autoHide ? (dock.iconSize + dock.padding * 2) * dock.scale + dock.margin : 0;
  const notch = cfg.shape === "notch" && !under;
  // With the menu bar on, the pill sits inside it like a notch.
  const top = notch ? a.y - (bar.on ? bar.height : 0) : bar.on && !under ? a.y - bar.height + Math.max(1, (bar.height - 34 * cfg.scale) / 2) : a.y + under + cfg.offset;
  const ink = cfg.look === "black" ? "#ffffff" : cfg.look === "accent" ? "var(--on-accent)" : "var(--text)";
  const radius = Math.min(size.h / 2, view === "song" || (view === "glance" && extra) ? 38 : 30), upper = notch ? 0 : radius, lower = notch ? Math.min(radius, 30) : radius;
  const callTime = call ? clockText(Math.max(0, now - call.since)) : "", timerText = timer ? clockText(left(timer, now)) : "";
  const goBack = async () => {
    if (!call) return;
    close();
    const w = (await native.windows()).find((x) => x.exe.toLowerCase().endsWith(`\\${call.file}`));
    if (w) await native.windowAction(w.hwnd, "focus"); else if (call.path) await native.open(call.path); else notify(`${call.name} has no open window.`);
  };
  const mute = () => call && void attempt(native.muteMic(!call.muted)).then(refreshCall);
  const extras = (
    <>
      {picking && <TimerPicker onPick={(m) => { startTimer(m * 60_000); setPicking(false); }} />}
      {timer && <TimerCard ms={left(timer, now)} total={timer.total} paused={timer.paused !== null} onToggle={toggleTimer} onAdd={addMinute} onStop={stopTimer} />}
      {call && <CallCard app={call.name} icon={callIcon} time={callTime} muted={call.muted} onReturn={() => void attempt(goBack())} onMute={mute} />}
      {phone && <PhoneCard p={phone} state="Connected" />}
    </>
  );
  return (
    <div className={`islwrap${cfg.look === "accent" ? " islwrap--accent" : ""}`} style={{ top, left: a.x + a.w / 2, transform: `translateX(-50%) scale(${cfg.scale})` }}>
      {notch && cfg.look !== "glass" && <Ears shown={!hidden} />}
      <motion.div className={`isl isl--${cfg.look}`} data-view={view} data-shape={notch ? "notch" : "pill"} data-hit={hidden ? undefined : ""} role="region" aria-label="Dynamic Island" initial={false}
        animate={{ width: size.w, height: size.h, borderTopLeftRadius: upper, borderTopRightRadius: upper, borderBottomLeftRadius: lower, borderBottomRightRadius: lower, opacity: hidden ? 0 : 1, scale: hidden ? 0.6 : 1 }} transition={{ type: "spring", stiffness: 430, damping: 31, mass: 0.9 }}
        style={{ "--isl": ink, "--hue": cfg.look === "black" ? cover.color : ink, pointerEvents: hidden ? "none" : undefined } as CSSProperties}
        onPointerEnter={() => { if (cfg.open === "hover") later(true, 110); else clearTimeout(wait.current); }} onPointerLeave={() => later(false, 240)}
        onClick={(e) => { if ((e.target as HTMLElement).closest("button")) return; if (message) dismissToast(message.id); else setOpen((o) => (cfg.open === "click" ? !o : true)); }}
        // Hand the keyboard back to the game or video after a click here.
        onClickCapture={(e) => { if (fullscreen && !(e.target as HTMLElement).closest(".isl__glance button, .isl__title, .isl__return")) void native.releaseFocus().catch(() => {}); }}
        onContextMenu={(e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, [{ label: "Customize island", icon: Palette, run: () => openWindow("studio", { props: { page: "island" } }) }, { label: "Hide the island", run: () => update("island", { on: false }) }], "Dynamic Island"); }}>
        {cfg.look === "glass" && <Glass radius={radius} lens={false} solid="pop" className="isl__glass" style={{ borderRadius: "inherit" }} aria-hidden />}
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={view === "message" ? `m${message!.id}` : view === "photos" ? `p${offer?.id ?? "saved"}` : view} className="isl__view" style={{ width: size.w, height: size.h }} initial={{ opacity: 0, scale: 0.86, filter: "blur(6px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, scale: 0.9, filter: "blur(6px)", transition: { duration: 0.12 } }} transition={{ duration: 0.24, delay: 0.05, ease: [0.22, 0.8, 0.24, 1] }}>
            {view === "message" && <div className="isl__line isl__line--text" role="status" aria-live="polite" title="Click to dismiss">{message!.kind === "error" ? <CircleAlert size={17} color="#ff8d92" /> : <Info size={17} />}<span>{message!.text}</span></div>}
            {view === "song" && song && <div className="isl__stack"><SongCard s={song} cover={cover.src} refresh={refresh} onTimer={timer ? undefined : () => setPicking((p) => !p)} />{extras}</div>}
            {view === "glance" && <div className="isl__stack"><Glance close={close} onTimer={timer ? undefined : () => setPicking((p) => !p)} />{extras}</div>}
            {view === "alarm" && timer && <TimerCard done ms={0} total={timer.total} paused={false} onAdd={addMinute} onStop={stopTimer} />}
            {view === "photos" && (offer ? <OfferCard o={offer} more={waiting} busy={busy} onAnswer={answer} /> : saved && <SavedCard s={saved} onDone={dismiss} />)}
            {view === "moment" && moment && <MomentLine m={moment} />}
            {view === "music" && song && <div className="isl__music" aria-label={`Playing ${song.title}`}><Cover src={cover.src} size={24} /><span>{song.title}</span>{timer && !timer.done ? <small className="isl__tag">{timerText}</small> : call ? <small className="isl__tag isl__tag--call">{callTime}</small> : null}<Bars playing /></div>}
            {view === "timer" && timer && <div className="isl__small" aria-label="Timer"><Countdown part={left(timer, now) / timer.total} size={22} /><small className="isl__tag">{timerText}</small></div>}
            {view === "call" && call && <div className="isl__small isl__small--call" aria-label={`Voice chat in ${call.name}`}>{call.muted ? <MicOff size={15} /> : <PhoneIcon size={14} fill="currentColor" />}<small className="isl__tag">{callTime}</small></div>}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  );
}