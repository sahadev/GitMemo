//! Vault commands backed by `gitmemo_core::services::vault`.
//!
//! Vault storage lives in `<state_dir>/vault` — never inside the git-tracked
//! library directory.

use crate::overview::resolve_sync_dir;
use crate::settings::load_settings_at;
use crate::state::{resolve_state_dir, run_blocking};
use gitmemo_core::services::vault as core_vault;
use gitmemo_core::services::vault::{VaultEntryKind, VaultEntryMeta};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub enabled: bool,
    pub initialized: bool,
    pub locked: bool,
    pub entry_count: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntryDto {
    pub id: String,
    pub title: String,
    pub kind: VaultEntryKind,
    pub source: String,
    pub tags: Vec<String>,
    pub fingerprint: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntryDetailDto {
    pub id: String,
    pub title: String,
    pub kind: VaultEntryKind,
    pub source: String,
    pub tags: Vec<String>,
    pub fingerprint: String,
    pub created_at: String,
    pub updated_at: String,
    pub secret: String,
    pub note: String,
}

impl From<VaultEntryMeta> for VaultEntryDto {
    fn from(meta: VaultEntryMeta) -> Self {
        Self {
            id: meta.id,
            title: meta.title,
            kind: meta.kind,
            source: meta.source,
            tags: meta.tags,
            fingerprint: meta.fingerprint,
            created_at: meta.created_at,
            updated_at: meta.updated_at,
        }
    }
}

pub(crate) fn vault_dir(state_dir: &Path) -> PathBuf {
    state_dir.join("vault")
}

fn status_at(state_dir: &Path) -> VaultStatus {
    let info = core_vault::status(&vault_dir(state_dir));
    VaultStatus {
        enabled: load_settings_at(state_dir).vault_enabled,
        initialized: info.initialized,
        locked: info.locked,
        entry_count: info.entry_count,
    }
}

#[tauri::command]
pub async fn get_vault_status() -> Result<VaultStatus, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        Ok(status_at(&state_dir))
    })
    .await
}

#[tauri::command]
pub async fn init_vault(password: String) -> Result<VaultStatus, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        core_vault::init(&vault_dir(&state_dir), &password)?;
        Ok(status_at(&state_dir))
    })
    .await
}

#[tauri::command]
pub async fn unlock_vault(password: String) -> Result<VaultStatus, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        core_vault::unlock(&vault_dir(&state_dir), &password)?;
        Ok(status_at(&state_dir))
    })
    .await
}

#[tauri::command]
pub async fn lock_vault() -> Result<VaultStatus, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        core_vault::lock(&vault_dir(&state_dir))?;
        Ok(status_at(&state_dir))
    })
    .await
}

#[tauri::command]
pub async fn list_vault_entries() -> Result<Vec<VaultEntryDto>, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let entries = core_vault::list_entries(&vault_dir(&state_dir))?;
        Ok(entries.into_iter().map(VaultEntryDto::from).collect())
    })
    .await
}

#[tauri::command]
pub async fn reveal_vault_entry(id: String) -> Result<VaultEntryDetailDto, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let detail = core_vault::reveal_entry(&vault_dir(&state_dir), &id)?;
        Ok(VaultEntryDetailDto {
            id: detail.meta.id,
            title: detail.meta.title,
            kind: detail.meta.kind,
            source: detail.meta.source,
            tags: detail.meta.tags,
            fingerprint: detail.meta.fingerprint,
            created_at: detail.meta.created_at,
            updated_at: detail.meta.updated_at,
            secret: detail.secret,
            note: detail.note,
        })
    })
    .await
}

#[tauri::command]
pub async fn delete_vault_entry(id: String) -> Result<String, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        core_vault::delete_entry(&vault_dir(&state_dir), &id)?;
        Ok("ok".to_string())
    })
    .await
}
