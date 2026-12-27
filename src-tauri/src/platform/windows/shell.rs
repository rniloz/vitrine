//! Launching and other explicit shell operations. Nothing here goes through a
//! command interpreter: targets are validated and passed to ShellExecuteEx.
use super::{sta, wide};
use crate::error::{AppError, Result};
use crate::platform::guard;
use crate::platform::types::{Cap, Insets, LaunchTarget, RecycleBin};
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::System::Power::SetSuspendState;
use windows::Win32::System::Shutdown::LockWorkStation;
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;

fn exec(verb: &str, file: &str, args: Option<&str>, dir: Option<&str>) -> Result<()> {
    let (verb, file, args, dir) = (wide(verb), wide(file), args.map(wide), dir.map(wide));
    sta(move || unsafe {
        let ptr = |o: &Option<Vec<u16>>| PCWSTR(o.as_ref().map(|v| v.as_ptr()).unwrap_or(std::ptr::null()));
        let mut i = SHELLEXECUTEINFOW {
            cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
            lpVerb: PCWSTR(verb.as_ptr()),
            lpFile: PCWSTR(file.as_ptr()),
            lpParameters: ptr(&args),
            lpDirectory: ptr(&dir),
            nShow: SW_SHOWNORMAL.0,
            ..Default::default()
        };
        ShellExecuteExW(&mut i).map_err(|e| {
            if e.code().0 as u32 == 0x800704C7 { AppError::new("Cancelled.") } else { e.into() }
        })
    })
}
pub fn launch(t: &LaunchTarget) -> Result<()> {
    let args = t.args.as_deref().filter(|a| !a.trim().is_empty());
    if let Some(a) = args {
        guard::args(a)?;
    }
    let verb = if t.admin { "runas" } else { "open" };
    if let Some(id) = &t.aumid {
        if id.len() > 512 || id.chars().any(|c| c.is_control() || c == '"') {
            return Err(AppError::new("That app identifier isn't valid."));
        }
        // An elevated start needs the program itself; store apps can't do it.
        if t.admin {
            let p = t.path.as_deref().filter(|p| guard::launchable(p).is_ok()).ok_or_else(|| AppError::new("This app can't be started as administrator."))?;
            return exec("runas", p, args, None);
        }
        return exec("open", &format!("shell:AppsFolder\\{id}"), None, None);
    }
    let p = guard::launchable(t.path.as_deref().unwrap_or(""))?;
    exec(verb, &p.to_string_lossy(), args, p.parent().and_then(|d| d.to_str()))
}
/// Opens a file, folder or allow-listed link with its default handler.
pub fn open(target: &str, args: Option<&str>) -> Result<()> {
    if let Some(a) = args {
        guard::args(a)?;
    }
    match guard::target(target)? {
        guard::Target::Uri => exec("open", target, None, None),
        guard::Target::Path => exec("open", target, args.filter(|a| !a.is_empty()), std::path::Path::new(target).parent().and_then(|p| p.to_str())),
    }
}
pub fn reveal(path: &str) -> Result<()> {
    let p = guard::existing_path(path)?.to_string_lossy().to_string();
    sta(move || unsafe {
        let pidl = ILCreateFromPathW(&HSTRING::from(p.as_str()));
        if pidl.is_null() {
            return Err(AppError::new("Explorer couldn't find that item."));
        }
        let r = SHOpenFolderAndSelectItems(pidl, None, 0);
        ILFree(Some(pidl));
        Ok(r?)
    })
}
pub fn action(name: &str) -> Result<()> {
    match name {
        "lock" => unsafe { LockWorkStation() }.map_err(Into::into),
        "sleep" => {
            if unsafe { SetSuspendState(false, false, false) } { Ok(()) } else { Err(AppError::new("Windows didn't allow sleep.")) }
        }
        "screenshot" => exec("open", "ms-screenclip:", None, None),
        "task-manager" => exec("open", "taskmgr.exe", None, None),
        "start" => win_key(None),
        "notifications" => win_key(Some(b'N' as u16)),
        "quick-settings" => win_key(Some(b'A' as u16)),
        "explorer" => exec("open", "explorer.exe", None, None),
        "recycle-open" => exec("open", "shell:RecycleBinFolder", None, None),
        // No "quiet" flags: Windows shows its own confirmation first.
        "recycle-empty" => sta(|| unsafe {
            SHEmptyRecycleBinW(None, PCWSTR::null(), 0).map_err(|_| AppError::new("The Recycle Bin wasn't emptied."))
        }),
        _ => Err(AppError::new("Unknown action.")),
    }
}
pub fn recycle_bin() -> Cap<RecycleBin> {
    let mut i = SHQUERYRBINFO { cbSize: size_of::<SHQUERYRBINFO>() as u32, ..Default::default() };
    match unsafe { SHQueryRecycleBinW(PCWSTR::null(), &mut i) } {
        Ok(()) => Cap::ok(RecycleBin { items: i.i64NumItems, bytes: i.i64Size }),
        Err(_) => Cap::no("Windows didn't report the Recycle Bin's contents."),
    }
}

pub fn tray() -> Option<HWND> {
    unsafe { FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()).ok().filter(|h| !h.is_invalid()) }
}
fn appbar(h: HWND) -> APPBARDATA {
    APPBARDATA { cbSize: size_of::<APPBARDATA>() as u32, hWnd: h, ..Default::default() }
}
pub fn taskbar_autohide() -> bool {
    unsafe { SHAppBarMessage(ABM_GETSTATE, &mut appbar(HWND::default())) as u32 & ABS_AUTOHIDE != 0 }
}
unsafe fn on_monitor(h: HWND, m: RECT) -> Option<RECT> {
    let mut r = RECT::default();
    GetWindowRect(h, &mut r).ok()?;
    let (cx, cy) = ((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    (cx >= m.left && cx < m.right && cy >= m.top && cy < m.bottom).then_some(r)
}
/// Every taskbar: the main one and one per extra display.
fn bars() -> Vec<HWND> {
    let mut v: Vec<HWND> = tray().into_iter().collect();
    let mut prev = None;
    while let Ok(h) = unsafe { FindWindowExW(None, prev, w!("Shell_SecondaryTrayWnd"), PCWSTR::null()) } {
        v.push(h);
        prev = Some(h);
    }
    v
}
/// Hides or shows the taskbar on one display. Only its window is touched, so
/// no Windows setting changes and nothing outlives a restart of Explorer.
pub fn show_taskbar(m: RECT, show: bool) {
    for h in bars() {
        unsafe {
            if on_monitor(h, m).is_some() && IsWindowVisible(h).as_bool() != show {
                let _ = ShowWindow(h, if show { SW_SHOWNOACTIVATE } else { SW_HIDE });
            }
        }
    }
}
pub fn restore_taskbars() {
    for h in bars() {
        unsafe {
            let _ = ShowWindow(h, SW_SHOWNOACTIVATE);
        }
    }
}
/// Height or width Windows keeps free for the (possibly hidden) taskbar.
pub fn taskbar_reservation(m: RECT, edge: &str) -> i32 {
    if taskbar_autohide() {
        return 0;
    }
    bars().into_iter().filter_map(|h| unsafe { on_monitor(h, m) }).map(|r| match edge {
        "bottom" if r.right - r.left > r.bottom - r.top && r.top > (m.top + m.bottom) / 2 => m.bottom - r.top,
        "top" if r.right - r.left > r.bottom - r.top && r.top <= (m.top + m.bottom) / 2 => r.bottom - m.top,
        _ => 0,
    }).max().unwrap_or(0).clamp(0, 200)
}
/// Runs in a second process: waits for Vitrine to end, however that happens,
/// and brings the taskbar back.
pub fn guard_taskbar(pid: u32) {
    use windows::Win32::System::Threading::{OpenProcess, WaitForSingleObject, INFINITE, PROCESS_SYNCHRONIZE};
    unsafe {
        if let Ok(p) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            WaitForSingleObject(p, INFINITE);
        }
    }
    restore_taskbars();
}
/// Presses a Windows-key shortcut, the only supported way to open these flyouts.
fn win_key(key: Option<u16>) -> Result<()> {
    use windows::Win32::UI::Input::KeyboardAndMouse::*;
    let ev = |vk: u16, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) }, ..Default::default() } },
    };
    let mut seq = vec![ev(VK_LWIN.0, false)];
    if let Some(k) = key {
        seq.extend([ev(k, false), ev(k, true)]);
    }
    seq.push(ev(VK_LWIN.0, true));
    if unsafe { SendInput(&seq, size_of::<INPUT>() as i32) } as usize == seq.len() { Ok(()) } else { Err(AppError::new("Windows blocked opening that.")) }
}
/// Space the taskbar occupies on the given monitor, in physical pixels.
pub fn taskbar_insets(m: RECT) -> Insets {
    let mut out = Insets::default();
    if taskbar_autohide() {
        return out;
    }
    unsafe {
        for h in bars() {
            let Some(r) = on_monitor(h, m).filter(|_| IsWindowVisible(h).as_bool()) else { continue };
            let (cx, cy) = ((r.left + r.right) / 2, (r.top + r.bottom) / 2);
            let (w, h) = (r.right - r.left, r.bottom - r.top);
            if w > h {
                if cy > (m.top + m.bottom) / 2 { out.bottom = (m.bottom - r.top).clamp(0, 200) } else { out.top = (r.bottom - m.top).clamp(0, 200) }
            } else if cx > (m.left + m.right) / 2 {
                out.right = (m.right - r.left).clamp(0, 200)
            } else {
                out.left = (r.right - m.left).clamp(0, 200)
            }
        }
    }
    out
}
/// An app bar needs a window of its own, and the overlay already stands for
/// the dock. This hidden one stands for the menu bar.
pub fn menu_bar_window() -> Option<HWND> {
    static H: std::sync::OnceLock<isize> = std::sync::OnceLock::new();
    let h = *H.get_or_init(|| unsafe { CreateWindowExW(WS_EX_TOOLWINDOW, w!("STATIC"), PCWSTR::null(), WS_POPUP, 0, 0, 0, 0, None, None, None, None).map(|h| h.0 as isize).unwrap_or(0) });
    (h != 0).then_some(HWND(h as _))
}
/// Registers (or clears) an app bar so maximised windows leave room for the dock.
pub fn reserve(hwnd: HWND, m: RECT, edge: &str, px: i32) {
    unsafe {
        let mut d = appbar(hwnd);
        SHAppBarMessage(ABM_REMOVE, &mut d);
        if px <= 0 {
            return;
        }
        d.uCallbackMessage = WM_APP + 77;
        SHAppBarMessage(ABM_NEW, &mut d);
        d.uEdge = match edge {
            "top" => ABE_TOP,
            "left" => ABE_LEFT,
            "right" => ABE_RIGHT,
            _ => ABE_BOTTOM,
        };
        d.rc = m;
        SHAppBarMessage(ABM_QUERYPOS, &mut d);
        match d.uEdge {
            ABE_TOP => d.rc.bottom = d.rc.top + px,
            ABE_LEFT => d.rc.right = d.rc.left + px,
            ABE_RIGHT => d.rc.left = d.rc.right - px,
            _ => d.rc.top = d.rc.bottom - px,
        }
        SHAppBarMessage(ABM_SETPOS, &mut d);
    }
}
