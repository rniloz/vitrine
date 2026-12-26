/** Looks for a newer release on GitHub. Nothing is downloaded or installed
 *  without the user, and no information about this PC is sent. */
import { getVersion } from "@tauri-apps/api/app";
import { native } from "./native";
import { type UpdateInfo, toast, useRt } from "./runtime";
import { update, useConfig } from "./store";

const REPO = "rniloz/vitrine";
const DOWNLOADS = `https://github.com/${REPO}/releases/download/`;
const parse = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())?.slice(1).map(Number) ?? null;
/** True when `a` is a later version than `b`. Anything malformed is not. */
export function newer(a: string, b: string): boolean {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}
/** Reads GitHub's answer, accepting only an installer from our own releases. */
export function readRelease(raw: unknown): UpdateInfo | null {
  const r = raw as { tag_name?: unknown; body?: unknown; draft?: unknown; prerelease?: unknown; assets?: { browser_download_url?: unknown }[] } | null;
  if (typeof r?.tag_name !== "string" || !parse(r.tag_name) || r.draft || r.prerelease || !Array.isArray(r.assets)) return null;
  const url = r.assets.map((a) => a?.browser_download_url).find((u): u is string => typeof u === "string" && u.startsWith(DOWNLOADS) && u.endsWith("-setup.exe"));
  if (!url) return null;
  return { version: r.tag_name.replace(/^v/, ""), download: url, page: `https://github.com/${REPO}/releases/tag/${encodeURIComponent(r.tag_name)}`, notes: typeof r.body === "string" ? r.body.slice(0, 600) : "" };
}
/** Returns a sentence for the Settings page; also raises the notification. */
export async function checkForUpdates(manual = false): Promise<string> {
  const { general } = useConfig.getState().config;
  if (!manual && !general.updates) return "";
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
  if (r.status === 404) return "No published version was found.";
  if (r.status === 403 || r.status === 429) return "GitHub is limiting requests right now. Try again in an hour.";
  if (!r.ok) return `GitHub answered with an error (${r.status}).`;
  const found = readRelease(await r.json());
  const current = await getVersion();
  if (!found || !newer(found.version, current)) {
    useRt.setState({ update: null });
    return "You have the latest version.";
  }
  if (manual || general.skipVersion !== found.version) useRt.setState({ update: found });
  return `Version ${found.version} is available.`;
}
export function startUpdateChecks() {
  const run = () => void checkForUpdates().catch(() => {}); // offline is not worth a message
  const first = setTimeout(run, 6000), every = setInterval(run, 6 * 3600_000);
  return () => { clearTimeout(first); clearInterval(every); };
}
export async function downloadUpdate(u: UpdateInfo) {
  try {
    await native.open(u.download);
    useRt.setState({ update: null });
    toast("Downloading in your browser. Quit Vitrine, then run the installer.");
  } catch (e) {
    toast(String(e), "error");
  }
}
export const skipUpdate = (u: UpdateInfo) => { update("general", { skipVersion: u.version }); useRt.setState({ update: null }); };
