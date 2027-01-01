//! Content view services for GitMemo 2.0 desktop: listing, reading, editing,
//! creating notes, soft delete/undo, search, clip helpers and conversation capture.
//!
//! All mutating operations commit locally with `CommitOptions { notify: false }`
//! and never push; callers that need remote sync invoke the sync command later.

use crate::services::capture as capture_service;
use crate::services::favorites;
use crate::storage::{database, files, git, pending_images};
use crate::utils::datetime::{frontmatter_record_datetime_raw, record_timestamp_for_markdown};
use crate::utils::frontmatter::scalar_value as frontmatter_value;
use crate::utils::title::extract_display_title;
use anyhow::{anyhow, bail, Context, Result};
use base64::Engine;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LIST_LIMIT: usize = 200;
const HEAD_BYTES: usize = 64 * 1024;
const MAX_SCAN_BYTES: usize = 4 * 1024 * 1024;
const MAX_IMAGE_BASE64_BYTES: u64 = 25 * 1024 * 1024;
const MAX_SEARCH_FETCH: usize = 10_000;
const TRASH_DIR_NAME: &str = "content-trash";
const TRASH_MANIFEST_NAME: &str = "content-trash-manifest.json";
const UNREAD_STATE_FILE: &str = "unread-state.json";
const IMAGE_EXTS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg", "avif", "tif", "tiff",
];
const BINARY_EXTS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif", "tiff", "tif", "pdf", "doc",
    "docx", "ppt", "pptx", "xls", "xlsx", "zip", "gz", "tar", "7z", "rar", "mp3", "mp4", "mov",
    "wav", "ogg", "bin", "exe", "dmg", "wasm", "class", "jar", "woff", "woff2", "ttf", "otf",
    "sqlite", "db",
];

#[derive(Debug, Clone)]
pub struct ListContentParams {
    pub folder: String,
    pub kind: Option<String>,
    pub source: Option<String>,
    pub query: Option<String>,
    pub starred_only: bool,
    pub unread_only: bool,
    pub sort: Option<String>,
    pub offset: usize,
    pub limit: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentItem {
    pub path: String,
    pub title: String,
    pub preview: String,
    pub kind: String,
    pub source_type: String,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool: Option<String>,
    pub date: String,
    pub modified_at: String,
    pub modified_ts: i64,
    pub size_bytes: u64,
    pub starred: bool,
    pub unread: bool,
    pub exists: bool,
    pub screenshot: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synced: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub messages: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentListPage {
    pub items: Vec<ContentItem>,
    pub total: usize,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentDetail {
    pub path: String,
    pub title: String,
    pub content: String,
    pub kind: String,
    pub source_type: String,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool: Option<String>,
    pub date: String,
    pub modified_at: String,
    pub modified_ts: i64,
    pub size_bytes: u64,
    pub starred: bool,
    pub unread: bool,
    pub exists: bool,
    pub is_binary: bool,
    pub screenshot: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_base64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_mime: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synced: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub messages: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAttachment {
    pub path: String,
    pub markdown: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveContentResult {
    pub path: String,
    pub modified_at: String,
    pub committed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateNoteResult {
    #[serde(flatten)]
    pub detail: ContentDetail,
    pub committed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteContentResult {
    pub path: String,
    pub deleted_paths: Vec<String>,
    pub message: String,
    pub can_undo: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoDeleteResult {
    pub restored_paths: Vec<String>,
    pub message: String,
    pub committed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchItem {
    pub title: String,
    pub path: String,
    #[serde(rename = "type")]
    pub item_type: String,
    pub source_type: String,
    pub kind: String,
    pub source: String,
    pub snippet: String,
    pub date: String,
    pub modified_at: String,
    pub modified_ts: i64,
    pub starred: bool,
    pub unread: bool,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    pub items: Vec<SearchItem>,
    pub total: usize,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveClipsAsNoteResult {
    pub path: String,
    pub title: String,
    pub committed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureNowResult {
    pub new_count: usize,
    pub updated_count: usize,
    pub skipped_count: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipImageEntry {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub paired_md: Option<String>,
    pub synced: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipImageData {
    pub base64: String,
    pub mime: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncImagesResult {
    pub ok: bool,
    pub message: String,
    pub committed: bool,
}

fn honors_library_env(sync_dir: &Path) -> bool {
    if let Ok(path) = std::env::var("GITMEMO_PATH") {
        let trimmed = path.trim();
        if !trimmed.is_empty() && PathBuf::from(trimmed) == sync_dir {
            return true;
        }
    }
    sync_dir == files::sync_dir()
}

fn resolve_state_dir(sync_dir: &Path) -> PathBuf {
    if honors_library_env(sync_dir) {
        if let Ok(dir) = std::env::var("GITMEMO_STATE_DIR") {
            let trimmed = dir.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed);
            }
        }
    }
    files::metadata_dir_target(sync_dir)
}

pub fn resolve_index_db_path(sync_dir: &Path) -> PathBuf {
    if honors_library_env(sync_dir) {
        if let Ok(dir) = std::env::var("GITMEMO_STATE_DIR") {
            let trimmed = dir.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed).join("index.db");
            }
        }
    }
    let target = files::metadata_dir_target(sync_dir).join("index.db");
    if target.exists() {
        return target;
    }
    sync_dir.join(".metadata").join("index.db")
}

fn ensure_sync_dir(sync_dir: &Path) -> Result<()> {
    if !sync_dir.exists() {
        bail!("GitMemo library not found at {}", sync_dir.display());
    }
    Ok(())
}

/// Normalize a repository-relative path, rejecting absolute paths, `..`, and
/// empty segments.
pub fn normalize_rel_path(input: &str) -> Result<String> {
    let trimmed = input.trim().replace('\\', "/");
    if trimmed.is_empty() || Path::new(&trimmed).is_absolute() || trimmed.starts_with('/') {
        bail!("Invalid path");
    }
    let mut parts = Vec::new();
    for component in Path::new(&trimmed).components() {
        match component {
            std::path::Component::Normal(part) => {
                let part = part.to_string_lossy();
                if part.is_empty() {
                    bail!("Invalid path");
                }
                parts.push(part.into_owned());
            }
            std::path::Component::CurDir => {}
            _ => bail!("Invalid path"),
        }
    }
    if parts.is_empty() {
        bail!("Invalid path");
    }
    Ok(parts.join("/"))
}

fn validate_inside_base(sync_dir: &Path, full_path: &Path) -> Result<()> {
    let base = sync_dir
        .canonicalize()
        .with_context(|| format!("GitMemo library not found at {}", sync_dir.display()))?;
    if full_path.exists() {
        let canonical = full_path
            .canonicalize()
            .with_context(|| format!("Failed to resolve {}", full_path.display()))?;
        if !canonical.starts_with(&base) {
            bail!("Invalid path");
        }
        return Ok(());
    }
    let mut ancestor = full_path.parent();
    while let Some(path) = ancestor {
        if path.exists() {
            let canonical = path
                .canonicalize()
                .with_context(|| format!("Failed to resolve {}", path.display()))?;
            if !canonical.starts_with(&base) {
                bail!("Invalid path");
            }
            break;
        }
        ancestor = path.parent();
    }
    Ok(())
}

fn is_content_root(rel_path: &str) -> bool {
    let top = rel_path.split('/').next().unwrap_or("");
    matches!(
        top,
        "notes"
            | "conversations"
            | "clips"
            | "plans"
            | "imports"
            | "claude-config"
            | "cursor-config"
    )
}

fn is_editable_root(rel_path: &str) -> bool {
    let top = rel_path.split('/').next().unwrap_or("");
    matches!(top, "notes" | "conversations" | "clips" | "imports")
}

fn is_deletable_root(rel_path: &str) -> bool {
    let top = rel_path.split('/').next().unwrap_or("");
    matches!(top, "notes" | "conversations" | "clips" | "plans" | "imports")
}

fn is_read_only_document(rel_path: &str) -> bool {
    rel_path.starts_with("plans/")
        || rel_path.starts_with("notes/plan/")
        || rel_path.starts_with("claude-config/")
        || rel_path.starts_with("cursor-config/")
}

fn extension_lower(path: &Path) -> String {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_default()
}

fn extension_is_markdown(path: &Path) -> bool {
    matches!(
        extension_lower(path).as_str(),
        "md" | "markdown" | "mdx" | "mdc"
    )
}

fn is_image_ext(ext: &str) -> bool {
    IMAGE_EXTS.contains(&ext.to_ascii_lowercase().as_str())
}

fn is_image_path(path: &Path) -> bool {
    is_image_ext(&extension_lower(path))
}

fn is_binary_path(path: &Path) -> bool {
    BINARY_EXTS.contains(&extension_lower(path).as_str())
}

fn image_mime_for_path(path: &Path) -> &'static str {
    match extension_lower(path).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        "tif" | "tiff" => "image/tiff",
        _ => "application/octet-stream",
    }
}

fn kind_for_path(rel_path: &str) -> &'static str {
    if rel_path.starts_with("notes/manual/") {
        "manual"
    } else if rel_path.starts_with("notes/scratch/") {
        "scratch"
    } else if rel_path.starts_with("notes/daily/") {
        "daily"
    } else if rel_path.starts_with("notes/plan/") || rel_path.starts_with("plans/") {
        "plan"
    } else if rel_path.starts_with("notes/imports/")
        || rel_path.starts_with("notes/import/")
        || rel_path.starts_with("imports/")
    {
        "import"
    } else if rel_path.starts_with("conversations/") {
        "conversation"
    } else if rel_path.starts_with("clips/") {
        "clip"
    } else if rel_path.starts_with("claude-config/") || rel_path.starts_with("cursor-config/") {
        "config"
    } else if rel_path.starts_with("notes/") {
        "note"
    } else {
        "file"
    }
}

fn source_type_for_rel(rel_path: &str) -> &'static str {
    match kind_for_path(rel_path) {
        "manual" | "scratch" | "daily" | "note" => "note",
        "plan" => "plan",
        "import" => "import",
        "conversation" => "conversation",
        "clip" => "clip",
        "config" => "config",
        _ => "unknown",
    }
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

fn system_time_millis(time: SystemTime) -> i64 {
    time.duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn file_signature(meta: &std::fs::Metadata) -> (i64, u64) {
    let mtime_ms = meta
        .modified()
        .ok()
        .map(system_time_millis)
        .unwrap_or(0);
    (mtime_ms, meta.len())
}

fn read_head_text(path: &Path, max_bytes: usize) -> String {
    use std::io::Read;
    let Ok(file) = std::fs::File::open(path) else {
        return String::new();
    };
    let mut limited = file.take(max_bytes as u64);
    let mut buf = Vec::new();
    if limited.read_to_end(&mut buf).is_err() {
        return String::new();
    }
    String::from_utf8_lossy(&buf).into_owned()
}

fn read_bytes_limited(path: &Path, max_bytes: usize) -> Vec<u8> {
    use std::io::Read;
    let Ok(file) = std::fs::File::open(path) else {
        return Vec::new();
    };
    let mut limited = file.take(max_bytes as u64);
    let mut buf = Vec::new();
    let _ = limited.read_to_end(&mut buf);
    buf
}

fn is_clipboard_image_content(content: &str) -> bool {
    frontmatter_value(content.trim_start_matches('\u{feff}'), "source") == Some("clipboard-image")
}

fn has_hidden_component(rel_path: &str) -> bool {
    rel_path
        .split('/')
        .any(|part| part.is_empty() || part.starts_with('.'))
}

fn record_date_for(path: &Path, content: &str) -> String {
    frontmatter_record_datetime_raw(content).unwrap_or_else(|| {
        path.file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .chars()
            .take(10)
            .collect()
    })
}

fn extract_first_image_src(body: &str) -> Option<String> {
    let mut search_from = 0usize;
    while let Some(found) = body[search_from..].find("![") {
        let idx = search_from + found;
        let after = &body[idx + 2..];
        let Some(rbrack) = after.find(']') else {
            return None;
        };
        let after_bracket = &after[rbrack + 1..];
        if !after_bracket.starts_with('(') {
            search_from = idx + 2;
            continue;
        }
        let path_rest = &after_bracket[1..];
        let Some(rparen) = path_rest.find(')') else {
            return None;
        };
        let raw = path_rest[..rparen].trim();
        let src = raw.split_whitespace().next().unwrap_or("").trim_matches('"').trim_matches('\'');
        if !src.is_empty() {
            return Some(src.to_string());
        }
        search_from = idx + 2;
    }
    None
}

fn has_content_root_prefix(src: &str) -> bool {
    src.starts_with("clips/")
        || src.starts_with("imports/")
        || src.starts_with("notes/")
        || src.starts_with("conversations/")
        || src.starts_with("plans/")
        || src.starts_with("claude-config/")
        || src.starts_with("cursor-config/")
}

fn resolve_clip_image_path(sync_dir: &Path, clip_rel: &str, content: &str) -> Option<String> {
    let src = extract_first_image_src(markdown_body(content));
    if let Some(src) = src {
        let src = src.trim();
        if src.starts_with("http://")
            || src.starts_with("https://")
            || src.starts_with("data:")
            || src.starts_with("file:")
        {
            return None;
        }
        let src = src.trim_start_matches('/');
        if src.is_empty() {
            return None;
        }
        let parent = clip_rel.rsplit_once('/').map(|(dir, _)| dir).unwrap_or("");
        let joined = if has_content_root_prefix(src) {
            src.to_string()
        } else if parent.is_empty() {
            src.to_string()
        } else {
            format!("{parent}/{src}")
        };
        if let Ok(normalized) = normalize_rel_path(&joined) {
            return Some(normalized);
        }
    }
    if clip_rel.starts_with("clips/") && clip_rel.ends_with("-screenshot.md") {
        let stem = clip_rel.trim_end_matches(".md");
        for ext in ["png", "jpg", "jpeg", "webp", "gif"] {
            let candidate = format!("{stem}.{ext}");
            if sync_dir.join(&candidate).is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FolderKind {
    Notes,
    Conversations,
    Clips,
    Plans,
    Imports,
    ClaudeConfig,
    CursorConfig,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ClipKind {
    All,
    Text,
    Image,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NotesKind {
    All,
    Manual,
    Scratch,
    Daily,
    Plan,
    Import,
    Note,
}

fn parse_folder(folder: &str) -> Result<FolderKind> {
    let normalized = folder.trim().to_ascii_lowercase().replace('_', "-");
    match normalized.as_str() {
        "notes" | "note" => Ok(FolderKind::Notes),
        "conversations" | "conversation" => Ok(FolderKind::Conversations),
        "clips" | "clip" | "clipboard" => Ok(FolderKind::Clips),
        "plans" | "plan" => Ok(FolderKind::Plans),
        "imports" | "import" => Ok(FolderKind::Imports),
        "claude-config" | "claudeconfig" | "claude" => Ok(FolderKind::ClaudeConfig),
        "cursor-config" | "cursorconfig" | "cursor" => Ok(FolderKind::CursorConfig),
        other => bail!("Unsupported folder: {other}"),
    }
}

fn parse_notes_kind(kind: Option<&str>) -> Result<NotesKind> {
    let normalized = kind
        .unwrap_or("all")
        .trim()
        .to_ascii_lowercase()
        .replace('_', "-");
    match normalized.as_str() {
        "" | "all" => Ok(NotesKind::All),
        "manual" | "manuals" => Ok(NotesKind::Manual),
        "scratch" | "scratches" => Ok(NotesKind::Scratch),
        "daily" => Ok(NotesKind::Daily),
        "plan" | "plans" => Ok(NotesKind::Plan),
        "import" | "imports" | "imported" => Ok(NotesKind::Import),
        "note" | "notes" => Ok(NotesKind::Note),
        other => bail!("Unsupported notes kind: {other}"),
    }
}

fn parse_clip_kind(kind: Option<&str>) -> Result<ClipKind> {
    let normalized = kind
        .unwrap_or("all")
        .trim()
        .to_ascii_lowercase()
        .replace('_', "-");
    match normalized.as_str() {
        "" | "all" => Ok(ClipKind::All),
        "text" | "texts" | "text-clip" | "text-clips" => Ok(ClipKind::Text),
        "image" | "images" | "screenshot" | "screenshots" => Ok(ClipKind::Image),
        other => bail!("Unsupported clip kind: {other}"),
    }
}

fn prefixes_for(folder: FolderKind, kind: Option<&str>) -> Result<Vec<&'static str>> {
    match folder {
        FolderKind::Notes => Ok(match parse_notes_kind(kind)? {
            NotesKind::All => vec!["notes/", "plans/", "imports/"],
            NotesKind::Manual => vec!["notes/manual/"],
            NotesKind::Scratch => vec!["notes/scratch/"],
            NotesKind::Daily => vec!["notes/daily/"],
            NotesKind::Plan => vec!["plans/", "notes/plan/"],
            NotesKind::Import => vec!["imports/", "notes/imports/", "notes/import/"],
            NotesKind::Note => vec!["notes/"],
        }),
        FolderKind::Conversations => Ok(vec!["conversations/"]),
        FolderKind::Clips => Ok(vec!["clips/"]),
        FolderKind::Plans => Ok(vec!["plans/"]),
        FolderKind::Imports => Ok(vec!["imports/", "notes/imports/", "notes/import/"]),
        FolderKind::ClaudeConfig => Ok(vec!["claude-config/"]),
        FolderKind::CursorConfig => Ok(vec!["cursor-config/"]),
    }
}

fn is_listed_file_for(folder: FolderKind, path: &Path) -> bool {
    let ext = extension_lower(path);
    if ext.is_empty() {
        return false;
    }
    match folder {
        FolderKind::ClaudeConfig | FolderKind::CursorConfig => {
            matches!(ext.as_str(), "md" | "markdown" | "mdc" | "json")
        }
        _ => matches!(ext.as_str(), "md" | "markdown"),
    }
}

fn normalize_conversation_tool_filter(source: Option<&str>) -> Result<Option<&'static str>> {
    let Some(source) = source.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let normalized = source.to_ascii_lowercase().replace('_', "-");
    match normalized.as_str() {
        "all" => Ok(None),
        "claude-code" | "claudecode" | "claude" => Ok(Some("claude-code")),
        "codex" => Ok(Some("codex")),
        "other" => Ok(Some("other")),
        other => bail!("Unsupported conversation source: {other}"),
    }
}

fn normalize_plan_tool_filter(source: Option<&str>) -> Result<Option<&'static str>> {
    let Some(source) = source.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let normalized = source.to_ascii_lowercase().replace('_', "-");
    match normalized.as_str() {
        "all" => Ok(None),
        "claude" | "claude-code" | "claudecode" => Ok(Some("claude")),
        "cursor" => Ok(Some("cursor")),
        "other" => Ok(Some("other")),
        other => bail!("Unsupported plan source: {other}"),
    }
}

fn normalize_source_filter(folder: FolderKind, source: Option<&str>) -> Result<Option<&'static str>> {
    match folder {
        FolderKind::Conversations => normalize_conversation_tool_filter(source),
        FolderKind::Plans => normalize_plan_tool_filter(source),
        _ => Ok(None),
    }
}

fn conversation_tool_from_content(rel_path: &str, head: &str) -> &'static str {
    if !rel_path.starts_with("conversations/") {
        return "other";
    }
    let rest = rel_path.strip_prefix("conversations/").unwrap_or("");
    let first = rest.split('/').next().unwrap_or("");
    match first {
        "claude-code" | "claude" => return "claude-code",
        "codex" => return "codex",
        _ => {}
    }
    let source = frontmatter_value(head.trim_start_matches('\u{feff}'), "source")
        .unwrap_or_default()
        .to_ascii_lowercase();
    if source.contains("claude") {
        "claude-code"
    } else if source.contains("codex") {
        "codex"
    } else {
        "other"
    }
}

fn conversation_tool_for_path(sync_dir: &Path, rel_path: &str) -> &'static str {
    let rest = rel_path.strip_prefix("conversations/").unwrap_or("");
    match rest.split('/').next().unwrap_or("") {
        "claude-code" | "claude" => return "claude-code",
        "codex" => return "codex",
        _ => {}
    }
    let head = read_head_text(&sync_dir.join(rel_path), HEAD_BYTES);
    conversation_tool_from_content(rel_path, &head)
}

fn plan_tool_from_path(rel_path: &str) -> Option<&'static str> {
    if rel_path.starts_with("plans/") {
        let rest = rel_path.strip_prefix("plans/").unwrap_or("");
        let first = rest.split('/').next().unwrap_or("");
        return Some(match first {
            "claude" => "claude",
            "cursor" => "cursor",
            _ => "other",
        });
    }
    if rel_path.starts_with("notes/plan/") {
        return Some("other");
    }
    None
}

fn tool_for_path(rel_path: &str, head: &str) -> Option<String> {
    if rel_path.starts_with("conversations/") {
        return Some(conversation_tool_from_content(rel_path, head).to_string());
    }
    if rel_path.starts_with("plans/") || rel_path.starts_with("notes/plan/") {
        return plan_tool_from_path(rel_path).map(ToString::to_string);
    }
    if rel_path.starts_with("claude-config/") {
        return Some("claude".to_string());
    }
    if rel_path.starts_with("cursor-config/") {
        return Some("cursor".to_string());
    }
    None
}

fn source_label_for(rel_path: &str, tool: Option<&str>, head: &str, screenshot: bool) -> String {
    if rel_path.starts_with("conversations/") {
        return match tool {
            Some("claude-code") => "Claude Code".to_string(),
            Some("codex") => "Codex".to_string(),
            _ => "Conversation".to_string(),
        };
    }
    if rel_path.starts_with("clips/") {
        if screenshot {
            return "Clipboard image".to_string();
        }
        return match frontmatter_value(head.trim_start_matches('\u{feff}'), "source") {
            Some("clipboard-image") => "Clipboard image".to_string(),
            Some("clipboard") | None | Some("") => "Clipboard".to_string(),
            Some(other) => other.to_string(),
        };
    }
    if rel_path.starts_with("notes/manual/") {
        return "Manual".to_string();
    }
    if rel_path.starts_with("notes/scratch/") {
        return "Scratch".to_string();
    }
    if rel_path.starts_with("notes/daily/") {
        return "Daily".to_string();
    }
    if rel_path.starts_with("plans/") || rel_path.starts_with("notes/plan/") {
        return match tool {
            Some("claude") => "Claude Plan".to_string(),
            Some("cursor") => "Cursor Plan".to_string(),
            _ => "Plan".to_string(),
        };
    }
    if rel_path.starts_with("imports/")
        || rel_path.starts_with("notes/imports/")
        || rel_path.starts_with("notes/import/")
    {
        return "Imported".to_string();
    }
    if rel_path.starts_with("claude-config/") {
        return "Claude Code".to_string();
    }
    if rel_path.starts_with("cursor-config/") {
        return "Cursor".to_string();
    }
    if rel_path.starts_with("notes/") {
        return "Note".to_string();
    }
    "File".to_string()
}

fn frontmatter_usize(head: &str, key: &str) -> Option<usize> {
    frontmatter_value(head.trim_start_matches('\u{feff}'), key)
        .and_then(|value| value.trim().parse::<usize>().ok())
}

fn frontmatter_text(head: &str, key: &str) -> Option<String> {
    frontmatter_value(head.trim_start_matches('\u{feff}'), key)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
}

struct UnreadState {
    folders: BTreeMap<String, UnreadFolder>,
}

struct UnreadFolder {
    initialized: bool,
    seen: BTreeMap<String, String>,
}

#[derive(Debug, Deserialize, Default)]
struct UnreadStateFile {
    #[serde(default)]
    folders: BTreeMap<String, UnreadFolderFile>,
}

#[derive(Debug, Deserialize, Default)]
struct UnreadFolderFile {
    #[serde(default)]
    initialized: bool,
    #[serde(default)]
    seen: BTreeMap<String, String>,
}

impl UnreadState {
    fn load(sync_dir: &Path) -> Self {
        let path = resolve_state_dir(sync_dir).join(UNREAD_STATE_FILE);
        let raw = match std::fs::read_to_string(&path) {
            Ok(raw) => raw,
            Err(_) => return Self { folders: BTreeMap::new() },
        };
        let parsed: UnreadStateFile = serde_json::from_str(&raw).unwrap_or_default();
        let folders = parsed
            .folders
            .into_iter()
            .map(|(name, folder)| {
                (
                    name,
                    UnreadFolder {
                        initialized: folder.initialized,
                        seen: folder.seen,
                    },
                )
            })
            .collect();
        Self { folders }
    }

    fn is_unread(&self, rel_path: &str, mtime_ms: i64, size: u64) -> bool {
        let folder = rel_path.split('/').next().unwrap_or("");
        if !matches!(folder, "notes" | "conversations" | "plans") {
            return false;
        }
        let Some(folder_state) = self.folders.get(folder) else {
            return false;
        };
        if !folder_state.initialized {
            return false;
        }
        let signature = format!("{mtime_ms}:{size}");
        folder_state
            .seen
            .get(rel_path)
            .map(|seen| seen != &signature)
            .unwrap_or(true)
    }
}

struct ContentRow {
    rel_path: String,
    title: String,
    date: String,
    activity_at: String,
    activity_ts: i64,
    file_mtime_ms: i64,
    file_size: u64,
    is_clip_image: bool,
}

fn index_is_usable(sync_dir: &Path) -> Option<Connection> {
    let db_path = resolve_index_db_path(sync_dir);
    if !db_path.exists() {
        return None;
    }
    let conn = database::open_existing(&db_path).ok()?;
    match database::index_is_ready(&conn) {
        Ok(true) => Some(conn),
        _ => None,
    }
}

fn load_rows_from_index(
    conn: &Connection,
    prefixes: &[&str],
    query: Option<&str>,
) -> Result<Vec<ContentRow>> {
    let mut sql = String::from(
        "SELECT file_path, title, created_at, activity_at, activity_ts, file_mtime_ms, file_size \
         FROM documents WHERE (",
    );
    let mut params: Vec<rusqlite::types::Value> = Vec::new();
    for (index, prefix) in prefixes.iter().enumerate() {
        if index > 0 {
            sql.push_str(" OR ");
        }
        sql.push_str("file_path LIKE ?");
        params.push(rusqlite::types::Value::Text(format!("{prefix}%")));
    }
    sql.push(')');
    if let Some(query) = query.map(str::trim).filter(|q| !q.is_empty()) {
        let lowered = query.to_lowercase();
        sql.push_str(
            " AND (instr(lower(title), ?) > 0 OR instr(lower(file_path), ?) > 0 OR EXISTS (\
             SELECT 1 FROM search_index si WHERE si.doc_id = documents.id AND instr(lower(si.content), ?) > 0))",
        );
        for _ in 0..3 {
            params.push(rusqlite::types::Value::Text(lowered.clone()));
        }
    }
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(params.iter()), |row| {
        let rel_path: String = row.get(0)?;
        let title: String = row.get(1)?;
        let date: String = row.get(2)?;
        let activity_at: String = row.get(3)?;
        let activity_ts: i64 = row.get(4)?;
        let file_mtime_ms: i64 = row.get(5)?;
        let file_size: i64 = row.get(6)?;
        Ok(ContentRow {
            is_clip_image: rel_path.ends_with("-screenshot.md"),
            rel_path,
            title,
            date,
            activity_at,
            activity_ts,
            file_mtime_ms,
            file_size: file_size.max(0) as u64,
        })
    })?;
    Ok(rows.filter_map(|row| row.ok()).collect())
}

fn load_rows_from_filesystem(
    sync_dir: &Path,
    folder: FolderKind,
    prefixes: &[&str],
    query: Option<&str>,
) -> Vec<ContentRow> {
    let query_lower = query
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .map(|q| q.to_lowercase());
    let mut rows = Vec::new();
    let mut seen = HashSet::new();
    for prefix in prefixes {
        let target = sync_dir.join(prefix.trim_end_matches('/'));
        if !target.exists() {
            continue;
        }
        for entry in walkdir::WalkDir::new(&target)
            .into_iter()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_type().is_file())
        {
            let path = entry.path();
            if !is_listed_file_for(folder, path) {
                continue;
            }
            let rel_path = match path
                .strip_prefix(sync_dir)
                .ok()
                .map(|rel| rel.to_string_lossy().replace('\\', "/"))
            {
                Some(rel) if !rel.is_empty() && !has_hidden_component(&rel) => rel,
                _ => continue,
            };
            if !seen.insert(rel_path.clone()) {
                continue;
            }
            let Ok(meta) = path.metadata() else {
                continue;
            };
            let modified_time = meta.modified().unwrap_or(UNIX_EPOCH);
            let bytes = read_bytes_limited(path, MAX_SCAN_BYTES);
            let content = String::from_utf8_lossy(&bytes);
            if let Some(query_lower) = &query_lower {
                let rel_lower = rel_path.to_lowercase();
                let content_lower = content.to_lowercase();
                if !rel_lower.contains(query_lower) && !content_lower.contains(query_lower) {
                    continue;
                }
            }
            let title = extract_display_title(path, &rel_path, &content);
            let date = record_date_for(path, &content);
            let (activity_at, activity_ts) = record_timestamp_for_markdown(&content, modified_time);
            let (file_mtime_ms, file_size) = file_signature(&meta);
            rows.push(ContentRow {
                is_clip_image: folder == FolderKind::Clips
                    && (is_clipboard_image_content(&content)
                        || rel_path.ends_with("-screenshot.md")),
                rel_path,
                title,
                date,
                activity_at,
                activity_ts,
                file_mtime_ms,
                file_size,
            });
        }
    }
    rows
}

fn current_signature(sync_dir: &Path, row: &ContentRow) -> (i64, u64) {
    let full = sync_dir.join(&row.rel_path);
    full.metadata()
        .ok()
        .filter(|meta| meta.is_file())
        .map(|meta| file_signature(&meta))
        .unwrap_or((row.file_mtime_ms, row.file_size))
}

fn build_content_item(
    sync_dir: &Path,
    row: &ContentRow,
    starred_set: &HashSet<String>,
    unread_state: &UnreadState,
    pending_set: &HashSet<String>,
) -> ContentItem {
    let full = sync_dir.join(&row.rel_path);
    let meta = full.metadata().ok().filter(|meta| meta.is_file());
    let exists = meta.is_some();
    let (mtime_ms, size) = meta
        .as_ref()
        .map(file_signature)
        .unwrap_or((row.file_mtime_ms, row.file_size));
    let head = if exists {
        read_head_text(&full, HEAD_BYTES)
    } else {
        String::new()
    };
    let title = if !head.trim().is_empty() {
        extract_display_title(&full, &row.rel_path, &head)
    } else if !row.title.trim().is_empty() {
        row.title.clone()
    } else {
        fallback_title(&row.rel_path)
    };
    let kind = kind_for_path(&row.rel_path);
    let source_type = source_type_for_rel(&row.rel_path);
    let is_clip = kind == "clip";
    let screenshot = is_clip
        && (row.is_clip_image
            || is_clipboard_image_content(&head)
            || row.rel_path.ends_with("-screenshot.md"));
    let tool = tool_for_path(&row.rel_path, &head);
    let source = source_label_for(&row.rel_path, tool.as_deref(), &head, screenshot);
    let image_path = if is_clip && screenshot {
        resolve_clip_image_path(sync_dir, &row.rel_path, &head)
    } else {
        None
    };
    let preview = if is_clip && screenshot {
        String::new()
    } else {
        preview_from_content(&head)
    };
    let date = if !row.date.trim().is_empty() {
        row.date.clone()
    } else {
        row.activity_at.clone()
    };
    let (modified_at, modified_ts) = if let Some(meta) = &meta {
        let modified_time = meta.modified().unwrap_or(UNIX_EPOCH);
        record_timestamp_for_markdown(&head, modified_time)
    } else {
        (row.activity_at.clone(), row.activity_ts)
    };
    let synced = if is_clip && screenshot {
        Some(!pending_set.contains(&row.rel_path))
    } else {
        None
    };
    let messages = if kind == "conversation" {
        frontmatter_usize(&head, "messages")
    } else {
        None
    };
    let model = frontmatter_text(&head, "model");
    let project = frontmatter_text(&head, "project");
    let session_id = frontmatter_text(&head, "session_id");

    ContentItem {
        path: row.rel_path.clone(),
        title,
        preview,
        kind: kind.to_string(),
        source_type: source_type.to_string(),
        source,
        tool,
        date,
        modified_at,
        modified_ts,
        size_bytes: size,
        starred: starred_set.contains(&row.rel_path),
        unread: unread_state.is_unread(&row.rel_path, mtime_ms, size),
        exists,
        screenshot,
        image_path,
        synced,
        messages,
        model,
        project,
        session_id,
    }
}

fn sort_rows(rows: &mut [ContentRow], sort: Option<&str>) {
    let sort = sort.unwrap_or("updated").trim().to_ascii_lowercase();
    match sort.as_str() {
        "title" | "name" => rows.sort_by(|a, b| {
            a.title
                .to_lowercase()
                .cmp(&b.title.to_lowercase())
                .then_with(|| a.rel_path.cmp(&b.rel_path))
        }),
        "created" => rows.sort_by(|a, b| {
            b.date
                .cmp(&a.date)
                .then_with(|| b.activity_ts.cmp(&a.activity_ts))
                .then_with(|| a.rel_path.cmp(&b.rel_path))
        }),
        _ => rows.sort_by(|a, b| {
            b.activity_ts
                .cmp(&a.activity_ts)
                .then_with(|| a.rel_path.cmp(&b.rel_path))
        }),
    }
}

pub fn list_content_at(sync_dir: &Path, params: ListContentParams) -> Result<ContentListPage> {
    ensure_sync_dir(sync_dir)?;
    let folder = parse_folder(&params.folder)?;
    let prefixes = prefixes_for(folder, params.kind.as_deref())?;
    let clip_kind = if folder == FolderKind::Clips {
        parse_clip_kind(params.kind.as_deref())?
    } else {
        ClipKind::All
    };
    let mut source_filter = normalize_source_filter(folder, params.source.as_deref())?;
    if folder == FolderKind::Conversations && source_filter.is_none() {
        if let Some(kind) = params.kind.as_deref() {
            if let Ok(Some(tool)) = normalize_conversation_tool_filter(Some(kind)) {
                source_filter = Some(tool);
            }
        }
    }
    let query = params
        .query
        .as_deref()
        .map(str::trim)
        .filter(|q| !q.is_empty());

    let rows = if matches!(folder, FolderKind::ClaudeConfig | FolderKind::CursorConfig) {
        load_rows_from_filesystem(sync_dir, folder, &prefixes, query)
    } else if let Some(conn) = index_is_usable(sync_dir) {
        match load_rows_from_index(&conn, &prefixes, query) {
            Ok(rows) => rows,
            Err(_) => load_rows_from_filesystem(sync_dir, folder, &prefixes, query),
        }
    } else {
        load_rows_from_filesystem(sync_dir, folder, &prefixes, query)
    };

    let starred_set = favorites::favorite_rel_path_set(sync_dir);
    let unread_state = UnreadState::load(sync_dir);
    let mut filtered: Vec<ContentRow> = rows
        .into_iter()
        .filter(|row| {
            if params.starred_only && !starred_set.contains(&row.rel_path) {
                return false;
            }
            if params.unread_only {
                let (mtime_ms, size) = current_signature(sync_dir, row);
                if !unread_state.is_unread(&row.rel_path, mtime_ms, size) {
                    return false;
                }
            }
            if let Some(source_filter) = source_filter {
                let matches = match folder {
                    FolderKind::Conversations => {
                        conversation_tool_for_path(sync_dir, &row.rel_path) == source_filter
                    }
                    FolderKind::Plans => {
                        plan_tool_from_path(&row.rel_path).unwrap_or("other") == source_filter
                    }
                    _ => true,
                };
                if !matches {
                    return false;
                }
            }
            if folder == FolderKind::Clips {
                match clip_kind {
                    ClipKind::Image if !row.is_clip_image => return false,
                    ClipKind::Text if row.is_clip_image => return false,
                    _ => {}
                }
            }
            true
        })
        .collect();

    sort_rows(&mut filtered, params.sort.as_deref());
    let total = filtered.len();
    let limit = params.limit.clamp(1, MAX_LIST_LIMIT);
    let offset = params.offset.min(total);
    let page_rows: Vec<ContentRow> = filtered.into_iter().skip(offset).take(limit).collect();
    let pending_set: HashSet<String> = if folder == FolderKind::Clips {
        pending_images::list(sync_dir).into_iter().collect()
    } else {
        HashSet::new()
    };
    let items: Vec<ContentItem> = page_rows
        .into_iter()
        .map(|row| build_content_item(sync_dir, &row, &starred_set, &unread_state, &pending_set))
        .collect();
    let has_more = offset + items.len() < total;

    Ok(ContentListPage {
        items,
        total,
        has_more,
    })
}

fn blank_detail(
    rel_path: &str,
    title: String,
    exists: bool,
    is_binary: bool,
    starred: bool,
    unread: bool,
    modified_at: String,
    modified_ts: i64,
    size_bytes: u64,
) -> ContentDetail {
    let kind = kind_for_path(rel_path);
    let source_type = source_type_for_rel(rel_path);
    let tool = tool_for_path(rel_path, "");
    let source = source_label_for(rel_path, tool.as_deref(), "", false);
    let screenshot = rel_path.starts_with("clips/") && rel_path.ends_with("-screenshot.md");
    ContentDetail {
        path: rel_path.to_string(),
        title,
        content: String::new(),
        kind: kind.to_string(),
        source_type: source_type.to_string(),
        source,
        tool,
        date: modified_at.clone(),
        modified_at,
        modified_ts,
        size_bytes,
        starred,
        unread,
        exists,
        is_binary,
        screenshot,
        image_path: None,
        image_base64: None,
        image_mime: None,
        synced: None,
        messages: None,
        model: None,
        project: None,
        session_id: None,
    }
}

pub fn read_content_at(sync_dir: &Path, path: &str) -> Result<ContentDetail> {
    ensure_sync_dir(sync_dir)?;
    let rel_path = normalize_rel_path(path)?;
    if !is_content_root(&rel_path) {
        bail!("Unsupported content path: {rel_path}");
    }
    let full_path = sync_dir.join(&rel_path);
    validate_inside_base(sync_dir, &full_path)?;
    let starred = favorites::favorite_rel_path_set(sync_dir).contains(&rel_path);
    let unread_state = UnreadState::load(sync_dir);

    if !full_path.exists() {
        return Ok(blank_detail(
            &rel_path,
            fallback_title(&rel_path),
            false,
            false,
            starred,
            false,
            String::new(),
            0,
            0,
        ));
    }
    let meta = full_path.metadata()?;
    if !meta.is_file() {
        bail!("Not a file: {rel_path}");
    }
    let (mtime_ms, size) = file_signature(&meta);
    let modified_time = meta.modified().unwrap_or(UNIX_EPOCH);
    let unread = unread_state.is_unread(&rel_path, mtime_ms, size);

    let mut binary = is_binary_path(&full_path);
    let mut content = String::new();
    if !binary {
        let bytes = std::fs::read(&full_path)?;
        if bytes.iter().take(8192).any(|byte| *byte == 0) {
            binary = true;
        } else {
            content = String::from_utf8_lossy(&bytes).into_owned();
        }
    }

    if binary {
        let modified_at = {
            let dt: chrono::DateTime<chrono::Local> = modified_time.into();
            dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
        };
        let screenshot = rel_path.starts_with("clips/") && is_image_path(&full_path);
        let kind = kind_for_path(&rel_path);
        let source_type = source_type_for_rel(&rel_path);
        let tool = tool_for_path(&rel_path, "");
        let source = source_label_for(&rel_path, tool.as_deref(), "", screenshot);
        return Ok(ContentDetail {
            path: rel_path.clone(),
            title: fallback_title(&rel_path),
            content: String::new(),
            kind: kind.to_string(),
            source_type: source_type.to_string(),
            source,
            tool,
            date: modified_at.clone(),
            modified_at,
            modified_ts: mtime_ms,
            size_bytes: size,
            starred,
            unread,
            exists: true,
            is_binary: true,
            screenshot,
            image_path: if screenshot { Some(rel_path.clone()) } else { None },
            image_base64: None,
            image_mime: if screenshot {
                Some(image_mime_for_path(&full_path).to_string())
            } else {
                None
            },
            synced: if screenshot {
                Some(!pending_images::contains(sync_dir, &rel_path))
            } else {
                None
            },
            messages: None,
            model: None,
            project: None,
            session_id: None,
        });
    }

    let title = extract_display_title(&full_path, &rel_path, &content);
    let kind = kind_for_path(&rel_path);
    let source_type = source_type_for_rel(&rel_path);
    let screenshot = rel_path.starts_with("clips/")
        && (is_clipboard_image_content(&content) || rel_path.ends_with("-screenshot.md"));
    let tool = tool_for_path(&rel_path, &content);
    let source = source_label_for(&rel_path, tool.as_deref(), &content, screenshot);
    let (modified_at, modified_ts) = record_timestamp_for_markdown(&content, modified_time);
    let date = frontmatter_record_datetime_raw(&content).unwrap_or_else(|| modified_at.clone());
    let image_path = if screenshot {
        resolve_clip_image_path(sync_dir, &rel_path, &content)
    } else {
        None
    };
    let mut image_base64 = None;
    let mut image_mime = None;
    if let Some(image_rel) = &image_path {
        let image_full = sync_dir.join(image_rel);
        let valid = validate_inside_base(sync_dir, &image_full).is_ok();
        let image_meta = if valid { image_full.metadata().ok() } else { None };
        if let Some(image_meta) = image_meta.filter(|meta| meta.is_file()) {
            if image_meta.len() <= MAX_IMAGE_BASE64_BYTES {
                if let Ok(bytes) = std::fs::read(&image_full) {
                    image_base64 =
                        Some(base64::engine::general_purpose::STANDARD.encode(&bytes));
                    image_mime = Some(image_mime_for_path(&image_full).to_string());
                }
            } else if image_mime.is_none() {
                image_mime = Some(image_mime_for_path(&image_full).to_string());
            }
        }
    }
    let synced = if screenshot {
        Some(!pending_images::contains(sync_dir, &rel_path))
    } else {
        None
    };
    let messages = if kind == "conversation" {
        frontmatter_usize(&content, "messages")
    } else {
        None
    };
    let model = frontmatter_text(&content, "model");
    let project = frontmatter_text(&content, "project");
    let session_id = frontmatter_text(&content, "session_id");

    Ok(ContentDetail {
        path: rel_path,
        title,
        content,
        kind: kind.to_string(),
        source_type: source_type.to_string(),
        source,
        tool,
        date,
        modified_at,
        modified_ts,
        size_bytes: size,
        starred,
        unread,
        exists: true,
        is_binary: false,
        screenshot,
        image_path,
        image_base64,
        image_mime,
        synced,
        messages,
        model,
        project,
        session_id,
    })
}

fn commit_local(sync_dir: &Path, message: &str) -> Result<bool> {
    let result = git::commit_only_with_options(
        sync_dir,
        message,
        git::CommitOptions { notify: false },
    )
    .with_context(|| format!("Failed to commit local changes: {message}"))?;
    Ok(result.committed)
}

/// Commit local changes without pushing when the folder is a git repository.
/// Returns `Ok(false)` for non-repository temp libraries.
pub fn commit_local_change(sync_dir: &Path, message: &str) -> Result<bool> {
    if !sync_dir.join(".git").exists() {
        return Ok(false);
    }
    commit_local(sync_dir, message)
}

pub fn index_file_if_db_exists(sync_dir: &Path, rel_path: &str) -> Result<()> {
    let db_path = resolve_index_db_path(sync_dir);
    if !db_path.exists() {
        return Ok(());
    }
    let conn = database::open_or_create(&db_path)?;
    let _ = database::index_relative_file(&conn, sync_dir, rel_path)?;
    Ok(())
}

pub fn remove_index_file_if_db_exists(sync_dir: &Path, rel_path: &str) -> Result<()> {
    let db_path = resolve_index_db_path(sync_dir);
    if !db_path.exists() {
        return Ok(());
    }
    let conn = database::open_or_create(&db_path)?;
    let _ = database::remove_relative_file(&conn, sync_dir, rel_path)?;
    Ok(())
}

fn attachment_ext_from_mime(mime: &str) -> &'static str {
    match mime.split(';').next().unwrap_or("").trim() {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        "application/pdf" => "pdf",
        "text/plain" => "txt",
        "text/markdown" => "md",
        _ => "bin",
    }
}

fn sanitize_attachment_stem(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' { c } else { '-' })
        .collect();
    let trimmed = cleaned.trim().replace(' ', "-");
    if trimmed.is_empty() { "pasted-file".to_string() } else { trimmed.chars().take(60).collect() }
}

pub fn save_pasted_attachment_at(
    sync_dir: &Path,
    base64_data: &str,
    mime_type: &str,
    file_name: Option<&str>,
) -> Result<SavedAttachment> {
    ensure_sync_dir(sync_dir)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data.as_bytes())
        .map_err(|e| anyhow!("Invalid attachment data: {e}"))?;
    if bytes.is_empty() {
        bail!("Attachment is empty");
    }
    if bytes.len() > MAX_IMAGE_BASE64_BYTES as usize {
        bail!("Attachment is too large");
    }
    let now = chrono::Local::now();
    let file_name = file_name.filter(|n| !n.trim().is_empty());
    let ext = file_name
        .and_then(|n| Path::new(n).extension().map(|e| e.to_string_lossy().to_string()))
        .filter(|e| !e.is_empty())
        .unwrap_or_else(|| attachment_ext_from_mime(mime_type).to_string());
    let stem = file_name
        .and_then(|n| Path::new(n).file_stem().map(|e| e.to_string_lossy().to_string()))
        .unwrap_or_else(|| {
            if mime_type.starts_with("image/") { "pasted-image".to_string() } else { "pasted-file".to_string() }
        });
    let stem = sanitize_attachment_stem(&stem);
    let filename = format!("{}-{}.{}", now.format("%H-%M-%S"), stem, ext);
    let (rel_path, markdown) = if mime_type.starts_with("image/") {
        let date_dir = now.format("%Y-%m-%d").to_string();
        let rel = format!("clips/{date_dir}/{filename}");
        (rel.clone(), format!("![{stem}](/{rel})"))
    } else {
        let base = if mime_type.starts_with("application/pdf") { "imports/docs" } else { "imports/other" };
        let rel = format!("{base}/{}-{filename}", now.format("%Y%m%d"));
        (rel.clone(), format!("[{stem}](/{rel})"))
    };
    let full = sync_dir.join(&rel_path);
    if let Some(parent) = full.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&full, bytes)?;
    if rel_path.ends_with(".md") {
        index_file_if_db_exists(sync_dir, &rel_path)?;
    }
    let _ = commit_local_change(sync_dir, &format!("attach: {rel_path}"));
    Ok(SavedAttachment {
        path: rel_path.clone(),
        markdown,
        message: format!("Saved attachment {rel_path}"),
    })
}

pub fn save_content_at(sync_dir: &Path, path: &str, content: &str) -> Result<SaveContentResult> {
    ensure_sync_dir(sync_dir)?;
    let rel_path = normalize_rel_path(path)?;
    if !is_content_root(&rel_path) {
        bail!("Unsupported content path: {rel_path}");
    }
    if is_read_only_document(&rel_path) {
        bail!("This document is read-only: {rel_path}");
    }
    if !is_editable_root(&rel_path) {
        bail!("Unsupported content path: {rel_path}");
    }
    if !extension_is_markdown(Path::new(&rel_path)) {
        bail!("Only Markdown files can be edited: {rel_path}");
    }
    let full_path = sync_dir.join(&rel_path);
    validate_inside_base(sync_dir, &full_path)?;
    if !full_path.is_file() {
        bail!("File not found: {rel_path}");
    }

    let now = chrono::Local::now();
    let next_content = files::refresh_updated_frontmatter(content, &now);
    let written = files::write_note(sync_dir, &rel_path, &next_content)?;
    index_file_if_db_exists(sync_dir, &rel_path)?;
    let committed = commit_local(sync_dir, &format!("edit: {rel_path}"))?;
    let modified_time = written
        .metadata()
        .ok()
        .and_then(|meta| meta.modified().ok())
        .unwrap_or(UNIX_EPOCH);
    let (modified_at, _) = record_timestamp_for_markdown(&next_content, modified_time);

    Ok(SaveContentResult {
        path: rel_path,
        modified_at,
        committed,
    })
}

fn derive_title_from_content(content: &str, now: &chrono::DateTime<chrono::Local>) -> String {
    let first_line = content
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|line| line.trim_start_matches('#').trim())
        .filter(|line| !line.is_empty())
        .map(|line| line.chars().take(60).collect::<String>());
    first_line.unwrap_or_else(|| now.format("%Y-%m-%d %H:%M").to_string())
}

fn collapse_whitespace(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn create_note_at(
    sync_dir: &Path,
    title: Option<&str>,
    content: &str,
    kind: &str,
) -> Result<CreateNoteResult> {
    ensure_sync_dir(sync_dir)?;
    if content.trim().is_empty() {
        bail!("Content is required");
    }
    let normalized_kind = kind.trim().to_ascii_lowercase();
    let now = chrono::Local::now();
    let trimmed_title = title
        .map(collapse_whitespace)
        .filter(|value| !value.is_empty());
    let (rel_path, message) = match normalized_kind.as_str() {
        "scratch" => {
            let body = match &trimmed_title {
                Some(title) => format!("# {title}\n\n{content}"),
                None => content.to_string(),
            };
            let rel_path = files::create_scratch(sync_dir, &body)?;
            (rel_path, "note: create scratch".to_string())
        }
        "manual" => {
            let title = trimmed_title
                .unwrap_or_else(|| derive_title_from_content(content, &now));
            let rel_path = files::write_manual(sync_dir, &title, content, false)?;
            (rel_path, format!("manual: create {title}"))
        }
        other => bail!("Unsupported note kind: {other}"),
    };
    index_file_if_db_exists(sync_dir, &rel_path)?;
    let committed = commit_local(sync_dir, &message)?;
    let detail = read_content_at(sync_dir, &rel_path)?;
    Ok(CreateNoteResult { detail, committed })
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrashEntry {
    original_path: String,
    staged_path: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrashManifest {
    entries: Vec<TrashEntry>,
    deleted_at: String,
}

fn move_file(src: &Path, dst: &Path) -> Result<()> {
    if let Some(parent) = dst.parent() {
        std::fs::create_dir_all(parent)
            .with_context(|| format!("Failed to create {}", parent.display()))?;
    }
    match std::fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(rename_error) => {
            std::fs::copy(src, dst)
                .with_context(|| format!("Failed to move {}", src.display()))?;
            std::fs::remove_file(src).with_context(|| {
                format!(
                    "Copied {} but failed to remove original: {rename_error}",
                    src.display()
                )
            })
        }
    }
}

fn cleanup_trash(state_dir: &Path) {
    let trash_root = state_dir.join(TRASH_DIR_NAME);
    if trash_root.exists() {
        let _ = std::fs::remove_dir_all(&trash_root);
    }
    let _ = std::fs::remove_file(state_dir.join(TRASH_MANIFEST_NAME));
}

fn clip_image_to_md_rel(image_rel: &str) -> String {
    let path = Path::new(image_rel);
    let parent = path
        .parent()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .filter(|p| !p.is_empty());
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let md_name = format!("{stem}.md");
    match parent {
        Some(parent) => format!("{parent}/{md_name}"),
        None => md_name,
    }
}

fn companion_paths_for_delete(sync_dir: &Path, rel_path: &str) -> Result<Vec<String>> {
    let mut targets = vec![rel_path.to_string()];
    if rel_path.starts_with("clips/") {
        if rel_path.ends_with(".md") {
            let content = std::fs::read_to_string(sync_dir.join(rel_path)).unwrap_or_default();
            if is_clipboard_image_content(&content) || rel_path.ends_with("-screenshot.md") {
                if let Some(image_rel) = resolve_clip_image_path(sync_dir, rel_path, &content) {
                    if image_rel.starts_with("clips/")
                        && sync_dir.join(&image_rel).is_file()
                        && !targets.contains(&image_rel)
                    {
                        targets.push(image_rel);
                    }
                }
            }
        } else if is_image_path(Path::new(rel_path)) {
            let md_rel = clip_image_to_md_rel(rel_path);
            let md_full = sync_dir.join(&md_rel);
            if md_full.is_file() {
                let md_content = std::fs::read_to_string(&md_full).unwrap_or_default();
                if (is_clipboard_image_content(&md_content)
                    || md_rel.ends_with("-screenshot.md"))
                    && !targets.contains(&md_rel)
                {
                    targets.push(md_rel);
                }
            }
        }
    } else if (rel_path.starts_with("imports/")
        || rel_path.starts_with("notes/imports/")
        || rel_path.starts_with("notes/import/"))
        && rel_path.ends_with(".md")
    {
        let base = &rel_path[..rel_path.len() - 3];
        let last = base.rsplit('/').next().unwrap_or("");
        if last.contains('.') && sync_dir.join(base).is_file() {
            targets.push(base.to_string());
        }
    }
    Ok(targets)
}

pub fn delete_content_at(sync_dir: &Path, path: &str) -> Result<DeleteContentResult> {
    ensure_sync_dir(sync_dir)?;
    let rel_path = normalize_rel_path(path)?;
    if !is_content_root(&rel_path) {
        bail!("Unsupported content path: {rel_path}");
    }
    if !is_deletable_root(&rel_path) {
        bail!("This document is read-only: {rel_path}");
    }
    let primary = sync_dir.join(&rel_path);
    validate_inside_base(sync_dir, &primary)?;
    if !primary.is_file() {
        bail!("File not found: {rel_path}");
    }

    let target_candidates = companion_paths_for_delete(sync_dir, &rel_path)?;
    let mut targets = Vec::new();
    for target in target_candidates {
        let normalized = normalize_rel_path(&target)?;
        if !is_content_root(&normalized) {
            continue;
        }
        if sync_dir.join(&normalized).is_file() && !targets.contains(&normalized) {
            targets.push(normalized);
        }
    }
    if targets.is_empty() {
        bail!("File not found: {rel_path}");
    }

    let state_dir = resolve_state_dir(sync_dir);
    let trash_root = state_dir.join(TRASH_DIR_NAME);
    cleanup_trash(&state_dir);
    std::fs::create_dir_all(&trash_root)?;
    let mut entries = Vec::new();
    let mut moved = Vec::new();
    for target in targets {
        let src = sync_dir.join(&target);
        if !src.is_file() {
            continue;
        }
        let staged_rel = normalize_rel_path(&target)?;
        let dst = trash_root.join(&staged_rel);
        move_file(&src, &dst)
            .with_context(|| format!("Failed to move {target} to trash"))?;
        entries.push(TrashEntry {
            original_path: target.clone(),
            staged_path: staged_rel,
        });
        moved.push(target);
    }
    if moved.is_empty() {
        cleanup_trash(&state_dir);
        bail!("File not found: {rel_path}");
    }
    let manifest = TrashManifest {
        entries,
        deleted_at: chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
    };
    let manifest_json = serde_json::to_string_pretty(&manifest)?;
    std::fs::write(state_dir.join(TRASH_MANIFEST_NAME), manifest_json)?;

    for target in &moved {
        if extension_is_markdown(Path::new(target)) {
            remove_index_file_if_db_exists(sync_dir, target)?;
        }
    }
    let _ = commit_local(sync_dir, &format!("delete: {rel_path}"))?;

    Ok(DeleteContentResult {
        path: rel_path,
        deleted_paths: moved.clone(),
        message: format!("Deleted {} file(s)", moved.len()),
        can_undo: true,
    })
}

pub fn undo_delete_at(sync_dir: &Path) -> Result<UndoDeleteResult> {
    ensure_sync_dir(sync_dir)?;
    let state_dir = resolve_state_dir(sync_dir);
    let trash_root = state_dir.join(TRASH_DIR_NAME);
    let manifest_path = state_dir.join(TRASH_MANIFEST_NAME);
    let raw = std::fs::read_to_string(&manifest_path).map_err(|_| anyhow!("Nothing to undo"))?;
    let manifest: TrashManifest =
        serde_json::from_str(&raw).map_err(|_| anyhow!("Nothing to undo"))?;
    if manifest.entries.is_empty() {
        cleanup_trash(&state_dir);
        bail!("Nothing to undo");
    }

    let mut restorable = Vec::new();
    for entry in &manifest.entries {
        let Ok(original) = normalize_rel_path(&entry.original_path) else {
            continue;
        };
        let Ok(staged) = normalize_rel_path(&entry.staged_path) else {
            continue;
        };
        if !is_content_root(&original) || !is_deletable_root(&original) {
            continue;
        }
        let staged_full = trash_root.join(&staged);
        if !staged_full.is_file() {
            continue;
        }
        let dest = sync_dir.join(&original);
        if dest.exists() {
            bail!("Cannot restore {original}: path already exists");
        }
        validate_inside_base(sync_dir, &dest)?;
        restorable.push((original, staged_full, dest));
    }
    if restorable.is_empty() {
        cleanup_trash(&state_dir);
        bail!("Nothing to undo");
    }

    let mut restored = Vec::new();
    for (original, staged_full, dest) in restorable {
        move_file(&staged_full, &dest)
            .with_context(|| format!("Failed to restore {original}"))?;
        if extension_is_markdown(Path::new(&original)) {
            index_file_if_db_exists(sync_dir, &original)?;
        }
        restored.push(original);
    }
    cleanup_trash(&state_dir);
    let committed = commit_local(sync_dir, &format!("undo delete: {}", restored.join(", ")))?;

    Ok(UndoDeleteResult {
        restored_paths: restored.clone(),
        message: format!("Restored {} file(s)", restored.len()),
        committed,
    })
}

fn normalize_search_type(filter: Option<&str>) -> Result<String> {
    let normalized = filter
        .unwrap_or("all")
        .trim()
        .to_ascii_lowercase()
        .replace('_', "-");
    match normalized.as_str() {
        "" | "all" => Ok("all".to_string()),
        "conversation" | "conversations" | "chat" | "chats" => Ok("conversation".to_string()),
        "note" | "notes" | "manual" | "scratch" => Ok("note".to_string()),
        "clip" | "clips" | "clipboard" => Ok("clip".to_string()),
        "plan" | "plans" => Ok("plan".to_string()),
        "config" | "configs" | "configuration" => Ok("config".to_string()),
        "import" | "imports" | "imported" => Ok("import".to_string()),
        other => bail!("Unsupported search type: {other}"),
    }
}

fn ensure_search_index(sync_dir: &Path) -> Result<Connection> {
    let db_path = resolve_index_db_path(sync_dir);
    let conn = database::open_or_create(&db_path)?;
    database::build_index_if_needed(&conn, sync_dir)?;
    Ok(conn)
}

fn build_search_item(
    sync_dir: &Path,
    result: database::SearchResult,
    starred_set: &HashSet<String>,
    unread_state: &UnreadState,
) -> SearchItem {
    let rel_path = result.file_path.replace('\\', "/");
    let full_path = sync_dir.join(&rel_path);
    let meta = full_path.metadata().ok().filter(|meta| meta.is_file());
    let exists = meta.is_some();
    let (mtime_ms, size) = meta
        .as_ref()
        .map(file_signature)
        .unwrap_or((0, 0));
    let head = if exists {
        read_head_text(&full_path, HEAD_BYTES)
    } else {
        String::new()
    };
    let title = if !head.trim().is_empty() {
        extract_display_title(&full_path, &rel_path, &head)
    } else if !result.title.trim().is_empty() {
        result.title.clone()
    } else {
        fallback_title(&rel_path)
    };
    let kind = kind_for_path(&rel_path);
    let source_type = if result.source_type.trim().is_empty() {
        source_type_for_rel(&rel_path).to_string()
    } else {
        result.source_type.clone()
    };
    let screenshot = rel_path.starts_with("clips/")
        && (is_clipboard_image_content(&head)
            || rel_path.ends_with("-screenshot.md"));
    let tool = tool_for_path(&rel_path, &head);
    let source = source_label_for(&rel_path, tool.as_deref(), &head, screenshot);
    let (modified_at, modified_ts) = if let Some(meta) = &meta {
        let modified_time = meta.modified().unwrap_or(UNIX_EPOCH);
        record_timestamp_for_markdown(&head, modified_time)
    } else {
        (result.date.clone(), 0)
    };
    let snippet = if result.snippet.trim().is_empty() {
        if screenshot {
            String::new()
        } else {
            preview_from_content(&head)
        }
    } else {
        result.snippet
    };
    let date = if modified_at.trim().is_empty() {
        result.date
    } else {
        modified_at.clone()
    };

    SearchItem {
        title,
        path: rel_path.clone(),
        item_type: source_type.clone(),
        source_type,
        kind: kind.to_string(),
        source,
        snippet,
        date,
        modified_at,
        modified_ts,
        starred: starred_set.contains(&rel_path),
        unread: unread_state.is_unread(&rel_path, mtime_ms, size),
        exists,
    }
}

pub fn search_content_at(
    sync_dir: &Path,
    query: &str,
    type_filter: Option<&str>,
    offset: usize,
    limit: usize,
) -> Result<SearchPage> {
    ensure_sync_dir(sync_dir)?;
    let filter = normalize_search_type(type_filter)?;
    let conn = ensure_search_index(sync_dir)?;
    let limit = limit.clamp(1, MAX_LIST_LIMIT);
    let starred_set = favorites::favorite_rel_path_set(sync_dir);
    let unread_state = UnreadState::load(sync_dir);
    let query = query.trim();

    if query.is_empty() {
        let total: usize = conn.query_row(
            "SELECT COUNT(*) FROM documents WHERE (?1 = 'all' OR source_type = ?1)",
            rusqlite::params![filter],
            |row| row.get(0),
        )?;
        let offset = offset.min(total);
        let mut stmt = conn.prepare(
            "SELECT source_type, title, file_path, activity_at FROM documents \
             WHERE (?1 = 'all' OR source_type = ?1) \
             ORDER BY activity_ts DESC, file_path ASC LIMIT ?2 OFFSET ?3",
        )?;
        let rows = stmt.query_map(
            rusqlite::params![filter, limit as i64, offset as i64],
            |row| {
                Ok(database::SearchResult {
                    source_type: row.get(0)?,
                    title: row.get(1)?,
                    file_path: row.get(2)?,
                    snippet: String::new(),
                    date: row.get(3)?,
                })
            },
        )?;
        let results: Vec<database::SearchResult> = rows.filter_map(|row| row.ok()).collect();
        let items: Vec<SearchItem> = results
            .into_iter()
            .map(|result| build_search_item(sync_dir, result, &starred_set, &unread_state))
            .collect();
        let has_more = offset + items.len() < total;
        return Ok(SearchPage {
            items,
            total,
            has_more,
        });
    }

    let results = match database::search_smart(&conn, query, &filter, MAX_SEARCH_FETCH) {
        Ok(results) => results,
        Err(_) => database::search_like(&conn, query, &filter, MAX_SEARCH_FETCH)
            .unwrap_or_default(),
    };
    let total = results.len();
    let offset = offset.min(total);
    let page: Vec<database::SearchResult> = results.into_iter().skip(offset).take(limit).collect();
    let items: Vec<SearchItem> = page
        .into_iter()
        .map(|result| build_search_item(sync_dir, result, &starred_set, &unread_state))
        .collect();
    let has_more = offset + items.len() < total;
    Ok(SearchPage {
        items,
        total,
        has_more,
    })
}

fn normalize_clip_image_links(content: &str, clip_path: &str) -> String {
    let clip_dir = clip_path
        .rsplit_once('/')
        .map(|(dir, _)| dir)
        .unwrap_or("");
    if clip_dir.is_empty() {
        return content.to_string();
    }
    let mut out = String::with_capacity(content.len());
    let mut rest = content;
    while let Some(idx) = rest.find("![") {
        out.push_str(&rest[..idx]);
        let after_open = &rest[idx..];
        let Some(rbrack) = after_open.find(']') else {
            out.push_str(after_open);
            return out;
        };
        let after_bracket = &after_open[rbrack + 1..];
        if !after_bracket.starts_with('(') {
            out.push_str(&after_open[..2]);
            rest = &after_open[2..];
            continue;
        }
        let after_paren = &after_bracket[1..];
        let Some(rparen) = after_paren.find(')') else {
            out.push_str(after_open);
            return out;
        };
        let src = &after_paren[..rparen];
        let src_trim = src.trim();
        let has_whitespace = src_trim.chars().any(char::is_whitespace);
        let is_absolute = src_trim.starts_with("http")
            || src_trim.starts_with("data:")
            || src_trim.starts_with('/');
        let new_src = if has_whitespace || src_trim.is_empty() {
            src.to_string()
        } else if is_absolute || has_content_root_prefix(src_trim) {
            src_trim.to_string()
        } else {
            format!("{clip_dir}/{src_trim}")
        };
        out.push_str(&after_open[..rbrack + 1]);
        out.push('(');
        out.push_str(&new_src);
        out.push(')');
        let consumed = idx + rbrack + rparen + 3;
        rest = &rest[consumed..];
    }
    out.push_str(rest);
    out
}

pub fn save_clips_as_note_at(sync_dir: &Path, paths: &[String]) -> Result<SaveClipsAsNoteResult> {
    ensure_sync_dir(sync_dir)?;
    if paths.is_empty() {
        bail!("No clips selected");
    }
    let mut blocks = Vec::new();
    for raw in paths {
        let rel_path = normalize_rel_path(raw)?;
        if !rel_path.starts_with("clips/") || !extension_is_markdown(Path::new(&rel_path)) {
            bail!("Invalid clip path: {rel_path}");
        }
        let full_path = sync_dir.join(&rel_path);
        validate_inside_base(sync_dir, &full_path)?;
        let content = std::fs::read_to_string(&full_path)
            .with_context(|| format!("File not found: {rel_path}"))?;
        let body = markdown_body(&content).trim();
        let normalized = normalize_clip_image_links(body, &rel_path);
        let trimmed = normalized.trim();
        if !trimmed.is_empty() {
            blocks.push(trimmed.to_string());
        }
    }
    if blocks.is_empty() {
        bail!("No clip content selected");
    }
    let merged = blocks.join("\n\n");
    let rel_path = files::create_scratch(sync_dir, &merged)?;
    index_file_if_db_exists(sync_dir, &rel_path)?;
    let committed = commit_local(sync_dir, "note: saved clips")?;
    let full_path = sync_dir.join(&rel_path);
    let written = std::fs::read_to_string(&full_path).unwrap_or_default();
    let title = extract_display_title(&full_path, &rel_path, &written);
    Ok(SaveClipsAsNoteResult {
        path: rel_path,
        title,
        committed,
    })
}

fn capture_result_message(new_count: usize, updated_count: usize, skipped_count: usize) -> String {
    if new_count == 0 && updated_count == 0 {
        if skipped_count == 0 {
            "No new conversations found.".to_string()
        } else {
            format!("No new conversations found ({skipped_count} skipped).")
        }
    } else {
        format!(
            "Captured {new_count} new, {updated_count} updated, {skipped_count} skipped."
        )
    }
}

pub fn capture_conversations_now_at(sync_dir: &Path) -> Result<CaptureNowResult> {
    ensure_sync_dir(sync_dir)?;
    let result = capture_service::capture_conversations(sync_dir, None, false)
        .context("Capture failed")?;
    let new_count = result.new_sessions;
    let updated_count = result.updated_sessions;
    let skipped_count = result.skipped;
    if new_count > 0 || updated_count > 0 {
        let db_path = resolve_index_db_path(sync_dir);
        if db_path.exists() {
            match database::open_or_create(&db_path)
                .and_then(|conn| database::sync_index_folder(&conn, sync_dir, "conversations"))
            {
                Ok(()) => {}
                Err(err) => eprintln!("[gitmemo] Failed to update conversation index: {err}"),
            }
        }
        let _ = commit_local(sync_dir, "auto: capture conversations")?;
    }
    Ok(CaptureNowResult {
        new_count,
        updated_count,
        skipped_count,
        message: capture_result_message(new_count, updated_count, skipped_count),
    })
}

pub fn normalize_clip_image_path(input: &str) -> Result<String> {
    let rel_path = normalize_rel_path(input)?;
    if !rel_path.starts_with("clips/") || !is_image_ext(&extension_lower(Path::new(&rel_path))) {
        bail!("Invalid clip image path");
    }
    Ok(rel_path)
}

pub fn read_clip_image_data_at(sync_dir: &Path, image_path: &str) -> Result<ClipImageData> {
    ensure_sync_dir(sync_dir)?;
    let rel_path = normalize_clip_image_path(image_path)?;
    let full_path = sync_dir.join(&rel_path);
    validate_inside_base(sync_dir, &full_path)?;
    let meta = full_path
        .metadata()
        .with_context(|| format!("Image not found at {}", rel_path))?;
    if !meta.is_file() {
        bail!("Image not found");
    }
    if meta.len() > MAX_IMAGE_BASE64_BYTES {
        bail!("Image is too large to preview");
    }
    let bytes = std::fs::read(&full_path)?;
    Ok(ClipImageData {
        base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
        mime: image_mime_for_path(&full_path).to_string(),
        size_bytes: meta.len(),
    })
}

pub fn list_clip_images_at(sync_dir: &Path) -> Result<Vec<ClipImageEntry>> {
    ensure_sync_dir(sync_dir)?;
    let target = sync_dir.join("clips");
    if !target.exists() {
        return Ok(Vec::new());
    }
    let pending_set: HashSet<String> = pending_images::list(sync_dir).into_iter().collect();
    let mut entries = Vec::new();
    for entry in walkdir::WalkDir::new(&target)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| is_image_path(entry.path()))
    {
        let full = entry.path();
        let Ok(meta) = full.metadata() else {
            continue;
        };
        let rel_path = match full
            .strip_prefix(sync_dir)
            .ok()
            .map(|rel| rel.to_string_lossy().replace('\\', "/"))
        {
            Some(rel) if rel.starts_with("clips/") => rel,
            _ => continue,
        };
        let md_rel = clip_image_to_md_rel(&rel_path);
        let paired_md = sync_dir.join(&md_rel).is_file().then_some(md_rel);
        let name = full
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default();
        entries.push(ClipImageEntry {
            synced: !pending_set.contains(&rel_path),
            path: rel_path,
            name,
            size_bytes: meta.len(),
            paired_md,
        });
    }
    entries.sort_by(|a, b| {
        b.size_bytes
            .cmp(&a.size_bytes)
            .then_with(|| a.path.cmp(&b.path))
    });
    Ok(entries)
}

pub fn delete_clip_image_at(sync_dir: &Path, image_path: &str) -> Result<DeleteContentResult> {
    let rel_path = normalize_clip_image_path(image_path)?;
    delete_content_at(sync_dir, &rel_path)
}

pub fn undo_delete_image_at(sync_dir: &Path) -> Result<UndoDeleteResult> {
    undo_delete_at(sync_dir)
}

pub fn pending_clip_image_count_at(sync_dir: &Path) -> usize {
    pending_images::list(sync_dir)
        .iter()
        .map(|rel| pending_images::normalize(rel))
        .filter(|rel| {
            rel.starts_with("clips/") && is_image_ext(&extension_lower(Path::new(rel)))
        })
        .count()
}

pub fn sync_clip_image_at(sync_dir: &Path, image_path: &str) -> Result<SyncImagesResult> {
    ensure_sync_dir(sync_dir)?;
    let rel_path = normalize_clip_image_path(image_path)?;
    let full_path = sync_dir.join(&rel_path);
    validate_inside_base(sync_dir, &full_path)?;
    if !full_path.is_file() {
        bail!("Image not found: {rel_path}");
    }
    let md_rel = clip_image_to_md_rel(&rel_path);
    let mut allow = vec![rel_path.clone()];
    if sync_dir.join(&md_rel).is_file() {
        allow.push(md_rel);
    }
    let refs: Vec<&str> = allow.iter().map(String::as_str).collect();
    let result = git::commit_only_with_options_allowing(
        sync_dir,
        "clip: screenshot",
        git::CommitOptions { notify: false },
        &refs,
    )?;
    let _ = pending_images::remove(sync_dir, &refs);
    Ok(SyncImagesResult {
        ok: true,
        message: if result.committed {
            "Saved locally".to_string()
        } else {
            "No changes".to_string()
        },
        committed: result.committed,
    })
}

pub fn sync_pending_clip_images_at(sync_dir: &Path) -> Result<SyncImagesResult> {
    ensure_sync_dir(sync_dir)?;
    let pending = pending_images::list(sync_dir);
    if pending.is_empty() {
        return Ok(SyncImagesResult {
            ok: true,
            message: "No changes".to_string(),
            committed: false,
        });
    }
    let refs: Vec<&str> = pending.iter().map(String::as_str).collect();
    let result = git::commit_only_with_options_allowing(
        sync_dir,
        "clip: sync pending screenshots",
        git::CommitOptions { notify: false },
        &refs,
    )?;
    let _ = pending_images::remove(sync_dir, &refs);
    Ok(SyncImagesResult {
        ok: true,
        message: if result.committed {
            "Saved locally".to_string()
        } else {
            "No changes".to_string()
        },
        committed: result.committed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    struct TestLibrary {
        dir: tempfile::TempDir,
    }

    impl TestLibrary {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let status = Command::new("git")
                .args(["init", "--quiet"])
                .current_dir(dir.path())
                .status()
                .unwrap();
            assert!(status.success());
            files::create_directory_structure(dir.path()).unwrap();
            Self { dir }
        }

        fn path(&self) -> &Path {
            self.dir.path()
        }

        fn write(&self, rel: &str, content: &str) {
            files::write_note(self.path(), rel, content).unwrap();
        }

        fn write_bytes(&self, rel: &str, bytes: &[u8]) {
            let full = self.path().join(rel);
            std::fs::create_dir_all(full.parent().unwrap()).unwrap();
            std::fs::write(full, bytes).unwrap();
        }

        fn build_index(&self) {
            let db_path = resolve_index_db_path(self.path());
            let conn = database::open_or_create(&db_path).unwrap();
            database::build_index(&conn, self.path()).unwrap();
        }

        fn remove_index(&self) {
            let db_path = resolve_index_db_path(self.path());
            let _ = std::fs::remove_file(&db_path);
            let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
            let _ = std::fs::remove_file(db_path.with_extension("db-shm"));
        }
    }

    fn seed_library() -> TestLibrary {
        let lib = TestLibrary::new();
        lib.write(
            "notes/manual/alpha.md",
            "---\ntitle: Alpha Note\ncreated: 2025-05-01T10:00:00+08:00\nupdated: 2025-05-03T10:00:00+08:00\n---\n\n# Alpha Note\n\nalpha needle body\n",
        );
        lib.write(
            "notes/scratch/2025-05-02-001.md",
            "---\ndate: 2025-05-02T09:00:00+08:00\n---\n\nbeta content\n",
        );
        lib.write(
            "plans/claude/roadmap.md",
            "---\ntitle: Roadmap\ndate: 2025-05-04T09:00:00+08:00\n---\n\nplan body\n",
        );
        lib.write(
            "imports/doc.pdf.md",
            "---\ntitle: Imported Doc\ndate: 2025-04-01T09:00:00+08:00\n---\n\n[doc](doc.pdf)\n",
        );
        lib.write_bytes("imports/doc.pdf", b"%PDF-1.4 fake binary\x00bytes");
        lib.write(
            "conversations/claude-code/chat.md",
            "---\ntitle: Claude Chat\ndate: 2025-05-05T12:00:00+08:00\nsource: claude-code-capture\nmessages: 4\nmodel: claude-sonnet-4\nproject: /repo/demo\nsession_id: sess-1\n---\n\n# Claude Chat\n\nhello from claude\n",
        );
        lib.write(
            "conversations/2025-05/codex-chat.md",
            "---\ntitle: Codex Chat\ndate: 2025-05-06T12:00:00+08:00\nsource: codex-capture\nmessages: 2\n---\n\n# Codex Chat\n\nhello from codex\n",
        );
        lib.write(
            "clips/2025-05-07/text.md",
            "---\ndate: 2025-05-07T11:00:00+08:00\nsource: clipboard\n---\n\ntext clip preview\n",
        );
        lib.write(
            "clips/2025-05-07/shot-screenshot.md",
            "---\ndate: 2025-05-07T12:00:00+08:00\nsource: clipboard-image\nwidth: 10\nheight: 10\n---\n\n![screenshot](shot-screenshot.png)\n",
        );
        lib.write_bytes(
            "clips/2025-05-07/shot-screenshot.png",
            &[0x89, b'P', b'N', b'G', 1, 2, 3, 4],
        );
        lib.write("claude-config/CLAUDE.md", "# Claude Config\n\nrules\n");
        lib.write(
            "cursor-config/rules/style.mdc",
            "---\ndescription: Rule\n---\n\nrule body\n",
        );
        lib
    }

    fn list_params(folder: &str) -> ListContentParams {
        ListContentParams {
            folder: folder.to_string(),
            kind: None,
            source: None,
            query: None,
            starred_only: false,
            unread_only: false,
            sort: None,
            offset: 0,
            limit: 50,
        }
    }

    #[test]
    fn list_content_filters_sorts_and_paginates_from_index_and_filesystem() {
        let lib = seed_library();
        lib.build_index();

        let notes = list_content_at(lib.path(), list_params("notes")).unwrap();
        assert_eq!(notes.total, 4);
        assert_eq!(notes.items.len(), 4);
        assert!(!notes.has_more);
        let kinds: HashSet<&str> = notes.items.iter().map(|item| item.kind.as_str()).collect();
        assert!(kinds.contains("manual"));
        assert!(kinds.contains("scratch"));
        assert!(kinds.contains("plan"));
        assert!(kinds.contains("import"));
        let alpha = notes
            .items
            .iter()
            .find(|item| item.path == "notes/manual/alpha.md")
            .unwrap();
        assert_eq!(alpha.title, "Alpha Note");
        assert!(alpha.preview.contains("alpha needle body"));
        assert_eq!(alpha.source_type, "note");
        assert_eq!(alpha.source, "Manual");
        assert!(alpha.modified_ts > 0);
        assert!(alpha.size_bytes > 0);
        assert!(alpha.exists);
        assert!(!alpha.starred);
        assert!(!alpha.unread);
        assert!(!alpha.screenshot);

        let mut manual = list_params("notes");
        manual.kind = Some("manual".into());
        let manual_page = list_content_at(lib.path(), manual).unwrap();
        assert_eq!(manual_page.total, 1);
        assert_eq!(manual_page.items[0].path, "notes/manual/alpha.md");

        let mut plan = list_params("notes");
        plan.kind = Some("plan".into());
        assert_eq!(list_content_at(lib.path(), plan).unwrap().total, 1);

        let mut import = list_params("notes");
        import.kind = Some("import".into());
        assert_eq!(list_content_at(lib.path(), import).unwrap().total, 1);

        let mut query = list_params("notes");
        query.query = Some("needle".into());
        let searched = list_content_at(lib.path(), query).unwrap();
        assert_eq!(searched.total, 1);
        assert_eq!(searched.items[0].path, "notes/manual/alpha.md");

        let mut title_sort = list_params("notes");
        title_sort.sort = Some("title".into());
        let sorted = list_content_at(lib.path(), title_sort).unwrap();
        let titles: Vec<&str> = sorted.items.iter().map(|item| item.title.as_str()).collect();
        assert_eq!(titles[0], "Alpha Note");

        let mut paged = list_params("notes");
        paged.offset = 1;
        paged.limit = 2;
        let page = list_content_at(lib.path(), paged).unwrap();
        assert_eq!(page.total, 4);
        assert_eq!(page.items.len(), 2);
        assert!(page.has_more);
        let mut tail = list_params("notes");
        tail.offset = 3;
        tail.limit = 2;
        let last = list_content_at(lib.path(), tail).unwrap();
        assert_eq!(last.items.len(), 1);
        assert!(!last.has_more);

        // Conversations source/tool filtering + metadata.
        let mut claude = list_params("conversations");
        claude.source = Some("claude-code".into());
        let claude_page = list_content_at(lib.path(), claude).unwrap();
        assert_eq!(claude_page.total, 1);
        let chat = &claude_page.items[0];
        assert_eq!(chat.path, "conversations/claude-code/chat.md");
        assert_eq!(chat.tool.as_deref(), Some("claude-code"));
        assert_eq!(chat.source, "Claude Code");
        assert_eq!(chat.messages, Some(4));
        assert_eq!(chat.model.as_deref(), Some("claude-sonnet-4"));
        assert_eq!(chat.project.as_deref(), Some("/repo/demo"));

        let mut codex = list_params("conversations");
        codex.source = Some("codex".into());
        let codex_page = list_content_at(lib.path(), codex).unwrap();
        assert_eq!(codex_page.total, 1);
        assert_eq!(codex_page.items[0].tool.as_deref(), Some("codex"));
        assert_eq!(codex_page.items[0].messages, Some(2));
        assert_eq!(codex_page.items[0].source, "Codex");

        // Clips kind filter + image metadata.
        let image_clip = {
            let mut params = list_params("clips");
            params.kind = Some("image".into());
            list_content_at(lib.path(), params).unwrap()
        };
        assert_eq!(image_clip.total, 1);
        let shot = &image_clip.items[0];
        assert!(shot.screenshot);
        assert_eq!(
            shot.image_path.as_deref(),
            Some("clips/2025-05-07/shot-screenshot.png")
        );
        assert_eq!(shot.synced, Some(true));

        let text_clip = {
            let mut params = list_params("clips");
            params.kind = Some("text".into());
            list_content_at(lib.path(), params).unwrap()
        };
        assert_eq!(text_clip.total, 1);
        assert!(!text_clip.items[0].screenshot);
        assert!(text_clip.items[0].preview.contains("text clip preview"));

        // Config folders are read from disk.
        let claude_config = list_content_at(lib.path(), list_params("claude-config")).unwrap();
        assert_eq!(claude_config.total, 1);
        assert_eq!(claude_config.items[0].kind, "config");
        assert_eq!(claude_config.items[0].tool.as_deref(), Some("claude"));
        let cursor_config = list_content_at(lib.path(), list_params("cursor-config")).unwrap();
        assert_eq!(cursor_config.total, 1);
        assert_eq!(cursor_config.items[0].path, "cursor-config/rules/style.mdc");
        assert_eq!(cursor_config.items[0].tool.as_deref(), Some("cursor"));

        // Filesystem fallback when the index is missing.
        lib.remove_index();
        let fallback = list_content_at(lib.path(), list_params("notes")).unwrap();
        assert_eq!(fallback.total, 4);
        let clips_fallback = list_content_at(lib.path(), list_params("clips")).unwrap();
        assert_eq!(clips_fallback.total, 2);
        let mut query_fallback = list_params("notes");
        query_fallback.query = Some("needle".into());
        assert_eq!(list_content_at(lib.path(), query_fallback).unwrap().total, 1);
    }

    #[test]
    fn list_content_applies_starred_and_unread_filters() {
        let lib = seed_library();
        lib.build_index();
        favorites::set_favorite_at(lib.path(), "notes/manual/alpha.md", true).unwrap();
        let mut starred = list_params("notes");
        starred.starred_only = true;
        let page = list_content_at(lib.path(), starred).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].path, "notes/manual/alpha.md");
        assert!(page.items[0].starred);

        let alpha_meta = lib.path().join("notes/manual/alpha.md").metadata().unwrap();
        let (mtime, size) = file_signature(&alpha_meta);
        let state = serde_json::json!({
            "version": 1,
            "folders": {
                "notes": {
                    "initialized": true,
                    "seen": {
                        "notes/manual/alpha.md": format!("{mtime}:{size}")
                    }
                }
            }
        });
        let state_dir = resolve_state_dir(lib.path());
        std::fs::create_dir_all(&state_dir).unwrap();
        std::fs::write(
            state_dir.join(UNREAD_STATE_FILE),
            serde_json::to_string(&state).unwrap(),
        )
        .unwrap();

        let notes = list_content_at(lib.path(), list_params("notes")).unwrap();
        let alpha = notes
            .items
            .iter()
            .find(|item| item.path == "notes/manual/alpha.md")
            .unwrap();
        let scratch = notes
            .items
            .iter()
            .find(|item| item.path == "notes/scratch/2025-05-02-001.md")
            .unwrap();
        assert!(!alpha.unread);
        assert!(scratch.unread);

        let mut unread = list_params("notes");
        unread.unread_only = true;
        let unread_page = list_content_at(lib.path(), unread).unwrap();
        assert_eq!(unread_page.total, 1);
        assert_eq!(
            unread_page.items[0].path,
            "notes/scratch/2025-05-02-001.md"
        );
    }

    #[test]
    fn read_content_handles_text_image_binary_and_missing() {
        let lib = seed_library();
        lib.build_index();
        let alpha = read_content_at(lib.path(), "notes/manual/alpha.md").unwrap();
        assert!(alpha.exists);
        assert!(!alpha.is_binary);
        assert_eq!(alpha.title, "Alpha Note");
        assert!(alpha.content.contains("alpha needle body"));
        assert_eq!(alpha.kind, "manual");
        assert_eq!(alpha.source_type, "note");
        assert_eq!(alpha.source, "Manual");

        let shot = read_content_at(lib.path(), "clips/2025-05-07/shot-screenshot.md").unwrap();
        assert!(shot.screenshot);
        assert_eq!(
            shot.image_path.as_deref(),
            Some("clips/2025-05-07/shot-screenshot.png")
        );
        assert_eq!(shot.image_mime.as_deref(), Some("image/png"));
        assert!(shot
            .image_base64
            .as_deref()
            .is_some_and(|value| !value.is_empty()));
        assert!(shot.content.contains("![screenshot]"));

        let binary = read_content_at(lib.path(), "imports/doc.pdf").unwrap();
        assert!(binary.exists);
        assert!(binary.is_binary);
        assert!(binary.content.is_empty());
        assert!(binary.image_base64.is_none());
        assert!(binary.size_bytes > 0);

        let missing = read_content_at(lib.path(), "notes/manual/missing.md").unwrap();
        assert!(!missing.exists);
        assert!(missing.content.is_empty());

        assert!(read_content_at(lib.path(), "../outside.md").is_err());
        assert!(read_content_at(lib.path(), ".metadata/config.toml").is_err());
    }

    #[test]
    fn save_content_updates_index_commits_and_rejects_read_only() {
        let lib = seed_library();
        lib.build_index();
        let saved = save_content_at(
            lib.path(),
            "notes/manual/alpha.md",
            "---\ntitle: Alpha Note\ncreated: 2025-05-01T10:00:00+08:00\n---\n\n# Alpha Note\n\nedited needle content\n",
        )
        .unwrap();
        assert_eq!(saved.path, "notes/manual/alpha.md");
        assert!(!saved.modified_at.is_empty());
        assert!(saved.committed);
        let detail = read_content_at(lib.path(), "notes/manual/alpha.md").unwrap();
        assert!(detail.content.contains("edited needle content"));
        assert!(detail.content.contains("updated:"));

        // Index reflects the edit.
        let mut query = list_params("notes");
        query.query = Some("edited needle".into());
        assert_eq!(list_content_at(lib.path(), query).unwrap().total, 1);

        assert!(save_content_at(
            lib.path(),
            "plans/claude/roadmap.md",
            "changed plan"
        )
        .is_err());
        assert!(save_content_at(lib.path(), "imports/doc.pdf", "nope").is_err());
        assert!(save_content_at(lib.path(), "../escape.md", "nope").is_err());
        assert!(save_content_at(lib.path(), "notes/manual/none.md", "nope").is_err());
    }

    #[test]
    fn create_note_creates_scratch_and_manual_notes() {
        let lib = TestLibrary::new();
        let scratch = create_note_at(lib.path(), None, "scratch idea content", "scratch").unwrap();
        assert!(scratch.detail.path.starts_with("notes/scratch/"));
        assert!(scratch.detail.path.ends_with(".md"));
        assert!(scratch.detail.exists);
        assert!(scratch.detail.content.contains("scratch idea content"));
        assert!(scratch.committed);

        let manual = create_note_at(
            lib.path(),
            Some("My Manual Note"),
            "manual body text",
            "manual",
        )
        .unwrap();
        assert_eq!(manual.detail.path, "notes/manual/My-Manual-Note.md");
        assert_eq!(manual.detail.title, "My Manual Note");
        assert!(manual.detail.content.contains("manual body text"));
        assert!(manual.committed);

        let titled_scratch =
            create_note_at(lib.path(), Some("Titled Scratch"), "body", "scratch").unwrap();
        assert_eq!(titled_scratch.detail.title, "Titled Scratch");

        assert!(create_note_at(lib.path(), None, "   ", "scratch").is_err());
        assert!(create_note_at(lib.path(), None, "body", "unknown").is_err());

        // A local commit was created.
        let output = Command::new("git")
            .args(["log", "--oneline"])
            .current_dir(lib.path())
            .output()
            .unwrap();
        assert!(output.status.success());
        assert!(!String::from_utf8_lossy(&output.stdout).trim().is_empty());
    }

    #[test]
    fn delete_and_undo_restore_files_and_companions() {
        let lib = seed_library();
        lib.build_index();
        commit_local(lib.path(), "seed").unwrap();

        // Screenshot clip + companion image.
        let deleted =
            delete_content_at(lib.path(), "clips/2025-05-07/shot-screenshot.md").unwrap();
        assert_eq!(deleted.path, "clips/2025-05-07/shot-screenshot.md");
        assert!(deleted.can_undo);
        assert_eq!(deleted.deleted_paths.len(), 2);
        assert!(deleted
            .deleted_paths
            .contains(&"clips/2025-05-07/shot-screenshot.png".to_string()));
        assert!(!lib.path().join("clips/2025-05-07/shot-screenshot.md").exists());
        assert!(!lib
            .path()
            .join("clips/2025-05-07/shot-screenshot.png")
            .exists());

        let undone = undo_delete_at(lib.path()).unwrap();
        assert_eq!(undone.restored_paths.len(), 2);
        assert!(lib.path().join("clips/2025-05-07/shot-screenshot.md").is_file());
        assert!(lib
            .path()
            .join("clips/2025-05-07/shot-screenshot.png")
            .is_file());
        assert!(undo_delete_at(lib.path()).is_err());

        // Regular note delete/undo commits locally and restores index.
        let deleted_note = delete_content_at(lib.path(), "notes/manual/alpha.md").unwrap();
        assert_eq!(deleted_note.deleted_paths, vec!["notes/manual/alpha.md"]);
        assert!(!lib.path().join("notes/manual/alpha.md").exists());
        let head_after_delete = Command::new("git")
            .args(["ls-tree", "-r", "--name-only", "HEAD"])
            .current_dir(lib.path())
            .output()
            .unwrap();
        assert!(!String::from_utf8_lossy(&head_after_delete.stdout)
            .lines()
            .any(|line| line == "notes/manual/alpha.md"));
        let undone_note = undo_delete_at(lib.path()).unwrap();
        assert_eq!(undone_note.restored_paths, vec!["notes/manual/alpha.md"]);
        assert!(undone_note.committed);
        let head_after_undo = Command::new("git")
            .args(["ls-tree", "-r", "--name-only", "HEAD"])
            .current_dir(lib.path())
            .output()
            .unwrap();
        assert!(String::from_utf8_lossy(&head_after_undo.stdout)
            .lines()
            .any(|line| line == "notes/manual/alpha.md"));
        assert!(lib.path().join("notes/manual/alpha.md").is_file());
        let notes = list_content_at(lib.path(), list_params("notes")).unwrap();
        assert!(notes
            .items
            .iter()
            .any(|item| item.path == "notes/manual/alpha.md"));

        // Import companion binary is moved together with its markdown record.
        let deleted_import = delete_content_at(lib.path(), "imports/doc.pdf.md").unwrap();
        assert_eq!(deleted_import.deleted_paths.len(), 2);
        assert!(deleted_import
            .deleted_paths
            .contains(&"imports/doc.pdf".to_string()));
        assert!(!lib.path().join("imports/doc.pdf").exists());
        let undone_import = undo_delete_at(lib.path()).unwrap();
        assert_eq!(undone_import.restored_paths.len(), 2);
        assert!(lib.path().join("imports/doc.pdf").is_file());

        assert!(delete_content_at(lib.path(), "../secret.md").is_err());
        assert!(delete_content_at(lib.path(), "claude-config/CLAUDE.md").is_err());
        assert!(delete_content_at(lib.path(), "notes/manual/missing.md").is_err());
    }

    #[test]
    fn favorites_roundtrip_deduplicates_and_reports_missing_targets() {
        let lib = TestLibrary::new();
        lib.write(
            "notes/manual/alpha.md",
            "---\ntitle: Alpha Note\n---\n\n# Alpha Note\n\nalpha preview\n",
        );
        let first = favorites::set_favorite_at(lib.path(), "notes/manual/alpha.md", true).unwrap();
        assert!(first.favorite);
        assert!(first.committed);
        assert_eq!(first.path, "notes/manual/alpha.md");
        let second = favorites::set_favorite_at(lib.path(), "notes/manual/alpha.md", true).unwrap();
        assert!(!second.committed);

        let items_dir = lib.path().join("favorites/items");
        let item_files: Vec<_> = std::fs::read_dir(&items_dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .collect();
        assert_eq!(item_files.len(), 1);
        let raw = std::fs::read_to_string(item_files[0].path()).unwrap();
        assert!(raw.contains("\"target_id\": \"sync:notes/manual/alpha.md\""));
        assert!(raw.contains("\"rel_path\": \"notes/manual/alpha.md\""));
        assert!(raw.contains("\"source_type\": \"note\""));

        // Legacy duplicate entries are cleaned up and do not duplicate list results.
        let legacy_path = lib.path().join("favorites/index.json");
        let legacy = serde_json::json!([{
            "target_id": "sync:notes/manual/alpha.md",
            "rel_path": "notes/manual/alpha.md",
            "source_type": "note"
        }]);
        std::fs::write(&legacy_path, serde_json::to_string(&legacy).unwrap()).unwrap();
        favorites::set_favorite_at(lib.path(), "notes/manual/alpha.md", true).unwrap();
        assert!(!legacy_path.exists());

        let entries = favorites::list_favorites_at(lib.path()).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].target_id, "sync:notes/manual/alpha.md");
        assert_eq!(entries[0].title, "Alpha Note");
        assert!(entries[0].preview.contains("alpha preview"));
        assert!(entries[0].exists);
        assert!(!entries[0].is_external);
        assert_eq!(entries[0].source_type, "note");

        let missing = TestLibrary::new();
        let missing_dir = missing.path().join("favorites/items");
        std::fs::create_dir_all(&missing_dir).unwrap();
        let target_id = "sync:notes/manual/gone.md";
        let record = serde_json::json!({
            "target_id": target_id,
            "rel_path": "notes/manual/gone.md",
            "source_type": "note"
        });
        std::fs::write(
            missing_dir.join(favorites::favorite_file_name(target_id)),
            serde_json::to_string(&record).unwrap(),
        )
        .unwrap();
        let entries = favorites::list_favorites_at(missing.path()).unwrap();
        assert_eq!(entries.len(), 1);
        assert!(!entries[0].exists);
        assert!(!entries[0].is_external);

        // External absolute favorite.
        let external_path = lib.path().join("external-note.md");
        std::fs::write(&external_path, "# External\n\nbody\n").unwrap();
        favorites::set_favorite_at(
            lib.path(),
            external_path.to_str().unwrap(),
            true,
        )
        .unwrap();
        let entries = favorites::list_favorites_at(lib.path()).unwrap();
        let external = entries.iter().find(|entry| entry.is_external).unwrap();
        assert!(external.exists);
        assert_eq!(external.source_type, "external");
        assert_eq!(external.rel_path, None);

        favorites::set_favorite_at(lib.path(), "notes/manual/alpha.md", false).unwrap();
        favorites::set_favorite_at(lib.path(), external_path.to_str().unwrap(), false).unwrap();
        assert!(favorites::list_favorites_at(lib.path()).unwrap().is_empty());
    }

    #[test]
    fn search_content_supports_query_filters_pagination_and_empty_recent() {
        let lib = seed_library();
        // No pre-built index: search builds it on demand.
        let page = search_content_at(lib.path(), "needle", None, 0, 10).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].path, "notes/manual/alpha.md");
        assert_eq!(page.items[0].source_type, "note");
        assert_eq!(page.items[0].item_type, "note");
        assert!(!page.items[0].snippet.is_empty());
        assert!(!page.items[0].date.is_empty());

        let clip_page = search_content_at(lib.path(), "clip", Some("clip"), 0, 10).unwrap();
        assert!(clip_page
            .items
            .iter()
            .all(|item| item.source_type == "clip"));
        let empty_query = search_content_at(lib.path(), "", Some("all"), 0, 3).unwrap();
        assert_eq!(empty_query.items.len(), 3);
        assert!(empty_query.total > 3);
        assert!(empty_query.has_more);
        let tail = search_content_at(lib.path(), "", Some("all"), 3, 10).unwrap();
        assert!(!tail.items.is_empty());

        let no_match = search_content_at(lib.path(), "zzzz-not-found", Some("all"), 0, 10).unwrap();
        assert_eq!(no_match.total, 0);
        assert!(!no_match.has_more);
        assert!(search_content_at(lib.path(), "needle", Some("bogus"), 0, 10).is_err());
    }

    #[test]
    fn save_clips_as_note_combines_bodies_and_rewrites_image_links() {
        let lib = seed_library();
        let result = save_clips_as_note_at(
            lib.path(),
            &[
                "clips/2025-05-07/text.md".to_string(),
                "clips/2025-05-07/shot-screenshot.md".to_string(),
            ],
        )
        .unwrap();
        assert!(result.path.starts_with("notes/scratch/"));
        assert!(!result.title.is_empty());
        assert!(result.committed);
        let content = std::fs::read_to_string(lib.path().join(&result.path)).unwrap();
        assert!(content.contains("text clip preview"));
        assert!(content.contains("![screenshot](clips/2025-05-07/shot-screenshot.png)"));
        assert!(!content.contains("---\ntitle:"));

        assert!(save_clips_as_note_at(lib.path(), &[]).is_err());
        assert!(save_clips_as_note_at(
            lib.path(),
            &["notes/manual/alpha.md".to_string()]
        )
        .is_err());
    }

    #[test]
    fn read_clip_image_data_returns_base64_and_validates_paths() {
        let lib = seed_library();
        let rel = "clips/2025-05-07/shot-screenshot.png";
        let data = read_clip_image_data_at(lib.path(), rel).unwrap();
        assert_eq!(data.mime, "image/png");
        assert!(data.size_bytes > 0);
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(&data.base64)
            .unwrap();
        assert_eq!(decoded, std::fs::read(lib.path().join(rel)).unwrap());

        assert!(read_clip_image_data_at(lib.path(), "notes/manual/alpha.md").is_err());
        assert!(read_clip_image_data_at(lib.path(), "../outside.png").is_err());
        assert!(read_clip_image_data_at(lib.path(), "clips/2025-05-07/missing.png").is_err());
    }

    #[test]
    fn clip_image_helpers_list_sync_delete_and_undo() {
        let lib = seed_library();
        pending_images::add(
            lib.path(),
            &[
                "clips/2025-05-07/shot-screenshot.png",
                "clips/2025-05-07/shot-screenshot.md",
            ],
        )
        .unwrap();
        assert_eq!(pending_clip_image_count_at(lib.path()), 1);
        let images = list_clip_images_at(lib.path()).unwrap();
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].path, "clips/2025-05-07/shot-screenshot.png");
        assert_eq!(
            images[0].paired_md.as_deref(),
            Some("clips/2025-05-07/shot-screenshot.md")
        );
        assert!(!images[0].synced);

        let synced =
            sync_clip_image_at(lib.path(), "clips/2025-05-07/shot-screenshot.png").unwrap();
        assert!(synced.ok);
        assert!(synced.committed);
        assert_eq!(pending_clip_image_count_at(lib.path()), 0);
        assert!(list_clip_images_at(lib.path()).unwrap()[0].synced);
        let output = Command::new("git")
            .args(["ls-tree", "-r", "--name-only", "HEAD"])
            .current_dir(lib.path())
            .output()
            .unwrap();
        let tracked = String::from_utf8_lossy(&output.stdout);
        assert!(tracked.contains("clips/2025-05-07/shot-screenshot.png"));

        let deleted =
            delete_clip_image_at(lib.path(), "clips/2025-05-07/shot-screenshot.png").unwrap();
        assert_eq!(deleted.deleted_paths.len(), 2);
        assert!(!lib
            .path()
            .join("clips/2025-05-07/shot-screenshot.png")
            .exists());
        let undone = undo_delete_image_at(lib.path()).unwrap();
        assert_eq!(undone.restored_paths.len(), 2);
        assert!(lib
            .path()
            .join("clips/2025-05-07/shot-screenshot.png")
            .is_file());

        // Second pending image sync path.
        lib.write(
            "clips/2025-05-08/later-screenshot.md",
            "---\ndate: 2025-05-08T12:00:00+08:00\nsource: clipboard-image\n---\n\n![screenshot](later-screenshot.png)\n",
        );
        lib.write_bytes(
            "clips/2025-05-08/later-screenshot.png",
            &[0x89, b'P', b'N', b'G', 9, 9],
        );
        pending_images::add(
            lib.path(),
            &[
                "clips/2025-05-08/later-screenshot.png",
                "clips/2025-05-08/later-screenshot.md",
            ],
        )
        .unwrap();
        let synced_all = sync_pending_clip_images_at(lib.path()).unwrap();
        assert!(synced_all.ok);
        assert_eq!(pending_clip_image_count_at(lib.path()), 0);
    }

    #[test]
    fn pure_helpers_normalize_clip_links_and_companion_paths() {
        let content = "hello\n\n![alt](shot.png) and ![bad](../x.png)\n";
        let normalized = normalize_clip_image_links(content, "clips/2025-05-07/clip.md");
        assert!(normalized.contains("![alt](clips/2025-05-07/shot.png)"));
        assert!(normalized.contains("![bad](clips/2025-05-07/../x.png)"));

        let untouched = normalize_clip_image_links(
            "![alt](https://example.test/a.png) ![known](clips/a.png)",
            "clips/2025-05-07/clip.md",
        );
        assert!(untouched.contains("https://example.test/a.png"));
        assert!(untouched.contains("clips/a.png"));

        assert_eq!(clip_image_to_md_rel("clips/2025-05-07/shot.png"), "clips/2025-05-07/shot.md");
        assert!(normalize_rel_path("/abs.md").is_err());
        assert!(normalize_rel_path("notes/../x.md").is_err());
        assert!(normalize_rel_path("notes\\scratch\\a.md").is_ok());
        assert_eq!(parse_clip_kind(Some("images")).unwrap(), ClipKind::Image);
        assert_eq!(parse_notes_kind(Some("imported")).unwrap(), NotesKind::Import);
        assert_eq!(normalize_search_type(Some("clips")).unwrap(), "clip");
        assert_eq!(
            capture_result_message(0, 0, 0),
            "No new conversations found."
        );
        assert_eq!(
            capture_result_message(2, 1, 3),
            "Captured 2 new, 1 updated, 3 skipped."
        );
    }
}
