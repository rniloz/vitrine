use serde::{Serialize, Serializer};

/// Error surfaced to the UI. The message is always safe to show to the user.
#[derive(Debug)]
pub struct AppError(pub String);

pub type Result<T> = std::result::Result<T, AppError>;

impl AppError {
    pub fn new(msg: impl Into<String>) -> Self {
        Self(msg.into())
    }
}
impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for AppError {}
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, s: S) -> std::result::Result<S::Ok, S::Error> {
        s.serialize_str(&self.0)
    }
}
macro_rules! from_err {
    ($($t:ty),* $(,)?) => { $(impl From<$t> for AppError { fn from(e: $t) -> Self { Self(e.to_string()) } })* };
}
from_err!(std::io::Error, rusqlite::Error, serde_json::Error, image::ImageError, zip::result::ZipError, tauri::Error);
#[cfg(windows)]
impl From<windows::core::Error> for AppError {
    fn from(e: windows::core::Error) -> Self {
        let m = e.message();
        Self(if m.is_empty() { format!("Windows error {:#010x}", e.code().0) } else { m.trim().to_string() })
    }
}
