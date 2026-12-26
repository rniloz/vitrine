//! Wi-Fi and Bluetooth: radio switches through Windows.Devices.Radios, link
//! details through WLAN and device enumeration.
use super::mta;
use crate::error::{AppError, Result};
use crate::platform::types::{Bluetooth, Cap, Wifi};
use windows::Devices::Bluetooth::{BluetoothConnectionStatus, BluetoothDevice, BluetoothLEDevice};
use windows::Devices::Enumeration::DeviceInformation;
use windows::Devices::Radios::{Radio, RadioAccessStatus, RadioKind, RadioState};
use windows::Win32::Foundation::{ERROR_ACCESS_DENIED, HANDLE};
use windows::Win32::NetworkManagement::WiFi::*;

fn radio(kind: RadioKind) -> Result<Option<Radio>> {
    if Radio::RequestAccessAsync()?.join()? != RadioAccessStatus::Allowed {
        return Err(AppError::new("Windows denied access to radios. Check Settings > Privacy & security > Radios."));
    }
    for r in Radio::GetRadiosAsync()?.join()? {
        if r.Kind()? == kind {
            return Ok(Some(r));
        }
    }
    Ok(None)
}

unsafe fn link() -> (Option<String>, Option<u32>, Option<String>) {
    let (mut h, mut ver) = (HANDLE::default(), 0u32);
    if WlanOpenHandle(2, None, &mut ver, &mut h) != 0 {
        return (None, None, Some("The WLAN service isn't running.".into()));
    }
    let mut out = (None, None, None);
    let mut list = std::ptr::null_mut();
    if WlanEnumInterfaces(h, None, &mut list) == 0 && !list.is_null() {
        let n = (*list).dwNumberOfItems as usize;
        for i in std::slice::from_raw_parts((*list).InterfaceInfo.as_ptr(), n) {
            if i.isState != wlan_interface_state_connected {
                continue;
            }
            let (mut size, mut data) = (0u32, std::ptr::null_mut());
            match WlanQueryInterface(h, &i.InterfaceGuid, wlan_intf_opcode_current_connection, None, &mut size, &mut data, None) {
                0 => {
                    let a = &(*(data as *const WLAN_CONNECTION_ATTRIBUTES)).wlanAssociationAttributes;
                    let len = (a.dot11Ssid.uSSIDLength as usize).min(32);
                    out.0 = Some(String::from_utf8_lossy(&a.dot11Ssid.ucSSID[..len]).into_owned());
                    out.1 = Some(a.wlanSignalQuality);
                    WlanFreeMemory(data);
                }
                e if e == ERROR_ACCESS_DENIED.0 => {
                    out.2 = Some("Connected. Windows hides the network name until Location access is on for desktop apps.".into());
                }
                _ => {}
            }
        }
        WlanFreeMemory(list as _);
    }
    WlanCloseHandle(h, None);
    out
}

pub fn wifi() -> Cap<Wifi> {
    mta(|| {
        let Some(r) = radio(RadioKind::WiFi)? else { return Ok(Cap::no("This PC has no Wi-Fi adapter.")) };
        let on = r.State()? == RadioState::On;
        let (ssid, signal, note) = if on { unsafe { link() } } else { (None, None, None) };
        Ok(Cap::ok(Wifi { on, ssid, signal, note }))
    })
    .unwrap_or_else(|e| Cap::no(e.0))
}
pub fn bluetooth() -> Cap<Bluetooth> {
    mta(|| {
        let Some(r) = radio(RadioKind::Bluetooth)? else { return Ok(Cap::no("This PC has no Bluetooth adapter.")) };
        let on = r.State()? == RadioState::On;
        let mut devices: Vec<String> = vec![];
        if on {
            let sel = [
                BluetoothDevice::GetDeviceSelectorFromConnectionStatus(BluetoothConnectionStatus::Connected),
                BluetoothLEDevice::GetDeviceSelectorFromConnectionStatus(BluetoothConnectionStatus::Connected),
            ];
            for s in sel.into_iter().flatten() {
                for d in DeviceInformation::FindAllAsyncAqsFilter(&s).and_then(|o| o.join()).into_iter().flatten() {
                    let n = d.Name()?.to_string();
                    if !n.is_empty() && !devices.contains(&n) {
                        devices.push(n);
                    }
                }
            }
        }
        Ok(Cap::ok(Bluetooth { on, devices }))
    })
    .unwrap_or_else(|e| Cap::no(e.0))
}
pub fn set(kind: &str, on: bool) -> Result<()> {
    let kind = match kind {
        "wifi" => RadioKind::WiFi,
        "bluetooth" => RadioKind::Bluetooth,
        _ => return Err(AppError::new("Unknown radio.")),
    };
    mta(move || {
        let r = radio(kind)?.ok_or_else(|| AppError::new("This PC doesn't have that adapter."))?;
        match r.SetStateAsync(if on { RadioState::On } else { RadioState::Off })?.join()? {
            RadioAccessStatus::Allowed => Ok(()),
            _ => Err(AppError::new("Windows didn't allow the change. The adapter may be turned off by policy or a hardware switch.")),
        }
    })
}
