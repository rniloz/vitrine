//! Platform-neutral data the UI consumes.
use serde::{Deserialize, Serialize};

/// Shares between 0 and 1.
#[derive(Serialize, Clone, Debug)]
pub struct PcLoad {
    pub cpu: f64,
    pub memory: f64,
    pub disk: f64,
}
/// A system capability either carries a real reading or says why it can't.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Cap<T> {
    pub available: bool,
    pub reason: Option<String>,
    pub value: Option<T>,
}
impl<T> Cap<T> {
    pub fn ok(v: T) -> Self {
        Self { available: true, reason: None, value: Some(v) }
    }
    pub fn no(r: impl Into<String>) -> Self {
        Self { available: false, reason: Some(r.into()), value: None }
    }
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppEntry {
    pub id: String,
    pub name: String,
    /// "installed" (from the OS app list), "imported" (added by the user) or
    /// "running" (only known because a window is open).
    pub kind: String,
    pub aumid: Option<String>,
    pub path: Option<String>,
    pub args: Option<String>,
    pub category: String,
    pub icon: Option<String>,
    pub mask: Option<String>,
}
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunningWindow {
    pub hwnd: i64,
    pub title: String,
    pub exe: String,
    pub aumid: Option<String>,
    pub minimized: bool,
    pub foreground: bool,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FileHit {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: i64,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FileSearch {
    pub hits: Vec<FileHit>,
    /// "index" or "scan"
    pub source: String,
    pub note: Option<String>,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Volume {
    pub level: f32,
    pub muted: bool,
    pub device: String,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Brightness {
    pub level: f32,
    pub method: String,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Wifi {
    pub on: bool,
    pub ssid: Option<String>,
    pub signal: Option<u32>,
    pub note: Option<String>,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Bluetooth {
    pub on: bool,
    pub devices: Vec<String>,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Phone {
    pub name: String,
    /// Apple's identifier, such as "iPhone17,1".
    pub model: Option<String>,
    pub battery: Option<u8>,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeviceBattery {
    pub name: String,
    pub battery: u8,
}
/// An app that is using the microphone.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Call {
    pub name: String,
    pub file: String,
    pub path: Option<String>,
    /// Milliseconds since 1970.
    pub since: i64,
    pub muted: bool,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Battery {
    pub percent: u8,
    pub charging: bool,
    pub minutes: Option<u32>,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Display {
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub hz: u32,
    pub primary: bool,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NowPlaying {
    pub title: String,
    pub artist: String,
    pub app: String,
    pub playing: bool,
    pub can_next: bool,
    pub can_prev: bool,
    pub art: Option<String>,
    /// Seconds into the track right now, and its length, when the player reports them.
    pub position: Option<f64>,
    pub duration: Option<f64>,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecycleBin {
    pub items: i64,
    pub bytes: i64,
}
#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Insets {
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    pub left: i32,
}
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LaunchTarget {
    pub id: String,
    pub aumid: Option<String>,
    pub path: Option<String>,
    pub args: Option<String>,
    #[serde(default)]
    pub admin: bool,
}
#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}
