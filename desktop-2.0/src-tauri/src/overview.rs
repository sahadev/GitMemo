use chrono::{DateTime, Local, SecondsFormat};
use gitmemo_core::storage::{database, files, git};
use gitmemo_core::utils::title::extract_display_title;
use serde::Serialize;
use std::collections::HashSet;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, UNIX_EPOCH};

const RECENT_LIMIT: usize = 7;
const CLIPS_QUOTA_GB: f64 = 4.0;
const MIN_COMPATIBLE_CLI_VERSION: &str = git::MIN_COMPATIBLE_CLI_VERSION;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteStats {
    pub total: usize,
    pub manual: usize,
    pub scratch: usize,
    pub plan: usize,
    pub daily: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationStats {
    pub total: usize,
    pub claude_code: usize,
    pub codex: usize,
    pub other: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipStats {
    pub total: usize,
    pub text: usize,
    pub images: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewStats {
    pub total_items: usize,
    pub notes: NoteStats,
    pub conversations: ConversationStats,
    pub clips: ClipStats,
    pub imports: usize,
    pub favorites: usize,
    pub repository_size_mb: f64,
    pub unpushed_items: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentActivityItem {
    pub id: String,
    pub title: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub path: String,
    pub state: String,
    pub source: String,
    pub time_label: String,
    pub timestamp: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageSummary {
    pub clips_used_gb: f64,
    pub clips_quota_gb: f64,
    pub text_clips: usize,
    pub images: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliInfo {
    pub status: String,
    pub installed_version: Option<String>,
    pub min_required_version: String,
    pub latest_version: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewMeta {
    pub sync_dir: String,
    pub index_db: String,
    pub indexed_documents: usize,
    pub computed_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewData {
    pub stats: OverviewStats,
    pub recent_activity: Vec<RecentActivityItem>,
    pub storage: StorageSummary,
    pub cli: CliInfo,
    pub meta: OverviewMeta,
}

#[tauri::command]
pub async fn get_overview() -> Result<OverviewData, String> {
    tokio::task::spawn_blocking(get_overview_sync)
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

pub(crate) fn resolve_sync_dir() -> PathBuf {
    if let Ok(path) = std::env::var("GITMEMO_PATH") {
        let trimmed = path.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    files::sync_dir()
}

fn resolve_index_db(sync_dir: &Path) -> PathBuf {
    if let Ok(state_dir) = std::env::var("GITMEMO_STATE_DIR") {
        let trimmed = state_dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join("index.db");
        }
    }
    let target = files::metadata_dir_target(sync_dir).join("index.db");
    if target.exists() {
        return target;
    }
    sync_dir.join(".metadata").join("index.db")
}

fn read_md_head(path: &Path) -> String {
    const MAX: usize = 64 * 1024;
    let Ok(mut file) = std::fs::File::open(path) else {
        return String::new();
    };
    let mut buf = vec![0u8; MAX];
    let n = file.read(&mut buf).unwrap_or(0);
    String::from_utf8_lossy(&buf[..n]).into_owned()
}

fn frontmatter_field(head: &str, key: &str) -> Option<String> {
    let mut lines = head.lines();
    if lines.next()?.trim() != "---" {
        return None;
    }
    for line in lines {
        let line = line.trim();
        if line == "---" {
            break;
        }
        if let Some(rest) = line.strip_prefix(key) {
            if let Some(value) = rest.strip_prefix(':') {
                return Some(value.trim().to_string());
            }
        }
    }
    None
}

fn count_favorites(sync_dir: &Path) -> usize {
    let dir = sync_dir.join("favorites").join("items");
    if !dir.exists() {
        return 0;
    }
    walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "json"))
        .count()
}

fn directory_file_size(dir: &Path) -> u64 {
    if !dir.exists() {
        return 0;
    }
    walkdir::WalkDir::new(dir)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_file())
        .filter_map(|entry| entry.metadata().ok())
        .map(|meta| meta.len())
        .sum()
}

fn collect_git_states(sync_dir: &Path) -> (HashSet<String>, HashSet<String>) {
    let mut untracked = HashSet::new();
    let mut modified = HashSet::new();
    let Ok(output) = Command::new("git")
        .args(["status", "--porcelain", "--untracked-files=all"])
        .current_dir(sync_dir)
        .output()
    else {
        return (untracked, modified);
    };
    if !output.status.success() {
        return (untracked, modified);
    }
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        if line.len() < 4 {
            continue;
        }
        let code = &line[..2];
        let raw_path = line[3..].trim();
        // Renames look like "old -> new"; the live path is the right-hand side.
        let path = raw_path
            .rsplit_once(" -> ")
            .map(|(_, next)| next)
            .unwrap_or(raw_path)
            .trim_matches('"')
            .to_string();
        if code.contains("??") {
            untracked.insert(path);
        } else if !code.trim().is_empty() {
            modified.insert(path);
        }
    }
    (untracked, modified)
}

fn state_for_path(path: &str, untracked: &HashSet<String>, modified: &HashSet<String>) -> String {
    if untracked.contains(path) {
        "new".to_string()
    } else if modified.contains(path) {
        "draft".to_string()
    } else {
        "synced".to_string()
    }
}

fn conversation_tool(rel_path: &str, head: &str) -> &'static str {
    let rest = rel_path.strip_prefix("conversations/").unwrap_or("");
    let first = rest.split('/').next().unwrap_or("");
    match first {
        "claude-code" | "claude" => return "claude",
        "codex" => return "codex",
        _ => {}
    }
    let source = frontmatter_field(head, "source")
        .unwrap_or_default()
        .to_ascii_lowercase();
    if source.contains("claude") {
        "claude"
    } else if source.contains("codex") {
        "codex"
    } else {
        "other"
    }
}

fn count_conversation_sources(sync_dir: &Path, conn: &rusqlite::Connection) -> (usize, usize, usize, usize) {
    let mut stmt = match conn.prepare(
        "SELECT file_path FROM documents WHERE file_path LIKE 'conversations/%' ORDER BY file_path ASC",
    ) {
        Ok(stmt) => stmt,
        Err(_) => return (0, 0, 0, 0),
    };
    let rows = match stmt.query_map([], |row| row.get::<_, String>(0)) {
        Ok(rows) => rows,
        Err(_) => return (0, 0, 0, 0),
    };
    let mut total = 0usize;
    let mut claude = 0usize;
    let mut codex = 0usize;
    let mut other = 0usize;
    for rel_path in rows.filter_map(|row| row.ok()) {
        total += 1;
        let head = read_md_head(&sync_dir.join(&rel_path));
        match conversation_tool(&rel_path, &head) {
            "claude" => claude += 1,
            "codex" => codex += 1,
            _ => other += 1,
        }
    }
    (total, claude, codex, other)
}

fn recent_kind_for_path(rel_path: &str) -> &'static str {
    if rel_path.starts_with("conversations/") {
        "conversation"
    } else if rel_path.starts_with("clips/") {
        "clip"
    } else if rel_path.starts_with("plans/") {
        "plan"
    } else {
        "note"
    }
}

fn recent_source_for(rel_path: &str, head: &str) -> String {
    if rel_path.starts_with("conversations/") {
        return match conversation_tool(rel_path, head) {
            "claude" => "Claude Code".to_string(),
            "codex" => "Codex".to_string(),
            _ => "Conversation".to_string(),
        };
    }
    if rel_path.starts_with("clips/") {
        return match frontmatter_field(head, "source").as_deref() {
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
    if let Some(rest) = rel_path.strip_prefix("plans/") {
        let tool = rest.split('/').next().unwrap_or("");
        return match tool {
            "cursor" => "Cursor Plan".to_string(),
            "claude" => "Claude Plan".to_string(),
            _ => "Plan".to_string(),
        };
    }
    "File".to_string()
}

fn local_time_label(activity_ts_ms: i64, now: &DateTime<Local>) -> String {
    if activity_ts_ms <= 0 {
        return String::new();
    }
    let system_time = UNIX_EPOCH + Duration::from_millis(activity_ts_ms as u64);
    let dt: DateTime<Local> = system_time.into();
    let date = dt.date_naive();
    let today = now.date_naive();
    if date == today {
        format!("Today {}", dt.format("%H:%M"))
    } else if Some(date) == today.pred_opt() {
        format!("Yesterday {}", dt.format("%H:%M"))
    } else if date.format("%Y").to_string() == today.format("%Y").to_string() {
        dt.format("%-d %b %H:%M").to_string()
    } else {
        dt.format("%-d %b %Y").to_string()
    }
}

fn timestamp_for(activity_at: &str, activity_ts_ms: i64) -> String {
    if !activity_at.trim().is_empty() {
        return activity_at.to_string();
    }
    if activity_ts_ms > 0 {
        let system_time = UNIX_EPOCH + Duration::from_millis(activity_ts_ms as u64);
        let dt: DateTime<Local> = system_time.into();
        return dt.to_rfc3339_opts(SecondsFormat::Secs, false);
    }
    String::new()
}

fn recent_activity(
    sync_dir: &Path,
    rows: Vec<database::RecentDocumentItem>,
    now: &DateTime<Local>,
) -> Vec<RecentActivityItem> {
    let (untracked, modified) = collect_git_states(sync_dir);
    rows.into_iter()
        .map(|row| {
            let full_path = sync_dir.join(&row.file_path);
            let head = read_md_head(&full_path);
            let title = if head.is_empty() {
                row.title.clone()
            } else {
                extract_display_title(&full_path, &row.file_path, &head)
            };
            RecentActivityItem {
                id: row.file_path.clone(),
                kind: recent_kind_for_path(&row.file_path).to_string(),
                state: state_for_path(&row.file_path, &untracked, &modified),
                source: recent_source_for(&row.file_path, &head),
                title,
                time_label: local_time_label(row.activity_ts, now),
                timestamp: timestamp_for(&row.activity_at, row.activity_ts),
                path: row.file_path,
            }
        })
        .collect()
}

fn gitmemo_cli_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(path_env) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_env) {
            candidates.push(dir.join("gitmemo"));
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        let home = PathBuf::from(home);
        candidates.push(home.join(".local/bin/gitmemo"));
        candidates.push(home.join(".cargo/bin/gitmemo"));
        candidates.push(home.join("bin/gitmemo"));
    }
    candidates.push(PathBuf::from("/usr/local/bin/gitmemo"));
    candidates.push(PathBuf::from("/opt/homebrew/bin/gitmemo"));
    candidates
}

fn parse_version_token(output: &str) -> Option<String> {
    output
        .split_whitespace()
        .map(|token| token.trim_start_matches('v'))
        .find(|token| {
            let mut parts = token.split('.');
            let first = parts.next().unwrap_or("");
            !first.is_empty()
                && first.chars().all(|ch| ch.is_ascii_digit())
                && token.contains('.')
        })
        .map(|token| {
            token
                .trim_matches(|ch: char| !ch.is_ascii_alphanumeric() && ch != '.' && ch != '-')
                .to_string()
        })
}

fn find_gitmemo_cli() -> Option<(PathBuf, String)> {
    for candidate in gitmemo_cli_candidates() {
        if !candidate.is_file() {
            continue;
        }
        let Ok(output) = Command::new(&candidate).arg("--version").output() else {
            continue;
        };
        if !output.status.success() {
            continue;
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        let version = parse_version_token(&stdout).or_else(|| parse_version_token(&stderr));
        if let Some(version) = version {
            return Some((candidate, version));
        }
    }
    None
}

fn parse_version_parts(version: &str) -> Vec<u64> {
    version
        .trim()
        .trim_start_matches('v')
        .split('.')
        .map(|part| {
            part.chars()
                .take_while(|ch| ch.is_ascii_digit())
                .collect::<String>()
        })
        .map(|part| part.parse::<u64>().unwrap_or(0))
        .collect()
}

fn version_is_newer(candidate: &str, baseline: &str) -> bool {
    let a = parse_version_parts(candidate);
    let b = parse_version_parts(baseline);
    let len = a.len().max(b.len());
    for index in 0..len {
        let left = a.get(index).copied().unwrap_or(0);
        let right = b.get(index).copied().unwrap_or(0);
        if left != right {
            return left > right;
        }
    }
    false
}

fn cli_info() -> CliInfo {
    let minimum = MIN_COMPATIBLE_CLI_VERSION.to_string();
    let Some((_path, version)) = find_gitmemo_cli() else {
        return CliInfo {
            status: "not-installed".to_string(),
            installed_version: None,
            min_required_version: minimum,
            latest_version: None,
        };
    };
    let status = if version_is_newer(&minimum, &version) {
        "outdated"
    } else {
        "ok"
    };
    CliInfo {
        status: status.to_string(),
        installed_version: Some(version),
        min_required_version: minimum,
        latest_version: None,
    }
}

fn round_to(value: f64, digits: i32) -> f64 {
    let factor = 10_f64.powi(digits);
    (value * factor).round() / factor
}

fn get_overview_sync() -> Result<OverviewData, String> {
    let sync_dir = resolve_sync_dir();
    if !sync_dir.exists() {
        return Err(format!(
            "GitMemo library not found at {}",
            sync_dir.display()
        ));
    }
    let db_path = resolve_index_db(&sync_dir);
    if !db_path.exists() {
        return Err(format!(
            "GitMemo index database not found at {}",
            db_path.display()
        ));
    }

    let conn = database::open_existing(&db_path).map_err(|e| e.to_string())?;

    let (
        manual,
        scratch,
        daily,
        plans,
        conversation_total,
        clip_total,
        clip_images,
        imports,
        indexed_documents,
    ): (i64, i64, i64, i64, i64, i64, i64, i64, i64) = conn
        .query_row(
            "SELECT
                 COALESCE(SUM(CASE WHEN file_path LIKE 'notes/manual/%' THEN 1 ELSE 0 END), 0),
                 COALESCE(SUM(CASE WHEN file_path LIKE 'notes/scratch/%' THEN 1 ELSE 0 END), 0),
                 COALESCE(SUM(CASE WHEN file_path LIKE 'notes/daily/%' THEN 1 ELSE 0 END), 0),
                 COALESCE(SUM(CASE WHEN file_path LIKE 'plans/%' THEN 1 ELSE 0 END), 0),
                 COALESCE(SUM(CASE WHEN file_path LIKE 'conversations/%' THEN 1 ELSE 0 END), 0),
                 COALESCE(SUM(CASE WHEN file_path LIKE 'clips/%' THEN 1 ELSE 0 END), 0),
                 COALESCE(SUM(CASE WHEN file_path LIKE 'clips/%-screenshot.md' THEN 1 ELSE 0 END), 0),
                 COALESCE(SUM(CASE WHEN file_path LIKE 'notes/imports/%' OR file_path LIKE 'imports/%' THEN 1 ELSE 0 END), 0),
                 COUNT(*)
             FROM documents",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                ))
            },
        )
        .map_err(|e| format!("Failed to read index statistics: {e}"))?;

    let manual = manual as usize;
    let scratch = scratch as usize;
    let daily = daily as usize;
    let plan = plans as usize;
    let notes_total = manual + scratch + plan + daily;
    let clips_total = clip_total as usize;
    let clips_images = (clip_images as usize).min(clips_total);
    let clips_text = clips_total.saturating_sub(clips_images);
    let conversations_total = conversation_total as usize;
    let imports = imports as usize;

    let (conv_total, claude_code, codex, other) =
        count_conversation_sources(&sync_dir, &conn);
    let conversations_total = if conv_total > 0 {
        conv_total
    } else {
        conversations_total
    };

    let now = Local::now();
    let recent_rows = database::list_recent_documents(&conn, RECENT_LIMIT)
        .map_err(|e| format!("Failed to read recent activity: {e}"))?;
    let recent_activity = recent_activity(&sync_dir, recent_rows, &now);

    let repository_size = git::repository_storage_size(&sync_dir);
    let repository_size_mb = round_to(repository_size as f64 / (1024.0 * 1024.0), 1);
    let unpushed_items = git::ahead_behind(&sync_dir).map(|(ahead, _)| ahead).unwrap_or(0);

    let clips_bytes = directory_file_size(&sync_dir.join("clips"));
    let clips_used_gb = round_to(clips_bytes as f64 / (1024.0 * 1024.0 * 1024.0), 2);

    let total_items = notes_total + conversations_total + clips_total + imports;

    Ok(OverviewData {
        stats: OverviewStats {
            total_items,
            notes: NoteStats {
                total: notes_total,
                manual,
                scratch,
                plan,
                daily,
            },
            conversations: ConversationStats {
                total: conversations_total,
                claude_code,
                codex,
                other,
            },
            clips: ClipStats {
                total: clips_total,
                text: clips_text,
                images: clips_images,
            },
            imports,
            favorites: count_favorites(&sync_dir),
            repository_size_mb,
            unpushed_items,
        },
        recent_activity,
        storage: StorageSummary {
            clips_used_gb,
            clips_quota_gb: CLIPS_QUOTA_GB,
            text_clips: clips_text,
            images: clips_images,
        },
        cli: cli_info(),
        meta: OverviewMeta {
            sync_dir: sync_dir.to_string_lossy().to_string(),
            index_db: db_path.to_string_lossy().to_string(),
            indexed_documents: indexed_documents as usize,
            computed_at: now.to_rfc3339_opts(SecondsFormat::Secs, false),
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn parses_cli_version_output() {
        assert_eq!(
            parse_version_token("gitmemo 1.0.135\n").as_deref(),
            Some("1.0.135")
        );
        assert_eq!(
            parse_version_token("v2.10.1").as_deref(),
            Some("2.10.1")
        );
        assert_eq!(parse_version_token("no version here"), None);
    }

    #[test]
    fn compares_versions_semantically() {
        assert!(!version_is_newer("1.0.130", "1.0.135"));
        assert!(version_is_newer("1.0.135", "1.0.130"));
        assert!(version_is_newer("1.1.0", "1.0.135"));
        assert!(!version_is_newer("1.0.135", "1.0.135"));
        assert!(version_is_newer("2.0", "1.9.9"));
    }

    #[test]
    fn reads_frontmatter_source() {
        let head = "---\ntitle: Test\ndate: 2026-12-31T16:00:00+08:00\nsource: codex-capture\n---\n\nbody";
        assert_eq!(frontmatter_field(head, "source").as_deref(), Some("codex-capture"));
        assert_eq!(frontmatter_field(head, "missing"), None);
        assert_eq!(frontmatter_field("# no frontmatter", "source"), None);
    }

    #[test]
    fn classifies_conversation_tools() {
        let codex_head = "---\nsource: codex-capture\n---\n";
        let claude_head = "---\nsource: claude-code-capture\n---\n";
        assert_eq!(
            conversation_tool("conversations/2026-11/11-05-chat.md", &codex_head),
            "codex"
        );
        assert_eq!(
            conversation_tool("conversations/2026-11/11-05-chat.md", &claude_head),
            "claude"
        );
        assert_eq!(
            conversation_tool("conversations/codex/2026-11/chat.md", ""),
            "codex"
        );
        assert_eq!(
            conversation_tool("conversations/2026-11/legacy.md", "# legacy"),
            "other"
        );
    }

    #[test]
    fn maps_recent_activity_paths_and_sources() {
        assert_eq!(recent_kind_for_path("clips/2026-12-31/a.md"), "clip");
        assert_eq!(recent_kind_for_path("notes/manual/a.md"), "note");
        assert_eq!(recent_kind_for_path("notes/scratch/a.md"), "note");
        assert_eq!(recent_kind_for_path("plans/cursor/a.md"), "plan");
        assert_eq!(recent_kind_for_path("conversations/2026-11/a.md"), "conversation");

        let image_clip = "---\nsource: clipboard-image\n---\n";
        let text_clip = "---\nsource: clipboard\n---\n";
        assert_eq!(recent_source_for("clips/2026-12-31/a-screenshot.md", image_clip), "Clipboard image");
        assert_eq!(recent_source_for("clips/2026-12-31/a.md", text_clip), "Clipboard");
        assert_eq!(recent_source_for("plans/cursor/a.md", ""), "Cursor Plan");
        assert_eq!(recent_source_for("plans/claude/a.md", ""), "Claude Plan");
        assert_eq!(recent_source_for("notes/manual/a.md", ""), "Manual");
        assert_eq!(recent_source_for("notes/scratch/a.md", ""), "Scratch");
    }

    #[test]
    #[ignore = "reads the developer's local ~/.gitmemo library"]
    fn dumps_local_overview() {
        let overview = get_overview_sync().expect("local overview");
        println!("{}", serde_json::to_string_pretty(&overview).unwrap());
        assert!(overview.stats.total_items > 0);
    }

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

    #[test]
    fn formats_local_time_labels() {
        let now = Local.with_ymd_and_hms(2026, 12, 31, 18, 0, 0).single().unwrap();
        let today = Local.with_ymd_and_hms(2026, 12, 31, 16, 56, 0).single().unwrap();
        let yesterday = Local.with_ymd_and_hms(2026, 12, 30, 22, 10, 0).single().unwrap();
        let older = Local.with_ymd_and_hms(2026, 12, 29, 15, 2, 0).single().unwrap();
        assert_eq!(local_time_label(today.timestamp_millis(), &now), "Today 16:56");
        assert_eq!(local_time_label(yesterday.timestamp_millis(), &now), "Yesterday 22:10");
        assert_eq!(local_time_label(older.timestamp_millis(), &now), "29 Dec 15:02");
        assert_eq!(local_time_label(0, &now), "");
    }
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
