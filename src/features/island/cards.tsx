/** The island's cards. They only draw what they are given, so the
 *  presentation can show them with made-up content. */
import { Bell, Headphones, Mic, MicOff, Pause, Phone as PhoneIcon, Play, Square } from "lucide-react";
import type { ReactNode } from "react";
import { AppIcon } from "@/components/AppIcon";
import { PhoneImage, phoneLine, Ring } from "@/components/Phone";
import type { Phone } from "@/core/native";
import { clockText } from "@/core/timer";

export const CARD = 66;
export function PhoneCard({ p, state }: { p: Phone; state: string }) {
  return <div className="isl__card"><PhoneImage model={p.model} height={50} /><div><b>{p.name}</b><small>{phoneLine(p, state)}</small></div>{p.battery !== null && <Ring value={p.battery} />}</div>;
}
export function DeviceCard({ name, joined, battery }: { name: string; joined: boolean; battery: number | null }) {
  return <div className="isl__card"><span className="isl__badge"><Headphones size={20} /></span><div><b>{name}</b><small>{joined ? "Connected" : "Disconnected"}</small></div>{battery !== null && <Ring value={battery} />}</div>;
}
/** Shrinking ring; `children` sit in the middle. */
export function Countdown({ part, size, children }: { part: number; size: number; children?: ReactNode }) {
  const c = 2 * Math.PI * 14;
  return <span className="isl__count" style={{ width: size, height: size }}><svg viewBox="0 0 34 34" aria-hidden><circle cx="17" cy="17" r="14" /><circle cx="17" cy="17" r="14" strokeDasharray={[c * part, c].join(" ")} /></svg>{children}</span>;
}
export function TimerCard({ ms, total, paused, done, onToggle, onAdd, onStop }: { ms: number; total: number; paused: boolean; done?: boolean; onToggle?: () => void; onAdd?: () => void; onStop?: () => void }) {
  return (
    <div className="isl__card" data-done={done || undefined}>
      <button type="button" className="isl__toggle" aria-label={paused ? "Resume timer" : "Pause timer"} disabled={done} onClick={onToggle}><Countdown part={done ? 1 : ms / total} size={44}>{done ? <Bell size={16} fill="currentColor" /> : paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}</Countdown></button>
      <div><small>{done ? "Time's up" : paused ? "Paused" : "Timer"}</small><b className="isl__time" role="timer">{clockText(ms)}</b></div>
      <button type="button" className="isl__chip" onClick={onAdd}>+1 min</button>
      <button type="button" className="isl__round" aria-label="Stop timer" onClick={onStop}><Square size={13} fill="currentColor" /></button>
    </div>
  );
}
export function CallCard({ app, icon, time, muted, onReturn, onMute }: { app: string; icon: string | null; time: string; muted: boolean; onReturn?: () => void; onMute?: () => void }) {
  return (
    <div className="isl__card">
      {icon ? <AppIcon id={icon} size={40} /> : <span className="isl__badge isl__badge--call"><PhoneIcon size={19} fill="currentColor" /></span>}
      <div><b>Voice chat</b><small>{app}, {time}</small></div>
      <button type="button" className="isl__chip isl__return" onClick={onReturn}>Return</button>
      <button type="button" className="isl__round" data-off={muted || undefined} aria-pressed={muted} aria-label={muted ? "Turn microphone on" : "Turn microphone off"} title={muted ? "Turn microphone on" : "Turn microphone off"} onClick={onMute}>{muted ? <MicOff size={17} /> : <Mic size={17} />}</button>
    </div>
  );
}
export const MINUTES = [1, 5, 10, 15, 25, 60];
export function TimerPicker({ onPick }: { onPick: (minutes: number) => void }) {
  return <div className="isl__card isl__pick" role="group" aria-label="Start a timer">{MINUTES.map((m) => <button type="button" className="isl__chip" key={m} aria-label={`${m} minute timer`} onClick={() => onPick(m)}>{m === 60 ? "1 h" : `${m} m`}</button>)}</div>;
}