//! Local editor workspace roots: Claude / Cursor / Codex config folders plus a
//! local anonymous drafts folder under `<state_dir>/editor-anonymous`.

use crate::state::{
    require_home_dir, resolve_state_dir, reveal_in_file_manager, run_blocking,
};
use crate::overview::resolve_sync_dir;
use serde::Serialize;
use std::path::{Component, Path, PathBuf};

const MAX_VIEW_BYTES: u64 = 8 * 1024 * 1024;
const EDITOR_ROOTS: [(&str, &str); 4] = [
    ("claude", "Claude"),
    ("cursor", "Cursor"),
    ("codex", "Codex"),
    ("anonymous", "Anonymous"),
];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EditorRootInfo {
    pub id: String,
    pub label: String,
    pub path: String,
    pub exists: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EditorDirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EditorFileContent {
    pub root: String,
    pub rel: String,
    pub abs_path: String,
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub binary: Option<bool>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EditorWriteResult {
    pub success: bool,
    pub root: String,
    pub rel: String,
    pub abs_path: String,
    pub message: String,
}

fn anonymous_dir(state_dir: &Path) -> PathBuf {
    state_dir.join("editor-anonymous")
}

fn root_dir_at(root: &str, home: &Path, state_dir: &Path) -> Result<PathBuf, String> {
    match root.trim() {
        "claude" | "cursor" | "codex" => {
            let name = format!(".{}", root.trim());
            let path = home.join(name);
            if !path.is_dir() {
                return Err(format!("Directory does not exist: {}", path.display()));
            }
            path.canonicalize()
                .map_err(|e| format!("{}: {e}", path.display()))
        }
        "anonymous" => {
            let path = anonymous_dir(state_dir);
            std::fs::create_dir_all(&path)
                .map_err(|e| format!("{}: {e}", path.display()))?;
            path.canonicalize()
                .map_err(|e| format!("{}: {e}", path.display()))
        }
        _ => Err("root must be \"claude\", \"cursor\", \"codex\", or \"anonymous\"".into()),
    }
}

pub(crate) fn get_editor_roots_at(
    home: &Path,
    state_dir: &Path,
) -> Result<Vec<EditorRootInfo>, String> {
    let anonymous = anonymous_dir(state_dir);
    std::fs::create_dir_all(&anonymous).map_err(|e| format!("{}: {e}", anonymous.display()))?;

    let mut roots = Vec::with_capacity(EDITOR_ROOTS.len());
    for (id, label) in EDITOR_ROOTS {
        let path = match id {
            "anonymous" => anonymous.clone(),
            _ => home.join(format!(".{id}")),
        };
        let exists = path.is_dir();
        roots.push(EditorRootInfo {
            id: id.to_string(),
            label: label.to_string(),
            path: path.to_string_lossy().to_string(),
            exists,
        });
    }
    Ok(roots)
}

fn normalize_rel(rel: &str) -> Result<String, String> {
    let trimmed = rel.trim().replace('\\', "/");
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.contains('\0') || trimmed.starts_with('/') || Path::new(&trimmed).is_absolute() {
        return Err("Invalid path".into());
    }
    // Reject Windows drive prefixes even when running on Unix.
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err("Invalid path".into());
    }
    let mut parts = Vec::new();
    for component in Path::new(&trimmed).components() {
        match component {
            Component::Normal(seg) => {
                let seg = seg.to_string_lossy();
                if seg.is_empty() || seg == "." {
                    return Err("Invalid path".into());
                }
                parts.push(seg.into_owned());
            }
            _ => return Err("Invalid path".into()),
        }
    }
    Ok(parts.join("/"))
}

fn resolve_existing_under_root(root: &Path, rel: &str) -> Result<(String, PathBuf), String> {
    let normalized = normalize_rel(rel)?;
    let joined = if normalized.is_empty() {
        root.to_path_buf()
    } else {
        root.join(&normalized)
    };
    let canonical = joined
        .canonicalize()
        .map_err(|e| format!("{}: {e}", joined.display()))?;
    if !canonical.starts_with(root) {
        return Err("Path escapes editor root".into());
    }
    Ok((normalized, canonical))
}

fn ensure_dir_under_root(root: &Path, parent_rel: &str) -> Result<PathBuf, String> {
    if parent_rel.is_empty() {
        return Ok(root.to_path_buf());
    }
    let mut current = root.to_path_buf();
    for component in Path::new(parent_rel).components() {
        let Component::Normal(segment) = component else {
            return Err("Invalid path".into());
        };
        let next = current.join(segment);
        match std::fs::symlink_metadata(&next) {
            Ok(_) => {
                let canonical = next
                    .canonicalize()
                    .map_err(|e| format!("{}: {e}", next.display()))?;
                if !canonical.starts_with(root) {
                    return Err("Path escapes editor root".into());
                }
                if !canonical.is_dir() {
                    return Err(format!("Not a directory: {}", canonical.display()));
                }
                current = canonical;
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                std::fs::create_dir(&next)
                    .map_err(|e| format!("{}: {e}", next.display()))?;
                let canonical = next
                    .canonicalize()
                    .map_err(|e| format!("{}: {e}", next.display()))?;
                if !canonical.starts_with(root) {
                    return Err("Path escapes editor root".into());
                }
                current = canonical;
            }
            Err(error) => return Err(format!("{}: {error}", next.display())),
        }
    }
    Ok(current)
}

fn resolve_target_under_root(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let normalized = normalize_rel(rel)?;
    if normalized.is_empty() {
        return Err("Invalid path".into());
    }
    let rel_path = Path::new(&normalized);
    let file_name = rel_path
        .file_name()
        .ok_or_else(|| "Invalid path".to_string())?;
    let parent = rel_path.parent().unwrap_or_else(|| Path::new(""));
    let parent_rel = parent.to_string_lossy().replace('\\', "/");
    let parent_abs = ensure_dir_under_root(root, &parent_rel)?;
    let target = parent_abs.join(file_name);
    if std::fs::symlink_metadata(&target).is_ok() {
        let canonical = target
            .canonicalize()
            .map_err(|e| format!("{}: {e}", target.display()))?;
        if !canonical.starts_with(root) {
            return Err("Path escapes editor root".into());
        }
        return Ok(canonical);
    }
    Ok(target)
}

fn relative_from_base(base: &Path, abs: &Path) -> String {
    abs.strip_prefix(base)
        .unwrap_or(abs)
        .to_string_lossy()
        .replace('\\', "/")
}

fn write_result(root: &str, base: &Path, abs: &Path, message: &str) -> EditorWriteResult {
    EditorWriteResult {
        success: true,
        root: root.trim().to_string(),
        rel: relative_from_base(base, abs),
        abs_path: abs.to_string_lossy().to_string(),
        message: message.to_string(),
    }
}

pub(crate) fn list_editor_directory_at(
    home: &Path,
    state_dir: &Path,
    root: &str,
    rel: &str,
) -> Result<Vec<EditorDirEntry>, String> {
    let base = root_dir_at(root, home, state_dir)?;
    let (normalized, target) = resolve_existing_under_root(&base, rel)?;
    if !target.is_dir() {
        return Err("Not a directory".into());
    }

    let mut out = Vec::new();
    for entry in std::fs::read_dir(&target).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let path = entry.path();
        let is_dir = path.is_dir();
        let rel_path = if normalized.is_empty() {
            name.clone()
        } else {
            format!("{}/{}", normalized.trim_end_matches('/'), name)
        };
        let metadata = path.metadata().ok();
        let size_bytes = if is_dir {
            None
        } else {
            metadata.as_ref().map(|meta| meta.len())
        };
        let modified_at = metadata
            .as_ref()
            .and_then(|meta| meta.modified().ok())
            .map(crate::state::system_time_rfc3339);
        out.push(EditorDirEntry {
            name,
            path: rel_path,
            is_dir,
            size_bytes,
            modified_at,
        });
    }

    out.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    Ok(out)
}

pub(crate) fn read_editor_file_at(
    home: &Path,
    state_dir: &Path,
    root: &str,
    rel: &str,
) -> Result<EditorFileContent, String> {
    let base = root_dir_at(root, home, state_dir)?;
    let (normalized, path) = resolve_existing_under_root(&base, rel)?;
    if !path.is_file() {
        return Err("Not a file".into());
    }
    let meta = path.metadata().map_err(|e| e.to_string())?;
    if meta.len() > MAX_VIEW_BYTES {
        return Err(format!(
            "File too large to preview ({} bytes; max {} MB). Open in an external editor.",
            meta.len(),
            MAX_VIEW_BYTES / 1024 / 1024
        ));
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    let is_binary = bytes.iter().take(8192).any(|byte| *byte == 0);
    let (content, binary) = if is_binary {
        (String::new(), Some(true))
    } else {
        (String::from_utf8_lossy(&bytes).into_owned(), None)
    };
    Ok(EditorFileContent {
        root: root.trim().to_string(),
        rel: if normalized.is_empty() {
            relative_from_base(&base, &path)
        } else {
            normalized
        },
        abs_path: path.to_string_lossy().to_string(),
        content,
        binary,
    })
}

pub(crate) fn save_editor_file_at(
    home: &Path,
    state_dir: &Path,
    root: &str,
    rel: &str,
    content: &str,
) -> Result<EditorWriteResult, String> {
    let base = root_dir_at(root, home, state_dir)?;
    let path = resolve_target_under_root(&base, rel)?;
    if path.is_dir() {
        return Err("Path is a directory".into());
    }
    std::fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(write_result(root, &base, &path, "File saved"))
}

fn next_untitled_path(base: &Path) -> Result<PathBuf, String> {
    for index in 0..10_000 {
        let name = if index == 0 {
            "untitled.md".to_string()
        } else {
            format!("untitled-{}.md", index + 1)
        };
        let path = base.join(&name);
        if !path.exists() {
            return Ok(path);
        }
    }
    Err("Unable to allocate anonymous file name".into())
}

pub(crate) fn create_editor_file_at(
    home: &Path,
    state_dir: &Path,
    root: &str,
    rel: &str,
    content: Option<&str>,
) -> Result<EditorWriteResult, String> {
    let base = root_dir_at(root, home, state_dir)?;
    let normalized = normalize_rel(rel)?;
    let path = if normalized.is_empty() {
        if root.trim() == "anonymous" {
            next_untitled_path(&base)?
        } else {
            return Err("Invalid path".into());
        }
    } else {
        let path = resolve_target_under_root(&base, &normalized)?;
        if path.exists() {
            return Err("File already exists".into());
        }
        path
    };
    std::fs::write(&path, content.unwrap_or_default()).map_err(|e| e.to_string())?;
    Ok(write_result(root, &base, &path, "File created"))
}

pub(crate) fn create_editor_directory_at(
    home: &Path,
    state_dir: &Path,
    root: &str,
    rel: &str,
) -> Result<EditorWriteResult, String> {
    let base = root_dir_at(root, home, state_dir)?;
    let path = resolve_target_under_root(&base, rel)?;
    if path.exists() {
        return Err("Directory already exists".into());
    }
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let canonical = path
        .canonicalize()
        .map_err(|e| format!("{}: {e}", path.display()))?;
    if !canonical.starts_with(&base) {
        return Err("Path escapes editor root".into());
    }
    Ok(write_result(root, &base, &canonical, "Directory created"))
}

pub(crate) fn delete_editor_file_at(
    home: &Path,
    state_dir: &Path,
    root: &str,
    rel: &str,
) -> Result<EditorWriteResult, String> {
    let base = root_dir_at(root, home, state_dir)?;
    let (_, path) = resolve_existing_under_root(&base, rel)?;
    if !path.is_file() {
        return Err("Not a file".into());
    }
    std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    Ok(write_result(root, &base, &path, "File deleted"))
}

pub(crate) fn resolve_editor_file_abs_at(
    home: &Path,
    state_dir: &Path,
    root: &str,
    rel: &str,
) -> Result<String, String> {
    let base = root_dir_at(root, home, state_dir)?;
    let (_, path) = resolve_existing_under_root(&base, rel)?;
    if !path.is_file() {
        return Err("Not a file".into());
    }
    Ok(path.to_string_lossy().to_string())
}

pub(crate) fn reveal_editor_file_at(
    home: &Path,
    state_dir: &Path,
    root: &str,
    rel: &str,
) -> Result<(), String> {
    let base = root_dir_at(root, home, state_dir)?;
    let (_, path) = resolve_existing_under_root(&base, rel)?;
    if !path.is_file() {
        return Err("Not a file".into());
    }
    reveal_in_file_manager(&path)
}

#[tauri::command]
pub async fn get_editor_roots() -> Result<Vec<EditorRootInfo>, String> {
    run_blocking(|| {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        get_editor_roots_at(&home, &state_dir)
    })
    .await
}

#[tauri::command]
pub async fn list_editor_directory(root: String, rel: String) -> Result<Vec<EditorDirEntry>, String> {
    run_blocking(move || {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        list_editor_directory_at(&home, &state_dir, &root, &rel)
    })
    .await
}

#[tauri::command]
pub async fn read_editor_file(root: String, rel: String) -> Result<EditorFileContent, String> {
    run_blocking(move || {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        read_editor_file_at(&home, &state_dir, &root, &rel)
    })
    .await
}

#[tauri::command]
pub async fn save_editor_file(
    root: String,
    rel: String,
    content: String,
) -> Result<EditorWriteResult, String> {
    run_blocking(move || {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        save_editor_file_at(&home, &state_dir, &root, &rel, &content)
    })
    .await
}

#[tauri::command]
pub async fn create_editor_file(
    root: String,
    rel: String,
    content: Option<String>,
) -> Result<EditorWriteResult, String> {
    run_blocking(move || {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        create_editor_file_at(&home, &state_dir, &root, &rel, content.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn create_editor_directory(root: String, rel: String) -> Result<EditorWriteResult, String> {
    run_blocking(move || {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        create_editor_directory_at(&home, &state_dir, &root, &rel)
    })
    .await
}

#[tauri::command]
pub async fn delete_editor_file(root: String, rel: String) -> Result<EditorWriteResult, String> {
    run_blocking(move || {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        delete_editor_file_at(&home, &state_dir, &root, &rel)
    })
    .await
}

#[tauri::command]
pub async fn resolve_editor_file_abs(root: String, rel: String) -> Result<String, String> {
    run_blocking(move || {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        resolve_editor_file_abs_at(&home, &state_dir, &root, &rel)
    })
    .await
}

#[tauri::command]
pub async fn reveal_editor_file(root: String, rel: String) -> Result<(), String> {
    run_blocking(move || {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        reveal_editor_file_at(&home, &state_dir, &root, &rel)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().join("home");
        let state = tmp.path().join("state");
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::create_dir_all(home.join(".codex")).unwrap();
        (tmp, home, state)
    }

    #[test]
    fn roots_report_existence_and_anonymous_dir() {
        let (_tmp, home, state) = setup();
        let roots = get_editor_roots_at(&home, &state).unwrap();
        assert_eq!(
            roots.iter().map(|root| root.id.as_str()).collect::<Vec<_>>(),
            vec!["claude", "cursor", "codex", "anonymous"]
        );
        assert!(roots[0].exists);
        assert!(!roots[1].exists);
        assert!(roots[2].exists);
        assert!(roots[3].exists);
        assert!(anonymous_dir(&state).is_dir());
    }

    #[test]
    fn directory_and_file_crud_roundtrip() {
        let (_tmp, home, state) = setup();
        let dir = create_editor_directory_at(&home, &state, "claude", "notes/sub").unwrap();
        assert_eq!(dir.rel, "notes/sub");

        let created =
            create_editor_file_at(&home, &state, "claude", "notes/sub/a.md", Some("# A")).unwrap();
        assert_eq!(created.rel, "notes/sub/a.md");

        let listing = list_editor_directory_at(&home, &state, "claude", "notes/sub").unwrap();
        assert_eq!(listing.len(), 1);
        assert_eq!(listing[0].name, "a.md");
        assert_eq!(listing[0].path, "notes/sub/a.md");
        assert!(!listing[0].is_dir);
        assert_eq!(listing[0].size_bytes, Some(3));
        assert!(listing[0].modified_at.is_some());

        let read = read_editor_file_at(&home, &state, "claude", "notes/sub/a.md").unwrap();
        assert_eq!(read.content, "# A");
        assert!(read.binary.is_none());
        assert_eq!(read.rel, "notes/sub/a.md");
        assert!(read.abs_path.ends_with("notes/sub/a.md"));

        let saved =
            save_editor_file_at(&home, &state, "claude", "notes/sub/a.md", "# Updated").unwrap();
        assert!(saved.success);
        assert_eq!(
            std::fs::read_to_string(home.join(".claude/notes/sub/a.md")).unwrap(),
            "# Updated"
        );

        let abs = resolve_editor_file_abs_at(&home, &state, "claude", "notes/sub/a.md").unwrap();
        assert!(abs.ends_with("notes/sub/a.md"));

        let deleted = delete_editor_file_at(&home, &state, "claude", "notes/sub/a.md").unwrap();
        assert_eq!(deleted.message, "File deleted");
        assert!(!home.join(".claude/notes/sub/a.md").exists());
    }

    #[test]
    fn anonymous_root_allocates_untitled_files() {
        let (_tmp, home, state) = setup();
        let first = create_editor_file_at(&home, &state, "anonymous", "", Some("one")).unwrap();
        assert_eq!(first.rel, "untitled.md");
        let second = create_editor_file_at(&home, &state, "anonymous", "", None).unwrap();
        assert_eq!(second.rel, "untitled-2.md");
        let read = read_editor_file_at(&home, &state, "anonymous", "untitled.md").unwrap();
        assert_eq!(read.content, "one");
    }

    #[test]
    fn rejects_path_traversal_and_absolute_paths() {
        let (_tmp, home, state) = setup();
        for bad in ["../outside.md", "a/../../outside.md", "/etc/passwd", "C:\\\\windows"] {
            assert!(
                read_editor_file_at(&home, &state, "claude", bad).is_err(),
                "expected rejection for {bad}"
            );
            assert!(
                save_editor_file_at(&home, &state, "claude", bad, "x").is_err(),
                "expected rejection for {bad}"
            );
            assert!(
                create_editor_file_at(&home, &state, "claude", bad, None).is_err(),
                "expected rejection for {bad}"
            );
        }
        assert!(save_editor_file_at(&home, &state, "unknown", "a.md", "x").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_escape() {
        use std::os::unix::fs::symlink;
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().join("home");
        let state = tmp.path().join("state");
        let outside = tmp.path().join("outside.md");
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        std::fs::write(&outside, "secret").unwrap();
        symlink(&outside, home.join(".claude/link.md")).unwrap();

        assert!(read_editor_file_at(&home, &state, "claude", "link.md").is_err());
        assert!(save_editor_file_at(&home, &state, "claude", "link.md", "x").is_err());

        let outside_dir = tmp.path().join("outside-dir");
        std::fs::create_dir_all(&outside_dir).unwrap();
        symlink(&outside_dir, home.join(".claude/escape")).unwrap();
        assert!(create_editor_file_at(&home, &state, "claude", "escape/new.md", None).is_err());
        assert!(!outside_dir.join("new.md").exists());
    }

    #[test]
    fn read_marks_binary_files() {
        let (_tmp, home, state) = setup();
        std::fs::write(home.join(".claude/blob.bin"), [0u8, 1, 2, 3]).unwrap();
        let read = read_editor_file_at(&home, &state, "claude", "blob.bin").unwrap();
        assert_eq!(read.binary, Some(true));
        assert!(read.content.is_empty());
    }
}
