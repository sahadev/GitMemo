//! External (out-of-library) local text files index and editor commands.
//!
//! The index file keeps the legacy `external-files-index.json` shape so the old
//! desktop app and 2.0 can read each other's entries.

use crate::overview::resolve_sync_dir;
use crate::state::{resolve_state_dir, reveal_in_file_manager, run_blocking, write_string_atomic};
use gitmemo_core::utils::title::extract_display_title;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::ffi::OsStr;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, UNIX_EPOCH};
use std::time::SystemTime;

const MAX_VIEW_BYTES: u64 = 8 * 1024 * 1024;
const MAX_INDEX_ENTRIES: usize = 200;
const INDEX_FILE_NAME: &str = "external-files-index.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ExternalFileRecord {
    file_path: String,
    file_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    parent_dir: String,
    exists: bool,
    last_opened_at: String,
    #[serde(default)]
    last_modified_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    starred: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalFileItem {
    pub path: String,
    pub name: String,
    pub parent: String,
    pub size_bytes: Option<u64>,
    pub modified_at: Option<String>,
    pub exists: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub starred: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalFileContent {
    pub path: String,
    pub content: String,
    pub modified_at: String,
    pub size_bytes: u64,
}

fn index_path(state_dir: &Path) -> PathBuf {
    state_dir.join(INDEX_FILE_NAME)
}

fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

fn modified_at(path: &Path) -> Option<String> {
    let meta = path.metadata().ok()?;
    let modified = meta.modified().ok()?;
    let dt: chrono::DateTime<chrono::Utc> = modified.into();
    Some(dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, false))
}

fn is_supported_external_file(abs_path: &Path) -> bool {
    abs_path
        .extension()
        .and_then(OsStr::to_str)
        .map(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "md" | "markdown" | "mdx" | "mdc" | "txt"
            )
        })
        .unwrap_or(false)
}

fn is_markdown_title_path(path: &Path) -> bool {
    path.extension().and_then(OsStr::to_str).is_some_and(|ext| {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "md" | "markdown" | "mdx" | "mdc"
        )
    })
}

fn read_display_title(path: &Path, rel_path: &str) -> Option<String> {
    if !is_markdown_title_path(path) || !path.is_file() {
        return None;
    }
    let file = std::fs::File::open(path).ok()?;
    let mut limited = file.take(64 * 1024);
    let mut bytes = Vec::new();
    limited.read_to_end(&mut bytes).ok()?;
    let content = String::from_utf8_lossy(&bytes);
    Some(extract_display_title(path, rel_path, &content))
}

fn read_index_at(state_dir: &Path) -> Result<Vec<ExternalFileRecord>, String> {
    let path = index_path(state_dir);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str::<Vec<ExternalFileRecord>>(&raw)
        .map_err(|e| format!("{}: {e}", path.display()))
}

fn write_index_at(state_dir: &Path, entries: &[ExternalFileRecord]) -> Result<(), String> {
    let json = serde_json::to_string_pretty(entries).map_err(|e| e.to_string())?;
    write_string_atomic(&index_path(state_dir), &json)
}

fn record_from_abs_path(abs_path: &Path, last_opened_at: String, starred: Option<bool>) -> ExternalFileRecord {
    let file_path = abs_path.to_string_lossy().into_owned();
    ExternalFileRecord {
        file_path: file_path.clone(),
        file_name: abs_path
            .file_name()
            .and_then(OsStr::to_str)
            .unwrap_or("file")
            .to_string(),
        title: read_display_title(abs_path, &file_path),
        parent_dir: abs_path
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default(),
        exists: abs_path.is_file(),
        last_opened_at,
        last_modified_at: modified_at(abs_path),
        starred,
    }
}

fn item_from_record(record: &ExternalFileRecord) -> ExternalFileItem {
    let path = PathBuf::from(&record.file_path);
    let size_bytes = if record.exists {
        path.metadata().ok().map(|meta| meta.len())
    } else {
        None
    };
    ExternalFileItem {
        path: record.file_path.clone(),
        name: record.file_name.clone(),
        parent: record.parent_dir.clone(),
        size_bytes,
        modified_at: record.last_modified_at.clone(),
        exists: record.exists,
        starred: record.starred,
    }
}

fn refresh_records_at(state_dir: &Path) -> Result<Vec<ExternalFileRecord>, String> {
    let entries = read_index_at(state_dir)?;
    let mut seen: HashSet<String> = HashSet::new();
    let mut refreshed: Vec<ExternalFileRecord> = Vec::with_capacity(entries.len());
    for mut entry in entries {
        let canonical = PathBuf::from(&entry.file_path)
            .canonicalize()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_else(|_| entry.file_path.clone());
        if !seen.insert(canonical.clone()) {
            continue;
        }
        entry.file_path = canonical;
        let path = PathBuf::from(&entry.file_path);
        entry.exists = path.is_file();
        entry.last_modified_at = modified_at(&path);
        if entry.exists {
            entry.title = read_display_title(&path, &entry.file_path);
        }
        if entry.file_name.is_empty() {
            entry.file_name = path
                .file_name()
                .and_then(OsStr::to_str)
                .unwrap_or("file")
                .to_string();
        }
        if entry.parent_dir.is_empty() {
            entry.parent_dir = path
                .parent()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_default();
        }
        refreshed.push(entry);
    }
    refreshed.sort_by(|a, b| {
        let a_key = a
            .last_modified_at
            .as_deref()
            .unwrap_or(a.last_opened_at.as_str());
        let b_key = b
            .last_modified_at
            .as_deref()
            .unwrap_or(b.last_opened_at.as_str());
        b_key
            .cmp(a_key)
            .then_with(|| a.file_name.cmp(&b.file_name))
            .then_with(|| a.file_path.cmp(&b.file_path))
    });
    write_index_at(state_dir, &refreshed)?;
    Ok(refreshed)
}

fn upsert_after_open(state_dir: &Path, abs_path: &Path) -> Result<ExternalFileRecord, String> {
    let mut entries = read_index_at(state_dir)?;
    let absolute = abs_path.to_string_lossy().into_owned();
    let existing = entries
        .iter()
        .find(|item| item.file_path == absolute)
        .cloned();
    let starred = existing.and_then(|item| item.starred);
    let entry = record_from_abs_path(abs_path, now_rfc3339(), starred);
    entries.retain(|item| item.file_path != entry.file_path);
    entries.insert(0, entry.clone());
    if entries.len() > MAX_INDEX_ENTRIES {
        entries.truncate(MAX_INDEX_ENTRIES);
    }
    write_index_at(state_dir, &entries)?;
    Ok(entry)
}

pub(crate) fn list_external_files_at(state_dir: &Path) -> Result<Vec<ExternalFileItem>, String> {
    let records = refresh_records_at(state_dir)?;
    Ok(records.iter().map(item_from_record).collect())
}

pub(crate) fn add_external_file_at(
    state_dir: &Path,
    path: &str,
) -> Result<ExternalFileItem, String> {
    let abs_path = PathBuf::from(path.trim())
        .canonicalize()
        .map_err(|e| format!("File not found: {e}"))?;
    if !abs_path.is_file() {
        return Err("Not a file".into());
    }
    if !is_supported_external_file(&abs_path) {
        return Err("Unsupported file type".into());
    }
    let record = upsert_after_open(state_dir, &abs_path)?;
    Ok(item_from_record(&record))
}

pub(crate) fn read_external_file_at(
    state_dir: &Path,
    path: &str,
) -> Result<ExternalFileContent, String> {
    let abs_path = PathBuf::from(path.trim())
        .canonicalize()
        .map_err(|e| format!("File not found: {e}"))?;
    if !abs_path.is_file() {
        return Err("Not a file".into());
    }
    if !is_supported_external_file(&abs_path) {
        return Err("Unsupported file type".into());
    }
    let meta = abs_path.metadata().map_err(|e| e.to_string())?;
    if meta.len() > MAX_VIEW_BYTES {
        return Err(format!(
            "File too large to preview ({} bytes; max {} MB). Open in an external editor.",
            meta.len(),
            MAX_VIEW_BYTES / 1024 / 1024
        ));
    }
    let bytes = std::fs::read(&abs_path).map_err(|e| e.to_string())?;
    let content = String::from_utf8_lossy(&bytes).into_owned();
    let record = upsert_after_open(state_dir, &abs_path)?;
    let modified = record.last_modified_at.unwrap_or_default();
    Ok(ExternalFileContent {
        path: record.file_path,
        content,
        modified_at: modified,
        size_bytes: meta.len(),
    })
}

pub(crate) fn save_external_file_at(
    state_dir: &Path,
    path: &str,
    content: &str,
) -> Result<ExternalFileItem, String> {
    let raw = path.trim();
    let abs_path = PathBuf::from(raw)
        .canonicalize()
        .map_err(|e| format!("File not found: {e}"))?;
    if !abs_path.is_file() {
        return Err("Not a file".into());
    }
    if !is_supported_external_file(&abs_path) {
        return Err("Unsupported file type".into());
    }
    let abs_string = abs_path.to_string_lossy().into_owned();
    let mut entries = read_index_at(state_dir)?;
    let index = entries.iter().position(|item| {
        item.file_path == raw
            || item.file_path == abs_string
            || PathBuf::from(&item.file_path)
                .canonicalize()
                .map(|candidate| candidate == abs_path)
                .unwrap_or(false)
    });
    let Some(index) = index else {
        return Err("File is not in the external files index".into());
    };
    std::fs::write(&abs_path, content).map_err(|e| e.to_string())?;
    let existing = entries.remove(index);
    let last_opened = if existing.last_opened_at.is_empty() {
        now_rfc3339()
    } else {
        existing.last_opened_at
    };
    let updated = record_from_abs_path(&abs_path, last_opened, existing.starred);
    entries.retain(|item| item.file_path != updated.file_path && item.file_path != raw);
    entries.insert(0, updated.clone());
    if entries.len() > MAX_INDEX_ENTRIES {
        entries.truncate(MAX_INDEX_ENTRIES);
    }
    write_index_at(state_dir, &entries)?;
    Ok(item_from_record(&updated))
}

pub(crate) fn remove_external_file_at(
    state_dir: &Path,
    path: &str,
) -> Result<Vec<ExternalFileItem>, String> {
    let raw = path.trim();
    let canonical = PathBuf::from(raw).canonicalize().ok();
    let mut entries = read_index_at(state_dir)?;
    entries.retain(|item| {
        if item.file_path == raw {
            return false;
        }
        if let Some(canonical) = &canonical {
            if PathBuf::from(&item.file_path).canonicalize().ok().as_ref() == Some(canonical) {
                return false;
            }
        }
        true
    });
    write_index_at(state_dir, &entries)?;
    let records = refresh_records_at(state_dir)?;
    Ok(records.iter().map(item_from_record).collect())
}

pub(crate) fn clear_external_files_at(state_dir: &Path) -> Result<Vec<ExternalFileItem>, String> {
    write_index_at(state_dir, &[])?;
    Ok(Vec::new())
}

pub(crate) fn clear_missing_external_files_at(
    state_dir: &Path,
) -> Result<Vec<ExternalFileItem>, String> {
    let records = refresh_records_at(state_dir)?;
    let existing: Vec<ExternalFileRecord> = records.into_iter().filter(|entry| entry.exists).collect();
    write_index_at(state_dir, &existing)?;
    Ok(existing.iter().map(item_from_record).collect())
}

fn migrate_legacy_index(state_dir: &Path) {
    let next = index_path(state_dir);
    if next.exists() {
        return;
    }
    let Some(home) = crate::state::home_dir() else {
        return;
    };
    let legacy = home
        .join(".gitmemo")
        .join("editor-anonymous")
        .join(INDEX_FILE_NAME);
    if !legacy.is_file() {
        return;
    }
    if let Ok(bytes) = std::fs::read(&legacy) {
        let _ = crate::state::write_string_atomic(
            &next,
            &String::from_utf8_lossy(&bytes),
        );
    }
}

#[tauri::command]
pub async fn list_external_files() -> Result<Vec<ExternalFileItem>, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        migrate_legacy_index(&state_dir);
        list_external_files_at(&state_dir)
    })
    .await
}

#[tauri::command]
pub async fn add_external_file(path: String) -> Result<ExternalFileItem, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        add_external_file_at(&state_dir, &path)
    })
    .await
}

#[tauri::command]
pub async fn read_external_file(path: String) -> Result<ExternalFileContent, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        read_external_file_at(&state_dir, &path)
    })
    .await
}

#[tauri::command]
pub async fn save_external_file(
    path: String,
    content: String,
) -> Result<ExternalFileItem, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        save_external_file_at(&state_dir, &path, &content)
    })
    .await
}

#[tauri::command]
pub async fn remove_external_file(path: String) -> Result<Vec<ExternalFileItem>, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        remove_external_file_at(&state_dir, &path)
    })
    .await
}

#[tauri::command]
pub async fn clear_external_files() -> Result<Vec<ExternalFileItem>, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        clear_external_files_at(&state_dir)
    })
    .await
}

#[tauri::command]
pub async fn clear_missing_external_files() -> Result<Vec<ExternalFileItem>, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        clear_missing_external_files_at(&state_dir)
    })
    .await
}


static EXTERNAL_WATCH_GENERATION: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalFileChangedEvent {
    pub file_path: String,
    pub exists: bool,
    pub last_modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalOpenTarget {
    pub kind: String,
    pub file_path: String,
    pub rel_path: Option<String>,
    pub page: Option<String>,
}

fn file_signature(path: &Path) -> Option<(u64, u128)> {
    let meta = path.metadata().ok()?;
    let modified = meta
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_millis();
    Some((meta.len(), modified))
}

#[tauri::command]
pub fn watch_external_file(file_path: String, app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Emitter;
    let trimmed = file_path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Invalid path".into());
    }
    let generation = EXTERNAL_WATCH_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || {
        let path = PathBuf::from(&trimmed);
        let mut last = file_signature(&path);
        loop {
            std::thread::sleep(Duration::from_millis(900));
            if EXTERNAL_WATCH_GENERATION.load(Ordering::SeqCst) != generation {
                break;
            }
            let current = file_signature(&path);
            if current != last {
                last = current.clone();
                let modified = current.and_then(|(_, millis)| {
                    let time = SystemTime::UNIX_EPOCH + Duration::from_millis(millis as u64);
                    let dt: chrono::DateTime<chrono::Utc> = time.into();
                    Some(dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, false))
                });
                let payload = ExternalFileChangedEvent {
                    file_path: trimmed.clone(),
                    exists: path.is_file(),
                    last_modified_at: modified,
                };
                let _ = app.emit("external-file-changed", payload);
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub fn stop_external_file_watch() {
    EXTERNAL_WATCH_GENERATION.fetch_add(1, Ordering::SeqCst);
}

#[tauri::command]
pub async fn set_external_file_starred(
    path: String,
    starred: bool,
) -> Result<ExternalFileItem, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let mut records = read_index_at(&state_dir)?;
        let Some(record) = records.iter_mut().find(|record| record.file_path == path) else {
            return Err("External file not found".into());
        };
        record.starred = Some(starred);
        let record_clone = record.clone();
        write_index_at(&state_dir, &records)?;
        Ok(item_from_record(&record_clone))
    })
    .await
}

#[tauri::command]
pub async fn classify_external_open_target(file_path: String) -> Result<ExternalOpenTarget, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let canonical_sync = sync_dir.canonicalize().unwrap_or_else(|_| sync_dir.clone());
        let candidate = PathBuf::from(file_path.trim());
        let resolved = candidate.canonicalize().unwrap_or(candidate.clone());
        if let Ok(rel) = resolved.strip_prefix(&canonical_sync) {
            let rel_string = rel.to_string_lossy().replace('\\', "/");
            let page = if rel_string.starts_with("conversations/") {
                "conversations"
            } else if rel_string.starts_with("clips/") {
                "clips"
            } else if rel_string.starts_with("imports/") || rel_string.starts_with("notes/imports/") {
                "imports"
            } else if rel_string.starts_with("claude-config/") || rel_string.starts_with("cursor-config/") {
                "config"
            } else {
                "notes"
            };
            return Ok(ExternalOpenTarget {
                kind: "sync".into(),
                file_path: file_path.clone(),
                rel_path: Some(rel_string),
                page: Some(page.to_string()),
            });
        }
        if !is_supported_external_file(&resolved) {
            return Ok(ExternalOpenTarget {
                kind: "unsupported".into(),
                file_path: file_path.clone(),
                rel_path: None,
                page: None,
            });
        }
        Ok(ExternalOpenTarget {
            kind: "external-file".into(),
            file_path: file_path.clone(),
            rel_path: None,
            page: Some("localfiles".into()),
        })
    })
    .await
}

#[tauri::command]
pub async fn reveal_path(path: String) -> Result<(), String> {
    run_blocking(move || {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Err("Invalid path".into());
        }
        reveal_in_file_manager(Path::new(trimmed))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn add_list_read_save_remove_roundtrip() {
        let tmp = tempfile::tempdir().unwrap();
        let state = tmp.path().join("state");
        let docs = tmp.path().join("docs");
        std::fs::create_dir_all(&docs).unwrap();
        let file = docs.join("note.md");
        std::fs::write(&file, "# Hello\n\nbody\n").unwrap();
        let file_str = file.to_string_lossy().to_string();

        let added = add_external_file_at(&state, &file_str).unwrap();
        assert_eq!(added.name, "note.md");
        assert!(added.exists);
        assert!(added.size_bytes.unwrap() > 0);
        assert!(added.modified_at.is_some());

        let listed = list_external_files_at(&state).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].path, added.path);

        // Legacy snake_case index fields are present on disk.
        let raw = std::fs::read_to_string(state.join(INDEX_FILE_NAME)).unwrap();
        assert!(raw.contains("\"file_path\""));
        assert!(raw.contains("\"file_name\""));
        assert!(raw.contains("\"parent_dir\""));
        assert!(raw.contains("\"last_opened_at\""));

        let content = read_external_file_at(&state, &file_str).unwrap();
        assert!(content.content.contains("# Hello"));
        assert_eq!(content.size_bytes, std::fs::metadata(&file).unwrap().len());

        let updated = save_external_file_at(&state, &added.path, "# Saved\n").unwrap();
        assert_eq!(updated.name, "note.md");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "# Saved\n");

        // Saving a file that is not indexed is rejected.
        let outside = docs.join("outside.md");
        std::fs::write(&outside, "x").unwrap();
        assert!(save_external_file_at(&state, &outside.to_string_lossy(), "y").is_err());

        // Removing from the index leaves the file on disk.
        let remaining = remove_external_file_at(&state, &added.path).unwrap();
        assert!(remaining.is_empty());
        assert!(file.is_file());
    }

    #[test]
    fn rejects_oversized_and_unsupported_files() {
        let tmp = tempfile::tempdir().unwrap();
        let state = tmp.path().join("state");
        let docs = tmp.path().join("docs");
        std::fs::create_dir_all(&docs).unwrap();

        let big = docs.join("big.md");
        let handle = std::fs::File::create(&big).unwrap();
        handle.set_len(MAX_VIEW_BYTES + 1).unwrap();
        drop(handle);
        let err = read_external_file_at(&state, &big.to_string_lossy()).unwrap_err();
        assert!(err.contains("File too large"));

        let binary = docs.join("image.png");
        std::fs::write(&binary, b"png").unwrap();
        assert!(read_external_file_at(&state, &binary.to_string_lossy()).is_err());
    }

    #[test]
    fn clear_missing_keeps_existing_entries() {
        let tmp = tempfile::tempdir().unwrap();
        let state = tmp.path().join("state");
        let docs = tmp.path().join("docs");
        std::fs::create_dir_all(&docs).unwrap();
        let keep = docs.join("keep.txt");
        let gone = docs.join("gone.txt");
        std::fs::write(&keep, "keep").unwrap();
        std::fs::write(&gone, "gone").unwrap();
        add_external_file_at(&state, &keep.to_string_lossy()).unwrap();
        add_external_file_at(&state, &gone.to_string_lossy()).unwrap();
        std::fs::remove_file(&gone).unwrap();

        let listed = list_external_files_at(&state).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed.iter().filter(|item| item.exists).count(), 1);

        let remaining = clear_missing_external_files_at(&state).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].name, "keep.txt");

        let cleared = clear_external_files_at(&state).unwrap();
        assert!(cleared.is_empty());
        assert!(list_external_files_at(&state).unwrap().is_empty());
    }
}
