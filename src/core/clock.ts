import { useEffect, useState } from "react";
import type { BarConfig } from "./config";

type Format = Pick<BarConfig, "hours" | "seconds" | "weekday" | "date">;
/** Ticks exactly on the minute, or on the second when seconds are shown. */
export function useNow(seconds: boolean) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const every = seconds ? 1000 : 60_000;
    let t: ReturnType<typeof setTimeout>;
    const beat = () => { setNow(new Date()); t = setTimeout(beat, every + 20 - (Date.now() % every)); };
    t = setTimeout(beat, every + 20 - (Date.now() % every));
    return () => clearTimeout(t);
  }, [seconds]);
  return now;
}
export const timeText = (d: Date, f: Format) => d.toLocaleTimeString([], { hour: f.hours === "12" ? "numeric" : "2-digit", minute: "2-digit", second: f.seconds ? "2-digit" : undefined, hour12: f.hours === "system" ? undefined : f.hours === "12" });
export const dateText = (d: Date, f: Format, short = false) => (f.weekday || f.date ? d.toLocaleDateString([], { weekday: f.weekday && !short ? "short" : undefined, day: f.date || short ? "numeric" : undefined, month: f.date || short ? "short" : undefined }) : "");
/** Six weeks of days around a month, starting on `first` (0 = Sunday). */
export function monthDays(year: number, month: number, first: number): Date[] {
  const lead = (new Date(year, month, 1).getDay() - first + 7) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(year, month, 1 - lead + i));
}
export function firstWeekday(): number {
  const l = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
  return (l.getWeekInfo?.() ?? l.weekInfo ?? { firstDay: 1 }).firstDay % 7;
}
