//! Reading and setting the real Windows wallpaper.
use super::{from_wide, sta, take};
use crate::error::Result;
use crate::media::hash_hex;
use std::path::{Path, PathBuf};
use windows::core::{w, BOOL, HSTRING, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper, DESKTOP_WALLPAPER_POSITION, DWPOS_FILL};
use windows::Win32::UI::WindowsAndMessaging::*;

/// The picture Windows itself shows, or None when it shows a plain colour.
pub fn current() -> Option<PathBuf> {
    let direct = sta(|| unsafe {
        let d: IDesktopWallpaper = CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL)?;
        let mon = d.GetMonitorDevicePathAt(0).map(|p| take(p)).unwrap_or_default();
        let p = d.GetWallpaper(&HSTRING::from(mon.as_str())).or_else(|_| d.GetWallpaper(PCWSTR::null()));
        Ok(p.map(|p| take(p)).unwrap_or_default())
    })
    .unwrap_or_default();
    let spi = unsafe {
        let mut b = [0u16; 1024];
        let _ = SystemParametersInfoW(SPI_GETDESKWALLPAPER, b.len() as u32, Some(b.as_mut_ptr() as _), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0));
        from_wide(&b)
    };
    if direct.is_empty() && spi.is_empty() {
        return None;
    }
    // Windows' own copy is only meaningful while a picture is actually set.
    let cached = std::env::var_os("APPDATA").map(|a| Path::new(&a).join("Microsoft\\Windows\\Themes\\TranscodedWallpaper")).unwrap_or_default();
    [PathBuf::from(direct), PathBuf::from(spi), cached].into_iter().find(|p| p.is_file())
}

unsafe extern "system" fn collect(h: HWND, l: LPARAM) -> BOOL {
    (*(l.0 as *mut Vec<HWND>)).push(h);
    true.into()
}
/// The window a wallpaper program (Wallpaper Engine, Lively, ...) draws into.
/// Those attach to the desktop's own Progman/WorkerW windows.
/// Returns the desktop host window to read and its bounds.
unsafe fn foreign_wallpaper() -> Option<(HWND, RECT)> {
    let mut tops: Vec<HWND> = vec![];
    let _ = EnumWindows(Some(collect), LPARAM(&mut tops as *mut _ as isize));
    let mut desktop_pid = 0;
    GetWindowThreadProcessId(FindWindowW(w!("Progman"), PCWSTR::null()).ok()?, Some(&mut desktop_pid));
    let mon = POINT { x: 8, y: 8 };
    for top in tops {
        if !matches!(super::running::class(top).as_str(), "Progman" | "WorkerW") {
            continue;
        }
        let mut kids: Vec<HWND> = vec![];
        let _ = EnumChildWindows(Some(top), Some(collect), LPARAM(&mut kids as *mut _ as isize));
        for k in kids {
            let mut pid = 0;
            GetWindowThreadProcessId(k, Some(&mut pid));
            let mut r = RECT::default();
            if pid == desktop_pid || pid == std::process::id() || !IsWindowVisible(k).as_bool() || GetWindowRect(k, &mut r).is_err() {
                continue;
            }
            // Wallpaper windows cover the primary display's top-left corner.
            if r.left <= mon.x && r.top <= mon.y && r.right > 640 && r.bottom > 480 {
                // GPU-drawn windows read back black; the host's composed image doesn't.
                let host = GetParent(k).ok().filter(|p| !p.is_invalid()).unwrap_or(k);
                GetWindowRect(host, &mut r).ok()?;
                return Some((host, r));
            }
        }
    }
    None
}
/// Reads only the wallpaper program's window, never other apps.
fn grab_foreign() -> Option<image::RgbImage> {
    unsafe {
        let (h, r) = foreign_wallpaper()?;
        let (w, ht) = (r.right - r.left, r.bottom - r.top);
        // None also covers wallpaper programs that don't allow being read.
        let img = super::capture::window(h, w, ht)?;
        let (sw, sh) = (GetSystemMetrics(SM_CXSCREEN).min(w + r.left) as u32, GetSystemMetrics(SM_CYSCREEN).min(ht + r.top) as u32);
        Some(image::imageops::crop_imm(&img, (-r.left).max(0) as u32, (-r.top).max(0) as u32, sw, sh).to_image())
    }
}
type Thumb = Vec<u8>;
static LAST: std::sync::Mutex<Option<(Thumb, PathBuf)>> = std::sync::Mutex::new(None);

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    pub path: Option<String>,
    /// True when another program draws the desktop instead of Windows.
    pub foreign: bool,
    pub color: String,
}
/// What is on the desktop right now, stored at screen size for the glass to sample.
pub fn shown(dir: &Path) -> Shown {
    let c = unsafe { GetSysColor(COLOR_DESKTOP) };
    let color = format!("#{:02x}{:02x}{:02x}", c & 255, c >> 8 & 255, c >> 16 & 255);
    if let Some(img) = grab_foreign() {
        if let Some(p) = keep_if_changed(dir, img) {
            return Shown { path: Some(p.to_string_lossy().into()), foreign: true, color };
        }
    }
    let foreign = unsafe { foreign_wallpaper() }.is_some();
    Shown { path: snapshot(dir).map(|p| p.to_string_lossy().into()), foreign, color }
}
/// Animated wallpapers change constantly; only a visible change is worth a new file.
fn keep_if_changed(dir: &Path, img: image::RgbImage) -> Option<PathBuf> {
    let thumb = image::imageops::thumbnail(&img, 32, 18).into_raw();
    let mut last = LAST.lock().ok()?;
    if let Some((t, p)) = last.as_ref().filter(|(_, p)| p.exists()) {
        let diff: u32 = t.iter().zip(&thumb).map(|(a, b)| a.abs_diff(*b) as u32).sum();
        if diff < thumb.len() as u32 * 12 {
            return Some(p.clone());
        }
    }
    clear(dir, "desktop-");
    let out = dir.join(format!("desktop-{}.jpg", crate::db::now()));
    img.save(&out).ok()?;
    *last = Some((thumb, out.clone()));
    Some(out)
}
fn clear(dir: &Path, prefix: &str) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten().filter(|e| e.file_name().to_string_lossy().starts_with(prefix)) {
        let _ = std::fs::remove_file(e.path());
    }
}
fn snapshot(dir: &Path) -> Option<PathBuf> {
    let src = current()?;
    let m = std::fs::metadata(&src).ok()?;
    let stamp = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis();
    let out = dir.join(format!("system-{}.jpg", hash_hex(format!("{}|{stamp}|{}", src.display(), m.len()).as_bytes())));
    if !out.exists() {
        let img = image::ImageReader::open(&src).ok()?.with_guessed_format().ok()?.decode().ok()?;
        let img = if img.width() > 2560 || img.height() > 1600 { img.resize(2560, 1600, image::imageops::FilterType::Triangle) } else { img };
        clear(dir, "system-");
        img.to_rgb8().save(&out).ok()?;
    }
    Some(out)
}
/// Puts back "no picture", the state some wallpaper programs leave behind.
pub fn clear_picture() -> Result<()> {
    let mut empty = [0u16; 1];
    unsafe { SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, Some(empty.as_mut_ptr() as _), SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)? };
    Ok(())
}
/// How Windows fits the picture (fill, fit, span, ...).
pub fn position() -> i32 {
    sta(|| unsafe {
        let d: IDesktopWallpaper = CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL)?;
        Ok(d.GetPosition()?.0)
    })
    .unwrap_or(DWPOS_FILL.0)
}
pub fn set(path: PathBuf, position: Option<i32>) -> Result<()> {
    sta(move || unsafe {
        let d: IDesktopWallpaper = CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL)?;
        d.SetPosition(DESKTOP_WALLPAPER_POSITION(position.unwrap_or(DWPOS_FILL.0)))?;
        d.SetWallpaper(PCWSTR::null(), &HSTRING::from(path.as_os_str()))?;
        Ok(())
    })
}
