//! System-wide global shortcuts backed by `tauri-plugin-global-shortcut`.
//!
//! The shortcuts are registered from the persisted desktop settings and
//! re-registered when settings change. Registration happens on a background
//! thread because the plugin dispatches OS registration to the main thread and
//! waits synchronously; calling it directly from app setup or the main thread
//! would deadlock.

use crate::overview::resolve_sync_dir;
use crate::settings::{load_settings_at, KeyboardShortcuts};
use crate::state::{resolve_state_dir, run_blocking};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

pub const EVENT_GLOBAL_SHORTCUT: &str = "global-shortcut";
pub const QUICK_PASTE_SHORTCUT: &str = "CmdOrCtrl+Shift+P";

const ACTION_GLOBAL_SEARCH: &str = "global_search";
#[allow(dead_code)]
const ACTION_APP_SEARCH: &str = "app_search";
#[allow(dead_code)]
const ACTION_QUICK_NOTE: &str = "quick_note";
const ACTION_QUICK_PASTE: &str = "quick_paste";

type ActionMap = HashMap<u32, &'static str>;

fn action_map() -> &'static Mutex<ActionMap> {
    static MAP: OnceLock<Mutex<ActionMap>> = OnceLock::new();
    MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RegisteredShortcut {
    pub action: String,
    pub accelerator: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutIssue {
    pub action: String,
    pub accelerator: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutRegistrationReport {
    pub registered: Vec<RegisteredShortcut>,
    pub issues: Vec<ShortcutIssue>,
}

#[derive(Clone, Serialize)]
struct GlobalShortcutPayload {
    action: &'static str,
}

fn canonical_modifier(token: &str) -> Option<&'static str> {
    match token.to_ascii_lowercase().as_str() {
        "cmdorctrl" | "cmdorcontrol" | "commandorctrl" | "commandorcontrol" => {
            Some("CommandOrControl")
        }
        "cmd" | "command" | "meta" | "super" => Some("Command"),
        "ctrl" | "control" => Some("Control"),
        "alt" | "option" => Some("Alt"),
        "shift" => Some("Shift"),
        _ => None,
    }
}

/// Normalize a frontend shortcut string (`CmdOrCtrl+Shift+G`) into an
/// accelerator accepted by `global-hotkey` and validate it by parsing.
pub(crate) fn normalize_accelerator(raw: &str) -> Result<Shortcut, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Shortcut is empty".to_string());
    }

    let mut parts: Vec<String> = Vec::new();
    let mut key_seen = false;
    for token in trimmed.split('+') {
        let token = token.trim();
        if token.is_empty() {
            return Err(format!("Invalid shortcut \"{raw}\""));
        }
        if let Some(modifier) = canonical_modifier(token) {
            if key_seen {
                return Err(format!("Modifiers must come before the key in \"{raw}\""));
            }
            if !parts.iter().any(|existing| existing == modifier) {
                parts.push(modifier.to_string());
            }
        } else {
            if key_seen {
                return Err(format!("Shortcut \"{raw}\" must have exactly one key"));
            }
            key_seen = true;
            parts.push(token.to_string());
        }
    }

    if !key_seen {
        return Err(format!("Shortcut \"{raw}\" is missing a key"));
    }

    let normalized = parts.join("+");
    normalized
        .parse::<Shortcut>()
        .map_err(|error| format!("Unsupported shortcut \"{raw}\": {error}"))
}

fn shortcut_candidates(shortcuts: &KeyboardShortcuts) -> [(&'static str, &str); 2] {
    // Only global search (and the dedicated Quick Paste window shortcut) are
    // OS-level hotkeys; app search / quick note stay in-app so common system
    // shortcuts like Cmd+K / Cmd+N are not stolen from other apps.
    [
        (ACTION_GLOBAL_SEARCH, shortcuts.global_search.as_str()),
        (ACTION_QUICK_PASTE, QUICK_PASTE_SHORTCUT),
    ]
}

fn focus_main(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

fn dispatch_action(app: &AppHandle, action: &'static str) {
    if action == ACTION_QUICK_PASTE {
        if let Err(error) = crate::quick_paste::toggle(app) {
            eprintln!("[gitmemo] quick paste window unavailable: {error}");
            focus_main(app);
            let _ = app.emit_to(
                "main",
                EVENT_GLOBAL_SHORTCUT,
                GlobalShortcutPayload { action },
            );
        }
        return;
    }

    focus_main(app);
    if let Err(error) = app.emit_to(
        "main",
        EVENT_GLOBAL_SHORTCUT,
        GlobalShortcutPayload { action },
    ) {
        eprintln!("[gitmemo] failed to emit global shortcut event: {error}");
    }
}

pub(crate) fn handle_shortcut_event(app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state != ShortcutState::Pressed {
        return;
    }
    let action = action_map()
        .lock()
        .ok()
        .and_then(|map| map.get(&shortcut.id()).copied());
    let Some(action) = action else {
        return;
    };
    dispatch_action(app, action);
}

/// Unregister every previously managed shortcut and register the current
/// global actions. Individual parse/registration failures are reported and
/// skipped so one bad or conflicting shortcut never blocks the others.
pub(crate) fn apply_shortcuts(
    app: &AppHandle,
    shortcuts: &KeyboardShortcuts,
) -> ShortcutRegistrationReport {
    let manager = app.global_shortcut();
    let mut report = ShortcutRegistrationReport::default();

    if let Err(error) = manager.unregister_all() {
        report.issues.push(ShortcutIssue {
            action: "all".to_string(),
            accelerator: String::new(),
            message: format!("Failed to reset existing shortcuts: {error}"),
        });
    }
    if let Ok(mut map) = action_map().lock() {
        map.clear();
    }

    for (action, raw) in shortcut_candidates(shortcuts) {
        let accelerator = raw.trim().to_string();
        let shortcut = match normalize_accelerator(raw) {
            Ok(shortcut) => shortcut,
            Err(message) => {
                report.issues.push(ShortcutIssue {
                    action: action.to_string(),
                    accelerator,
                    message,
                });
                continue;
            }
        };

        match manager.register(shortcut) {
            Ok(()) => {
                if let Ok(mut map) = action_map().lock() {
                    map.insert(shortcut.id(), action);
                }
                report.registered.push(RegisteredShortcut {
                    action: action.to_string(),
                    accelerator,
                });
            }
            Err(error) => {
                report.issues.push(ShortcutIssue {
                    action: action.to_string(),
                    accelerator,
                    message: error.to_string(),
                });
            }
        }
    }

    for issue in &report.issues {
        eprintln!(
            "[gitmemo] global shortcut {} ({}) skipped: {}",
            issue.action, issue.accelerator, issue.message
        );
    }

    report
}

/// Read the persisted settings and register the global shortcuts. Runs on a
/// background thread spawned from app setup.
pub(crate) fn register_from_settings(app: &AppHandle) {
    let sync_dir = resolve_sync_dir();
    let state_dir = resolve_state_dir(&sync_dir);
    let settings = load_settings_at(&state_dir);
    let _ = apply_shortcuts(app, &settings.shortcuts);
}

/// Best-effort re-registration after settings are saved; never fails the save.
pub(crate) fn apply_settings_shortcuts(app: &AppHandle, shortcuts: &KeyboardShortcuts) {
    let _ = apply_shortcuts(app, shortcuts);
}

#[tauri::command]
pub async fn update_global_shortcuts(
    app: AppHandle,
    shortcuts: KeyboardShortcuts,
) -> Result<ShortcutRegistrationReport, String> {
    run_blocking(move || Ok(apply_shortcuts(&app, &shortcuts))).await
}

#[tauri::command]
pub fn focus_main_window(app: AppHandle) {
    focus_main(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_global_shortcuts_parse() {
        for accelerator in [
            "CmdOrCtrl+Shift+G",
            "CmdOrCtrl+K",
            "CmdOrCtrl+N",
            "CmdOrCtrl+Shift+P",
        ] {
            let parsed = normalize_accelerator(accelerator).unwrap();
            assert!(parsed.id() != 0);
        }
    }

    #[test]
    fn normalizes_aliases_and_whitespace() {
        let from_alias = normalize_accelerator("CommandOrControl + Shift + g").unwrap();
        let from_default = normalize_accelerator("CmdOrCtrl+Shift+G").unwrap();
        assert_eq!(from_alias.id(), from_default.id());
    }

    #[test]
    fn rejects_invalid_accelerators() {
        assert!(normalize_accelerator("").is_err());
        assert!(normalize_accelerator("CmdOrCtrl+").is_err());
        assert!(normalize_accelerator("CmdOrCtrl+NotAKey").is_err());
        assert!(normalize_accelerator("G+Shift").is_err());
    }
}
