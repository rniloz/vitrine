import { Command, Copy, Download, Info, Keyboard, LayoutDashboard, PlugZap, Plus, RotateCcw, Search, SlidersHorizontal, Smartphone, Trash2, Upload, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button, Group, IconButton, Row, Segmented, Select, TextField, Toggle } from "@/components/controls";
import { attempt } from "@/core/actions";
import { type CustomCommand, defaultsOf, SHORTCUT_ACTIONS, type ShortcutAction, type WEB } from "@/core/config";
import { type Cap, native, type Phone, type Profile, type Status } from "@/core/native";
import { toast, useRt } from "@/core/runtime";
import { applyBoot, flushAll, switchProfile, update, useConfig, useSection } from "@/core/store";
import { checkForUpdates } from "@/core/updates";
import { PhoneImage, phoneLine, Ring } from "@/components/Phone";
import { ReceivePhotos } from "./ReceivePhotos";
import { WidgetsPage } from "./WidgetsPage";
import { comboFrom, comboLabel, comboProblem } from "./shortcuts";

const PAGES = [
  { id: "general", name: "General", icon: SlidersHorizontal }, { id: "widgets", name: "Widgets", icon: LayoutDashboard }, { id: "shortcuts", name: "Shortcuts", icon: Keyboard }, { id: "search", name: "Search", icon: Search }, { id: "commands", name: "Commands", icon: Command },
  { id: "profiles", name: "Profiles", icon: Users }, { id: "phone", name: "iPhone", icon: Smartphone }, { id: "system", name: "System", icon: PlugZap }, { id: "about", name: "About", icon: Info },
] as const;

function General() {
  const g = useSection("general"), w = useSection("windows"), a = useSection("appearance");
  const { metrics, systemDark } = useRt();
  const [auto, setAuto] = useState<boolean | null>(null);
  useEffect(() => {
    native.autostart().then(setAuto).catch(() => {});
  }, []);
  const setMonitor = (monitor: string) => update("general", { monitor: monitor || null });
  return (
    <>
      <Group title="Startup"><Row label="Start with Windows"><Toggle label="Start with Windows" disabled={auto === null} on={!!auto} onChange={(v) => void attempt(native.setAutostart(v)).then((r) => r !== undefined && setAuto(r))} /></Row></Group>
      <Group title="Windows">
        <Row label="Use the dock as the taskbar" hint="Hides the Windows taskbar on this screen. It comes back when you quit Vitrine or hide the dock."><Toggle label="Use the dock as the taskbar" on={g.replaceTaskbar} onChange={(replaceTaskbar) => update("general", { replaceTaskbar })} /></Row>
        <Row label="Windows dark mode" hint={a.mode === "auto" ? "Vitrine follows this setting" : `Vitrine is set to ${a.mode}`}><Toggle label="Windows dark mode" on={systemDark} onChange={(v) => void attempt(native.setWindowsDark(v).then(() => true)).then((ok) => ok && useRt.setState({ systemDark: v }))} /></Row>
        <Row label="Step aside for full-screen apps" hint="Hides Vitrine while a game or video fills the screen"><Toggle label="Step aside for full-screen apps" on={g.hideFullscreen} onChange={(hideFullscreen) => update("general", { hideFullscreen })} /></Row>
        {(metrics?.monitors.length ?? 0) > 1 && <Row label="Show on"><Select label="Monitor" value={g.monitor ?? ""} options={[{ id: "", name: "Main display" }, ...metrics!.monitors.map((m, i) => ({ id: m, name: `Display ${i + 1}` }))]} onChange={setMonitor} /></Row>}
      </Group>
      <Group title="Vitrine windows">
        <Row label="When another app is active"><Segmented label="When another app is active" value={w.stepAside ? "aside" : "top"} options={[{ id: "aside", name: "Step aside" }, { id: "top", name: "Stay on top" }]} onChange={(v) => update("windows", { stepAside: v === "aside" })} /></Row>
        <Row label="Minimize effect" hint="For Vitrine's own windows"><Segmented label="Minimize effect" value={w.minimize} options={[{ id: "funnel", name: "Funnel" }, { id: "scale", name: "Scale" }]} onChange={(minimize) => update("windows", { minimize })} /></Row>
        <Row label="Snap to screen edges"><Toggle label="Snap to screen edges" on={w.snap} onChange={(snap) => update("windows", { snap })} /></Row>
        <Row label="Remembered positions"><Button disabled={!Object.keys(w.remember).length} onClick={() => update("windows", { remember: {} })}>Forget</Button></Row>
      </Group>
    </>
  );
}
const ACTION_NAMES: Record<ShortcutAction, string> = { search: "Open search", library: "Open App Library", control: "Open Control Center", studio: "Open Appearance Studio", dock: "Show or hide the dock" };
function Shortcuts() {
  const s = useSection("shortcuts");
  const errors = useRt((r) => r.shortcutErrors);
  const [rec, setRec] = useState<ShortcutAction | null>(null);
  useEffect(() => {
    if (!rec) return;
    // Release the global hooks so existing combinations can be typed here.
    void native.applyShortcuts({}).catch(() => {});
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRec(null);
      const combo = comboFrom(e);
      if (!combo) return;
      const problem = comboProblem(combo) ?? (SHORTCUT_ACTIONS.some((a) => a !== rec && s[a] === combo) ? "Another Vitrine action already uses that." : null);
      if (problem) return toast(problem, "error");
      update("shortcuts", { [rec]: combo });
      setRec(null);
    };
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.dispatchEvent(new Event("vitrine:shortcuts"));
    };
  }, [rec, s]);
  return (
    <Group title="Work in any app" aside={<Button kind="quiet" onClick={() => update("shortcuts", defaultsOf("shortcuts"))}><RotateCcw size={14} />Restore defaults</Button>}>
      {SHORTCUT_ACTIONS.map((a) => (
        <Row key={a} label={ACTION_NAMES[a]} hint={errors[a] && s[a] ? <span className="warn">{errors[a]}</span> : undefined}>
          <button type="button" className="keys" data-rec={rec === a || undefined} onClick={() => setRec(rec === a ? null : a)}>{rec === a ? "Press keys, Esc cancels" : s[a] ? comboLabel(s[a]).map((k) => <kbd key={k}>{k}</kbd>) : "Not set"}</button>
          <IconButton label={`Clear shortcut for ${ACTION_NAMES[a]}`} disabled={!s[a]} onClick={() => update("shortcuts", { [a]: "" })}><Trash2 size={14} /></IconButton>
        </Row>
      ))}
    </Group>
  );
}
function SearchPage() {
  const s = useSection("search");
  return (
    <>
      <Group title="Include in results">
        <Row label="Files and folders" hint="Uses the Windows Search index, or your personal folders when the index is off"><Toggle label="Files and folders" on={s.files} onChange={(files) => update("search", { files })} /></Row>
        <Row label="Settings"><Toggle label="Settings" on={s.settings} onChange={(settings) => update("search", { settings })} /></Row>
        <Row label="Commands"><Toggle label="Commands" on={s.commands} onChange={(commands) => update("search", { commands })} /></Row>
        <Row label="Web search" hint="Nothing is sent until you choose the web result"><Select<(typeof WEB)[number]> label="Web search" value={s.web} options={[{ id: "off", name: "Off" }, { id: "duckduckgo", name: "DuckDuckGo" }, { id: "google", name: "Google" }, { id: "bing", name: "Bing" }]} onChange={(web) => update("search", { web })} /></Row>
      </Group>
      <Group title="Privacy">
        <Row label="Remember searches" hint="Stored only on this PC"><Toggle label="Remember searches" on={s.history} onChange={(history) => update("search", { history })} /></Row>
        <Row label="Search history"><Button onClick={() => void attempt(native.historyClear().then(() => true)).then((ok) => ok && toast("Search history cleared."))}>Clear</Button></Row>
        <Row label="Choose which folders Windows indexes"><Button onClick={() => void attempt(native.open("ms-settings:cortana-windowssearch"))}>Open Windows Settings</Button></Row>
      </Group>
    </>
  );
}
function Commands() {
  const { custom } = useSection("search");
  const set = (l: CustomCommand[]) => update("search", { custom: l });
  const edit = (id: string, p: Partial<CustomCommand>) => set(custom.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const browse = async (id: string) => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const p = await open({ title: "Choose a program or file" });
    if (p) edit(id, { target: p });
  };
  return (
    <>
      <p className="lead">Commands appear in search. A command opens a program, a file, a folder, or a link.</p>
      {custom.map((c) => (
        <Group key={c.id} title={c.name || "New command"} aside={<><Button kind="quiet" disabled={!c.target} onClick={() => void attempt(native.open(c.target, c.args))}>Test</Button><IconButton label="Delete command" onClick={() => set(custom.filter((x) => x.id !== c.id))}><Trash2 size={14} /></IconButton></>}>
          <Row label="Name"><TextField aria-label="Command name" value={c.name} maxLength={80} onCommit={(name) => edit(c.id, { name })} /></Row>
          <Row label="Opens" hint="C:\path or https://"><TextField aria-label="Command target" value={c.target} onCommit={(target) => edit(c.id, { target: target.trim().replace(/^"|"$/g, "") })} /><Button onClick={() => void browse(c.id)}>Browse</Button></Row>
          <Row label="Arguments" hint="For programs only"><TextField aria-label="Command arguments" value={c.args} onCommit={(args) => edit(c.id, { args })} /></Row>
        </Group>
      ))}
      <Button onClick={() => set([...custom, { id: Math.random().toString(36).slice(2, 10), name: "", target: "", args: "" }])}><Plus size={16} />Add command</Button>
    </>
  );
}
function Profiles() {
  const profiles = useConfig((s) => s.profiles), active = useConfig((s) => s.profile);
  const [confirm, setConfirm] = useState<string | null>(null);
  const put = (l: Profile[] | undefined) => l && useConfig.setState({ profiles: l });
  const exportOne = async (p: Profile) => {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ title: "Export profile", defaultPath: `${p.name.replace(/[\\/:*?"<>|]/g, "-")}.vitrine`, filters: [{ name: "Vitrine profile", extensions: ["vitrine"] }] });
    if (!path) return;
    await flushAll();
    const n = await attempt(native.profileExport(p.id, path));
    if (n !== undefined) toast(n ? `Exported "${p.name}" with ${n} image${n === 1 ? "" : "s"}.` : `Exported "${p.name}".`);
  };
  const importOne = async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ title: "Import profile", filters: [{ name: "Vitrine profile", extensions: ["vitrine"] }] });
    if (!path) return;
    const l = await attempt(native.profileImport(path));
    if (!l) return;
    put(l);
    const b = await native.boot().catch(() => null);
    if (b) useRt.setState({ assets: b.assets });
    toast(`Imported "${l[l.length - 1].name}". Choose Use to switch to it.`);
  };
  return (
    <>
      <p className="lead">A profile holds every setting: dock, icons, themes, wallpaper, library and shortcuts.</p>
      <Group title="Profiles" aside={<><Button onClick={() => void importOne()}><Upload size={15} />Import</Button><Button onClick={() => void attempt(native.profileCreate("New profile", null)).then(put)}><Plus size={15} />New</Button></>}>
        {profiles.map((p) => (
          <div className="row" key={p.id}>
            <div className="row__label"><TextField aria-label="Profile name" value={p.name} maxLength={60} onCommit={(n) => void attempt(native.profileRename(p.id, n)).then(put)} /></div>
            <div className="row__control">
              {p.id === active ? <span className="badge">In use</span> : <Button onClick={() => void attempt(switchProfile(p.id))}>Use</Button>}
              <IconButton label={`Duplicate ${p.name}`} onClick={() => void flushAll().then(() => attempt(native.profileCreate(`${p.name} copy`, p.id))).then(put)}><Copy size={15} /></IconButton>
              <IconButton label={`Export ${p.name}`} onClick={() => void exportOne(p)}><Download size={15} /></IconButton>
              {confirm === `d${p.id}` ? <Button kind="danger" onClick={() => { setConfirm(null); void attempt(native.profileDelete(p.id)).then(put); }}>Delete for good</Button> : <IconButton label={`Delete ${p.name}`} disabled={p.id === active} onClick={() => setConfirm(`d${p.id}`)}><Trash2 size={15} /></IconButton>}
            </div>
          </div>
        ))}
      </Group>
      <Group title="Start over"><Row label="Restore every default in this profile" hint="Also clears folders, favorites and custom icons">{confirm === "reset" ? <><Button onClick={() => setConfirm(null)}>Keep</Button><Button kind="danger" onClick={() => { setConfirm(null); void flushAll().then(() => attempt(native.profileReset(active))).then((b) => { if (b) { applyBoot(b); toast("Defaults restored."); } }); }}>Restore defaults</Button></> : <Button onClick={() => setConfirm("reset")}>Restore</Button>}</Row></Group>
    </>
  );
}
const PARTS: { k: "volume" | "brightness" | "wifi" | "bluetooth" | "battery" | "display" | "media" | "recycle"; name: string; via: string }[] = [
  { k: "volume", name: "Volume and mute", via: "Core Audio" }, { k: "brightness", name: "Brightness", via: "WMI or DDC/CI" }, { k: "wifi", name: "Wi-Fi switch and status", via: "Windows.Devices.Radios, WLAN" }, { k: "bluetooth", name: "Bluetooth switch and devices", via: "Windows.Devices.Radios" },
  { k: "battery", name: "Battery", via: "System power status" }, { k: "display", name: "Display information", via: "Display settings" }, { k: "media", name: "Now playing", via: "System media controls" }, { k: "recycle", name: "Recycle Bin", via: "Windows shell" },
];
function System() {
  const [st, setSt] = useState<Partial<Status>>({});
  const { scan, installed, scanError } = useRt();
  const load = useCallback(() => void attempt(native.status(PARTS.map((p) => p.k))).then((s) => s && setSt(s)), []);
  useEffect(load, [load]);
  return (
    <Group title="What works on this PC" aside={<Button kind="quiet" onClick={load}>Check again</Button>}>
      <Row label="App detection" hint={scan === "error" ? scanError : `${installed.length} apps from the Windows app list`}><span className="badge" data-off={scan === "error" || undefined}>{scan === "ready" ? "Working" : scan === "loading" ? "Checking" : "Unavailable"}</span></Row>
      {PARTS.map((p) => { const c = st[p.k]; return <Row key={p.k} label={p.name} hint={c && !c.available ? c.reason : p.via}><span className="badge" data-off={(c && !c.available) || undefined}>{!c ? "Checking" : c.available ? "Working" : p.k === "media" ? "Idle" : "Unavailable"}</span></Row>; })}
      <Row label="Do Not Disturb" hint="Windows has no public way for apps to switch it, so Vitrine links to its settings page."><span className="badge" data-off>Unavailable</span></Row>
    </Group>
  );
}
function PhonePage() {
  const [p, setP] = useState<Cap<Phone> | null>(null);
  const i = useSection("island");
  useEffect(() => {
    let live = true;
    const load = () => void native.status(["phone"]).then((s) => { if (live) setP(s.phone); }).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => { live = false; clearInterval(t); };
  }, []);
  const v = p?.value;
  return (
    <>
      <Group title="Your iPhone">
        {v && <div className="phonehero"><PhoneImage model={v.model} height={170} /></div>}
        <Row label={v?.name ?? "iPhone"} hint={!p ? "Looking for it" : v ? phoneLine(v, "Connected over Bluetooth") : p.reason}>{v?.battery != null && <Ring value={v.battery} />}{p && !v && <Button kind="primary" onClick={() => void attempt(native.open("ms-settings:bluetooth"))}>Connect</Button>}</Row>
        <Row label="Show in the island" hint="On hover, when it connects, and when its battery reaches 20% or 10%"><Toggle label="Show iPhone in the island" on={i.phone} onChange={(phone) => update("island", { phone })} /></Row>
      </Group>
      {p && !v && <p className="lead">On your iPhone, open Settings &gt; Bluetooth and keep that screen open. Then press Connect, choose Add device in Windows, pick your iPhone and confirm the code on both.</p>}
      <ReceivePhotos />
      <p className="lead">Vitrine can read the connection and battery. Windows doesn't let apps read an iPhone's notifications, messages or calls. The photo comes from Apple's server, which sees only the model.</p>
    </>
  );
}
function About() {
  const dir = useRt((s) => s.dataDir);
  const g = useSection("general");
  const [version, setVersion] = useState("");
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const check = () => { setBusy(true); return checkForUpdates(true).then(setState).catch(() => setState("GitHub can't be reached. Check your connection.")).finally(() => setBusy(false)); };
  useEffect(() => { void import("@tauri-apps/api/app").then((m) => m.getVersion()).then(setVersion).catch(() => {}); }, []);
  return (
    <>
      <Group title="Vitrine"><Row label="Version" hint={state}><span>{version}</span><Button disabled={busy} onClick={() => void check()}>{busy ? "Checking" : "Check for updates"}</Button></Row><Row label="Tell me about new versions" hint="Asks GitHub every few hours. Sends nothing about you or this PC."><Toggle label="Tell me about new versions" on={g.updates} onChange={(updates) => update("general", { updates })} /></Row><Row label="Presentation" hint="See what this version added, or take the tour again"><Button onClick={() => useRt.setState({ show: "news" })}>What's new</Button><Button onClick={() => useRt.setState({ show: "intro" })}>Tour</Button></Row><Row label="Your data" hint={dir}><Button onClick={() => void attempt(native.open(dir))}>Open folder</Button></Row><Row label="Icons" hint="Interface and library glyphs"><span>Lucide, ISC license</span></Row></Group>
      <Button kind="danger" onClick={() => void flushAll().then(() => native.quit())}>Quit Vitrine</Button>
    </>
  );
}
const VIEW = { general: General, widgets: WidgetsPage, shortcuts: Shortcuts, search: SearchPage, commands: Commands, profiles: Profiles, phone: PhonePage, system: System, about: About };
export default function Settings({ p }: { win: string; p: Record<string, string> }) {
  const [page, setPage] = useState<keyof typeof VIEW>((p.page as keyof typeof VIEW) ?? "general");
  useEffect(() => { if (p.page && p.page in VIEW) setPage(p.page as keyof typeof VIEW); }, [p]);
  const View = VIEW[page];
  return (
    <div className="settings">
      <nav className="side" aria-label="Settings sections">{PAGES.map((x) => <button type="button" className="nav" key={x.id} aria-current={page === x.id ? "page" : undefined} onClick={() => setPage(x.id)}><x.icon size={16} strokeWidth={1.8} /><span>{x.name}</span></button>)}</nav>
      <div className="scroll" key={page}><View /></div>
    </div>
  );
}
