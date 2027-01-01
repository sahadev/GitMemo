//! Editor / AI tool integration status and simple connect/disconnect actions.

use crate::overview::resolve_sync_dir;
use crate::settings::load_language_at;
use crate::state::{require_home_dir, resolve_state_dir, run_blocking};
use gitmemo_core::inject::{
    self, claude_md, cursor_rules, opencode_agents_md, opencode_command, opencode_mcp, save_skill,
    session_log_skill,
};
use gitmemo_core::utils::i18n::Lang;
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationStatus {
    pub id: String,
    pub label: String,
    pub connected: bool,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateIntegrationResult {
    pub editor: String,
    pub connected: bool,
    pub message: String,
}

fn opencode_dirs(home: &Path, primary: &Path, legacy: &Path) -> Vec<PathBuf> {
    let mut dirs = vec![primary.to_path_buf()];
    if legacy != primary {
        dirs.push(legacy.to_path_buf());
    }
    // Include the default XDG location even when tests pass another primary.
    let default_dir = home.join(".config").join("opencode");
    if !dirs.iter().any(|dir| dir == &default_dir) {
        dirs.push(default_dir);
    }
    let legacy_home = home.join(".opencode");
    if !dirs.iter().any(|dir| dir == &legacy_home) {
        dirs.push(legacy_home);
    }
    dirs
}

fn claude_connected(home: &Path) -> bool {
    let path = home.join(".claude").join("CLAUDE.md");
    std::fs::read_to_string(path)
        .map(|content| content.contains(claude_md::MARKER_START))
        .unwrap_or(false)
}

fn cursor_connected(home: &Path) -> bool {
    home.join(".cursor")
        .join("rules")
        .join("gitmemo.mdc")
        .is_file()
}

fn opencode_connected(dirs: &[PathBuf]) -> bool {
    dirs.iter().any(|dir| {
        opencode_agents_md::is_injected(&dir.join("AGENTS.md"))
            && opencode_command::is_installed(&dir.join("commands").join("save.md"))
    })
}

fn codex_has_data(home: &Path) -> bool {
    let dir = home.join(".codex");
    dir.join("history.jsonl").is_file() || dir.join("sessions").is_dir()
}

pub(crate) fn detect_integrations_at(
    home: &Path,
    opencode_primary: &Path,
    opencode_legacy: &Path,
) -> Vec<IntegrationStatus> {
    let opencode_dirs = opencode_dirs(home, opencode_primary, opencode_legacy);

    let claude_dir = home.join(".claude");
    let claude_ok = claude_connected(home);
    let claude_summary = if claude_ok {
        "CLAUDE.md instructions installed"
    } else if claude_dir.is_dir() {
        "Not connected"
    } else {
        "Claude folder not found"
    };

    let cursor_dir = home.join(".cursor");
    let cursor_ok = cursor_connected(home);
    let cursor_summary = if cursor_ok {
        "Cursor rules installed"
    } else if cursor_dir.is_dir() {
        "Not connected"
    } else {
        "Cursor folder not found"
    };

    let opencode_ok = opencode_connected(&opencode_dirs);
    let opencode_present = opencode_dirs.iter().any(|dir| dir.is_dir());
    let opencode_summary = if opencode_ok {
        "AGENTS.md rules and /save command installed"
    } else if opencode_present {
        "Not connected"
    } else {
        "OpenCode folder not found"
    };

    let codex_dir = home.join(".codex");
    let codex_ok = codex_dir.is_dir();
    let codex_summary = if !codex_ok {
        "Codex folder not found"
    } else if codex_has_data(home) {
        "Codex session capture enabled"
    } else {
        "Codex folder detected"
    };

    vec![
        IntegrationStatus {
            id: "claude".into(),
            label: "Claude Code".into(),
            connected: claude_ok,
            summary: claude_summary.into(),
        },
        IntegrationStatus {
            id: "cursor".into(),
            label: "Cursor".into(),
            connected: cursor_ok,
            summary: cursor_summary.into(),
        },
        IntegrationStatus {
            id: "opencode".into(),
            label: "OpenCode".into(),
            connected: opencode_ok,
            summary: opencode_summary.into(),
        },
        IntegrationStatus {
            id: "codex".into(),
            label: "Codex".into(),
            connected: codex_ok,
            summary: codex_summary.into(),
        },
    ]
}

fn remove_file_if_blank(path: &Path) {
    if path.exists() {
        if let Ok(content) = std::fs::read_to_string(path) {
            if content.trim().is_empty() {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

fn parse_action(action: &str) -> Result<bool, String> {
    match action.trim().to_ascii_lowercase().as_str() {
        "connect" | "enable" | "enabled" | "on" => Ok(true),
        "disconnect" | "disable" | "disabled" | "off" | "remove" => Ok(false),
        other => Err(format!("Unsupported action: {other}")),
    }
}

fn install_claude(home: &Path, sync_dir: &str, lang: Lang) -> Result<(), String> {
    let dir = home.join(".claude");
    claude_md::inject(&dir.join("CLAUDE.md"), sync_dir, lang).map_err(|e| e.to_string())?;
    let skills = dir.join("skills");
    save_skill::install(&skills).map_err(|e| e.to_string())?;
    session_log_skill::install(&skills.join("gitmemo-session-log"), sync_dir, lang)
        .map_err(|e| e.to_string())
}

fn remove_claude(home: &Path) -> Result<(), String> {
    let path = home.join(".claude").join("CLAUDE.md");
    claude_md::remove(&path).map_err(|e| e.to_string())?;
    remove_file_if_blank(&path);
    Ok(())
}

fn install_cursor(home: &Path, sync_dir: &str, lang: Lang) -> Result<(), String> {
    let dir = home.join(".cursor");
    cursor_rules::inject(&dir.join("rules").join("gitmemo.mdc"), sync_dir, lang)
        .map_err(|e| e.to_string())?;
    let skills = dir.join("skills");
    save_skill::install(&skills).map_err(|e| e.to_string())?;
    session_log_skill::install(&skills.join("gitmemo-session-log"), sync_dir, lang)
        .map_err(|e| e.to_string())
}

fn remove_cursor(home: &Path) -> Result<(), String> {
    let dir = home.join(".cursor");
    cursor_rules::remove(&dir.join("rules").join("gitmemo.mdc")).map_err(|e| e.to_string())?;
    let skills = dir.join("skills");
    for name in ["save", "gitmemo-session-log"] {
        let target = skills.join(name);
        if target.exists() {
            let _ = std::fs::remove_dir_all(target);
        }
    }
    Ok(())
}

fn install_opencode(
    opencode_dir: &Path,
    sync_dir: &str,
    lang: Lang,
) -> Result<(), String> {
    opencode_agents_md::inject(&opencode_dir.join("AGENTS.md"), sync_dir, lang)
        .map_err(|e| e.to_string())?;
    opencode_command::install(&opencode_dir.join("commands").join("save.md"))
        .map_err(|e| e.to_string())?;
    session_log_skill::install(
        &opencode_dir.join("skills").join("gitmemo-session-log"),
        sync_dir,
        lang,
    )
    .map_err(|e| e.to_string())?;
    opencode_mcp::register(
        &opencode_dir.join("opencode.json"),
        gitmemo_core::platform::gitmemo_binary_name(),
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn remove_opencode(opencode_dir: &Path) -> Result<(), String> {
    let agents = opencode_dir.join("AGENTS.md");
    opencode_agents_md::remove(&agents).map_err(|e| e.to_string())?;
    remove_file_if_blank(&agents);
    opencode_command::remove(&opencode_dir.join("commands").join("save.md"))
        .map_err(|e| e.to_string())?;
    let session_dir = opencode_dir.join("skills").join("gitmemo-session-log");
    if session_dir.exists() {
        let _ = std::fs::remove_dir_all(session_dir);
    }
    opencode_mcp::unregister(&opencode_dir.join("opencode.json")).map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn update_integration_at(
    home: &Path,
    opencode_primary: &Path,
    opencode_legacy: &Path,
    sync_dir: &Path,
    state_dir: &Path,
    editor: &str,
    action: &str,
) -> Result<UpdateIntegrationResult, String> {
    let connect = parse_action(action)?;
    let editor_id = editor.trim().to_ascii_lowercase();
    let lang = Lang::parse(&load_language_at(state_dir));
    let sync_dir_str = sync_dir.to_string_lossy().to_string();

    let (connected, message) = match editor_id.as_str() {
        "claude" => {
            if connect {
                install_claude(home, &sync_dir_str, lang)?;
                (true, "enabled")
            } else {
                remove_claude(home)?;
                (false, "disabled")
            }
        }
        "cursor" => {
            if connect {
                install_cursor(home, &sync_dir_str, lang)?;
                (true, "enabled")
            } else {
                remove_cursor(home)?;
                (false, "disabled")
            }
        }
        "opencode" => {
            let target = if opencode_primary.exists() {
                opencode_primary.to_path_buf()
            } else if opencode_legacy.exists() {
                opencode_legacy.to_path_buf()
            } else {
                opencode_primary.to_path_buf()
            };
            if connect {
                install_opencode(&target, &sync_dir_str, lang)?;
                (true, "enabled")
            } else {
                remove_opencode(&target)?;
                (false, "disabled")
            }
        }
        "codex" => {
            let exists = home.join(".codex").is_dir();
            if connect {
                (
                    exists,
                    if exists {
                        "Codex session capture is enabled automatically"
                    } else {
                        "Codex folder not found"
                    },
                )
            } else {
                (
                    exists,
                    "Codex session capture has no GitMemo files to remove",
                )
            }
        }
        other => return Err(format!("Unsupported editor: {other}")),
    };

    // Re-detect so callers get the same `connected` value the status command reports.
    let statuses = detect_integrations_at(home, opencode_primary, opencode_legacy);
    let detected = statuses
        .into_iter()
        .find(|status| status.id == editor_id)
        .map(|status| status.connected)
        .unwrap_or(connected);

    Ok(UpdateIntegrationResult {
        editor: editor_id,
        connected: detected,
        message: message.to_string(),
    })
}

pub(crate) fn production_opencode_paths(home: &Path) -> (PathBuf, PathBuf) {
    (
        inject::opencode_config_dir(),
        home.join(".opencode"),
    )
}

#[tauri::command]
pub async fn get_integrations_status() -> Result<Vec<IntegrationStatus>, String> {
    run_blocking(|| {
        let home = require_home_dir()?;
        let (primary, legacy) = production_opencode_paths(&home);
        Ok(detect_integrations_at(&home, &primary, &legacy))
    })
    .await
}

#[tauri::command]
pub async fn update_integration(
    editor: String,
    action: String,
) -> Result<UpdateIntegrationResult, String> {
    run_blocking(move || {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let (primary, legacy) = production_opencode_paths(&home);
        update_integration_at(
            &home,
            &primary,
            &legacy,
            &sync_dir,
            &state_dir,
            &editor,
            &action,
        )
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_home() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn detects_empty_home_as_disconnected() {
        let tmp = make_home();
        let home = tmp.path();
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");
        let statuses = detect_integrations_at(home, &primary, &legacy);
        assert_eq!(statuses.len(), 4);
        assert_eq!(
            statuses.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
            vec!["claude", "cursor", "opencode", "codex"]
        );
        assert!(statuses.iter().all(|status| !status.connected));
        assert_eq!(statuses[0].summary, "Claude folder not found");
    }

    #[test]
    fn detects_markers_in_real_config_files() {
        let tmp = make_home();
        let home = tmp.path();
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::write(
            home.join(".claude/CLAUDE.md"),
            format!("rules\n{}\nmore\n", claude_md::MARKER_START),
        )
        .unwrap();
        std::fs::create_dir_all(home.join(".cursor/rules")).unwrap();
        std::fs::write(home.join(".cursor/rules/gitmemo.mdc"), "rule").unwrap();
        let primary = home.join(".config/opencode");
        std::fs::create_dir_all(primary.join("commands")).unwrap();
        std::fs::write(
            primary.join("AGENTS.md"),
            format!("{}\nblock", claude_md::MARKER_START),
        )
        .unwrap();
        std::fs::write(primary.join("commands/save.md"), "save").unwrap();
        std::fs::create_dir_all(home.join(".codex")).unwrap();
        std::fs::write(home.join(".codex/history.jsonl"), "{}\n").unwrap();

        let legacy = home.join(".opencode");
        let statuses = detect_integrations_at(home, &primary, &legacy);
        assert!(statuses.iter().all(|status| status.connected));
        assert_eq!(statuses[2].summary, "AGENTS.md rules and /save command installed");
        assert_eq!(statuses[3].summary, "Codex session capture enabled");
    }

    #[test]
    fn update_integration_connects_and_disconnects_in_temp_home() {
        let tmp = make_home();
        let home = tmp.path();
        let sync_dir = tmp.path().join("library");
        let state_dir = tmp.path().join("state");
        std::fs::create_dir_all(&state_dir).unwrap();
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");

        let result =
            update_integration_at(home, &primary, &legacy, &sync_dir, &state_dir, "claude", "connect")
                .unwrap();
        assert!(result.connected);
        assert!(home.join(".claude/CLAUDE.md").is_file());
        assert!(home.join(".claude/skills/save/SKILL.md").is_file());
        assert!(home.join(".claude/skills/gitmemo-session-log/SKILL.md").is_file());

        let result = update_integration_at(
            home, &primary, &legacy, &sync_dir, &state_dir, "claude", "disconnect",
        )
        .unwrap();
        assert!(!result.connected);
        assert!(!home.join(".claude/CLAUDE.md").exists());

        let cursor =
            update_integration_at(home, &primary, &legacy, &sync_dir, &state_dir, "cursor", "connect")
                .unwrap();
        assert!(cursor.connected);
        assert!(home.join(".cursor/rules/gitmemo.mdc").is_file());
        let cursor = update_integration_at(
            home, &primary, &legacy, &sync_dir, &state_dir, "cursor", "disconnect",
        )
        .unwrap();
        assert!(!cursor.connected);
        assert!(!home.join(".cursor/rules/gitmemo.mdc").exists());

        let opencode = update_integration_at(
            home,
            &primary,
            &legacy,
            &sync_dir,
            &state_dir,
            "opencode",
            "connect",
        )
        .unwrap();
        assert!(opencode.connected);
        assert!(primary.join("AGENTS.md").is_file());
        assert!(primary.join("commands/save.md").is_file());
        assert!(primary.join("opencode.json").is_file());
        let opencode = update_integration_at(
            home,
            &primary,
            &legacy,
            &sync_dir,
            &state_dir,
            "opencode",
            "disable",
        )
        .unwrap();
        assert!(!opencode.connected);
        assert!(!primary.join("commands/save.md").exists());

        assert!(update_integration_at(
            home, &primary, &legacy, &sync_dir, &state_dir, "unknown", "connect"
        )
        .is_err());
        assert!(update_integration_at(
            home, &primary, &legacy, &sync_dir, &state_dir, "claude", "explode"
        )
        .is_err());
    }
}
