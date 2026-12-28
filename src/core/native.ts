/** Typed bridge to the Rust side. The only module that calls `invoke`. */
import { Channel, convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface Cap<T> { available: boolean; reason: string | null; value: T | null }
export interface Profile { id: number; name: string; active: boolean; updatedAt: number }
export interface Asset { id: string; kind: "icon" | "wallpaper"; name: string; path: string; mask: string | null }
export interface Usage { id: string; launches: number; last: number }
export interface Boot { profile: number; profiles: Profile[]; sections: Record<string, unknown>; usage: Usage[]; assets: Asset[]; dark: boolean; animations: boolean; dataDir: string }
export interface AppEntry { id: string; name: string; kind: "installed" | "imported" | "running"; aumid: string | null; path: string | null; args: string | null; category: string; icon: string | null; mask: string | null }
export interface RunningWindow { hwnd: number; title: string; exe: string; aumid: string | null; minimized: boolean; foreground: boolean }
export interface FileHit { path: string; name: string; isDir: boolean; size: number; modified: number }
export interface FileSearch { hits: FileHit[]; source: "index" | "scan"; note: string | null }
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface Metrics { scale: number; width: number; height: number; insets: Insets; monitors: string[] }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Volume { level: number; muted: boolean; device: string }
export interface Brightness { level: number; method: string }
export interface Wifi { on: boolean; ssid: string | null; signal: number | null; note: string | null }
export interface Bluetooth { on: boolean; devices: string[] }
export interface Phone { name: string; model: string | null; battery: number | null }
export interface PhotoOffer { id: string; from: string; count: number; name: string | null; total: number; got: number; ready: boolean; thumb: string | null }
export interface PhotoState { on: boolean; listening: boolean; allowed: boolean; url: string | null; qr: string | null; qrSize: number; folder: string; error: string | null }
export interface SavedPhotos { folder: string; files: string[] }
/** Shares between 0 and 1. */
export interface PcLoad { cpu: number; memory: number; disk: number }
export interface DeviceBattery { name: string; battery: number }
/** An app that is using the microphone. */
export interface Call { name: string; file: string; path: string | null; since: number; muted: boolean }
export interface Battery { percent: number; charging: boolean; minutes: number | null }
export interface Display { name: string; width: number; height: number; hz: number; primary: boolean }
export interface NowPlaying { title: string; artist: string; app: string; playing: boolean; canNext: boolean; canPrev: boolean; art: string | null; position: number | null; duration: number | null }
export interface RecycleBin { items: number; bytes: number }
export interface Status {
  volume: Cap<Volume>; brightness: Cap<Brightness>; wifi: Cap<Wifi>; bluetooth: Cap<Bluetooth>; battery: Cap<Battery>; phone: Cap<Phone>; batteries: DeviceBattery[]; call: Call | null;
  display: Cap<Display[]>; media: Cap<NowPlaying>; mediaInfo: Cap<NowPlaying>; recycle: Cap<RecycleBin>; dark: boolean; pc: PcLoad;
}
/** `foreign`: another program draws the desktop, not Windows. */
export interface DesktopPicture { path: string | null; foreign: boolean; color: string }
export interface BakeSpec { asset: string | null; colors: [string, string] | null; angle: number; width: number; height: number; x: number; y: number; zoom: number; brightness: number; saturation: number; blur: number }

export const native = {
  boot: () => invoke<Boot>("boot"),
  saveSection: (profile: number, section: string, value: unknown) => invoke<void>("config_save", { profile, section, value }),
  profileCreate: (name: string, copyFrom: number | null) => invoke<Profile[]>("profile_create", { name, copyFrom }),
  profileRename: (id: number, name: string) => invoke<Profile[]>("profile_rename", { id, name }),
  profileDelete: (id: number) => invoke<Profile[]>("profile_delete", { id }),
  profileActivate: (id: number) => invoke<Boot>("profile_activate", { id }),
  profileReset: (id: number) => invoke<Boot>("profile_reset", { id }),
  profileExport: (id: number, path: string) => invoke<number>("profile_export", { id, path }),
  profileImport: (path: string) => invoke<Profile[]>("profile_import", { path }),
  assetImport: (path: string, kind: "icon" | "wallpaper") => invoke<Asset>("asset_import", { path, kind }),
  assetRemove: (id: string) => invoke<Asset[]>("asset_remove", { id }),
  palette: (id: string | null) => invoke<string[]>("asset_palette", { id }),
  systemWallpaper: () => invoke<DesktopPicture>("wallpaper_system"),
  applyWallpaper: (spec: BakeSpec) => invoke<void>("wallpaper_apply", { spec }),
  restoreWallpaper: () => invoke<void>("wallpaper_restore"),
  stage: (on: boolean, solid: boolean) => invoke<void>("stage_set", { on, solid }),
  stageRegions: (regions: Rect[]) => invoke<void>("stage_regions", { regions }),
  scanApps: () => invoke<AppEntry[]>("apps_scan"),
  appIcons: (ids: string[]) => invoke<[string, string | null, string | null][]>("apps_icons", { ids }),
  importApp: (path: string) => invoke<{ entry: AppEntry; realPath: string | null }>("app_import", { path }),
  launch: (t: { id: string; aumid: string | null; path: string | null; args: string | null; admin?: boolean }) => invoke<Usage[]>("app_launch", { target: t }),
  windows: () => invoke<RunningWindow[]>("windows_list"),
  windowApp: (hwnd: number, id: string) => invoke<AppEntry>("window_app", { hwnd, id }),
  windowPreview: (hwnd: number) => invoke<string | null>("window_preview", { hwnd }),
  windowAction: (hwnd: number, action: "focus" | "minimize" | "close") => invoke<void>("window_action", { hwnd, action }),
  searchFiles: (query: string, limit: number) => invoke<FileSearch>("files_search", { query, limit }),
  fileIcon: (path: string) => invoke<string | null>("file_icon", { path }),
  open: (target: string, args?: string) => invoke<void>("open_target", { target, args: args || null }),
  reveal: (path: string) => invoke<void>("reveal", { path }),
  action: (name: string) => invoke<void>("system_action", { name }),
  historyAdd: (query: string) => invoke<string[]>("history_add", { query }),
  history: () => invoke<string[]>("history_list"),
  historyClear: () => invoke<void>("history_clear"),
  status: <K extends keyof Status>(parts: K[]) => invoke<Pick<Status, K>>("status", { parts }),
  setVolume: (level: number | null, muted: boolean | null) => invoke<void>("volume_set", { level, muted }),
  muteMic: (on: boolean) => invoke<void>("mic_mute", { on }),
  setBrightness: (level: number) => invoke<void>("brightness_set", { level }),
  setRadio: (kind: "wifi" | "bluetooth", on: boolean) => invoke<void>("radio_set", { kind, on }),
  media: (action: "toggle" | "next" | "prev") => invoke<void>("media_control", { action }),
  setWindowsDark: (dark: boolean) => invoke<void>("windows_dark_set", { dark }),
  photos: () => invoke<PhotoState>("photos_state"),
  photosSet: (on: boolean) => invoke<PhotoState>("photos_set", { on }),
  photosAllow: () => invoke<PhotoState>("photos_allow"),
  photosRenew: () => invoke<PhotoState>("photos_renew"),
  photoOffers: () => invoke<PhotoOffer[]>("photos_list"),
  photoAnswer: (id: string, accept: boolean) => invoke<SavedPhotos | null>("photos_answer", { id, accept }),
  copyFiles: (paths: string[]) => invoke<void>("files_copy", { paths }),
  peekTaskbar: (seconds: number) => invoke<void>("taskbar_peek", { seconds }),
  metrics: () => invoke<Metrics>("metrics"),
  regions: (regions: Rect[], captureAll: boolean) => invoke<void>("overlay_regions", { regions, captureAll }),
  overlayOptions: (o: { hideFullscreen: boolean; islandFullscreen: boolean; replaceTaskbar: boolean; monitor: string | null; reserveEdge: string; reservePx: number; barPx: number }) => invoke<void>("overlay_options", o),
  focus: () => invoke<void>("overlay_focus"),
  releaseFocus: () => invoke<void>("overlay_release_focus"),
  ready: () => invoke<void>("overlay_ready"),
  liveGlass: (on: boolean, onFrame: (b: ArrayBuffer) => void) => {
    const channel = new Channel<ArrayBuffer>();
    channel.onmessage = onFrame;
    return invoke<void>("live_glass", { on, channel });
  },
  liveSurfaces: (surfaces: { id: number; rect: Rect }[]) => invoke<void>("live_surfaces", { surfaces }),
  switcherOptions: (o: { on: boolean; group: boolean; minimized: boolean }) => invoke<void>("switcher_options", o),
  switcherPick: (index: number, go: boolean) => invoke<void>("switcher_pick", { index, go }),
  quit: () => invoke<void>("quit"),
  installUpdate: (version: string, onProgress: (percent: number) => void) => {
    const channel = new Channel<number>();
    channel.onmessage = onProgress;
    return invoke<void>("update_install", { version, channel });
  },
  restartUpdated: () => invoke<void>("update_restart"),
  applyShortcuts: (bindings: Record<string, string>) => invoke<Record<string, string>>("shortcuts_apply", { bindings }),
  autostart: () => invoke<boolean>("autostart_get"),
  setAutostart: (on: boolean) => invoke<boolean>("autostart_set", { on }),
};
/** A "?tag" suffix (never legal in a Windows path) busts the image cache. */
export const fileUrl = (path: string) => {
  const [p, tag] = path.split("?");
  return convertFileSrc(p) + (tag ? `?${tag}` : "");
};
export const on = <T>(event: string, f: (p: T) => void): Promise<UnlistenFn> => listen<T>(event, (e) => f(e.payload));
/** Rust errors arrive as plain strings that are already written for people. */
export const errorText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong.");
