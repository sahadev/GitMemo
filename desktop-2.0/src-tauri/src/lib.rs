mod app_meta;
mod cli;
mod clipboard;
mod content;
mod editor;
mod external_files;
mod git_sync;
mod import;
mod integrations;
mod overview;
mod runtime;
mod settings;
mod state;
mod tray;
mod unread;
mod vault;

use gitmemo_core::storage::events::{subscribe_changes, ChangeSubscription};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

struct ChangeSubscriptionState(Mutex<Option<ChangeSubscription>>);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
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
            clipboard::auto_start_if_enabled(app.handle());
            if let Err(error) = tray::setup_tray(app.handle()) {
                eprintln!("[gitmemo] tray unavailable: {error}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            overview::get_overview,
            overview::commit_library_changes,
            content::list_content,
            content::read_content,
            content::save_content,
            content::create_note,
            content::delete_content,
            content::undo_delete,
            content::set_favorite,
            content::list_favorites,
            content::search_content,
            content::save_clips_as_note,
            content::capture_conversations_now,
            content::list_clip_images,
            content::delete_clip_image,
            content::undo_delete_image,
            content::pending_clip_image_count,
            content::sync_clip_image,
            content::sync_pending_clip_images,
            settings::get_settings,
            settings::save_settings,
            settings::update_settings,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
