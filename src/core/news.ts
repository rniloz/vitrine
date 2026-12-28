/** Decides when the presentation opens: once for new users, and once after
 *  each update that brought something new. Kept per PC, not per profile. */
import { useRt } from "./runtime";
import { newer } from "./updates";

/** The latest version that has something to present. Raise it with new slides. */
export const NEWS = "2.3.0";
const KEY = "vitrine.news";

export type Show = "intro" | "news";
export function whatToShow(seen: string | null, fresh: boolean): Show | null {
  if (seen === null) return fresh ? "intro" : "news";
  return newer(NEWS, seen) ? "news" : null;
}
const lastSeen = () => { try { return localStorage.getItem(KEY); } catch { return NEWS; } };
/** Slides added after the version last presented. Asking again from the settings shows the newest ones. */
export const slidesSince = <T extends { since: string }>(all: T[], seen: string | null = lastSeen()): T[] => all.filter((s) => (seen && !newer(NEWS, seen) ? s.since === NEWS : !seen || newer(s.since, seen)));
/** `fresh`: nothing was ever saved, so this is the first start. */
export function maybePresent(fresh: boolean) {
  let seen: string | null = NEWS;
  try { seen = localStorage.getItem(KEY); } catch { /* better none than every time */ }
  const show = whatToShow(seen, fresh);
  if (show) useRt.setState({ show });
}
export function endShow() {
  try { localStorage.setItem(KEY, NEWS); } catch { /* shows again next time */ }
  useRt.setState({ show: null });
}
