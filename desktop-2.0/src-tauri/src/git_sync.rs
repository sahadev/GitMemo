//! Git sync status, manual sync, remote check, sync logs and crash logs.

use crate::overview::resolve_sync_dir;
use crate::state::{now_rfc3339_local, resolve_state_dir, run_blocking, system_time_rfc3339};
use gitmemo_core::storage::git;
use gitmemo_core::utils::config::Config;
use gitmemo_core::utils::sanitize::{filter_sensitive, git_error_for_user};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const LOG_LIMIT: usize = 50;
const AUTO_SYNC_MESSAGE: &str = "auto: sync from desktop";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub initialized: bool,
    pub sync_dir: String,
    pub remote: String,
    pub branch: String,
    pub unpushed: usize,
    pub dirty_files: usize,
    pub behind: usize,
    pub last_commit_id: String,
    pub last_commit_msg: String,
    pub last_commit_time: String,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncNowResult {
    pub ok: bool,
    pub message: String,
    pub committed: bool,
    pub pushed: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub name: String,
    pub modified_at: String,
    pub content: String,
}

fn count_dirty_files(sync_dir: &Path) -> usize {
    let Ok(output) = gitmemo_core::platform::background_command("git")
        .args(["status", "--porcelain", "--untracked-files=all"])
        .current_dir(sync_dir)
        .output()
    else {
        return 0;
    };
    if !output.status.success() {
        return 0;
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter(|line| {
            line.len() >= 4
                && line.is_char_boundary(2)
                && !line[..2].trim().is_empty()
        })
        .count()
}

fn read_remote_and_branch(state_dir: &Path) -> (String, String) {
    let config_path = state_dir.join("config.toml");
    if !config_path.exists() {
        return (String::new(), String::new());
    }
    match Config::load(&config_path) {
        Ok(config) => (config.git.remote, config.git.branch),
        Err(_) => (String::new(), String::new()),
    }
}

pub(crate) fn git_status_at(sync_dir: &Path, state_dir: &Path) -> GitStatus {
    let initialized = sync_dir.exists();
    if !initialized {
        return GitStatus {
            initialized: false,
            sync_dir: sync_dir.to_string_lossy().to_string(),
            remote: String::new(),
            branch: String::new(),
            unpushed: 0,
            dirty_files: 0,
            behind: 0,
            last_commit_id: String::new(),
            last_commit_msg: String::new(),
            last_commit_time: String::new(),
            checked_at: String::new(),
        };
    }

    let (remote, branch) = read_remote_and_branch(state_dir);
    let (unpushed, behind) = git::ahead_behind(sync_dir).unwrap_or((0, 0));
    let dirty_files = count_dirty_files(sync_dir);
    let (last_commit_id, last_commit_msg, last_commit_time) = git::last_commit_info(sync_dir);
    let checked_at = now_rfc3339_local();

    GitStatus {
        initialized: true,
        sync_dir: sync_dir.to_string_lossy().to_string(),
        remote,
        branch,
        unpushed,
        dirty_files,
        behind,
        last_commit_id,
        last_commit_msg,
        last_commit_time,
        checked_at,
    }
}

pub(crate) fn sync_log_dir(state_dir: &Path) -> PathBuf {
    state_dir.join("sync_logs")
}

pub(crate) fn crash_log_dir(state_dir: &Path) -> PathBuf {
    state_dir.join("crash_logs")
}

pub(crate) fn write_sync_log_at(
    state_dir: &Path,
    operation: &str,
    ok: bool,
    message: &str,
    detail: Option<&str>,
) {
    let dir = sync_log_dir(state_dir);
    let _ = std::fs::create_dir_all(&dir);

    let now = chrono::Local::now();
    let filename = now.format("sync_%Y-%m-%d_%H-%M-%S_%3f.log").to_string();
    let path = dir.join(filename);

    let mut content = format!(
        "=== GitMemo Sync Log ===\nTime: {}\nOperation: {}\nResult: {}\nVersion: {}\nOS: {}/{}\n\nMessage:\n{}\n",
        now.to_rfc3339(),
        filter_sensitive(operation),
        if ok { "success" } else { "failed" },
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        filter_sensitive(message),
    );
    if let Some(detail) = detail.filter(|value| !value.trim().is_empty()) {
        content.push_str("\nDetail:\n");
        content.push_str(&filter_sensitive(detail));
        content.push('\n');
    }
    let _ = std::fs::write(path, content);
}

pub(crate) fn sync_now_at(sync_dir: &Path, state_dir: &Path) -> Result<SyncNowResult, String> {
    if !sync_dir.exists() {
        return Err(format!(
            "GitMemo library not found at {}",
            sync_dir.display()
        ));
    }

    match git::commit_and_push(sync_dir, AUTO_SYNC_MESSAGE) {
        Ok(result) if result.push_error.is_some() => {
            let message = git_error_for_user(result.push_error.unwrap_or_default());
            write_sync_log_at(state_dir, "manual sync", false, &message, None);
            Ok(SyncNowResult {
                ok: false,
                message,
                committed: result.committed,
                pushed: false,
            })
        }
        Ok(result) => {
            let has_remote = git::has_remote(sync_dir);
            let message = if !has_remote {
                if result.committed {
                    "Saved locally"
                } else {
                    "No changes"
                }
            } else if result.committed {
                "Synced"
            } else if result.pushed {
                "Pushed"
            } else {
                "No changes"
            };
            Ok(SyncNowResult {
                ok: true,
                message: message.to_string(),
                committed: result.committed,
                pushed: result.pushed,
            })
        }
        Err(error) => {
            let message = git_error_for_user(error.to_string());
            write_sync_log_at(state_dir, "manual sync", false, &message, None);
            Ok(SyncNowResult {
                ok: false,
                message,
                committed: false,
                pushed: false,
            })
        }
    }
}

pub(crate) fn test_remote_at(sync_dir: &Path, state_dir: &Path) -> Result<String, String> {
    if !sync_dir.exists() {
        return Err("GitMemo library not found".to_string());
    }
    if !git::has_remote(sync_dir) {
        return Err("No remote configured".to_string());
    }
    match git::test_remote(sync_dir) {
        Ok(()) => Ok("Sync OK".to_string()),
        Err(error) => {
            let message = format!("Push failed: {}", git_error_for_user(error.to_string()));
            write_sync_log_at(state_dir, "test remote", false, &message, None);
            Err(message)
        }
    }
}

fn read_log_entries(
    dir: &Path,
    matcher: fn(&str) -> bool,
) -> Result<Vec<LogEntry>, String> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut entries: Vec<(SystemTime, LogEntry)> = std::fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let path = entry.path();
            if !path.is_file() {
                return None;
            }
            let name = path.file_name()?.to_string_lossy().to_string();
            if !matcher(&name) {
                return None;
            }
            let modified = path
                .metadata()
                .ok()
                .and_then(|meta| meta.modified().ok())
                .unwrap_or(SystemTime::UNIX_EPOCH);
            let content = std::fs::read_to_string(&path).ok()?;
            Some((
                modified,
                LogEntry {
                    name,
                    modified_at: system_time_rfc3339(modified),
                    content,
                },
            ))
        })
        .collect();

    entries.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.name.cmp(&a.1.name))
    });
    entries.truncate(LOG_LIMIT);
    Ok(entries.into_iter().map(|(_, entry)| entry).collect())
}

pub(crate) fn get_sync_logs_at(state_dir: &Path) -> Result<Vec<LogEntry>, String> {
    read_log_entries(&sync_log_dir(state_dir), |name| {
        name.ends_with(".log")
    })
}

pub(crate) fn clear_sync_logs_at(state_dir: &Path) -> Result<String, String> {
    let dir = sync_log_dir(state_dir);
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok("cleared".to_string())
}

pub(crate) fn get_crash_logs_at(state_dir: &Path) -> Result<Vec<LogEntry>, String> {
    read_log_entries(&crash_log_dir(state_dir), |name| {
        name.starts_with("crash_") && name.ends_with(".log")
    })
}

pub(crate) fn clear_crash_logs_at(state_dir: &Path) -> Result<String, String> {
    let dir = crash_log_dir(state_dir);
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok("cleared".to_string())
}

#[tauri::command]
pub async fn get_git_status() -> Result<GitStatus, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        Ok(git_status_at(&sync_dir, &state_dir))
    })
    .await
}

#[tauri::command]
pub async fn sync_now() -> Result<SyncNowResult, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        sync_now_at(&sync_dir, &state_dir)
    })
    .await
}

#[tauri::command]
pub async fn test_remote() -> Result<String, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        test_remote_at(&sync_dir, &state_dir)
    })
    .await
}

#[tauri::command]
pub async fn get_sync_logs() -> Result<Vec<LogEntry>, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        get_sync_logs_at(&state_dir)
    })
    .await
}

#[tauri::command]
pub async fn clear_sync_logs() -> Result<String, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        clear_sync_logs_at(&state_dir)
    })
    .await
}

#[tauri::command]
pub async fn get_crash_logs() -> Result<Vec<LogEntry>, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        get_crash_logs_at(&state_dir)
    })
    .await
}

#[tauri::command]
pub async fn clear_crash_logs() -> Result<String, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        clear_crash_logs_at(&state_dir)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn init_repo(dir: &Path) {
        std::fs::create_dir_all(dir).unwrap();
        let status = Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(dir)
            .status()
            .unwrap();
        assert!(status.success());
        let status = Command::new("git")
            .args(["config", "user.email", "test@example.com"])
            .current_dir(dir)
            .status()
            .unwrap();
        assert!(status.success());
        let status = Command::new("git")
            .args(["config", "user.name", "Test"])
            .current_dir(dir)
            .status()
            .unwrap();
        assert!(status.success());
    }

    #[test]
    fn status_on_missing_repo_reports_uninitialized() {
        let tmp = tempfile::tempdir().unwrap();
        let status = git_status_at(&tmp.path().join("missing"), tmp.path());
        assert!(!status.initialized);
        assert_eq!(status.unpushed, 0);
        assert_eq!(status.dirty_files, 0);
    }

    #[test]
    fn status_and_local_sync_work_without_a_remote() {
        let tmp = tempfile::tempdir().unwrap();
        let library = tmp.path().join("library");
        let state = tmp.path().join("state");
        std::fs::create_dir_all(&state).unwrap();
        init_repo(&library);
        std::fs::write(library.join("note.md"), "# first\n").unwrap();
        std::fs::write(
            state.join("config.toml"),
            "[git]\nremote = \"\"\nbranch = \"main\"\n",
        )
        .unwrap();

        let before = git_status_at(&library, &state);
        assert!(before.initialized);
        assert_eq!(before.branch, "main");
        assert_eq!(before.remote, "");
        assert_eq!(before.dirty_files, 1);
        assert_eq!(before.last_commit_id, "");

        let result = sync_now_at(&library, &state).unwrap();
        assert!(result.ok);
        assert!(result.committed);
        assert!(!result.pushed);
        assert_eq!(result.message, "Saved locally");

        let after = git_status_at(&library, &state);
        assert_eq!(after.dirty_files, 0);
        assert_eq!(after.last_commit_id.len(), 7);
        assert_eq!(after.last_commit_msg, "auto: sync from desktop");
        assert!(!after.last_commit_time.is_empty());

        let second = sync_now_at(&library, &state).unwrap();
        assert!(second.ok);
        assert!(!second.committed);
        assert_eq!(second.message, "No changes");
    }

    #[test]
    fn sync_logs_are_newest_first_and_clearable() {
        let tmp = tempfile::tempdir().unwrap();
        let state = tmp.path();
        write_sync_log_at(state, "manual sync", false, "boom", Some("detail"));
        std::thread::sleep(std::time::Duration::from_millis(5));
        write_sync_log_at(state, "test remote", true, "ok", None);

        let logs = get_sync_logs_at(state).unwrap();
        assert_eq!(logs.len(), 2);
        assert!(logs[0].content.contains("Operation: test remote"));
        assert!(logs[1].content.contains("Operation: manual sync"));
        assert!(!logs[0].modified_at.is_empty());

        assert_eq!(clear_sync_logs_at(state).unwrap(), "cleared");
        assert!(get_sync_logs_at(state).unwrap().is_empty());
    }

    #[test]
    fn crash_logs_read_crash_entries_only() {
        let tmp = tempfile::tempdir().unwrap();
        let state = tmp.path();
        let dir = crash_log_dir(state);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("crash_2026-01-01_10-00-00.log"), "crash one").unwrap();
        std::fs::write(dir.join("crash_2026-01-02_10-00-00.log"), "crash two").unwrap();
        std::fs::write(dir.join("latest.log"), "aggregate").unwrap();

        let logs = get_crash_logs_at(state).unwrap();
        assert_eq!(logs.len(), 2);
        assert!(logs[0].name >= logs[1].name);
        assert_eq!(clear_crash_logs_at(state).unwrap(), "cleared");
        assert!(get_crash_logs_at(state).unwrap().is_empty());
    }
}
