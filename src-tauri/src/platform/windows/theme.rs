//! Windows light/dark preference.
use super::wide;
use crate::error::{AppError, Result};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{LPARAM, WPARAM};
use windows::Win32::System::Registry::*;
use windows::Win32::UI::WindowsAndMessaging::*;

const KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize";

pub fn is_dark() -> bool {
    let (mut v, mut n) = (1u32, 4u32);
    unsafe {
        let _ = RegGetValueW(HKEY_CURRENT_USER, PCWSTR(wide(KEY).as_ptr()), PCWSTR(wide("AppsUseLightTheme").as_ptr()), RRF_RT_REG_DWORD, None, Some(&mut v as *mut _ as _), Some(&mut n));
    }
    v == 0
}
pub fn set_dark(dark: bool) -> Result<()> {
    let v = (!dark as u32).to_le_bytes();
    unsafe {
        let mut k = HKEY::default();
        let r = RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(wide(KEY).as_ptr()), None, KEY_SET_VALUE, &mut k);
        if r.is_err() {
            return Err(AppError::new("Windows didn't allow changing its theme."));
        }
        let a = RegSetValueExW(k, PCWSTR(wide("AppsUseLightTheme").as_ptr()), None, REG_DWORD, Some(&v));
        let b = RegSetValueExW(k, PCWSTR(wide("SystemUsesLightTheme").as_ptr()), None, REG_DWORD, Some(&v));
        let _ = RegCloseKey(k);
        if a.is_err() || b.is_err() {
            return Err(AppError::new("Windows didn't allow changing its theme."));
        }
        let name = wide("ImmersiveColorSet");
        SendMessageTimeoutW(HWND_BROADCAST, WM_SETTINGCHANGE, WPARAM(0), LPARAM(name.as_ptr() as isize), SMTO_ABORTIFHUNG, 200, None);
    }
    Ok(())
}
/// Animation preference from Accessibility > Visual effects.
pub fn animations_enabled() -> bool {
    let mut on = windows::core::BOOL(1);
    unsafe {
        let _ = SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, Some(&mut on as *mut _ as _), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0));
    }
    on.as_bool()
}
