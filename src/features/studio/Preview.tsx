import { Music2, Wifi } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { IconTile, useArtwork } from "@/components/AppIcon";
import { Glass, GlassOrigin, RefractionContext, useAssetPath } from "@/components/Glass";
import { WallpaperView } from "@/components/WallpaperView";
import { sceneOf } from "@/core/backdrop";
import { wallpaperFor } from "@/core/daynight";
import type { IconsConfig } from "@/core/config";
import { resolveStyle } from "@/core/iconStyle";
import { useRt } from "@/core/runtime";
import type { Draft } from "@/core/store";
import { useConfig } from "@/core/store";
import { css, dockVars, shownTheme, themeVars } from "@/core/theme";
import { useBackdropImage } from "@/core/useBackdrop";

function MiniIcon({ id, size, icons }: { id: string; size: number; icons: IconsConfig }) {
  const o = icons.overrides[id];
  const art = useArtwork(useRt((s) => s.byId.get(id)), o?.source);
  return <IconTile size={size} style={resolveStyle(icons.global, o)} {...art} />;
}
const [W, H] = [880, 550];
/** A small working desktop rendered purely from the unsaved draft. */
export function Preview({ draft }: { draft: Draft }) {
  const box = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.4);
  const system = useRt((s) => s.systemWallpaper), dark = useRt((s) => s.systemDark);
  const items = useConfig((s) => s.config.dock.items);
  const apps = useRt((s) => s.apps);
  const assetPath = useAssetPath();
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setK(Math.min(e.contentRect.width / W, e.contentRect.height / H)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const palette = useRt((s) => s.palette);
  const t = shownTheme(draft.appearance, dark, palette), d = draft.dock;
  const scene = sceneOf(wallpaperFor(draft.wallpaper, t.mode === "dark"), system, assetPath, true);
  const wall = useBackdropImage(scene, t.glass.blur, t.glass.saturation, W, H);
  const ids = useMemo(() => (items.length ? items : apps.slice(0, 7).map((a) => a.id)).slice(0, 8), [items, apps]);
  const vertical = d.edge === "left" || d.edge === "right";
  const S = d.iconSize * d.scale * 0.8, pad = d.padding * d.scale * 0.8;
  const place: CSSProperties = { [d.edge]: d.margin, ...(vertical ? { top: 0, bottom: 0, alignItems: d.align } : { left: 0, right: 0, justifyContent: d.align }), padding: vertical ? `${d.margin}px 0` : `0 ${d.margin}px` };
  return (
    <div ref={box} className="preview">
      <div ref={stage} className="preview__stage" style={{ ...css(themeVars(t)), "--wall": wall ? `url("${wall}")` : "none", width: W, height: H, transform: `translate(-50%, -50%) scale(${k})`, colorScheme: t.mode } as CSSProperties} aria-label="Preview of your changes" role="img">
        <WallpaperView scene={scene} />
        <GlassOrigin.Provider value={stage}><RefractionContext.Provider value={t.glass.refraction}>
          <Glass radius={20} solid="pane" className="preview__win"><b>App Library</b><div>{ids.concat(apps.slice(0, 12).map((a) => a.id)).slice(0, 10).map((id, i) => <span key={id + i}><MiniIcon id={id} size={44} icons={draft.icons} /></span>)}</div></Glass>
          <div className="preview__cc">
            <Glass radius={24} className="preview__pill cc__panel"><i><Wifi size={16} /></i><span><b>Wi-Fi</b><small>Sample</small></span></Glass>
            <Glass radius={24} className="preview__pill cc__panel"><Music2 size={16} /><span><b>Now playing</b><small>Sample</small></span></Glass>
            <Glass radius={24} className="preview__bar cc__panel"><small>Volume</small><i><u /></i></Glass>
          </div>
          <div className="preview__dock" style={place} data-v={vertical || undefined}>
            <RefractionContext.Provider value={d.ownGlass ? d.glass.refraction : t.glass.refraction}>
              <Glass radius={Math.min(d.radius * d.scale * 0.8, S / 2 + pad)} style={{ ...css(dockVars(d, t)), padding: pad, gap: d.spacing * d.scale * 0.8, flexDirection: vertical ? "column" : "row", [vertical ? "minHeight" : "minWidth"]: `${d.length}%`, justifyContent: "center" }}>
                {ids.map((id, i) => <span key={id} className="preview__app"><MiniIcon id={id} size={S} icons={draft.icons} />{d.indicators && i < 2 && <u />}</span>)}
              </Glass>
            </RefractionContext.Provider>
          </div>
        </RefractionContext.Provider></GlassOrigin.Provider>
      </div>
    </div>
  );
}
