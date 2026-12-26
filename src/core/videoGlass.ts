import { coverRect, type Scene } from "./backdrop";
import { BLEED, setPainter } from "./surfaces";

/** Feeds glass surfaces from the playing video wallpaper at up to 30 fps. */
export function startVideoGlass(scene: Scene): () => void {
  const v = Object.assign(document.createElement("video"), { src: scene.url!, muted: true, loop: true, autoplay: true, playsInline: true });
  void v.play().catch(() => {});
  let frame = -1, odd = 0;
  setPainter((s, r, o) => {
    if (s.origin() || !v.videoWidth) return;
    const now = Math.floor(performance.now() / 33);
    if (now !== frame) { frame = now; odd++; }
    if (s.canvas.dataset.f === String(odd)) return;
    s.canvas.dataset.f = String(odd);
    const k = 0.35, w = Math.round((r.width + BLEED * 2) * k), h = Math.round((r.height + BLEED * 2) * k);
    if (s.canvas.width !== w || s.canvas.height !== h) Object.assign(s.canvas, { width: w, height: h });
    const c = coverRect(v.videoWidth, v.videoHeight, o.width, o.height, scene);
    const x = s.canvas.getContext("2d");
    if (!x) return;
    x.filter = `brightness(${scene.brightness}) saturate(${scene.saturation})`;
    x.drawImage(v, (c.x - r.x + BLEED) * k, (c.y - r.y + BLEED) * k, c.w * k, c.h * k);
  });
  return () => {
    v.pause();
    v.removeAttribute("src");
    v.load();
  };
}
