//! Puts files on the clipboard the way Explorer's Copy does.
use crate::error::{AppError, Result};
use windows::Win32::Foundation::{GlobalFree, HANDLE};
use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::UI::Shell::DROPFILES;

const CF_HDROP: u32 = 15;

pub fn copy_files(paths: &[String]) -> Result<()> {
    if paths.is_empty() || paths.len() > 200 {
        return Err(AppError::new("There is nothing to copy."));
    }
    let mut list: Vec<u16> = vec![];
    for p in paths {
        crate::platform::guard::existing_path(p)?;
        list.extend(p.encode_utf16().chain([0]));
    }
    list.push(0);
    unsafe {
        let head = size_of::<DROPFILES>();
        let mem = GlobalAlloc(GMEM_MOVEABLE, head + list.len() * 2)?;
        let at = GlobalLock(mem) as *mut u8;
        if at.is_null() {
            let _ = GlobalFree(Some(mem));
            return Err(AppError::new("There isn't enough memory to copy that."));
        }
        (at as *mut DROPFILES).write_unaligned(DROPFILES { pFiles: head as u32, fWide: true.into(), ..Default::default() });
        std::ptr::copy_nonoverlapping(list.as_ptr() as *const u8, at.add(head), list.len() * 2);
        let _ = GlobalUnlock(mem);
        // Another program may hold the clipboard for a moment.
        let mut open = OpenClipboard(None);
        for _ in 0..10 {
            if open.is_ok() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(30));
            open = OpenClipboard(None);
        }
        if open.is_err() {
            let _ = GlobalFree(Some(mem));
            return Err(AppError::new("Another program is using the clipboard."));
        }
        let set = EmptyClipboard().and_then(|_| SetClipboardData(CF_HDROP, Some(HANDLE(mem.0))));
        let _ = CloseClipboard();
        // Windows owns the memory only once it has taken it.
        if set.is_err() {
            let _ = GlobalFree(Some(mem));
        }
        set?;
    }
    Ok(())
}
