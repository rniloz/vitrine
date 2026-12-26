/** One countdown. It survives a restart, so an update doesn't lose it. */
import { create } from "zustand";

export interface Timer { total: number; /** When it ends, in ms since 1970. */ end: number; /** Time left while paused. */ paused: number | null; done: boolean }
const KEY = "vitrine.timer";
const LONGEST = 24 * 3600_000;

function load(): Timer | null {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? "null") as Timer | null;
    return t && Number.isFinite(t.total) && Number.isFinite(t.end) && (t.paused !== null || t.end > Date.now()) ? { ...t, done: false } : null;
  } catch {
    return null;
  }
}
export const useTimer = create<{ t: Timer | null }>(() => ({ t: load() }));
function put(t: Timer | null) {
  useTimer.setState({ t });
  try {
    if (t && !t.done) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY);
  } catch { /* only costs surviving a restart */ }
}
export const left = (t: Timer, now = Date.now()) => Math.max(0, t.paused ?? t.end - now);
export const startTimer = (ms: number) => put({ total: ms, end: Date.now() + ms, paused: null, done: false });
export const stopTimer = () => put(null);
export function toggleTimer() {
  const { t } = useTimer.getState();
  if (t && !t.done) put(t.paused === null ? { ...t, paused: left(t) } : { ...t, end: Date.now() + t.paused, paused: null });
}
export function addMinute() {
  const { t } = useTimer.getState();
  if (!t || t.done) return startTimer(60_000);
  put({ ...t, total: t.total + 60_000, end: t.end + 60_000, paused: t.paused === null ? null : t.paused + 60_000 });
}
export function finishTimer() {
  const { t } = useTimer.getState();
  if (t && !t.done) put({ ...t, done: true });
}
/** 75000 becomes 1:15, and 3675000 becomes 1:01:15. */
export function clockText(ms: number): string {
  const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
/** "timer 5", "timer 90s", "1h timer" or "timer 1:30" in milliseconds. */
export function parseTimer(text: string): number | null {
  const q = text.trim().toLowerCase();
  const v = /^timer\s+(.+)$/.exec(q)?.[1] ?? /^(.+?)\s+timer$/.exec(q)?.[1];
  if (!v) return null;
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(v), n = /^(\d+(?:[.,]\d+)?)\s*(s|secs?|seconds?|m|mins?|minutes?|h|hours?)?$/.exec(v);
  const ms = clock ? (+clock[1] * 60 + +clock[2]) * 1000 : n ? parseFloat(n[1].replace(",", ".")) * (n[2]?.[0] === "s" ? 1000 : n[2]?.[0] === "h" ? 3600_000 : 60_000) : 0;
  return ms >= 1000 && ms <= LONGEST ? Math.round(ms) : null;
}
/** A soft three-note chime, made here so no sound file is needed. */
export function chime() {
  try {
    const a = new AudioContext();
    for (let r = 0; r < 3; r++) [659, 784, 988].forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + r * 1.1 + i * 0.16;
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      o.connect(g).connect(a.destination);
      o.start(t);
      o.stop(t + 0.75);
    });
    setTimeout(() => void a.close(), 5000);
  } catch { /* the island still shows it */ }
}