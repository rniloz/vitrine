import { Film, ImagePlus, Moon, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { Button, ColorField, deg, Group, px, Row, Segmented, Slider, Toggle } from "@/components/controls";
import { attempt } from "@/core/actions";
import type { WallpaperConfig } from "@/core/config";
import { isVideo } from "@/core/daynight";
import { fileUrl, native } from "@/core/native";
import { toast, useRt } from "@/core/runtime";
import { editDraft, update } from "@/core/store";
import { openWindow } from "@/core/wm";
import { importImage, pickImage } from "../icons/IconEditor";

export function WallpaperPage({ w }: { w: WallpaperConfig }) {
  const assets = useRt((s) => s.assets).filter((a) => a.kind === "wallpaper");
  const root = useRef<HTMLDivElement>(null);
  const set = (p: Partial<WallpaperConfig>) => editDraft("wallpaper", p);
  const use = useCallback((id: string) => {
    const video = isVideo(id);
    editDraft("wallpaper", (cur) => ({ asset: id, source: video ? ("video" as const) : ("image" as const), target: video ? ("live" as const) : cur.target, x: 0.5, y: 0.5 }));
  }, []);
  useEffect(() => {
    const el = root.current;
    const f = (e: Event) => void importImage((e as CustomEvent<string[]>).detail[0], "wallpaper").then((a) => a && use(a.id));
    el?.addEventListener("vitrine:files", f);
    return () => el?.removeEventListener("vitrine:files", f);
  }, [use]);
  const foreign = useRt((s) => s.systemWallpaper.foreign);
  // Windows itself can't show a video.
  const nights = assets.filter((a) => w.target === "live" || !isVideo(a.id));
  const own = w.source !== "system", media = w.source === "image" || w.source === "video";
  return (
    <div ref={root} data-files="wallpaper">
      <Row label="Source"><Segmented label="Wallpaper source" value={w.source === "video" ? "image" : w.source} options={[{ id: "system", name: "Windows" }, { id: "image", name: "My files" }, { id: "gradient", name: "Gradient" }]}
        onChange={(source) => source === "image" ? (w.asset ? use(w.asset) : assets[0] ? use(assets[0].id) : void pickImage("wallpaper", true).then((a) => a && use(a.id))) : set({ source })} /></Row>
      {!own && <p className="lead">{foreign ? "Another program, such as Wallpaper Engine, draws your desktop. Glass samples that picture." : "Glass samples the wallpaper Windows shows now."}</p>}
      <Group title="Your wallpapers" aside={<Button onClick={() => void pickImage("wallpaper", true).then((a) => a && use(a.id))}><ImagePlus size={16} />Upload</Button>}>
        {assets.length ? <div className="walls">{assets.map((a) => {
          const video = isVideo(a.id);
          return <div key={a.id} data-on={(media && w.asset === a.id) || undefined}><button type="button" aria-label={a.name} onClick={() => use(a.id)}>{video ? <video src={fileUrl(a.path)} muted preload="metadata" /> : <img src={fileUrl(a.path)} alt="" loading="lazy" />}{video && <Film size={14} />}</button>
            <button type="button" className="walls__x" aria-label={`Delete ${a.name}`} onClick={() => void attempt(native.assetRemove(a.id)).then((l) => { if (l) { useRt.setState({ assets: l }); if (w.night === a.id) set({ night: null }); if (w.asset === a.id) set({ source: "system", asset: null, night: null }); } })}><Trash2 size={13} /></button></div>;
        })}</div> : <p className="hint">Upload an image, or an MP4 or WebM video. You can also drop a file here.</p>}
      </Group>
      {media && w.asset && <Group title="Day and night">
        <Row label="Use another one in dark mode" hint="Changes by itself when you switch between light and dark"><Toggle label="Use another wallpaper in dark mode" on={!!w.night} onChange={(on) => {
          if (!on) return set({ night: null });
          const other = nights.find((a) => a.id !== w.asset);
          if (other) set({ night: other.id }); else void pickImage("wallpaper", w.target === "live").then((a) => a && set({ night: a.id }));
        }} /></Row>
        {w.night && <div className="walls" role="radiogroup" aria-label="Dark mode wallpaper">{nights.map((a) => <div key={a.id} data-on={w.night === a.id || undefined}><button type="button" role="radio" aria-checked={w.night === a.id} aria-label={`${a.name} in dark mode`} onClick={() => set({ night: a.id })}>{isVideo(a.id) ? <video src={fileUrl(a.path)} muted preload="metadata" /> : <img src={fileUrl(a.path)} alt="" loading="lazy" />}{w.night === a.id && <Moon size={14} />}</button></div>)}</div>}
      </Group>}
      {w.source === "gradient" && <Group title="Gradient"><Row label="Colors"><ColorField label="First color" value={w.from} onChange={(from) => set({ from })} /><ColorField label="Second color" value={w.to} onChange={(to) => set({ to })} /></Row><Row label="Angle"><Slider label="Gradient angle" value={w.angle} min={0} max={360} step={1} format={deg} onChange={(angle) => set({ angle })} /></Row></Group>}
      {own && <Group title="Adjust">
        {media && <><Row label="Horizontal position"><Slider label="Horizontal position" value={w.x} onChange={(x) => set({ x })} /></Row><Row label="Vertical position"><Slider label="Vertical position" value={w.y} onChange={(y) => set({ y })} /></Row><Row label="Zoom"><Slider label="Zoom" value={w.zoom} min={1} max={4} step={0.05} onChange={(zoom) => set({ zoom })} /></Row></>}
        <Row label="Brightness"><Slider label="Brightness" value={w.brightness} min={0.2} max={1.6} step={0.02} onChange={(brightness) => set({ brightness })} /></Row>
        <Row label="Saturation"><Slider label="Saturation" value={w.saturation} max={2.5} step={0.02} onChange={(saturation) => set({ saturation })} /></Row>
        <Row label="Blur"><Slider label="Blur" value={w.blur} max={60} step={1} format={px} onChange={(blur) => set({ blur })} /></Row>
      </Group>}
      {own && <Group title="Show it as">
        <Row label="Place" hint={w.target === "live" ? "Covers your desktop icons while Vitrine runs. Your Windows wallpaper stays as it is." : foreign ? "Another program draws over the Windows wallpaper, so you won't see this until you close it. Use the live layer instead." : "Replaces your Windows wallpaper. Your current one is kept so you can bring it back."}>
          <Segmented label="Wallpaper place" value={w.target} options={[{ id: "windows", name: "Windows wallpaper" }, { id: "live", name: "Live layer" }]} onChange={(target) => w.source === "video" && target === "windows" ? toast("Windows can't use a video as its wallpaper, so videos need the live layer.") : set({ target, ...(target === "windows" && w.night && isVideo(w.night) ? { night: null } : {}) })} />
        </Row>
      </Group>}
      <Group title="On top"><Row label="Widgets" hint="A clock, music, weather and more on your wallpaper"><Button onClick={() => openWindow("settings", { props: { page: "widgets" } })}>Edit widgets</Button></Row></Group>
      <Group title="Original"><Row label="Bring back the wallpaper you had before"><Button onClick={() => void native.restoreWallpaper().then(async () => {
        useRt.setState({ systemWallpaper: await native.systemWallpaper() });
        set({ source: "system" });
        update("wallpaper", { source: "system" });
        toast("Your original wallpaper is back.");
      }).catch((e) => toast(String(e), "error"))}>Restore</Button></Row></Group>
    </div>
  );
}
