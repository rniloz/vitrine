import { describe, expect, it } from "vitest";
import { mergeApps, moveBefore, sortApps, stepWindow, strayId, strayWindows, visibleApps, windowsOf } from "@/core/apps";
import { needsSwitch, wallpaperFor } from "@/core/daynight";
import { accentFrom, contrast, hexToRgb, hsvToRgb, onColor, parseColor, rgbToHex, rgbToHsv } from "@/core/color";
import { coverRect } from "@/core/backdrop";
import { defaultsOf, iconStyle, parseConfig, SECTION_IDS, THEMES } from "@/core/config";
import { monthDays, timeText } from "@/core/clock";
import { diffStyle, ICON_COLORS, PRESETS, resolveStyle, tinted } from "@/core/iconStyle";
import type { AppEntry, RunningWindow } from "@/core/native";
import { rank, score } from "@/core/rank";
import type { App } from "@/core/runtime";
import { magnify, spring, step } from "@/core/spring";
import { funnel, reversed } from "@/core/funnel";
import { slidesSince, whatToShow } from "@/core/news";
import { longDate, newWidget, ordinal, skyOf } from "@/core/widgets";
import { clockText, left, parseTimer } from "@/core/timer";
import { newer, readRelease } from "@/core/updates";
import { fit, snapRect, snapZone } from "@/core/wm";
import { messageSize } from "@/features/island/Island";
import { calculate } from "@/features/search/calc";
import { comboFrom, comboProblem } from "@/features/settings/shortcuts";

const entry = (o: Partial<AppEntry>): AppEntry => ({ id: "app:x", name: "X", kind: "installed", aumid: "x", path: null, args: null, category: "Other", icon: null, mask: null, ...o });
const app = (o: Partial<App>): App => ({ ...entry(o), originalName: o.name ?? "X", realPath: o.path ?? null, ...o });
const win = (o: Partial<RunningWindow>): RunningWindow => ({ hwnd: 1, title: "t", exe: "", aumid: null, minimized: false, foreground: false, ...o });

describe("widgets", () => {
  it("repairs broken ones and drops doubles", () => {
    const l = parseConfig({ widgets: { list: [{ id: "a", kind: "clock", style: "nope", x: 9, scale: "big" }, { id: "a", kind: "note" }, { kind: "music" }, { id: "b", kind: "virus", lat: 500 }] } }).widgets.list;
    expect(l.map((w) => [w.id, w.kind, w.style])).toEqual([["a", "clock", "day"], ["b", "clock", "day"]]);
    expect([l[0].x, l[0].scale, l[1].lat]).toEqual([1, 1, 90]);
  });
  it("gives every new one its own id", () => {
    const a = newWidget("music"), b = newWidget("music", { ...a, x: 0.3 });
    expect(a.style).toBe("disc");
    expect(b.id).not.toBe(a.id);
    expect(b.x).toBe(0.3);
  });
  it("writes dates the way people do", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 24, 31].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "24th", "31st"]);
    expect(longDate(new Date(2026, 11, 24), "en-GB")).toBe("24th December 2026");
    expect(longDate(new Date(2026, 11, 24), "pl-PL")).toBe("24 grudnia 2026");
  });
  it("groups weather codes", () => {
    expect([0, 2, 3, 45, 61, 75, 80, 86, 95].map(skyOf)).toEqual(["sun", "partly", "cloud", "fog", "rain", "snow", "rain", "snow", "storm"]);
  });
});
describe("dock scrolling", () => {
  it("steps through the windows from the one in front and wraps around", () => {
    const l = [win({ hwnd: 30 }), win({ hwnd: 10 }), win({ hwnd: 20, foreground: true })];
    expect(stepWindow(l, undefined, 1)?.hwnd).toBe(30);
    expect(stepWindow(l, undefined, -1)?.hwnd).toBe(10);
    expect(stepWindow(l, 30, 1)?.hwnd).toBe(10);
    expect(stepWindow(l.map((w) => ({ ...w, foreground: false })), undefined, 1)?.hwnd).toBe(10);
    expect(stepWindow([], undefined, 1)).toBeUndefined();
  });
  it("finds open apps that aren't in the app list", () => {
    const known = { ...entry({ id: "app:a", aumid: null, path: "C:\\A\\alpha.exe" }), originalName: "A", realPath: null } as App;
    const link = { ...entry({ id: "app:d", aumid: null, path: "C:\\D\\delta.exe", category: "Documents & Links" }), originalName: "D", realPath: null } as App;
    const l = [win({ hwnd: 9, exe: "C:\\P\\Portable.exe" }), win({ hwnd: 1, exe: "C:\\A\\alpha.exe" }), win({ hwnd: 4, exe: "C:\\P\\portable.exe" }), win({ hwnd: 5, exe: "C:\\Py\\python.exe" }), win({ hwnd: 6, exe: "C:\\D\\delta.exe" })];
    const strays = strayWindows([known, link], l);
    expect(strays.map((w) => w.hwnd)).toEqual([4, 5, 6]);
    const app = { ...entry({ id: strayId(strays[0]), kind: "running", aumid: null }), originalName: "P", realPath: null } as App;
    expect(windowsOf(app, l).map((w) => w.hwnd)).toEqual([9, 4]);
  });
  it("moves apps that don't fit behind the more button", () => {
    const room = (k: number) => (n: number) => n <= k;
    expect(visibleApps(8, 0, room(30))).toBe(8);
    expect(visibleApps(40, 0, room(24))).toBe(24);
    expect(visibleApps(20, 10, room(30))).toBe(10);
    expect(visibleApps(20, 10, room(6))).toBe(6);
    expect(visibleApps(5, 10, room(0))).toBe(1);
    expect(visibleApps(0, 0, room(0))).toBe(0);
  });
});
describe("day and night wallpaper", () => {
  const w = { ...defaultsOf("wallpaper"), source: "image" as const, asset: "day.jpg", night: "night.jpg" };
  it("shows the second one only while dark", () => {
    expect(wallpaperFor(w, false).asset).toBe("day.jpg");
    expect(wallpaperFor(w, true).asset).toBe("night.jpg");
    expect(wallpaperFor({ ...w, night: null }, true).asset).toBe("day.jpg");
    expect(wallpaperFor({ ...w, source: "system" }, true).asset).toBe("day.jpg");
  });
  it("plays a video only on the live layer", () => {
    const v = { ...w, night: "night.mp4" };
    expect(wallpaperFor(v, true)).toBe(v);
    expect(wallpaperFor({ ...v, target: "live" }, true)).toMatchObject({ source: "video", asset: "night.mp4" });
  });
  it("changes the Windows wallpaper on a switch, never behind the user's back", () => {
    const now = { w: JSON.stringify(w), dark: false };
    expect(needsSwitch(w, true, true, now)).toBe(true);
    expect(needsSwitch(w, true, false, now)).toBe(true); // switched while Vitrine was closed
    expect(needsSwitch(w, false, true, now)).toBe(false);
    expect(needsSwitch(w, true, false, null)).toBe(false); // not applied by Vitrine
    expect(needsSwitch({ ...w, night: null }, true, true, now)).toBe(false);
    expect(needsSwitch({ ...w, target: "live" }, true, true, now)).toBe(false);
  });
});
describe("configuration", () => {
  it("fills every section with defaults and is stable when re-parsed", () => {
    const c = parseConfig({});
    expect(Object.keys(c).sort()).toEqual([...SECTION_IDS].sort());
    expect(parseConfig(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });
  it("repairs hostile or broken values instead of trusting them", () => {
    const c = parseConfig({
      dock: { edge: "diagonal", iconSize: 9e9, spacing: "4", items: ["a", "a", 5, null], color: "red" }, appearance: "nope",
      icons: { global: { radius: -5 }, overrides: { __proto__: { style: {} }, ok: { source: { kind: "asset", ref: "x" }, style: { glow: 7 } } } },
      control: { panels: [{ id: "wifi" }, { id: "wifi" }, { id: "bogus" }] },
    });
    expect(c.dock).toMatchObject({ edge: "bottom", iconSize: 88, spacing: 9, items: ["a"], color: "#ffffff" });
    expect(c.icons.global.radius).toBe(0);
    expect(c.icons.overrides.ok.style).toEqual({ glow: 1 });
    expect(({} as Record<string, unknown>).style).toBeUndefined();
    expect(new Set(c.control.panels.map((p) => p.id)).size).toBe(defaultsOf("control").panels.length);
  });
  it("ships themes whose text is readable on their own background", () => {
    for (const t of THEMES) expect(contrast(t.text, t.background), t.name).toBeGreaterThan(7);
  });
});
describe("colour", () => {
  it("round-trips HSV and parses user input", () => {
    for (const h of ["#000000", "#ffffff", "#e4604e", "#123456", "#00ff7f"]) expect(rgbToHex(hsvToRgb(...rgbToHsv(hexToRgb(h))))).toBe(h);
    expect(parseColor("#AbC")).toBe("#aabbcc");
    expect(parseColor("rgb(1, 2, 255)")).toBe("#0102ff");
    expect(parseColor("1 2 300")).toBeNull();
    expect(parseColor("tomato")).toBeNull();
  });
  it("picks readable text and a vivid accent", () => {
    expect(onColor("#ffffff")).toBe("#17161b");
    expect(onColor("#102040")).toBe("#ffffff");
    expect(accentFrom(["#808080", "#d04020"], "light")).toMatch(/^#/);
    expect(accentFrom([], "dark")).toBeNull();
  });
});
describe("icon styles", () => {
  const global = PRESETS.liquid.style;
  it("keeps overrides on top of a changing global style", () => {
    const mine = { ...global, preset: "custom" as const, glow: 0.7 };
    const patch = diffStyle(global, mine);
    expect(patch).toEqual({ preset: "custom", glow: 0.7 });
    const next = { ...global, radius: 50 };
    expect(resolveStyle(next, { source: null, style: patch })).toMatchObject({ radius: 50, glow: 0.7 });
  });
  it("a chosen preset doesn't drift when the global style changes", () => {
    const patch = diffStyle(global, PRESETS.neon.style);
    expect(resolveStyle(PRESETS.gradient.style, { source: null, style: patch })).toEqual(PRESETS.neon.style);
    expect(diffStyle(global, global)).toBeNull();
    expect(resolveStyle(global, undefined)).toBe(global);
  });
  it("every preset is valid", () => { for (const p of Object.values(PRESETS)) expect(iconStyle(p.style)).toEqual(p.style); });
});
describe("apps", () => {
  it("applies names, categories and missing files", () => {
    const lib = { ...defaultsOf("library"), names: { "app:x": "Mine" }, categories: { "app:x": "Fun" }, imported: [{ id: "imp:1", name: "Tool", path: "C:\\t.exe", args: "", realPath: null, category: "Other" }] };
    const l = mergeApps([entry({})], lib, { "imp:1": null });
    expect(l.find((a) => a.id === "app:x")).toMatchObject({ name: "Mine", originalName: "X", category: "Fun" });
    expect(l.find((a) => a.id === "imp:1")?.missing).toBe(true);
  });
  it("matches windows to the right app", () => {
    const discord = app({ aumid: "com.squirrel.Discord", path: "C:\\U\\Update.exe", args: "--processStart Discord.exe" });
    expect(windowsOf(discord, [win({ exe: "C:\\U\\app-1\\Discord.exe" }), win({ exe: "C:\\b.exe" })])).toHaveLength(1);
    const chrome = app({ aumid: "Chrome", path: "C:\\c\\chrome.exe" }), pwa = app({ aumid: "Chrome._crx_abc", path: "C:\\c\\chrome.exe", args: "--app-id=abc" });
    const wins = [win({ hwnd: 1, exe: "C:\\c\\chrome.exe", aumid: "Chrome" }), win({ hwnd: 2, exe: "C:\\c\\chrome.exe", aumid: "Chrome._crx_abc" })];
    expect(windowsOf(chrome, wins).map((w) => w.hwnd)).toEqual([1]);
    expect(windowsOf(pwa, wins).map((w) => w.hwnd)).toEqual([2]);
    expect(windowsOf(app({ aumid: "sdk", path: "C:\\Windows\\explorer.exe", args: "C:\\sdk" }), [win({ exe: "C:\\Windows\\explorer.exe" })])).toHaveLength(0);
    expect(windowsOf(app({ aumid: "Microsoft.Windows.Explorer" }), [win({ exe: "C:\\Windows\\explorer.exe" })])).toHaveLength(1);
    expect(windowsOf(app({ aumid: "s", path: "C:\\S\\steam.exe" }), [win({ exe: "C:\\S\\bin\\steamwebhelper.exe" }), win({ exe: "C:\\S\\steamapps\\game.exe" })])).toHaveLength(1);
  });
  it("matches Store apps that use a variant of their id", () => {
    const xbox = app({ aumid: "Pkg_8wek!Microsoft.Xbox.App" });
    expect(windowsOf(xbox, [win({ aumid: "Pkg_8wek!Microsoft.Xbox.AppL" })])).toHaveLength(1);
    expect(windowsOf(xbox, [win({ aumid: "Other_1!Microsoft.Xbox.App" })])).toHaveLength(0);
    expect(windowsOf(app({ aumid: "Chrome" }), [win({ aumid: "Chrome._crx_abc" })])).toHaveLength(0);
  });
  it("sorts and reorders", () => {
    const l = [app({ id: "b", name: "B", category: "1" }), app({ id: "a", name: "A", category: "2" })];
    const lib = { ...defaultsOf("library"), order: ["b", "a"], favorites: ["b"] };
    expect(sortApps(l, "name", lib, []).map((a) => a.id)).toEqual(["a", "b"]);
    expect(sortApps(l, "category", lib, []).map((a) => a.id)).toEqual(["b", "a"]);
    expect(sortApps(l, "custom", lib, []).map((a) => a.id)).toEqual(["b", "a"]);
    expect(sortApps(l, "favorites", lib, []).map((a) => a.id)).toEqual(["b", "a"]);
    expect(sortApps(l, "recent", lib, [{ id: "a", launches: 1, last: 9 }]).map((a) => a.id)).toEqual(["a", "b"]);
    expect(moveBefore(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(moveBefore(["a", "b"], "a", null)).toEqual(["b", "a"]);
  });
});
describe("search", () => {
  it("ranks exact, prefix, word, initials and fuzzy in that order", () => {
    const s = ["Code", "Code Blocks", "VS Code", "Encoder"].map((t) => score("code", t));
    expect([...s].sort((a, b) => b - a)).toEqual(s);
    expect(score("vsc", "Visual Studio Code")).toBeGreaterThan(0);
    expect(score("zolc", "Żółć")).toBeGreaterThan(0);
    expect(score("dscrd", "Discord")).toBeGreaterThan(0);
    expect(score("xy", "Discord")).toBe(0);
    expect(rank("paint", ["Spaint", "Paint"], (t) => [t])[0]).toBe("Paint");
  });
  it("calculates without evaluating code", () => {
    expect(calculate("2+2*3")).toBe("8");
    expect(calculate("(1+2)^2/3")).toBe("3");
    expect(calculate("0.1+0.2")).toBe("0.3");
    expect(calculate("-4*-2")).toBe("8");
    for (const bad of ["7", "2+", "1/0", "alert(1)", "(1+2", "1..2+3"]) expect(calculate(bad), bad).toBeNull();
  });
});
describe("windows and dock", () => {
  const area = { x: 0, y: 0, w: 1920, h: 1040 };
  it("snaps to halves, corners and full screen without overlapping", () => {
    expect(snapZone(2, 500, area)).toBe("left");
    expect(snapZone(1919, 10, area)).toBe("tr");
    expect(snapZone(900, 2, area)).toBe("max");
    expect(snapZone(900, 500, area)).toBeNull();
    const l = snapRect("left", area), r = snapRect("right", area);
    expect(l.x + l.w).toBeLessThan(r.x);
    expect(r.x + r.w).toBeLessThanOrEqual(1920);
  });
  it("never loses a window off screen", () => {
    const r = fit({ x: 99999, y: -500, w: 5000, h: 5000 }, area, 500, 300);
    expect(r.w).toBeLessThanOrEqual(1920);
    expect(r.y).toBe(0);
    expect(r.x).toBeLessThan(1920);
  });
  it("springs settle and magnification falls off smoothly", () => {
    const s = spring(0);
    s.to = 100;
    for (let i = 0; i < 300; i++) step(s, 1 / 60);
    expect(s.x).toBe(100);
    expect(magnify(0, 100, 1.6)).toBeCloseTo(1.6);
    expect(magnify(100, 100, 1.6)).toBe(1);
    expect(magnify(40, 100, 1.6)).toBeGreaterThan(magnify(80, 100, 1.6));
  });
  it("covers the screen with any wallpaper shape", () => {
    const r = coverRect(100, 100, 200, 100, { x: 0.5, y: 0.5, zoom: 1 });
    expect(r).toEqual({ x: 0, y: -50, w: 200, h: 200 });
  });
});
describe("shortcuts", () => {
  const e = (o: object) => ({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, code: "KeyA", ...o });
  it("records combinations and rejects harmful ones", () => {
    expect(comboFrom(e({ altKey: true, code: "AltLeft" }))).toBeNull();
    expect(comboFrom(e({ altKey: true, shiftKey: true }))).toBe("Alt+Shift+KeyA");
    expect(comboProblem("KeyA")).not.toBeNull();
    expect(comboProblem("Control+Alt+KeyA")).toContain("AltGr");
    expect(comboProblem("F9")).toBeNull();
  });
});

describe("updates", () => {
  it("compares versions by number, not text", () => {
    expect(newer("1.10.0", "1.9.9")).toBe(true);
    expect(newer("v2.0.0", "1.9.9")).toBe(true);
    for (const [a, b] of [["1.1.0", "1.1.0"], ["1.0.9", "1.1.0"], ["latest", "1.0.0"], ["1.2", "1.0.0"]]) expect(newer(a, b), a).toBe(false);
  });
  it("only accepts files from Vitrine's own releases", () => {
    const rel = (url: string, o: object = {}) => ({ tag_name: "v1.2.0", body: "x", assets: [{ browser_download_url: url }], ...o });
    const good = "https://github.com/rniloz/vitrine/releases/download/v1.2.0/Vitrine_1.2.0_x64-setup.exe";
    expect(readRelease(rel(good))).toMatchObject({ version: "1.2.0" });
    expect(readRelease(rel(good.replace("setup.exe", "update.zip")))).toMatchObject({ version: "1.2.0" });
    for (const bad of ["https://evil.example/Vitrine-setup.exe", "https://github.com/other/vitrine/releases/download/v1/x-setup.exe", good.replace(".exe", ".zip")]) expect(readRelease(rel(bad)), bad).toBeNull();
    expect(readRelease(rel(good, { prerelease: true }))).toBeNull();
    expect(readRelease(null)).toBeNull();
    expect(readRelease({ tag_name: "v1.2.0" })).toBeNull();
  });
});
describe("timers", () => {
  it("understands the ways people write a duration", () => {
    for (const [q, s] of [["timer 5", 300], ["Timer 90s", 90], ["timer 1:30", 90], ["10 min timer", 600], ["timer 1h", 3600], ["timer 1,5", 90], ["timer 2 hours", 7200]] as const) expect(parseTimer(q), q).toBe(s * 1000);
    for (const q of ["timer", "timer 0", "timer five", "5", "timer 25h", "timers 5", "timer 5 apples"]) expect(parseTimer(q), q).toBeNull();
  });
  it("shows time the way a clock does", () => {
    expect([0, 999, 61_000, 3_675_000].map(clockText)).toEqual(["0:00", "0:01", "1:01", "1:01:15"]);
    expect(left({ total: 9, end: 500, paused: null, done: false }, 900)).toBe(0);
    expect(left({ total: 9, end: 0, paused: 7, done: false }, 900)).toBe(7);
  });
});
describe("presentation", () => {
  it("shows the tour once and the news after an update", () => {
    expect(whatToShow(null, true)).toBe("intro");
    expect(whatToShow(null, false)).toBe("news");
    expect(whatToShow("1.9.0", false)).toBe("news");
    expect(whatToShow("2.4.0", false)).toBeNull();
    expect(whatToShow("2.3.0", false)).toBe("news");
    const all = [{ since: "2.4.0" }, { since: "2.3.0" }], since = (v: string | null) => slidesSince(all, v).map((s) => s.since);
    expect([since("2.3.0"), since("2.2.0"), since(null), since("2.4.0")]).toEqual([["2.4.0"], ["2.4.0", "2.3.0"], ["2.4.0", "2.3.0"], ["2.4.0"]]);
    expect(whatToShow("9.0.0", false)).toBeNull();
  });
});
describe("minimize effect", () => {
  it("starts as the whole window and ends in the target", () => {
    const f = funnel(800, 600, 400, 900), points = f.clipPath.map((c) => c.split(",").length);
    expect(new Set(points).size).toBe(1); // unequal counts can't be animated
    expect(f.clipPath[0]).toContain("polygon(0.0px 0.0px");
    expect(f.clipPath[0]).toContain("800.0px 600.0px");
    expect([f.y[0], f.y.at(-1), f.opacity[0]]).toEqual([0, 900, 1]);
    expect(f.opacity.at(-1)).toBeCloseTo(0);
    expect(reversed(f).y.at(-1)).toBe(0);
  });
});
describe("clock and calendar", () => {
  it("lays out whole weeks from the chosen first day", () => {
    const d = monthDays(2026, 11, 1); // December 2026 starts on a Tuesday
    expect(d).toHaveLength(42);
    expect(d[0].getDay()).toBe(1);
    expect([d[0].getDate(), d[1].getDate(), d[1].getMonth()]).toEqual([30, 1, 11]);
    expect(monthDays(2026, 1, 0)[0].getDate()).toBe(1); // February 2026 starts on a Sunday
  });
  it("formats hours the way the user picked", () => {
    const f = { ...defaultsOf("bar"), seconds: false }, t = new Date(2026, 0, 1, 15, 5);
    expect(timeText(t, { ...f, hours: "24" })).toContain("15");
    expect(timeText(t, { ...f, hours: "12" })).toMatch(/^3\D/);
  });
});
it("island messages get enough room for their text", () => {
  expect(messageSize("Saved.")).toEqual({ w: 220, h: 38 });
  const long = messageSize("x".repeat(140));
  expect(long.w).toBe(440);
  expect(long.h).toBeGreaterThan(70);
});
it("one-colour icons are valid styles", () => { for (const c of ICON_COLORS) expect(iconStyle(tinted(c.value))).toEqual(tinted(c.value)); });
