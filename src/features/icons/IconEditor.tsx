import { ImagePlus, RotateCcw, Shapes } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { IconTile, useArtwork } from "@/components/AppIcon";
import { Button, Row, Toggle } from "@/components/controls";
import { attempt } from "@/core/actions";
import type { IconSource, IconStyle } from "@/core/config";
import { diffStyle, resolveStyle } from "@/core/iconStyle";
import { fileUrl, native } from "@/core/native";
import { toast, useRt } from "@/core/runtime";
import { update, useConfig } from "@/core/store";
import { closeWindow } from "@/core/wm";
import { GlyphGrid } from "../library/Library";
import { StyleEditor } from "./StyleEditor";

export async function importImage(path: string, kind: "icon" | "wallpaper") {
  const a = await attempt(native.assetImport(path, kind));
  if (a) useRt.setState((s) => ({ assets: [a, ...s.assets.filter((x) => x.id !== a.id)] }));
  return a;
}
export async function pickImage(kind: "icon" | "wallpaper", video = false) {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const extensions = ["png", "jpg", "jpeg", "svg", "ico", "webp", "bmp", "gif", ...(video ? ["mp4", "webm"] : [])];
  const p = await open({ title: kind === "icon" ? "Choose an icon image" : "Choose a wallpaper", filters: [{ name: video ? "Images and videos" : "Images", extensions }] });
  return p ? importImage(p, kind) : undefined;
}

export default function IconEditor({ win, p }: { win: string; p: Record<string, string> }) {
  const app = useRt((s) => s.byId.get(p.id));
  const icons = useConfig((s) => s.config.icons);
  const assets = useRt((s) => s.assets);
  const saved = icons.overrides[p.id];
  const [source, setSource] = useState<IconSource | null>(saved?.source ?? null);
  const [style, setStyle] = useState<IconStyle | null>(saved?.style ? resolveStyle(icons.global, saved) : null);
  const [library, setLibrary] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const art = useArtwork(app, source);
  const before = useArtwork(app, saved?.source);
  const shown = style ?? icons.global;
  const dirty = JSON.stringify([source, style && diffStyle(icons.global, style)]) !== JSON.stringify([saved?.source ?? null, saved?.style ? diffStyle(icons.global, resolveStyle(icons.global, saved)) : null]);

  const dropped = useCallback(async (e: Event) => {
    const a = await importImage((e as CustomEvent<string[]>).detail[0], "icon");
    if (a) setSource({ kind: "asset", ref: a.id });
  }, []);
  useEffect(() => {
    const el = root.current;
    el?.addEventListener("vitrine:files", dropped);
    return () => el?.removeEventListener("vitrine:files", dropped);
  }, [dropped]);
  if (!app) return <p className="empty">This app is no longer in your library.</p>;

  const apply = () => {
    update("icons", (c) => {
      const rest = Object.fromEntries(Object.entries(c.overrides).filter(([k]) => k !== app.id));
      const patch = style && diffStyle(c.global, style);
      return { overrides: source || patch ? { ...rest, [app.id]: { source, style: patch } } : rest };
    });
    toast(`${app.name}'s icon was updated.`);
    closeWindow(win);
  };
  const mine = assets.filter((a) => a.kind === "icon");
  return (
    <div className="iconed" ref={root} data-files="icon">
      <aside className="iconed__preview">
        <div className="iconed__stage"><IconTile size={132} style={shown} {...art} label={`Preview of ${app.name}`} /></div>
        <b>{app.name}</b>
        <div className="iconed__sizes"><figure><IconTile size={46} style={resolveStyle(icons.global, saved)} {...before} /><figcaption>Now</figcaption></figure><figure><IconTile size={46} style={shown} {...art} /><figcaption>New</figcaption></figure><figure><IconTile size={24} style={shown} {...art} /><figcaption>Small</figcaption></figure></div>
        <div className="iconed__source">
          <Button onClick={() => void pickImage("icon").then((a) => a && setSource({ kind: "asset", ref: a.id }))}><ImagePlus size={16} />Upload image</Button>
          <Button aria-expanded={library} onClick={() => setLibrary(!library)}><Shapes size={16} />Icon library</Button>
          <Button disabled={!source && !style} onClick={() => { setSource(null); setStyle(icons.global.preset === "original" ? null : resolveStyle(icons.global, { source: null, style: { preset: "original" } })); }}><RotateCcw size={16} />Original icon</Button>
        </div>
        {mine.length > 0 && <div className="thumbs">{mine.slice(0, 12).map((a) => <button type="button" key={a.id} aria-label={a.name} title={a.name} aria-pressed={source?.ref === a.id} onClick={() => setSource({ kind: "asset", ref: a.id })}><img src={fileUrl(a.path)} alt="" /></button>)}</div>}
      </aside>
      <div className="iconed__main">
        <div className="scroll">
          {library && <GlyphGrid value={source?.kind === "glyph" ? source.ref : null} onPick={(g) => {
            if (!g) return;
            setSource({ kind: "glyph", ref: g });
            if (shown.bg === "none") setStyle({ ...shown, preset: "custom", bg: "gradient", bgColor: "#5f7fae", bgColor2: "#26385c", logo: "#ffffff", reflection: 0.35, border: 0.4 });
          }} />}
          <Row label="Follow the global style" hint="Picking a style below turns this off for this app"><Toggle label="Follow the global style" on={!style} onChange={(on) => setStyle(on ? null : icons.global)} /></Row>
          <StyleEditor style={shown} art={art} onChange={setStyle} />
        </div>
        <footer className="actions"><span /><Button onClick={() => closeWindow(win)}>Cancel</Button><Button kind="primary" disabled={!dirty} onClick={apply}>Apply</Button></footer>
      </div>
    </div>
  );
}
