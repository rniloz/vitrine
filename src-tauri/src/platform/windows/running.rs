//! Top-level windows, the way the taskbar sees them.
use super::from_wide;
use crate::error::{AppError, Result};
use crate::platform::types::RunningWindow;
use std::collections::HashMap;
use std::sync::Mutex;
use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::Storage::EnhancedStorage::PKEY_AppUserModel_ID;
use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
use windows::Win32::System::Threading::*;
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::WindowsAndMessaging::*;

type Info = (String, Option<String>);
static PIDS: Mutex<Option<HashMap<u32, Info>>> = Mutex::new(None);

unsafe fn process_info(pid: u32) -> Info {
    let mut out = (String::new(), None);
    if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
        let mut buf = [0u16; 1024];
        let mut n = buf.len() as u32;
        if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut n).is_ok() {
            out.0 = String::from_utf16_lossy(&buf[..n as usize]);
        }
        let mut n = buf.len() as u32;
        if GetApplicationUserModelId(h, &mut n, Some(PWSTR(buf.as_mut_ptr()))).is_ok() && n > 1 {
            out.1 = Some(String::from_utf16_lossy(&buf[..n as usize - 1]));
        }
        let _ = CloseHandle(h);
    }
    out
}
unsafe fn window_aumid(h: HWND) -> Option<String> {
    let s: IPropertyStore = SHGetPropertyStoreForWindow(h).ok()?;
    Some(s.GetValue(&PKEY_AppUserModel_ID).ok()?.to_string()).filter(|s| !s.is_empty())
}
pub unsafe fn title(h: HWND) -> String {
    let mut b = [0u16; 512];
    let n = GetWindowTextW(h, &mut b);
    String::from_utf16_lossy(&b[..n.max(0) as usize])
}
pub unsafe fn class(h: HWND) -> String {
    let mut b = [0u16; 128];
    GetClassNameW(h, &mut b);
    from_wide(&b)
}
unsafe fn is_app_window(h: HWND) -> bool {
    if !IsWindowVisible(h).as_bool() {
        return false;
    }
    let ex = WINDOW_EX_STYLE(GetWindowLongPtrW(h, GWL_EXSTYLE) as u32);
    let owned = GetWindow(h, GW_OWNER).map(|o| !o.is_invalid()).unwrap_or(false);
    if ex.contains(WS_EX_TOOLWINDOW) || (owned && !ex.contains(WS_EX_APPWINDOW)) || (ex.contains(WS_EX_NOACTIVATE) && !ex.contains(WS_EX_APPWINDOW)) {
        return false;
    }
    let mut cloaked = 0u32;
    let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut _ as _, 4);
    cloaked == 0 && GetWindowTextLengthW(h) > 0 && !matches!(class(h).as_str(), "Progman" | "WorkerW")
}
unsafe extern "system" fn collect(h: HWND, l: LPARAM) -> BOOL {
    (*(l.0 as *mut Vec<HWND>)).push(h);
    true.into()
}

/// Call from a COM-initialised thread.
pub fn list() -> Vec<RunningWindow> {
    let me = std::process::id();
    let mut handles: Vec<HWND> = vec![];
    let mut out = vec![];
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&mut handles as *mut _ as isize));
        let fg = GetForegroundWindow();
        let mut guard = PIDS.lock().unwrap_or_else(|p| p.into_inner());
        let cache = guard.get_or_insert_with(HashMap::new);
        let mut seen = vec![];
        for h in handles {
            if !is_app_window(h) {
                continue;
            }
            let mut pid = 0;
            GetWindowThreadProcessId(h, Some(&mut pid));
            if pid == me || pid == 0 {
                continue;
            }
            seen.push(pid);
            let (exe, proc_id) = cache.entry(pid).or_insert_with(|| process_info(pid)).clone();
            out.push(RunningWindow { hwnd: h.0 as i64, title: title(h), exe, aumid: window_aumid(h).or(proc_id), minimized: IsIconic(h).as_bool(), foreground: h == fg });
        }
        cache.retain(|p, _| seen.contains(p));
    }
    out
}

fn known(hwnd: i64) -> Result<HWND> {
    let h = HWND(hwnd as _);
    if unsafe { is_app_window(h) } { Ok(h) } else { Err(AppError::new("That window has already closed.")) }
}
/// A small picture for the window picker. Minimized windows have none, and a
/// window that stopped responding is skipped because reading it would hang.
pub fn preview(hwnd: i64) -> Result<Option<String>> {
    let h = known(hwnd)?;
    unsafe {
        let mut r = RECT::default();
        if IsIconic(h).as_bool() || IsHungAppWindow(h).as_bool() || GetWindowRect(h, &mut r).is_err() {
            return Ok(None);
        }
        let Some(img) = super::capture::window(h, r.right - r.left, r.bottom - r.top) else { return Ok(None) };
        let small = image::DynamicImage::ImageRgb8(img).thumbnail(440, 280);
        let mut out = std::io::Cursor::new(Vec::new());
        small.write_to(&mut out, image::ImageFormat::Jpeg)?;
        Ok(Some(format!("data:image/jpeg;base64,{}", super::media::base64(out.get_ref()))))
    }
}
pub fn focus(hwnd: i64) -> Result<()> {
    let h = known(hwnd)?;
    unsafe {
        if IsIconic(h).as_bool() {
            let _ = ShowWindow(h, SW_RESTORE);
        }
        if !SetForegroundWindow(h).as_bool() {
            return Err(AppError::new("Windows blocked switching to that window."));
        }
    }
    Ok(())
}
pub fn minimize(hwnd: i64) -> Result<()> {
    unsafe {
        let _ = ShowWindowAsync(known(hwnd)?, SW_MINIMIZE);
    }
    Ok(())
}
pub fn close(hwnd: i64) -> Result<()> {
    unsafe { PostMessageW(Some(known(hwnd)?), WM_CLOSE, WPARAM(0), LPARAM(0))? };
    Ok(())
}
