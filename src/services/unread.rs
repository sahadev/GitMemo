//! Local-only "new changes" tracking.
//!
//! A markdown file is unread when its on-disk signature (mtime + byte size)
//! differs from the signature recorded the last time the user read it. The
//! bookkeeping file lives in the per-device state dir (`unread-state.json`) and
//! never syncs between devices.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const STATE_VERSION: u32 = 1;
pub const UNREAD_STATE_FILE: &str = "unread-state.json";

/// Folders the UI is allowed to ask about.
pub const SUPPORTED_FOLDERS: [&str; 3] = ["notes", "conversations", "plans"];

static STATE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct FolderState {
    /// False until the first snapshot took the current files as already seen.
    #[serde(default)]
    initialized: bool,
    /// Relative path -> signature at the moment the file was last read.
    #[serde(default)]
    seen: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct UnreadState {
    #[serde(default = "default_version")]
    version: u32,
    #[serde(default)]
    folders: BTreeMap<String, FolderState>,
}

fn default_version() -> u32 {
    STATE_VERSION
}

impl Default for UnreadState {
    fn default() -> Self {
        Self {
            version: STATE_VERSION,
            folders: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnreadSnapshot {
    /// folder -> number of changed files the user has not opened yet.
    pub counts: BTreeMap<String, usize>,
    /// Relative paths (same shape as `ContentItem.path`) that are unread.
    pub unread_paths: Vec<String>,
}

struct ScannedFile {
    rel_path: String,
    signature: String,
}

pub fn state_file_path(state_dir: &Path) -> PathBuf {
    state_dir.join(UNREAD_STATE_FILE)
}

fn load_state(path: &Path) -> UnreadState {
    let raw = match std::fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(_) => return UnreadState::default(),
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn save_state(path: &Path, state: &UnreadState) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    let raw = serde_json::to_string_pretty(state).map_err(|err| err.to_string())?;
    std::fs::write(path, raw).map_err(|err| err.to_string())
}

fn signature_of(meta: &std::fs::Metadata) -> String {
    let millis = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|dur| dur.as_millis())
        .unwrap_or(0);
    format!("{millis}:{}", meta.len())
}

/// One top-level folder name, no separators, no traversal.
pub fn is_supported_folder(folder: &str) -> bool {
    SUPPORTED_FOLDERS.contains(&folder)
}

fn is_tracked_file(path: &Path) -> bool {
    if path.extension().and_then(|ext| ext.to_str()) != Some("md") {
        return false;
    }
    // Skip dot-entries such as `.metadata/` or editor swap files.
    path.file_name()
        .and_then(|name| name.to_str())
        .map(|name| !name.starts_with('.'))
        .unwrap_or(false)
}

fn scan_folder(dir: &Path, folder: &str) -> Vec<ScannedFile> {
    let target = dir.join(folder);
    if !target.exists() {
        return vec![];
    }

    let mut files_out = Vec::new();
    for entry in walkdir::WalkDir::new(&target)
        .into_iter()
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_file())
        .filter(|entry| is_tracked_file(entry.path()))
    {
        let rel_path = entry
            .path()
            .strip_prefix(dir)
            .unwrap_or(entry.path())
            .to_string_lossy()
            .replace('\\', "/");
        // Hidden segments are only checked on the relative path: the real sync
        // root is `~/.gitmemo`, which starts with a dot itself.
        if Path::new(&rel_path).components().any(|part| {
            part.as_os_str()
                .to_str()
                .map(|name| name.starts_with('.'))
                .unwrap_or(false)
        }) {
            continue;
        }
        let meta = match entry.path().metadata() {
            Ok(meta) => meta,
            Err(_) => continue,
        };
        files_out.push(ScannedFile {
            rel_path,
            signature: signature_of(&meta),
        });
    }
    files_out.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    files_out
}

/// Count unread files for one folder and refresh the pruned seen-set.
fn snapshot_folder(state: &mut UnreadState, dir: &Path, folder: &str) -> (usize, Vec<String>) {
    let scanned = scan_folder(dir, folder);
    let folder_state = state.folders.entry(folder.to_string()).or_default();

    // First run for this folder: treat what is already on disk as read so the
    // user is not greeted with a wall of dots on a fresh install.
    if !folder_state.initialized {
        folder_state.seen = scanned
            .into_iter()
            .map(|file| (file.rel_path, file.signature))
            .collect();
        folder_state.initialized = true;
        return (0, Vec::new());
    }

    let present: BTreeSet<&str> = scanned.iter().map(|file| file.rel_path.as_str()).collect();
    folder_state
        .seen
        .retain(|rel_path, _| present.contains(rel_path.as_str()));

    let mut unread_paths = Vec::new();
    for file in &scanned {
        let changed = folder_state
            .seen
            .get(&file.rel_path)
            .map(|seen| seen != &file.signature)
            .unwrap_or(true);
        if changed {
            unread_paths.push(file.rel_path.clone());
        }
    }
    (unread_paths.len(), unread_paths)
}

/// Scan the given folders and persist the refreshed unread state.
///
/// `changed_folder` narrows the scan to a single supported folder (used when a
/// caller already knows what changed). `folders` defaults to all supported
/// folders when empty.
pub fn snapshot(
    library_dir: &Path,
    state_dir: &Path,
    folders: &[String],
    changed_folder: Option<&str>,
) -> Result<UnreadSnapshot, String> {
    let path = state_file_path(state_dir);
    let _guard = STATE_LOCK.lock().map_err(|err| err.to_string())?;

    let mut state = load_state(&path);
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut unread_paths: Vec<String> = Vec::new();

    let targets: Vec<String> = match changed_folder {
        Some(folder) if is_supported_folder(folder) => vec![folder.to_string()],
        _ => {
            if folders.is_empty() {
                SUPPORTED_FOLDERS
                    .iter()
                    .map(|folder| folder.to_string())
                    .collect()
            } else {
                folders.to_vec()
            }
        }
    };

    for folder in targets {
        if !is_supported_folder(&folder) {
            continue;
        }
        let (count, paths) = snapshot_folder(&mut state, library_dir, &folder);
        counts.insert(folder, count);
        unread_paths.extend(paths);
    }
    unread_paths.sort();

    save_state(&path, &state)?;
    Ok(UnreadSnapshot {
        counts,
        unread_paths,
    })
}

/// Snapshot all supported folders and persist the refreshed state.
pub fn snapshot_all(library_dir: &Path, state_dir: &Path) -> Result<UnreadSnapshot, String> {
    snapshot(library_dir, state_dir, &[], None)
}

fn normalize_rel_path(input: &str) -> Result<String, String> {
    let trimmed = input.trim().replace('\\', "/");
    if trimmed.is_empty() {
        return Err("Invalid path".into());
    }
    if trimmed.starts_with('/') || Path::new(&trimmed).is_absolute() {
        return Err("Invalid path".into());
    }
    let mut parts = Vec::new();
    for component in Path::new(&trimmed).components() {
        match component {
            std::path::Component::Normal(seg) => {
                let seg = seg.to_string_lossy();
                if seg.is_empty() {
                    return Err("Invalid path".into());
                }
                parts.push(seg.into_owned());
            }
            _ => return Err("Invalid path".into()),
        }
    }
    if parts.is_empty() {
        return Err("Invalid path".into());
    }
    Ok(parts.join("/"))
}

/// Mark one relative path as read by recording its current signature.
pub fn mark_read(library_dir: &Path, state_dir: &Path, file_path: &str) -> Result<(), String> {
    let path = state_file_path(state_dir);
    let _guard = STATE_LOCK.lock().map_err(|err| err.to_string())?;

    let rel_path = normalize_rel_path(file_path)?;
    let folder = match rel_path.split('/').next() {
        Some(folder) if !folder.is_empty() => folder.to_string(),
        _ => return Ok(()),
    };

    let mut state = load_state(&path);
    let absolute = library_dir.join(&rel_path);
    let signature = absolute
        .metadata()
        .ok()
        .map(|meta| signature_of(&meta));

    let folder_state = state.folders.entry(folder).or_default();
    match signature {
        Some(signature) => {
            folder_state.seen.insert(rel_path, signature);
        }
        // File vanished: nothing left to read, drop the stale record.
        None => {
            folder_state.seen.remove(&rel_path);
        }
    }

    save_state(&path, &state)
}

/// Mark every markdown file in a supported folder as read.
pub fn mark_folder_read(library_dir: &Path, state_dir: &Path, folder: &str) -> Result<(), String> {
    if !is_supported_folder(folder) {
        return Ok(());
    }
    let path = state_file_path(state_dir);
    let _guard = STATE_LOCK.lock().map_err(|err| err.to_string())?;

    let mut state = load_state(&path);
    let scanned = scan_folder(library_dir, folder);
    let folder_state = state.folders.entry(folder.to_string()).or_default();
    folder_state.seen = scanned
        .into_iter()
        .map(|file| (file.rel_path, file.signature))
        .collect();
    folder_state.initialized = true;

    save_state(&path, &state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};

    fn write_note(dir: &Path, rel: &str, body: &str) {
        let path = dir.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, body).unwrap();
    }

    fn age_file(dir: &Path, rel: &str) {
        let path = dir.join(rel);
        let file = std::fs::OpenOptions::new().write(true).open(&path).unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(60))
            .unwrap();
    }

    #[test]
    fn first_snapshot_baselines_and_persists_legacy_shape() {
        let tmp = tempfile::tempdir().unwrap();
        let library = tmp.path().join("library");
        let state = tmp.path().join("state");
        write_note(&library, "notes/a.md", "# a");
        write_note(&library, "notes/nested/b.md", "# b");
        write_note(&library, "notes/.hidden/c.md", "# c");

        let snapshot = snapshot_all(&library, &state).unwrap();
        assert_eq!(snapshot.counts.get("notes"), Some(&0));
        assert!(snapshot.unread_paths.is_empty());

        let raw = std::fs::read_to_string(state.join("unread-state.json")).unwrap();
        let json: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(json["version"], 1);
        let seen = json["folders"]["notes"]["seen"].as_object().unwrap();
        assert_eq!(seen.len(), 2);
        assert!(seen.contains_key("notes/a.md"));
        assert!(json["folders"]["notes"]["initialized"].as_bool().unwrap());
    }

    #[test]
    fn new_and_changed_files_are_unread_and_mark_read_clears_them() {
        let tmp = tempfile::tempdir().unwrap();
        let library = tmp.path().join("library");
        let state = tmp.path().join("state");
        write_note(&library, "notes/a.md", "# a");
        let _ = snapshot_all(&library, &state).unwrap();

        write_note(&library, "notes/created-later.md", "# new");
        age_file(&library, "notes/a.md");
        write_note(&library, "notes/a.md", "# a edited");

        let snapshot = snapshot_all(&library, &state).unwrap();
        assert_eq!(snapshot.counts.get("notes"), Some(&2));
        assert_eq!(
            snapshot.unread_paths,
            vec!["notes/a.md".to_string(), "notes/created-later.md".to_string()]
        );

        mark_read(&library, &state, "notes/created-later.md").unwrap();
        mark_folder_read(&library, &state, "notes").unwrap();
        let cleared = snapshot_all(&library, &state).unwrap();
        assert_eq!(cleared.counts.get("notes"), Some(&0));
        assert!(cleared.unread_paths.is_empty());

        assert!(mark_read(&library, &state, "../escape.md").is_err());
        assert!(mark_read(&library, &state, "/abs.md").is_err());
    }

    #[test]
    fn deleted_files_are_pruned_not_counted() {
        let tmp = tempfile::tempdir().unwrap();
        let library = tmp.path().join("library");
        let state = tmp.path().join("state");
        write_note(&library, "notes/a.md", "# a");
        write_note(&library, "notes/b.md", "# b");
        let _ = snapshot_all(&library, &state).unwrap();

        std::fs::remove_file(library.join("notes/b.md")).unwrap();
        let snapshot = snapshot_all(&library, &state).unwrap();
        assert_eq!(snapshot.counts.get("notes"), Some(&0));
        let raw = std::fs::read_to_string(state.join("unread-state.json")).unwrap();
        let json: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(json["folders"]["notes"]["seen"].as_object().unwrap().len(), 1);
    }
}
