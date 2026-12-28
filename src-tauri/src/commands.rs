//! The complete surface the UI can call. Every command validates its input.
use crate::db::{Asset, Db, Profile, Usage};
use crate::error::{AppError, Result};
use crate::media::{self, BakeSpec, Media};
use crate::platform::backdrop::{Backdrop, Surface};
use crate::platform::desktop::Desktop;
use crate::platform::overlay::Overlay;
use crate::photos::{OfferView, PhotoState, Photos, Saved};
use crate::platform::{self as os, types::*};
use crate::profiles;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::atomic::Ordering::Relaxed;
use std::sync::Arc;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

type S<'a, T> = State<'a, T>;

async fn bg<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|_| AppError::new("The operation stopped unexpectedly."))?
}
fn overlay(app: &AppHandle) -> Result<WebviewWindow> {
    app.get_webview_window("overlay").ok_or_else(|| AppError::new("The launcher window isn't available."))
}

// ---------- configuration & profiles ----------
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Boot {
    profile: i64,
    profiles: Vec<Profile>,
    sections: BTreeMap<String, Value>,
    usage: Vec<Usage>,
    assets: Vec<Asset>,
    dark: bool,
    animations: bool,
    data_dir: String,
}
#[tauri::command]
pub fn boot(db: S<Db>, m: S<Media>) -> Result<Boot> {
    let profile = db.active()?;
    Ok(Boot {
        profile,
        profiles: db.profiles()?,
        sections: db.sections(profile)?,
        usage: db.usage()?,
        assets: m.list(&db)?,
        dark: os::theme::is_dark(),
        animations: os::theme::animations_enabled(),
        data_dir: m.root.parent().unwrap_or(&m.root).to_string_lossy().into(),
    })
}
#[tauri::command]
pub fn config_save(db: S<Db>, app: AppHandle, profile: i64, section: String, value: Value) -> Result<()> {
    db.save_section(profile, &section, &value)?;
    let _ = app.emit_to("stage", "config", json!({ "section": section, "value": value }));
    Ok(())
}
#[tauri::command]
pub fn profile_create(db: S<Db>, name: String, copy_from: Option<i64>) -> Result<Vec<Profile>> {
    db.create_profile(&name, copy_from)?;
    db.profiles()
}
#[tauri::command]
pub fn profile_rename(db: S<Db>, id: i64, name: String) -> Result<Vec<Profile>> {
    db.rename_profile(id, &name)?;
    db.profiles()
}
#[tauri::command]
pub fn profile_delete(db: S<Db>, id: i64) -> Result<Vec<Profile>> {
    db.delete_profile(id)?;
    db.profiles()
}
#[tauri::command]
pub fn profile_activate(db: S<Db>, m: S<Media>, id: i64) -> Result<Boot> {
    db.activate_profile(id)?;
    boot(db, m)
}
#[tauri::command]
pub fn profile_reset(db: S<Db>, m: S<Media>, id: i64) -> Result<Boot> {
    db.clear_profile(id)?;
    boot(db, m)
}
#[tauri::command]
pub async fn profile_export(app: AppHandle, id: i64, path: String) -> Result<usize> {
    bg(move || profiles::export(&app.state::<Db>(), &app.state::<Media>(), id, &PathBuf::from(path))).await
}
#[tauri::command]
pub async fn profile_import(app: AppHandle, path: String) -> Result<Vec<Profile>> {
    bg(move || {
        let db = app.state::<Db>();
        profiles::import(&db, &app.state::<Media>(), &PathBuf::from(path))?;
        db.profiles()
    })
    .await
}

// ---------- media ----------
#[tauri::command]
pub async fn asset_import(app: AppHandle, path: String, kind: String) -> Result<Asset> {
    if !matches!(kind.as_str(), "icon" | "wallpaper") {
        return Err(AppError::new("Unknown media kind."));
    }
    bg(move || app.state::<Media>().import(&app.state::<Db>(), &PathBuf::from(path), &kind)).await
}
#[tauri::command]
pub fn asset_remove(db: S<Db>, m: S<Media>, id: String) -> Result<Vec<Asset>> {
    m.remove(&db, &id)?;
    m.list(&db)
}
#[tauri::command]
pub async fn asset_palette(app: AppHandle, id: Option<String>) -> Result<Vec<String>> {
    bg(move || {
        let m = app.state::<Media>();
        let p = match id {
            Some(i) => m.asset_path(&i)?,
            None => os::wallpaper::shown(&m.root.join("wallpaper")).path.map(PathBuf::from).ok_or_else(|| AppError::new("There is no wallpaper image to read colours from."))?,
        };
        media::palette(&p)
    })
    .await
}

// ---------- wallpaper ----------
#[tauri::command]
pub async fn wallpaper_system(app: AppHandle) -> Result<os::wallpaper::Shown> {
    bg(move || Ok(os::wallpaper::shown(&app.state::<Media>().root.join("wallpaper")))).await
}
#[tauri::command]
pub async fn wallpaper_apply(app: AppHandle, spec: BakeSpec) -> Result<()> {
    bg(move || {
        let (db, m) = (app.state::<Db>(), app.state::<Media>());
        let dir = m.root.join("wallpaper");
        // Keep the user's own wallpaper so it can always be put back. A wallpaper
        // Vitrine made itself never counts as the original.
        match os::wallpaper::current() {
            Some(cur) if !cur.starts_with(&dir) => {
                let ext = cur.extension().and_then(|e| e.to_str()).unwrap_or("jpg").to_ascii_lowercase();
                let copy = dir.join(format!("original.{ext}"));
                std::fs::copy(&cur, &copy)?;
                db.set_meta("original_wallpaper", &json!({ "path": cur, "copy": copy, "position": os::wallpaper::position() }).to_string())?;
            }
            None => db.set_meta("original_wallpaper", &json!({ "none": true }).to_string())?,
            _ => {}
        }
        let file = media::bake(&m, &spec)?;
        os::wallpaper::set(file.clone(), None)?;
        for e in std::fs::read_dir(&dir)?.flatten() {
            if e.file_name().to_string_lossy().starts_with("applied-") && e.path() != file {
                let _ = std::fs::remove_file(e.path());
            }
        }
        Ok(())
    })
    .await
}
#[tauri::command]
pub async fn wallpaper_restore(app: AppHandle) -> Result<()> {
    bg(move || {
        let saved: Value = app.state::<Db>().meta("original_wallpaper")?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        if saved["none"] == true {
            return os::wallpaper::clear_picture();
        }
        let file = ["path", "copy"].iter().filter_map(|k| saved[*k].as_str()).map(PathBuf::from).find(|p| p.is_file());
        let file = file.ok_or_else(|| AppError::new("Vitrine hasn't changed your Windows wallpaper, so there is nothing to restore."))?;
        os::wallpaper::set(file, saved["position"].as_i64().map(|p| p as i32))
    })
    .await
}
/// Shows or hides the layer on the desktop. `solid`: a live wallpaper fills it;
/// otherwise it only carries widgets and the desktop shows through.
#[tauri::command]
pub async fn stage_set(app: AppHandle, d: S<'_, Desktop>, on: bool, solid: bool) -> Result<()> {
    d.solid.store(solid, Relaxed);
    if !on {
        if let Some(w) = app.get_webview_window("stage") {
            w.destroy()?;
        }
        return Ok(());
    }
    if app.get_webview_window("stage").is_some() {
        return cover_monitor(&app);
    }
    let mut b = WebviewWindowBuilder::new(&app, "stage", WebviewUrl::App("index.html#stage".into()))
        .title("Vitrine wallpaper")
        .decorations(false)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focusable(false)
        .focused(false)
        .transparent(true)
        .visible(false);
    if let Some(args) = crate::debug_args() {
        let dir = app.state::<Media>().root.with_file_name("webview");
        b = b.additional_browser_args(&args).data_directory(dir);
    }
    let w = b.build()?;
    cover_monitor(&app)?;
    w.show()?;
    // After show(), which resets the window's extended styles.
    os::overlay::prepare(&w);
    Ok(())
}
/// Lays the desktop layer over the same monitor as the launcher.
fn cover_monitor(app: &AppHandle) -> Result<()> {
    let (o, Some(w)) = (overlay(app)?, app.get_webview_window("stage")) else { return Ok(()) };
    let (p, s) = (o.outer_position()?, o.outer_size()?);
    if w.outer_position()? != p {
        w.set_position(p)?;
    }
    if w.outer_size()? != s {
        w.set_size(s)?;
    }
    Ok(())
}
#[tauri::command]
pub fn stage_regions(d: S<Desktop>, regions: Vec<Rect>) {
    if let Ok(mut r) = d.regions.lock() {
        *r = regions;
    }
}

// ---------- apps ----------
#[tauri::command]
pub async fn apps_scan(app: AppHandle) -> Result<Vec<AppEntry>> {
    let dir = app.state::<Media>().icons();
    bg(move || os::apps::scan(dir)).await
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    entry: AppEntry,
    real_path: Option<String>,
}
#[tauri::command]
pub async fn app_import(app: AppHandle, path: String) -> Result<Imported> {
    let dir = app.state::<Media>().icons();
    bg(move || os::apps::import(path, dir).map(|(entry, real_path)| Imported { entry, real_path })).await
}
#[tauri::command]
pub async fn app_launch(app: AppHandle, target: LaunchTarget) -> Result<Vec<Usage>> {
    bg(move || {
        os::shell::launch(&target)?;
        let db = app.state::<Db>();
        db.record_launch(&target.id)?;
        db.usage()
    })
    .await
}
#[tauri::command]
pub async fn windows_list() -> Result<Vec<RunningWindow>> {
    bg(|| os::mta(|| Ok(os::running::list()))).await
}
/// The app behind an open window that isn't in the app list.
#[tauri::command]
pub async fn window_app(app: AppHandle, hwnd: i64, id: String) -> Result<AppEntry> {
    let dir = app.state::<Media>().icons();
    bg(move || os::running::describe(hwnd, id, dir)).await
}
#[tauri::command]
pub async fn window_preview(hwnd: i64) -> Result<Option<String>> {
    bg(move || os::running::preview(hwnd)).await
}
#[tauri::command]
pub fn window_action(hwnd: i64, action: String) -> Result<()> {
    match action.as_str() {
        "focus" => os::running::focus(hwnd),
        "minimize" => os::running::minimize(hwnd),
        "close" => os::running::close(hwnd),
        _ => Err(AppError::new("Unknown window action.")),
    }
}

// ---------- search ----------
#[tauri::command]
pub async fn files_search(query: String, limit: usize) -> Result<FileSearch> {
    bg(move || os::files::search(query, limit.clamp(1, 60))).await
}
#[tauri::command]
pub async fn file_icon(app: AppHandle, path: String) -> Result<Option<String>> {
    let dir = app.state::<Media>().icons();
    bg(move || {
        os::guard::existing_path(&path)?;
        os::icons::for_file(path, dir)
    })
    .await
}
#[tauri::command]
pub async fn open_target(target: String, args: Option<String>) -> Result<()> {
    bg(move || os::shell::open(&target, args.as_deref())).await
}
#[tauri::command]
pub async fn reveal(path: String) -> Result<()> {
    bg(move || os::shell::reveal(&path)).await
}
#[tauri::command]
pub async fn system_action(name: String) -> Result<()> {
    bg(move || os::shell::action(&name)).await
}
#[tauri::command]
pub fn history_add(db: S<Db>, query: String) -> Result<Vec<String>> {
    db.add_history(&query)?;
    db.history()
}
#[tauri::command]
pub fn history_list(db: S<Db>) -> Result<Vec<String>> {
    db.history()
}
#[tauri::command]
pub fn history_clear(db: S<Db>) -> Result<()> {
    db.clear_history()
}

// ---------- system status & controls ----------
/// Reads only the requested parts, in parallel, because some are slow.
#[tauri::command]
pub async fn status(parts: Vec<String>) -> Result<HashMap<String, Value>> {
    bg(move || {
        fn read(p: &str) -> Option<Value> {
            Some(match p {
                "volume" => json!(os::audio::get()),
                "brightness" => json!(os::display::brightness()),
                "wifi" => json!(os::radios::wifi()),
                "bluetooth" => json!(os::radios::bluetooth()),
                "battery" => json!(os::display::battery()),
                "phone" => json!(os::phone::get()),
                "batteries" => json!(os::devices::batteries()),
                "call" => json!(os::calls::current()),
                "display" => json!(os::display::list()),
                "media" => json!(os::media::now_playing(true)),
                "mediaInfo" => json!(os::media::now_playing(false)),
                "recycle" => json!(os::shell::recycle_bin()),
                "dark" => json!(os::theme::is_dark()),
                "pc" => json!(os::desktop::load()),
                _ => return None,
            })
        }
        Ok(std::thread::scope(|s| {
            let h: Vec<_> = parts.iter().take(12).map(|p| (p.clone(), s.spawn(move || read(p)))).collect();
            h.into_iter().filter_map(|(k, t)| t.join().ok().flatten().map(|v| (k, v))).collect()
        }))
    })
    .await
}
#[tauri::command]
pub async fn volume_set(level: Option<f32>, muted: Option<bool>) -> Result<()> {
    bg(move || os::audio::set(level, muted)).await
}
#[tauri::command]
pub async fn mic_mute(on: bool) -> Result<()> {
    bg(move || os::calls::mute(on)).await
}
#[tauri::command]
pub async fn brightness_set(level: f32) -> Result<()> {
    bg(move || os::display::set_brightness(level)).await
}
#[tauri::command]
pub async fn radio_set(kind: String, on: bool) -> Result<()> {
    bg(move || os::radios::set(&kind, on)).await
}
#[tauri::command]
pub async fn media_control(action: String) -> Result<()> {
    bg(move || os::media::control(action)).await
}
#[tauri::command]
pub async fn windows_dark_set(dark: bool) -> Result<()> {
    bg(move || os::theme::set_dark(dark)).await
}
// ---------- photos from the phone ----------
#[tauri::command]
pub async fn photos_state(p: S<'_, Arc<Photos>>) -> Result<PhotoState> {
    let p = p.inner().clone();
    bg(move || Ok(p.state())).await
}
#[tauri::command]
pub async fn photos_set(p: S<'_, Arc<Photos>>, on: bool) -> Result<PhotoState> {
    let p = p.inner().clone();
    bg(move || p.set(on).map(|_| p.state())).await
}
/// Adds the firewall rule; Windows asks the user first.
#[tauri::command]
pub async fn photos_allow(p: S<'_, Arc<Photos>>) -> Result<PhotoState> {
    let p = p.inner().clone();
    bg(move || p.allow().map(|_| p.state())).await
}
#[tauri::command]
pub async fn photos_renew(p: S<'_, Arc<Photos>>) -> Result<PhotoState> {
    let p = p.inner().clone();
    bg(move || p.renew().map(|_| p.state())).await
}
#[tauri::command]
pub fn photos_list(p: S<Arc<Photos>>) -> Vec<OfferView> {
    p.list()
}
#[tauri::command]
pub async fn photos_answer(p: S<'_, Arc<Photos>>, id: String, accept: bool) -> Result<Option<Saved>> {
    let p = p.inner().clone();
    bg(move || p.answer(&id, accept)).await
}
#[tauri::command]
pub async fn files_copy(paths: Vec<String>) -> Result<()> {
    bg(move || os::clipboard::copy_files(&paths)).await
}
/// Shows the Windows taskbar for a few seconds, for its tray icons.
#[tauri::command]
pub fn taskbar_peek(o: S<Overlay>, seconds: u32) {
    o.peek_until.store(crate::db::now() + i64::from(seconds.min(120)) * 1000, Relaxed);
}

// ---------- launcher window ----------
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    scale: f64,
    width: u32,
    height: u32,
    insets: Insets,
    monitors: Vec<String>,
}
#[tauri::command]
pub fn metrics(app: AppHandle) -> Result<Metrics> {
    let w = overlay(&app)?;
    let s = w.inner_size()?;
    let insets = w.hwnd().map(|h| os::shell::taskbar_insets(os::overlay::monitor_rect(h))).unwrap_or_default();
    Ok(Metrics {
        scale: w.scale_factor()?,
        width: s.width,
        height: s.height,
        insets,
        monitors: w.available_monitors()?.iter().map(|m| m.name().cloned().unwrap_or_default()).collect(),
    })
}
#[tauri::command]
pub fn overlay_regions(o: S<Overlay>, regions: Vec<Rect>, capture_all: bool) {
    if let Ok(mut r) = o.regions.lock() {
        *r = regions;
    }
    o.capture_all.store(capture_all, Relaxed);
}
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn overlay_options(app: AppHandle, o: S<Overlay>, hide_fullscreen: bool, island_fullscreen: bool, replace_taskbar: bool, monitor: Option<String>, reserve_edge: String, reserve_px: i32, bar_px: i32) -> Result<()> {
    o.hide_fullscreen.store(hide_fullscreen, Relaxed);
    o.island_fullscreen.store(island_fullscreen, Relaxed);
    if replace_taskbar {
        crate::spawn_taskbar_guard();
    }
    o.replace_taskbar.store(replace_taskbar, Relaxed);
    let w = overlay(&app)?;
    crate::place(&w, monitor.as_deref())?;
    cover_monitor(&app)?;
    if let Ok(h) = w.hwnd() {
        let r = os::overlay::Reserved { edge: reserve_edge, dock: reserve_px.clamp(0, 400), bar: bar_px.clamp(0, 120), replace_taskbar };
        os::overlay::reserve_edges(h, &r);
        if let Ok(mut kept) = o.reserved.lock() {
            *kept = Some(r);
        }
    }
    Ok(())
}
#[tauri::command]
pub fn overlay_focus(app: AppHandle) -> Result<()> {
    Ok(overlay(&app)?.set_focus()?)
}
#[tauri::command]
pub fn overlay_release_focus(o: S<Overlay>) {
    os::overlay::restore_focus(&o);
}
#[tauri::command]
pub fn overlay_ready(app: AppHandle) -> Result<()> {
    let w = overlay(&app)?;
    w.show()?;
    os::overlay::prepare(&w);
    Ok(())
}
#[tauri::command]
pub fn live_glass(app: AppHandle, b: S<Backdrop>, on: bool, channel: Channel<InvokeResponseBody>) -> Result<()> {
    let h = overlay(&app)?.hwnd().map_err(|_| AppError::new("The launcher window isn't available."))?.0 as isize;
    if on { os::backdrop::start(app.clone(), h, channel) } else { os::backdrop::stop(&b, h); Ok(()) }
}
#[tauri::command]
pub fn live_surfaces(b: S<Backdrop>, surfaces: Vec<Surface>) {
    if let Ok(mut s) = b.surfaces.lock() {
        *s = surfaces;
    }
}
#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}
/// Installs a newer release over this one, reporting percent done.
#[tauri::command]
pub async fn update_install(app: AppHandle, version: String, channel: Channel<u8>) -> Result<()> {
    static BUSY: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let current = app.package_info().version.to_string();
    bg(move || {
        let _one = BUSY.try_lock().map_err(|_| AppError::new("An update is already being installed."))?;
        crate::updater::install(&version, &current, |p| {
            let _ = channel.send(p);
        })
    })
    .await
}
#[tauri::command]
pub fn update_restart(app: AppHandle) -> Result<()> {
    crate::updater::relaunch()?;
    app.exit(0);
    Ok(())
}

// ---------- shortcuts & autostart ----------
/// Registers all global shortcuts; returns a message per action that failed.
#[tauri::command]
pub fn shortcuts_apply(app: AppHandle, bindings: BTreeMap<String, String>) -> Result<BTreeMap<String, String>> {
    let gs = app.global_shortcut();
    gs.unregister_all().map_err(|e| AppError::new(e.to_string()))?;
    let mut failed = BTreeMap::new();
    for (action, combo) in bindings.into_iter().filter(|(_, c)| !c.is_empty()) {
        let Ok(sc) = combo.parse::<Shortcut>() else {
            failed.insert(action, "That key combination isn't supported.".into());
            continue;
        };
        let name = action.clone();
        let r = gs.on_shortcut(sc, move |app, _, e| {
            if e.state == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                let _ = app.emit_to("overlay", "hotkey", &name);
            }
        });
        if r.is_err() {
            failed.insert(action, "Another app already uses this shortcut.".into());
        }
    }
    Ok(failed)
}
#[tauri::command]
pub fn autostart_get(app: AppHandle) -> Result<bool> {
    app.autolaunch().is_enabled().map_err(|e| AppError::new(e.to_string()))
}
#[tauri::command]
pub fn autostart_set(app: AppHandle, on: bool) -> Result<bool> {
    let a = app.autolaunch();
    if on { a.enable() } else { a.disable() }.map_err(|e| AppError::new(e.to_string()))?;
    autostart_get(app)
}
/// Extracts icons for detected apps: returns (id, icon, mask) triples.
#[tauri::command]
pub async fn apps_icons(app: AppHandle, ids: Vec<String>) -> Result<Vec<(String, Option<String>, Option<String>)>> {
    let dir = app.state::<Media>().icons();
    bg(move || Ok(os::icons::extract_many(ids.into_iter().take(2000).collect(), dir))).await
}
/// Alt+Tab: whether Vitrine draws it, and which windows it lists.
#[tauri::command]
pub fn switcher_options(on: bool, group: bool, minimized: bool) {
    os::switcher::configure(on, os::switcher::Options { group, minimized });
}
#[tauri::command]
pub fn switcher_pick(index: usize, go: bool) {
    os::switcher::send(os::switcher::Msg::Pick(index, go));
}
/// Lets the end-to-end tests press Alt+Tab without touching the real keyboard.
#[tauri::command]
pub fn switcher_test(key: String) -> Result<()> {
    use os::switcher::{send, Msg};
    if crate::debug_args().is_none() {
        return Err(AppError::new("Only available in test builds."));
    }
    send(match key.as_str() {
        "tab" => Msg::Step(1),
        "back" => Msg::Step(-1),
        "release" => Msg::Commit,
        "escape" => Msg::Cancel,
        _ => return Err(AppError::new("Unknown key.")),
    });
    Ok(())
}
