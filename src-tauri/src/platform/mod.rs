//! Native OS integration. The UI never talks to the OS directly: it calls the
//! typed commands, and those call the functions exported here. Porting to
//! another OS means adding a sibling of `windows/` with the same modules
//! (`apps`, `audio`, `display`, `files`, `overlay`, ...) and re-exporting it.
pub mod guard;
pub mod types;

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use self::windows::*;

#[cfg(not(windows))]
compile_error!("Vitrine currently implements its native layer for Windows only. Add platform/<os>/ to port it.");
