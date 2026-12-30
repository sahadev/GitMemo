use super::markdown::frontmatter_value;
use super::settings;
use super::sync_log;
use gitmemo_core::storage::files::refresh_updated_frontmatter;
use gitmemo_core::storage::{database, files, git};
use gitmemo_core::utils::datetime::record_timestamp_for_markdown;
use gitmemo_core::utils::sanitize::git_error_for_user;
use gitmemo_core::utils::title::extract_display_title;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter, Manager};

static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

/// Content folders that the frontend watches for changes.
const CONTENT_FOLDERS: &[&str] = &[
    "conversations",
    "notes",
    "clips",
    "plans",
    "favorites",
    "claude-config",
    "cursor-config",
    "imports",
];

const IMPORTS_LIST_LIMIT: usize = 1000;
const LIST_PREVIEW_BYTES: usize = 64 * 1024;
const DEFAULT_LIST_PAGE_SIZE: usize = 10;
const MAX_LIST_PAGE_SIZE: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ClipKindFilter {
    All,
    Text,
    Image,
}

pub fn set_app_handle(handle: AppHandle) {
    let _ = APP_HANDLE.set(handle);
}

fn sync_dir() -> PathBuf {
    files::sync_dir()
}

fn refresh_index(dir: &Path) {
    if !super::index_service::rebuild_blocking(dir, Duration::from_secs(60)) {
        log::warn!("Timed out waiting for index rebuild in {}", dir.display());
    }
}

fn refresh_index_file(dir: &Path, rel_path: &str) {
    if !super::index_service::index_file_blocking(dir, rel_path, Duration::from_secs(5)) {
        log::warn!("Timed out queueing index update for '{}'", rel_path);
    }
}

fn bg_refresh_index_file(dir: PathBuf, rel_path: String) {
    super::index_service::enqueue_index_file(dir, rel_path);
}

fn remove_index_file(dir: &Path, rel_path: &str) {
    if !super::index_service::remove_file_blocking(dir, rel_path, Duration::from_secs(5)) {
        log::warn!("Timed out queueing index removal for '{}'", rel_path);
    }
}

fn bg_remove_index_file(dir: PathBuf, rel_path: String) {
    super::index_service::enqueue_remove_file(dir, rel_path);
}

fn local_note_timestamp(now: &chrono::DateTime<chrono::Local>) -> String {
    now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

fn split_frontmatter(content: &str) -> Option<(&str, &str)> {
    if !content.starts_with("---") {
        return None;
    }

    let rest = content.strip_prefix("---")?;
    let rest = rest.strip_prefix('\r').unwrap_or(rest);
    let rest = rest.strip_prefix('\n')?;
    let end = rest.find("\n---")?;
    let frontmatter = &rest[..end];
    let body = &rest[end + 4..];
    let body = body
        .strip_prefix("\r\n")
        .or_else(|| body.strip_prefix('\n'))
        .unwrap_or(body);

    Some((frontmatter, body))
}

fn metadata_lines(frontmatter: &str) -> Vec<String> {
    frontmatter
        .lines()
        .map(str::trim_end)
        .filter(|line| !line.trim().is_empty())
        .map(ToString::to_string)
        .collect()
}

fn metadata_key_matches(line: &str, key: &str) -> bool {
    let trimmed = line.trim_start();
    trimmed
        .split_once(':')
        .is_some_and(|(candidate, _)| candidate.trim() == key)
}

fn has_metadata_key(lines: &[String], keys: &[&str]) -> bool {
    lines
        .iter()
        .any(|line| keys.iter().any(|key| metadata_key_matches(line, key)))
}

fn metadata_value(lines: &[String], key: &str) -> Option<String> {
    lines.iter().find_map(|line| {
        if !metadata_key_matches(line, key) {
            return None;
        }
        let (_, value) = line.split_once(':')?;
        let value = value.trim().trim_matches('"').trim_matches('\'').trim();
        (!value.is_empty()).then(|| value.to_string())
    })
}

fn upsert_metadata_line(lines: &mut Vec<String>, key: &str, value: &str) {
    let mut replaced = false;
    let mut next = Vec::with_capacity(lines.len() + 1);

    for line in lines.drain(..) {
        if metadata_key_matches(&line, key) {
            if !replaced {
                let indent_len = line.len() - line.trim_start().len();
                next.push(format!("{}{}: {}", &line[..indent_len], key, value));
                replaced = true;
            }
        } else {
            next.push(line);
        }
    }

    if !replaced {
        next.push(format!("{}: {}", key, value));
    }

    *lines = next;
}

fn ensure_metadata_line(lines: &mut Vec<String>, key: &str, value: &str) {
    if !has_metadata_key(lines, &[key]) {
        lines.push(format!("{}: {}", key, value));
    }
}

fn first_h1_title(body: &str) -> Option<String> {
    body.lines().find_map(|line| {
        let line = line.trim();
        let heading = line.strip_prefix("# ")?;
        let title = heading.trim().trim_end_matches('#').trim();
        (!title.is_empty()).then(|| title.to_string())
    })
}

fn normalize_dashboard_quick_note_markdown(
    input: &str,
    existing_content: Option<&str>,
    now: &chrono::DateTime<chrono::Local>,
) -> String {
    let input = input.strip_prefix('\u{feff}').unwrap_or(input).trim();
    let user_split = split_frontmatter(input);
    let existing_split = existing_content.and_then(split_frontmatter);
    let mut lines = match (user_split, existing_split) {
        (Some((frontmatter, _)), _) => metadata_lines(frontmatter),
        (None, Some((frontmatter, _))) => metadata_lines(frontmatter),
        (None, None) => Vec::new(),
    };

    let body = user_split.map_or(input, |(_, body)| body).trim_start();
    let timestamp = local_note_timestamp(now);

    let visible_h1_title = first_h1_title(body);
    if user_split.is_none() {
        if let Some(title) = visible_h1_title.as_deref() {
            upsert_metadata_line(&mut lines, "title", title);
        }
    } else if !has_metadata_key(&lines, &["title"]) {
        if let Some(topic) = metadata_value(&lines, "topic") {
            ensure_metadata_line(&mut lines, "title", &topic);
        } else if let Some(title) = visible_h1_title.as_deref() {
            ensure_metadata_line(&mut lines, "title", &title);
        }
    }

    if !has_metadata_key(&lines, &["date", "created"]) {
        if let Some((frontmatter, _)) = existing_split {
            let existing_lines = metadata_lines(frontmatter);
            if let Some(date) = metadata_value(&existing_lines, "date")
                .or_else(|| metadata_value(&existing_lines, "created"))
            {
                ensure_metadata_line(&mut lines, "date", &date);
            } else {
                ensure_metadata_line(&mut lines, "date", &timestamp);
            }
        } else {
            ensure_metadata_line(&mut lines, "date", &timestamp);
        }
    }

    ensure_metadata_line(&mut lines, "source", "dashboard");
    upsert_metadata_line(&mut lines, "updated", &timestamp);

    format!("---\n{}\n---\n\n{}\n", lines.join("\n"), body.trim_end())
}

/// 快记的标题：取正文第一行，去掉 Markdown 标题符号与多余空白，限长；空则用日期时间。
fn dashboard_quick_note_title(
    content: &str,
    now: &chrono::DateTime<chrono::Local>,
) -> String {
    let first = content
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty() && !line.starts_with("---"))
        .unwrap_or("");
    let trimmed = first.trim_start_matches('#').trim();
    if trimmed.is_empty() {
        return now.format("%Y-%m-%d %H:%M").to_string();
    }
    trimmed.chars().take(60).collect()
}

fn is_safe_dashboard_quick_note_path(path: &str) -> bool {
    // 便笺与文档已合并：快记既可能更新老便笺，也可能更新自己刚写下的文档
    (path.starts_with("notes/scratch/") || path.starts_with("notes/manual/"))
        && path.ends_with(".md")
        && !path.contains("..")
        && !path.contains('\\')
}

fn remove_index_files(dir: &Path, rel_paths: &[String]) {
    for rel_path in rel_paths {
        index_service::enqueue_remove_file(dir, rel_path.clone());
    }
}

use super::index_service;

#[derive(Debug, Serialize)]
pub struct NoteResult {
    pub success: bool,
    pub path: String,
    pub message: String,
}

#[derive(Debug, Serialize)]
pub struct GitSyncEvent {
    pub ok: bool,
    pub message: String,
}

#[derive(Debug, Default, Serialize)]
pub struct PlanSyncResult {
    pub copied: usize,
    pub duplicates_skipped: usize,
    pub duplicates_removed: usize,
}

impl PlanSyncResult {
    fn merge(&mut self, other: PlanSyncResult) {
        self.copied += other.copied;
        self.duplicates_skipped += other.duplicates_skipped;
        self.duplicates_removed += other.duplicates_removed;
    }

    fn changed(&self) -> bool {
        self.copied > 0 || self.duplicates_removed > 0
    }
}

#[derive(Debug, Serialize)]
pub struct FileEntry {
    /// Canonical display title; `title` below preserves the raw frontmatter value.
    pub name: String,
    pub path: String,
    pub source_type: String,
    pub modified: String,
    pub size: u64,
    pub preview: String,
    #[serde(rename = "modifiedTs")]
    pub modified_ts: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_image: Option<String>,
    /// Clipboard-image clips only: `false` while the image still awaits a manual
    /// sync (auto-commit of clipboard images is off by default).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synced: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub messages: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct FilePage {
    pub entries: Vec<FileEntry>,
    pub total: usize,
    pub offset: usize,
    pub limit: usize,
    pub has_more: bool,
}

#[derive(Debug, Serialize)]
pub struct ClipImageEntry {
    /// Image file path relative to the sync dir, e.g. `clips/2026-04-17/x.png`.
    pub path: String,
    pub name: String,
    pub size: u64,
    /// Companion `.md` clip path when the image belongs to a clipboard-image clip.
    pub paired_md: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SavedAttachment {
    pub path: String,
    pub markdown: String,
    pub message: String,
}

#[derive(Debug, Serialize)]
pub struct SavedLocalImage {
    pub path: String,
    pub message: String,
}

fn is_clipboard_image_content(content: &str) -> bool {
    frontmatter_value(content, "source") == Some("clipboard-image")
}

fn parse_clip_kind_filter(clip_kind: Option<&str>) -> ClipKindFilter {
    match clip_kind {
        Some("image") => ClipKindFilter::Image,
        Some("text") => ClipKindFilter::Text,
        _ => ClipKindFilter::All,
    }
}

fn should_filter_clip_kind(folder: &str, clip_kind: ClipKindFilter) -> bool {
    clip_kind != ClipKindFilter::All && folder.trim_matches('/') == "clips"
}

fn clip_content_matches_kind(content: &str, clip_kind: ClipKindFilter) -> bool {
    match clip_kind {
        ClipKindFilter::All => true,
        ClipKindFilter::Image => is_clipboard_image_content(content),
        ClipKindFilter::Text => !is_clipboard_image_content(content),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clip_kind_filter_distinguishes_clipboard_images() {
        let text_clip = "---\nsource: clipboard\n---\n\nhello";
        let image_clip = "---\nsource: clipboard-image\n---\n\n![screenshot](shot.png)";

        assert!(clip_content_matches_kind(text_clip, ClipKindFilter::Text));
        assert!(!clip_content_matches_kind(text_clip, ClipKindFilter::Image));
        assert!(clip_content_matches_kind(image_clip, ClipKindFilter::Image));
        assert!(!clip_content_matches_kind(image_clip, ClipKindFilter::Text));
    }

    #[test]
    fn dashboard_quick_note_title_uses_first_content_line() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-07-10T10:30:00+08:00")
            .unwrap()
            .with_timezone(&chrono::Local);

        assert_eq!(dashboard_quick_note_title("购物清单", &now), "购物清单");
        assert_eq!(dashboard_quick_note_title("# 会议要点\n\n- A", &now), "会议要点");
        assert_eq!(dashboard_quick_note_title("\n\n  第二行才是内容  \n", &now), "第二行才是内容");
        assert_eq!(dashboard_quick_note_title("   ", &now), "2026-07-10 10:30");
        let long = "很".repeat(80);
        assert_eq!(dashboard_quick_note_title(&long, &now).chars().count(), 60);
    }

    #[test]
    fn dashboard_quick_note_adds_parseable_metadata() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-07-10T10:30:00+08:00")
            .unwrap()
            .with_timezone(&chrono::Local);
        let markdown = normalize_dashboard_quick_note_markdown(
            "# Daily plan\n\n- Ship quick notes",
            None,
            &now,
        );

        assert!(markdown.starts_with("---\n"));
        assert!(markdown.contains("title: Daily plan\n"));
        assert!(markdown.contains("date: 2026-07-10T10:30:00+08:00\n"));
        assert!(markdown.contains("source: dashboard\n"));
        assert!(markdown.contains("updated: 2026-07-10T10:30:00+08:00\n"));
        assert!(markdown.ends_with("# Daily plan\n\n- Ship quick notes\n"));
    }

    #[test]
    fn dashboard_quick_note_preserves_existing_metadata_when_updating_body_only() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-07-10T11:00:00+08:00")
            .unwrap()
            .with_timezone(&chrono::Local);
        let existing = "---\ntitle: Original\ndate: 2026-07-01T09:00:00+08:00\ntags: [idea]\nsource: dashboard\nupdated: 2026-07-01T09:10:00+08:00\n---\n\nOld body\n";
        let markdown = normalize_dashboard_quick_note_markdown("New body", Some(existing), &now);

        assert!(markdown.contains("title: Original\n"));
        assert!(markdown.contains("date: 2026-07-01T09:00:00+08:00\n"));
        assert!(markdown.contains("tags: [idea]\n"));
        assert!(markdown.contains("updated: 2026-07-10T11:00:00+08:00\n"));
        assert!(markdown.ends_with("New body\n"));
    }

    #[test]
    fn dashboard_quick_note_updates_title_from_visible_h1() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-07-10T11:30:00+08:00")
            .unwrap()
            .with_timezone(&chrono::Local);
        let existing = "---\ntitle: Old title\ndate: 2026-07-01T09:00:00+08:00\nsource: dashboard\nupdated: 2026-07-01T09:10:00+08:00\n---\n\n# Old title\n";
        let markdown =
            normalize_dashboard_quick_note_markdown("# New title\n\nBody", Some(existing), &now);

        assert!(markdown.contains("title: New title\n"));
        assert!(markdown.contains("date: 2026-07-01T09:00:00+08:00\n"));
        assert!(markdown.ends_with("# New title\n\nBody\n"));
    }

    #[test]
    fn dashboard_quick_note_maps_topic_to_title() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-07-10T12:00:00+08:00")
            .unwrap()
            .with_timezone(&chrono::Local);
        let markdown = normalize_dashboard_quick_note_markdown(
            "---\ntopic: Meeting follow-up\ntags: [meeting, next]\n---\n\n- Call Alex",
            None,
            &now,
        );

        assert!(markdown.contains("topic: Meeting follow-up\n"));
        assert!(markdown.contains("title: Meeting follow-up\n"));
        assert!(markdown.contains("tags: [meeting, next]\n"));
        assert!(markdown.ends_with("- Call Alex\n"));
    }

    #[test]
    fn clip_image_to_md_maps_extension() {
        assert_eq!(
            clip_image_to_md_rel("clips/2026-04-17/foo.png"),
            "clips/2026-04-17/foo.md"
        );
        assert_eq!(clip_image_to_md_rel("clips/bar.jpg"), "clips/bar.md");
        assert_eq!(clip_image_to_md_rel("clips/baz.jpeg"), "clips/baz.md");
    }

    #[test]
    fn normalize_clip_image_path_accepts_only_images_under_clips() {
        assert_eq!(
            normalize_clip_image_path("clips/a.png").unwrap(),
            "clips/a.png"
        );
        assert_eq!(
            normalize_clip_image_path("/clips/a.png").unwrap(),
            "clips/a.png"
        );
        assert!(normalize_clip_image_path("clips/../a.png").is_err());
        assert!(normalize_clip_image_path("clips/a.md").is_err());
        assert!(normalize_clip_image_path("notes/a.png").is_err());
        assert!(normalize_clip_image_path("clips/a.txt").is_err());
    }
}

fn extract_markdown_image_path(body: &str) -> Option<String> {
    let idx = body.find("![")?;
    let after = &body[idx + 2..];
    let rbrack = after.find(']')?;
    if !after[rbrack + 1..].starts_with('(') {
        return None;
    }
    let path_start = rbrack + 2;
    let path_rest = &after[path_start..];
    let rparen = path_rest.find(')')?;
    Some(path_rest[..rparen].to_string())
}

fn preview_from_body(body: &str) -> String {
    body.lines()
        .filter(|l| !l.starts_with('#') && !l.trim().is_empty())
        .take(3)
        .collect::<Vec<_>>()
        .join("\n")
        .chars()
        .take(200)
        .collect::<String>()
}

fn read_file_head(path: &Path) -> String {
    let Ok(file) = File::open(path) else {
        return String::new();
    };
    let mut limited = file.take(LIST_PREVIEW_BYTES as u64);
    let mut buf = Vec::new();
    if limited.read_to_end(&mut buf).is_err() {
        return String::new();
    }
    String::from_utf8_lossy(&buf).into_owned()
}

fn is_listed_file(path: &Path, folder: &str) -> bool {
    let ext = path.extension().and_then(|x| x.to_str()).unwrap_or("");
    ext == "md" || ((ext == "mdc" || ext == "json") && folder.starts_with("cursor-config"))
}

struct FileCandidate {
    path: PathBuf,
    modified_time: SystemTime,
    size: u64,
}

fn prepare_list_folder(dir: &Path, folder: &str) {
    if folder.starts_with("claude-config") {
        sync_claude_config(dir);
    }
    if folder.starts_with("cursor-config") {
        sync_cursor_config(dir);
    }
}

fn collect_file_candidates(dir: &Path, folder: &str) -> Vec<FileCandidate> {
    let target = dir.join(folder);

    if !target.exists() {
        return vec![];
    }

    let mut candidates: Vec<FileCandidate> = Vec::new();

    for entry in walkdir::WalkDir::new(&target)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .filter(|e| is_listed_file(e.path(), folder))
    {
        let meta = match entry.path().metadata() {
            Ok(meta) => meta,
            Err(_) => continue,
        };
        candidates.push(FileCandidate {
            path: entry.path().to_path_buf(),
            modified_time: meta.modified().unwrap_or(std::time::UNIX_EPOCH),
            size: meta.len(),
        });
    }

    if folder == "imports" && candidates.len() > IMPORTS_LIST_LIMIT {
        candidates.sort_by(|a, b| b.modified_time.cmp(&a.modified_time));
        candidates.truncate(IMPORTS_LIST_LIMIT);
    }

    candidates
}

fn build_file_entry(dir: &Path, candidate: FileCandidate) -> FileEntry {
    let path = candidate.path.as_path();
    let rel_path = path
        .strip_prefix(dir)
        .unwrap_or(path)
        .to_string_lossy()
        .to_string();

    let content = read_file_head(path);
    // Strip frontmatter block then take first meaningful lines as preview
    let body = if content.starts_with("---") {
        if let Some(end) = content[3..].find("---") {
            content[3 + end + 3..].trim_start()
        } else {
            content.as_str()
        }
    } else {
        content.as_str()
    };

    let is_clipboard_image = is_clipboard_image_content(&content);
    let (preview, preview_image) = if is_clipboard_image {
        if let Some(img_file) = extract_markdown_image_path(body) {
            let parent = Path::new(&rel_path)
                .parent()
                .map(|p| p.to_string_lossy().to_string())
                .filter(|s| !s.is_empty());
            let img_rel = match parent {
                Some(p) => format!("{}/{}", p, img_file),
                None => img_file,
            };
            (String::new(), Some(img_rel.replace('\\', "/")))
        } else {
            (preview_from_body(body), None)
        }
    } else {
        (preview_from_body(body), None)
    };

    let title = frontmatter_value(&content, "title").map(|s| s.to_string());
    let model = frontmatter_value(&content, "model").map(|s| s.to_string());
    let messages = frontmatter_value(&content, "messages").map(|s| s.to_string());

    let synced = is_clipboard_image
        .then(|| !gitmemo_core::storage::pending_images::contains(dir, &rel_path));

    let name = extract_display_title(path, &rel_path, &content);

    let (modified, modified_ts) = record_timestamp_for_markdown(&content, candidate.modified_time);
    let size = candidate.size;

    let source_type = if rel_path.starts_with("conversations") {
        "conversation"
    } else if rel_path.starts_with("clips") {
        "clip"
    } else if rel_path.starts_with("plans") {
        "plan"
    } else if rel_path.starts_with("claude-config") || rel_path.starts_with("cursor-config") {
        "config"
    } else if rel_path.starts_with("imports") {
        "import"
    } else {
        "note"
    };

    FileEntry {
        name,
        path: rel_path,
        source_type: source_type.to_string(),
        modified,
        size,
        preview,
        modified_ts,
        preview_image,
        synced,
        title,
        model,
        messages,
    }
}

fn build_file_entries(dir: &Path, candidates: Vec<FileCandidate>) -> Vec<FileEntry> {
    let mut entries: Vec<FileEntry> = candidates
        .into_iter()
        .map(|candidate| build_file_entry(dir, candidate))
        .collect();

    // Sort by timestamp desc (millisecond precision)
    entries.sort_by(|a, b| b.modified_ts.cmp(&a.modified_ts));
    entries
}

/// Notify the frontend that content folders may have changed.
/// Used after git pull so pages refresh even if OS file-watcher misses events.
fn emit_files_changed_for_folders(folders: &[&str]) {
    if let Some(handle) = APP_HANDLE.get() {
        for folder in folders {
            let _ = handle.emit("files-changed", serde_json::json!({ "folder": folder }));
        }
    }
}

fn emit_files_changed() {
    emit_files_changed_for_folders(CONTENT_FOLDERS);
}

/// Queue a git commit+push in the background so the UI isn't blocked and rapid
/// edits/clipboard captures are batched into a single sync cycle.
/// The queue emits "git-sync-start" and "git-sync-end" events for the frontend.
fn bg_commit_and_push(msg: String) {
    super::git_queue::enqueue(msg);
}

#[cfg(not(target_os = "android"))]
fn run_full_sync(dir: &std::path::Path) -> Result<String, String> {
    // Pull latest from remote first (even if no local changes)
    let pulled = git::pull(dir).unwrap_or(false);

    // Notify frontend immediately so pages refresh with pulled data
    if pulled {
        emit_files_changed();
    }

    // Sync Claude config (memory, skills, CLAUDE.md) to claude-config/
    sync_claude_config(dir);

    // Sync Cursor config (rules, skills, mcp) to cursor-config/
    sync_cursor_config(dir);

    refresh_index(dir);

    let result = git::commit_and_push(dir, "auto: sync from desktop")
        .map_err(|e| git_error_for_user(e.to_string()))?;
    if let Some(err) = result.push_error {
        Err(format!("Push failed: {}", git_error_for_user(err)))
    } else if result.committed && result.pushed {
        Ok("Synced to Git".into())
    } else if result.pushed {
        Ok("Pushed".into())
    } else if result.committed {
        Ok("Committed".into())
    } else if pulled {
        Ok("Pulled latest".into())
    } else {
        // Check if repo is diverged — don't report "no changes" when it's actually broken
        if git::has_remote(dir) {
            let (ahead, behind) = git::ahead_behind(dir).unwrap_or((0, 0));
            if ahead > 0 && behind > 0 {
                return Err(format!(
                    "Sync conflict: {} ahead, {} behind — manual resolution needed",
                    ahead, behind
                ));
            } else if behind > 0 {
                return Err(format!("Pull failed: {} commits behind", behind));
            } else if ahead > 0 {
                return Err(format!("Push failed: {} commits unpushed", ahead));
            }
        }
        Ok("No changes".into())
    }
}

#[tauri::command]
pub async fn create_note(content: String) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || create_note_sync(content))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn create_note_sync(content: String) -> Result<NoteResult, String> {

    let dir = sync_dir();
    if !dir.exists() {
        return Err("GitMemo not initialized".into());
    }

    let rel_path = files::create_scratch(&dir, &content).map_err(|e| e.to_string())?;
    bg_refresh_index_file(dir.clone(), rel_path.clone());
    bg_commit_and_push(format!(
        "note: {}",
        content.chars().take(50).collect::<String>()
    ));

    Ok(NoteResult {
        success: true,
        path: rel_path.clone(),
        message: format!("Note created: {}", rel_path),
    })
}

#[tauri::command]
pub async fn save_dashboard_quick_note(
    content: String,
    file_path: Option<String>,
) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || save_dashboard_quick_note_sync(content, file_path))
        .await
        .map_err(|err| format!("Task join error: {err}"))?
}

fn save_dashboard_quick_note_sync(
    content: String,
    file_path: Option<String>,
) -> Result<NoteResult, String> {
    let dir = sync_dir();
    if !dir.exists() {
        return Err("GitMemo not initialized".into());
    }
    if content.trim().is_empty() {
        return Err("Enter content".into());
    }

    let now = chrono::Local::now();
    let (rel_path, existing_content) = match file_path {
        Some(path) => {
            if !is_safe_dashboard_quick_note_path(&path) {
                return Err("Quick note path must be a scratch note".into());
            }
            let full_path = dir.join(&path);
            if !full_path.exists() {
                return Err(format!("File not found: {}", path));
            }
            let existing = std::fs::read_to_string(&full_path).map_err(|e| e.to_string())?;
            (path, Some(existing))
        }
        None => {
            // 新建一律落成文档：标题取正文第一行（去掉开头 # 与多余空白），空则用时间戳
            let title = dashboard_quick_note_title(&content, &now);
            let rel_path = files::write_manual(&dir, &title, &content, false)
                .map_err(|e| e.to_string())?;
            refresh_index_file(&dir, &rel_path);
            bg_commit_and_push(format!("note: dashboard quick {}", rel_path));
            return Ok(NoteResult {
                success: true,
                path: rel_path.clone(),
                message: format!("Quick note saved: {}", rel_path),
            });
        }
    };

    let markdown =
        normalize_dashboard_quick_note_markdown(&content, existing_content.as_deref(), &now);
    files::write_note(&dir, &rel_path, &markdown).map_err(|e| e.to_string())?;
    refresh_index_file(&dir, &rel_path);
    bg_commit_and_push(format!("note: dashboard quick {}", rel_path));

    Ok(NoteResult {
        success: true,
        path: rel_path.clone(),
        message: format!("Quick note saved: {}", rel_path),
    })
}

#[tauri::command]
pub async fn create_manual(title: String, content: String, append: bool) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || create_manual_sync(title, content, append))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn create_manual_sync(title: String, content: String, append: bool) -> Result<NoteResult, String> {

    let dir = sync_dir();
    if !dir.exists() {
        return Err("GitMemo not initialized".into());
    }

    let rel_path =
        files::write_manual(&dir, &title, &content, append).map_err(|e| e.to_string())?;
    bg_refresh_index_file(dir.clone(), rel_path.clone());

    let action = if append { "update" } else { "create" };
    bg_commit_and_push(format!("manual: {} {}", action, title));

    Ok(NoteResult {
        success: true,
        path: rel_path.clone(),
        message: format!("Manual saved: {}", rel_path),
    })
}

#[tauri::command]
pub async fn read_file(file_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || read_file_sync(file_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn read_file_sync(file_path: String) -> Result<String, String> {

    let dir = sync_dir();
    let full_path = dir.join(&file_path);
    std::fs::read_to_string(&full_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_file_base64(file_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || read_file_base64_sync(file_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn read_file_base64_sync(file_path: String) -> Result<String, String> {

    use std::io::Read;
    let dir = sync_dir();
    let full_path = dir.join(&file_path);
    let mut buf = Vec::new();
    std::fs::File::open(&full_path)
        .and_then(|mut f| f.read_to_end(&mut buf))
        .map_err(|e| e.to_string())?;

    use base64::Engine;
    Ok(base64::engine::general_purpose::STANDARD.encode(&buf))
}

fn resolve_sync_file(rel_path: &str) -> Result<PathBuf, String> {
    let base = sync_dir();
    let base = base.canonicalize().map_err(|e| e.to_string())?;
    let rel = rel_path.trim().trim_start_matches('/');
    if rel.is_empty() || rel.contains("..") {
        return Err("Invalid path".into());
    }
    let full = base.join(rel);
    let full = full.canonicalize().map_err(|e| e.to_string())?;
    if !full.starts_with(&base) {
        return Err("Invalid path".into());
    }
    if !full.is_file() {
        return Err("File not found".into());
    }
    Ok(full)
}

fn image_ext_from_mime(mime: &str) -> Option<&'static str> {
    match mime {
        "image/png" => Some("png"),
        "image/jpeg" => Some("jpg"),
        "image/gif" => Some("gif"),
        "image/webp" => Some("webp"),
        "image/bmp" => Some("bmp"),
        "image/svg+xml" => Some("svg"),
        _ => None,
    }
}

fn image_mime_from_ext(ext: &str) -> &'static str {
    match ext.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        _ => "image/png",
    }
}

fn split_data_image_url(data_url: &str) -> Result<(String, String), String> {
    let Some(rest) = data_url.strip_prefix("data:") else {
        return Err("Invalid image data".into());
    };
    let Some((meta, b64)) = rest.split_once(',') else {
        return Err("Invalid image data".into());
    };
    let mut parts = meta.split(';');
    let mime = parts.next().unwrap_or("image/png").to_ascii_lowercase();
    if !mime.starts_with("image/") || !parts.any(|part| part.eq_ignore_ascii_case("base64")) {
        return Err("Invalid image data".into());
    }
    Ok((mime, b64.to_string()))
}

fn guess_image_ext(file_name: Option<&str>, mime_type: &str) -> String {
    file_name
        .and_then(|name| {
            Path::new(name)
                .extension()
                .map(|ext| ext.to_string_lossy().to_string())
        })
        .filter(|ext| !ext.trim().is_empty())
        .or_else(|| image_ext_from_mime(mime_type).map(str::to_string))
        .unwrap_or_else(|| "png".to_string())
}

fn export_file_name(file_name: Option<String>, mime_type: &str) -> String {
    let now = chrono::Local::now();
    let ext = guess_image_ext(file_name.as_deref(), mime_type);
    let stem = file_name
        .as_deref()
        .and_then(|name| {
            Path::new(name)
                .file_stem()
                .map(|stem| stem.to_string_lossy().to_string())
        })
        .filter(|stem| !stem.trim().is_empty())
        .unwrap_or_else(|| "gitmemo-image".to_string());
    let stem = sanitize_name(&stem);
    format!("{}-{}.{}", now.format("%Y%m%d-%H%M%S"), stem, ext)
}

#[cfg(target_os = "android")]
fn save_image_to_android_gallery(
    bytes: &[u8],
    file_name: &str,
    mime_type: &str,
) -> Result<String, String> {
    use jni::objects::{JObject, JString, JValue};

    let ctx = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) }
        .map_err(|e| format!("Android media store unavailable: {e}"))?;
    let mut env = vm
        .attach_current_thread()
        .map_err(|e| format!("Android media store unavailable: {e}"))?;
    let context = unsafe { JObject::from_raw(ctx.context().cast()) };

    let resolver = env
        .call_method(
            &context,
            "getContentResolver",
            "()Landroid/content/ContentResolver;",
            &[],
        )
        .and_then(|v| v.l())
        .map_err(|e| format!("Android media store unavailable: {e}"))?;

    let values = env
        .new_object("android/content/ContentValues", "()V", &[])
        .map_err(|e| format!("Android media store unavailable: {e}"))?;

    let display_name_key = env.new_string("_display_name").map_err(|e| e.to_string())?;
    let display_name = env.new_string(file_name).map_err(|e| e.to_string())?;
    env.call_method(
        &values,
        "put",
        "(Ljava/lang/String;Ljava/lang/String;)V",
        &[JValue::from(&display_name_key), JValue::from(&display_name)],
    )
    .map_err(|e| e.to_string())?;

    let mime_key = env.new_string("mime_type").map_err(|e| e.to_string())?;
    let mime_value = env.new_string(mime_type).map_err(|e| e.to_string())?;
    env.call_method(
        &values,
        "put",
        "(Ljava/lang/String;Ljava/lang/String;)V",
        &[JValue::from(&mime_key), JValue::from(&mime_value)],
    )
    .map_err(|e| e.to_string())?;

    let relative_path_key = env.new_string("relative_path").map_err(|e| e.to_string())?;
    let relative_path = env
        .new_string("Pictures/GitMemo")
        .map_err(|e| e.to_string())?;
    env.call_method(
        &values,
        "put",
        "(Ljava/lang/String;Ljava/lang/String;)V",
        &[
            JValue::from(&relative_path_key),
            JValue::from(&relative_path),
        ],
    )
    .map_err(|e| e.to_string())?;

    let media_class = env
        .find_class("android/provider/MediaStore$Images$Media")
        .map_err(|e| format!("Android media store unavailable: {e}"))?;
    let external_uri = env
        .get_static_field(media_class, "EXTERNAL_CONTENT_URI", "Landroid/net/Uri;")
        .and_then(|v| v.l())
        .map_err(|e| format!("Android media store unavailable: {e}"))?;

    let uri = env
        .call_method(
            &resolver,
            "insert",
            "(Landroid/net/Uri;Landroid/content/ContentValues;)Landroid/net/Uri;",
            &[JValue::from(&external_uri), JValue::from(&values)],
        )
        .and_then(|v| v.l())
        .map_err(|e| format!("Save failed: {e}"))?;

    if uri.as_raw().is_null() {
        return Err("Save failed".into());
    }

    let stream = env
        .call_method(
            &resolver,
            "openOutputStream",
            "(Landroid/net/Uri;)Ljava/io/OutputStream;",
            &[JValue::from(&uri)],
        )
        .and_then(|v| v.l())
        .map_err(|e| format!("Save failed: {e}"))?;

    let byte_array = env
        .byte_array_from_slice(bytes)
        .map_err(|e| e.to_string())?;
    env.call_method(&stream, "write", "([B)V", &[JValue::from(&byte_array)])
        .map_err(|e| format!("Save failed: {e}"))?;
    env.call_method(&stream, "flush", "()V", &[])
        .map_err(|e| format!("Save failed: {e}"))?;
    env.call_method(&stream, "close", "()V", &[])
        .map_err(|e| format!("Save failed: {e}"))?;

    let uri_string = env
        .call_method(&uri, "toString", "()Ljava/lang/String;", &[])
        .and_then(|v| v.l())
        .map_err(|e| e.to_string())?;
    let uri_string: JString = uri_string.into();
    let uri_string: String = env
        .get_string(&uri_string)
        .map_err(|e| e.to_string())?
        .into();

    Ok(uri_string)
}

fn save_image_to_filesystem(
    app: &AppHandle,
    bytes: &[u8],
    file_name: &str,
) -> Result<PathBuf, String> {
    let base = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().download_dir())
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?;
    let dir = base.join("GitMemo");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let mut candidate = dir.join(file_name);
    if candidate.exists() {
        let stem = Path::new(file_name)
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "gitmemo-image".to_string());
        let ext = Path::new(file_name)
            .extension()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "png".to_string());
        for idx in 1..1000 {
            let next = dir.join(format!("{}-{}.{}", stem, idx, ext));
            if !next.exists() {
                candidate = next;
                break;
            }
        }
    }

    std::fs::write(&candidate, bytes).map_err(|e| e.to_string())?;
    Ok(candidate)
}

#[tauri::command]
pub async fn save_image_to_local(
    app: AppHandle,
    source: String,
    file_path: Option<String>,
    file_name: Option<String>,
) -> Result<SavedLocalImage, String> {
    let (bytes, mime_type, inferred_name) =
        if let Some(path) = file_path.as_deref().filter(|p| !p.trim().is_empty()) {
            let full = resolve_sync_file(path)?;
            let bytes = std::fs::read(&full).map_err(|e| e.to_string())?;
            let ext = full
                .extension()
                .map(|ext| ext.to_string_lossy().to_string())
                .unwrap_or_else(|| "png".to_string());
            let mime_type = image_mime_from_ext(&ext).to_string();
            let inferred_name = full
                .file_name()
                .map(|name| name.to_string_lossy().to_string());
            (bytes, mime_type, inferred_name)
        } else if source.starts_with("data:image/") {
            let (mime_type, b64) = split_data_image_url(&source)?;
            let bytes = {
                use base64::Engine;
                base64::engine::general_purpose::STANDARD
                    .decode(b64.as_bytes())
                    .map_err(|e| e.to_string())?
            };
            (bytes, mime_type, None)
        } else if source.starts_with("http://") || source.starts_with("https://") {
            let response = reqwest::get(&source)
                .await
                .map_err(|e| format!("Download failed: {e}"))?;
            if !response.status().is_success() {
                return Err(format!("Download failed: HTTP {}", response.status()));
            }
            let mime_type = response
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.split(';').next())
                .filter(|v| v.starts_with("image/"))
                .unwrap_or("image/png")
                .to_string();
            let bytes = response
                .bytes()
                .await
                .map_err(|e| format!("Download failed: {e}"))?
                .to_vec();
            (bytes, mime_type, None)
        } else {
            return Err("Unsupported image source".into());
        };

    if bytes.is_empty() {
        return Err("Image is empty".into());
    }

    let output_name = export_file_name(file_name.or(inferred_name), &mime_type);

    #[cfg(target_os = "android")]
    if let Ok(uri) = save_image_to_android_gallery(&bytes, &output_name, &mime_type) {
        return Ok(SavedLocalImage {
            path: uri,
            message: "Image saved".into(),
        });
    }

    let path = save_image_to_filesystem(&app, &bytes, &output_name)?;
    Ok(SavedLocalImage {
        path: path.to_string_lossy().to_string(),
        message: "Image saved".into(),
    })
}

/// Absolute path to a file under the GitMemo sync directory (for copy / display).
#[tauri::command]
pub async fn resolve_sync_path(rel_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || resolve_sync_path_sync(rel_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn resolve_sync_path_sync(rel_path: String) -> Result<String, String> {
    let base = sync_dir();
    let base = base.canonicalize().map_err(|e| e.to_string())?;
    let rel = rel_path.trim().trim_start_matches('/');
    if rel.contains("..") {
        return Err("Invalid path".into());
    }
    let full = base.join(rel);
    let full = full.canonicalize().map_err(|e| e.to_string())?;
    if !full.starts_with(&base) {
        return Err("Invalid path".into());
    }
    Ok(full.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn list_files(folder: String) -> Result<Vec<FileEntry>, String> {
    tokio::task::spawn_blocking(move || list_files_sync(folder))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn list_files_sync(folder: String) -> Result<Vec<FileEntry>, String> {
    let dir = sync_dir();
    prepare_list_folder(&dir, &folder);
    Ok(build_file_entries(
        &dir,
        collect_file_candidates(&dir, &folder),
    ))
}

#[tauri::command]
pub async fn list_files_page(
    folder: String,
    offset: Option<usize>,
    limit: Option<usize>,
    clip_kind: Option<String>,
) -> Result<FilePage, String> {
    tokio::task::spawn_blocking(move || list_files_page_sync(folder, offset, limit, clip_kind))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn list_files_page_sync(
    folder: String,
    offset: Option<usize>,
    limit: Option<usize>,
    clip_kind: Option<String>,
) -> Result<FilePage, String> {
    let dir = sync_dir();
    prepare_list_folder(&dir, &folder);

    let limit = limit
        .unwrap_or(DEFAULT_LIST_PAGE_SIZE)
        .clamp(1, MAX_LIST_PAGE_SIZE);
    let requested_offset = offset.unwrap_or(0);
    let clip_kind_filter = parse_clip_kind_filter(clip_kind.as_deref());

    match list_files_page_from_index(
        &dir,
        &folder,
        requested_offset,
        limit,
        clip_kind_filter,
    ) {
        Ok(page) => {
            let expected_entries = page.total.saturating_sub(page.offset).min(page.limit);
            if page.entries.len() >= expected_entries
                || should_filter_clip_kind(&folder, clip_kind_filter)
                || !folder_has_listed_files(&dir, &folder)
            {
                Ok(page)
            } else {
                list_files_page_from_filesystem(
                    &dir,
                    &folder,
                    requested_offset,
                    limit,
                    clip_kind_filter,
                )
            }
        }
        Err(err) => {
            log::warn!(
                "list_files_page index load failed for folder '{}', falling back to filesystem: {}",
                folder,
                err
            );
            list_files_page_from_filesystem(
                &dir,
                &folder,
                requested_offset,
                limit,
                clip_kind_filter,
            )
        }
    }
}

fn folder_has_listed_files(dir: &Path, folder: &str) -> bool {
    !collect_file_candidates(dir, folder).is_empty()
}

fn list_files_page_from_filesystem(
    dir: &Path,
    folder: &str,
    requested_offset: usize,
    limit: usize,
    clip_kind_filter: ClipKindFilter,
) -> Result<FilePage, String> {
    let mut candidates = collect_file_candidates(dir, folder);
    if should_filter_clip_kind(folder, clip_kind_filter) {
        candidates.retain(|candidate| {
            let content = read_file_head(&candidate.path);
            clip_content_matches_kind(&content, clip_kind_filter)
        });
    }

    let all_entries = build_file_entries(dir, candidates);
    let total = all_entries.len();
    let offset = requested_offset.min(total);
    let end = offset.saturating_add(limit).min(total);
    let entries = all_entries.into_iter().skip(offset).take(limit).collect();

    Ok(FilePage {
        entries,
        total,
        offset,
        limit,
        has_more: end < total,
    })
}

fn list_files_page_from_index(
    dir: &Path,
    folder: &str,
    requested_offset: usize,
    limit: usize,
    clip_kind_filter: ClipKindFilter,
) -> Result<FilePage, String> {
    let db_path = gitmemo_core::storage::files::metadata_dir(dir).join("index.db");
    let conn = match database::open_existing(&db_path) {
        Ok(conn) => conn,
        Err(err) => {
            index_service::enqueue_rebuild(dir.to_path_buf());
            return Err(err.to_string());
        }
    };
    if !database::index_is_ready(&conn).map_err(|e| e.to_string())? {
        index_service::enqueue_rebuild(dir.to_path_buf());
        return Err("Search index is not ready".into());
    }
    let clip_kind = if should_filter_clip_kind(folder, clip_kind_filter) {
        Some(match clip_kind_filter {
            ClipKindFilter::Image => "image",
            ClipKindFilter::Text => "text",
            ClipKindFilter::All => "all",
        })
    } else {
        None
    };
    let page = database::list_documents_page_with_clip_kind(
        &conn,
        folder,
        requested_offset,
        limit,
        clip_kind,
    )
    .map_err(|e| e.to_string())?;

    let total = page.total;
    let offset = requested_offset.min(total);
    let end = offset.saturating_add(limit).min(total);
    let mut missing_paths = Vec::new();
    let entries = page
        .items
        .into_iter()
        .filter_map(|item| {
            let path = dir.join(&item.file_path);
            let meta = match path.metadata() {
                Ok(meta) => meta,
                Err(_) => {
                    missing_paths.push(item.file_path);
                    return None;
                }
            };
            Some(build_file_entry(
                &dir,
                FileCandidate {
                    path,
                    modified_time: meta.modified().unwrap_or(std::time::UNIX_EPOCH),
                    size: meta.len(),
                },
            ))
        })
        .collect();

    if !missing_paths.is_empty() {
        for rel_path in missing_paths {
            index_service::enqueue_remove_file(dir.to_path_buf(), rel_path);
        }
    }

    Ok(FilePage {
        entries,
        total,
        offset,
        limit,
        has_more: end < total,
    })
}

#[tauri::command]
pub async fn describe_file(file_path: String) -> Result<FileEntry, String> {
    tokio::task::spawn_blocking(move || describe_file_sync(file_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn describe_file_sync(file_path: String) -> Result<FileEntry, String> {
    let dir = sync_dir();
    let full_path = dir.join(&file_path);
    let meta = full_path.metadata().map_err(|e| e.to_string())?;
    Ok(build_file_entry(
        &dir,
        FileCandidate {
            path: full_path,
            modified_time: meta.modified().unwrap_or(SystemTime::UNIX_EPOCH),
            size: meta.len(),
        },
    ))
}

#[tauri::command]
pub async fn update_note(file_path: String, content: String) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || update_note_sync(file_path, content))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn update_note_sync(file_path: String, content: String) -> Result<NoteResult, String> {

    let dir = sync_dir();
    let full_path = dir.join(&file_path);
    if !full_path.exists() {
        return Err(format!("File not found: {}", file_path));
    }

    let now = chrono::Local::now();
    let content = refresh_updated_frontmatter(&content, &now);
    std::fs::write(&full_path, &content).map_err(|e| e.to_string())?;
    bg_refresh_index_file(dir.clone(), file_path.clone());
    bg_commit_and_push(format!("edit: {}", file_path));

    Ok(NoteResult {
        success: true,
        path: file_path,
        message: "Note saved".into(),
    })
}

#[tauri::command]
pub async fn delete_note(file_path: String) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || delete_note_sync(file_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn delete_note_sync(file_path: String) -> Result<NoteResult, String> {

    let dir = sync_dir();
    let full_path = dir.join(&file_path);
    if !full_path.exists() {
        return Err(format!("File not found: {}", file_path));
    }

    // For imports companion .md files (e.g. "imports/xxx.png.md"),
    // also delete the binary sibling (e.g. "imports/xxx.png").
    if file_path.starts_with("imports/") && file_path.ends_with(".md") {
        let base = file_path.trim_end_matches(".md");
        let has_ext = base.rsplit('.').next().map_or(false, |e| !e.contains('/'));
        if has_ext {
            let sibling = dir.join(base);
            if sibling.is_file() {
                let _ = std::fs::remove_file(&sibling);
            }
        }
    }

    std::fs::remove_file(&full_path).map_err(|e| e.to_string())?;
    bg_remove_index_file(dir.clone(), file_path.clone());
    bg_commit_and_push(format!("delete: {}", file_path));

    Ok(NoteResult {
        success: true,
        path: file_path,
        message: "Note deleted".into(),
    })
}

#[tauri::command]
pub async fn delete_clip(file_path: String) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || delete_clip_sync(file_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn delete_clip_sync(file_path: String) -> Result<NoteResult, String> {

    let dir = sync_dir();
    let norm = remove_clip_file(&dir, &file_path)?;
    remove_index_file(&dir, &norm);
    bg_commit_and_push(format!("delete clip: {}", norm));

    Ok(NoteResult {
        success: true,
        path: norm,
        message: "Clip deleted".into(),
    })
}

#[tauri::command]
pub async fn delete_clips(file_paths: Vec<String>) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || delete_clips_sync(file_paths))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn delete_clips_sync(file_paths: Vec<String>) -> Result<NoteResult, String> {

    let dir = sync_dir();
    if file_paths.is_empty() {
        return Err("No clips selected".into());
    }

    let mut deleted = Vec::with_capacity(file_paths.len());
    for file_path in file_paths {
        deleted.push(remove_clip_file(&dir, &file_path)?);
    }

    remove_index_files(&dir, &deleted);
    bg_commit_and_push(format!("delete clips: {}", deleted.len()));

    Ok(NoteResult {
        success: true,
        path: deleted.join(","),
        message: format!("Deleted {} clips", deleted.len()),
    })
}

fn remove_clip_file(dir: &Path, file_path: &str) -> Result<String, String> {
    let norm = file_path
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    if !norm.starts_with("clips/") || norm.contains("..") {
        return Err("Invalid clip path".into());
    }
    if !norm.ends_with(".md") {
        return Err("Invalid clip path".into());
    }

    let full_path = dir.join(&norm);
    if !full_path.is_file() {
        return Err(format!("File not found: {}", file_path));
    }

    if let Ok(content) = std::fs::read_to_string(&full_path) {
        if is_clipboard_image_content(&content) {
            let body = if content.starts_with("---") {
                if let Some(end) = content[3..].find("---") {
                    content[3 + end + 3..].trim_start()
                } else {
                    content.as_str()
                }
            } else {
                content.as_str()
            };
            if let Some(img_name) = extract_markdown_image_path(body) {
                if !img_name.contains("..") && !img_name.contains('/') {
                    let png_path = full_path.parent().unwrap_or(dir).join(&img_name);
                    if png_path.is_file() {
                        let _ = std::fs::remove_file(&png_path);
                    }
                }
            }
        }
    }

    std::fs::remove_file(&full_path).map_err(|e| e.to_string())?;
    Ok(norm)
}

#[tauri::command]
pub async fn delete_plan(file_path: String, delete_source: Option<bool>) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || delete_plan_sync(file_path, delete_source))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn delete_plan_sync(file_path: String, delete_source: Option<bool>) -> Result<NoteResult, String> {

    let dir = sync_dir();
    let norm = file_path
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    let delete_source = delete_source.unwrap_or(false);
    if !norm.starts_with("plans/") || norm.contains("..") || !norm.ends_with(".md") {
        return Err("Invalid plan path".into());
    }

    let full_path = dir.join(&norm);
    if !full_path.is_file() {
        return Err(format!("File not found: {}", file_path));
    }
    std::fs::remove_file(&full_path).map_err(|e| e.to_string())?;

    if delete_source {
        if let Some(home) = std::env::var_os("HOME") {
            let home = PathBuf::from(home);
            let rel_after_plans = norm.trim_start_matches("plans/");
            let mut parts = rel_after_plans.splitn(2, '/');
            let source = parts.next().unwrap_or_default();
            let rest = parts.next().unwrap_or_default();

            if let Some(source_dir) = external_plan_dir_for_source(&home, source) {
                if !rest.is_empty() {
                    let source_plan = source_dir.join(rest);
                    if source_plan.is_file() {
                        let _ = std::fs::remove_file(source_plan);
                    }
                }
            } else if let Some(name) = Path::new(&norm)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
            {
                for source_dir in external_plan_dirs(&home) {
                    let source_plan = source_dir.join(&name);
                    if source_plan.is_file() {
                        let _ = std::fs::remove_file(source_plan);
                    }
                }
            }
        }
    }

    bg_commit_and_push(format!("delete plan: {}", norm));
    bg_remove_index_file(dir.clone(), norm.clone());

    Ok(NoteResult {
        success: true,
        path: norm,
        message: "Plan deleted".into(),
    })
}

fn sanitize_name(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .collect();
    s.trim_matches('_').to_string()
}

fn ext_from_mime(mime: &str) -> &'static str {
    match mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "application/pdf" => "pdf",
        "text/markdown" => "md",
        "text/plain" => "txt",
        _ => "bin",
    }
}

#[tauri::command]
pub async fn save_pasted_attachment(
    base64_data: String,
    mime_type: String,
    file_name: Option<String>,
) -> Result<SavedAttachment, String> {
    tokio::task::spawn_blocking(move || save_pasted_attachment_sync(base64_data, mime_type, file_name))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn save_pasted_attachment_sync(
    base64_data: String,
    mime_type: String,
    file_name: Option<String>,
) -> Result<SavedAttachment, String> {

    let sync_dir = sync_dir();
    if !sync_dir.exists() {
        return Err("GitMemo not initialized".into());
    }

    let bytes = {
        use base64::Engine;
        base64::engine::general_purpose::STANDARD
            .decode(base64_data.as_bytes())
            .map_err(|e| e.to_string())?
    };
    if bytes.is_empty() {
        return Err("Attachment is empty".into());
    }

    let now = chrono::Local::now();
    let ext = file_name
        .as_deref()
        .and_then(|n| {
            Path::new(n)
                .extension()
                .map(|e| e.to_string_lossy().to_string())
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| ext_from_mime(&mime_type).to_string());
    let stem = file_name
        .as_deref()
        .and_then(|n| {
            Path::new(n)
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if mime_type.starts_with("image/") {
                "pasted-image".to_string()
            } else {
                "pasted-file".to_string()
            }
        });
    let stem = sanitize_name(&stem);
    let file_name = format!("{}-{}.{}", now.format("%H-%M-%S"), stem, ext);

    let (folder, markdown) = if mime_type.starts_with("image/") {
        let date_dir = now.format("%Y-%m-%d").to_string();
        let rel = format!("clips/{}/{}", date_dir, file_name);
        let md = format!("![{}](/{} )", stem, rel).replace(" )", ")");
        (rel, md)
    } else {
        let base_dir = if mime_type == "application/pdf" {
            "imports/docs"
        } else {
            "imports/other"
        };
        let rel = format!("{}/{}-{}", base_dir, now.format("%Y%m%d"), file_name);
        let md = format!("[{}](/{} )", stem, rel).replace(" )", ")");
        (rel, md)
    };

    let full = sync_dir.join(&folder);
    if let Some(parent) = full.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&full, bytes).map_err(|e| e.to_string())?;

    bg_commit_and_push(format!("attach: {}", folder));

    Ok(SavedAttachment {
        path: folder,
        markdown,
        message: "Attachment saved".into(),
    })
}

#[tauri::command]
pub async fn sync_to_git() -> Result<String, String> {
    let result = tokio::task::spawn_blocking(|| sync_to_git_blocking())
        .await
        .map_err(|e| format!("Task join error: {e}"))?;
    if let Err(err) = &result {
        sync_log::write_sync_log("manual sync", false, err, None);
    }
    result
}

pub(crate) fn sync_to_git_blocking() -> Result<String, String> {
    let dir = sync_dir();
    if !dir.exists() {
        return Err("GitMemo not initialized".into());
    }
    #[cfg(target_os = "android")]
    {
        let pulled = git::pull(&dir).unwrap_or(false);
        if pulled {
            emit_files_changed();
        }
        refresh_index(&dir);
        let result = git::commit_and_push(&dir, "auto: sync from mobile")
            .map_err(|e| git_error_for_user(e.to_string()))?;
        if let Some(err) = result.push_error {
            return Err(format!("Push failed: {}", git_error_for_user(err)));
        }
        if result.committed && result.pushed {
            return Ok("Synced to Git".into());
        }
        if result.pushed {
            return Ok("Pushed".into());
        }
        if pulled {
            return Ok("Pulled latest".into());
        }
        return Ok("No changes".into());
    }

    #[cfg(not(target_os = "android"))]
    {
        sync_claude_config(&dir);
        sync_cursor_config(&dir);
        run_full_sync(&dir)
    }
}

fn external_plan_dirs(home: &Path) -> [PathBuf; 2] {
    [
        home.join(".claude").join("plans"),
        home.join(".cursor").join("plans"),
    ]
}

fn external_plan_dir_for_source(home: &Path, source: &str) -> Option<PathBuf> {
    match source {
        "claude" => Some(home.join(".claude").join("plans")),
        "cursor" => Some(home.join(".cursor").join("plans")),
        _ => None,
    }
}

fn hash_file(path: &Path) -> Option<String> {
    let bytes = std::fs::read(path).ok()?;
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    Some(format!("{:x}", hasher.finalize()))
}

fn is_markdown_file(path: &Path) -> bool {
    path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("md")
}

fn collect_plan_hashes(root: &Path) -> std::collections::HashSet<String> {
    if !root.is_dir() {
        return std::collections::HashSet::new();
    }

    walkdir::WalkDir::new(root)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| is_markdown_file(e.path()))
        .filter_map(|e| hash_file(e.path()))
        .collect()
}

fn sync_plan_dir_to_gitmemo(
    src: &Path,
    dst: &Path,
    known_hashes: &mut std::collections::HashSet<String>,
) -> PlanSyncResult {
    let mut result = PlanSyncResult::default();
    if !src.is_dir() {
        return result;
    }
    for entry in walkdir::WalkDir::new(src)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let path = entry.path();
        if !is_markdown_file(path) {
            continue;
        }
        let Some(hash) = hash_file(path) else {
            continue;
        };
        if known_hashes.contains(&hash) {
            result.duplicates_skipped += 1;
            continue;
        }
        let rel = path.strip_prefix(src).unwrap_or(path);
        let out = dst.join(rel);
        if let Some(parent) = out.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if std::fs::copy(path, out).is_ok() {
            known_hashes.insert(hash);
            result.copied += 1;
        }
    }
    result
}

struct PlanHashCandidate {
    path: PathBuf,
    modified_time: SystemTime,
}

fn prefer_plan_candidate(candidate: &PlanHashCandidate, current: &PlanHashCandidate) -> bool {
    candidate.modified_time > current.modified_time
        || (candidate.modified_time == current.modified_time && candidate.path < current.path)
}

fn cleanup_duplicate_plans_by_hash(plans_dst: &Path) -> Vec<PathBuf> {
    let mut by_hash: std::collections::HashMap<String, Vec<PlanHashCandidate>> =
        std::collections::HashMap::new();

    if !plans_dst.is_dir() {
        return Vec::new();
    }

    for entry in walkdir::WalkDir::new(plans_dst)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| is_markdown_file(e.path()))
    {
        let path = entry.path().to_path_buf();
        let Some(hash) = hash_file(&path) else {
            continue;
        };
        let modified_time = path
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .unwrap_or(std::time::UNIX_EPOCH);
        by_hash.entry(hash).or_default().push(PlanHashCandidate {
            path,
            modified_time,
        });
    }

    let mut removed = Vec::new();
    for (_, candidates) in by_hash {
        if candidates.len() < 2 {
            continue;
        }

        let mut keep_path = candidates[0].path.clone();
        let mut keep_modified_time = candidates[0].modified_time;
        for candidate in &candidates[1..] {
            let current = PlanHashCandidate {
                path: keep_path.clone(),
                modified_time: keep_modified_time,
            };
            if prefer_plan_candidate(candidate, &current) {
                keep_path = candidate.path.clone();
                keep_modified_time = candidate.modified_time;
            }
        }

        for candidate in candidates {
            if candidate.path == keep_path {
                continue;
            }
            let path = candidate.path;
            if std::fs::remove_file(&path).is_ok() {
                removed.push(path);
            }
        }
    }
    removed
}

/// Remove legacy flat files like `plans/foo.md` when the canonical copy now lives at
/// `plans/claude/foo.md` or `plans/cursor/foo.md`.
fn cleanup_legacy_flat_plans(plans_dst: &Path) {
    let mut canonical_names = std::collections::HashSet::new();
    for source in ["claude", "cursor"] {
        let source_dir = plans_dst.join(source);
        if !source_dir.is_dir() {
            continue;
        }
        for entry in walkdir::WalkDir::new(&source_dir)
            .into_iter()
            .filter_map(|e| e.ok())
        {
            let path = entry.path();
            if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("md") {
                continue;
            }
            if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
                canonical_names.insert(name.to_string());
            }
        }
    }

    if canonical_names.is_empty() {
        return;
    }

    if let Ok(entries) = std::fs::read_dir(plans_dst) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("md") {
                continue;
            }
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if canonical_names.contains(name) {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

/// Copy editor-generated plan files into `<gitmemo>/plans/`.
pub fn sync_external_plans_to_gitmemo(dir: &std::path::Path) -> PlanSyncResult {
    let home = match std::env::var("HOME").ok() {
        Some(h) => std::path::PathBuf::from(h),
        None => return PlanSyncResult::default(),
    };
    let plans_dst = dir.join("plans");
    let _ = std::fs::create_dir_all(&plans_dst);

    let mut result = PlanSyncResult::default();
    let mut known_hashes = collect_plan_hashes(&plans_dst);
    for (source, plans_src) in [
        ("claude", home.join(".claude").join("plans")),
        ("cursor", home.join(".cursor").join("plans")),
    ] {
        result.merge(sync_plan_dir_to_gitmemo(
            &plans_src,
            &plans_dst.join(source),
            &mut known_hashes,
        ));
    }
    cleanup_legacy_flat_plans(&plans_dst);
    result.duplicates_removed += cleanup_duplicate_plans_by_hash(&plans_dst).len();
    result
}

#[tauri::command]
pub async fn sync_external_plans() -> Result<PlanSyncResult, String> {
    tokio::task::spawn_blocking(|| {
        let dir = sync_dir();
        if !dir.exists() {
            return Err("GitMemo not initialized".into());
        }
        let result = sync_external_plans_to_gitmemo(&dir);
        if result.changed() {
            if !index_service::sync_folder_blocking(&dir, "plans", Duration::from_secs(30)) {
                log::warn!("Timed out waiting for plans index sync");
            }
            emit_files_changed_for_folders(&["plans"]);
        }
        Ok(result)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

/// Sync valuable Claude config files to <gitmemo>/claude-config/
/// Syncs: memory/ (global), projects/*/memory/ (per-project), skills/, CLAUDE.md,
/// root docs, and project docs/references/specs.
fn sync_claude_config(dir: &std::path::Path) {
    let home = match std::env::var("HOME").ok() {
        Some(h) => std::path::PathBuf::from(h),
        None => return,
    };
    let claude_dir = home.join(".claude");
    if !claude_dir.is_dir() {
        return;
    }

    let dst_root = dir.join("claude-config");
    let _ = std::fs::create_dir_all(&dst_root);

    // 1. Global CLAUDE.md
    let claude_md = claude_dir.join("CLAUDE.md");
    if claude_md.exists() {
        let _ = std::fs::copy(&claude_md, dst_root.join("CLAUDE.md"));
    }

    // 2. Global memory/
    copy_dir_md(&claude_dir.join("memory"), &dst_root.join("memory"));

    // 3. Skills/
    copy_dir_recursive(&claude_dir.join("skills"), &dst_root.join("skills"));

    // 3.5 Root-level user docs (exclude CLAUDE.md which is copied separately)
    copy_root_markdown_files(&claude_dir, &dst_root.join("root-docs"), &["CLAUDE.md"]);

    // 4. Per-project memory/ (projects/*/memory/)
    let projects_dir = claude_dir.join("projects");
    if projects_dir.is_dir() {
        if let Ok(entries) = std::fs::read_dir(&projects_dir) {
            for entry in entries.flatten() {
                let proj_path = entry.path();
                let proj_memory = proj_path.join("memory");
                if proj_memory.is_dir() {
                    let proj_name = proj_path.file_name().unwrap().to_string_lossy().to_string();
                    let dst = dst_root.join("projects").join(&proj_name).join("memory");
                    copy_dir_md(&proj_memory, &dst);
                }
            }
        }
    }

    copy_project_knowledge_dirs(&projects_dir, &dst_root.join("projects"));
}

/// Sync Cursor config files to <gitmemo>/cursor-config/
/// Syncs: rules/*.mdc, skills/, mcp.json, root docs and project docs/references/specs.
fn sync_cursor_config(dir: &std::path::Path) {
    let home = match std::env::var("HOME").ok() {
        Some(h) => std::path::PathBuf::from(h),
        None => return,
    };
    let cursor_dir = home.join(".cursor");
    if !cursor_dir.is_dir() {
        return;
    }

    let dst_root = dir.join("cursor-config");
    let _ = std::fs::create_dir_all(&dst_root);

    // 1. Rules (*.mdc files)
    let rules_src = cursor_dir.join("rules");
    if rules_src.is_dir() {
        let rules_dst = dst_root.join("rules");
        let _ = std::fs::create_dir_all(&rules_dst);
        if let Ok(entries) = std::fs::read_dir(&rules_src) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().map(|e| e == "mdc").unwrap_or(false) {
                    let dest = rules_dst.join(path.file_name().unwrap());
                    let _ = std::fs::copy(&path, &dest);
                }
            }
        }
    }

    // 2. Skills/
    copy_dir_recursive(&cursor_dir.join("skills"), &dst_root.join("skills"));

    // 2.5 Root-level user docs
    copy_root_markdown_files(&cursor_dir, &dst_root.join("root-docs"), &[]);

    // 2.6 Project long-term docs
    copy_project_knowledge_dirs(&cursor_dir.join("projects"), &dst_root.join("projects"));

    // 3. mcp.json
    let mcp_json = cursor_dir.join("mcp.json");
    if mcp_json.exists() {
        let _ = std::fs::copy(&mcp_json, dst_root.join("mcp.json"));
    }
}

/// Copy all `.md` files under `src` into `dst`, preserving relative paths (recursive).
fn copy_dir_md(src: &std::path::Path, dst: &std::path::Path) {
    if !src.is_dir() {
        return;
    }
    for entry in walkdir::WalkDir::new(src)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if path.extension().and_then(|e| e.to_str()) != Some("md") {
            continue;
        }
        let rel = path.strip_prefix(src).unwrap_or(path);
        let dest = dst.join(rel);
        if let Some(parent) = dest.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::copy(path, &dest);
    }
}

fn copy_root_markdown_files(src_root: &Path, dst_root: &Path, exclude_names: &[&str]) {
    if !src_root.is_dir() {
        return;
    }
    let _ = std::fs::create_dir_all(dst_root);
    if let Ok(entries) = std::fs::read_dir(src_root) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("md") {
                continue;
            }
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if exclude_names.iter().any(|x| *x == name) {
                continue;
            }
            let _ = std::fs::copy(&path, dst_root.join(name));
        }
    }
}

fn copy_project_knowledge_dirs(projects_dir: &Path, dst_projects_root: &Path) {
    const DOC_DIRS: &[&str] = &["docs", "references", "specs"];
    if !projects_dir.is_dir() {
        return;
    }
    if let Ok(entries) = std::fs::read_dir(projects_dir) {
        for entry in entries.flatten() {
            let proj_path = entry.path();
            let Some(proj_name) = proj_path
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
            else {
                continue;
            };
            for doc_dir in DOC_DIRS {
                let src = proj_path.join(doc_dir);
                if src.is_dir() {
                    let dst = dst_projects_root.join(&proj_name).join(doc_dir);
                    copy_dir_md(&src, &dst);
                }
            }
        }
    }
}

/// Copy directory recursively (for skills which may have subdirectories)
fn copy_dir_recursive(src: &std::path::Path, dst: &std::path::Path) {
    if !src.is_dir() {
        return;
    }
    let _ = std::fs::create_dir_all(dst);
    if let Ok(entries) = std::fs::read_dir(src) {
        for entry in entries.flatten() {
            let path = entry.path();
            let dest = dst.join(path.file_name().unwrap());
            if path.is_dir() {
                copy_dir_recursive(&path, &dest);
            } else {
                let _ = std::fs::copy(&path, &dest);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Clip image cleanup
// ---------------------------------------------------------------------------

const CLIP_IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg"];
const TRASH_DIR_NAME: &str = ".backups/trash";
const TRASH_MANIFEST_NAME: &str = ".backups/trash-manifest.json";

fn is_clip_image_path(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| CLIP_IMAGE_EXTS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn normalize_clip_image_path(file_path: &str) -> Result<String, String> {
    let norm = file_path
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    if !norm.starts_with("clips/") || norm.contains("..") {
        return Err("Invalid clip image path".into());
    }
    if !is_clip_image_path(Path::new(&norm)) {
        return Err("Invalid clip image path".into());
    }
    Ok(norm)
}

fn clip_image_to_md_rel(image_rel: &str) -> String {
    let path = Path::new(image_rel);
    let parent = path.parent().map(|p| p.to_string_lossy().to_string());
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let md_name = format!("{stem}.md");
    match parent.filter(|s| !s.is_empty()) {
        Some(p) => format!("{p}/{md_name}"),
        None => md_name,
    }
}

fn clear_trash_dir(dir: &Path) {
    let trash = dir.join(TRASH_DIR_NAME);
    if trash.exists() {
        let _ = std::fs::remove_dir_all(&trash);
    }
    let _ = std::fs::create_dir_all(&trash);
    let _ = std::fs::remove_file(dir.join(TRASH_MANIFEST_NAME));
}

fn move_file_to_trash(dir: &Path, trash_dir: &Path, rel_path: &str) -> Result<(), String> {
    let src = dir.join(rel_path);
    if !src.is_file() {
        return Ok(());
    }
    let file_name = Path::new(rel_path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .ok_or_else(|| format!("Invalid path: {rel_path}"))?;
    let dst = trash_dir.join(&file_name);
    std::fs::rename(&src, &dst).map_err(|e| format!("Failed to move {}: {e}", rel_path))?;
    Ok(())
}

fn write_trash_manifest(dir: &Path, rel_paths: &[String]) {
    let manifest_path = dir.join(TRASH_MANIFEST_NAME);
    if let Ok(json) = serde_json::to_string_pretty(rel_paths) {
        let _ = std::fs::write(&manifest_path, json);
    }
}

fn read_trash_manifest(dir: &Path) -> Option<Vec<String>> {
    let manifest_path = dir.join(TRASH_MANIFEST_NAME);
    let content = std::fs::read_to_string(manifest_path).ok()?;
    serde_json::from_str::<Vec<String>>(&content).ok()
}

/// List all image files under `clips/` ordered by size (largest first).
#[tauri::command]
pub async fn list_clip_images() -> Result<Vec<ClipImageEntry>, String> {
    tokio::task::spawn_blocking(|| {
        let dir = sync_dir();
        let target = dir.join("clips");
        if !target.exists() {
            return Ok(Vec::new());
        }

        let mut entries: Vec<ClipImageEntry> = Vec::new();
        for entry in walkdir::WalkDir::new(&target)
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_type().is_file())
            .filter(|e| is_clip_image_path(e.path()))
        {
            let full = entry.path();
            let meta = match full.metadata() {
                Ok(meta) => meta,
                Err(_) => continue,
            };
            let rel_path = full
                .strip_prefix(&dir)
                .unwrap_or(full)
                .to_string_lossy()
                .replace('\\', "/");
            let md_rel = clip_image_to_md_rel(&rel_path);
            let paired_md = dir.join(&md_rel).is_file().then_some(md_rel);
            let name = full
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_default();

            entries.push(ClipImageEntry {
                path: rel_path,
                name,
                size: meta.len(),
                paired_md,
            });
        }

        entries.sort_by(|a, b| b.size.cmp(&a.size));
        Ok(entries)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

/// Delete a clip image. When the image belongs to a clipboard-image clip, the
/// companion `.md` is removed together with the image. Files are moved to a
/// trash folder first so the last deletion can be undone.
#[tauri::command]
pub async fn delete_clip_image(image_path: String) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || delete_clip_image_sync(image_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn delete_clip_image_sync(image_path: String) -> Result<NoteResult, String> {
    let dir = sync_dir();
    let norm = normalize_clip_image_path(&image_path)?;
    let full = dir.join(&norm);
    if !full.is_file() {
        return Err(format!("Image not found: {image_path}"));
    }

    clear_trash_dir(&dir);
    let trash = dir.join(TRASH_DIR_NAME);
    let mut moved: Vec<String> = Vec::new();

    let md_rel = clip_image_to_md_rel(&norm);
    let md_full = dir.join(&md_rel);
    if md_full.is_file() {
        if let Ok(content) = std::fs::read_to_string(&md_full) {
            if is_clipboard_image_content(&content) {
                let body = if content.starts_with("---") {
                    content[3..]
                        .find("---")
                        .map(|end| content[3 + end + 3..].trim_start())
                        .unwrap_or(content.as_str())
                } else {
                    content.as_str()
                };
                if let Some(img_name) = extract_markdown_image_path(body) {
                    if !img_name.contains("..") && !img_name.contains('/') {
                        let parent = Path::new(&md_rel)
                            .parent()
                            .map(|p| p.to_string_lossy().to_string())
                            .filter(|s| !s.is_empty());
                        let img_rel = match parent {
                            Some(p) => format!("{p}/{img_name}"),
                            None => img_name,
                        };
                        if dir.join(&img_rel).is_file() {
                            move_file_to_trash(&dir, &trash, &img_rel)?;
                            moved.push(img_rel);
                        }
                    }
                }
                move_file_to_trash(&dir, &trash, &md_rel)?;
                remove_index_file(&dir, &md_rel);
                moved.push(md_rel);
            }
        }
    }

    // The image itself may still be present when there is no companion md.
    if dir.join(&norm).is_file() {
        move_file_to_trash(&dir, &trash, &norm)?;
        moved.push(norm);
    }

    if moved.is_empty() {
        return Err("Nothing to delete".into());
    }

    write_trash_manifest(&dir, &moved);
    bg_commit_and_push(format!("delete clip image: {}", moved.join(", ")));

    Ok(NoteResult {
        success: true,
        path: image_path,
        message: format!("Deleted {} file(s)", moved.len()),
    })
}

/// Commit and push pending clip-image paths, emitting the events every other
/// background sync emits.
fn commit_pending_clip_images(
    dir: &Path,
    message: &str,
    allow: &[String],
    app: &AppHandle,
) -> GitSyncEvent {
    let refs: Vec<&str> = allow.iter().map(|s| s.as_str()).collect();
    let _ = app.emit("git-sync-start", ());
    let result = git::commit_and_push_allowing(dir, message, &refs);

    let event = match result {
        Ok(result) => {
            // The registry only guards uncommitted files. Keeping an entry past
            // its commit would stage a deletion on the next commit.
            let _ = gitmemo_core::storage::pending_images::remove(dir, &refs);
            if let Some(err) = result.push_error {
                GitSyncEvent {
                    ok: false,
                    message: git_error_for_user(err),
                }
            } else if !git::has_remote(dir) {
                GitSyncEvent {
                    ok: true,
                    message: "Saved locally".into(),
                }
            } else {
                GitSyncEvent {
                    ok: true,
                    message: "Synced".into(),
                }
            }
        }
        Err(e) => GitSyncEvent {
            ok: false,
            message: git_error_for_user(e.to_string()),
        },
    };

    let _ = app.emit("git-sync-end", &event);
    if !event.ok {
        sync_log::write_sync_log("image sync", false, &event.message, None);
    }
    event
}

/// How many clipboard images still wait for a manual sync.
#[tauri::command]
pub fn pending_clip_image_count() -> usize {
    gitmemo_core::storage::pending_images::list(&sync_dir())
        .iter()
        .filter(|rel| is_clip_image_path(Path::new(rel)))
        .count()
}

/// Commit and push a single clipboard-image clip that waits for a manual sync.
///
/// The image and its companion `.md` are allowed through the pending-image
/// filter for this one commit, and only leave the registry once the commit ran,
/// so a failure keeps the image protected from unrelated commits.
#[tauri::command]
pub async fn sync_clip_image(app: AppHandle, image_path: String) -> Result<GitSyncEvent, String> {
    tokio::task::spawn_blocking(move || {
        let dir = sync_dir();
        let image_rel = normalize_clip_image_path(&image_path)?;
        let md_rel = clip_image_to_md_rel(&image_rel);

        let mut allow: Vec<String> = vec![image_rel];
        if dir.join(&md_rel).is_file() {
            allow.push(md_rel);
        }

        let event = commit_pending_clip_images(&dir, "clip: screenshot", &allow, &app);
        emit_files_changed();
        Ok(event)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

/// Commit and push every clipboard image that still waits for a manual sync.
#[tauri::command]
pub async fn sync_pending_clip_images(app: AppHandle) -> Result<GitSyncEvent, String> {
    tokio::task::spawn_blocking(move || {
        let dir = sync_dir();
        let pending = gitmemo_core::storage::pending_images::list(&dir);
        if pending.is_empty() {
            return Ok(GitSyncEvent {
                ok: true,
                message: "No changes".into(),
            });
        }

        let event = commit_pending_clip_images(&dir, "clip: sync pending screenshots", &pending, &app);
        emit_files_changed();
        Ok(event)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

/// Whether a restored clip file is part of a clipboard image (the image itself
/// or its companion `.md`).
fn is_restored_clip_image(dir: &Path, rel: &str) -> bool {
    if is_clip_image_path(Path::new(rel)) {
        return true;
    }
    if !rel.ends_with(".md") {
        return false;
    }
    std::fs::read_to_string(dir.join(rel))
        .map(|content| is_clipboard_image_content(&content))
        .unwrap_or(false)
}

/// Restore the most recently deleted clip image (and its companion md).
#[tauri::command]
pub async fn undo_last_image_delete() -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || undo_last_image_delete_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn undo_last_image_delete_sync() -> Result<NoteResult, String> {
    let dir = sync_dir();
    let trash = dir.join(TRASH_DIR_NAME);
    let Some(rel_paths) = read_trash_manifest(&dir) else {
        return Err("Nothing to undo".into());
    };
    if rel_paths.is_empty() {
        return Err("Nothing to undo".into());
    }

    let mut restored: Vec<String> = Vec::new();
    for rel_path in &rel_paths {
        let file_name = match Path::new(rel_path).file_name().map(|s| s.to_string_lossy().to_string()) {
            Some(name) => name,
            None => continue,
        };
        let src = trash.join(&file_name);
        if !src.is_file() {
            continue;
        }
        let dst = dir.join(rel_path);
        if let Some(parent) = dst.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if std::fs::rename(&src, &dst).is_ok() {
            restored.push(rel_path.clone());
            refresh_index_file(&dir, rel_path);
        }
    }

    let _ = std::fs::remove_file(dir.join(TRASH_MANIFEST_NAME));
    if trash.exists() {
        let _ = std::fs::remove_dir_all(&trash);
    }
    if restored.is_empty() {
        return Err("Nothing to undo".into());
    }

    // Undoing follows the same rule as capturing: with auto-commit off the
    // restored image must not slip into git through this commit.
    if !settings::current_settings().commit_clipboard_images {
        let pending: Vec<String> = restored
            .iter()
            .filter(|rel| is_restored_clip_image(&dir, rel))
            .cloned()
            .collect();
        if !pending.is_empty() {
            let refs: Vec<&str> = pending.iter().map(|s| s.as_str()).collect();
            if let Err(e) = gitmemo_core::storage::pending_images::add(&dir, &refs) {
                log::warn!("Failed to mark restored image as pending sync: {}", e);
            }
        }
    }

    bg_commit_and_push(format!("undo delete clip image: {}", restored.join(", ")));
    Ok(NoteResult {
        success: true,
        path: restored.join(","),
        message: format!("Restored {} file(s)", restored.len()),
    })
}


// ---------------------------------------------------------------------------
// Undoable single-item delete (clips / notes)
// ---------------------------------------------------------------------------

const UNDO_DIR_NAME: &str = ".backups/undo";
const UNDO_MANIFEST_NAME: &str = ".backups/undo-manifest.json";

fn clear_undo_dir(dir: &Path) {
    let undo = dir.join(UNDO_DIR_NAME);
    if undo.exists() {
        let _ = std::fs::remove_dir_all(&undo);
    }
    let _ = std::fs::create_dir_all(&undo);
    let _ = std::fs::remove_file(dir.join(UNDO_MANIFEST_NAME));
}

fn normalize_undo_rel_path(file_path: &str) -> Result<String, String> {
    let norm = file_path.replace('\\', "/").trim_start_matches('/').to_string();
    if norm.is_empty() || norm.contains("..") {
        return Err("Invalid path".into());
    }
    Ok(norm)
}

fn move_file_to_undo(dir: &Path, undo_dir: &Path, rel_path: &str) -> Result<(), String> {
    let src = dir.join(rel_path);
    if !src.is_file() {
        return Ok(());
    }
    let dst = undo_dir.join(rel_path);
    if let Some(parent) = dst.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::rename(&src, &dst).map_err(|e| format!("Failed to move {}: {e}", rel_path))?;
    Ok(())
}

fn write_undo_manifest(dir: &Path, rel_paths: &[String]) {
    if let Ok(json) = serde_json::to_string_pretty(rel_paths) {
        let _ = std::fs::write(dir.join(UNDO_MANIFEST_NAME), json);
    }
}

fn read_undo_manifest(dir: &Path) -> Option<Vec<String>> {
    let content = std::fs::read_to_string(dir.join(UNDO_MANIFEST_NAME)).ok()?;
    serde_json::from_str::<Vec<String>>(&content).ok()
}

/// Delete a single note by moving it to an undo folder so the toast can restore it.
#[tauri::command]
pub async fn delete_note_undoable(file_path: String) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || delete_note_undoable_sync(file_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn delete_note_undoable_sync(file_path: String) -> Result<NoteResult, String> {
    let dir = sync_dir();
    let norm = normalize_undo_rel_path(&file_path)?;
    if !norm.starts_with("notes/") || !norm.ends_with(".md") {
        return Err("Invalid note path".into());
    }
    if !dir.join(&norm).is_file() {
        return Err(format!("File not found: {file_path}"));
    }

    clear_undo_dir(&dir);
    let undo = dir.join(UNDO_DIR_NAME);
    move_file_to_undo(&dir, &undo, &norm)?;
    write_undo_manifest(&dir, &[norm.clone()]);
    remove_index_file(&dir, &norm);
    bg_commit_and_push(format!("delete note: {}", norm));
    emit_files_changed_for_folders(&["notes"]);

    Ok(NoteResult {
        success: true,
        path: norm,
        message: "Note deleted".into(),
    })
}

/// Delete a single clip (and its companion image, if any) into the undo folder.
#[tauri::command]
pub async fn delete_clip_undoable(file_path: String) -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(move || delete_clip_undoable_sync(file_path))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn delete_clip_undoable_sync(file_path: String) -> Result<NoteResult, String> {
    let dir = sync_dir();
    let norm = file_path.replace('\\', "/").trim_start_matches('/').to_string();
    if !norm.starts_with("clips/") || norm.contains("..") || !norm.ends_with(".md") {
        return Err("Invalid clip path".into());
    }
    let full_path = dir.join(&norm);
    if !full_path.is_file() {
        return Err(format!("File not found: {file_path}"));
    }

    clear_undo_dir(&dir);
    let undo = dir.join(UNDO_DIR_NAME);
    let mut moved: Vec<String> = Vec::new();

    if let Ok(content) = std::fs::read_to_string(&full_path) {
        if is_clipboard_image_content(&content) {
            let body = if content.starts_with("---") {
                content[3..]
                    .find("---")
                    .map(|end| content[3 + end + 3..].trim_start())
                    .unwrap_or(content.as_str())
            } else {
                content.as_str()
            };
            if let Some(img_name) = extract_markdown_image_path(body) {
                if !img_name.contains("..") && !img_name.contains('/') {
                    let parent = Path::new(&norm)
                        .parent()
                        .map(|p| p.to_string_lossy().to_string())
                        .filter(|s| !s.is_empty());
                    let img_rel = match parent {
                        Some(p) => format!("{p}/{img_name}"),
                        None => img_name,
                    };
                    if dir.join(&img_rel).is_file() {
                        move_file_to_undo(&dir, &undo, &img_rel)?;
                        moved.push(img_rel);
                    }
                }
            }
        }
    }

    move_file_to_undo(&dir, &undo, &norm)?;
    moved.push(norm.clone());
    write_undo_manifest(&dir, &moved);
    remove_index_file(&dir, &norm);
    bg_commit_and_push(format!("delete clip: {}", norm));
    emit_files_changed_for_folders(&["clips"]);

    Ok(NoteResult {
        success: true,
        path: norm,
        message: "Clip deleted".into(),
    })
}

/// Restore the last item moved by `delete_clip_undoable` / `delete_note_undoable`.
#[tauri::command]
pub async fn undo_last_delete() -> Result<NoteResult, String> {
    tokio::task::spawn_blocking(|| undo_last_delete_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn undo_last_delete_sync() -> Result<NoteResult, String> {
    let dir = sync_dir();
    let undo = dir.join(UNDO_DIR_NAME);
    let Some(rel_paths) = read_undo_manifest(&dir) else {
        return Err("Nothing to undo".into());
    };
    if rel_paths.is_empty() {
        return Err("Nothing to undo".into());
    }

    let mut restored: Vec<String> = Vec::new();
    for rel_path in &rel_paths {
        if rel_path.contains("..") || rel_path.starts_with('/') {
            continue;
        }
        let src = undo.join(rel_path);
        if !src.is_file() {
            continue;
        }
        let dst = dir.join(rel_path);
        if let Some(parent) = dst.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if std::fs::rename(&src, &dst).is_ok() {
            if rel_path.ends_with(".md") {
                refresh_index_file(&dir, rel_path);
            }
            restored.push(rel_path.clone());
        }
    }

    if undo.exists() {
        let _ = std::fs::remove_dir_all(&undo);
    }
    let _ = std::fs::remove_file(dir.join(UNDO_MANIFEST_NAME));
    if restored.is_empty() {
        return Err("Nothing to undo".into());
    }

    if !settings::current_settings().commit_clipboard_images {
        let pending: Vec<String> = restored
            .iter()
            .filter(|rel| rel.starts_with("clips/") && is_restored_clip_image(&dir, rel))
            .cloned()
            .collect();
        if !pending.is_empty() {
            let refs: Vec<&str> = pending.iter().map(|s| s.as_str()).collect();
            if let Err(e) = gitmemo_core::storage::pending_images::add(&dir, &refs) {
                log::warn!("Failed to mark restored clip as pending sync: {}", e);
            }
        }
    }

    bg_commit_and_push(format!("undo delete: {}", restored.join(", ")));
    emit_files_changed();
    Ok(NoteResult {
        success: true,
        path: restored.join(","),
        message: format!("Restored {} file(s)", restored.len()),
    })
}
