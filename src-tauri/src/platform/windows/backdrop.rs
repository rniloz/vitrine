//! Live glass: captures what is really behind each glass surface so it can be
//! refracted. The Magnification API can leave Vitrine's own overlay out of the
//! picture without hiding it from screenshots and screen sharing. Where it
//! doesn't work, the overlay is excluded from every capture instead.
use crate::error::{AppError, Result};
use crate::platform::types::Rect;
use std::cell::RefCell;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, InvokeResponseBody};
use windows::core::{w, BOOL};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::UI::Magnification::*;
use windows::Win32::UI::WindowsAndMessaging::*;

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

/// A picture of the overlay's area without the overlay, 32-bit BGRX rows.
#[derive(Default)]
struct Picture {
    w: i32,
    h: i32,
    px: Vec<u8>,
}
thread_local! {
    /// Filled by `keep_picture`, which runs inside `MagSetWindowSource`.
    static PICTURE: RefCell<Picture> = RefCell::default();
}
unsafe extern "system" fn keep_picture(_: HWND, src: *mut core::ffi::c_void, s: MAGIMAGEHEADER, _: *mut core::ffi::c_void, _: MAGIMAGEHEADER, _: RECT, _: RECT, _: HRGN) -> BOOL {
    let (row, h) = (s.width as usize * 4, s.height as usize);
    // Only 32-bit rows that really fit in what Windows handed over.
    if src.is_null() || row == 0 || h == 0 || (s.stride as usize) < row || s.cbSize < s.stride as usize * h {
        return BOOL(1);
    }
    PICTURE.with_borrow_mut(|p| {
        (p.w, p.h) = (s.width as i32, s.height as i32);
        p.px.clear();
        for y in 0..h {
            p.px.extend_from_slice(std::slice::from_raw_parts((src as *const u8).add(s.offset as usize + y * s.stride as usize), row));
        }
    });
    BOOL(1)
}
/// A magnifier that is never shown and only hands over what it sees. It must
/// keep its size, because resizing one that has a callback crashes, and stay on
/// the thread that made it.
struct Magnifier {
    host: HWND,
    view: HWND,
    w: i32,
    h: i32,
}
impl Magnifier {
    unsafe fn new(skip: HWND, w: i32, h: i32) -> Option<Self> {
        // Windows wants this on every thread that uses a magnifier.
        if !MagInitialize().as_bool() {
            return None;
        }
        // From here on, dropping it cleans up.
        let mut m = Self { host: HWND::default(), view: HWND::default(), w, h };
        m.host = CreateWindowExW(WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, w!("Static"), w!("Vitrine glass"), WS_POPUP, 0, 0, 0, 0, None, None, None, None).ok()?;
        m.view = CreateWindowExW(WINDOW_EX_STYLE(0), w!("Magnifier"), w!(""), WS_CHILD | WS_VISIBLE, 0, 0, w, h, Some(m.host), None, None, None).ok()?;
        let view = m.view;
        let mut skipped = [skip];
        let ok = MagSetImageScalingCallback(view, Some(keep_picture)).as_bool() && MagSetWindowFilterList(view, MW_FILTERMODE_EXCLUDE, 1, skipped.as_mut_ptr()).as_bool();
        ok.then_some(m)
    }
    /// Refreshes `PICTURE`. False when Windows gave nothing usable.
    unsafe fn look(&self, r: RECT) -> bool {
        PICTURE.with_borrow_mut(|p| p.px.clear());
        MagSetWindowSource(self.view, r).as_bool() && PICTURE.with_borrow(|p| p.w == self.w && p.h == self.h && !p.px.is_empty())
    }
}
impl Drop for Magnifier {
    fn drop(&mut self) {
        unsafe {
            if !self.host.is_invalid() {
                let _ = DestroyWindow(self.host);
            }
            let _ = MagUninitialize();
        }
    }
}
/// Windows on this thread must answer messages, or whoever broadcasts one waits.
unsafe fn answer_messages() {
    let mut m = MSG::default();
    while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
        DispatchMessageW(&m);
    }
}
/// Cuts a rect (relative to the picture) out at the lower resolution. Parts
/// beyond the picture repeat its edge, as in `grab`.
fn cut(p: &Picture, r: RECT, id: u32) -> Vec<u8> {
    let (fw, fh) = (((r.right - r.left) / SCALE).max(1), ((r.bottom - r.top) / SCALE).max(1));
    let mut v = Vec::with_capacity((fw * fh * 4) as usize + 12);
    for n in [id, fw as u32, fh as u32] {
        v.extend_from_slice(&n.to_le_bytes());
    }
    for fy in 0..fh {
        let row = (r.top + fy * SCALE).clamp(0, p.h - 1) * p.w;
        for fx in 0..fw {
            let i = ((row + (r.left + fx * SCALE).clamp(0, p.w - 1)) * 4) as usize;
            v.extend_from_slice(&[p.px[i + 2], p.px[i + 1], p.px[i], 255]);
        }
    }
    v
}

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
    // Until the magnifier proves to work, so glass never shows itself.
    unsafe { SetWindowDisplayAffinity(HWND(hwnd as _), WDA_EXCLUDEFROMCAPTURE) }.map_err(|_| AppError::new("This version of Windows can't exclude the launcher from capture, which live glass needs."))?;
    let gen = app.state::<Backdrop>().generation.fetch_add(1, Relaxed) + 1;
    std::thread::spawn(move || {
        let state = app.state::<Backdrop>();
        let mut sent: std::collections::HashMap<u32, u64> = Default::default();
        let own = HWND(hwnd as _);
        let mut lens: Option<Magnifier> = None;
        /// Failures in a row before the old way stays.
        const TRIES: u32 = 20;
        let (mut failed, mut seen) = (0u32, false);
        while state.generation.load(Relaxed) == gen {
            unsafe { answer_messages() };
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
                let (ww, wh) = (wr.right - wr.left, wr.bottom - wr.top);
                if lens.as_ref().is_some_and(|l| (l.w, l.h) != (ww, wh)) {
                    lens = None;
                }
                if lens.is_none() && failed < TRIES {
                    lens = Magnifier::new(own, ww, wh);
                }
                let clean = !list.is_empty() && lens.as_ref().is_some_and(|l| l.look(wr));
                if clean {
                    failed = 0;
                } else if !list.is_empty() && failed < TRIES {
                    failed += 1;
                    lens = None;
                }
                if clean != seen && !list.is_empty() {
                    // `stop` may have run meanwhile; then it has the last word.
                    if state.generation.load(Relaxed) != gen {
                        break;
                    }
                    let _ = SetWindowDisplayAffinity(own, if clean { WDA_NONE } else { WDA_EXCLUDEFROMCAPTURE });
                    seen = clean;
                }
                let dc = GetDC(None);
                for s in list {
                    let (w, h) = (s.rect.w as i32, s.rect.h as i32);
                    if w < 2 || h < 2 || w > 8000 || h > 5000 {
                        continue;
                    }
                    let (x, y) = (wr.left + s.rect.x as i32, wr.top + s.rect.y as i32);
                    let frame = if clean {
                        let (x, y) = (s.rect.x as i32, s.rect.y as i32);
                        PICTURE.with_borrow(|p| Some(cut(p, RECT { left: x, top: y, right: x + w, bottom: y + h }, s.id)))
                    } else {
                        grab(dc, wr, RECT { left: x, top: y, right: x + w, bottom: y + h }, s.id)
                    };
                    if let Some(f) = frame {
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cuts_and_repeats_the_edge() {
        // 8 x 4 pixels, blue = column, green = row.
        let px = (0..4u8).flat_map(|y| (0..8u8).flat_map(move |x| [x, y, 9, 0])).collect();
        let p = Picture { w: 8, h: 4, px };
        let v = cut(&p, RECT { left: -4, top: 0, right: 12, bottom: 4 }, 7);
        assert_eq!(v[..12], [7, 0, 0, 0, 4, 0, 0, 0, 1, 0, 0, 0]);
        // RGBA, and columns outside the picture repeat its first and last one.
        assert_eq!(v[12..], [9, 0, 0, 255, 9, 0, 0, 255, 9, 0, 4, 255, 9, 0, 7, 255]);
    }
}
