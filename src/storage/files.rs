use anyhow::Result;
use chrono::Local;
use std::path::{Path, PathBuf};

fn local_timestamp(now: &chrono::DateTime<Local>) -> String {
    now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

fn looks_like_yaml_frontmatter(content: &str) -> bool {
    let meaningful_lines: Vec<&str> = content
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .collect();

    meaningful_lines.is_empty()
        || meaningful_lines.iter().any(|line| {
            let Some((key, _)) = line.split_once(':') else {
                return false;
            };
            !key.is_empty()
                && key
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
        })
}

fn strip_leading_yaml_frontmatter(content: &str) -> Option<&str> {
    if !content.starts_with("---") {
        return None;
    }

    let rest = &content[3..];
    let rest = rest.strip_prefix('\r').unwrap_or(rest);
    let rest = rest.strip_prefix('\n')?;
    let end = rest.find("\n---")?;
    let frontmatter = &rest[..end];
    if !looks_like_yaml_frontmatter(frontmatter) {
        return None;
    }

    let body = &rest[end + 4..];
    Some(
        body.strip_prefix("\r\n")
            .or_else(|| body.strip_prefix('\n'))
            .unwrap_or(body),
    )
}

fn normalize_heading_text(text: &str) -> String {
    text.trim()
        .trim_end_matches('#')
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn strip_duplicate_leading_h1<'a>(title: &str, content: &'a str) -> Option<&'a str> {
    let line_end = content.find('\n').unwrap_or(content.len());
    let first_line = content[..line_end].trim_end_matches('\r');
    let heading = first_line.strip_prefix('#')?;

    if heading.starts_with('#') {
        return None;
    }

    if normalize_heading_text(heading) != normalize_heading_text(title) {
        return None;
    }

    Some(if line_end < content.len() {
        &content[line_end + 1..]
    } else {
        ""
    })
}

fn normalize_manual_content(title: &str, content: &str) -> String {
    let mut body = content
        .strip_prefix('\u{feff}')
        .unwrap_or(content)
        .trim_start();
    let mut changed = false;

    if let Some(stripped) = strip_leading_yaml_frontmatter(body) {
        body = stripped.trim_start();
        changed = true;
    }

    if let Some(stripped) = strip_duplicate_leading_h1(title, body) {
        body = stripped.trim_start();
        changed = true;
    }

    if changed {
        body.to_string()
    } else {
        content.to_string()
    }
}

/// Get the sync directory path
pub fn sync_dir() -> PathBuf {
    dirs::home_dir()
        .expect("Cannot find home directory")
        .join(".gitmemo")
}

/// Per-device application state directory (index, thumbnails, logs, settings, config).
///
/// `GITMEMO_STATE_DIR` overrides the location (useful for tests/packaging).
pub fn app_state_dir() -> Option<PathBuf> {
    if let Ok(dir) = std::env::var("GITMEMO_STATE_DIR") {
        let dir = dir.trim();
        if !dir.is_empty() {
            return Some(PathBuf::from(dir));
        }
    }
    dirs::data_local_dir()
        .or_else(dirs::data_dir)
        .map(|dir| dir.join("GitMemo"))
}

/// Device-local state directory for a content repository at `base`.
///
/// The canonical `~/.gitmemo` repository stores state in the OS app-data dir
/// (1.5 layout). Custom/test repository paths keep the legacy `<base>/.metadata`
/// layout so existing tooling and tests stay self-contained.
pub fn metadata_dir(base: &Path) -> PathBuf {
    let target = metadata_dir_target(base);
    if base == sync_dir() && app_state_dir().is_some() {
        migrate_legacy_metadata(base, &target);
    }
    target
}

/// State directory path without performing legacy migration (safe for dry-run / doctor).
pub fn metadata_dir_target(base: &Path) -> PathBuf {
    if base == sync_dir() {
        if let Some(target) = app_state_dir() {
            return target;
        }
    }
    base.join(".metadata")
}

/// State directory for the canonical repository.
pub fn state_dir() -> PathBuf {
    metadata_dir(&sync_dir())
}

fn migrate_legacy_metadata(base: &Path, target: &Path) {
    let legacy = base.join(".metadata");
    if !legacy.is_dir() {
        return;
    }
    let legacy_config = legacy.join("config.toml");
    if legacy_config.exists() {
        let backups = base.join(".backups");
        if std::fs::create_dir_all(&backups).is_ok() {
            let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
            let backup = backups.join(format!("config.toml.pre-1.5-{stamp}.bak"));
            if !backup.exists() {
                let _ = std::fs::copy(&legacy_config, backup);
            }
        }
    }
    if !target.exists() {
        if let Some(parent) = target.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if std::fs::rename(&legacy, target).is_ok() {
            return;
        }
        if copy_dir_all(&legacy, target).is_ok() {
            let _ = std::fs::remove_dir_all(&legacy);
        }
        return;
    }
    // Target already exists (e.g. partially initialized): copy only missing files.
    copy_missing_entries(&legacy, target);
}

fn copy_dir_all(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        let dest = dst.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_all(&entry.path(), &dest)?;
        } else if file_type.is_file() {
            std::fs::copy(entry.path(), dest)?;
        }
    }
    Ok(())
}

fn copy_missing_entries(src: &Path, dst: &Path) {
    let Ok(entries) = std::fs::read_dir(src) else {
        return;
    };
    for entry in entries.flatten() {
        let dest = dst.join(entry.file_name());
        if dest.exists() {
            continue;
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_dir() {
            let _ = copy_dir_all(&entry.path(), &dest);
        } else if file_type.is_file() {
            let _ = std::fs::copy(entry.path(), dest);
        }
    }
}

/// Create the directory structure for the sync repo
pub fn create_directory_structure(base: &Path) -> Result<()> {
    let dirs = [
        "conversations",
        "favorites/items",
        "notes/manual",
        "notes/scratch",
    ];

    for dir in &dirs {
        std::fs::create_dir_all(base.join(dir))?;
    }
    std::fs::create_dir_all(metadata_dir(base))?;

    // Create .gitignore
    std::fs::write(base.join(".gitignore"), ".metadata/\n.ssh/\n.backups/\n")?;

    Ok(())
}

/// Write a markdown file and return its path
pub fn write_note(base: &Path, rel_path: &str, content: &str) -> Result<PathBuf> {
    let full_path = base.join(rel_path);
    if let Some(parent) = full_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&full_path, content)?;
    Ok(full_path)
}

pub fn refresh_updated_frontmatter(content: &str, now: &chrono::DateTime<Local>) -> String {
    let updated_line = format!("updated: {}", local_timestamp(now));

    if !content.starts_with("---") {
        return content.to_string();
    }

    let Some(rest) = content.strip_prefix("---") else {
        return content.to_string();
    };
    let rest = rest.strip_prefix('\r').unwrap_or(rest);
    let Some(rest) = rest.strip_prefix('\n') else {
        return content.to_string();
    };
    let Some(end) = rest.find("\n---") else {
        return content.to_string();
    };

    let frontmatter = &rest[..end];
    let body = &rest[end + 4..];
    let mut lines = Vec::new();
    let mut replaced = false;

    for line in frontmatter.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("updated:") {
            let indent_len = line.len() - trimmed.len();
            let indent = &line[..indent_len];
            lines.push(format!("{}{}", indent, updated_line));
            replaced = true;
        } else {
            lines.push(line.to_string());
        }
    }

    if !replaced {
        lines.push(updated_line);
    }

    format!("---\n{}\n---{}", lines.join("\n"), body)
}

pub fn normalize_date_only_frontmatter(content: &str, now: &chrono::DateTime<Local>) -> String {
    if !content.starts_with("---") {
        return content.to_string();
    }

    let Some(rest) = content.strip_prefix("---") else {
        return content.to_string();
    };
    let rest = rest.strip_prefix('\r').unwrap_or(rest);
    let Some(rest) = rest.strip_prefix('\n') else {
        return content.to_string();
    };
    let Some(end) = rest.find("\n---") else {
        return content.to_string();
    };

    let frontmatter = &rest[..end];
    let body = &rest[end + 4..];
    let current_date = now.format("%Y-%m-%d").to_string();
    let full_timestamp = local_timestamp(now);
    let activity_key = ["updated:", "date:", "created:"].into_iter().find(|key| {
        frontmatter
            .lines()
            .any(|line| line.trim_start().starts_with(key))
    });
    let mut changed = false;
    let lines: Vec<String> = frontmatter
        .lines()
        .map(|line| {
            let trimmed = line.trim_start();
            if activity_key.is_some_and(|key| trimmed.starts_with(key)) {
                let Some((key, value)) = trimmed.split_once(':') else {
                    return line.to_string();
                };
                let value = value.trim().trim_matches('"').trim_matches('\'');
                if value == current_date {
                    let indent_len = line.len() - trimmed.len();
                    changed = true;
                    return format!("{}{}: {}", &line[..indent_len], key, full_timestamp);
                }
            }
            line.to_string()
        })
        .collect();

    if changed {
        format!("---\n{}\n---{}", lines.join("\n"), body)
    } else {
        content.to_string()
    }
}

pub fn normalize_repo_date_only_frontmatter(base: &Path) -> Result<u32> {
    let mut changed = 0u32;
    let now = Local::now();
    let today = now.date_naive();
    for subdir in ["conversations", "notes", "clips", "plans", "imports"] {
        let root = base.join(subdir);
        if !root.exists() {
            continue;
        }
        for entry in walkdir::WalkDir::new(&root)
            .into_iter()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_type().is_file())
            .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "md"))
        {
            // Only today's frontmatter can contain a date-only "today" value;
            // skipping older files avoids reading the entire 10k+ document
            // library on every commit.
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let Ok(modified) = meta.modified() else {
                continue;
            };
            let modified_local: chrono::DateTime<Local> = modified.into();
            if modified_local.date_naive() != today {
                continue;
            }
            let path = entry.path();
            let content = std::fs::read_to_string(path)?;
            let normalized = normalize_date_only_frontmatter(&content, &now);
            if normalized != content {
                std::fs::write(path, normalized)?;
                changed += 1;
            }
        }
    }
    Ok(changed)
}

/// Create a scratch note, returns relative path
pub fn create_scratch(base: &Path, content: &str) -> Result<String> {
    let now = Local::now();
    let date_str = now.format("%Y-%m-%d").to_string();

    // Find next sequence number
    let scratch_dir = base.join("notes/scratch");
    std::fs::create_dir_all(&scratch_dir)?;
    let mut seq = 1u32;
    loop {
        let candidate = scratch_dir.join(format!("{}-{:03}.md", date_str, seq));
        if !candidate.exists() {
            break;
        }
        seq += 1;
    }

    let filename = format!("{}-{:03}.md", date_str, seq);
    let rel_path = format!("notes/scratch/{}", filename);

    let md = format!("---\ndate: {}\n---\n\n{}\n", local_timestamp(&now), content);

    write_note(base, &rel_path, &md)?;
    Ok(rel_path)
}

/// Create or append to a manual
pub fn write_manual(base: &Path, title: &str, content: &str, append: bool) -> Result<String> {
    // Sanitize title for filename
    let safe_title: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let safe_title = safe_title.trim().replace(' ', "-");

    let rel_path = format!("notes/manual/{}.md", safe_title);
    let full_path = base.join(&rel_path);

    std::fs::create_dir_all(full_path.parent().unwrap())?;
    let now = Local::now();

    if append && full_path.exists() {
        let existing = std::fs::read_to_string(&full_path)?;
        let mut updated = refresh_updated_frontmatter(&existing, &now);
        updated.push_str(&format!("\n\n{}\n", content));
        std::fs::write(&full_path, updated)?;
    } else {
        let now = Local::now();
        let content = normalize_manual_content(title, content);
        let md = format!(
            "---\ntitle: {}\ncreated: {}\nupdated: {}\n---\n\n# {}\n\n{}\n",
            title,
            local_timestamp(&now),
            local_timestamp(&now),
            title,
            content
        );
        std::fs::write(&full_path, md)?;
    }

    Ok(rel_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_create_directory_structure() {
        let tmp = tempfile::tempdir().unwrap();
        create_directory_structure(tmp.path()).unwrap();

        assert!(tmp.path().join("conversations").is_dir());
        assert!(tmp.path().join("notes/manual").is_dir());
        assert!(tmp.path().join("notes/scratch").is_dir());
        assert!(tmp.path().join(".metadata").is_dir());
        assert!(tmp.path().join(".gitignore").exists());
    }

    #[test]
    fn test_refresh_updated_frontmatter_replaces_existing() {
        let now = Local::now();
        let content = "---\ntitle: A\nupdated: 2025-01-01T00:00:00+08:00\n---\n\nBody\n";
        let updated = refresh_updated_frontmatter(content, &now);
        assert!(updated.contains("updated:"));
        assert!(!updated.contains("updated: 2025-01-01T00:00:00+08:00"));
        assert!(updated.contains("Body"));
    }

    #[test]
    fn test_refresh_updated_frontmatter_inserts_missing() {
        let now = Local::now();
        let content = "---\ndate: 2025-04-13\n---\n\nBody\n";
        let updated = refresh_updated_frontmatter(content, &now);
        assert!(updated.contains("date: 2025-04-13"));
        assert!(updated.contains("updated:"));
    }

    #[test]
    fn test_normalize_date_only_frontmatter_replaces_current_date() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-05-24T20:33:22+08:00")
            .unwrap()
            .with_timezone(&Local);
        let expected = now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false);
        let content = "---\ntitle: 深夜代码\ndate: 2026-05-24\n---\n\nBody\n";
        let normalized = normalize_date_only_frontmatter(content, &now);
        assert!(normalized.contains(&format!("date: {expected}")));
    }

    #[test]
    fn test_normalize_date_only_frontmatter_keeps_historical_date() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-05-24T20:33:22+08:00")
            .unwrap()
            .with_timezone(&Local);
        let content = "---\ndate: 2026-05-20\n---\n\nBody\n";
        let normalized = normalize_date_only_frontmatter(content, &now);
        assert_eq!(normalized, content);
    }

    #[test]
    fn test_normalize_date_only_frontmatter_keeps_date_when_updated_exists() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-05-24T20:33:22+08:00")
            .unwrap()
            .with_timezone(&Local);
        let content = "---\ndate: 2026-05-24\nupdated: 2026-05-24T18:00:00+08:00\n---\n\nBody\n";
        let normalized = normalize_date_only_frontmatter(content, &now);
        assert_eq!(normalized, content);
    }

    #[test]
    fn test_normalize_date_only_frontmatter_replaces_updated_activity() {
        let now = chrono::DateTime::parse_from_rfc3339("2026-05-24T20:33:22+08:00")
            .unwrap()
            .with_timezone(&Local);
        let expected = now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false);
        let content = "---\ndate: 2026-05-20\nupdated: 2026-05-24\n---\n\nBody\n";
        let normalized = normalize_date_only_frontmatter(content, &now);
        assert!(normalized.contains(&format!("updated: {expected}")));
        assert!(normalized.contains("date: 2026-05-20"));
    }

    #[test]
    fn test_normalize_repo_skips_old_files_and_normalizes_today() {
        let tmp = tempfile::tempdir().unwrap();
        let clips = tmp.path().join("clips");
        std::fs::create_dir_all(&clips).unwrap();
        let today = Local::now().format("%Y-%m-%d").to_string();
        let old_path = clips.join("old.md");
        let old_content = format!("---\ndate: {today}\n---\n\nOld body\n");
        std::fs::write(&old_path, &old_content).unwrap();
        let file = std::fs::File::options().write(true).open(&old_path).unwrap();
        let two_days_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(2 * 24 * 3600);
        file.set_modified(two_days_ago).unwrap();
        drop(file);
        let new_path = clips.join("new.md");
        let new_content = format!("---\ndate: {today}\n---\n\nNew body\n");
        std::fs::write(&new_path, &new_content).unwrap();

        let changed = normalize_repo_date_only_frontmatter(tmp.path()).unwrap();
        assert_eq!(changed, 1);
        assert_eq!(std::fs::read_to_string(&old_path).unwrap(), old_content);
        assert_ne!(std::fs::read_to_string(&new_path).unwrap(), new_content);
    }

    #[test]
    fn test_write_note() {
        let tmp = tempfile::tempdir().unwrap();
        let path = write_note(tmp.path(), "notes/test.md", "# Hello\n\nWorld").unwrap();
        assert!(path.exists());
        let content = std::fs::read_to_string(path).unwrap();
        assert!(content.contains("# Hello"));
    }

    #[test]
    fn test_create_scratch() {
        let tmp = tempfile::tempdir().unwrap();
        let rel = create_scratch(tmp.path(), "Quick note").unwrap();
        assert!(rel.starts_with("notes/scratch/"));
        assert!(rel.ends_with("-001.md"));

        let content = std::fs::read_to_string(tmp.path().join(&rel)).unwrap();
        assert!(content.contains("Quick note"));
        assert!(content.contains("date:"));
    }

    #[test]
    fn test_create_scratch_sequential() {
        let tmp = tempfile::tempdir().unwrap();
        let r1 = create_scratch(tmp.path(), "First").unwrap();
        let r2 = create_scratch(tmp.path(), "Second").unwrap();
        assert!(r1.ends_with("-001.md"));
        assert!(r2.ends_with("-002.md"));
    }

    #[test]
    fn test_write_manual_new() {
        let tmp = tempfile::tempdir().unwrap();
        let rel = write_manual(tmp.path(), "My Guide", "Guide content here", false).unwrap();
        assert_eq!(rel, "notes/manual/My-Guide.md");

        let content = std::fs::read_to_string(tmp.path().join(&rel)).unwrap();
        assert!(content.contains("title: My Guide"));
        assert!(content.contains("# My Guide"));
        assert!(content.contains("Guide content here"));
    }

    #[test]
    fn test_write_manual_dedupes_duplicate_body_title() {
        let tmp = tempfile::tempdir().unwrap();
        let rel = write_manual(
            tmp.path(),
            "My Guide",
            "# My Guide\n\nGuide content here",
            false,
        )
        .unwrap();

        let content = std::fs::read_to_string(tmp.path().join(&rel)).unwrap();
        assert_eq!(content.matches("# My Guide").count(), 1);
        assert!(content.contains("Guide content here"));
    }

    #[test]
    fn test_write_manual_strips_body_frontmatter_before_deduping_title() {
        let tmp = tempfile::tempdir().unwrap();
        let rel = write_manual(
            tmp.path(),
            "My Guide",
            "---\ntitle: My Guide\ndate: 2026-06-02T12:00:00+08:00\n---\n\n# My Guide\n\nGuide content here",
            false,
        )
        .unwrap();

        let content = std::fs::read_to_string(tmp.path().join(&rel)).unwrap();
        assert_eq!(content.matches("title: My Guide").count(), 1);
        assert_eq!(content.matches("# My Guide").count(), 1);
        assert!(!content.contains("date: 2026-06-02T12:00:00+08:00"));
        assert!(content.contains("Guide content here"));
    }

    #[test]
    fn test_write_manual_append() {
        let tmp = tempfile::tempdir().unwrap();
        write_manual(tmp.path(), "Log", "Entry 1", false).unwrap();
        let rel = write_manual(tmp.path(), "Log", "Entry 2", true).unwrap();

        let content = std::fs::read_to_string(tmp.path().join(&rel)).unwrap();
        assert!(content.contains("Entry 1"));
        assert!(content.contains("Entry 2"));
        assert_eq!(content.matches("updated:").count(), 1);
    }

    #[test]
    fn test_write_manual_sanitizes_title() {
        let tmp = tempfile::tempdir().unwrap();
        let rel = write_manual(tmp.path(), "My/Bad:Title", "content", false).unwrap();
        assert_eq!(rel, "notes/manual/My_Bad_Title.md");
    }
}
