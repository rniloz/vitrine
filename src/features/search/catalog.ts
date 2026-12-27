import { Activity, Camera, Folder, Lock, type LucideIcon, Moon, MoonStar, Trash2, Volume2 } from "lucide-react";
import { native } from "@/core/native";
import { useRt } from "@/core/runtime";
import { update } from "@/core/store";
import { openWindow } from "@/core/wm";

export interface SettingEntry { name: string; words: string; uri?: string; run?: () => void }
const own = (name: string, words: string, run: () => void): SettingEntry => ({ name, words, run });
const win = (name: string, words: string, page: string): SettingEntry => ({ name, words, uri: `ms-settings:${page}` });
const studio = (page: string) => () => openWindow("studio", { props: { page } });
const settings = (page: string) => () => openWindow("settings", { props: { page } });
/** Everything search can jump to: Vitrine's pages and real ms-settings links. */
export const SETTINGS: SettingEntry[] = [
  own("Themes", "appearance light dark mode studio", studio("themes")), own("Colors and accent", "tint text gradient", studio("colors")), own("Glass material", "blur transparency refraction reflection", studio("glass")),
  own("Icon styles", "global icons neon monochrome", studio("icons")), own("Dock settings", "position size magnification auto-hide", studio("dock")), own("Menu bar", "top bar status clock", studio("bar")), own("Alt+Tab", "window switcher task switching", studio("switcher")), own("Dynamic Island", "top pill music volume notch timer call", studio("island")), own("Clock format", "24 hour seconds date time", studio("bar")), own("Window buttons and font", "interface text size corners", studio("interface")), own("Check for updates", "new version download", settings("about")), own("Widgets", "desktop wallpaper clock date day music player calendar weather cpu memory note", settings("widgets")), own("Wallpaper", "background video gradient", studio("wallpaper")),
  own("Keyboard shortcuts", "hotkeys keys", settings("shortcuts")), own("iPhone and photos", "phone receive send pictures qr airdrop share", settings("phone")), own("Profiles", "export import backup configuration", settings("profiles")), own("Custom commands", "actions scripts", settings("commands")), own("Search settings", "history files web", settings("search")), own("System integrations", "status limitations", settings("system")),
  win("Display", "resolution scale brightness night light monitor", "display"), win("Sound", "audio volume speakers microphone", "sound"), win("Wi-Fi", "network internet wireless", "network-wifi"), win("Bluetooth and devices", "pair headphones mouse", "bluetooth"),
  win("Network and internet", "ethernet vpn proxy", "network"), win("Notifications", "do not disturb focus", "notifications"), win("Power and battery", "sleep energy", "powersleep"), win("Storage", "disk space cleanup", "storagesense"),
  win("Installed apps", "uninstall programs remove", "appsfeatures"), win("Default apps", "browser open with", "defaultapps"), win("Startup apps", "autostart boot", "startupapps"), win("Windows Update", "updates patches", "windowsupdate"),
  win("Personalization", "colors lock screen", "personalization"), win("Taskbar", "hide icons", "taskbar"), win("Mouse", "pointer cursor speed", "mousetouchpad"), win("Language and region", "keyboard layout", "regionlanguage"),
  win("Date and time", "clock timezone", "dateandtime"), win("Privacy and security", "permissions location camera", "privacy"), win("Accounts", "email sign-in user", "yourinfo"), win("Accessibility", "ease text size contrast", "easeofaccess"), win("About this PC", "specs system information version", "about"),
];
export const ACTIONS: { name: string; words: string; icon: LucideIcon; run: () => void | Promise<unknown> }[] = [
  { name: "Lock this PC", words: "lock screen sign", icon: Lock, run: () => native.action("lock") },
  { name: "Put this PC to sleep", words: "sleep suspend", icon: Moon, run: () => native.action("sleep") },
  { name: "Take a screenshot", words: "snip capture screen", icon: Camera, run: () => native.action("screenshot") },
  { name: "Open Task Manager", words: "processes performance", icon: Activity, run: () => native.action("task-manager") },
  { name: "Open File Explorer", words: "files folders", icon: Folder, run: () => native.action("explorer") },
  { name: "Empty Recycle Bin", words: "trash delete", icon: Trash2, run: () => native.action("recycle-empty") },
  { name: "Mute or unmute sound", words: "volume silence", icon: Volume2, run: async () => { const s = await native.status(["volume"]); await native.setVolume(null, !s.volume.value?.muted); } },
  { name: "Switch between light and dark", words: "theme mode", icon: MoonStar, run: () => update("appearance", (a) => ({ mode: (a.mode === "auto" ? useRt.getState().systemDark : a.mode === "dark") ? ("light" as const) : ("dark" as const) })) },
];
