mod app_meta;
mod autostart;
mod bootstrap;
mod cli;
mod clipboard;
mod config_sync;
mod crash_log;
mod content;
mod editor;
mod external_files;
mod git_queue;
mod git_sync;
mod thumbnails;
mod import;
mod notifications;
mod integrations;
mod oauth;
mod overview;
mod quick_paste;
mod runtime;
mod settings;
mod shortcuts;
mod state;
mod tray;
mod unread;
mod vault;

use gitmemo_core::storage::events::{subscribe_changes, ChangeSubscription};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

struct PendingOpenFiles(Mutex<Vec<String>>);
struct HiddenLaunch(bool);

fn supported_open_file(path: &PathBuf) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| matches!(ext.to_ascii_lowercase().as_str(), "md" | "markdown" | "mdx" | "mdc" | "txt"))
        .unwrap_or(false)
}

fn queue_open_file(app: &tauri::AppHandle, raw_path: String) {
    let path = PathBuf::from(raw_path.trim());
    if !supported_open_file(&path) {
        return;
    }
    let path_string = path.to_string_lossy().to_string();
    if let Some(state) = app.try_state::<PendingOpenFiles>() {
        if let Ok(mut pending) = state.0.lock() {
            if !pending.contains(&path_string) {
                pending.push(path_string.clone());
            }
        }
    }
    let _ = app.emit("system-open-file", path_string);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn open_file_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .filter_map(|arg| {
            let candidate = PathBuf::from(arg);
            let resolved = if candidate.is_absolute() {
                candidate
            } else {
                std::env::current_dir().ok()?.join(candidate)
            };
            if supported_open_file(&resolved) {
                Some(resolved.to_string_lossy().to_string())
            } else {
                None
            }
        })
        .collect()
}

#[tauri::command]
fn app_ready(app: tauri::AppHandle) -> Vec<String> {
    if let Some(state) = app.try_state::<PendingOpenFiles>() {
        if let Ok(mut pending) = state.0.lock() {
            return std::mem::take(&mut *pending);
        }
    }
    Vec::new()
}

struct ChangeSubscriptionState(Mutex<Option<ChangeSubscription>>);

#[tauri::command]
fn print_current_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let files = open_file_args(&args);
            if files.is_empty() {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            } else {
                for file in files {
                    queue_open_file(app, file);
                }
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(
                    |app: &tauri::AppHandle,
                     shortcut: &tauri_plugin_global_shortcut::Shortcut,
                     event: tauri_plugin_global_shortcut::ShortcutEvent| {
                        shortcuts::handle_shortcut_event(app, shortcut, event);
                    },
                )
                .build(),
        )
        .setup(|app| {
            crash_log::install_panic_hook();
            app.manage(PendingOpenFiles(Mutex::new(Vec::new())));
            let raw_args: Vec<String> = std::env::args().collect();
            let hidden_launch = raw_args.iter().any(|arg| arg == "--hidden");
            app.manage(HiddenLaunch(hidden_launch));
            let startup_files = open_file_args(&raw_args);
            for file in startup_files {
                if let Some(state) = app.try_state::<PendingOpenFiles>() {
                    if let Ok(mut pending) = state.0.lock() {
                        pending.push(file);
                    }
                }
            }
            let handle = app.handle().clone();
            let sync_dir = overview::resolve_sync_dir();
            let subscription = subscribe_changes(&sync_dir, move |event| {
                let _ = handle.emit("library-changed", event);
            });
            match subscription {
                Ok(subscription) => {
                    app.manage(ChangeSubscriptionState(Mutex::new(Some(subscription))));
                }
                Err(error) => {
                    eprintln!("[gitmemo] change subscription unavailable: {error}");
                    app.manage(ChangeSubscriptionState(Mutex::new(None)));
                }
            }
            git_queue::init(app.handle().clone());
            settings::apply_proxy_env();
            clipboard::auto_start_if_enabled(app.handle());
            if let Err(error) = quick_paste::create_window(app.handle()) {
                eprintln!("[gitmemo] quick paste window unavailable: {error}");
            }
            if let Err(error) = tray::setup_tray(app.handle()) {
                eprintln!("[gitmemo] tray unavailable: {error}");
            }
            // Shortcut registration marshals to the main thread and blocks, so it
            // must run off the setup/main thread after the event loop starts.
            let shortcut_handle = app.handle().clone();
            std::thread::spawn(move || shortcuts::register_from_settings(&shortcut_handle));
            // Pull remote changes and capture new AI conversations in the background.
            let startup_handle = app.handle().clone();
            std::thread::spawn(move || {
                let sync_dir = overview::resolve_sync_dir();
                if sync_dir.join(".git").exists() {
                    if gitmemo_core::services::startup::run_startup(
                        &sync_dir,
                        gitmemo_core::services::sync::StartupMode::Desktop,
                    )
                    .is_ok()
                    {
                        let event = gitmemo_core::storage::events::ChangeEvent {
                            scope: gitmemo_core::storage::events::ChangeScope::Library,
                            commit_id: None,
                            changed_paths: Vec::new(),
                            at: chrono::Local::now()
                                .to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
                        };
                        let _ = startup_handle.emit("library-changed", event);
                    }
                }
            });
            // Keep background capture/tray alive when the main window is closed.
            if let Some(window) = app.get_webview_window("main") {
                let window_to_hide = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = window_to_hide.hide();
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            overview::get_overview,
            overview::commit_library_changes,
            content::list_content,
            content::read_content,
            content::save_content,
            content::save_pasted_attachment,
            content::create_note,
            content::delete_content,
            content::delete_clips,
            content::save_image_to_local,
            content::copy_image_to_clipboard,
            content::undo_delete,
            content::set_favorite,
            content::list_favorites,
            content::search_content,
            content::save_clips_as_note,
            content::capture_conversations_now,
            config_sync::sync_config_snapshots,
            content::list_clip_images,
            content::read_clip_image,
            thumbnails::read_image_thumbnail,
            content::delete_clip_image,
            content::undo_delete_image,
            content::pending_clip_image_count,
            content::sync_clip_image,
            content::sync_pending_clip_images,
            print_current_window,
            app_ready,
            notifications::send_desktop_notification,
            runtime::install_app_update,
            crash_log::report_frontend_error,
            external_files::classify_external_open_target,
            external_files::set_external_file_starred,
            external_files::watch_external_file,
            external_files::stop_external_file_watch,
            clipboard::read_clipboard_text_raw,
            settings::get_settings,
            settings::save_settings,
            settings::update_settings,
            shortcuts::update_global_shortcuts,
            shortcuts::focus_main_window,
            quick_paste::toggle_quick_paste,
            git_sync::get_git_status,
            git_sync::sync_now,
            git_sync::test_remote,
            git_sync::get_sync_logs,
            git_sync::clear_sync_logs,
            git_sync::get_crash_logs,
            git_sync::clear_crash_logs,
            cli::get_cli_status,
            cli::detect_cli,
            integrations::get_integrations_status,
            integrations::update_integration,
            unread::get_unread_state,
            unread::get_unread_counts,
            unread::mark_read,
            unread::mark_folder_read,
            external_files::list_external_files,
            external_files::add_external_file,
            external_files::read_external_file,
            external_files::save_external_file,
            external_files::remove_external_file,
            external_files::clear_external_files,
            external_files::clear_missing_external_files,
            external_files::reveal_path,
            editor::get_editor_roots,
            editor::list_editor_directory,
            editor::read_editor_file,
            editor::save_editor_file,
            editor::create_editor_file,
            editor::create_editor_directory,
            editor::delete_editor_file,
            editor::resolve_editor_file_abs,
            editor::reveal_editor_file,
            vault::get_vault_status,
            vault::init_vault,
            vault::unlock_vault,
            vault::lock_vault,
            vault::list_vault_entries,
            vault::reveal_vault_entry,
            vault::delete_vault_entry,
            app_meta::get_app_meta,
            clipboard::get_clipboard_status,
            clipboard::start_clipboard_watch,
            clipboard::stop_clipboard_watch,
            clipboard::write_clipboard_text,
            clipboard::clear_clipboard_if_unchanged,
            clipboard::read_clipboard_now,
            clipboard::save_clipboard_text,
            clipboard::cleanup_clips,
            clipboard::get_cleanup_state,
            import::check_import_files,
            import::import_files,
            import::import_markdown_documents,
            runtime::set_remote,
            runtime::set_branch,
            runtime::get_ssh_public_key,
            runtime::reveal_content,
            runtime::check_for_updates,
            runtime::open_external_url,
            bootstrap::get_bootstrap_state,
            bootstrap::get_init_status,
            bootstrap::init_gitmemo,
            bootstrap::initialize_library,
            bootstrap::finalize_onboarding,
            bootstrap::scan_ssh_keys,
            bootstrap::generate_ssh_key,
            bootstrap::test_git_remote,
            oauth::oauth_get_client_status,
            oauth::oauth_save_client,
            oauth::oauth_github_start,
            oauth::oauth_github_poll,
            oauth::oauth_github_cancel,
            oauth::oauth_gitee_login,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app_handle, event| match event {
            tauri::RunEvent::Ready => {
                if let Some(state) = app_handle.try_state::<HiddenLaunch>() {
                    if state.0 {
                        if let Some(window) = app_handle.get_webview_window("main") {
                            let _ = window.hide();
                        }
                    }
                }
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows,
                ..
            } => {
                if !has_visible_windows {
                    if let Some(window) = app_handle.get_webview_window("main") {
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                }
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        queue_open_file(app_handle, path.to_string_lossy().to_string());
                    }
                }
            }
            _ => {}
        });
}
