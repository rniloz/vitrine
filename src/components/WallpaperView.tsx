import { useEffect, useRef, useState } from "react";
import { coverRect, type Scene } from "@/core/backdrop";

/** Draws a wallpaper scene at the size of its container. */
export function WallpaperView({ scene }: { scene: Scene }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [media, setMedia] = useState({ w: 16, h: 9 });
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  // Playing a covered or hidden video would only burn power.
  useEffect(() => {
    const f = () => (document.hidden ? video.current?.pause() : void video.current?.play().catch(() => {}));
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  const r = coverRect(media.w, media.h, size.w, size.h, scene);
  const style = { left: r.x, top: r.y, width: r.w, height: r.h };
  return (
    <div ref={box} className="wallview" style={{ filter: `brightness(${scene.brightness}) saturate(${scene.saturation}) blur(${scene.blur}px)`, background: scene.colors ? `linear-gradient(${scene.angle}deg, ${scene.colors[0]}, ${scene.colors[1]})` : undefined }}>
      {scene.url && (scene.video
        ? <video ref={video} src={scene.url} style={style} autoPlay loop muted playsInline onLoadedMetadata={(e) => setMedia({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })} />
        : <img src={scene.url} alt="" style={style} draggable={false} onLoad={(e) => setMedia({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />)}
    </div>
  );
}
