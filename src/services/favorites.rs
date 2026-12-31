//! Favorites stored as `favorites/items/<sha256(target_id)>.json` in the library.
//!
//! The on-disk format matches the legacy desktop implementation: snake_case
//! JSON fields and one file per favorite target, so older clients can still read
//! the same directory. Command-facing DTOs use camelCase.

use crate::storage::git;
use crate::utils::title::extract_display_title;
use anyhow::Result;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const FAVORITES_DIR: &str = "favorites";
const FAVORITES_ITEMS_DIR: &str = "items";
const LEGACY_SYNC_FAVORITES_FILE: &str = "index.json";
const FAVORITE_HEAD_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FavoriteRecord {
    pub target_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rel_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub absolute_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default)]
    pub source_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub favorited_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteEntry {
    pub target_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rel_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub absolute_path: Option<String>,
    pub source_type: String,
    pub source: String,
    pub title: String,
    pub preview: String,
    pub exists: bool,
    pub is_external: bool,
    pub favorited_at: String,
    pub modified_at: String,
    pub modified_ts: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetFavoriteResult {
    pub path: String,
    pub favorite: bool,
    pub committed: bool,
}

fn favorites_items_dir(sync_dir: &Path) -> PathBuf {
    sync_dir.join(FAVORITES_DIR).join(FAVORITES_ITEMS_DIR)
}

fn legacy_sync_favorites_path(sync_dir: &Path) -> PathBuf {
    sync_dir
        .join(FAVORITES_DIR)
        .join(LEGACY_SYNC_FAVORITES_FILE)
}

fn local_iso(now: &chrono::DateTime<chrono::Local>) -> String {
    now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

/// Normalize a repository-relative path, rejecting absolute paths and `..`.
pub fn normalize_rel_path(input: &str) -> Result<String, String> {
    let trimmed = input.trim().replace('\\', "/");
    if trimmed.is_empty() || Path::new(&trimmed).is_absolute() || trimmed.starts_with('/') {
        return Err("Invalid path".into());
    }
    let mut parts = Vec::new();
    for component in Path::new(&trimmed).components() {
        match component {
            std::path::Component::Normal(part) => {
                let part = part.to_string_lossy();
                if part.is_empty() {
                    return Err("Invalid path".into());
                }
                parts.push(part.into_owned());
            }
            std::path::Component::CurDir => {}
            _ => return Err("Invalid path".into()),
        }
    }
    if parts.is_empty() {
        return Err("Invalid path".into());
    }
    Ok(parts.join("/"))
}

fn normalize_absolute_path(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("Invalid path".into());
    }
    let path = PathBuf::from(trimmed);
    if !path.is_absolute() {
        return Err("Invalid path".into());
    }
    Ok(path
        .canonicalize()
        .unwrap_or(path)
        .to_string_lossy()
        .into_owned())
}

fn target_id_for_rel(rel_path: &str) -> String {
    format!("sync:{}", rel_path)
}

fn target_id_for_abs(abs_path: &str) -> String {
    format!("file:{}", abs_path)
}

pub fn favorite_file_name(target_id: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(target_id.as_bytes());
    format!("{:x}.json", hasher.finalize())
}

fn favorite_item_path(sync_dir: &Path, target_id: &str) -> PathBuf {
    favorites_items_dir(sync_dir).join(favorite_file_name(target_id))
}

pub fn infer_source_type(rel_path: Option<&str>, absolute_path: Option<&str>, source_type: Option<&str>) -> String {
    if let Some(source_type) = source_type {
        if !source_type.trim().is_empty() {
            return source_type.trim().to_string();
        }
    }
    if let Some(path) = rel_path {
        if path.starts_with("conversations/") {
            return "conversation".into();
        }
        if path.starts_with("clips/") {
            return "clip".into();
        }
        if path.starts_with("plans/") || path.starts_with("notes/plan/") {
            return "plan".into();
        }
        if path.starts_with("imports/") || path.starts_with("notes/imports/") || path.starts_with("notes/import/") {
            return "import".into();
        }
        if path.starts_with("claude-config/") || path.starts_with("cursor-config/") {
            return "config".into();
        }
        if path.starts_with("notes/") {
            return "note".into();
        }
    }
    if absolute_path.is_some() {
        return "external".into();
    }
    "unknown".into()
}

fn source_label_for_record(record: &FavoriteRecord) -> String {
    if record.source_type == "external" || record.rel_path.is_none() {
        return "External".to_string();
    }
    let rel = record.rel_path.as_deref().unwrap_or_default();
    if rel.starts_with("conversations/") {
        let rest = rel.strip_prefix("conversations/").unwrap_or("");
        return match rest.split('/').next().unwrap_or("") {
            "claude-code" | "claude" => "Claude Code".to_string(),
            "codex" => "Codex".to_string(),
            _ => "Conversation".to_string(),
        };
    }
    if rel.starts_with("clips/") {
        return "Clipboard".to_string();
    }
    if rel.starts_with("plans/claude") {
        return "Claude Plan".to_string();
    }
    if rel.starts_with("plans/cursor") {
        return "Cursor Plan".to_string();
    }
    if rel.starts_with("plans/") || rel.starts_with("notes/plan/") {
        return "Plan".to_string();
    }
    if rel.starts_with("imports/") || rel.starts_with("notes/imports/") || rel.starts_with("notes/import/") {
        return "Imported".to_string();
    }
    if rel.starts_with("claude-config/") {
        return "Claude Code".to_string();
    }
    if rel.starts_with("cursor-config/") {
        return "Cursor".to_string();
    }
    if rel.starts_with("notes/manual/") {
        return "Manual".to_string();
    }
    if rel.starts_with("notes/scratch/") {
        return "Scratch".to_string();
    }
    match record.source_type.as_str() {
        "conversation" => "Conversation",
        "clip" => "Clipboard",
        "plan" => "Plan",
        "import" => "Imported",
        "config" => "Config",
        "note" => "Note",
        _ => "File",
    }
    .to_string()
}

fn read_file_head(path: &Path) -> String {
    use std::io::Read;
    let Ok(file) = std::fs::File::open(path) else {
        return String::new();
    };
    let mut limited = file.take(FAVORITE_HEAD_BYTES);
    let mut buf = Vec::new();
    if limited.read_to_end(&mut buf).is_err() {
        return String::new();
    }
    String::from_utf8_lossy(&buf).into_owned()
}

fn markdown_body(content: &str) -> &str {
    let content = content.trim_start_matches('\u{feff}');
    if !content.starts_with("---") {
        return content;
    }
    let Some(rest) = content.strip_prefix("---") else {
        return content;
    };
    let rest = rest.strip_prefix('\r').unwrap_or(rest);
    let Some(rest) = rest.strip_prefix('\n') else {
        return content;
    };
    let Some(end) = rest.find("\n---") else {
        return content;
    };
    let body = &rest[end + 4..];
    body.strip_prefix("\r\n")
        .or_else(|| body.strip_prefix('\n'))
        .unwrap_or(body)
}

fn preview_from_content(content: &str) -> String {
    markdown_body(content)
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .take(3)
        .collect::<Vec<_>>()
        .join("\n")
        .chars()
        .take(200)
        .collect()
}

fn fallback_title(path: &str) -> String {
    Path::new(path)
        .file_stem()
        .or_else(|| Path::new(path).file_name())
        .map(|value| value.to_string_lossy().to_string())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| path.to_string())
}

fn is_markdownish(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "md" | "markdown" | "mdx" | "mdc"
            )
        })
}

fn system_time_millis(time: std::time::SystemTime) -> i64 {
    time.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn modified_at_iso(path: &Path) -> Option<String> {
    let modified = path.metadata().ok()?.modified().ok()?;
    let dt: chrono::DateTime<chrono::Local> = modified.into();
    Some(dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, false))
}

fn read_record_from_path(path: &Path) -> Result<FavoriteRecord, String> {
    let raw = std::fs::read_to_string(path).map_err(|e| format!("{}: {}", path.display(), e))?;
    serde_json::from_str::<FavoriteRecord>(&raw).map_err(|e| format!("{}: {}", path.display(), e))
}

fn read_legacy_records_from_path(path: &Path) -> Result<Vec<FavoriteRecord>, String> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = std::fs::read_to_string(path).map_err(|e| format!("{}: {}", path.display(), e))?;
    if raw.trim().is_empty() {
        return Ok(Vec::new());
    }
    serde_json::from_str::<Vec<FavoriteRecord>>(&raw)
        .map_err(|e| format!("{}: {}", path.display(), e))
}

fn load_item_records(sync_dir: &Path) -> Result<Vec<FavoriteRecord>, String> {
    let dir = favorites_items_dir(sync_dir);
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut records = Vec::new();
    for entry in std::fs::read_dir(&dir).map_err(|e| format!("{}: {}", dir.display(), e))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        match read_record_from_path(&path) {
            Ok(record) => records.push(record),
            Err(err) => eprintln!("[gitmemo] favorite record skipped: {err}"),
        }
    }
    Ok(records)
}

/// Merged, de-duplicated favorite records (items take precedence over legacy).
pub fn load_records(sync_dir: &Path) -> Result<Vec<FavoriteRecord>, String> {
    let mut merged = BTreeMap::<String, FavoriteRecord>::new();
    for record in read_legacy_records_from_path(&legacy_sync_favorites_path(sync_dir))? {
        merged.insert(record.target_id.clone(), record);
    }
    for record in load_item_records(sync_dir)? {
        merged.insert(record.target_id.clone(), record);
    }
    Ok(merged.into_values().collect())
}

/// Repository-relative paths of all internal favorites.
pub fn favorite_rel_path_set(sync_dir: &Path) -> HashSet<String> {
    let mut set = HashSet::new();
    let Ok(records) = load_records(sync_dir) else {
        return set;
    };
    for record in records {
        if let Some(rel) = record.rel_path {
            if let Ok(normalized) = normalize_rel_path(&rel) {
                set.insert(normalized);
            }
        }
    }
    set
}

fn resolve_record_path(sync_dir: &Path, record: &FavoriteRecord) -> Option<PathBuf> {
    if let Some(rel_path) = record.rel_path.as_deref() {
        let normalized = normalize_rel_path(rel_path).ok()?;
        return Some(sync_dir.join(normalized));
    }
    record.absolute_path.as_deref().map(PathBuf::from)
}

fn entry_from_record(sync_dir: &Path, record: FavoriteRecord) -> FavoriteEntry {
    let path = resolve_record_path(sync_dir, &record);
    let exists = path.as_ref().is_some_and(|path| path.is_file());
    let head = path
        .as_ref()
        .filter(|path| path.is_file())
        .map(|path| read_file_head(path))
        .unwrap_or_default();
    let modified_dt = path
        .as_ref()
        .and_then(|path| path.metadata().ok())
        .and_then(|meta| meta.modified().ok());
    let source_modified_iso = modified_dt.map(|time| {
        let dt: chrono::DateTime<chrono::Local> = time.into();
        dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
    });
    let source_modified_ts = modified_dt.map(system_time_millis).unwrap_or(0);
    let title = if exists && !head.is_empty() {
        let display_path = record
            .rel_path
            .as_deref()
            .or(record.absolute_path.as_deref())
            .unwrap_or_default();
        if record.rel_path.is_some() || is_markdownish(path.as_deref().unwrap_or(Path::new(""))) {
            extract_display_title(
                path.as_deref().unwrap_or(Path::new(display_path)),
                display_path,
                &head,
            )
        } else {
            record
                .title
                .clone()
                .unwrap_or_else(|| fallback_title(display_path))
        }
    } else {
        record
            .title
            .clone()
            .or_else(|| {
                record
                    .rel_path
                    .as_deref()
                    .or(record.absolute_path.as_deref())
                    .map(fallback_title)
            })
            .unwrap_or_else(|| record.target_id.clone())
    };
    let favorited_at = record
        .favorited_at
        .clone()
        .or_else(|| modified_at_iso(&favorite_item_path(sync_dir, &record.target_id)))
        .or_else(|| source_modified_iso.clone())
        .unwrap_or_default();
    let modified_at = source_modified_iso.unwrap_or_else(|| favorited_at.clone());
    let is_external = record.rel_path.is_none();
    let source = source_label_for_record(&record);

    FavoriteEntry {
        target_id: record.target_id,
        rel_path: record.rel_path,
        absolute_path: record.absolute_path,
        source_type: record.source_type,
        source,
        title,
        preview: if exists { preview_from_content(&head) } else { String::new() },
        exists,
        is_external,
        favorited_at,
        modified_at,
        modified_ts: source_modified_ts,
    }
}

pub fn list_favorites_at(sync_dir: &Path) -> Result<Vec<FavoriteEntry>, String> {
    if !sync_dir.exists() {
        return Ok(Vec::new());
    }
    let mut entries: Vec<FavoriteEntry> = load_records(sync_dir)?
        .into_iter()
        .map(|record| entry_from_record(sync_dir, record))
        .collect();
    entries.sort_by(|a, b| {
        b.favorited_at
            .cmp(&a.favorited_at)
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
    });
    Ok(entries)
}

fn write_item_record(sync_dir: &Path, record: &FavoriteRecord) -> Result<(), String> {
    let path = favorite_item_path(sync_dir, &record.target_id);
    let parent = path
        .parent()
        .ok_or_else(|| "Invalid favorite item path".to_string())?;
    std::fs::create_dir_all(parent).map_err(|e| format!("{}: {}", parent.display(), e))?;
    let json = serde_json::to_string_pretty(record).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| format!("{}: {}", path.display(), e))
}

fn remove_item_records(sync_dir: &Path, target_id: &str) -> Result<bool, String> {
    let mut changed = false;
    let dir = favorites_items_dir(sync_dir);
    let canonical = favorite_item_path(sync_dir, target_id);
    if canonical.is_file() {
        std::fs::remove_file(&canonical).map_err(|e| format!("{}: {}", canonical.display(), e))?;
        changed = true;
    }
    if dir.exists() {
        for entry in std::fs::read_dir(&dir).map_err(|e| format!("{}: {}", dir.display(), e))? {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            if path == canonical || path.extension().and_then(|ext| ext.to_str()) != Some("json") {
                continue;
            }
            let Ok(record) = read_record_from_path(&path) else {
                continue;
            };
            if record.target_id == target_id {
                std::fs::remove_file(&path).map_err(|e| format!("{}: {}", path.display(), e))?;
                changed = true;
            }
        }
    }
    Ok(changed)
}

fn remove_legacy_record(sync_dir: &Path, target_id: &str) -> Result<bool, String> {
    let path = legacy_sync_favorites_path(sync_dir);
    if !path.exists() {
        return Ok(false);
    }
    let mut records = read_legacy_records_from_path(&path)?;
    let original_len = records.len();
    records.retain(|record| record.target_id != target_id);
    if records.len() == original_len {
        return Ok(false);
    }
    if records.is_empty() {
        std::fs::remove_file(&path).map_err(|e| format!("{}: {}", path.display(), e))?;
        return Ok(true);
    }
    let json = serde_json::to_string_pretty(&records).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| format!("{}: {}", path.display(), e))?;
    Ok(true)
}

fn commit_local(sync_dir: &Path, message: &str) -> Result<bool, String> {
    let result = git::commit_only_with_options(
        sync_dir,
        message,
        git::CommitOptions { notify: false },
    )
    .map_err(|e| e.to_string())?;
    Ok(result.committed)
}

/// Add or remove a favorite. `path` may be repository-relative or an absolute
/// external path. Returns the normalized path and whether a local commit ran.
pub fn set_favorite_at(sync_dir: &Path, path: &str, favorite: bool) -> Result<SetFavoriteResult, String> {
    if !sync_dir.exists() {
        return Err(format!(
            "GitMemo library not found at {}",
            sync_dir.display()
        ));
    }
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Invalid path".into());
    }
    let (display_path, target_id, rel_path, absolute_path, source_type) =
        if Path::new(trimmed).is_absolute() {
            let abs = normalize_absolute_path(trimmed)?;
            let target_id = target_id_for_abs(&abs);
            (
                abs.clone(),
                target_id,
                None,
                Some(abs),
                "external".to_string(),
            )
        } else {
            let rel = normalize_rel_path(trimmed)?;
            let target_id = target_id_for_rel(&rel);
            let source_type = infer_source_type(Some(&rel), None, None);
            (
                rel.clone(),
                target_id,
                Some(rel),
                None,
                source_type,
            )
        };

    let mut changed = false;
    if favorite {
        let canonical = favorite_item_path(sync_dir, &target_id);
        let already = canonical.is_file();
        let mut cleaned = remove_item_records_except(sync_dir, &target_id, &canonical)?;
        cleaned |= remove_legacy_record(sync_dir, &target_id)?;
        if !already {
            let now = chrono::Local::now();
            let record = FavoriteRecord {
                target_id: target_id.clone(),
                rel_path,
                absolute_path,
                title: None,
                source_type,
                favorited_at: Some(local_iso(&now)),
            };
            write_item_record(sync_dir, &record)?;
            changed = true;
        }
        changed |= cleaned;
    } else {
        changed |= remove_item_records(sync_dir, &target_id)?;
        changed |= remove_legacy_record(sync_dir, &target_id)?;
    }

    let committed = if changed {
        let message = format!(
            "{}: {}",
            if favorite { "favorite" } else { "unfavorite" },
            display_path
        );
        commit_local(sync_dir, &message)?
    } else {
        false
    };

    Ok(SetFavoriteResult {
        path: display_path,
        favorite,
        committed,
    })
}

fn remove_item_records_except(
    sync_dir: &Path,
    target_id: &str,
    keep: &Path,
) -> Result<bool, String> {
    let mut changed = false;
    let dir = favorites_items_dir(sync_dir);
    if !dir.exists() {
        return Ok(false);
    }
    for entry in std::fs::read_dir(&dir).map_err(|e| format!("{}: {}", dir.display(), e))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path == keep || path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        let Ok(record) = read_record_from_path(&path) else {
            continue;
        };
        if record.target_id == target_id {
            std::fs::remove_file(&path).map_err(|e| format!("{}: {}", path.display(), e))?;
            changed = true;
        }
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn favorite_target_rejects_parent_paths() {
        assert!(normalize_rel_path("notes/scratch/a.md").is_ok());
        assert!(normalize_rel_path("../secret.md").is_err());
        assert!(normalize_rel_path("/etc/passwd").is_err());
        assert!(normalize_rel_path("notes\\a.md").is_ok());
    }

    #[test]
    fn favorite_file_names_are_stable_hashes() {
        let a = favorite_file_name("sync:notes/scratch/a.md");
        let b = favorite_file_name("sync:notes/scratch/a.md");
        let c = favorite_file_name("sync:notes/scratch/b.md");
        assert_eq!(a, b);
        assert_ne!(a, c);
        assert!(a.ends_with(".json"));
    }

    #[test]
    fn favorite_source_type_prefers_known_prefixes() {
        assert_eq!(infer_source_type(Some("clips/a.md"), None, None), "clip");
        assert_eq!(infer_source_type(Some("plans/a.md"), None, None), "plan");
        assert_eq!(infer_source_type(None, Some("/tmp/a.md"), None), "external");
        assert_eq!(
            infer_source_type(Some("notes/a.md"), None, Some("custom")),
            "custom"
        );
    }

    #[test]
    fn record_roundtrips_legacy_snake_case_json() {
        let record: FavoriteRecord = serde_json::from_str(
            r#"{"target_id":"sync:notes/a.md","rel_path":"notes/a.md","source_type":"note"}"#,
        )
        .unwrap();
        assert_eq!(record.target_id, "sync:notes/a.md");
        assert_eq!(record.source_type, "note");
        let json = serde_json::to_string(&record).unwrap();
        assert!(json.contains("\"target_id\""));
        assert!(json.contains("\"rel_path\""));
    }
}
