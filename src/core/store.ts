/** Persistent configuration + the Appearance Studio's unsaved draft. */
import { create } from "zustand";
import { type Config, defaultsOf, parseConfig, SCHEMA, SECTION_IDS, type SectionId } from "./config";
import { type Boot, errorText, native, type Profile } from "./native";
import { toast, useRt } from "./runtime";

export type DraftKeys = "appearance" | "dock" | "bar" | "island" | "switcher" | "icons" | "wallpaper";
export type Draft = Pick<Config, DraftKeys>;
export const DRAFT_KEYS: DraftKeys[] = ["appearance", "dock", "bar", "island", "switcher", "icons", "wallpaper"];

interface ConfigState {
  profile: number;
  profiles: Profile[];
  config: Config;
  draft: Draft | null;
  /** Whether the draft is also shown on the real dock and windows. */
  draftLive: boolean;
}
export const useConfig = create<ConfigState>(() => ({ profile: 0, profiles: [], config: parseConfig({}), draft: null, draftLive: true }));

const timers = new Map<SectionId, ReturnType<typeof setTimeout>>();
function persist(section: SectionId, delay = 250) {
  clearTimeout(timers.get(section));
  timers.set(section, setTimeout(() => void flushSection(section), delay));
}
async function flushSection(section: SectionId) {
  if (!timers.has(section)) return;
  clearTimeout(timers.get(section));
  timers.delete(section);
  const { profile, config } = useConfig.getState();
  try {
    await native.saveSection(profile, section, config[section]);
  } catch (e) {
    toast(`Couldn't save your settings. ${errorText(e)}`, "error");
  }
}
export const flushAll = () => Promise.all([...timers.keys()].map(flushSection));

export function update<K extends SectionId>(section: K, change: Partial<Config[K]> | ((s: Config[K]) => Partial<Config[K]>)) {
  useConfig.setState((s) => {
    const cur = s.config[section];
    const next = { ...cur, ...(typeof change === "function" ? change(cur) : change) } as Config[K];
    return { config: { ...s.config, [section]: next } };
  });
  persist(section);
}
export const resetSection = <K extends SectionId>(section: K) => update(section, defaultsOf(section));

/** What the launcher should render: the draft while previewing, else saved. */
export function pick<K extends SectionId>(s: ConfigState, k: K): Config[K] {
  return s.draft && s.draftLive && k in s.draft ? (s.draft[k as DraftKeys] as unknown as Config[K]) : s.config[k];
}
export const useSection = <K extends SectionId>(k: K): Config[K] => useConfig((s) => pick(s, k));

export function applyBoot(b: Boot) {
  useConfig.setState({ profile: b.profile, profiles: b.profiles, config: parseConfig(b.sections), draft: null });
  useRt.setState({ usage: b.usage, assets: b.assets, systemDark: b.dark, animations: b.animations, dataDir: b.dataDir });
}
export async function switchProfile(id: number) {
  await flushAll();
  applyBoot(await native.profileActivate(id));
}

// ---- draft editing -------------------------------------------------------
export const beginDraft = () =>
  useConfig.setState((s) => (s.draft ? {} : { draft: structuredClone(Object.fromEntries(DRAFT_KEYS.map((k) => [k, s.config[k]])) as unknown as Draft) }));
export function editDraft<K extends DraftKeys>(k: K, change: Partial<Draft[K]> | ((d: Draft[K]) => Partial<Draft[K]>)) {
  useConfig.setState((s) => {
    if (!s.draft) return {};
    const cur = s.draft[k];
    return { draft: { ...s.draft, [k]: { ...cur, ...(typeof change === "function" ? change(cur) : change) } } };
  });
}
export const draftDirty = (s: ConfigState) => !!s.draft && DRAFT_KEYS.some((k) => JSON.stringify(s.draft![k]) !== JSON.stringify(s.config[k]));
export function commitDraft() {
  const { draft } = useConfig.getState();
  if (!draft) return;
  for (const k of DRAFT_KEYS) {
    // Dock items may change while the studio is open; the live list wins.
    const v = k === "dock" ? { ...draft.dock, items: useConfig.getState().config.dock.items, seeded: useConfig.getState().config.dock.seeded } : draft[k];
    update(k, SCHEMA[k](v) as never);
  }
}
export const discardDraft = () => useConfig.setState({ draft: null });
export const revertDraft = () => {
  discardDraft();
  beginDraft();
};
export const defaultDraft = () =>
  useConfig.setState((s) => ({ draft: s.draft && { appearance: { ...defaultsOf("appearance"), custom: s.draft.appearance.custom }, dock: { ...defaultsOf("dock"), items: s.draft.dock.items, seeded: true }, bar: defaultsOf("bar"), island: defaultsOf("island"), switcher: defaultsOf("switcher"), icons: { ...s.draft.icons, global: defaultsOf("icons").global }, wallpaper: defaultsOf("wallpaper") } }));
export const ALL_SECTIONS = SECTION_IDS;
