//! Shared path resolution and small blocking-task helpers for the Tauri layer.

use gitmemo_core::storage::files;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Resolve the per-device state directory for `sync_dir`.
///
/// Matches the content backend convention: `GITMEMO_STATE_DIR` wins; otherwise
/// use `files::metadata_dir_target(sync_dir)` so test/custom libraries keep a
/// self-contained `<library>/.metadata` and the canonical library uses the OS
/// app-data directory.
pub(crate) fn resolve_state_dir(sync_dir: &Path) -> PathBuf {
    if let Ok(dir) = std::env::var("GITMEMO_STATE_DIR") {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    files::metadata_dir_target(sync_dir)
}

pub(crate) fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("USERPROFILE")
                .filter(|value| !value.is_empty())
                .map(PathBuf::from)
        })
}

pub(crate) fn require_home_dir() -> Result<PathBuf, String> {
    home_dir().ok_or_else(|| "HOME/USERPROFILE not set".to_string())
}

pub(crate) async fn run_blocking<T, F>(work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

/// Write `content` to `path` through a sibling temp file + rename.
pub(crate) fn write_string_atomic(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let parent = path.parent().ok_or_else(|| "Invalid path".to_string())?;
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "Invalid path".to_string())?;
    let temp = parent.join(format!(".{name}.tmp-{}", std::process::id()));
    std::fs::write(&temp, content).map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    if path.exists() {
        let _ = std::fs::remove_file(path);
    }
    std::fs::rename(&temp, path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        e.to_string()
    })
}

pub(crate) fn system_time_rfc3339(time: std::time::SystemTime) -> String {
    let datetime: chrono::DateTime<chrono::Local> = time.into();
    datetime.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

pub(crate) fn now_rfc3339_local() -> String {
    chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

/// Reveal a file in the OS file manager (best effort).
pub(crate) fn reveal_in_file_manager(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("open")
            .arg("-R")
            .arg(path)
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err(format!("open -R exited with status {status}"))
        }
    }

    #[cfg(target_os = "windows")]
    {
        let status = gitmemo_core::platform::background_command("explorer.exe")
            .arg(format!("/select,{}", path.to_string_lossy()))
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err(format!("explorer.exe exited with status {status}"))
        }
    }

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let dir = if path.is_dir() {
            path.to_path_buf()
        } else {
            path.parent()
                .map(Path::to_path_buf)
                .ok_or_else(|| "Invalid file path".to_string())?
        };
        let status = Command::new("xdg-open")
            .arg(&dir)
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err(format!("xdg-open exited with status {status}"))
        }
    }
}
