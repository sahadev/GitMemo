//! Standalone Quick Paste window lifecycle.
//!
//! The window is created hidden at startup, shown/focused by the global Quick
//! Paste shortcut (or the `toggle_quick_paste` command), and hidden again on
//! blur or close so it can be reused cheaply.

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const QUICK_PASTE_LABEL: &str = "quick-paste";
pub const EVENT_QUICK_PASTE_SHOWN: &str = "quick-paste-shown";

pub(crate) fn create_window(app: &AppHandle) -> tauri::Result<()> {
    if app.get_webview_window(QUICK_PASTE_LABEL).is_some() {
        return Ok(());
    }

    let window = WebviewWindowBuilder::new(
        app,
        QUICK_PASTE_LABEL,
        WebviewUrl::App("quick-paste.html".into()),
    )
    .title("Quick Paste")
    .inner_size(680.0, 460.0)
    .resizable(false)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .focused(false)
    .center()
    .build()?;

    let hide_handle = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Focused(false) => {
            let _ = hide_handle.hide();
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = hide_handle.hide();
        }
        _ => {}
    });

    Ok(())
}

fn show_window(app: &AppHandle, window: &tauri::WebviewWindow) -> Result<(), String> {
    window.center().map_err(|error| error.to_string())?;
    window.show().map_err(|error| error.to_string())?;
    window.unminimize().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())?;
    let _ = app.emit_to(QUICK_PASTE_LABEL, EVENT_QUICK_PASTE_SHOWN, ());
    Ok(())
}

/// Show and focus the Quick Paste window, or hide it when it is already
/// visible and focused.
pub(crate) fn toggle(app: &AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window(QUICK_PASTE_LABEL)
        .ok_or_else(|| "Quick Paste window is not available".to_string())?;
    let visible = window.is_visible().unwrap_or(false);
    let focused = window.is_focused().unwrap_or(false);
    if visible && focused {
        window.hide().map_err(|error| error.to_string())?;
    } else {
        show_window(app, &window)?;
    }
    Ok(())
}

#[tauri::command]
pub fn toggle_quick_paste(app: AppHandle) -> Result<(), String> {
    toggle(&app)
}
