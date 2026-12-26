//! Live glass: captures what is really behind each glass surface so it can be
//! refracted. Vitrine's own overlay is excluded from capture while this runs.
use crate::error::{AppError, Result};
use crate::platform::types::Rect;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::UI::WindowsAndMessaging::{GetWindowRect, IsWindowVisible, SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE};

#[derive(serde::Deserialize, Clone, Debug)]
pub struct Surface {
    pub id: u32,
    pub rect: Rect,
}
#[derive(Default)]
pub struct Backdrop {
    pub surfaces: Mutex<Vec<Surface>>,
    generation: AtomicU64,
}
/// Blur hides the lower resolution, and each step saves a lot of copying.
const SCALE: i32 = 4;
/// 15 updates a second reads as live behind blurred glass.
const FRAME: Duration = Duration::from_millis(66);

/// Captures a rect. Parts beyond the display repeat its edge pixels, so glass
/// near the screen border doesn't pick up black or the neighbouring display.
unsafe fn grab(screen: HDC, area: RECT, full: RECT, id: u32) -> Option<Vec<u8>> {
    let size = |r: RECT| (((r.right - r.left) / SCALE).max(1), ((r.bottom - r.top) / SCALE).max(1));
    let r = RECT { left: full.left.max(area.left), top: full.top.max(area.top), right: full.right.min(area.right), bottom: full.bottom.min(area.bottom) };
    if r.right - r.left < SCALE || r.bottom - r.top < SCALE {
        return None;
    }
    let ((x, y, w, h), (dw, dh), (fw, fh)) = ((r.left, r.top, r.right - r.left, r.bottom - r.top), size(r), size(full));
    let (ox, oy) = ((r.left - full.left) / SCALE, (r.top - full.top) / SCALE);
    let mem = CreateCompatibleDC(Some(screen));
    let bi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: dw, biHeight: -dh, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() },
        ..Default::default()
    };
    let mut bits = std::ptr::null_mut();
    let bmp = CreateDIBSection(Some(mem), &bi, DIB_RGB_COLORS, &mut bits, None, 0).ok()?;
    let old = SelectObject(mem, bmp.into());
    SetStretchBltMode(mem, COLORONCOLOR);
    let ok = StretchBlt(mem, 0, 0, dw, dh, Some(screen), x, y, w, h, SRCCOPY).as_bool();
    let _ = GdiFlush();
    let out = ok.then(|| {
        let px = std::slice::from_raw_parts(bits as *const u8, (dw * dh * 4) as usize);
        let mut v = Vec::with_capacity((fw * fh * 4) as usize + 12);
        for n in [id, fw as u32, fh as u32] {
            v.extend_from_slice(&n.to_le_bytes());
        }
        for fy in 0..fh {
            let row = (fy - oy).clamp(0, dh - 1) * dw;
            for fx in 0..fw {
                let i = ((row + (fx - ox).clamp(0, dw - 1)) * 4) as usize;
                v.extend_from_slice(&[px[i + 2], px[i + 1], px[i], 255]);
            }
        }
        v
    });
    SelectObject(mem, old);
    let _ = DeleteObject(bmp.into());
    let _ = DeleteDC(mem);
    out
}

pub fn start(app: tauri::AppHandle, hwnd: isize, channel: Channel<InvokeResponseBody>) -> Result<()> {
    use tauri::Manager;
    unsafe { SetWindowDisplayAffinity(HWND(hwnd as _), WDA_EXCLUDEFROMCAPTURE) }.map_err(|_| AppError::new("This version of Windows can't exclude the launcher from capture, which live glass needs."))?;
    let gen = app.state::<Backdrop>().generation.fetch_add(1, Relaxed) + 1;
    std::thread::spawn(move || {
        let state = app.state::<Backdrop>();
        let mut sent: std::collections::HashMap<u32, u64> = Default::default();
        while state.generation.load(Relaxed) == gen {
            // Hidden for a full-screen app or by the user: nothing to refract.
            if !unsafe { IsWindowVisible(HWND(hwnd as _)).as_bool() } {
                std::thread::sleep(Duration::from_millis(250));
                continue;
            }
            let t = Instant::now();
            let list = state.surfaces.lock().map(|s| s.clone()).unwrap_or_default();
            unsafe {
                let mut wr = RECT::default();
                if GetWindowRect(HWND(hwnd as _), &mut wr).is_err() {
                    break;
                }
                let dc = GetDC(None);
                for s in list {
                    let (w, h) = (s.rect.w as i32, s.rect.h as i32);
                    if w < 2 || h < 2 || w > 8000 || h > 5000 {
                        continue;
                    }
                    let (x, y) = (wr.left + s.rect.x as i32, wr.top + s.rect.y as i32);
                    if let Some(f) = grab(dc, wr, RECT { left: x, top: y, right: x + w, bottom: y + h }, s.id) {
                        // Skip frames that didn't change so an idle desktop costs no repaints.
                        let sum = f.as_chunks::<8>().0.iter().step_by(3).fold(0xcbf29ce484222325u64, |a, c| (a ^ u64::from_le_bytes(*c)).wrapping_mul(0x100000001b3));
                        if sent.insert(s.id, sum) != Some(sum) && channel.send(InvokeResponseBody::Raw(f)).is_err() {
                            ReleaseDC(None, dc);
                            return;
                        }
                    }
                }
                ReleaseDC(None, dc);
            }
            std::thread::sleep(FRAME.saturating_sub(t.elapsed()).max(Duration::from_millis(8)));
        }
    });
    Ok(())
}
pub fn stop(state: &Backdrop, hwnd: isize) {
    state.generation.fetch_add(1, Relaxed);
    unsafe {
        let _ = SetWindowDisplayAffinity(HWND(hwnd as _), WDA_NONE);
    }
}
