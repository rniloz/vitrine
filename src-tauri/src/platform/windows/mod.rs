pub mod apps;
pub mod audio;
pub mod backdrop;
pub mod calls;
pub mod capture;
pub mod clipboard;
pub mod desktop;
pub mod devices;
pub mod display;
pub mod files;
pub mod firewall;
pub mod icons;
pub mod media;
pub mod overlay;
pub mod phone;
pub mod radios;
pub mod running;
pub mod shell;
pub mod switcher;
pub mod theme;
pub mod wallpaper;

use crate::error::{AppError, Result};
use windows::core::PWSTR;
use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT, COINIT_APARTMENTTHREADED, COINIT_MULTITHREADED};

fn com_thread<T: Send + 'static>(kind: COINIT, f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    std::thread::Builder::new()
        .name("vitrine-com".into())
        .spawn(move || {
            let init = unsafe { CoInitializeEx(None, kind) };
            let r = f();
            if init.is_ok() {
                unsafe { CoUninitialize() };
            }
            r
        })?
        .join()
        .map_err(|_| AppError::new("A Windows component stopped responding."))?
}
/// Shell objects want a single-threaded apartment.
pub fn sta<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    com_thread(COINIT_APARTMENTTHREADED, f)
}
/// WinRT, audio and WMI calls block, so they run in the multithreaded apartment.
pub fn mta<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    com_thread(COINIT_MULTITHREADED, f)
}
pub(crate) fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}
/// Takes ownership of a CoTaskMem string returned by the shell.
pub(crate) unsafe fn take(p: PWSTR) -> String {
    if p.is_null() {
        return String::new();
    }
    let s = p.to_string().unwrap_or_default();
    CoTaskMemFree(Some(p.0 as _));
    s
}
pub(crate) fn from_wide(b: &[u16]) -> String {
    String::from_utf16_lossy(&b[..b.iter().position(|c| *c == 0).unwrap_or(b.len())])
}
