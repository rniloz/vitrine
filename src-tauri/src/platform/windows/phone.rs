//! A paired iPhone over Bluetooth: which one is connected and its battery.
//! Windows keeps the iPhone's notification and media services to itself.
use super::mta;
use crate::error::AppError;
use crate::platform::types::{Cap, Phone};
use windows::core::GUID;
use windows::Devices::Bluetooth::GenericAttributeProfile::{GattCommunicationStatus, GattDeviceService};
use windows::Devices::Bluetooth::{BluetoothCacheMode, BluetoothConnectionStatus, BluetoothLEDevice};
use windows::Devices::Enumeration::DeviceInformation;
use windows::Storage::Streams::DataReader;

const fn sig(short: u32) -> GUID {
    GUID::from_values(short, 0x0000, 0x1000, [0x80, 0x00, 0x00, 0x80, 0x5F, 0x9B, 0x34, 0xFB])
}
const DEVICE_INFO: GUID = sig(0x180A);
const MODEL: GUID = sig(0x2A24);
const BATTERY: GUID = sig(0x180F);
const LEVEL: GUID = sig(0x2A19);

fn read(d: &BluetoothLEDevice, service: GUID, value: GUID, mode: BluetoothCacheMode) -> Option<Vec<u8>> {
    let list = d.GetGattServicesForUuidWithCacheModeAsync(service, mode).ok()?.join().ok()?.Services().ok()?;
    let s: GattDeviceService = list.into_iter().next()?;
    let bytes = (|| {
        let c = s.GetCharacteristicsForUuidWithCacheModeAsync(value, mode).ok()?.join().ok()?.Characteristics().ok()?.into_iter().next()?;
        let r = c.ReadValueWithCacheModeAsync(mode).ok()?.join().ok()?;
        if r.Status().ok()? != GattCommunicationStatus::Success {
            return None;
        }
        let b = r.Value().ok()?;
        let mut out = vec![0u8; b.Length().ok()? as usize];
        DataReader::FromBuffer(&b).ok()?.ReadBytes(&mut out).ok()?;
        Some(out)
    })();
    let _ = s.Close();
    bytes
}
pub(super) fn battery(d: &BluetoothLEDevice) -> Option<u8> {
    read(d, BATTERY, LEVEL, BluetoothCacheMode::Uncached).and_then(|b| b.first().copied()).filter(|b| *b <= 100)
}
fn model(d: &BluetoothLEDevice) -> Option<String> {
    let bytes = [BluetoothCacheMode::Cached, BluetoothCacheMode::Uncached].into_iter().find_map(|m| read(d, DEVICE_INFO, MODEL, m))?;
    Some(String::from_utf8_lossy(&bytes).trim_matches(['\0', ' ']).to_string())
}
/// Only looks at phones that are connected already; it never wakes one up.
pub fn get() -> Cap<Phone> {
    mta(|| {
        let mut paired = false;
        let sel = BluetoothLEDevice::GetDeviceSelectorFromPairingState(true)?;
        for i in DeviceInformation::FindAllAsyncAqsFilter(&sel)?.join()? {
            let name = i.Name()?.to_string();
            let Ok(d) = BluetoothLEDevice::FromIdAsync(&i.Id()?).and_then(|o| o.join()) else { continue };
            let connected = d.ConnectionStatus()? == BluetoothConnectionStatus::Connected;
            let model = if connected { model(&d) } else { None };
            // The model is reliable; the name is whatever the owner chose.
            let found = model.as_ref().map_or(name.contains("iPhone"), |m| m.starts_with("iPhone"));
            paired |= found;
            if connected && found {
                let battery = battery(&d);
                let _ = d.Close();
                return Ok(Cap::ok(Phone { name, model, battery }));
            }
            let _ = d.Close();
        }
        Err(AppError::new(if paired { "Your iPhone is paired but not connected. Bring it closer and check that Bluetooth is on." } else { "No iPhone is paired with this PC yet." }))
    })
    .unwrap_or_else(|e| Cap::no(e.0))
}