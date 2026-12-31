//! Unread tracking command wrappers around `gitmemo_core::services::unread`.

use crate::overview::resolve_sync_dir;
use crate::state::{resolve_state_dir, run_blocking};
use gitmemo_core::services::unread::{self, UnreadSnapshot};
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnreadCounts {
    pub counts: BTreeMap<String, usize>,
    pub total: usize,
}

#[tauri::command]
pub async fn get_unread_state() -> Result<UnreadSnapshot, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        unread::snapshot_all(&sync_dir, &state_dir)
    })
    .await
}

#[tauri::command]
pub async fn get_unread_counts() -> Result<UnreadCounts, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let snapshot = unread::snapshot_all(&sync_dir, &state_dir)?;
        let total = snapshot.counts.values().sum();
        Ok(UnreadCounts {
            counts: snapshot.counts,
            total,
        })
    })
    .await
}

#[tauri::command]
pub async fn mark_read(path: String) -> Result<(), String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        unread::mark_read(&sync_dir, &state_dir, &path)
    })
    .await
}

#[tauri::command]
pub async fn mark_folder_read(folder: String) -> Result<(), String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        unread::mark_folder_read(&sync_dir, &state_dir, &folder)
    })
    .await
}
