import { createContext, type CSSProperties, type HTMLAttributes, type RefObject, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { lensMap } from "@/core/lens";
import { registerSurface, wake } from "@/core/surfaces";
import { shownTheme } from "@/core/theme";
import { useRt } from "@/core/runtime";
import { useSection } from "@/core/store";

/** Glass inside a preview samples the preview's wallpaper, not the screen's. */
export const GlassOrigin = createContext<RefObject<HTMLElement | null> | null>(null);
/** Lets previews render draft materials. */
export const RefractionContext = createContext<number | null>(null);

export function useTheme() {
  const a = useSection("appearance");
  const dark = useRt((s) => s.systemDark);
  const palette = useRt((s) => s.palette);
  return useMemo(() => shownTheme(a, dark, palette), [a, dark, palette]);
}
interface Props extends HTMLAttributes<HTMLDivElement> {
  radius?: number;
  /** Extra readable base for surfaces that hold a lot of text. */
  solid?: "pane" | "pop";
  lens?: boolean;
  innerRef?: RefObject<HTMLDivElement | null>;
  hit?: boolean;
}
export function Glass({ radius = 22, solid, lens = true, innerRef, hit, className = "", style, children, ...rest }: Props) {
  const own = useRef<HTMLDivElement>(null);
  const el = innerRef ?? own;
  const wall = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const image = useRef<SVGFEImageElement>(null);
  const origin = useContext(GlassOrigin);
  const id = "lens" + useId().replace(/[^a-z0-9]/gi, "");
  const themeRefraction = useTheme().glass.refraction;
  const refraction = useContext(RefractionContext) ?? themeRefraction;
  const active = lens && refraction > 0.01;
  const [map, setMap] = useState("");

  useLayoutEffect(() => {
    if (!el.current || !wall.current || !canvas.current) return;
    return registerSurface({ el: el.current, wall: wall.current, canvas: canvas.current, origin: () => origin?.current ?? null });
  }, [el, origin]);

  useLayoutEffect(() => {
    const node = el.current;
    if (!node || !active) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const measure = (immediate = false) => {
      const [w, h] = [node.offsetWidth, node.offsetHeight];
      if (w < 4 || h < 4) return;
      // Stretch the current map while resizing, then settle on an exact one.
      image.current?.setAttribute("width", String(w));
      image.current?.setAttribute("height", String(h));
      clearTimeout(t);
      const make = () => setMap(lensMap(w, h, radius));
      if (immediate) make();
      else t = setTimeout(make, 110);
      wake(200);
    };
    measure(true);
    const ro = new ResizeObserver(() => measure());
    ro.observe(node);
    return () => {
      ro.disconnect();
      clearTimeout(t);
    };
  }, [el, active, radius]);

  const w = el.current?.offsetWidth ?? 1, h = el.current?.offsetHeight ?? 1;
  return (
    <div ref={el} className={`glass ${className}`} data-hit={hit ? "" : undefined} style={{ "--r": `${radius}px`, ...style } as CSSProperties} {...rest}>
      <div className="glass__body" aria-hidden>
        <div className="glass__lens" style={active && map ? { filter: `url(#${id})` } : undefined}>
          <div ref={wall} className="glass__wall" />
          <canvas ref={canvas} className="glass__canvas" />
        </div>
        {solid && <div className={`glass__solid glass__solid--${solid}`} />}
        <div className="glass__tint" />
        <div className="glass__sheen" />
      </div>
      <div className="glass__edge" aria-hidden />
      {active && (
        <svg className="glass__defs" aria-hidden>
          <filter id={id} x="0" y="0" width="100%" height="100%" filterUnits="objectBoundingBox" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feImage ref={image} href={map} x="0" y="0" width={w} height={h} preserveAspectRatio="none" result="m" />
            <feDisplacementMap in="SourceGraphic" in2="m" scale={refraction * Math.min(110, Math.min(w, h) * 0.95)} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </svg>
      )}
      {children}
    </div>
  );
}
export const useAssetPath = () => {
  const assets = useRt((s) => s.assets);
  return (id: string) => assets.find((a) => a.id === id)?.path ?? null;
};
