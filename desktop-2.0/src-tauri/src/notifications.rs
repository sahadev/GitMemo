//! Native desktop notifications for background sync/capture events.

use tauri::AppHandle;

#[tauri::command]
pub fn send_desktop_notification(
    app: AppHandle,
    title: String,
    body: Option<String>,
) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    let mut builder = app.notification().builder().title(title);
    if let Some(body) = body.filter(|value| !value.trim().is_empty()) {
        builder = builder.body(body);
    }
    builder.show().map_err(|e| e.to_string())
}
