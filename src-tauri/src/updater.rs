//! Replaces the running program with a newer release. Only the program file is
//! downloaded, only from Vitrine's own releases, and only after its SHA-256
//! matches the one GitHub lists. The old file is kept until the new one runs.
use crate::error::{AppError, Result};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::time::Duration;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

const API: &str = "https://api.github.com/repos/rniloz/vitrine/releases/tags/";
const DOWNLOADS: &str = "https://github.com/rniloz/vitrine/releases/download/";
const PROGRAM: &str = "vitrine.exe";
const LIMIT: u64 = 200 << 20;
pub const AFTER_UPDATE: &str = "--after-update";

#[derive(Deserialize)]
struct Release {
    assets: Vec<Asset>,
}
#[derive(Deserialize)]
struct Asset {
    name: String,
    size: u64,
    digest: Option<String>,
    browser_download_url: String,
}

/// Where releases come from. Tests may point a debug build at this PC.
fn source() -> (String, String, bool) {
    #[cfg(debug_assertions)]
    if let Ok(base) = std::env::var("VITRINE_UPDATE_SOURCE") {
        if base.starts_with("http://127.0.0.1:") {
            return (format!("{base}/tags/"), format!("{base}/download/"), false);
        }
    }
    (API.into(), DOWNLOADS.into(), true)
}
fn version(v: &str) -> Option<[u32; 3]> {
    let mut it = v.split('.').map(|n| if n.bytes().all(|b| b.is_ascii_digit()) { n.parse().ok() } else { None });
    let out = [it.next()??, it.next()??, it.next()??];
    it.next().is_none().then_some(out)
}
fn offline(e: ureq::Error) -> AppError {
    AppError::new(match e {
        ureq::Error::StatusCode(403 | 429) => "GitHub is limiting requests right now. Try again in an hour.".into(),
        ureq::Error::StatusCode(c) => format!("GitHub answered with an error ({c})."),
        _ => "The update couldn't be downloaded. Check your connection and try again.".to_string(),
    })
}
/// Picks the update file and its expected checksum.
fn pick(r: &Release, v: &str, downloads: &str) -> Result<(String, u64, String)> {
    let name = format!("Vitrine_{v}_x64-update.zip");
    let a = r.assets.iter().find(|a| a.name == name).ok_or_else(|| AppError::new("This version can't be installed from here. Get it from its release page."))?;
    let sha = a.digest.as_deref().and_then(|d| d.strip_prefix("sha256:")).filter(|d| d.len() == 64);
    match sha {
        Some(sha) if a.browser_download_url == format!("{downloads}v{v}/{name}") && a.size <= LIMIT => Ok((a.browser_download_url.clone(), a.size, sha.to_ascii_lowercase())),
        _ => Err(AppError::new("The update couldn't be verified, so nothing was installed.")),
    }
}
/// Checks the download and takes the program out of it.
fn unpack(zip: &[u8], sha: &str) -> Result<Vec<u8>> {
    let got: String = Sha256::digest(zip).iter().map(|b| format!("{b:02x}")).collect();
    if got != sha {
        return Err(AppError::new("The download was damaged, so nothing was installed. Try again."));
    }
    let mut z = zip::ZipArchive::new(Cursor::new(zip))?;
    let mut exe = Vec::new();
    z.by_name(PROGRAM)?.take(LIMIT).read_to_end(&mut exe)?;
    if !exe.starts_with(b"MZ") {
        return Err(AppError::new("The update doesn't contain Vitrine, so nothing was installed."));
    }
    Ok(exe)
}
fn beside(exe: &Path, ext: &str) -> PathBuf {
    exe.with_extension(ext)
}
/// Windows lets a running program be renamed, though not overwritten.
fn swap(exe: &Path, new: &[u8]) -> Result<()> {
    let (fresh, old) = (beside(exe, "new.exe"), beside(exe, "old.exe"));
    let blocked = |e: std::io::Error| AppError::new(format!("Vitrine's folder can't be changed, so nothing was installed. {e}"));
    if old.exists() {
        std::fs::remove_file(&old).map_err(blocked)?;
    }
    if let Err(e) = std::fs::write(&fresh, new).and_then(|_| std::fs::rename(exe, &old)) {
        let _ = std::fs::remove_file(&fresh);
        return Err(blocked(e));
    }
    if let Err(e) = std::fs::rename(&fresh, exe) {
        let _ = std::fs::rename(&old, exe);
        let _ = std::fs::remove_file(&fresh);
        return Err(blocked(e));
    }
    Ok(())
}
/// Downloads and installs version `v`. The caller restarts afterwards.
pub fn install(v: &str, current: &str, progress: impl Fn(u8)) -> Result<()> {
    match (version(v), version(current)) {
        (Some(a), Some(b)) if a > b => {}
        _ => return Err(AppError::new("You already have this version or a newer one.")),
    }
    let (api, downloads, https) = source();
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(https)
        .user_agent("Vitrine")
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_global(Some(Duration::from_secs(900)))
        .tls_config(TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build())
        .build()
        .into();
    let text = agent.get(format!("{api}v{v}")).header("Accept", "application/vnd.github+json").call().map_err(offline)?.body_mut().read_to_string().map_err(offline)?;
    let (url, size, sha) = pick(&serde_json::from_str(&text)?, v, &downloads)?;
    let mut body = agent.get(url).call().map_err(offline)?.into_body().into_with_config().limit(LIMIT).reader();
    let (mut zip, mut buf, mut last) = (Vec::with_capacity(size as usize), vec![0u8; 64 << 10], 0);
    loop {
        let n = body.read(&mut buf).map_err(|_| AppError::new("The download was interrupted. Check your connection and try again."))?;
        if n == 0 {
            break;
        }
        zip.extend_from_slice(&buf[..n]);
        let pct = (zip.len() as u64 * 100 / size.max(1)).min(100) as u8;
        if pct != last {
            last = pct;
            progress(pct);
        }
    }
    swap(&std::env::current_exe()?, &unpack(&zip, &sha)?)
}
/// Starts the freshly installed program, which waits for this one to end.
pub fn relaunch() -> Result<()> {
    std::process::Command::new(std::env::current_exe()?).arg(AFTER_UPDATE).spawn()?;
    Ok(())
}
/// Removes the previous program file. It can only be deleted once every process
/// using it has ended, taskbar guard included, so success means it's safe to start.
pub fn clean_up(wait: bool) {
    let Ok(exe) = std::env::current_exe() else { return };
    let old = beside(&exe, "old.exe");
    for _ in 0..if wait { 150 } else { 1 } {
        if !old.exists() || std::fs::remove_file(&old).is_ok() {
            return;
        }
        if wait {
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}
/// Keeps the version in Windows' list of installed apps right.
#[cfg(windows)]
pub fn record_version(key: &str, exe: &Path, version: &str) {
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::*;
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (key, place, name, value) = (wide(key), wide("InstallLocation"), wide("DisplayVersion"), wide(version));
    let mut buf = [0u16; 1024];
    let mut n = size_of_val(&buf) as u32;
    unsafe {
        if RegGetValueW(HKEY_CURRENT_USER, PCWSTR(key.as_ptr()), PCWSTR(place.as_ptr()), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as _), Some(&mut n)).is_err() {
            return;
        }
        let place = String::from_utf16_lossy(&buf[..(n as usize / 2).saturating_sub(1)]);
        // Only the installed copy may speak for itself, not a build in another folder.
        if !exe.parent().is_some_and(|d| d.to_string_lossy().eq_ignore_ascii_case(place.trim_matches('"').trim_end_matches('\\'))) {
            return;
        }
        let mut k = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(key.as_ptr()), None, KEY_SET_VALUE, &mut k).is_ok() {
            let bytes: Vec<u8> = value.iter().flat_map(|c| c.to_le_bytes()).collect();
            let _ = RegSetValueExW(k, PCWSTR(name.as_ptr()), None, REG_SZ, Some(&bytes));
            let _ = RegCloseKey(k);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn zipped(name: &str, data: &[u8]) -> (Vec<u8>, String) {
        let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
        z.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(data).unwrap();
        let b = z.finish().unwrap().into_inner();
        let sha = Sha256::digest(&b).iter().map(|b| format!("{b:02x}")).collect();
        (b, sha)
    }
    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("vitrine-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    #[test]
    fn refuses_versions_that_are_not_newer() {
        for v in ["1.3.0", "1.2.9", "1.3", "1.3.1.1", "1.3.x", "1.3.+1", "../1.4.0", ""] {
            assert!(install(v, "1.3.0", |_| {}).is_err(), "{v}");
        }
        assert!(version("1.10.0") > version("1.9.9"));
    }
    #[test]
    fn takes_only_our_own_verified_file() {
        let rel = |url: &str, digest: Option<String>| Release { assets: vec![Asset { name: "Vitrine_1.4.0_x64-update.zip".into(), size: 5, digest, browser_download_url: url.into() }] };
        let good = format!("{DOWNLOADS}v1.4.0/Vitrine_1.4.0_x64-update.zip");
        let sha = Some(format!("sha256:{}", "a".repeat(64)));
        assert!(pick(&rel(&good, sha.clone()), "1.4.0", DOWNLOADS).is_ok());
        assert!(pick(&rel(&good, None), "1.4.0", DOWNLOADS).is_err());
        assert!(pick(&rel("https://evil.example/Vitrine_1.4.0_x64-update.zip", sha.clone()), "1.4.0", DOWNLOADS).is_err());
        assert!(pick(&rel(&good, sha), "1.5.0", DOWNLOADS).is_err());
    }
    #[test]
    fn rejects_damaged_or_wrong_downloads() {
        let (z, sha) = zipped(PROGRAM, b"MZprogram");
        assert_eq!(unpack(&z, &sha).unwrap(), b"MZprogram");
        assert!(unpack(&z, &"0".repeat(64)).is_err());
        let (z, sha) = zipped("other.exe", b"MZprogram");
        assert!(unpack(&z, &sha).is_err());
        let (z, sha) = zipped(PROGRAM, b"text");
        assert!(unpack(&z, &sha).is_err());
    }
    #[test]
    fn swaps_and_keeps_the_old_file() {
        let d = temp("swap");
        let exe = d.join(PROGRAM);
        std::fs::write(&exe, "one").unwrap();
        swap(&exe, b"two").unwrap();
        swap(&exe, b"three").unwrap();
        assert_eq!(std::fs::read(&exe).unwrap(), b"three");
        assert_eq!(std::fs::read(beside(&exe, "old.exe")).unwrap(), b"two");
        assert!(!beside(&exe, "new.exe").exists());
        std::fs::remove_dir_all(d).unwrap();
    }
    #[cfg(windows)]
    #[test]
    fn records_the_version_only_for_the_installed_copy() {
        let key = format!("Software\\VitrineTest{}", std::process::id());
        let reg = |a: &[&str]| std::process::Command::new("reg").args(a).output().unwrap();
        let full = format!("HKCU\\{key}");
        reg(&["add", &full, "/v", "InstallLocation", "/d", "\"C:\\Apps\\Vitrine\"", "/f"]);
        reg(&["add", &full, "/v", "DisplayVersion", "/d", "1.0.0", "/f"]);
        let shown = || String::from_utf8_lossy(&reg(&["query", &full, "/v", "DisplayVersion"]).stdout).to_string();
        record_version(&key, Path::new("C:\\Elsewhere\\vitrine.exe"), "2.0.0");
        let other = shown();
        record_version(&key, Path::new("C:\\Apps\\Vitrine\\vitrine.exe"), "2.0.0");
        let own = shown();
        reg(&["delete", &full, "/f"]);
        assert!(other.contains("1.0.0"), "{other}");
        assert!(own.contains("2.0.0"), "{own}");
    }
}