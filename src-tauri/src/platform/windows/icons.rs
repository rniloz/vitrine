use crate::media::{glyph_mask, hash_hex, save_png, trim_icon};
use image::RgbaImage;
use std::path::Path;
use windows::core::{Interface, HSTRING};
use windows::Win32::Foundation::{HWND, LPARAM, SIZE, WPARAM};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;

/// Bump when extraction changes, so old cache files are replaced.
const REV: u32 = 2;

unsafe fn to_rgba(hbm: HBITMAP, premultiplied: bool) -> Option<RgbaImage> {
    let mut bm = BITMAP::default();
    if GetObjectW(hbm.into(), size_of::<BITMAP>() as i32, Some(&mut bm as *mut _ as _)) == 0 {
        return None;
    }
    let (w, h) = (bm.bmWidth, bm.bmHeight.abs());
    let mut bi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() },
        ..Default::default()
    };
    let mut buf = vec![0u8; (w * h * 4) as usize];
    let dc = GetDC(None);
    let lines = GetDIBits(dc, hbm, 0, h as u32, Some(buf.as_mut_ptr() as _), &mut bi, DIB_RGB_COLORS);
    ReleaseDC(None, dc);
    if lines == 0 {
        return None;
    }
    let opaque = buf.as_chunks::<4>().0.iter().all(|p| p[3] == 0);
    for p in buf.as_chunks_mut::<4>().0 {
        p.swap(0, 2);
        if opaque {
            p[3] = 255;
        } else if premultiplied && p[3] > 0 && p[3] < 255 {
            // The shell hands out premultiplied alpha.
            let a = p[3] as u32;
            for c in &mut p[..3] {
                *c = (*c as u32 * 255 / a).min(255) as u8;
            }
        }
    }
    RgbaImage::from_raw(w as u32, h as u32, buf)
}

pub unsafe fn extract(item: &IShellItem) -> Option<RgbaImage> {
    let f: IShellItemImageFactory = item.cast().ok()?;
    let hbm = f.GetImage(SIZE { cx: 256, cy: 256 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK).ok()?;
    let img = to_rgba(hbm, true);
    let _ = DeleteObject(hbm.into());
    img.map(trim_icon)
}

/// The icon a window carries itself, as the taskbar shows it.
pub unsafe fn of_window(h: HWND) -> Option<RgbaImage> {
    let mut found = 0usize;
    // A window that hangs must not hold this up.
    let _ = SendMessageTimeoutW(h, WM_GETICON, WPARAM(ICON_BIG as usize), LPARAM(0), SMTO_ABORTIFHUNG, 300, Some(&mut found));
    if found == 0 {
        found = GetClassLongPtrW(h, GCLP_HICON);
    }
    if found == 0 {
        return None;
    }
    let mut info = ICONINFO::default();
    GetIconInfo(HICON(found as _), &mut info).ok()?;
    let img = if info.hbmColor.is_invalid() { None } else { to_rgba(info.hbmColor, false) };
    for b in [info.hbmColor, info.hbmMask] {
        if !b.is_invalid() {
            let _ = DeleteObject(b.into());
        }
    }
    img.map(trim_icon)
}

/// Paths of already extracted files, if both exist.
pub fn lookup(dir: &Path, key: &str) -> (Option<String>, Option<String>) {
    let (png, mask) = (dir.join(format!("{key}-{REV}.png")), dir.join(format!("{key}-{REV}.mask.png")));
    if png.exists() && mask.exists() { (Some(png.to_string_lossy().into()), Some(mask.to_string_lossy().into())) } else { (None, None) }
}
/// Extracts icons for several apps at once, a few at a time per CPU.
pub fn extract_many(ids: Vec<String>, dir: std::path::PathBuf) -> Vec<(String, Option<String>, Option<String>)> {
    let next = std::sync::atomic::AtomicUsize::new(0);
    let out = std::sync::Mutex::new(vec![]);
    let workers = std::thread::available_parallelism().map(|n| n.get() / 2).unwrap_or(2).clamp(2, 8);
    std::thread::scope(|s| {
        for _ in 0..workers {
            s.spawn(|| unsafe {
                let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
                while let Some(id) = ids.get(next.fetch_add(1, std::sync::atomic::Ordering::Relaxed)) {
                    let Some(aumid) = id.strip_prefix("app:") else { continue };
                    let item: Option<IShellItem> = SHCreateItemFromParsingName(&HSTRING::from(format!("shell:AppsFolder\\{aumid}")), None).ok();
                    let (icon, mask) = item.map(|i| cached(&i, &dir, &hash_hex(id.as_bytes()), true)).unwrap_or_default();
                    if let Ok(mut o) = out.lock() {
                        o.push((id.clone(), icon, mask));
                    }
                }
                if init.is_ok() {
                    CoUninitialize();
                }
            });
        }
    });
    out.into_inner().unwrap_or_default()
}

/// Returns (icon, glyph mask) paths, extracting only when missing.
pub unsafe fn cached(item: &IShellItem, dir: &Path, key: &str, refresh: bool) -> (Option<String>, Option<String>) {
    let (png, mask) = (dir.join(format!("{key}-{REV}.png")), dir.join(format!("{key}-{REV}.mask.png")));
    if refresh || !png.exists() || !mask.exists() {
        return extract(item).map(|img| save(&img, dir, key)).unwrap_or_default();
    }
    (Some(png.to_string_lossy().into()), Some(mask.to_string_lossy().into()))
}
/// Writes an icon and its glyph mask; returns their paths.
pub fn save(img: &RgbaImage, dir: &Path, key: &str) -> (Option<String>, Option<String>) {
    let (png, mask) = (dir.join(format!("{key}-{REV}.png")), dir.join(format!("{key}-{REV}.mask.png")));
    if save_png(img, &png).is_err() || save_png(&glyph_mask(img), &mask).is_err() {
        return (None, None);
    }
    (Some(png.to_string_lossy().into()), Some(mask.to_string_lossy().into()))
}

/// Icon for a search result. Files share one icon per extension.
pub fn for_file(path: String, dir: std::path::PathBuf) -> crate::error::Result<Option<String>> {
    let p = Path::new(&path);
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let own = p.is_dir() || matches!(ext.as_str(), "exe" | "lnk" | "ico" | "url" | "");
    let key = format!("f-{}", hash_hex(if own { path.to_lowercase() } else { ext }.as_bytes()));
    let png = dir.join(format!("{key}-{REV}.png"));
    if png.exists() {
        return Ok(Some(png.to_string_lossy().into()));
    }
    super::sta(move || unsafe {
        let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path.as_str()), None)?;
        Ok(extract(&item).and_then(|i| save_png(&i, &png).ok()).map(|_| png.to_string_lossy().into()))
    })
}
