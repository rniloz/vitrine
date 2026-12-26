//! Displays, brightness and battery.
use super::{from_wide, mta, wide};
use crate::error::{AppError, Result};
use crate::platform::types::{Battery, Brightness, Cap, Display};
use windows::core::{BOOL, BSTR, PCWSTR};
use windows::Win32::Devices::Display::*;
use windows::Win32::Foundation::{LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::Com::*;
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::System::Wmi::*;

unsafe extern "system" fn collect(m: HMONITOR, _: HDC, _: *mut RECT, l: LPARAM) -> BOOL {
    (*(l.0 as *mut Vec<HMONITOR>)).push(m);
    true.into()
}
pub fn list() -> Cap<Vec<Display>> {
    let mut v = vec![];
    unsafe {
        let mut mons: Vec<HMONITOR> = vec![];
        let _ = EnumDisplayMonitors(None, None, Some(collect), LPARAM(&mut mons as *mut _ as isize));
        for m in mons {
            let mut mi = MONITORINFOEXW::default();
            mi.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
            if !GetMonitorInfoW(m, &mut mi as *mut _ as _).as_bool() {
                continue;
            }
            let mut dm = DEVMODEW { dmSize: size_of::<DEVMODEW>() as u16, ..Default::default() };
            if !EnumDisplaySettingsW(PCWSTR(mi.szDevice.as_ptr()), ENUM_CURRENT_SETTINGS, &mut dm).as_bool() {
                continue;
            }
            let mut dd = DISPLAY_DEVICEW { cb: size_of::<DISPLAY_DEVICEW>() as u32, ..Default::default() };
            let named = EnumDisplayDevicesW(PCWSTR(mi.szDevice.as_ptr()), 0, &mut dd, 0).as_bool();
            v.push(Display {
                name: if named { from_wide(&dd.DeviceString) } else { from_wide(&mi.szDevice) },
                width: dm.dmPelsWidth,
                height: dm.dmPelsHeight,
                hz: dm.dmDisplayFrequency,
                primary: mi.monitorInfo.dwFlags & 1 != 0,
            });
        }
    }
    if v.is_empty() { Cap::no("Windows reported no displays.") } else { Cap::ok(v) }
}

unsafe fn with_monitor<T>(f: impl Fn(windows::Win32::Foundation::HANDLE) -> Option<T>) -> Option<T> {
    let hm = MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY);
    let mut n = 0;
    GetNumberOfPhysicalMonitorsFromHMONITOR(hm, &mut n).ok()?;
    let mut mons = vec![PHYSICAL_MONITOR::default(); n as usize];
    GetPhysicalMonitorsFromHMONITOR(hm, &mut mons).ok()?;
    let r = mons.iter().find_map(|m| f(m.hPhysicalMonitor));
    let _ = DestroyPhysicalMonitors(&mons);
    r
}
unsafe fn ddc_get() -> Option<f32> {
    with_monitor(|h| {
        let (mut lo, mut cur, mut hi) = (0, 0, 0);
        (GetMonitorBrightness(h, &mut lo, &mut cur, &mut hi) != 0 && hi > lo).then(|| (cur.saturating_sub(lo)) as f32 / (hi - lo) as f32)
    })
}
unsafe fn ddc_set(v: f32) -> Option<()> {
    with_monitor(|h| {
        let (mut lo, mut cur, mut hi) = (0, 0, 0);
        if GetMonitorBrightness(h, &mut lo, &mut cur, &mut hi) == 0 || hi <= lo {
            return None;
        }
        (SetMonitorBrightness(h, lo + ((hi - lo) as f32 * v).round() as u32) != 0).then_some(())
    })
}

unsafe fn wmi() -> windows::core::Result<IWbemServices> {
    let l: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)?;
    let s = l.ConnectServer(&BSTR::from("ROOT\\WMI"), &BSTR::new(), &BSTR::new(), &BSTR::new(), 0, &BSTR::new(), None)?;
    CoSetProxyBlanket(&s, 10, 0, None, RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE, None, EOAC_NONE)?;
    Ok(s)
}
unsafe fn first(s: &IWbemServices, q: &str) -> Option<IWbemClassObject> {
    let e = s.ExecQuery(&BSTR::from("WQL"), &BSTR::from(q), WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY, None).ok()?;
    let mut row = [None];
    let mut n = 0;
    let _ = e.Next(4000, &mut row, &mut n);
    row[0].take()
}
unsafe fn prop(o: &IWbemClassObject, name: &str) -> Option<VARIANT> {
    let mut v = VARIANT::default();
    o.Get(PCWSTR(wide(name).as_ptr()), 0, &mut v, None, None).ok()?;
    Some(v)
}
unsafe fn wmi_get() -> Option<f32> {
    let o = first(&wmi().ok()?, "SELECT CurrentBrightness FROM WmiMonitorBrightness WHERE Active=TRUE")?;
    let v = prop(&o, "CurrentBrightness")?;
    v.to_string().parse::<f32>().ok().map(|b| b / 100.0)
}
unsafe fn wmi_set(level: f32) -> Option<()> {
    let s = wmi().ok()?;
    let o = first(&s, "SELECT * FROM WmiMonitorBrightnessMethods WHERE Active=TRUE")?;
    let path = BSTR::try_from(&prop(&o, "__PATH")?).ok()?;
    let mut class = None;
    s.GetObject(&BSTR::from("WmiMonitorBrightnessMethods"), WBEM_GENERIC_FLAG_TYPE(0), None, Some(&mut class), None).ok()?;
    let mut sig = None;
    let mut unused = None;
    class?.GetMethod(PCWSTR(wide("WmiSetBrightness").as_ptr()), 0, &mut sig, &mut unused).ok()?;
    let args = sig?.SpawnInstance(0).ok()?;
    args.Put(PCWSTR(wide("Timeout").as_ptr()), 0, &VARIANT::from(0i32), 0).ok()?;
    args.Put(PCWSTR(wide("Brightness").as_ptr()), 0, &VARIANT::from((level * 100.0).round() as i32), 0).ok()?;
    s.ExecMethod(&path, &BSTR::from("WmiSetBrightness"), WBEM_GENERIC_FLAG_TYPE(0), None, &args, None, None).ok()
}

/// Set once a monitor acknowledged a brightness command without acting on it.
static IGNORED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
const LOCKED: &str = "Your monitor ignores brightness commands. HDR or its picture mode may be controlling brightness.";
const NO_BRIGHTNESS: &str = "This display doesn't accept brightness commands. Turn on DDC/CI in the monitor's own menu if it has it.";
pub fn brightness() -> Cap<Brightness> {
    mta(|| unsafe {
        if IGNORED.load(std::sync::atomic::Ordering::Relaxed) {
            return Ok(Cap::no(LOCKED));
        }
        if let Some(l) = wmi_get() {
            return Ok(Cap::ok(Brightness { level: l, method: "Built-in panel".into() }));
        }
        Ok(ddc_get().map(|l| Cap::ok(Brightness { level: l, method: "Monitor (DDC/CI)".into() })).unwrap_or_else(|| Cap::no(NO_BRIGHTNESS)))
    })
    .unwrap_or_else(|e| Cap::no(e.0))
}
pub fn set_brightness(level: f32) -> Result<()> {
    let l = level.clamp(0.0, 1.0);
    mta(move || unsafe {
        if wmi_get().is_some() {
            return wmi_set(l).ok_or_else(|| AppError::new(NO_BRIGHTNESS));
        }
        let before = ddc_get();
        ddc_set(l).ok_or_else(|| AppError::new(NO_BRIGHTNESS))?;
        // Some monitors answer "OK" and do nothing, so read the value back.
        if before.is_some_and(|b| (b - l).abs() > 0.03) {
            for wait in [80, 250, 500] {
                std::thread::sleep(std::time::Duration::from_millis(wait));
                if ddc_get().zip(before).is_some_and(|(now, b)| (now - b).abs() > 0.004) {
                    return Ok(());
                }
            }
            IGNORED.store(true, std::sync::atomic::Ordering::Relaxed);
            return Err(AppError::new(LOCKED));
        }
        Ok(())
    })
}

pub fn battery() -> Cap<Battery> {
    let mut s = SYSTEM_POWER_STATUS::default();
    if unsafe { GetSystemPowerStatus(&mut s) }.is_err() {
        return Cap::no("Windows didn't return power information.");
    }
    if s.BatteryFlag & 128 != 0 || s.BatteryFlag == 255 || s.BatteryLifePercent > 100 {
        return Cap::no("This PC has no battery.");
    }
    Cap::ok(Battery { percent: s.BatteryLifePercent, charging: s.ACLineStatus == 1, minutes: (s.BatteryLifeTime != u32::MAX).then_some(s.BatteryLifeTime / 60) })
}
