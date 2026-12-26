use super::mta;
use crate::error::{AppError, Result};
use crate::platform::types::{Cap, Volume};
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL, STGM_READ};

unsafe fn endpoint() -> Result<(IAudioEndpointVolume, IMMDevice)> {
    let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let d = e.GetDefaultAudioEndpoint(eRender, eMultimedia).map_err(|_| AppError::new("No audio output device is connected."))?;
    Ok((d.Activate(CLSCTX_ALL, None)?, d))
}
pub fn get() -> Cap<Volume> {
    mta(|| unsafe {
        let (v, d) = endpoint()?;
        let device = d.OpenPropertyStore(STGM_READ).and_then(|s| s.GetValue(&PKEY_Device_FriendlyName)).map(|p| p.to_string()).unwrap_or_default();
        Ok(Volume { level: v.GetMasterVolumeLevelScalar()?, muted: v.GetMute()?.as_bool(), device })
    })
    .map(Cap::ok)
    .unwrap_or_else(|e| Cap::no(e.0))
}
pub fn set(level: Option<f32>, muted: Option<bool>) -> Result<()> {
    mta(move || unsafe {
        let (v, _) = endpoint()?;
        if let Some(l) = level {
            v.SetMasterVolumeLevelScalar(l.clamp(0.0, 1.0), std::ptr::null())?;
        }
        if let Some(m) = muted {
            v.SetMute(m, std::ptr::null())?;
        }
        Ok(())
    })
}

/// Tells the UI when anything changes the volume: keys, other apps, headsets.
pub fn watch(app: tauri::AppHandle) {
    use tauri::Emitter;
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
    std::thread::spawn(move || unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let mut last: Option<(f32, bool)> = None;
        let (mut dev, mut n) = (None, 0u32);
        loop {
            std::thread::sleep(std::time::Duration::from_millis(120));
            // Look up the default device again now and then; it can change.
            if n.is_multiple_of(16) || dev.is_none() {
                dev = endpoint().ok().map(|(v, _)| v);
            }
            n = n.wrapping_add(1);
            let Some(v) = &dev else { continue };
            let (Ok(level), Ok(muted)) = (v.GetMasterVolumeLevelScalar(), v.GetMute()) else {
                dev = None;
                continue;
            };
            let now = (level, muted.as_bool());
            if last.is_some_and(|l| (l.0 - now.0).abs() > 0.004 || l.1 != now.1) {
                let _ = app.emit_to("overlay", "volume", serde_json::json!({ "level": now.0, "muted": now.1 }));
            }
            last = Some(now);
        }
    });
}
