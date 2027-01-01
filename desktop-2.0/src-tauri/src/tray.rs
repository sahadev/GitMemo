//! Native system tray menu for GitMemo 2.0 desktop.

use crate::clipboard;
use crate::git_sync;
use crate::overview::resolve_sync_dir;
use crate::state::resolve_state_dir;
use crate::state::now_rfc3339_local;
use gitmemo_core::services::content as core_content;
use gitmemo_core::storage::events::{ChangeEvent, ChangeScope};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

pub(crate) fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "tray-open", "Open GitMemo", true, None::<&str>)?;
    let sync = MenuItem::with_id(app, "tray-sync", "Sync now", true, None::<&str>)?;
    let capture = MenuItem::with_id(
        app,
        "tray-capture",
        "Capture conversations",
        true,
        None::<&str>,
    )?;
    let clipboard_label = if clipboard::is_watching() {
        "Pause clipboard capture"
    } else {
        "Resume clipboard capture"
    };
    let clipboard_item = MenuItem::with_id(
        app,
        "tray-clipboard",
        clipboard_label,
        true,
        None::<&str>,
    )?;
    let clipboard_item_for_event = clipboard_item.clone();
    let quit = MenuItem::with_id(app, "tray-quit", "Quit", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[&open, &sync, &capture, &sep1, &clipboard_item, &sep2, &quit],
    )?;

    let mut builder = TrayIconBuilder::with_id("gitmemo-tray")
        .menu(&menu)
        .tooltip("GitMemo")
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(window) = app.get_webview_window("main") {
                    let visible = window.is_visible().unwrap_or(false);
                    if visible {
                        let _ = window.hide();
                    } else {
                        let _ = window.show();
                        let _ = window.unminimize();
                        let _ = window.set_focus();
                    }
                }
            }
        })
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "tray-open" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }
            "tray-sync" => {
                let app_handle = app.clone();
                std::thread::spawn(move || {
                    let sync_dir = resolve_sync_dir();
                    let state_dir = resolve_state_dir(&sync_dir);
                    let result = git_sync::sync_now_at(&sync_dir, &state_dir);
                    let event = ChangeEvent {
                        scope: ChangeScope::Library,
                        commit_id: None,
                        changed_paths: Vec::new(),
                        at: now_rfc3339_local(),
                    };
                    let _ = app_handle.emit("library-changed", event);
                    if let Ok(sync_result) = result {
                        let _ = app_handle.emit("tray-sync-finished", sync_result);
                    }
                });
            }
            "tray-capture" => {
                let app_handle = app.clone();
                std::thread::spawn(move || {
                    let sync_dir = resolve_sync_dir();
                    if core_content::capture_conversations_now_at(&sync_dir).is_ok() {
                        let event = ChangeEvent {
                            scope: ChangeScope::Conversations,
                            commit_id: None,
                            changed_paths: Vec::new(),
                            at: now_rfc3339_local(),
                        };
                        let _ = app_handle.emit("library-changed", event);
                    }
                });
            }
            "tray-clipboard" => {
                match clipboard::toggle_watch_from_tray(app) {
                    Ok(watching) => {
                        let _ = clipboard_item_for_event.set_text(if watching {
                            "Pause clipboard capture"
                        } else {
                            "Resume clipboard capture"
                        });
                        let _ = app.emit("clipboard-status-changed", watching);
                    }
                    Err(error) => eprintln!("[gitmemo] tray clipboard toggle failed: {error}"),
                }
            }
            "tray-quit" => {
                app.exit(0);
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}
