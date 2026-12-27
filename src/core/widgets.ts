/** Widgets on the wallpaper: adding them, and the texts they show. */
import type { Widget, WidgetKind } from "./config";
import { SCHEMA, WIDGET_STYLES } from "./config";
import { toast } from "./runtime";
import { update, useConfig } from "./store";

export const WIDGET_NAMES: Record<WidgetKind, string> = { clock: "Clock", music: "Music", calendar: "Calendar", weather: "Weather", pc: "PC stats", note: "Note" };
export const MAX_WIDGETS = 12;
/** Where a new one lands: clear of the dock, the island and each other. */
const START: Record<WidgetKind, Partial<Widget>> = {
  clock: { x: 0.94, y: 0.14 }, music: { x: 0.04, y: 0.86 }, calendar: { x: 0.96, y: 0.66, panel: "dark" }, weather: { x: 0.04, y: 0.12 }, pc: { x: 0.04, y: 0.48 }, note: { x: 0.5, y: 0.2, panel: "dark", text: "Write something here" },
};
export function newWidget(kind: WidgetKind, o: Partial<Widget> = {}): Widget {
  return SCHEMA.widgets({ list: [{ style: WIDGET_STYLES[kind][0].id, ...START[kind], ...o, kind, id: Math.random().toString(36).slice(2, 10) }] }).list[0];
}
export function addWidget(kind: WidgetKind, o: Partial<Widget> = {}): string | null {
  if (useConfig.getState().config.widgets.list.length >= MAX_WIDGETS) {
    toast(`There's room for ${MAX_WIDGETS} widgets.`);
    return null;
  }
  const w = newWidget(kind, o);
  update("widgets", (c) => ({ on: true, list: [...c.list, w] }));
  return w.id;
}
export const editWidget = (id: string, p: Partial<Widget>) => update("widgets", (c) => ({ list: c.list.map((w) => (w.id === id ? { ...w, ...p } : w)) }));
export const removeWidget = (id: string) => update("widgets", (c) => ({ list: c.list.filter((w) => w.id !== id) }));

/** Undefined follows Windows. */
export const localeOf = (lang: Widget["lang"]) => (lang === "en" ? "en-GB" : undefined);
const upper = (s: string, l?: string) => s.charAt(0).toLocaleUpperCase(l) + s.slice(1);
export const dayName = (d: Date, l?: string) => upper(d.toLocaleDateString(l, { weekday: "long" }), l);
export function ordinal(n: number): string {
  const t = n % 100;
  return n + (t > 10 && t < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th"));
}
export function longDate(d: Date, l?: string): string {
  if (!(l ?? (typeof navigator === "undefined" ? "en" : navigator.language)).startsWith("en")) return d.toLocaleDateString(l, { day: "numeric", month: "long", year: "numeric" });
  return `${ordinal(d.getDate())} ${d.toLocaleDateString(l, { month: "long" })} ${d.getFullYear()}`;
}

export interface Place { name: string; lat: number; lon: number }
export interface Weather { now: number; code: number; day: boolean; high: number; low: number; unit: string }
export type Sky = "sun" | "partly" | "cloud" | "fog" | "rain" | "snow" | "storm";
/** WMO weather codes, grouped the way people talk about them. */
export function skyOf(code: number): Sky {
  if (code <= 1) return "sun";
  if (code === 2) return "partly";
  if (code === 3) return "cloud";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "rain";
}
export const SKY_NAMES: Record<Sky, string> = { sun: "Clear", partly: "Partly cloudy", cloud: "Cloudy", fog: "Fog", rain: "Rain", snow: "Snow", storm: "Thunderstorm" };
const get = async <T>(url: string): Promise<T> => {
  const r = await fetch(url, { referrerPolicy: "no-referrer", credentials: "omit" });
  if (!r.ok) throw new Error("The weather service didn't answer.");
  return (await r.json()) as T;
};
export async function findPlaces(name: string): Promise<Place[]> {
  const r = await get<{ results?: { name: string; latitude: number; longitude: number; admin1?: string; country?: string }[] }>(`https://geocoding-api.open-meteo.com/v1/search?count=5&name=${encodeURIComponent(name.trim())}`);
  // Two decimals are about a kilometre, which is all the weather needs.
  const near = (n: number) => Math.round(n * 100) / 100;
  return (r.results ?? []).map((p) => ({ name: [p.name, p.admin1 !== p.name ? p.admin1 : "", p.country].filter(Boolean).join(", "), lat: near(p.latitude), lon: near(p.longitude) }));
}
export async function readWeather(lat: number, lon: number): Promise<Weather> {
  const us = /-US$/.test(navigator.language);
  const r = await get<{ current: { temperature_2m: number; weather_code: number; is_day: number }; daily: { temperature_2m_max: number[]; temperature_2m_min: number[] } }>(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1${us ? "&temperature_unit=fahrenheit" : ""}`);
  return { now: Math.round(r.current.temperature_2m), code: r.current.weather_code, day: !!r.current.is_day, high: Math.round(r.daily.temperature_2m_max[0]), low: Math.round(r.daily.temperature_2m_min[0]), unit: us ? "°F" : "°C" };
}
