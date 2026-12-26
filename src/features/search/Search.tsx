import { AppWindow, Calculator, ClipboardCopy, CornerDownLeft, File as FileIcon, Folder, FolderOpen, Globe, History, type LucideIcon, Search as SearchIcon, Settings2, Terminal, Timer, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppIcon } from "@/components/AppIcon";
import { Glass } from "@/components/Glass";
import { activate, appMenu, attempt, launch } from "@/core/actions";
import { launchesOf } from "@/core/apps";
import { type FileHit, fileUrl, native } from "@/core/native";
import { rank } from "@/core/rank";
import { toast, useRt } from "@/core/runtime";
import { useSection } from "@/core/store";
import { openWindow, workArea } from "@/core/wm";
import { calculate } from "./calc";
import { clockText, parseTimer, startTimer } from "@/core/timer";
import { ACTIONS, SETTINGS } from "./catalog";

interface Result { key: string; group: "Apps" | "Files" | "Settings" | "Commands" | "Web"; title: string; sub: string; icon: LucideIcon | { app: string } | { file: string; dir: boolean }; open: () => void; alt?: { label: string; run: () => void }; menu?: (e: React.MouseEvent) => void }
const FILTERS = ["All", "Apps", "Files", "Settings", "Commands"] as const;
const WEB_URL = { duckduckgo: "https://duckduckgo.com/?q=", google: "https://www.google.com/search?q=", bing: "https://www.bing.com/search?q=", off: "" };
const WEB_NAME = { duckduckgo: "DuckDuckGo", google: "Google", bing: "Bing", off: "" };
const close = () => useRt.setState({ search: false });
const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);

function FileGlyph({ path, dir }: { path: string; dir: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    native.fileIcon(path).then((p) => live && setSrc(p && fileUrl(p))).catch(() => {});
    return () => { live = false; };
  }, [path]);
  return src ? <img src={src} alt="" width={30} height={30} onError={() => setSrc(null)} /> : dir ? <Folder size={24} strokeWidth={1.6} /> : <FileIcon size={24} strokeWidth={1.6} />;
}

function Panel() {
  const cfg = useSection("search"), lib = useSection("library");
  const { apps, usage } = useRt();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [sel, setSel] = useState(0);
  const [files, setFiles] = useState<{ q: string; hits: FileHit[]; note: string | null; error?: string }>({ q: "", hits: [], note: null });
  const [history, setHistory] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const text = q.trim();
  const wantFiles = cfg.files && (filter === "All" || filter === "Files") && text.length >= 2;

  useEffect(() => {
    void native.focus().then(() => input.current?.focus()).catch(() => {});
    if (cfg.history) native.history().then(setHistory).catch(() => {});
  }, [cfg.history]);
  useEffect(() => {
    if (!wantFiles) return;
    let live = true;
    const t = setTimeout(() => {
      native.searchFiles(text, filter === "Files" ? 40 : 8).then((r) => live && setFiles({ q: text, hits: r.hits, note: r.note })).catch((e) => live && setFiles({ q: text, hits: [], note: null, error: String(e) }));
    }, 140);
    return () => { live = false; clearTimeout(t); };
  }, [text, wantFiles, filter]);

  const results = useMemo<Result[]>(() => {
    const out: Result[] = [];
    const show = (f: (typeof FILTERS)[number]) => filter === "All" || filter === f;
    const all = filter === "All";
    if (!text) {
      const recent = usage.map((u) => apps.find((a) => a.id === u.id)).filter((a) => !!a).slice(0, 6);
      return show("Apps") ? recent.map((a) => ({ key: a.id, group: "Apps", title: a.name, sub: "Recently used", icon: { app: a.id }, open: () => void activate(a), menu: (e) => appMenu(a, e) })) : [];
    }
    const ms = all ? parseTimer(text) : null;
    if (ms !== null) out.push({ key: "timer", group: "Commands", title: `Start a ${clockText(ms)} timer`, sub: "Shows in the island", icon: Timer, open: () => { startTimer(ms); toast("Timer started."); } });
    const sum = all ? calculate(text) : null;
    if (sum !== null) out.push({ key: "calc", group: "Commands", title: sum, sub: `${text} =`, icon: Calculator, open: () => void navigator.clipboard.writeText(sum).then(() => toast("Result copied.")), alt: { label: "Copy", run: () => void navigator.clipboard.writeText(sum) } });
    if (show("Apps")) {
      const boost = (id: string) => Math.min(60, (launchesOf(usage, id)?.launches ?? 0) * 6);
      rank(text, apps.filter((a) => !lib.hidden.includes(a.id)), (a) => [a.name, a.originalName], (a) => boost(a.id) - (a.category === "Documents & Links" ? 300 : 0)).slice(0, all ? 6 : 40).forEach((a) =>
        out.push({ key: a.id, group: "Apps", title: a.name, sub: a.kind === "imported" ? "Added app" : a.category, icon: { app: a.id }, open: () => void activate(a), alt: { label: "Open new", run: () => void launch(a) }, menu: (e) => appMenu(a, e) }));
      rank(text, lib.folders, (f) => [f.name]).slice(0, 3).forEach((f) => out.push({ key: f.id, group: "Apps", title: f.name, sub: `App folder, ${f.apps.length} apps`, icon: Folder, open: () => openWindow("library") }));
    }
    if (cfg.commands && show("Commands")) {
      rank(text, cfg.custom, (c) => [c.name]).forEach((c) => out.push({ key: c.id, group: "Commands", title: c.name, sub: c.target, icon: Terminal, open: () => void attempt(native.open(c.target, c.args)) }));
      rank(text, ACTIONS, (a) => [a.name, a.words]).slice(0, all ? 3 : 20).forEach((a) => out.push({ key: a.name, group: "Commands", title: a.name, sub: "Command", icon: a.icon, open: () => void Promise.resolve(a.run()).catch((e) => toast(String(e), "error")) }));
    }
    if (cfg.settings && show("Settings")) rank(text, SETTINGS, (s) => [s.name, s.words]).slice(0, all ? 4 : 40).forEach((s) => out.push({ key: s.name, group: "Settings", title: s.name, sub: s.uri ? "Windows Settings" : "Vitrine", icon: Settings2, open: () => (s.uri ? void attempt(native.open(s.uri)) : s.run?.()) }));
    if (cfg.files && show("Files") && files.q && (files.q === text || text.startsWith(files.q))) files.hits.filter((h) => files.q === text || h.name.toLowerCase().includes(text.toLowerCase())).forEach((h) =>
      out.push({ key: h.path, group: "Files", title: h.name, sub: [h.isDir ? "Folder" : bytes(h.size), h.path.slice(0, -h.name.length - 1)].join(" in "), icon: { file: h.path, dir: h.isDir }, open: () => void attempt(native.open(h.path)), alt: { label: "Show in folder", run: () => void attempt(native.reveal(h.path)) } }));
    if (cfg.web !== "off" && all) out.push({ key: "web", group: "Web", title: `Search the web for "${text}"`, sub: `Opens ${WEB_NAME[cfg.web]} in your browser`, icon: Globe, open: () => void attempt(native.open(WEB_URL[cfg.web] + encodeURIComponent(text))) });
    return out;
  }, [text, filter, apps, usage, lib.hidden, lib.folders, cfg, files]);
  const at = Math.min(sel, results.length - 1);
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [at, results]);

  const go = (r: Result | undefined, alt = false) => {
    if (!r) return;
    if (cfg.history && text) void native.historyAdd(text).catch(() => {});
    close();
    if (alt && r.alt) r.alt.run(); else r.open();
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setSel((at + (e.key === "ArrowDown" ? 1 : -1) + results.length) % Math.max(1, results.length)); }
    else if (e.key === "Enter") { e.preventDefault(); go(results[at], e.ctrlKey); }
    else if (e.key === "Tab") { e.preventDefault(); const i = FILTERS.indexOf(filter); setFilter(FILTERS[(i + (e.shiftKey ? -1 : 1) + FILTERS.length) % FILTERS.length]); setSel(0); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (q) { setQ(""); setSel(0); } else { close(); void native.releaseFocus(); } }
  };
  const best = results[at];
  return (
    <Glass hit solid="pane" radius={28} className="search" role="dialog" aria-label="Search" onKeyDown={key}>
      <div className="search__top"><SearchIcon size={22} strokeWidth={1.9} />
        <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder="Search apps, files and settings" role="combobox" aria-expanded aria-controls="results" aria-activedescendant={best ? `r-${at}` : undefined} aria-label="Search" spellCheck={false} autoComplete="off" />
        {q && <button type="button" aria-label="Clear" onClick={() => { setQ(""); input.current?.focus(); }}><X size={16} /></button>}</div>
      <div className="search__filters" role="tablist">{FILTERS.map((f) => <button type="button" role="tab" key={f} aria-selected={f === filter} onClick={() => { setFilter(f); setSel(0); input.current?.focus(); }}>{f}</button>)}</div>
      <div ref={list} id="results" className="search__list" role="listbox" aria-label="Results">
        {!text && history.length > 0 && <div className="search__history">{history.slice(0, 6).map((h) => <button type="button" key={h} onClick={() => { setQ(h); input.current?.focus(); }}><History size={13} />{h}</button>)}<button type="button" onClick={() => void native.historyClear().then(() => setHistory([]))}>Clear history</button></div>}
        {results.map((r, i) => (
          <div key={r.group + r.key}>
            {(i === 0 || results[i - 1].group !== r.group) && <h4>{r.group}</h4>}
            <button type="button" id={`r-${i}`} role="option" aria-selected={i === at} tabIndex={-1} onPointerMove={() => i !== at && setSel(i)} onClick={() => go(r)} onContextMenu={(e) => { if (r.menu) { e.preventDefault(); r.menu(e); } }}>
              <span className="search__icon">{"app" in r.icon ? <AppIcon id={r.icon.app} size={34} /> : "file" in r.icon ? <FileGlyph path={r.icon.file} dir={r.icon.dir} /> : <r.icon size={20} strokeWidth={1.8} />}</span>
              <span className="search__text"><b>{r.title}</b><small>{r.sub}</small></span>
              {i === at && r.alt && <span className="search__alt" role="presentation" onClick={(e) => { e.stopPropagation(); go(r, true); }}>{r.group === "Files" ? <FolderOpen size={14} /> : r.key === "calc" ? <ClipboardCopy size={14} /> : <AppWindow size={14} />}{r.alt.label}<kbd>Ctrl ↵</kbd></span>}
              {i === at && !r.alt && <CornerDownLeft size={15} />}
            </button>
          </div>
        ))}
        {!results.length && <p className="empty">{!text ? "Start typing to search." : wantFiles && files.q !== text ? "Searching" : filter === "Files" && text.length < 2 ? "Type at least two characters to search files." : `Nothing matches "${text}".`}</p>}
        {wantFiles && files.q === text && (files.note || files.error) && <p className="search__note">{files.error ? `File search failed. ${files.error}` : files.note}</p>}
      </div>
    </Glass>
  );
}
export function Search() {
  const open = useRt((s) => s.search);
  useRt((s) => s.metrics);
  const a = workArea();
  return <AnimatePresence>{open && <motion.div key="search" className="searchwrap" style={{ top: a.y + a.h * 0.16, left: a.x + a.w / 2 }} initial={{ opacity: 0, scale: 0.95, y: -10, x: "-50%" }} animate={{ opacity: 1, scale: 1, y: 0, x: "-50%" }} exit={{ opacity: 0, scale: 0.97, x: "-50%", transition: { duration: 0.11 } }} transition={{ type: "spring", stiffness: 560, damping: 38 }}><Panel /></motion.div>}</AnimatePresence>;
}
