use crate::settings::load_settings_at;
use crate::state::resolve_state_dir;
use gitmemo_core::services::overview::{get_overview as read_overview, resolve_sync_dir as core_resolve_sync_dir, OverviewData};
use gitmemo_core::storage::git;
use serde::Serialize;
use std::path::{Path, PathBuf};

#[tauri::command]
pub async fn get_overview() -> Result<OverviewData, String> {
    tokio::task::spawn_blocking(|| {
        let mut overview = read_overview().map_err(|e| e.to_string())?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let settings = load_settings_at(&state_dir);
        overview.storage.clips_quota_gb = settings.clips_quota_gb as f64;
        Ok(overview)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

pub(crate) fn resolve_sync_dir() -> PathBuf {
    core_resolve_sync_dir()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitResult {
    pub committed: bool,
}

#[tauri::command]
pub async fn commit_library_changes(message: String) -> Result<CommitResult, String> {
    tokio::task::spawn_blocking(move || commit_library_changes_sync(&message))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn commit_library_changes_sync(message: &str) -> Result<CommitResult, String> {
    commit_library_changes_at(&resolve_sync_dir(), message)
}

fn commit_library_changes_at(sync_dir: &Path, message: &str) -> Result<CommitResult, String> {
    if !sync_dir.exists() {
        return Err(format!(
            "GitMemo library not found at {}",
            sync_dir.display()
        ));
    }
    let trimmed = message.trim();
    let commit_message = if trimmed.is_empty() {
        "chore: update library"
    } else {
        trimmed
    };
    let result = git::commit_only_with_options(
        sync_dir,
        commit_message,
        git::CommitOptions { notify: false },
    )
    .map_err(|e| e.to_string())?;
    Ok(CommitResult {
        committed: result.committed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use std::time::UNIX_EPOCH;

    #[test]
    fn commits_changes_in_a_repository() {
        let dir = std::env::temp_dir().join(format!(
            "gitmemo-2-commit-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let status = Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(&dir)
            .status()
            .unwrap();
        assert!(status.success());
        std::fs::write(dir.join("note.md"), "# first\n").unwrap();
        let first = commit_library_changes_at(&dir, "test: first commit").unwrap();
        assert!(first.committed);
        let second = commit_library_changes_at(&dir, "test: no changes").unwrap();
        assert!(!second.committed);
        std::fs::write(dir.join("note.md"), "# updated\n").unwrap();
        let third = commit_library_changes_at(&dir, "test: update").unwrap();
        assert!(third.committed);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
