import { useCallback, useEffect, useRef, useState } from "react";
import { colorOf } from "@/components/AppIcon";
import type { IslandConfig } from "@/core/config";
import { type Call, errorText, native, type NowPlaying, on, type Phone, type PhotoOffer, type SavedPhotos } from "@/core/native";
import { toast, useRt } from "@/core/runtime";

export type Moment = { kind: "volume"; level: number; muted: boolean } | { kind: "device"; name: string; joined: boolean; battery: number | null } | { kind: "phone"; phone: Phone; joined: boolean };
export interface Song extends NowPlaying { /** When `position` was read, for counting on in between. */ at: number }

async function coverColor(src: string): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  return colorOf(img);
}
/** The current track. The cover is large, so it is read once per track. */
export function useSong(active: boolean) {
  const [song, setSong] = useState<Song | null>(null);
  const [cover, setCover] = useState<{ src: string | null; color: string }>({ src: null, color: "#ffffff" });
  const track = useRef("");
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    if (!active) { setSong(null); track.current = ""; return; }
    let live = true;
    const loadCover = async (key: string, before: string | null, retry: number) => {
      const src = (await native.status(["media"])).media.value?.art ?? null;
      if (!live || track.current !== key) return;
      // Players often publish the title first and the cover a moment later.
      if ((!src || src === before) && retry) return void setTimeout(() => void loadCover(key, before, retry - 1).catch(() => {}), 900);
      setCover({ src, color: src ? await coverColor(src).catch(() => "#ffffff") : "#ffffff" });
    };
    const read = async () => {
      const m = (await native.status(["mediaInfo"])).mediaInfo.value;
      if (!live) return;
      setSong(m?.title ? { ...m, at: Date.now() } : null);
      const key = m?.title ? `${m.app}|${m.title}|${m.artist}` : "";
      if (key === track.current) return;
      track.current = key;
      let before: string | null = null;
      setCover((c) => { before = c.src; return key ? c : { src: null, color: "#ffffff" }; });
      if (key) void loadCover(key, before, 2).catch(() => {});
    };
    refresh.current = () => void read().catch(() => {});
    refresh.current();
    const t = setInterval(refresh.current, 1500);
    return () => { live = false; clearInterval(t); };
  }, [active]);
  return { song, cover, refresh: () => refresh.current() };
}
/** The voice chat going on, if any. */
export function useCall(active: boolean) {
  const [call, setCall] = useState<Call | null>(null);
  const read = useCallback(() => native.status(["call"]).then((s) => setCall((c) => (JSON.stringify(c) === JSON.stringify(s.call) ? c : s.call))).catch(() => {}), []);
  useEffect(() => {
    if (!active) { setCall(null); return; }
    void read();
    const t = setInterval(() => void read(), 2000);
    return () => clearInterval(t);
  }, [active, read]);
  return { call, refresh: read };
}
/** Photos a phone is sending, one group at a time, and the last ones saved. */
export function usePhotos() {
  const [offers, setOffers] = useState<PhotoOffer[]>([]), [saved, setSaved] = useState<SavedPhotos | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    let dead = false, stop = () => {};
    void on<PhotoOffer[]>("photos", setOffers).then((s) => { if (dead) s(); else stop = s; });
    native.photoOffers().then((l) => { if (!dead) setOffers(l); }).catch(() => {});
    return () => { dead = true; stop(); };
  }, []);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 12_000);
    return () => clearTimeout(t);
  }, [saved]);
  const offer = offers[0] as PhotoOffer | undefined;
  const answer = (yes: boolean) => {
    if (!offer || busy) return;
    setBusy(true);
    native.photoAnswer(offer.id, yes).then((s) => setSaved(s)).catch((e) => toast(errorText(e), "error")).finally(() => setBusy(false));
  };
  return { offer, waiting: Math.max(0, offers.length - 1), saved, busy, answer, dismiss: () => setSaved(null) };
}
/** Short-lived events: volume changes and Bluetooth devices coming and going. */
export function useMoment(cfg: IslandConfig): Moment | null {
  const [m, setM] = useState<Moment | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!cfg.on) return;
    const show = (x: Moment, ms: number) => { setM(x); clearTimeout(timer.current); timer.current = setTimeout(() => setM(null), ms); };
    let dead = false;
    const stops: (() => void)[] = [() => clearTimeout(timer.current)];
    if (cfg.volume) void on<{ level: number; muted: boolean }>("volume", (v) => { if (!useRt.getState().control) show({ kind: "volume", ...v }, 1700); }).then((s) => (dead ? s() : stops.push(s)));
    if (cfg.phone) {
      let last: Phone | null | undefined;
      const read = async () => {
        const p = (await native.status(["phone"])).phone.value, was = last;
        if (dead) return;
        last = p;
        if (JSON.stringify(p) !== JSON.stringify(useRt.getState().phone)) useRt.setState({ phone: p });
        const low = !!p && !!was && [20, 10].some((n) => (was.battery ?? 0) > n && (p.battery ?? 101) <= n);
        if (was !== undefined && ((p && !was) || low)) show({ kind: "phone", phone: p!, joined: !low }, 4200);
      };
      const run = () => void read().catch(() => {});
      run();
      const t = setInterval(run, 15_000);
      stops.push(() => clearInterval(t));
    }
    if (cfg.devices) {
      let known: string[] | null = null;
      const read = async () => {
        const b = (await native.status(["bluetooth"])).bluetooth;
        if (dead || !b.available) return;
        const now = b.value?.devices ?? [], old = known;
        known = now;
        if (!old) return;
        // The iPhone has its own message.
        const joined = now.find((d) => !old.includes(d) && !(cfg.phone && d.includes("iPhone"))), left = old.find((d) => !now.includes(d));
        if (!joined && !left) return;
        show({ kind: "device", name: (joined ?? left)!, joined: !!joined, battery: null }, 3200);
        if (!joined) return;
        // Finding the battery can take a few seconds, so it follows on.
        const hit = (await native.status(["batteries"])).batteries.find((x) => x.name === joined);
        if (hit && !dead) show({ kind: "device", name: joined, joined: true, battery: hit.battery }, 4200);
      };
      const run = () => void read().catch(() => {});
      run();
      const t = setInterval(run, 5000);
      stops.push(() => clearInterval(t));
    }
    return () => { dead = true; stops.forEach((s) => s()); setM(null); };
  }, [cfg.on, cfg.volume, cfg.devices, cfg.phone]);
  return m;
}
