//! Clipboard text capture and clip retention/quota cleanup.
//!
//! The desktop layer owns the clipboard polling thread and image encoding; the
//! reusable rules (dedupe, secret redaction, markdown layout, indexing, cleanup)
//! live here so CLI/MCP/desktop tests can exercise them against temp libraries.

use crate::services::{content, favorites, secrets, vault};
use crate::storage::{database, pending_images};
use crate::utils::datetime::record_timestamp_for_markdown;
use crate::utils::frontmatter::scalar_value as frontmatter_value;
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub const MIN_CLIP_TEXT_LEN: usize = 10;
const RECENT_DUPLICATE_WINDOW: usize = 100;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClipSaveOutcome {
    pub saved: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(default)]
    pub redacted: bool,
    #[serde(default)]
    pub vault_saved: bool,
    #[serde(default)]
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClipCleanupResult {
    pub removed_count: usize,
    pub freed_bytes: u64,
    pub message: String,
    pub ran_at: String,
}

#[derive(Debug, Clone)]
pub struct ClipCleanupOutcome {
    pub result: ClipCleanupResult,
    pub removed_paths: Vec<String>,
}

fn ensure_sync_dir(sync_dir: &Path) -> Result<()> {
    if !sync_dir.exists() {
        bail!("GitMemo library not found at {}", sync_dir.display());
    }
    Ok(())
}

fn local_timestamp(now: &chrono::DateTime<chrono::Local>) -> String {
    now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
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

/// Redundant base64 image data URL copied by apps that also put a raster image
/// on the clipboard.
pub fn is_redundant_image_data_url(text: &str) -> bool {
    let t = text.trim_start();
    t.starts_with("data:image/") && t.contains(";base64,")
}

/// Finder / explorer copy operations put one or more existing file paths on the
/// clipboard. Those should not be captured as text clips.
pub fn is_clipboard_file_list(text: &str) -> bool {
    let mut saw_path = false;
    for line in text.lines().map(str::trim).filter(|line| !line.is_empty()) {
        if let Some(url) = line.strip_prefix("file://") {
            let candidate = format!("file://{}", url);
            if let Ok(parsed) = url::Url::parse(&candidate) {
                if let Ok(path) = parsed.to_file_path() {
                    if path.exists() {
                        saw_path = true;
                        continue;
                    }
                }
            }
        }
        let path = Path::new(line);
        if path.is_absolute() && path.exists() {
            saw_path = true;
            continue;
        }
        return false;
    }
    saw_path
}

fn recent_text_clip_paths(sync_dir: &Path) -> Vec<PathBuf> {
    let indexed: Option<Vec<String>> = (|| {
        let db_path = content::resolve_index_db_path(sync_dir);
        let conn = database::open_existing(&db_path).ok()?;
        if !database::index_is_ready(&conn).ok()? {
            return None;
        }
        database::recent_clip_paths(&conn, RECENT_DUPLICATE_WINDOW).ok()
    })();
    if let Some(rel_paths) = indexed {
        return rel_paths
            .into_iter()
            .map(|rel| sync_dir.join(rel))
            .collect();
    }

    let clips_dir = sync_dir.join("clips");
    if !clips_dir.exists() {
        return Vec::new();
    }
    let mut clip_files: Vec<(PathBuf, std::time::SystemTime)> = walkdir::WalkDir::new(&clips_dir)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "md"))
        .filter(|entry| {
            entry
                .path()
                .file_name()
                .is_some_and(|name| !name.to_string_lossy().contains("screenshot"))
        })
        .filter_map(|entry| {
            let path = entry.path().to_path_buf();
            let modified = std::fs::metadata(&path)
                .ok()?
                .modified()
                .ok()?;
            Some((path, modified))
        })
        .collect();
    clip_files.sort_by(|a, b| b.1.cmp(&a.1));
    clip_files
        .into_iter()
        .take(RECENT_DUPLICATE_WINDOW)
        .map(|(path, _)| path)
        .collect()
}

fn is_duplicate_clip(sync_dir: &Path, clip_content: &str) -> bool {
    let target = clip_content.trim();
    for path in recent_text_clip_paths(sync_dir) {
        if !path.is_file() {
            continue;
        }
        let Ok(file_content) = std::fs::read_to_string(&path) else {
            continue;
        };
        if markdown_body(&file_content).trim() == target {
            return true;
        }
    }
    false
}

fn clip_slug(content: &str) -> String {
    let title: String = content
        .lines()
        .next()
        .unwrap_or("clip")
        .chars()
        .take(30)
        .collect::<String>()
        .trim()
        .to_string();
    let safe_title: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if safe_title.is_empty() {
        "clip".to_string()
    } else {
        safe_title
    }
}

fn vault_title_for(kind: secrets::SecretKind) -> String {
    let label = match kind {
        secrets::SecretKind::ApiKey | secrets::SecretKind::CloudKey => "API key",
        secrets::SecretKind::Password => "Password",
        secrets::SecretKind::Token => "Token",
        secrets::SecretKind::Jwt => "JWT",
        secrets::SecretKind::PrivateKey => "Private key",
        secrets::SecretKind::KeystorePassword => "Keystore password",
        secrets::SecretKind::Unknown => "Secret",
    };
    format!("{label} from clipboard")
}

/// Save clipboard text as a clip markdown file.
///
/// Returns a structured outcome instead of an error for content that should be
/// skipped (empty, too short, duplicate). Real IO failures still return `Err`.
pub fn save_clip_text_at(
    sync_dir: &Path,
    content: &str,
    redact_sensitive: bool,
    vault_enabled: bool,
    vault_dir: &Path,
) -> Result<ClipSaveOutcome> {
    ensure_sync_dir(sync_dir)?;

    if content.trim().is_empty() {
        return Ok(ClipSaveOutcome {
            saved: false,
            path: None,
            redacted: false,
            vault_saved: false,
            message: "Clipboard is empty".to_string(),
        });
    }
    if content.len() < MIN_CLIP_TEXT_LEN {
        return Ok(ClipSaveOutcome {
            saved: false,
            path: None,
            redacted: false,
            vault_saved: false,
            message: format!(
                "Clipboard content is too short (minimum {MIN_CLIP_TEXT_LEN} characters)"
            ),
        });
    }

    let scan = secrets::scan_text(content);
    let sensitive = scan.has_secret;
    let redacted = sensitive && redact_sensitive;
    let clip_content = if redacted {
        secrets::redact_text(content)
    } else {
        content.to_string()
    };

    if is_duplicate_clip(sync_dir, &clip_content) {
        return Ok(ClipSaveOutcome {
            saved: false,
            path: None,
            redacted,
            vault_saved: false,
            message: "Clipboard content already saved".to_string(),
        });
    }

    let mut vault_saved = false;
    if sensitive && vault_enabled && vault::is_unlocked() {
        let kind = secrets::dominant_kind(&scan);
        let title = vault_title_for(kind);
        if vault::add_entry(
            vault_dir,
            &title,
            kind.into(),
            content,
            "",
            "clipboard",
            Vec::new(),
        )
        .is_ok()
        {
            vault_saved = true;
        }
    }

    let now = chrono::Local::now();
    let date_str = now.format("%Y-%m-%d").to_string();
    let time_str = now.format("%H-%M-%S").to_string();
    let slug = clip_slug(&clip_content);

    let dir_rel = format!("clips/{date_str}");
    let dir_full = sync_dir.join(&dir_rel);
    std::fs::create_dir_all(&dir_full)?;

    let mut filename = format!("{time_str}-{slug}.md");
    let mut counter = 1usize;
    while dir_full.join(&filename).exists() {
        filename = format!("{time_str}-{slug}-{counter}.md");
        counter += 1;
    }
    let rel_path = format!("{dir_rel}/{filename}");
    let full_path = sync_dir.join(&rel_path);

    let md = format!(
        "---\ndate: {}\nsource: clipboard\nchars: {}\n---\n\n{}\n",
        local_timestamp(&now),
        clip_content.len(),
        clip_content
    );
    std::fs::write(&full_path, &md)?;
    content::index_file_if_db_exists(sync_dir, &rel_path)?;

    let first_line = clip_content.lines().next().unwrap_or("clip");
    let commit_message = format!("clip: {}", first_line.chars().take(40).collect::<String>());
    content::commit_local_change(sync_dir, &commit_message)?;

    Ok(ClipSaveOutcome {
        saved: true,
        path: Some(rel_path),
        redacted,
        vault_saved,
        message: "Saved clip".to_string(),
    })
}

/// Number of clip markdown documents in the library.
pub fn count_clips_at(sync_dir: &Path) -> usize {
    let db_path = content::resolve_index_db_path(sync_dir);
    if let Ok(conn) = database::open_existing(&db_path) {
        if database::index_is_ready(&conn).unwrap_or(false) {
            if let Ok(count) = database::count_documents_in_folder(&conn, "clips") {
                return count;
            }
        }
    }
    let clips_dir = sync_dir.join("clips");
    if !clips_dir.exists() {
        return 0;
    }
    walkdir::WalkDir::new(&clips_dir)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| {
            entry
                .path()
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
        })
        .count()
}

// ── Cleanup ─────────────────────────────────────────────────────────────────

#[derive(Debug, Clone)]
struct ClipFile {
    rel: String,
    path: PathBuf,
    size: u64,
    mtime_ms: i64,
}

#[derive(Debug, Clone)]
struct ClipUnit {
    rels: Vec<String>,
    bytes: u64,
    timestamp_ms: i64,
    is_text: bool,
    protected: bool,
}

fn extension_lower(path: &Path) -> String {
    path.extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn is_image_ext(ext: &str) -> bool {
    matches!(
        ext,
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "bmp" | "ico" | "svg" | "avif" | "tif" | "tiff"
    )
}

fn is_screenshot_markdown(rel: &str, content: &str) -> bool {
    rel.ends_with("-screenshot.md") || frontmatter_value(content, "source") == Some("clipboard-image")
}

fn resolve_md_image_rel(sync_dir: &Path, rel: &str, content: &str) -> Option<String> {
    let body = markdown_body(content);
    if let Some(image_start) = body.find("![") {
        let rest = &body[image_start + 2..];
        if let Some(close_bracket) = rest.find("](") {
            let after = &rest[close_bracket + 2..];
            if let Some(end) = after.find(')') {
                let raw = after[..end].trim();
                let src = raw.split_whitespace().next().unwrap_or("").trim();
                if !src.is_empty()
                    && !src.starts_with("http://")
                    && !src.starts_with("https://")
                    && !src.starts_with("data:")
                    && !src.starts_with('/')
                    && !src.contains("..")
                {
                    let parent = rel.rsplit_once('/').map(|(dir, _)| dir).unwrap_or("");
                    let candidate = if parent.is_empty() {
                        src.to_string()
                    } else {
                        format!("{parent}/{}", src.trim_start_matches("./"))
                    };
                    if sync_dir.join(&candidate).is_file() {
                        return Some(candidate.replace('\\', "/"));
                    }
                }
            }
        }
    }
    if let Some(stem) = rel.strip_suffix("-screenshot.md") {
        let candidate = format!("{stem}-screenshot.png");
        if sync_dir.join(&candidate).is_file() {
            return Some(candidate);
        }
    }
    None
}

fn collect_clip_files(sync_dir: &Path) -> Vec<ClipFile> {
    let clips_root = sync_dir.join("clips");
    if !clips_root.exists() {
        return Vec::new();
    }
    let mut files = Vec::new();
    for entry in walkdir::WalkDir::new(&clips_root)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_file())
    {
        let path = entry.path().to_path_buf();
        let Ok(rel) = path.strip_prefix(sync_dir) else {
            continue;
        };
        let rel = rel.to_string_lossy().replace('\\', "/");
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        let mtime_ms = modified
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_millis() as i64)
            .unwrap_or(0);
        files.push(ClipFile {
            rel,
            path,
            size: meta.len(),
            mtime_ms,
        });
    }
    files.sort_by(|a, b| a.rel.cmp(&b.rel));
    files
}

fn referenced_in_notes(sync_dir: &Path, rel: &str) -> bool {
    let notes_dir = sync_dir.join("notes");
    if !notes_dir.exists() {
        return false;
    }
    let basename = rel.rsplit('/').next().unwrap_or(rel);
    for entry in walkdir::WalkDir::new(&notes_dir)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| {
            entry
                .path()
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
        })
    {
        let Ok(content) = std::fs::read_to_string(entry.path()) else {
            continue;
        };
        if content.contains(rel) || content.contains(basename) {
            return true;
        }
    }
    false
}

fn favorite_protected_paths(sync_dir: &Path) -> HashSet<String> {
    let mut protected = favorites::favorite_rel_path_set(sync_dir);
    let snapshot = protected.iter().cloned().collect::<Vec<_>>();
    for rel in snapshot {
        if rel.ends_with("-screenshot.md") {
            if let Ok(content) = std::fs::read_to_string(sync_dir.join(&rel)) {
                if let Some(image) = resolve_md_image_rel(sync_dir, &rel, &content) {
                    protected.insert(image);
                }
            }
        } else if is_image_ext(&extension_lower(Path::new(&rel))) {
            let md_rel = format!(
                "{}.md",
                rel.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(&rel)
            );
            if sync_dir.join(&md_rel).is_file() {
                protected.insert(md_rel);
            }
        } else if rel.ends_with(".md") {
            if let Ok(content) = std::fs::read_to_string(sync_dir.join(&rel)) {
                if let Some(image) = resolve_md_image_rel(sync_dir, &rel, &content) {
                    if is_screenshot_markdown(&rel, &content) {
                        protected.insert(image);
                    }
                }
            }
        }
    }
    protected
}

fn build_units(sync_dir: &Path, files: &[ClipFile], protected_paths: &HashSet<String>) -> Vec<ClipUnit> {
    let by_rel: HashMap<&str, &ClipFile> = files.iter().map(|file| (file.rel.as_str(), file)).collect();
    let mut seen = HashSet::<String>::new();
    let mut units = Vec::new();

    for file in files {
        if seen.contains(&file.rel) {
            continue;
        }
        let ext = extension_lower(&file.path);
        if ext == "md" {
            let content = std::fs::read_to_string(&file.path).unwrap_or_default();
            let screenshot = is_screenshot_markdown(&file.rel, &content);
            let timestamp_ms = record_timestamp_for_markdown(&content, UNIX_EPOCH + std::time::Duration::from_millis(file.mtime_ms.max(0) as u64)).1;
            let mut rels = vec![file.rel.clone()];
            let mut bytes = file.size;
            seen.insert(file.rel.clone());
            if screenshot {
                if let Some(image_rel) = resolve_md_image_rel(sync_dir, &file.rel, &content) {
                    if let Some(image) = by_rel.get(image_rel.as_str()) {
                        if seen.insert(image.rel.clone()) {
                            rels.push(image.rel.clone());
                            bytes += image.size;
                        }
                    }
                }
            }
            let protected = rels.iter().any(|rel| {
                protected_paths.contains(rel)
                    || referenced_in_notes(sync_dir, rel)
            });
            units.push(ClipUnit {
                rels,
                bytes,
                timestamp_ms,
                is_text: !screenshot,
                protected,
            });
            continue;
        }

        // Untracked image or other file: pair with its companion markdown if
        // present and not already processed.
        let mut rels = vec![file.rel.clone()];
        let mut bytes = file.size;
        seen.insert(file.rel.clone());
        if is_image_ext(&ext) {
            let stem = file.rel.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(&file.rel);
            let md_rel = format!("{stem}.md");
            if let Some(md_file) = by_rel.get(md_rel.as_str()) {
                if seen.insert(md_file.rel.clone()) {
                    rels.push(md_file.rel.clone());
                    bytes += md_file.size;
                }
            }
        }
        let protected = rels.iter().any(|rel| {
            protected_paths.contains(rel) || referenced_in_notes(sync_dir, rel)
        });
        units.push(ClipUnit {
            rels,
            bytes,
            timestamp_ms: file.mtime_ms,
            is_text: false,
            protected,
        });
    }
    units
}

fn move_to_trash(sync_dir: &Path, trash_root: &Path, rel: &str) -> Result<()> {
    let src = sync_dir.join(rel);
    if !src.exists() {
        return Ok(());
    }
    let dst = trash_root.join(rel);
    if let Some(parent) = dst.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if std::fs::rename(&src, &dst).is_err() {
        std::fs::copy(&src, &dst)
            .with_context(|| format!("Failed to move {rel} to trash"))?;
        std::fs::remove_file(&src)
            .with_context(|| format!("Failed to remove {rel} after moving to trash"))?;
    }
    Ok(())
}

fn remove_empty_clip_dirs(sync_dir: &Path) {
    let clips_root = sync_dir.join("clips");
    if !clips_root.exists() {
        return;
    }
    let mut dirs: Vec<PathBuf> = walkdir::WalkDir::new(&clips_root)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_dir())
        .map(|entry| entry.path().to_path_buf())
        .collect();
    dirs.sort_by(|a, b| b.components().count().cmp(&a.components().count()));
    for dir in dirs {
        if dir == clips_root {
            continue;
        }
        if std::fs::read_dir(&dir)
            .map(|mut iter| iter.next().is_none())
            .unwrap_or(false)
        {
            let _ = std::fs::remove_dir(&dir);
        }
    }
}

/// Run clip cleanup with explicit limits. `retention_days == 0` disables age
/// expiry; `quota_bytes == 0` disables the storage quota. `trash_root` receives
/// removed files so manual cleanup stays recoverable.
pub fn cleanup_clips_with_limits_at(
    sync_dir: &Path,
    state_dir: &Path,
    retention_days: u32,
    quota_bytes: u64,
    now: &chrono::DateTime<chrono::Local>,
) -> Result<ClipCleanupOutcome> {
    ensure_sync_dir(sync_dir)?;

    let files = collect_clip_files(sync_dir);
    let protected_paths = favorite_protected_paths(sync_dir);
    let units = build_units(sync_dir, &files, &protected_paths);
    let total_bytes: u64 = files.iter().map(|file| file.size).sum();

    let mut removed_indices: Vec<usize> = Vec::new();
    let mut removed_flags = vec![false; units.len()];
    let mut removed_bytes: u64 = 0;

    if retention_days > 0 {
        let cutoff_ms =
            now.timestamp_millis() - (retention_days as i64) * 24 * 60 * 60 * 1000;
        for (index, unit) in units.iter().enumerate() {
            if unit.is_text && !unit.protected && unit.timestamp_ms < cutoff_ms {
                removed_flags[index] = true;
                removed_indices.push(index);
                removed_bytes += unit.bytes;
            }
        }
    }

    let mut remaining_bytes = total_bytes.saturating_sub(removed_bytes);
    if quota_bytes > 0 && remaining_bytes > quota_bytes {
        let mut candidates: Vec<usize> = units
            .iter()
            .enumerate()
            .filter(|(index, unit)| !removed_flags[*index] && !unit.protected)
            .map(|(index, _)| index)
            .collect();
        candidates.sort_by(|a, b| {
            units[*a]
                .timestamp_ms
                .cmp(&units[*b].timestamp_ms)
                .then_with(|| units[*a].rels[0].cmp(&units[*b].rels[0]))
        });
        for index in candidates {
            if remaining_bytes <= quota_bytes {
                break;
            }
            removed_flags[index] = true;
            removed_indices.push(index);
            remaining_bytes = remaining_bytes.saturating_sub(units[index].bytes);
        }
    }

    removed_indices.sort_unstable();
    let mut removed_paths = Vec::new();
    let mut removed_count = 0usize;
    let mut freed_bytes = 0u64;

    if !removed_indices.is_empty() {
        let trash_root = state_dir
            .join("content-trash")
            .join("cleanup")
            .join(now.format("%Y%m%d-%H%M%S").to_string());
        for index in removed_indices {
            let unit = &units[index];
            let mut unit_removed = false;
            for rel in &unit.rels {
                let full = sync_dir.join(rel);
                let size = std::fs::metadata(&full).map(|meta| meta.len()).unwrap_or(0);
                move_to_trash(sync_dir, &trash_root, rel)
                    .with_context(|| format!("Failed to clean up clip {rel}"))?;
                let _ = content::remove_index_file_if_db_exists(sync_dir, rel);
                removed_paths.push(rel.clone());
                freed_bytes += size;
                unit_removed = true;
            }
            if unit_removed {
                removed_count += 1;
            }
        }

        if !removed_paths.is_empty() {
            let refs: Vec<&str> = removed_paths.iter().map(String::as_str).collect();
            let _ = pending_images::remove(sync_dir, &refs);
        }
        remove_empty_clip_dirs(sync_dir);
        content::commit_local_change(sync_dir, "clip: cleanup")?;
    }

    let message = if removed_count == 0 {
        "No clips needed cleanup".to_string()
    } else {
        format!(
            "Removed {} clip(s), freed {} bytes",
            removed_count, freed_bytes
        )
    };

    Ok(ClipCleanupOutcome {
        result: ClipCleanupResult {
            removed_count,
            freed_bytes,
            message,
            ran_at: local_timestamp(now),
        },
        removed_paths,
    })
}

/// Run clip cleanup using settings-friendly limits in GB for the quota.
pub fn cleanup_clips_at(
    sync_dir: &Path,
    state_dir: &Path,
    retention_days: u32,
    quota_gb: u32,
    now: &chrono::DateTime<chrono::Local>,
) -> Result<ClipCleanupOutcome> {
    let quota_bytes = (quota_gb as u64)
        .saturating_mul(1024)
        .saturating_mul(1024)
        .saturating_mul(1024);
    cleanup_clips_with_limits_at(sync_dir, state_dir, retention_days, quota_bytes, now)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::favorites;
    use crate::storage::files;
    use chrono::{Local, TimeZone};

    fn temp_library() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let status = std::process::Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(dir.path())
            .status()
            .unwrap();
        assert!(status.success());
        files::create_directory_structure(dir.path()).unwrap();
        dir
    }

    fn write_clip(sync_dir: &Path, rel: &str, date: &str, body: &str) {
        let content = format!(
            "---\ndate: {date}\nsource: clipboard\nchars: {}\n---\n\n{body}\n",
            body.len()
        );
        let full = sync_dir.join(rel);
        std::fs::create_dir_all(full.parent().unwrap()).unwrap();
        std::fs::write(full, content).unwrap();
    }

    #[test]
    fn saves_text_clip_with_frontmatter_and_skips_duplicates() {
        let dir = temp_library();
        let vault_dir = dir.path().join("state/vault");
        let outcome = save_clip_text_at(
            dir.path(),
            "first line of the clip\nsecond line",
            true,
            false,
            &vault_dir,
        )
        .unwrap();
        assert!(outcome.saved);
        assert!(!outcome.redacted);
        let rel = outcome.path.unwrap();
        assert!(rel.starts_with("clips/"));
        assert!(rel.ends_with(".md"));
        let raw = std::fs::read_to_string(dir.path().join(&rel)).unwrap();
        assert!(raw.contains("source: clipboard"));
        assert!(raw.contains("chars: "));
        assert!(raw.contains("second line"));

        let duplicate = save_clip_text_at(
            dir.path(),
            "first line of the clip\nsecond line",
            true,
            false,
            &vault_dir,
        )
        .unwrap();
        assert!(!duplicate.saved);
        assert!(duplicate.path.is_none());
        assert!(duplicate.message.contains("already"));

        let short = save_clip_text_at(dir.path(), "too short", true, false, &vault_dir).unwrap();
        assert!(!short.saved);
        assert!(short.message.contains("too short"));

        let empty = save_clip_text_at(dir.path(), "   ", true, false, &vault_dir).unwrap();
        assert!(!empty.saved);
        assert!(empty.message.contains("empty"));
    }

    #[test]
    fn redacts_or_keeps_sensitive_content_by_setting() {
        let dir = temp_library();
        let vault_dir = dir.path().join("state/vault");
        let secret = "OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz1234567890";

        let redacted = save_clip_text_at(dir.path(), secret, true, false, &vault_dir).unwrap();
        assert!(redacted.saved);
        assert!(redacted.redacted);
        assert!(!redacted.vault_saved);
        let raw = std::fs::read_to_string(dir.path().join(redacted.path.unwrap())).unwrap();
        assert!(raw.contains("OPENAI_API_KEY=***"));
        assert!(!raw.contains("sk-abcdefghijklmnopqrstuvwxyz"));

        let plain = save_clip_text_at(
            dir.path(),
            "DB_PASSWORD=another-super-secret",
            false,
            false,
            &vault_dir,
        )
        .unwrap();
        assert!(plain.saved);
        assert!(!plain.redacted);
        let raw = std::fs::read_to_string(dir.path().join(plain.path.unwrap())).unwrap();
        assert!(raw.contains("another-super-secret"));
    }

    #[test]
    fn detects_file_lists_and_redundant_data_urls() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "x").unwrap();
        let text = file.to_string_lossy().to_string();
        assert!(is_clipboard_file_list(&text));
        let url = format!("file://{}", text);
        assert!(is_clipboard_file_list(&url));
        assert!(!is_clipboard_file_list("plain text that is not a path"));
        assert!(is_redundant_image_data_url("data:image/png;base64,AAAA"));
        assert!(!is_redundant_image_data_url("https://example.com"));
    }

    #[test]
    fn cleanup_removes_old_unstarred_text_clips_and_keeps_favorites() {
        let dir = temp_library();
        let state = dir.path().join("state");
        std::fs::create_dir_all(&state).unwrap();
        write_clip(
            dir.path(),
            "clips/2020-01-01/10-00-00-old.md",
            "2020-01-01T10:00:00+08:00",
            "old unstarred clip",
        );
        write_clip(
            dir.path(),
            "clips/2020-01-01/10-01-00-starred.md",
            "2020-01-01T10:01:00+08:00",
            "old starred clip",
        );
        write_clip(
            dir.path(),
            "clips/2025-12-31/10-02-00-recent.md",
            "2025-12-31T10:02:00+08:00",
            "recent clip",
        );
        favorites::set_favorite_at(
            dir.path(),
            "clips/2020-01-01/10-01-00-starred.md",
            true,
        )
        .unwrap();

        let now = Local.with_ymd_and_hms(2026, 1, 15, 12, 0, 0).unwrap();
        let outcome = cleanup_clips_with_limits_at(
            dir.path(),
            &state,
            30,
            0,
            &now,
        )
        .unwrap();
        assert_eq!(outcome.result.removed_count, 1);
        assert!(outcome.result.freed_bytes > 0);
        assert!(!dir
            .path()
            .join("clips/2020-01-01/10-00-00-old.md")
            .exists());
        assert!(dir
            .path()
            .join("clips/2020-01-01/10-01-00-starred.md")
            .exists());
        assert!(dir
            .path()
            .join("clips/2025-12-31/10-02-00-recent.md")
            .exists());
        // Removed file is moved to the local trash rather than hard deleted.
        assert!(state.join("content-trash/cleanup").exists());
        assert!(outcome
            .removed_paths
            .contains(&"clips/2020-01-01/10-00-00-old.md".to_string()));

        // Retention 0 disables expiry.
        write_clip(
            dir.path(),
            "clips/2019-01-01/10-00-00-ancient.md",
            "2019-01-01T10:00:00+08:00",
            "ancient clip body",
        );
        let kept = cleanup_clips_with_limits_at(dir.path(), &state, 0, 0, &now).unwrap();
        assert_eq!(kept.result.removed_count, 0);
        assert!(dir.path().join("clips/2019-01-01/10-00-00-ancient.md").exists());
    }

    #[test]
    fn cleanup_enforces_quota_oldest_first_and_skips_favorites() {
        let dir = temp_library();
        let state = dir.path().join("state");
        std::fs::create_dir_all(&state).unwrap();
        write_clip(
            dir.path(),
            "clips/2020-01-01/10-00-00-oldest.md",
            "2020-01-01T10:00:00+08:00",
            "oldest clip content that takes bytes",
        );
        write_clip(
            dir.path(),
            "clips/2020-01-02/10-00-00-middle.md",
            "2020-01-02T10:00:00+08:00",
            "middle clip content that takes bytes",
        );
        write_clip(
            dir.path(),
            "clips/2020-01-03/10-00-00-newest.md",
            "2020-01-03T10:00:00+08:00",
            "newest clip content that takes bytes",
        );
        favorites::set_favorite_at(
            dir.path(),
            "clips/2020-01-01/10-00-00-oldest.md",
            true,
        )
        .unwrap();
        let now = Local.with_ymd_and_hms(2026, 1, 15, 12, 0, 0).unwrap();
        // Force quota small enough to require removing one clip, but not all.
        let total: u64 = walkdir::WalkDir::new(dir.path().join("clips"))
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_file())
            .filter_map(|e| e.metadata().ok())
            .map(|m| m.len())
            .sum();
        let quota = total - 100;
        let outcome =
            cleanup_clips_with_limits_at(dir.path(), &state, 0, quota, &now).unwrap();
        assert_eq!(outcome.result.removed_count, 1);
        // Oldest is protected, so the next oldest is removed.
        assert!(dir
            .path()
            .join("clips/2020-01-01/10-00-00-oldest.md")
            .exists());
        assert!(!dir
            .path()
            .join("clips/2020-01-02/10-00-00-middle.md")
            .exists());
        assert!(dir
            .path()
            .join("clips/2020-01-03/10-00-00-newest.md")
            .exists());
    }

    #[test]
    fn cleanup_skips_clips_referenced_by_notes() {
        let dir = temp_library();
        let state = dir.path().join("state");
        std::fs::create_dir_all(&state).unwrap();
        write_clip(
            dir.path(),
            "clips/2020-01-01/10-00-00-linked.md",
            "2020-01-01T10:00:00+08:00",
            "linked clip body",
        );
        files::write_note(
            dir.path(),
            "notes/manual/ref.md",
            "---\ntitle: Ref\n---\n\nSee clips/2020-01-01/10-00-00-linked.md\n",
        )
        .unwrap();
        let now = Local.with_ymd_and_hms(2026, 1, 15, 12, 0, 0).unwrap();
        let outcome = cleanup_clips_with_limits_at(dir.path(), &state, 30, 0, &now).unwrap();
        assert_eq!(outcome.result.removed_count, 0);
        assert!(dir
            .path()
            .join("clips/2020-01-01/10-00-00-linked.md")
            .exists());
    }
}
