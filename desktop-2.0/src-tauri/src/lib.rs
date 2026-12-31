mod overview;

use gitmemo_core::storage::events::{subscribe_changes, ChangeSubscription};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

struct ChangeSubscriptionState(Mutex<Option<ChangeSubscription>>);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            overview::get_overview,
            overview::commit_library_changes,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
