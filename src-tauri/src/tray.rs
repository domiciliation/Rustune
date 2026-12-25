
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

const ID: &str = "rustify";
static KEEP: AtomicBool = AtomicBool::new(false);

pub fn keep_running() -> bool {
    KEEP.load(Ordering::Relaxed)
}

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        crate::rest(app, false);
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

pub fn start(app: &AppHandle) -> tauri::Result<()> {
    if run_key().is_ok_and(|k| k.get_value::<String, _>("Rustify").is_ok()) {
        let _ = set_autostart(true);
    }
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let line = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(app, &[
        &item("show", "Ouvrir Rustune")?,
        &line()?,
        &item("toggle", "Lecture / Pause")?,
        &item("next", "Titre suivant")?,
        &item("prev", "Titre précédent")?,
        &line()?,
        &item("quit", "Quitter")?,
    ])?;
    let mut tray = TrayIconBuilder::with_id(ID)
        .tooltip("Rustune")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "show" => show(app),
            "quit" => {
                crate::audio::neutral();
                crate::session::set(1.0);
                app.exit(0);
            }
            k => {
                let _ = app.emit_to("main", "tray", k);
            }
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show(t.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[tauri::command]
pub fn set_background(on: bool) {
    KEEP.store(on, Ordering::Relaxed);
}

#[tauri::command]
pub fn set_tray_title(app: AppHandle, title: String) {
    if let Some(t) = app.tray_by_id(ID) {
        let _ = t.set_tooltip(Some(title.chars().take(120).collect::<String>()));
    }
}

const RUN: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";

fn run_key() -> Result<winreg::RegKey, String> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
    winreg::RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(RUN, KEY_READ | KEY_WRITE)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_autostart() -> bool {
    run_key().is_ok_and(|k| k.get_value::<String, _>("Rustune").is_ok() || k.get_value::<String, _>("Rustify").is_ok())
}

#[tauri::command]
pub fn set_autostart(on: bool) -> Result<(), String> {
    let key = run_key()?;
    let _ = key.delete_value("Rustify");
    if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        key.set_value("Rustune", &format!("\"{}\"", exe.display())).map_err(|e| e.to_string())
    } else {
        match key.delete_value("Rustune") {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}
