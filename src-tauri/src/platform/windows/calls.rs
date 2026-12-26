//! Voice chats, found through the records Windows keeps for its microphone
//! icon. They name the app and the start, never the channel or the people.
use super::{from_wide, mta, wide};
use crate::error::{AppError, Result};
use crate::platform::types::Call;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, FILETIME};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::System::Diagnostics::ToolHelp::*;
use windows::Win32::System::Registry::*;
use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

const ROOT: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone";
/// End of the registry key, program file, name to show.
const APPS: &[(&str, &str, &str)] = &[
    ("discord.exe", "discord.exe", "Discord"),
    ("discordptb.exe", "discordptb.exe", "Discord PTB"),
    ("discordcanary.exe", "discordcanary.exe", "Discord Canary"),
    ("robloxplayerbeta.exe", "robloxplayerbeta.exe", "Roblox"),
    ("msteams_8wekyb3d8bbwe", "ms-teams.exe", "Teams"),
    ("zoom.exe", "zoom.exe", "Zoom"),
    ("ts3client_win64.exe", "ts3client_win64.exe", "TeamSpeak"),
    ("teamspeak.exe", "teamspeak.exe", "TeamSpeak"),
    ("steam.exe", "steam.exe", "Steam"),
    ("chrome.exe", "chrome.exe", "Chrome"),
    ("msedge.exe", "msedge.exe", "Edge"),
    ("firefox.exe", "firefox.exe", "Firefox"),
    ("opera.exe", "opera.exe", "Opera"),
    ("brave.exe", "brave.exe", "Brave"),
];
/// Set while the microphone is off because of Vitrine, so it can be put back.
static MUTED: AtomicBool = AtomicBool::new(false);

/// Desktop programs are stored under their full path, with # in place of \.
fn known(key: &str) -> Option<(&'static str, &'static str, Option<String>)> {
    let file = key.rsplit('#').next()?.to_ascii_lowercase();
    let a = APPS.iter().find(|a| a.0 == file)?;
    Some((a.1, a.2, key.contains('#').then(|| key.replace('#', "\\"))))
}
/// Milliseconds since 1970, the way JavaScript counts.
fn unix_ms(filetime: u64) -> i64 {
    (filetime / 10_000) as i64 - 11_644_473_600_000
}
unsafe fn qword(k: HKEY, sub: &str, name: &str) -> Option<u64> {
    let (mut v, mut n) = (0u64, 8u32);
    RegGetValueW(k, PCWSTR(wide(sub).as_ptr()), PCWSTR(wide(name).as_ptr()), RRF_RT_REG_QWORD, None, Some(&mut v as *mut _ as _), Some(&mut n)).is_ok().then_some(v)
}
/// A crashed program stays marked as using the microphone forever, so one must
/// also be running that was already there when the microphone was opened.
unsafe fn running_since(file: &str, start: u64) -> bool {
    let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return false };
    let mut e = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    let mut found = false;
    let mut more = Process32FirstW(snap, &mut e).is_ok();
    while more && !found {
        if from_wide(&e.szExeFile).eq_ignore_ascii_case(file) {
            if let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, e.th32ProcessID) {
                let mut t = [FILETIME::default(); 4];
                let [a, b, c, d] = &mut t;
                if GetProcessTimes(p, a, b, c, d).is_ok() {
                    found = ((t[0].dwHighDateTime as u64) << 32 | t[0].dwLowDateTime as u64) <= start + 10_000_000;
                }
                let _ = CloseHandle(p);
            }
        }
        more = Process32NextW(snap, &mut e).is_ok();
    }
    let _ = CloseHandle(snap);
    found
}
unsafe fn find() -> Option<Call> {
    let mut best: Option<(u64, Call)> = None;
    for root in [ROOT.to_string(), format!("{ROOT}\\NonPackaged")] {
        let mut k = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(wide(&root).as_ptr()), None, KEY_READ, &mut k).is_err() {
            continue;
        }
        for i in 0.. {
            let mut buf = [0u16; 512];
            let mut n = buf.len() as u32;
            if RegEnumKeyExW(k, i, Some(PWSTR(buf.as_mut_ptr())), &mut n, None, None, None, None).is_err() {
                break;
            }
            let key = from_wide(&buf);
            let Some((file, name, path)) = known(&key) else { continue };
            let (Some(start), Some(0)) = (qword(k, &key, "LastUsedTimeStart"), qword(k, &key, "LastUsedTimeStop")) else { continue };
            if start > best.as_ref().map_or(0, |b| b.0) && running_since(file, start) {
                best = Some((start, Call { name: name.into(), file: file.into(), path, since: unix_ms(start), muted: false }));
            }
        }
        let _ = RegCloseKey(k);
    }
    best.map(|b| b.1)
}
unsafe fn microphone() -> Result<IAudioEndpointVolume> {
    let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
    let d = e.GetDefaultAudioEndpoint(eCapture, eCommunications).map_err(|_| AppError::new("No microphone is connected."))?;
    Ok(d.Activate(CLSCTX_ALL, None)?)
}
pub fn mute(on: bool) -> Result<()> {
    mta(move || unsafe {
        microphone()?.SetMute(on, std::ptr::null())?;
        MUTED.store(on, Relaxed);
        Ok(())
    })
}
/// Turns the microphone back on if Vitrine turned it off.
pub fn release() {
    if MUTED.load(Relaxed) {
        let _ = mute(false);
    }
}
pub fn current() -> Option<Call> {
    let mut call = mta(|| Ok(unsafe { find() })).ok().flatten();
    match &mut call {
        Some(c) => c.muted = mta(|| Ok(unsafe { microphone()?.GetMute()?.as_bool() })).unwrap_or(false),
        None => release(),
    }
    call
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_registry_names() {
        let (file, name, path) = known("C:#Users#me#AppData#Local#Discord#app-1.0.1#Discord.exe").unwrap();
        assert_eq!((file, name, path.as_deref()), ("discord.exe", "Discord", Some("C:\\Users\\me\\AppData\\Local\\Discord\\app-1.0.1\\Discord.exe")));
        assert_eq!(known("MSTeams_8wekyb3d8bbwe").unwrap().1, "Teams");
        assert!(known("C:#Windows#notepad.exe").is_none());
    }
    #[test]
    fn converts_windows_time() {
        assert_eq!(unix_ms(116_444_736_000_000_000), 0);
        assert_eq!(unix_ms(116_444_736_010_000_000), 1000);
    }
}