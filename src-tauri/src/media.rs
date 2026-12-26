//! Media store: imported icons and wallpapers, icon glyph masks, palette
//! extraction and wallpaper baking. Files are content-addressed so exported
//! profiles can carry them without renaming.
use crate::db::{Asset, Db};
use crate::error::{AppError, Result};
use image::{imageops, DynamicImage, GenericImageView, Rgba, RgbaImage};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

const IMAGE_EXT: &[&str] = &["png", "jpg", "jpeg", "webp", "bmp", "gif", "ico", "svg"];
const VIDEO_EXT: &[&str] = &["mp4", "webm"];
const MAX_IMAGE: u64 = 60 * 1024 * 1024;
const MAX_VIDEO: u64 = 500 * 1024 * 1024;

pub struct Media {
    pub root: PathBuf,
}

pub fn hash_hex(data: &[u8]) -> String {
    Sha256::digest(data).iter().take(12).map(|b| format!("{b:02x}")).collect()
}
fn ext_of(p: &Path) -> String {
    p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase()
}
/// Asset ids double as file names, so they must never contain path syntax.
pub fn valid_asset_id(id: &str) -> bool {
    let Some((stem, ext)) = id.split_once('.') else { return false };
    stem.len() == 24 && stem.bytes().all(|b| b.is_ascii_hexdigit()) && (IMAGE_EXT.contains(&ext) || VIDEO_EXT.contains(&ext))
}

impl Media {
    pub fn new(root: PathBuf) -> Result<Self> {
        for d in ["icons", "assets", "wallpaper"] {
            std::fs::create_dir_all(root.join(d))?;
        }
        Ok(Self { root })
    }
    pub fn icons(&self) -> PathBuf {
        self.root.join("icons")
    }
    pub fn asset_path(&self, id: &str) -> Result<PathBuf> {
        if !valid_asset_id(id) {
            return Err(AppError::new("Invalid asset reference."));
        }
        Ok(self.root.join("assets").join(id))
    }
    fn mask_path(&self, id: &str) -> PathBuf {
        self.root.join("assets").join(format!("{}.mask.png", id.split('.').next().unwrap_or(id)))
    }

    /// Validates a user-chosen file and copies it into the store.
    pub fn import(&self, db: &Db, src: &Path, kind: &str) -> Result<Asset> {
        let ext = ext_of(src);
        let meta = std::fs::metadata(src).map_err(|_| AppError::new("That file can't be read."))?;
        if !meta.is_file() {
            return Err(AppError::new("Choose a file, not a folder."));
        }
        let name = src.file_stem().and_then(|s| s.to_str()).unwrap_or("Untitled").chars().take(80).collect::<String>();
        let is_video = VIDEO_EXT.contains(&ext.as_str());
        if is_video && kind != "wallpaper" {
            return Err(AppError::new("Icons can't be videos."));
        }
        if !is_video && !IMAGE_EXT.contains(&ext.as_str()) {
            return Err(AppError::new(format!("\".{ext}\" files aren't supported. Use PNG, JPEG, SVG, ICO, WebP, BMP or GIF.")));
        }
        if meta.len() > if is_video { MAX_VIDEO } else { MAX_IMAGE } {
            return Err(AppError::new("That file is too large."));
        }
        let data = std::fs::read(src)?;
        self.store(db, &data, &ext, kind, &name)
    }

    pub fn store(&self, db: &Db, data: &[u8], ext: &str, kind: &str, name: &str) -> Result<Asset> {
        let (bytes, ext) = match ext {
            "svg" => {
                let head = String::from_utf8_lossy(&data[..data.len().min(4096)]).to_ascii_lowercase();
                if !head.contains("<svg") {
                    return Err(AppError::new("That file isn't a valid SVG image."));
                }
                (data.to_vec(), "svg".to_string())
            }
            "mp4" | "webm" => {
                let ok = (ext == "mp4" && data.len() > 12 && &data[4..8] == b"ftyp") || (ext == "webm" && data.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]));
                if !ok {
                    return Err(AppError::new("That file isn't a valid MP4 or WebM video."));
                }
                (data.to_vec(), ext.to_string())
            }
            _ => {
                let img = image::load_from_memory(data).map_err(|_| AppError::new("That image is damaged or in an unsupported format."))?;
                if kind == "icon" {
                    let img = if img.width().max(img.height()) > 512 { img.resize(512, 512, imageops::FilterType::Lanczos3) } else { img };
                    (encode_png(&img)?, "png".into())
                } else if ext == "ico" || ext == "bmp" {
                    (encode_png(&img)?, "png".into())
                } else {
                    (data.to_vec(), if ext == "jpeg" { "jpg".into() } else { ext.to_string() })
                }
            }
        };
        let id = format!("{}.{ext}", hash_hex(&bytes));
        let path = self.asset_path(&id)?;
        if !path.exists() {
            std::fs::write(&path, &bytes)?;
        }
        if kind == "icon" && ext == "png" {
            let img = image::load_from_memory(&bytes)?.to_rgba8();
            save_png(&glyph_mask(&img), &self.mask_path(&id))?;
        }
        db.add_asset(&id, kind, name)?;
        Ok(self.describe(&id, kind, name))
    }
    fn describe(&self, id: &str, kind: &str, name: &str) -> Asset {
        let mask = self.mask_path(id);
        Asset {
            id: id.into(),
            kind: kind.into(),
            name: name.into(),
            path: self.root.join("assets").join(id).to_string_lossy().into(),
            mask: mask.exists().then(|| mask.to_string_lossy().into()),
        }
    }
    pub fn list(&self, db: &Db) -> Result<Vec<Asset>> {
        Ok(db.assets()?.iter().filter(|(id, ..)| self.asset_path(id).map(|p| p.exists()).unwrap_or(false)).map(|(i, k, n)| self.describe(i, k, n)).collect())
    }
    pub fn remove(&self, db: &Db, id: &str) -> Result<()> {
        let p = self.asset_path(id)?;
        if db.asset_in_use(id)? {
            return Err(AppError::new("A profile still uses this image."));
        }
        db.remove_asset(id)?;
        std::fs::remove_file(p).ok();
        std::fs::remove_file(self.mask_path(id)).ok();
        Ok(())
    }
}

pub fn encode_png(img: &DynamicImage) -> Result<Vec<u8>> {
    let mut out = std::io::Cursor::new(Vec::new());
    img.write_to(&mut out, image::ImageFormat::Png)?;
    Ok(out.into_inner())
}

type Box4 = (u32, u32, u32, u32);
fn bounds(img: &RgbaImage, min_alpha: u8, inset: u32) -> Option<Box4> {
    let (w, h) = img.dimensions();
    let mut b: Option<Box4> = None;
    for (x, y, p) in img.enumerate_pixels() {
        if p[3] > min_alpha && x >= inset && y >= inset && x + inset < w && y + inset < h {
            let (x0, y0, x1, y1) = b.unwrap_or((x, y, x, y));
            b = Some((x0.min(x), y0.min(y), x1.max(x), y1.max(y)));
        }
    }
    b
}
fn crop_square(img: &RgbaImage, (x0, y0, x1, y1): Box4) -> RgbaImage {
    let (bw, bh) = (x1 - x0 + 1, y1 - y0 + 1);
    let side = bw.max(bh);
    let mut out = RgbaImage::new(side, side);
    let part = imageops::crop_imm(img, x0, y0, bw, bh).to_image();
    imageops::replace(&mut out, &part, ((side - bw) / 2) as i64, ((side - bh) / 2) as i64);
    out
}
/// Crops icons that Windows returned as a small bitmap inside a big canvas.
/// Some of those also carry a thin frame along the rim, recognisable by the
/// empty moat between it and the small icon in the middle.
pub fn trim_icon(img: RgbaImage) -> RgbaImage {
    let (w, h) = img.dimensions();
    let m = w.min(h) / 16;
    if let Some(b) = bounds(&img, 10, m).filter(|b| w > 64 && b.0 > 2 * m && b.1 > 2 * m && b.2 < w - 2 * m && b.3 < h - 2 * m) {
        if (b.2 - b.0).max(b.3 - b.1) * 2 < w {
            return crop_square(&img, b);
        }
    }
    match bounds(&img, 10, 0) {
        Some(b) if (b.2 - b.0 + 1).max(b.3 - b.1 + 1) * 100 < w.max(h) * 62 => crop_square(&img, b),
        _ => img,
    }
}
/// Centres a mask and scales it to one optical size, so recoloured logos match.
fn normalise(mask: RgbaImage) -> RgbaImage {
    const SIDE: u32 = 256;
    const GLYPH: u32 = 164;
    let Some(b) = bounds(&mask, 40, 0) else { return mask };
    let art = imageops::resize(&crop_square(&mask, b), GLYPH, GLYPH, imageops::FilterType::CatmullRom);
    let mut out = RgbaImage::new(SIDE, SIDE);
    imageops::replace(&mut out, &art, ((SIDE - GLYPH) / 2) as i64, ((SIDE - GLYPH) / 2) as i64);
    out
}
pub fn save_png(img: &RgbaImage, path: &Path) -> Result<()> {
    // Several requests may produce the same file; readers must never see half of one.
    static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let tmp = path.with_extension(format!("{}.tmp", N.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
    img.save_with_format(&tmp, image::ImageFormat::Png)?;
    std::fs::rename(&tmp, path).inspect_err(|_| {
        let _ = std::fs::remove_file(&tmp);
    })?;
    Ok(())
}

fn dist(a: [f32; 3], b: [f32; 3]) -> f32 {
    ((a[0] - b[0]).powi(2) * 0.9 + (a[1] - b[1]).powi(2) * 1.3 + (a[2] - b[2]).powi(2) * 0.8).sqrt()
}

/// Separates an icon's glyph from its background so it can be recoloured.
/// Tile-shaped icons (solid plate + logo) keep only the logo; free-form icons
/// keep their silhouette with inner detail carried by alpha.
pub fn glyph_mask(img: &RgbaImage) -> RgbaImage {
    normalise(raw_mask(img))
}
fn raw_mask(img: &RgbaImage) -> RgbaImage {
    let (w, h) = img.dimensions();
    let (mut x0, mut y0, mut x1, mut y1, mut solid) = (w, h, 0u32, 0u32, 0u32);
    for (x, y, p) in img.enumerate_pixels() {
        if p[3] > 128 {
            solid += 1;
            x0 = x0.min(x);
            y0 = y0.min(y);
            x1 = x1.max(x);
            y1 = y1.max(y);
        }
    }
    let mut out = RgbaImage::new(w, h);
    if solid == 0 {
        return out;
    }
    let (bw, bh) = (x1 - x0 + 1, y1 - y0 + 1);
    let coverage = solid as f32 / (bw * bh) as f32;
    let c3 = |p: &Rgba<u8>| [p[0] as f32, p[1] as f32, p[2] as f32];

    if coverage > 0.74 {
        // Plate colour per side, sampled just inside the edge, then interpolated
        // so gradient plates are followed too.
        let m = (bw.min(bh) as f32 * 0.09).max(1.0) as u32;
        let avg = |pts: Vec<(u32, u32)>| {
            let mut px: Vec<[f32; 3]> = pts.iter().map(|&(x, y)| img.get_pixel(x.min(w - 1), y.min(h - 1))).filter(|p| p[3] > 200).map(c3).collect();
            if px.is_empty() {
                return None;
            }
            let mid = px.len() / 2;
            let mut med = [0f32; 3];
            for (i, m) in med.iter_mut().enumerate() {
                px.sort_by(|a, b| a[i].total_cmp(&b[i]));
                *m = px[mid][i];
            }
            Some(med)
        };
        let xs = || (x0 + bw / 4..x0 + bw * 3 / 4).step_by(2);
        let ys = || (y0 + bh / 4..y0 + bh * 3 / 4).step_by(2);
        let t = avg(xs().map(|x| (x, y0 + m)).collect());
        let b = avg(xs().map(|x| (x, y1.saturating_sub(m))).collect());
        let l = avg(ys().map(|y| (x0 + m, y)).collect());
        let r = avg(ys().map(|y| (x1.saturating_sub(m), y)).collect());
        if let (Some(t), Some(b), Some(l), Some(r)) = (t, b, l, r) {
            let mut ink = 0f32;
            for (x, y, p) in img.enumerate_pixels() {
                if p[3] < 8 || x < x0 || y < y0 {
                    continue;
                }
                let (u, v) = ((x - x0) as f32 / bw as f32, (y - y0) as f32 / bh as f32);
                let mut bg = [0f32; 3];
                for i in 0..3 {
                    bg[i] = (t[i] * (1.0 - v) + b[i] * v + l[i] * (1.0 - u) + r[i] * u) / 2.0;
                }
                // Ignore the outermost ring: plate borders are not part of the logo.
                let edge = u.min(1.0 - u).min(v.min(1.0 - v));
                let k = ((dist(c3(p), bg) - 34.0) / 70.0).clamp(0.0, 1.0) * ((edge - 0.03) / 0.03).clamp(0.0, 1.0);
                let a = k * k * (3.0 - 2.0 * k) * p[3] as f32;
                ink += a / 255.0;
                out.put_pixel(x, y, Rgba([255, 255, 255, a as u8]));
            }
            let share = ink / solid as f32;
            if (0.03..0.72).contains(&share) {
                return out;
            }
        }
    }
    // Free-form: silhouette, with alpha modulated by normalised luminance.
    let lum = |p: &Rgba<u8>| 0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32;
    let mut hist = [0u32; 256];
    img.pixels().filter(|p| p[3] > 128).for_each(|p| hist[lum(p) as usize] += 1);
    let pct = |q: f32| {
        let (mut acc, goal) = (0u32, (solid as f32 * q) as u32);
        for (i, n) in hist.iter().enumerate() {
            acc += n;
            if acc > goal {
                return i as f32;
            }
        }
        255.0
    };
    let (lo, hi) = (pct(0.05), pct(0.95));
    for (x, y, p) in img.enumerate_pixels() {
        let n = if hi - lo < 24.0 { 1.0 } else { ((lum(p) - lo) / (hi - lo)).clamp(0.0, 1.0) };
        out.put_pixel(x, y, Rgba([255, 255, 255, (p[3] as f32 * (0.38 + 0.62 * n)) as u8]));
    }
    out
}

/// Dominant colours, most prominent first, near-duplicates merged.
pub fn palette(path: &Path) -> Result<Vec<String>> {
    let img = image::open(path).map_err(|_| AppError::new("Colours can only be read from still images."))?;
    Ok(palette_of(&img))
}
pub fn palette_of(img: &DynamicImage) -> Vec<String> {
    let small = img.thumbnail(96, 96).to_rgb8();
    let mut bins: std::collections::HashMap<(u8, u8, u8), ([u32; 3], u32)> = Default::default();
    for p in small.pixels() {
        let e = bins.entry((p[0] >> 4, p[1] >> 4, p[2] >> 4)).or_insert(([0; 3], 0));
        for i in 0..3 {
            e.0[i] += p[i] as u32;
        }
        e.1 += 1;
    }
    let mut v: Vec<([f32; 3], f32)> = bins
        .values()
        .map(|(s, n)| {
            let c = [s[0] as f32 / *n as f32, s[1] as f32 / *n as f32, s[2] as f32 / *n as f32];
            let sat = c.iter().cloned().fold(0.0, f32::max) - c.iter().cloned().fold(255.0, f32::min);
            (c, *n as f32 * (1.0 + sat / 60.0))
        })
        .collect();
    v.sort_by(|a, b| b.1.total_cmp(&a.1));
    let mut out: Vec<[f32; 3]> = vec![];
    for min in [52.0, 28.0, 10.0] {
        for (c, _) in &v {
            if out.len() < 6 && out.iter().all(|o| dist(*o, *c) > min) {
                out.push(*c);
            }
        }
    }
    out.iter().map(|c| format!("#{:02x}{:02x}{:02x}", c[0] as u8, c[1] as u8, c[2] as u8)).collect()
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BakeSpec {
    pub asset: Option<String>,
    pub colors: Option<[String; 2]>,
    pub angle: f32,
    pub width: u32,
    pub height: u32,
    pub x: f32,
    pub y: f32,
    pub zoom: f32,
    pub brightness: f32,
    pub saturation: f32,
    pub blur: f32,
}
fn hex(c: &str) -> [f32; 3] {
    let n = u32::from_str_radix(c.trim_start_matches('#').get(..6).unwrap_or("000000"), 16).unwrap_or(0);
    [(n >> 16) as f32, (n >> 8 & 255) as f32, (n & 255) as f32]
}
/// Renders the Wallpaper Studio settings into one still image at screen size.
pub fn bake(media: &Media, s: &BakeSpec) -> Result<PathBuf> {
    let (w, h) = (s.width.clamp(320, 7680), s.height.clamp(240, 4320));
    let mut img: RgbaImage = if let Some(id) = &s.asset {
        let src = image::open(media.asset_path(id)?).map_err(|_| AppError::new("Only still images can become the Windows wallpaper."))?;
        let (sw, sh) = src.dimensions();
        let k = (w as f32 / sw as f32).max(h as f32 / sh as f32) * s.zoom.clamp(1.0, 4.0);
        let (cw, ch) = ((w as f32 / k).min(sw as f32), (h as f32 / k).min(sh as f32));
        let (cx, cy) = ((sw as f32 - cw) * s.x.clamp(0.0, 1.0), (sh as f32 - ch) * s.y.clamp(0.0, 1.0));
        src.crop_imm(cx as u32, cy as u32, (cw as u32).max(1), (ch as u32).max(1)).resize_exact(w, h, imageops::FilterType::CatmullRom).to_rgba8()
    } else {
        let [a, b] = s.colors.as_ref().ok_or_else(|| AppError::new("Nothing to render."))?;
        let (a, b, t) = (hex(a), hex(b), (s.angle - 90.0).to_radians());
        let (dx, dy) = (t.cos(), t.sin());
        let len = (w as f32 * dx.abs() + h as f32 * dy.abs()).max(1.0);
        RgbaImage::from_fn(w, h, |x, y| {
            let p = (((x as f32 - w as f32 / 2.0) * dx + (y as f32 - h as f32 / 2.0) * dy) / len + 0.5).clamp(0.0, 1.0);
            // 1-LSB ordered dither hides banding on large gradients.
            let d = ((x * 7 + y * 13) % 8) as f32 / 8.0 - 0.5;
            let c = |i: usize| (a[i] + (b[i] - a[i]) * p + d).clamp(0.0, 255.0) as u8;
            Rgba([c(0), c(1), c(2), 255])
        })
    };
    if s.blur > 0.4 {
        img = imageops::fast_blur(&img, s.blur.min(80.0));
    }
    let (br, sat) = (s.brightness.clamp(0.0, 2.0), s.saturation.clamp(0.0, 3.0));
    if (br - 1.0).abs() > 0.004 || (sat - 1.0).abs() > 0.004 {
        for p in img.pixels_mut() {
            let l = 0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32;
            for i in 0..3 {
                p[i] = ((l + (p[i] as f32 - l) * sat) * br).clamp(0.0, 255.0) as u8;
            }
        }
    }
    let out = media.root.join("wallpaper").join(format!("applied-{}.png", crate::db::now()));
    DynamicImage::ImageRgba8(img).to_rgb8().save(&out)?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tile(bg: [u8; 3], fg: [u8; 3]) -> RgbaImage {
        RgbaImage::from_fn(64, 64, |x, y| {
            let c = if (24..40).contains(&x) && (24..40).contains(&y) { fg } else { bg };
            Rgba([c[0], c[1], c[2], 255])
        })
    }
    #[test]
    fn mask_keeps_logo_and_drops_plate() {
        let m = glyph_mask(&tile([88, 101, 242], [255, 255, 255]));
        assert_eq!(m.dimensions(), (256, 256));
        assert!(m.get_pixel(128, 128)[3] > 240);
        assert!(m.get_pixel(20, 20)[3] < 5);
    }
    #[test]
    fn mask_of_freeform_icon_keeps_silhouette() {
        let img = RgbaImage::from_fn(64, 64, |x, y| {
            let d = (x as f32 - 32.0).hypot(y as f32 - 32.0);
            if d < 20.0 && d > 9.0 { Rgba([200, 30, 30, 255]) } else { Rgba([0, 0, 0, 0]) }
        });
        let m = glyph_mask(&img);
        assert!(m.get_pixel(128, 64)[3] > 200);
        assert_eq!(m.get_pixel(128, 128)[3], 0);
    }
    #[test]
    fn small_icons_are_trimmed() {
        let img = RgbaImage::from_fn(256, 256, |x, y| if x < 32 && y < 32 { Rgba([1, 2, 3, 255]) } else { Rgba([0; 4]) });
        assert_eq!(trim_icon(img).dimensions(), (32, 32));
    }
    #[test]
    fn shell_frame_around_small_icons_is_ignored() {
        let img = RgbaImage::from_fn(256, 256, |x, y| {
            let line = x < 5 || x > 250 || y < 5 || y > 250;
            if line || ((112..144).contains(&x) && (112..144).contains(&y)) { Rgba([9, 9, 9, 200]) } else { Rgba([0; 4]) }
        });
        assert_eq!(trim_icon(img).dimensions(), (32, 32));
    }
    #[test]
    fn asset_ids_cannot_escape_the_store() {
        assert!(valid_asset_id(&format!("{}.png", "a1".repeat(12))));
        for bad in ["../x.png", "a.png", "", "a1a1a1a1a1a1a1a1a1a1a1a1.exe", "a1a1a1a1a1a1a1a1a1a1a1/..png"] {
            assert!(!valid_asset_id(bad), "{bad}");
        }
    }
    #[test]
    fn wallpaper_is_rendered_at_screen_size_with_adjustments() {
        let root = std::env::temp_dir().join(format!("vitrine-bake-{}", std::process::id()));
        let m = Media::new(root.clone()).unwrap();
        let db = Db::open(&root.join("t.db")).unwrap();
        // Left half red, right half blue, in a very wide picture.
        let src = RgbaImage::from_fn(400, 100, |x, _| if x < 200 { Rgba([200, 0, 0, 255]) } else { Rgba([0, 0, 200, 255]) });
        let a = m.store(&db, &encode_png(&DynamicImage::ImageRgba8(src)).unwrap(), "png", "wallpaper", "w").unwrap();
        let spec = |x: f32, brightness: f32| BakeSpec { asset: Some(a.id.clone()), colors: None, angle: 0.0, width: 640, height: 480, x, y: 0.5, zoom: 1.0, brightness, saturation: 1.0, blur: 0.0 };
        let open = |s| image::open(bake(&m, &s).unwrap()).unwrap().to_rgb8();
        let left = open(spec(0.0, 1.0));
        assert_eq!(left.dimensions(), (640, 480));
        assert!(left.get_pixel(320, 240)[0] > 190 && open(spec(1.0, 1.0)).get_pixel(320, 240)[2] > 190, "position");
        assert!(open(spec(0.0, 0.5)).get_pixel(320, 240)[0].abs_diff(100) < 4, "brightness");
        let g = open(BakeSpec { asset: None, colors: Some(["#000000".into(), "#ffffff".into()]), angle: 90.0, ..spec(0.5, 1.0) });
        assert!(g.get_pixel(4, 200)[0] < 12 && g.get_pixel(635, 200)[0] > 243, "gradient runs left to right");
        drop(db);
        std::fs::remove_dir_all(root).ok();
    }
    #[test]
    fn palette_finds_both_colours() {
        let p = palette_of(&DynamicImage::ImageRgba8(RgbaImage::from_fn(80, 80, |x, _| if x < 40 { Rgba([250, 20, 20, 255]) } else { Rgba([20, 20, 250, 255]) })));
        assert!(p.len() >= 2 && p[0] != p[1]);
    }
}
