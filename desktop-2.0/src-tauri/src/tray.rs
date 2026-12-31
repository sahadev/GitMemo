//! Native system tray menu for GitMemo 2.0 desktop.

use crate::clipboard;
use crate::git_sync;
use crate::overview::resolve_sync_dir;
use crate::state::resolve_state_dir;
use crate::state::now_rfc3339_local;
use gitmemo_core::services::content as core_content;
use gitmemo_core::storage::events::{ChangeEvent, ChangeScope};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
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
    let clipboard_item = MenuItem::with_id(
        app,
        "tray-clipboard",
        "Toggle clipboard capture",
        true,
        None::<&str>,
    )?;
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
        .on_menu_event(|app, event| match event.id.as_ref() {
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
