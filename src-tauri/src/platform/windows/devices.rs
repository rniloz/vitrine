//! Battery of connected Bluetooth devices. Most report it to Windows; AirPods
//! and Beats only broadcast it, in steps of ten percent.
use super::{mta, phone};
use crate::error::Result;
use crate::platform::types::DeviceBattery;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use windows::core::{Interface, GUID, HSTRING};
use windows::Devices::Bluetooth::Advertisement::*;
use windows::Devices::Bluetooth::{BluetoothConnectionStatus, BluetoothDevice, BluetoothLEDevice};
use windows::Devices::Enumeration::{DeviceInformation, DeviceInformationKind};
use windows::Foundation::{IReference, TypedEventHandler};
use windows::Storage::Streams::DataReader;
use windows_collections::IIterable;

/// Where Windows keeps the level that hands-free devices report.
const REPORTED: &str = "{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2";
const CONTAINER: &str = "System.Devices.Aep.ContainerId";
const APPLE: u16 = 0x004C;

fn names(p: &[&str]) -> IIterable<HSTRING> {
    p.iter().map(|s| HSTRING::from(*s)).collect::<Vec<_>>().into()
}
/// Lower of the two earbuds from Apple's pairing broadcast.
fn airpods(d: &[u8]) -> Option<u8> {
    if d.len() < 8 || d[0] != 0x07 || d[2] != 0x01 {
        return None;
    }
    // 0 to 10 are tenths; anything else means that bud isn't there.
    [d[6] >> 4, d[6] & 15].into_iter().filter(|n| *n <= 10).min().map(|n| (n * 10 + 5).min(100))
}
/// Listens for a moment and trusts the closest pair.
fn listen() -> Result<Option<u8>> {
    let best = Arc::new(Mutex::new(None::<(i16, u8)>));
    let w = BluetoothLEAdvertisementWatcher::new()?;
    w.SetScanningMode(BluetoothLEScanningMode::Active)?;
    let seen = best.clone();
    w.Received(&TypedEventHandler::new(move |_, e: windows::core::Ref<BluetoothLEAdvertisementReceivedEventArgs>| {
        let Some(e) = e.as_ref() else { return Ok(()) };
        let near = e.RawSignalStrengthInDBm()?;
        for m in e.Advertisement()?.ManufacturerData()? {
            if m.CompanyId()? != APPLE || near < -70 {
                continue;
            }
            let b = m.Data()?;
            let mut v = vec![0u8; b.Length()? as usize];
            DataReader::FromBuffer(&b)?.ReadBytes(&mut v)?;
            if let (Some(level), Ok(mut s)) = (airpods(&v), seen.lock()) {
                if s.is_none_or(|(n, _)| near >= n) {
                    *s = Some((near, level));
                }
            }
        }
        Ok(())
    }))?;
    w.Start()?;
    std::thread::sleep(Duration::from_millis(2500));
    let _ = w.Stop();
    let r = best.lock().ok().and_then(|b| b.map(|b| b.1));
    Ok(r)
}
fn reported(d: &DeviceInformation) -> Result<Option<u8>> {
    let id: GUID = d.Properties()?.Lookup(&HSTRING::from(CONTAINER))?.cast::<IReference<GUID>>()?.Value()?;
    let aqs = HSTRING::from(format!("System.Devices.ContainerId:=\"{{{id:?}}}\""));
    for n in DeviceInformation::FindAllAsyncWithKindAqsFilterAndAdditionalProperties(&aqs, &names(&[REPORTED]), DeviceInformationKind::Device)?.join()? {
        if let Ok(v) = n.Properties()?.Lookup(&HSTRING::from(REPORTED)).and_then(|v| v.cast::<IReference<u8>>()).and_then(|v| v.Value()) {
            return Ok(Some(v.min(100)));
        }
    }
    Ok(None)
}
/// Every connected device whose battery can be found.
pub fn batteries() -> Vec<DeviceBattery> {
    mta(|| {
        let mut out: Vec<DeviceBattery> = vec![];
        let sel = BluetoothLEDevice::GetDeviceSelectorFromConnectionStatus(BluetoothConnectionStatus::Connected)?;
        for i in DeviceInformation::FindAllAsyncAqsFilter(&sel)?.join()? {
            let Ok(d) = BluetoothLEDevice::FromIdAsync(&i.Id()?).and_then(|o| o.join()) else { continue };
            if let Some(battery) = phone::battery(&d) {
                out.push(DeviceBattery { name: i.Name()?.to_string(), battery });
            }
            let _ = d.Close();
        }
        let sel = BluetoothDevice::GetDeviceSelectorFromConnectionStatus(BluetoothConnectionStatus::Connected)?;
        for i in DeviceInformation::FindAllAsyncAqsFilterAndAdditionalProperties(&sel, &names(&[CONTAINER]))?.join()? {
            let name = i.Name()?.to_string();
            if out.iter().any(|d| d.name == name) {
                continue;
            }
            let apple = name.contains("AirPods") || name.contains("Beats") || name.contains("Powerbeats");
            let found = reported(&i).ok().flatten().or_else(|| if apple { listen().ok().flatten() } else { None });
            if let Some(battery) = found {
                out.push(DeviceBattery { name, battery });
            }
        }
        Ok(out)
    })
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_the_lower_earbud() {
        let msg = |b: u8| [0x07, 0x19, 0x01, 0x0E, 0x20, 0x2B, b, 0x8F, 0, 0];
        assert_eq!(airpods(&msg(0x97)), Some(75));
        assert_eq!(airpods(&msg(0xAA)), Some(100));
        assert_eq!(airpods(&msg(0xF4)), Some(45), "one bud in the case");
        assert_eq!(airpods(&msg(0xFF)), None);
        assert_eq!(airpods(&[0x10, 0x05, 0x01]), None);
    }
}