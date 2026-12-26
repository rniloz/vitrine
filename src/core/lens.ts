/** Displacement maps that bend the backdrop near a surface's rim, like the
 *  bevel of a thick glass slab. Red = x offset, green = y offset. */
const cache = new Map<string, string>();
export function lensMap(w: number, h: number, radius: number): string {
  const k = 0.5; // half resolution is plenty: the field is smooth
  const [W, H] = [Math.max(8, Math.round(w * k)), Math.max(8, Math.round(h * k))];
  const r = Math.min(radius * k, W / 2, H / 2);
  const key = `${W}x${H}r${Math.round(r)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(W, H);
  const bezel = Math.max(4, Math.min(30 * k, Math.min(W, H) * 0.42));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const px = x + 0.5 - W / 2, py = y + 0.5 - H / 2;
    const qx = Math.abs(px) - (W / 2 - r), qy = Math.abs(py) - (H / 2 - r);
    const inside = Math.min(Math.max(qx, qy), 0), out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const d = -(inside + out - r); // distance to the rim, positive inside
    let nx = 0, ny = 0;
    if (qx > 0 && qy > 0) { nx = qx / (out || 1); ny = qy / (out || 1); } else if (qx > qy) nx = 1; else ny = 1;
    const t = Math.min(1, Math.max(0, 1 - d / bezel));
    const m = 1 - Math.sqrt(1 - t * t * 0.98); // circular bevel profile
    const i = (y * W + x) * 4;
    img.data[i] = 128 - nx * Math.sign(px) * m * 127;
    img.data[i + 1] = 128 - ny * Math.sign(py) * m * 127;
    img.data[i + 2] = 128;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const url = c.toDataURL();
  cache.set(key, url);
  if (cache.size > 60) cache.delete(cache.keys().next().value!);
  return url;
}
