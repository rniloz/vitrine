/** The complete, versionable configuration model of a profile. */
import { arr, bool, color, type Infer, num, obj, oneOf, opt, partial, rec, str, strings } from "./schema";

export const EDGES = ["bottom", "top", "left", "right"] as const;
export type Edge = (typeof EDGES)[number];

export const glass = obj({
  transparency: num(0.72, 0, 1),
  blur: num(9, 0, 60),
  saturation: num(1.35, 0, 3),
  reflection: num(0.55, 0, 1),
  border: num(0.6, 0, 1),
  highlight: num(0.5, 0, 1),
  shadow: num(0.45, 0, 1),
  refraction: num(0.8, 0, 1),
});
export type GlassMaterial = Infer<typeof glass>;
export const gradient = obj({ on: bool(false), from: color("#f7b38b"), to: color("#6a4c93"), angle: num(135, 0, 360) });
export type Gradient = Infer<typeof gradient>;

const theme = obj({
  id: str("clear-light", 60),
  name: str("Clear", 60),
  mode: oneOf("light", ["light", "dark"]),
  accent: color("#e4604e"),
  background: color("#f4f3f6"),
  tint: color("#ffffff"),
  border: color("#ffffff"),
  icon: color("#1d1c22"),
  text: color("#17161b"),
  highlight: color("#ffffff"),
  gradient,
  glass,
});
export type Theme = Infer<typeof theme>;

const T = (id: string, name: string, mode: "light" | "dark", o: Partial<Omit<Theme, "glass" | "gradient">> & { glass?: Partial<GlassMaterial>; gradient?: Partial<Gradient> } = {}): Theme => {
  const base = mode === "dark" ? { accent: "#ff7f6b", background: "#17161b", tint: "#16151a", border: "#ffffff", icon: "#f5f4f7", text: "#f7f6f9", highlight: "#ffffff" } : {};
  const g = mode === "dark" ? { transparency: 0.74, border: 0.7, highlight: 0.6, shadow: 0.6, reflection: 0.6 } : {};
  return theme({ ...base, ...o, id, name, mode, glass: { ...g, ...o.glass }, gradient: o.gradient });
};
export const THEMES: Theme[] = [
  T("clear-light", "Clear", "light"),
  T("clear-dark", "Clear Dark", "dark"),
  T("porcelain", "Porcelain", "light", { accent: "#2f6f73", background: "#f8f7f4", tint: "#fdfcf8", text: "#1c2322", icon: "#1c2322", glass: { transparency: 0.32, blur: 30, saturation: 1.1, refraction: 0.35 } }),
  T("graphite", "Graphite", "dark", { accent: "#9fb4c7", background: "#1b1d20", tint: "#202328", glass: { transparency: 0.28, blur: 34, saturation: 0.9, refraction: 0.3 } }),
  T("invisible", "Invisible", "light", { accent: "#3a63d8", glass: { transparency: 0.97, blur: 2, saturation: 1.15, refraction: 1, reflection: 0.75, border: 0.85, highlight: 0.8 } }),
  T("night-water", "Night Water", "dark", { accent: "#58c4dd", tint: "#0b1f2b", background: "#0c1a22", glass: { transparency: 0.86, blur: 5, refraction: 1, reflection: 0.7, border: 0.7 } }),
  T("sea-glass", "Sea Glass", "light", { accent: "#0f8a7a", tint: "#b9eadc", background: "#e8f6f1", text: "#0d2b26", icon: "#0d2b26", glass: { transparency: 0.55, blur: 18, saturation: 1.5 } }),
  T("amber", "Amber", "dark", { accent: "#ffb45c", tint: "#4a2408", background: "#241407", text: "#fff3e4", icon: "#fff3e4", border: "#ffd9a8", glass: { transparency: 0.58, blur: 16, saturation: 1.6 } }),
  T("orchid", "Orchid", "dark", { accent: "#f08bd0", tint: "#3b1640", background: "#210e25", text: "#fdeffa", icon: "#fdeffa", border: "#ffc9f0", gradient: { on: true, from: "#6b2a7a", to: "#28123f", angle: 140 }, glass: { transparency: 0.5, blur: 20, saturation: 1.5 } }),
  T("dawn", "Dawn", "light", { accent: "#d9486a", tint: "#fff0ea", background: "#fff4ef", text: "#2c1520", icon: "#2c1520", gradient: { on: true, from: "#ffd9c2", to: "#e3d3ff", angle: 120 }, glass: { transparency: 0.46, blur: 22, saturation: 1.4 } }),
];
export const themeById = (id: string) => THEMES.find((t) => t.id === id);

export const FONTS = ["default", "bahnschrift", "calibri", "candara", "georgia", "cascadia"] as const;
export const FONT_STACKS: Record<(typeof FONTS)[number], { name: string; css: string | null }> = {
  default: { name: "Windows default", css: null }, bahnschrift: { name: "Bahnschrift", css: "Bahnschrift" }, calibri: { name: "Calibri", css: "Calibri" },
  candara: { name: "Candara", css: "Candara" }, georgia: { name: "Georgia", css: "Georgia" }, cascadia: { name: "Cascadia Mono", css: "'Cascadia Mono', Consolas" },
};
const appearance = obj({
  mode: oneOf("auto", ["light", "dark", "auto"]),
  light: (v: unknown) => theme(v ?? THEMES[0]),
  dark: (v: unknown) => theme(v ?? THEMES[1]),
  custom: arr(theme, 60),
  /** Glass blurs whatever is behind it, not only the wallpaper. */
  blurBehind: bool(false),
  motion: oneOf("system", ["system", "full", "reduced"]),
  autoAccent: bool(false),
  font: oneOf("default", FONTS),
  textSize: num(1, 0.85, 1.25),
  buttons: oneOf("right", ["right", "left"]),
  winRadius: num(24, 0, 40),
});
export type Appearance = Infer<typeof appearance>;

const dock = obj({
  edge: oneOf("bottom", EDGES),
  align: oneOf("center", ["start", "center", "end"]),
  scale: num(1, 0.6, 1.6),
  iconSize: num(46, 24, 88),
  spacing: num(9, 0, 32),
  padding: num(9, 2, 32),
  length: num(0, 0, 100),
  radius: num(22, 0, 60),
  margin: num(10, 0, 60),
  magnify: num(1.5, 1, 2.4),
  autoHide: bool(false),
  indicators: bool(true),
  indicatorStyle: oneOf("dot", ["dot", "bar", "glow"]),
  launchEffect: oneOf("bounce", ["bounce", "pulse", "none"]),
  hoverPreview: bool(true),
  labels: bool(true),
  reserve: bool(false),
  /** Most apps shown before the rest moves behind "..."; 0: as many as fit. */
  maxApps: num(0, 0, 30),
  showStart: bool(true),
  showLibrary: bool(true),
  showSearch: bool(true),
  showControl: bool(true),
  showBin: bool(true),
  showClock: bool(true),
  ownGlass: bool(false),
  glass,
  color: color("#ffffff"),
  gradient,
  items: strings(80),
  /** Set once the dock got its first suggested apps, so emptying it sticks. */
  seeded: bool(false),
});
export type DockConfig = Infer<typeof dock>;
/** The optional menu bar along the top, and the clock format used everywhere. */
const bar = obj({
  on: bool(false),
  look: oneOf("clear", ["clear", "glass", "floating"]),
  height: num(30, 24, 44),
  reserve: bool(true),
  showApp: bool(true),
  showMedia: bool(true),
  showNetwork: bool(true),
  showVolume: bool(true),
  showBattery: bool(true),
  showSearch: bool(true),
  showControl: bool(true),
  showClock: bool(true),
  hours: oneOf("system", ["system", "12", "24"]),
  seconds: bool(false),
  weekday: bool(true),
  date: bool(true),
});
export type BarConfig = Infer<typeof bar>;
/** The pill at the top centre that grows when something happens. */
const island = obj({
  on: bool(true),
  look: oneOf("black", ["black", "glass", "accent"]),
  shape: oneOf("pill", ["pill", "notch"]),
  idle: oneOf("pill", ["pill", "hidden"]),
  fullscreen: bool(false),
  phone: bool(true),
  calls: bool(true),
  open: oneOf("hover", ["hover", "click"]),
  scale: num(1, 0.8, 1.5),
  offset: num(8, 0, 60),
  music: bool(true),
  volume: bool(true),
  devices: bool(true),
  messages: bool(true),
});
export type IslandConfig = Infer<typeof island>;

export const ICON_PRESETS = ["original", "dark", "clear", "tinted", "minimal", "monochrome", "liquid", "neon", "gradient", "frosted", "custom"] as const;
export type IconPreset = (typeof ICON_PRESETS)[number];
const styleShape = {
  preset: oneOf("original", ICON_PRESETS),
  /** "image" keeps the artwork, "glyph" recolours the extracted logo. */
  render: oneOf("image", ["image", "glyph"]),
  bg: oneOf("none", ["none", "solid", "gradient"]),
  bgColor: color("#ffffff"),
  bgColor2: color("#c9ccd6"),
  bgAngle: num(160, 0, 360),
  glass: num(0, 0, 1),
  logo: color("#ffffff"),
  /** Colours the logo with the app's own main colour. */
  logoAuto: bool(false),
  tint: color("#e4604e"),
  tintAmount: num(0, 0, 1),
  mono: bool(false),
  radius: num(26, 0, 50),
  size: num(1, 0.3, 1.3),
  reflection: num(0, 0, 1),
  border: num(0, 0, 1),
  shadow: num(0.35, 0, 1),
  glow: num(0, 0, 1),
  glowColor: color("#5ad1ff"),
};
export const iconStyle = obj(styleShape);
export const iconStylePatch = partial(styleShape);
export type IconStyle = Infer<typeof iconStyle>;
export type IconStylePatch = Infer<typeof iconStylePatch>;

const iconSource = obj({ kind: oneOf("glyph", ["glyph", "asset"]), ref: str("", 80) });
export type IconSource = Infer<typeof iconSource>;
const iconOverride = obj({ source: opt(iconSource), style: opt(iconStylePatch) });
export type IconOverride = Infer<typeof iconOverride>;
const icons = obj({ global: iconStyle, overrides: rec(iconOverride) });
export type IconsConfig = Infer<typeof icons>;

const folder = obj({ id: str("", 60), name: str("Folder", 60), color: color("#8fa3bf"), icon: opt(str("", 60)), apps: strings() });
export type Folder = Infer<typeof folder>;
const imported = obj({ id: str("", 80), name: str("App", 120), path: str("", 1024), args: str("", 2048), realPath: opt(str("", 1024)), category: str("Other", 40) });
export type ImportedApp = Infer<typeof imported>;
export const SORTS = ["name", "category", "recent", "favorites", "custom"] as const;
const library = obj({
  imported: arr(imported, 500),
  names: rec(str("", 120)),
  categories: rec(str("Other", 40)),
  hidden: strings(),
  favorites: strings(),
  folders: arr(folder, 200),
  order: strings(5000),
  sort: oneOf("name", SORTS),
  iconSize: num(58, 32, 112),
  gap: num(14, 2, 48),
  labels: bool(true),
  density: oneOf("regular", ["compact", "regular", "airy"]),
  background: num(0.25, 0, 1),
});
export type LibraryConfig = Infer<typeof library>;

const wallpaper = obj({
  source: oneOf("system", ["system", "image", "video", "gradient"]),
  asset: opt(str("", 80)),
  /** Shown instead of `asset` while the theme is dark. */
  night: opt(str("", 80)),
  from: color("#f6c9a8"),
  to: color("#54407a"),
  angle: num(160, 0, 360),
  x: num(0.5, 0, 1),
  y: num(0.5, 0, 1),
  zoom: num(1, 1, 4),
  brightness: num(1, 0.2, 1.6),
  saturation: num(1, 0, 2.5),
  blur: num(0, 0, 60),
  /** "windows" sets the real wallpaper, "live" shows Vitrine's own layer. */
  target: oneOf("windows", ["windows", "live"]),
});
export type WallpaperConfig = Infer<typeof wallpaper>;

export const PANELS = ["wifi", "bluetooth", "media", "theme", "dnd", "display", "battery", "settings", "brightness", "volume"] as const;
export type PanelId = (typeof PANELS)[number];
export type PanelSize = "s" | "m" | "l" | "w";
const panel = obj({ id: oneOf("wifi", PANELS), size: oneOf("m", ["s", "m", "l", "w"]), visible: bool(true), color: opt(color("#ffffff")) });
export type PanelConfig = Infer<typeof panel>;
const PANEL_DEFAULTS: PanelConfig[] = [
  { id: "wifi", size: "m", visible: true, color: null },
  { id: "media", size: "l", visible: true, color: null },
  { id: "bluetooth", size: "m", visible: true, color: null },
  { id: "theme", size: "s", visible: true, color: null },
  { id: "settings", size: "s", visible: true, color: null },
  { id: "dnd", size: "m", visible: true, color: null },
  { id: "display", size: "m", visible: true, color: null },
  { id: "battery", size: "m", visible: true, color: null },
  { id: "brightness", size: "w", visible: true, color: null },
  { id: "volume", size: "w", visible: true, color: null },
];
const control = obj({
  panels: (v: unknown): PanelConfig[] => {
    const seen = new Set<string>();
    const list = (Array.isArray(v) ? v.map(panel) : PANEL_DEFAULTS).filter((p) => !seen.has(p.id) && seen.add(p.id));
    // Panels added in later versions appear at the end instead of vanishing.
    return [...list, ...PANEL_DEFAULTS.filter((p) => !seen.has(p.id))];
  },
});
export type ControlConfig = Infer<typeof control>;

const windows = obj({
  minimize: oneOf("funnel", ["funnel", "scale"]),
  snap: bool(true),
  stepAside: bool(true),
  remember: rec(obj({ x: num(0, -9999, 99999), y: num(0, -9999, 99999), w: num(800, 200, 9999), h: num(560, 160, 9999), max: bool(false) }), 60),
});
export type WindowsConfig = Infer<typeof windows>;

const command = obj({ id: str("", 60), name: str("", 80), target: str("", 2048), args: str("", 2048) });
export type CustomCommand = Infer<typeof command>;
export const WEB = ["off", "duckduckgo", "google", "bing"] as const;
const search = obj({ files: bool(true), settings: bool(true), commands: bool(true), history: bool(true), web: oneOf("duckduckgo", WEB), custom: arr(command, 200) });
export type SearchConfig = Infer<typeof search>;

export const WIDGET_KINDS = ["clock", "music", "calendar", "weather", "pc", "note"] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];
/** The first one is the default. */
export const WIDGET_STYLES: Record<WidgetKind, { id: string; name: string }[]> = {
  clock: [{ id: "day", name: "Big day" }, { id: "digital", name: "Digital" }, { id: "stack", name: "Stacked" }, { id: "analog", name: "Analog" }],
  music: [{ id: "disc", name: "Record" }, { id: "cover", name: "Cover" }], calendar: [{ id: "month", name: "Month" }], weather: [{ id: "now", name: "Now" }], pc: [{ id: "rings", name: "Rings" }], note: [{ id: "text", name: "Text" }],
};
export const WIDGET_FONTS = [{ id: "round", name: "Rounded" }, { id: "system", name: "Windows" }, { id: "serif", name: "Serif" }, { id: "mono", name: "Mono" }] as const;
const widgetShape = obj({
  id: str("", 40),
  kind: oneOf("clock", WIDGET_KINDS),
  style: str("", 20),
  /** Share of the free space to the left and above. */
  x: num(0.5, 0, 1),
  y: num(0.5, 0, 1),
  scale: num(1, 0.5, 3),
  color: color("#ffffff"),
  opacity: num(1, 0.2, 1),
  font: oneOf("round", ["round", "system", "serif", "mono"]),
  panel: oneOf("none", ["none", "dark", "light"]),
  shadow: bool(true),
  seconds: bool(false),
  lang: oneOf("system", ["system", "en"]),
  /** The note itself, or the name of the city. */
  text: str("", 500),
  lat: opt(num(0, -90, 90)),
  lon: opt(num(0, -180, 180)),
});
export type Widget = Infer<typeof widgetShape>;
const widget = (v: unknown): Widget => {
  const w = widgetShape(v), all = WIDGET_STYLES[w.kind];
  return all.some((s) => s.id === w.style) ? w : { ...w, style: all[0].id };
};
const widgets = obj({
  on: bool(true),
  list: (v: unknown): Widget[] => {
    const seen = new Set<string>();
    return arr(widget, 12)(v).filter((w) => w.id && !seen.has(w.id) && seen.add(w.id));
  },
});
export type WidgetsConfig = Infer<typeof widgets>;

export const SHORTCUT_ACTIONS = ["search", "library", "control", "studio", "dock"] as const;
export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number];
const shortcuts = obj({
  search: str("Alt+Space", 60),
  library: str("Alt+Shift+KeyL", 60),
  control: str("Alt+Shift+KeyC", 60),
  studio: str("Alt+Shift+KeyS", 60),
  dock: str("Alt+Shift+KeyD", 60),
});
export type ShortcutsConfig = Infer<typeof shortcuts>;
const general = obj({ replaceTaskbar: bool(true), hideFullscreen: bool(true), updates: bool(true), skipVersion: str("", 30), monitor: opt(str("", 200)), welcomed: bool(false) });

/** Vitrine's Alt+Tab. */
const switcher = obj({
  on: bool(true),
  layout: oneOf("previews", ["previews", "icons", "list"]),
  scale: num(1, 0.7, 1.5),
  titles: bool(true),
  group: bool(false),
  minimized: bool(true),
  dim: num(0.25, 0, 0.7),
  place: oneOf("center", ["center", "top", "bottom"]),
});
export type SwitcherConfig = Infer<typeof switcher>;

export const SCHEMA = { appearance, dock, bar, island, switcher, icons, library, wallpaper, widgets, control, windows, search, shortcuts, general };
export type SectionId = keyof typeof SCHEMA;
export type Config = { [K in SectionId]: Infer<(typeof SCHEMA)[K]> };
export const SECTION_IDS = Object.keys(SCHEMA) as SectionId[];

export const parseConfig = (raw: Partial<Record<string, unknown>>): Config =>
  Object.fromEntries(SECTION_IDS.map((k) => [k, SCHEMA[k](raw[k])])) as Config;
export const defaultsOf = <K extends SectionId>(k: K): Config[K] => SCHEMA[k](undefined) as Config[K];
