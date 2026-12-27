//! Behaviour of Vitrine's own top-level windows: click-through outside glass,
//! stepping aside for full-screen apps, and tracking what was focused before.
use super::running;
use crate::platform::types::{Insets, Rect};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicIsize, Ordering::Relaxed};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use windows::core::w;
use windows::Win32::Foundation::{HANDLE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::*;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows::Win32::UI::Controls::MARGINS;
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::*;

#[derive(Default)]
pub struct Overlay {
    pub regions: Mutex<Vec<Rect>>,
    pub capture_all: AtomicBool,
    pub hide_fullscreen: AtomicBool,
    /// Over full-screen apps, only the island stays.
    pub island_fullscreen: AtomicBool,
    pub user_hidden: AtomicBool,
    pub last_app: AtomicIsize,
    /// The dock stands in for the Windows taskbar.
    pub replace_taskbar: AtomicBool,
    /// Until then (ms) the Windows taskbar is shown anyway.
    pub peek_until: AtomicI64,
    /// Screen edges kept free for the dock and the menu bar.
    pub reserved: Mutex<Option<Reserved>>,
}

/// What maximised windows must leave free, in physical pixels.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Reserved {
    pub edge: String,
    pub dock: i32,
    pub bar: i32,
    pub replace_taskbar: bool,
}
impl Reserved {
    /// Whether the work area `w` of monitor `m` lacks some of the reserved space.
    fn missing(&self, m: RECT, w: RECT) -> bool {
        let dock = match self.edge.as_str() {
            "top" => w.top - m.top,
            "left" => w.left - m.left,
            "right" => m.right - w.right,
            _ => m.bottom - w.bottom,
        };
        w.top - m.top < self.bar || dock < self.dock
    }
}
pub fn reserve_edges(h: HWND, r: &Reserved) {
    let m = monitor_rect(h);
    // Windows still keeps the hidden taskbar's strip free; only add the rest.
    let kept = if r.replace_taskbar { super::shell::taskbar_reservation(m, &r.edge) } else { 0 };
    super::shell::reserve(h, m, &r.edge, (r.dock - kept).clamp(0, 400));
    if let Some(b) = super::shell::menu_bar_window() {
        super::shell::reserve(b, m, "top", r.bar);
    }
}
/// Explorer holds the list of reserved edges and forgets it when it restarts,
/// which leaves the menu bar on top of maximised windows. Notices missing
/// space and reserves it again.
pub fn keep_reserved(app: AppHandle) {
    /// Seconds a new Explorer gets to lay out its own taskbar first.
    const SETTLE: u32 = 3;
    /// Windows may refuse the space for good, so don't ask forever.
    const TRIES: u32 = 5;
    std::thread::spawn(move || {
        let (mut explorer, mut wait, mut tries) = (0isize, SETTLE, 0u32);
        loop {
            std::thread::sleep(Duration::from_secs(1));
            let Some(tray) = super::shell::tray() else { continue };
            if tray.0 as isize != explorer {
                (explorer, wait, tries) = (tray.0 as isize, SETTLE, 0);
            }
            if wait > 0 {
                wait -= 1;
                continue;
            }
            let missing = || {
                let o = app.state::<Overlay>();
                let r = o.reserved.lock().ok()?.clone()?;
                let h = app.get_webview_window("overlay")?.hwnd().ok()?;
                let mi = monitor_info(h);
                r.missing(mi.rcMonitor, mi.rcWork).then_some(())
            };
            if missing().is_none() {
                tries = 0;
                continue;
            }
            if tries >= TRIES {
                continue;
            }
            tries += 1;
            wait = 1;
            let a = app.clone();
            let _ = app.run_on_main_thread(move || {
                // Read again here: quitting or a new setting may have come first.
                let r = a.state::<Overlay>().reserved.lock().ok().and_then(|r| r.clone());
                if let (Some(r), Some(h)) = (r, a.get_webview_window("overlay").and_then(|w| w.hwnd().ok())) {
                    reserve_edges(h, &r);
                    let _ = a.emit_to("overlay", "metrics", ());
                }
            });
        }
    });
}

const FRAME: u32 = WS_CAPTION.0 | WS_SYSMENU.0 | WS_THICKFRAME.0 | WS_MINIMIZEBOX.0 | WS_MAXIMIZEBOX.0;
#[repr(C)]
struct CompositionData {
    attribute: i32,
    data: *mut core::ffi::c_void,
    size: usize,
}
/// Keeps Windows from ever giving the overlay a frame. The windowing library
/// puts title bar styles back whenever focus changes, and Windows then paints
/// a classic title bar that stays on screen.
unsafe extern "system" fn frameless(h: HWND, msg: u32, w: WPARAM, l: LPARAM, _: usize, _: usize) -> LRESULT {
    /// Undocumented messages that make the theme engine draw a caption or frame.
    const WM_NCUAHDRAWCAPTION: u32 = 0xAE;
    const WM_NCUAHDRAWFRAME: u32 = 0xAF;
    match msg {
        WM_STYLECHANGING => {
            let r = DefSubclassProc(h, msg, w, l);
            let s = &mut *(l.0 as *mut STYLESTRUCT);
            match WINDOW_LONG_PTR_INDEX(w.0 as i32) {
                GWL_STYLE => s.styleNew = (s.styleNew & !FRAME) | WS_POPUP.0,
                GWL_EXSTYLE => s.styleNew = hidden_from_switcher(s.styleNew as isize) as u32,
                _ => {}
            }
            r
        }
        // The whole window is client area, and nothing outside it is painted.
        WM_NCCALCSIZE if w.0 != 0 => LRESULT(0),
        WM_NCPAINT | WM_NCUAHDRAWCAPTION | WM_NCUAHDRAWFRAME => LRESULT(0),
        // -1 tells the default handler to skip redrawing the title bar.
        WM_NCACTIVATE => DefSubclassProc(h, msg, w, LPARAM(-1)),
        _ => DefSubclassProc(h, msg, w, l),
    }
}
/// Turns the window into a bare see-through layer. The windowing library keeps
/// title bar styles on borderless windows, and tools that add acrylic to app
/// windows (Windhawk's Translucent Windows, for one) take that as a reason to
/// frost it, which for a screen-sized window blurs the whole desktop.
unsafe fn plain_layer(h: HWND) {
    let style = GetWindowLongPtrW(h, GWL_STYLE) as u32;
    if style & FRAME != 0 {
        SetWindowLongPtrW(h, GWL_STYLE, ((style & !FRAME) | WS_POPUP.0) as isize);
        let _ = SetWindowPos(h, None, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
    }
    // Undo what may already have been applied when the window was created.
    let _ = DwmExtendFrameIntoClientArea(h, &MARGINS::default());
    for (attribute, value) in [(DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_NONE.0), (DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND.0)] {
        let _ = DwmSetWindowAttribute(h, attribute, &value as *const i32 as _, 4);
    }
    // Accents can only be cleared through this undocumented user32 call.
    let user32 = GetModuleHandleW(w!("user32.dll")).unwrap_or_default();
    if let Some(f) = GetProcAddress(user32, windows::core::s!("SetWindowCompositionAttribute")) {
        let set: unsafe extern "system" fn(HWND, *mut CompositionData) -> i32 = std::mem::transmute(f);
        let mut disabled = [0i32; 4];
        set(h, &mut CompositionData { attribute: 19, data: disabled.as_mut_ptr() as _, size: 16 });
    }
}
/// Alt+Tab lists a window that has APPWINDOW or lacks TOOLWINDOW.
fn hidden_from_switcher(ex: isize) -> isize {
    (ex | WS_EX_TOOLWINDOW.0 as isize) & !(WS_EX_APPWINDOW.0 as isize)
}
/// Tells the shell that this screen-sized window isn't a full-screen app, so
/// the taskbar and notifications keep behaving normally.
pub fn prepare(w: &WebviewWindow) {
    let win = w.clone();
    // A window can only be subclassed from the thread that owns it.
    let _ = w.run_on_main_thread(move || {
        let Ok(h) = win.hwnd() else { return };
        unsafe {
            let _ = SetWindowSubclass(h, Some(frameless), 1, 0);
            let _ = SetPropW(h, w!("NonRudeHWND"), Some(HANDLE(1 as _)));
            SetWindowLongPtrW(h, GWL_EXSTYLE, hidden_from_switcher(GetWindowLongPtrW(h, GWL_EXSTYLE)));
            plain_layer(h);
        }
    });
}
/// Lets clicks pass through the overlay, or stops them. Set directly because
/// the windowing library rewrites all extended styles on every change.
pub(super) unsafe fn click_through(h: HWND, on: bool) {
    let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
    let pass = (WS_EX_TRANSPARENT | WS_EX_LAYERED).0 as isize;
    let next = hidden_from_switcher(if on { ex | pass } else { ex & !pass });
    if next != ex {
        SetWindowLongPtrW(h, GWL_EXSTYLE, next);
    }
}
fn monitor_info(h: HWND) -> MONITORINFO {
    unsafe {
        let mut mi = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let _ = GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut mi);
        mi
    }
}
pub fn monitor_rect(h: HWND) -> RECT {
    monitor_info(h).rcMonitor
}
pub(super) unsafe fn is_fullscreen(h: HWND, m: RECT) -> bool {
    let mut r = RECT::default();
    if h.is_invalid() || GetWindowRect(h, &mut r).is_err() || matches!(running::class(h).as_str(), "Progman" | "WorkerW" | "XamlExplorerHostIslandWindow" | "Windows.UI.Core.CoreWindow") {
        return false;
    }
    let covers = r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom;
    let captioned = GetWindowLongPtrW(h, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0;
    covers && !(captioned && IsZoomed(h).as_bool())
}

pub fn restore_focus(o: &Overlay) {
    let h = HWND(o.last_app.load(Relaxed) as _);
    unsafe {
        if !h.is_invalid() && IsWindow(Some(h)).as_bool() && IsWindowVisible(h).as_bool() && !IsIconic(h).as_bool() {
            let _ = SetForegroundWindow(h);
        }
    }
}

/// Watches the pointer (click-through) and the foreground window.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let me = std::process::id();
        // End-to-end tests send their own input; the real mouse must not join in.
        if crate::debug_args().is_some() && std::env::var_os("VITRINE_ISOLATE").is_some() {
            std::thread::sleep(Duration::from_millis(500));
            if let Some(h) = app.get_webview_window("overlay").and_then(|w| w.hwnd().ok()) {
                unsafe { click_through(h, true) };
            }
            return;
        }
        let (mut ignoring, mut last_fg, mut covered, mut tick) = (None::<bool>, 0isize, false, 0u32);
        let mut last_insets = Insets::default();
        let (mut replaced, mut alone) = (false, false);
        loop {
            std::thread::sleep(Duration::from_millis(if covered { 200 } else { 10 }));
            let Some(win) = app.get_webview_window("overlay") else { continue };
            let Ok(hwnd) = win.hwnd() else { continue };
            let o = app.state::<Overlay>();
            unsafe {
                if !covered && !o.user_hidden.load(Relaxed) {
                    let mut p = POINT::default();
                    let mut wr = RECT::default();
                    if GetCursorPos(&mut p).is_ok() && GetWindowRect(hwnd, &mut wr).is_ok() {
                        let (x, y) = ((p.x - wr.left) as f64, (p.y - wr.top) as f64);
                        let hit = o.capture_all.load(Relaxed)
                            || o.regions.lock().map(|r| r.iter().any(|r| x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h)).unwrap_or(false);
                        if ignoring != Some(!hit) {
                            // Never drop the pointer in the middle of a press.
                            let down = windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(1) < 0;
                            if hit || !down || ignoring.is_none() {
                                click_through(hwnd, !hit);
                                let _ = win.emit_to("overlay", "pointer-inside", hit);
                                ignoring = Some(!hit);
                            }
                        }
                    }
                }
                tick += 1;
                if !tick.is_multiple_of(if covered { 1 } else { 12 }) {
                    continue;
                }
                let fg = GetForegroundWindow();
                let mut pid = 0;
                GetWindowThreadProcessId(fg, Some(&mut pid));
                // Showing or moving the window can bring its frame styles back.
                if GetWindowLongPtrW(hwnd, GWL_STYLE) as u32 & FRAME != 0 {
                    plain_layer(hwnd);
                }
                let mon = monitor_rect(hwnd);
                let (aside, island) = (o.hide_fullscreen.load(Relaxed), o.island_fullscreen.load(Relaxed));
                let full = pid != me && aside && !island && is_fullscreen(fg, mon);
                // Using the island gives it the focus; the app behind still counts.
                let front = if pid == me { HWND(o.last_app.load(Relaxed) as _) } else { fg };
                let only = aside && island && IsWindowVisible(front).as_bool() && is_fullscreen(front, mon);
                if only != alone {
                    alone = only;
                    let _ = win.emit_to("overlay", "fullscreen", only);
                }
                // Compare with the real state: the window may have been shown meanwhile.
                if full && IsWindowVisible(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_HIDE);
                } else if covered && !full && !o.user_hidden.load(Relaxed) {
                    let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                    ignoring = None;
                }
                covered = full;
                // Explorer brings its taskbar back now and then, so keep checking.
                let replace = o.replace_taskbar.load(Relaxed) && !o.user_hidden.load(Relaxed) && crate::db::now() > o.peek_until.load(Relaxed);
                if replace {
                    super::shell::show_taskbar(mon, false);
                } else if replaced {
                    super::shell::restore_taskbars();
                }
                if replace != replaced {
                    replaced = replace;
                    let _ = win.emit_to("overlay", "metrics", ());
                }
                if fg.0 as isize != last_fg {
                    last_fg = fg.0 as isize;
                    let cls = running::class(fg);
                    let desktop = matches!(cls.as_str(), "Progman" | "WorkerW");
                    let shell = matches!(cls.as_str(), "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "");
                    if pid != me && !desktop && !shell {
                        o.last_app.store(last_fg, Relaxed);
                        running::note_used(GetAncestor(fg, GA_ROOTOWNER).0 as isize);
                    }
                    let _ = win.emit_to("overlay", "foreground", serde_json::json!({ "own": pid == me, "desktop": desktop || shell }));
                    if !covered && !o.user_hidden.load(Relaxed) {
                        let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
                    }
                }
                if tick % 60 == 0 || covered {
                    let i = super::shell::taskbar_insets(mon);
                    if i != last_insets {
                        last_insets = i;
                        let _ = win.emit_to("overlay", "metrics", ());
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn notices_lost_space() {
        let m = RECT { left: 0, top: 0, right: 1920, bottom: 1080 };
        let work = |top, bottom| RECT { top, bottom, ..m };
        let r = Reserved { edge: "bottom".into(), dock: 90, bar: 34, replace_taskbar: true };
        assert!(!r.missing(m, work(34, 990)));
        // Only the taskbar's own strip is left after Explorer restarts.
        assert!(r.missing(m, work(0, 1028)));
        assert!(r.missing(m, work(34, 1028)));
        assert!(!Reserved { edge: "bottom".into(), ..Default::default() }.missing(m, m));
    }
}
