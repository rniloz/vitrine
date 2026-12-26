//! Now Playing, from the system media session (the one behind the volume flyout).
use super::mta;
use crate::error::{AppError, Result};
use crate::platform::types::{Cap, NowPlaying};
use windows::Media::Control::*;
use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};

fn session() -> Result<Option<GlobalSystemMediaTransportControlsSession>> {
    Ok(GlobalSystemMediaTransportControlsSessionManager::RequestAsync()?.join()?.GetCurrentSession().ok())
}
fn art(r: &IRandomAccessStreamReference) -> windows::core::Result<Option<String>> {
    let s = r.OpenReadAsync()?.join()?;
    let n = s.Size()? as u32;
    if n == 0 || n > 3_000_000 {
        return Ok(None);
    }
    let rd = DataReader::CreateDataReader(&s.GetInputStreamAt(0)?)?;
    rd.LoadAsync(n)?.join()?;
    let mut b = vec![0u8; n as usize];
    rd.ReadBytes(&mut b)?;
    let mime = if b.starts_with(&[0x89, b'P']) { "png" } else { "jpeg" };
    Ok(Some(format!("data:image/{mime};base64,{}", base64(&b))))
}
pub fn base64(b: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity(b.len().div_ceil(3) * 4);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            s.push(if i <= c.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    s
}
/// Players report the position only now and then, so time since is added.
fn progress(s: &GlobalSystemMediaTransportControlsSession, playing: bool) -> Option<(f64, f64)> {
    let t = s.GetTimelineProperties().ok()?;
    let secs = |d: windows::Foundation::TimeSpan| d.Duration as f64 / 1e7;
    let end = secs(t.EndTime().ok()?);
    if end < 1.0 {
        return None;
    }
    // Windows counts 100 ns steps from 1601.
    let since = crate::db::now() as f64 / 1000.0 - (t.LastUpdatedTime().ok()?.UniversalTime as f64 / 1e7 - 11_644_473_600.0);
    let at = secs(t.Position().ok()?) + if playing && (0.0..86_400.0).contains(&since) { since } else { 0.0 };
    Some((at.clamp(0.0, end), end))
}
/// The cover picture is large, so frequent readers leave it out.
pub fn now_playing(with_art: bool) -> Cap<NowPlaying> {
    mta(move || {
        let Some(s) = session()? else { return Ok(Cap::no("Nothing is playing.")) };
        let p = s.TryGetMediaPropertiesAsync()?.join()?;
        let info = s.GetPlaybackInfo()?;
        let c = info.Controls()?;
        let playing = info.PlaybackStatus()? == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing;
        let time = progress(&s, playing);
        Ok(Cap::ok(NowPlaying {
            title: p.Title()?.to_string(),
            artist: p.Artist()?.to_string(),
            app: s.SourceAppUserModelId()?.to_string(),
            playing,
            position: time.map(|t| t.0),
            duration: time.map(|t| t.1),
            can_next: c.IsNextEnabled()?,
            can_prev: c.IsPreviousEnabled()?,
            art: if with_art { p.Thumbnail().ok().and_then(|t| art(&t).ok().flatten()) } else { None },
        }))
    })
    .unwrap_or_else(|e| Cap::no(e.0))
}
pub fn control(action: String) -> Result<()> {
    mta(move || {
        let s = session()?.ok_or_else(|| AppError::new("Nothing is playing."))?;
        let ok = match action.as_str() {
            "toggle" => s.TryTogglePlayPauseAsync()?.join()?,
            "next" => s.TrySkipNextAsync()?.join()?,
            "prev" => s.TrySkipPreviousAsync()?.join()?,
            _ => return Err(AppError::new("Unknown media action.")),
        };
        if ok { Ok(()) } else { Err(AppError::new("The player didn't accept that command.")) }
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn base64_matches_rfc() {
        for (i, o) in [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("foobar", "Zm9vYmFy")] {
            assert_eq!(super::base64(i.as_bytes()), o);
        }
    }
}
