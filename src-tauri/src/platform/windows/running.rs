//! Top-level windows, the way the taskbar sees them.
use super::{from_wide, icons};
use crate::error::{AppError, Result};
use crate::platform::types::{AppEntry, RunningWindow};
use std::collections::HashMap;
use std::sync::Mutex;
use windows::core::{Interface, BOOL, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::Storage::EnhancedStorage::{PKEY_AppUserModel_ID, PKEY_FileDescription};
use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
use windows::Win32::System::Threading::*;
use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};
use windows::Win32::UI::Shell::{IShellItem, IShellItem2, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY};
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

/// Every top-level window, front to back. EnumWindows leaves out full-screen
/// Store apps, such as Xbox cloud gaming, because they live in a layer of
/// their own; walking with FindWindowEx includes them.
unsafe fn all_windows() -> Vec<HWND> {
    let mut v: Vec<HWND> = vec![];
    let mut prev = None;
    while let Ok(h) = FindWindowExW(None, prev, PCWSTR::null(), PCWSTR::null()) {
        // A window that moves during the walk could otherwise loop it forever.
        if h.is_invalid() || v.len() > 5000 || v.contains(&h) {
            break;
        }
        v.push(h);
        prev = Some(h);
    }
    // The walk stops early if a window closes under it, so fill in the rest.
    let mut listed: Vec<HWND> = vec![];
    let _ = EnumWindows(Some(collect), LPARAM(&mut listed as *mut _ as isize));
    let known: std::collections::HashSet<isize> = v.iter().map(|h| h.0 as isize).collect();
    v.extend(listed.into_iter().filter(|h| !known.contains(&(h.0 as isize))));
    v
}
static USED: Mutex<Vec<isize>> = Mutex::new(vec![]);
/// Remembers the order in which windows were used, latest first.
pub fn note_used(h: isize) {
    if let Ok(mut u) = USED.lock() {
        u.retain(|x| *x != h);
        u.insert(0, h);
        u.truncate(200);
    }
}
/// Puts the window in front first, then the rest by last use. Stacking order
/// alone would keep always-on-top windows at the head of the list forever.
pub fn by_last_use(mut v: Vec<RunningWindow>, used: &[isize]) -> Vec<RunningWindow> {
    v.sort_by_key(|w| (!w.foreground, used.iter().position(|h| *h as i64 == w.hwnd).unwrap_or(usize::MAX)));
    v
}
pub fn list_by_last_use() -> Vec<RunningWindow> {
    let used = USED.lock().map(|u| u.clone()).unwrap_or_default();
    by_last_use(list(), &used)
}
/// Call from a COM-initialised thread.
pub fn list() -> Vec<RunningWindow> {
    let me = std::process::id();
    let mut out = vec![];
    unsafe {
        let handles = all_windows();
        let front = GetForegroundWindow();
        // A dialog in front counts for the window it belongs to.
        let owner = GetAncestor(front, GA_ROOTOWNER);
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
            out.push(RunningWindow { hwnd: h.0 as i64, title: title(h), exe, aumid: window_aumid(h).or(proc_id), minimized: IsIconic(h).as_bool(), foreground: h == front || h == owner });
        }
        cache.retain(|p, _| seen.contains(p));
    }
    out
}

fn known(hwnd: i64) -> Result<HWND> {
    let h = HWND(hwnd as _);
    if unsafe { is_app_window(h) } { Ok(h) } else { Err(AppError::new("That window has already closed.")) }
}
/// Programs that run other things, so their own name and icon say little.
const HOSTS: [&str; 11] = ["java", "javaw", "python", "pythonw", "mmc", "rundll32", "wscript", "cscript", "msiexec", "applicationframehost", "electron"];
/// Name and icon for the app of an open window that isn't in the app list,
/// such as a portable program. `id` is what the interface knows it by.
pub fn describe(hwnd: i64, id: String, icon_dir: std::path::PathBuf) -> Result<AppEntry> {
    super::sta(move || unsafe {
        let h = known(hwnd)?;
        let mut pid = 0;
        GetWindowThreadProcessId(h, Some(&mut pid));
        let (exe, proc_id) = process_info(pid);
        let stem = std::path::Path::new(&exe).file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
        let host = stem.is_empty() || HOSTS.contains(&stem.to_lowercase().as_str());
        let find = |p: &str| SHCreateItemFromParsingName::<_, _, IShellItem>(&HSTRING::from(p), None).ok();
        let aumid = window_aumid(h).or(proc_id);
        let store = aumid.as_ref().and_then(|a| find(&format!("shell:AppsFolder\\{a}")));
        let file = if exe.is_empty() { None } else { find(&exe) };
        let name = match (&store, &file) {
            (Some(i), _) => i.GetDisplayName(SIGDN_NORMALDISPLAY).ok().map(|p| super::take(p)),
            (None, Some(i)) if !host => i.cast::<IShellItem2>().ok().and_then(|i| i.GetString(&PKEY_FileDescription).ok()).map(|p| super::take(p)),
            _ => Some(title(h)),
        };
        let name = name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()).unwrap_or(if stem.is_empty() { title(h) } else { stem });
        let key = crate::media::hash_hex(id.as_bytes());
        let own = || icons::of_window(h);
        let img = match (&store, &file) {
            (Some(i), _) => icons::extract(i).or_else(own),
            (None, Some(i)) if !host => icons::extract(i).or_else(own),
            (None, f) => own().or_else(|| f.as_ref().and_then(|i| icons::extract(i))),
        };
        let (icon, mask) = img.map(|i| icons::save(&i, &icon_dir, &key)).unwrap_or_default();
        Ok(AppEntry { id, name, kind: "running".into(), aumid: store.and(aumid), path: Some(exe).filter(|e| !e.is_empty()), args: None, category: "Other".into(), icon, mask })
    })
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
/// Presses a key code that no keyboard has and no program reacts to.
pub fn tap_unused_key() {
    use windows::Win32::UI::Input::KeyboardAndMouse::*;
    let ev = |up: bool| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(0xE8), dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) }, ..Default::default() } } };
    unsafe { SendInput(&[ev(false), ev(true)], size_of::<INPUT>() as i32) };
}
pub fn focus(hwnd: i64) -> Result<()> {
    let h = known(hwnd)?;
    unsafe {
        if IsIconic(h).as_bool() {
            let _ = ShowWindow(h, SW_RESTORE);
        }
        if !SetForegroundWindow(h).as_bool() || GetForegroundWindow() != h {
            // Windows only lets the program that sent the latest input do this.
            tap_unused_key();
            let _ = SetForegroundWindow(h);
        }
        if GetForegroundWindow() != h && GetAncestor(GetForegroundWindow(), GA_ROOTOWNER) != GetAncestor(h, GA_ROOTOWNER) {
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
