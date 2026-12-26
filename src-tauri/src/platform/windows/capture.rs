//! Reads the picture of a single window, even when others cover it.
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
use windows::Win32::UI::WindowsAndMessaging::PW_RENDERFULLCONTENT;

/// None when the window refuses, or hands back a blank picture.
pub unsafe fn window(h: HWND, w: i32, ht: i32) -> Option<image::RgbImage> {
    if w < 1 || ht < 1 || w > 16000 || ht > 16000 {
        return None;
    }
    let screen = GetDC(None);
    let mem = CreateCompatibleDC(Some(screen));
    let bi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -ht, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() },
        ..Default::default()
    };
    let mut bits = std::ptr::null_mut();
    let img = CreateDIBSection(Some(mem), &bi, DIB_RGB_COLORS, &mut bits, None, 0).ok().and_then(|bmp| {
        let old = SelectObject(mem, bmp.into());
        let ok = PrintWindow(h, mem, PRINT_WINDOW_FLAGS(PW_RENDERFULLCONTENT)).as_bool();
        let _ = GdiFlush();
        let out = ok.then(|| {
            let px = std::slice::from_raw_parts(bits as *const u8, (w * ht * 4) as usize);
            px.as_chunks::<4>().0.iter().flat_map(|p| [p[2], p[1], p[0]]).collect::<Vec<u8>>()
        });
        SelectObject(mem, old);
        let _ = DeleteObject(bmp.into());
        out.and_then(|v| image::RgbImage::from_raw(w as u32, ht as u32, v))
    });
    let _ = DeleteDC(mem);
    ReleaseDC(None, screen);
    img.filter(|i| i.pixels().step_by(997).any(|p| p.0.iter().any(|c| *c > 6)))
}
