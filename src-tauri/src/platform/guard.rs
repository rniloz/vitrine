//! Validation applied to everything that is about to be opened or launched.
use crate::error::{AppError, Result};
use std::path::{Component, Path};

/// File types that may be imported as launchable applications.
pub const LAUNCHABLE: &[&str] = &["exe", "lnk", "url", "appref-ms", "msc"];
/// URI schemes custom commands and search may open.
const SCHEMES: &[&str] = &["http", "https", "mailto", "ms-settings", "ms-screenclip", "ms-availablenetworks", "steam", "spotify", "discord"];

pub enum Target {
    Path,
    Uri,
}
pub fn existing_path(p: &str) -> Result<&Path> {
    let path = Path::new(p);
    if p.len() > 1024 || p.chars().any(|c| c.is_control() || c == '"') || !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(AppError::new("That path isn't valid."));
    }
    if !path.exists() {
        return Err(AppError::new(format!("\"{}\" no longer exists.", path.file_name().and_then(|n| n.to_str()).unwrap_or(p))));
    }
    Ok(path)
}
pub fn launchable(p: &str) -> Result<&Path> {
    let path = existing_path(p)?;
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if !path.is_file() || !LAUNCHABLE.contains(&ext.as_str()) {
        return Err(AppError::new("Only programs and shortcuts (.exe, .lnk, .url, .appref-ms, .msc) can be added as apps."));
    }
    Ok(path)
}
pub fn target(t: &str) -> Result<Target> {
    if t.len() > 2048 || t.chars().any(|c| c.is_control() || c == '"') {
        return Err(AppError::new("That target isn't valid."));
    }
    if let Some((scheme, _)) = t.split_once(':') {
        if scheme.len() > 1 {
            return if SCHEMES.contains(&scheme.to_ascii_lowercase().as_str()) {
                Ok(Target::Uri)
            } else {
                Err(AppError::new(format!("\"{scheme}:\" links aren't on the allowed list.")))
            };
        }
    }
    existing_path(t).map(|_| Target::Path)
}
pub fn args(a: &str) -> Result<()> {
    if a.len() > 2048 || a.chars().any(|c| c.is_control()) {
        return Err(AppError::new("Those arguments aren't valid."));
    }
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn blocks_unsafe_targets() {
        for bad in ["javascript:alert(1)", "file:///c:/x", "relative.exe", "C:\\Windows\\..\\x.exe", "C:\\nope\\missing.exe", "\"C:\\a\"", "shell:startup", "vbscript:x"] {
            assert!(target(bad).is_err(), "{bad}");
        }
        assert!(target("https://example.com").is_ok());
        assert!(target("ms-settings:display").is_ok());
        assert!(target("C:\\Windows").is_ok());
    }
    #[test]
    fn launchable_needs_a_real_program() {
        assert!(launchable("C:\\Windows\\explorer.exe").is_ok());
        assert!(launchable("C:\\Windows").is_err());
        assert!(launchable("C:\\Windows\\win.ini").is_err());
    }
}
