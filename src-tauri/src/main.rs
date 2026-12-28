#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod commands;
mod db;
mod error;
mod media;
mod photos;
mod platform;
mod profiles;
mod updater;

use platform::desktop::Desktop;
use platform::overlay::Overlay;
use std::sync::atomic::Ordering::Relaxed;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Sizes the overlay to exactly cover the chosen monitor (or the primary one).
pub fn place(w: &WebviewWindow, monitor: Option<&str>) -> error::Result<()> {
    let mons = w.available_monitors()?;
    let m = mons.iter().find(|m| monitor.is_some() && m.name().map(|n| n.as_str()) == monitor).cloned().or(w.primary_monitor()?).or(mons.into_iter().next());
    if let Some(m) = m {
        if w.outer_position()? != *m.position() {
            w.set_position(*m.position())?;
        }
        if w.outer_size()? != *m.size() {
            w.set_size(*m.size())?;
        }
    }
    Ok(())
}
/// Lets the end-to-end tests attach; compiled out of release builds. All
/// windows share one WebView2 environment, so they must use the same arguments.
pub fn debug_args() -> Option<String> {
    #[cfg(debug_assertions)]
    if let Some(port) = std::env::var("VITRINE_DEBUG_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
        return Some(format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port} --remote-allow-origins=*"));
    }
    None
}
fn set_hidden(app: &AppHandle, hidden: bool) {
    app.state::<Overlay>().user_hidden.store(hidden, Relaxed);
    if let Some(w) = app.get_webview_window("overlay") {
        let _ = if hidden { w.hide() } else { w.show() };
    }
}
fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    #[allow(unused_mut)]
    let mut dir = app.path().app_local_data_dir()?;
    // Tests keep their data away from the user's.
    #[cfg(debug_assertions)]
    if let Some(d) = std::env::var_os("VITRINE_DATA_DIR") {
        dir = d.into();
    }
    std::fs::create_dir_all(&dir)?;
    #[cfg(windows)]
    if let Ok(exe) = std::env::current_exe() {
        updater::record_version("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Vitrine", &exe, &app.package_info().version.to_string());
    }
    app.manage(db::Db::open(&dir.join("vitrine.db"))?);
    app.manage(media::Media::new(dir.join("media"))?);
    app.asset_protocol_scope().allow_directory(dir.join("media"), true)?;
    // Tests must not touch the user's own pictures.
    let pictures = if debug_args().is_some() { dir.join("Pictures") } else { app.path().picture_dir().unwrap_or_else(|_| dir.join("Pictures")) };
    let photos = photos::Photos::new(app.handle().clone(), &dir.join("media"), pictures);
    app.manage(photos.clone());
    std::thread::spawn(move || photos.start());
    app.manage(Overlay::default());
    app.manage(Desktop::default());
    app.manage(platform::backdrop::Backdrop::default());

    let mut b = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("index.html".into()))
        .title("Vitrine")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focused(false)
        .visible(false);
    if let Some(args) = debug_args() {
        b = b.additional_browser_args(&args).data_directory(dir.join("webview"));
    }
    let w = b.build()?;
    place(&w, None)?;
    platform::overlay::prepare(&w);
    platform::overlay::watch(app.handle().clone());
    platform::overlay::keep_reserved(app.handle().clone());
    platform::desktop::keep(app.handle().clone());
    platform::audio::watch(app.handle().clone());
    if let Ok(h) = w.hwnd() {
        platform::switcher::start(app.handle().clone(), h.0 as isize);
    }

    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let menu = Menu::with_items(
        app,
        &[&item("toggle", "Show or hide Vitrine")?, &item("library", "App Library")?, &item("studio", "Appearance Studio")?, &item("settings", "Settings")?, &PredefinedMenuItem::separator(app)?, &item("quit", "Quit")?],
    )?;
    TrayIconBuilder::new()
        .icon(app.default_window_icon().cloned().ok_or("missing icon")?)
        .tooltip("Vitrine")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "quit" => app.exit(0),
            "toggle" => set_hidden(app, !app.state::<Overlay>().user_hidden.load(Relaxed)),
            id => {
                set_hidden(app, false);
                let _ = app.emit_to("overlay", "hotkey", id);
            }
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                let app = t.app_handle();
                set_hidden(app, !app.state::<Overlay>().user_hidden.load(Relaxed));
            }
        })
        .build(app)?;
    Ok(())
}

/// Starts the process that restores the taskbar should this one crash.
pub fn spawn_taskbar_guard() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        if let Ok(exe) = std::env::current_exe() {
            let _ = std::process::Command::new(exe).args(["--guard-taskbar", &std::process::id().to_string()]).spawn();
        }
    });
}

fn main() {
    use commands::*;
    let args: Vec<String> = std::env::args().collect();
    if let [_, flag, pid] = args.as_slice() {
        if flag == "--guard-taskbar" {
            return platform::shell::guard_taskbar(pid.parse().unwrap_or(0));
        }
    }
    updater::clean_up(args.iter().any(|a| a == updater::AFTER_UPDATE));
    let mut builder = tauri::Builder::default();
    // Test copies run beside the user's own instead of waking it up.
    if debug_args().is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            set_hidden(app, false);
            let _ = app.emit_to("overlay", "hotkey", "library");
        }));
    }
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .setup(setup)
        .invoke_handler(tauri::generate_handler![
            boot, config_save, profile_create, profile_rename, profile_delete, profile_activate, profile_reset, profile_export, profile_import,
            asset_import, asset_remove, asset_palette, wallpaper_system, wallpaper_apply, wallpaper_restore, stage_set, stage_regions,
            apps_scan, apps_icons, app_import, app_launch, windows_list, window_app, window_preview, window_action, files_search, file_icon, open_target, reveal, system_action,
            history_add, history_list, history_clear, status, volume_set, mic_mute, brightness_set, radio_set, media_control, windows_dark_set,
            taskbar_peek, metrics, overlay_regions, overlay_options, overlay_focus, overlay_release_focus, overlay_ready, live_glass,
            photos_state, photos_set, photos_allow, photos_renew, photos_list, photos_answer, files_copy,
            live_surfaces, quit, update_install, update_restart, shortcuts_apply, autostart_get, autostart_set, switcher_options, switcher_pick, switcher_test
        ])
        .build(tauri::generate_context!());
    match app {
        Ok(app) => app.run(|app, e| {
            if let tauri::RunEvent::Exit = e {
                platform::calls::release();
                if let Ok(mut r) = app.state::<Overlay>().reserved.lock() {
                    *r = None;
                }
                if app.state::<Overlay>().replace_taskbar.swap(false, Relaxed) {
                    platform::shell::restore_taskbars();
                }
                if let Some(h) = app.get_webview_window("overlay").and_then(|w| w.hwnd().ok()) {
                    platform::shell::reserve(h, Default::default(), "bottom", 0);
                }
                if let Some(b) = platform::shell::menu_bar_window() {
                    platform::shell::reserve(b, Default::default(), "top", 0);
                }
            }
        }),
        Err(e) => eprintln!("Vitrine couldn't start: {e}"),
    }
}
