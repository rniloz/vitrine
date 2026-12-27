/** What each widget looks like. Sizes are in em, so one font size scales it all. */
import { Cloud, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Music, Pause, Play, SkipBack, SkipForward, Sun } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { firstWeekday, monthDays, timeText, useNow } from "@/core/clock";
import type { BarConfig, Widget } from "@/core/config";
import { native, type PcLoad } from "@/core/native";
import { dayName, localeOf, longDate, readWeather, SKY_NAMES, skyOf, type Weather } from "@/core/widgets";
import { type Song, useSong } from "@/features/island/useIsland";

export interface FaceProps { w: Widget; bar: BarConfig; /** Nobody can see it: a window covers the desktop. */ idle: boolean }

function Dial({ now }: { now: Date }) {
  const h = now.getHours() % 12, m = now.getMinutes(), s = now.getSeconds();
  const hand = (deg: number, len: number, width: number, color = "currentColor") => <line x1="50" y1="50" x2="50" y2={50 - len} stroke={color} strokeWidth={width} strokeLinecap="round" transform={`rotate(${deg} 50 50)`} />;
  return (
    <svg className="wg__dial" viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="48" fill="none" stroke="currentColor" strokeWidth="1.6" opacity="0.85" />
      {Array.from({ length: 12 }, (_, i) => <line key={i} x1="50" y1="7" x2="50" y2={i % 3 ? 11 : 15} stroke="currentColor" strokeWidth={i % 3 ? 1.4 : 2.6} strokeLinecap="round" transform={`rotate(${i * 30} 50 50)`} />)}
      {hand(h * 30 + m / 2, 24, 4)}{hand(m * 6 + s / 10, 35, 2.8)}{hand(s * 6, 38, 1.1, "#ff7f6b")}
      <circle cx="50" cy="50" r="2.6" fill="#ff7f6b" />
    </svg>
  );
}
function Clock({ w, bar, idle }: FaceProps) {
  const seconds = !idle && (w.style === "analog" || w.seconds);
  const now = useNow(seconds), l = localeOf(w.lang);
  const time = timeText(now, { ...bar, seconds: w.seconds });
  if (w.style === "analog") return <div className="wg__col" role="img" aria-label={time}><Dial now={now} /><small>{longDate(now, l)}</small></div>;
  if (w.style === "digital") return <div className="wg__col"><b className="wg__time">{time}</b><span>{dayName(now, l)}, {longDate(now, l)}</span></div>;
  if (w.style === "stack") return <div className="wg__stack"><b>{time.split(/[:.]/)[0].padStart(2, "0")}</b><b>{String(now.getMinutes()).padStart(2, "0")}</b><span>{dayName(now, l)}</span></div>;
  return <div className="wg__day"><b>{dayName(now, l)}</b><span>{longDate(now, l)}</span><small>{time.replaceAll(":", " : ")}</small></div>;
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
function Bar({ s, idle }: { s: Song; idle: boolean }) {
  const now = useNow(!idle && s.playing).getTime();
  if (s.position === null || !s.duration) return null;
  const at = Math.min(s.duration, Math.max(0, s.position + (s.playing ? Math.max(0, now - s.at) / 1000 : 0)));
  return <div className="wg__bar" role="progressbar" aria-label="Song progress" aria-valuemin={0} aria-valuemax={Math.round(s.duration)} aria-valuenow={Math.round(at)} aria-valuetext={`${mmss(at)} of ${mmss(s.duration)}`} style={{ "--at": at / s.duration } as CSSProperties}><i /><u /></div>;
}
function MusicFace({ w, idle }: FaceProps) {
  const { song, cover, refresh } = useSong(!idle);
  // Nothing is read while covered, so keep showing the last song until a new look says otherwise.
  const [last, setLast] = useState<{ song: Song | null; src: string | null }>({ song: null, src: null });
  useEffect(() => {
    if (idle) return;
    if (song) return setLast({ song, src: cover.src });
    const t = setTimeout(() => setLast({ song: null, src: null }), 2500);
    return () => clearTimeout(t);
  }, [song, cover.src, idle]);
  const s = song ?? last.song, src = song ? cover.src : last.src;
  const act = (a: "toggle" | "next" | "prev") => () => void native.media(a).then(() => setTimeout(refresh, 250)).catch(() => {});
  return (
    <div className="wg__music" data-style={w.style} data-playing={(s?.playing && !idle) || undefined}>
      <span className="wg__cover">{src ? <img src={src} alt="" draggable={false} /> : <Music size="38%" />}</span>
      <div>
        <b>{s?.title ?? "Nothing playing"}</b>
        <small>{s?.artist || (s ? "\u00a0" : "Start a song in any app")}</small>
        {s && <Bar s={s} idle={idle} />}
        {s && <div className="wg__keys">
          <button type="button" aria-label="Previous" disabled={!s.canPrev} onClick={act("prev")}><SkipBack size="1.5em" fill="currentColor" /></button>
          <button type="button" aria-label={s.playing ? "Pause" : "Play"} onClick={act("toggle")}>{s.playing ? <Pause size="1.8em" fill="currentColor" /> : <Play size="1.8em" fill="currentColor" />}</button>
          <button type="button" aria-label="Next" disabled={!s.canNext} onClick={act("next")}><SkipForward size="1.5em" fill="currentColor" /></button>
        </div>}
      </div>
    </div>
  );
}
function Month({ w }: FaceProps) {
  const now = useNow(false), l = localeOf(w.lang), first = useMemo(firstWeekday, []);
  const days = monthDays(now.getFullYear(), now.getMonth(), first), today = now.toDateString();
  const title = now.toLocaleDateString(l, { month: "long", year: "numeric" });
  return (
    <div className="wg__month">
      <b>{title.charAt(0).toLocaleUpperCase() + title.slice(1)}</b>
      <div>{days.slice(0, 7).map((d) => <small key={d.getDay()}>{d.toLocaleDateString(l, { weekday: "narrow" })}</small>)}
        {days.map((d) => <span key={d.getTime()} data-out={d.getMonth() !== now.getMonth() || undefined} data-today={d.toDateString() === today || undefined}>{d.getDate()}</span>)}</div>
    </div>
  );
}
function WeatherFace({ w, idle }: FaceProps) {
  const [v, setV] = useState<Weather | null>(null), [failed, setFailed] = useState(false);
  const { lat, lon } = w, read = useRef({ at: 0, where: "" });
  useEffect(() => {
    if (lat === null || lon === null || idle) return;
    let live = true;
    const where = `${lat},${lon}`;
    if (read.current.where !== where) { read.current = { at: 0, where }; setV(null); }
    // Asked every minute, but the service only hears from us every twenty.
    const look = () => {
      if (Date.now() - read.current.at < 20 * 60_000) return;
      void readWeather(lat, lon).then((x) => { if (live) { read.current.at = Date.now(); setV(x); setFailed(false); } }).catch(() => { if (live) setFailed(true); });
    };
    look();
    const t = setInterval(look, 60_000);
    return () => { live = false; clearInterval(t); };
  }, [lat, lon, idle]);
  if (lat === null || lon === null) return <div className="wg__col"><b>Weather</b><small>Choose a city in Settings, Widgets</small></div>;
  const city = w.text.split(",")[0];
  if (!v) return <div className="wg__col"><b>{city}</b><small>{failed ? "The weather can't be loaded right now" : "Loading"}</small></div>;
  const sky = skyOf(v.code);
  const I = { sun: v.day ? Sun : Moon, partly: v.day ? CloudSun : CloudMoon, cloud: Cloud, fog: CloudFog, rain: CloudRain, snow: CloudSnow, storm: CloudLightning }[sky];
  return <div className="wg__weather"><I size="4em" strokeWidth={1.6} /><b>{v.now}{v.unit}</b><div><span>{city}</span><small>{SKY_NAMES[sky]}, {v.low}° to {v.high}°</small></div></div>;
}
function Gauge({ name, value }: { name: string; value: number }) {
  const c = 2 * Math.PI * 15.5, n = Math.round(value * 100);
  return <div className="wg__gauge" role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={n}><svg viewBox="0 0 38 38" aria-hidden><circle cx="19" cy="19" r="15.5" /><circle cx="19" cy="19" r="15.5" strokeDasharray={`${c * value} ${c}`} /></svg><b>{n}%</b><small>{name}</small></div>;
}
function Pc({ idle }: FaceProps) {
  const [v, setV] = useState<PcLoad>({ cpu: 0, memory: 0, disk: 0 });
  useEffect(() => {
    if (idle) return;
    let live = true;
    const read = () => void native.status(["pc"]).then((s) => { if (live) setV(s.pc); }).catch(() => {});
    read();
    const t = setInterval(read, 2000);
    return () => { live = false; clearInterval(t); };
  }, [idle]);
  return <div className="wg__pc"><Gauge name="CPU" value={v.cpu} /><Gauge name="Memory" value={v.memory} /><Gauge name="Disk C" value={v.disk} /></div>;
}
const Note = ({ w }: FaceProps) => <p className="wg__note">{w.text || "\u00a0"}</p>;
const FACES = { clock: Clock, music: MusicFace, calendar: Month, weather: WeatherFace, pc: Pc, note: Note };
export function Face(p: FaceProps) {
  const F = FACES[p.w.kind];
  return <F {...p} />;
}
/** The look shared by all kinds: colour, font, size, shadow and panel. */
export function Shell({ w, bar, idle, base = 16 }: FaceProps & { base?: number }) {
  return <div className="wg" data-kind={w.kind} data-font={w.font} data-panel={w.panel} data-shadow={w.shadow || undefined} data-paused={idle || undefined} style={{ color: w.color, fontSize: base * w.scale, opacity: w.opacity }}><Face w={w} bar={bar} idle={idle} /></div>;
}
