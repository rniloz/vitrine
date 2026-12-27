//! Keeps Vitrine's desktop layer (live wallpaper and widgets) right above the
//! desktop itself: under every window, but still there after "Show desktop".
use super::{overlay, running};
use crate::platform::types::{PcLoad, Rect};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use windows::core::{w, BOOL};
use windows::Win32::Foundation::{FILETIME, HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::{MonitorFromWindow, MONITOR_DEFAULTTONEAREST};
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::Win32::System::Threading::GetSystemTimes;
use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
use windows::Win32::UI::WindowsAndMessaging::*;

#[derive(Default)]
pub struct Desktop {
    /// Where widgets are, in physical pixels; clicks elsewhere reach the desktop.
    pub regions: Mutex<Vec<Rect>>,
    /// A live wallpaper fills the layer, so nothing behind it can be clicked.
    pub solid: AtomicBool,
}
unsafe extern "system" fn first_desktop(h: HWND, l: LPARAM) -> BOOL {
    let out = &mut *(l.0 as *mut (RECT, Option<HWND>));
    let (m, mut r) = (out.0, RECT::default());
    if IsWindowVisible(h).as_bool()
        && matches!(running::class(h).as_str(), "Progman" | "WorkerW")
        && GetWindowRect(h, &mut r).is_ok()
        && r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom
    {
        out.1 = Some(h);
        return false.into();
    }
    true.into()
}
/// Puts the layer directly in front of the desktop. "Show desktop" raises the
/// desktop above everything, and the layer then has to follow.
unsafe fn settle(stage: HWND) {
    let mut found = (overlay::monitor_rect(stage), None);
    let _ = EnumWindows(Some(first_desktop), LPARAM(&mut found as *mut _ as isize));
    let Some(desk) = found.1 else { return };
    let mut next = GetWindow(stage, GW_HWNDNEXT);
    while let Ok(h) = next {
        if IsWindowVisible(h).as_bool() {
            break;
        }
        next = GetWindow(h, GW_HWNDNEXT);
    }
    if next == Ok(desk) {
        return;
    }
    let above = GetWindow(desk, GW_HWNDPREV).ok().filter(|h| *h != stage);
    // Following a topmost window would make the layer topmost as well.
    let after = above.filter(|h| GetWindowLongPtrW(*h, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 == 0).unwrap_or(HWND_TOP);
    let _ = SetWindowPos(stage, Some(after), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
}
pub fn keep(app: AppHandle) {
    std::thread::spawn(move || {
        // End-to-end tests send their own input; the real mouse must not join in.
        let isolated = crate::debug_args().is_some() && std::env::var_os("VITRINE_ISOLATE").is_some();
        let (mut pass, mut covered, mut n, mut known) = (None::<bool>, false, 0u32, 0isize);
        loop {
            let d = app.state::<Desktop>();
            let Some(h) = app.get_webview_window("stage").and_then(|w| w.hwnd().ok()) else {
                std::thread::sleep(Duration::from_millis(300));
                continue;
            };
            if h.0 as isize != known {
                (known, pass, covered, n) = (h.0 as isize, None, false, 0);
            }
            let regions = d.regions.lock().map(|r| r.clone()).unwrap_or_default();
            let watch = !isolated && !covered && !d.solid.load(Relaxed) && !regions.is_empty();
            unsafe {
                let mut want = isolated || !d.solid.load(Relaxed);
                if watch {
                    let (mut p, mut r) = (POINT::default(), RECT::default());
                    if GetCursorPos(&mut p).is_ok() && GetWindowRect(h, &mut r).is_ok() {
                        let (x, y) = ((p.x - r.left) as f64, (p.y - r.top) as f64);
                        want = !regions.iter().any(|r| x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
                    }
                }
                // Never drop the pointer in the middle of a press.
                if pass != Some(want) && (pass.is_none() || GetAsyncKeyState(1) >= 0) {
                    overlay::click_through(h, want);
                    pass = Some(want);
                }
                if n % 12 == 0 {
                    settle(h);
                    let fg = GetForegroundWindow();
                    let mut pid = 0;
                    GetWindowThreadProcessId(fg, Some(&mut pid));
                    // Vitrine's own overlay covers nothing, so it doesn't count.
                    if pid != std::process::id() {
                        let same = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST) == MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
                        let now = same && (IsZoomed(fg).as_bool() || overlay::is_fullscreen(fg, overlay::monitor_rect(h)));
                        if now != covered {
                            covered = now;
                            let _ = app.emit_to("stage", "covered", now);
                        }
                    }
                }
            }
            // Without anything to watch, only the order needs a look now and then.
            n = if watch { n + 1 } else { 0 };
            std::thread::sleep(Duration::from_millis(if watch { 16 } else { 220 }));
        }
    });
}

fn ticks(t: FILETIME) -> u64 {
    (t.dwHighDateTime as u64) << 32 | t.dwLowDateTime as u64
}
fn cpu_times() -> Option<(u64, u64)> {
    let (mut idle, mut kernel, mut user) = Default::default();
    unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)).ok()? };
    // Kernel time already includes idle time.
    Some((ticks(idle), ticks(kernel) + ticks(user)))
}
/// How busy the PC is: processor since the last call, memory and system disk.
pub fn load() -> PcLoad {
    static LAST: Mutex<Option<(u64, u64)>> = Mutex::new(None);
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    let before = last.or_else(|| {
        let t = cpu_times();
        std::thread::sleep(Duration::from_millis(250));
        t
    });
    let now = cpu_times();
    *last = now;
    let cpu = match (before, now) {
        (Some(a), Some(b)) if b.1 > a.1 => 1.0 - (b.0 - a.0) as f64 / (b.1 - a.1) as f64,
        _ => 0.0,
    };
    unsafe {
        let mut m = MEMORYSTATUSEX { dwLength: size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
        let _ = GlobalMemoryStatusEx(&mut m);
        let (mut free, mut total) = (0u64, 0u64);
        let _ = GetDiskFreeSpaceExW(w!("C:\\"), Some(&mut free), Some(&mut total), None);
        PcLoad { cpu: cpu.clamp(0.0, 1.0), memory: m.dwMemoryLoad as f64 / 100.0, disk: if total > 0 { 1.0 - free as f64 / total as f64 } else { 0.0 } }
    }
}
