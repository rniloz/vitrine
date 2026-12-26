import { AppWindow, Folder as FolderIcon } from "lucide-react";
import { type CSSProperties, memo, useMemo } from "react";
import { alpha } from "@/core/color";
import type { Folder, IconSource, IconStyle } from "@/core/config";
import { resolveStyle } from "@/core/iconStyle";
import { fileUrl } from "@/core/native";
import { type App, useRt } from "@/core/runtime";
import { useSection } from "@/core/store";
import { GLYPHS } from "./glyphs";

interface ArtProps { size: number; style: IconStyle; image: string | null; mask: string | null; glyph?: string | null; label?: string }
/** Pure renderer: one tile from an IconStyle plus artwork. */
export function IconTile({ size, style: s, image, mask, glyph, label }: ArtProps) {
  const Glyph = glyph ? GLYPHS[glyph] : undefined;
  const recolor = !!Glyph || (s.render === "glyph" && !!mask);
  const plate = s.bg !== "none";
  const op = 1 - s.glass;
  // Extracted masks are normalised to 64% of their canvas; uploads are not.
  const art = (recolor && !plate ? s.size * 1.35 : s.size) * (Glyph ? 0.6 : recolor && mask === image ? 0.64 : 1);
  const vars = {
    "--s": `${size}px`,
    "--ir": `${s.radius}%`,
    "--plate": s.bg === "gradient" ? `linear-gradient(${s.bgAngle}deg, ${alpha(s.bgColor, op)}, ${alpha(s.bgColor2, op)})` : alpha(s.bgColor, op),
    "--art": `${art * 100}%`,
    "--logo": s.logo,
    "--gloss": s.reflection,
    "--rim": s.border,
    "--tint": s.tint,
    "--ta": s.tintAmount,
    "--ishadow": plate ? `0 ${size * 0.05}px ${size * 0.16}px rgb(6 8 20 / ${s.shadow * 0.55})` : "none",
    filter: [!plate && s.shadow ? `drop-shadow(0 ${size * 0.03}px ${size * 0.06}px rgb(6 8 20 / ${s.shadow * 0.6}))` : "", s.mono ? "grayscale(1)" : ""].filter(Boolean).join(" ") || undefined,
  } as CSSProperties;
  const glow = s.glow > 0 ? { filter: `drop-shadow(0 0 ${size * 0.05 * s.glow}px ${s.glowColor}) drop-shadow(0 0 ${size * 0.2 * s.glow}px ${alpha(s.glowColor, 0.75)})` } : undefined;
  return (
    <span className="ico" style={vars} role={label ? "img" : undefined} aria-label={label}>
      {plate && <span className="ico__plate" />}
      <span className="ico__art" data-clip={!plate && !recolor ? "" : undefined} style={glow}>
        {Glyph ? <Glyph color={s.logo} size="100%" strokeWidth={1.9} absoluteStrokeWidth={false} />
          : recolor ? <span className="ico__mask" style={{ maskImage: `url("${mask}")` }} />
          : image ? <img src={image} alt="" draggable={false} />
          : <AppWindow color={plate ? s.logo : "var(--icon)"} size="72%" strokeWidth={1.6} />}
        {s.tintAmount > 0 && image && !recolor && <span className="ico__tint" style={{ maskImage: `url("${image}")` }} />}
      </span>
      {(plate || s.reflection > 0) && <span className="ico__gloss" data-bare={plate ? undefined : ""} />}
      {s.border > 0 && <span className="ico__rim" />}
    </span>
  );
}
/** Artwork for an app, taking a custom image or library glyph into account. */
export function useArtwork(app: App | undefined, source: IconSource | null | undefined) {
  const assets = useRt((s) => s.assets);
  return useMemo(() => {
    const own = { image: app?.icon ? fileUrl(app.icon) : null, mask: app?.mask ? fileUrl(app.mask) : null, glyph: null as string | null };
    if (source?.kind === "glyph" && GLYPHS[source.ref]) return { ...own, glyph: source.ref };
    const a = source?.kind === "asset" ? assets.find((x) => x.id === source.ref) : undefined;
    if (!a) return own;
    const url = fileUrl(a.path);
    return { image: url, mask: a.mask ? fileUrl(a.mask) : url, glyph: null };
  }, [app?.icon, app?.mask, source, assets]);
}
export const AppIcon = memo(function AppIcon({ id, size }: { id: string; size: number }) {
  const icons = useSection("icons");
  const app = useRt((s) => s.byId.get(id));
  const o = icons.overrides[id];
  const art = useArtwork(app, o?.source);
  const style = useMemo(() => resolveStyle(icons.global, o), [icons.global, o]);
  return <IconTile size={size} style={style} {...art} />;
});
export function FolderTile({ folder, size }: { folder: Folder; size: number }) {
  const Glyph = (folder.icon && GLYPHS[folder.icon]) || null;
  const mini = size * 0.27;
  return (
    <span className="folder" style={{ "--s": `${size}px`, "--fc": folder.color } as CSSProperties}>
      {Glyph ? <Glyph size={size * 0.5} strokeWidth={1.8} /> : folder.apps.length ? (
        <span className="folder__grid">{folder.apps.slice(0, 4).map((a) => <AppIcon key={a} id={a} size={mini} />)}</span>
      ) : <FolderIcon size={size * 0.46} strokeWidth={1.7} />}
    </span>
  );
}
