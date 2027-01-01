//! Copy local Claude Code / Cursor configuration into the library snapshots.

use crate::state::home_dir;
use gitmemo_core::services::content;
use std::path::Path;

fn copy_dir_md(src: &Path, dst: &Path) {
    if !src.is_dir() {
        return;
    }
    for entry in walkdir::WalkDir::new(src).into_iter().filter_map(|e| e.ok()) {
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("md") {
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
            let Some(proj_name) = proj_path.file_name().map(|s| s.to_string_lossy().to_string())
            else {
                continue;
            };
            for doc_dir in DOC_DIRS {
                let src = proj_path.join(doc_dir);
                if src.is_dir() {
                    copy_dir_md(&src, &dst_projects_root.join(&proj_name).join(doc_dir));
                }
            }
        }
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) {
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

fn sync_claude_config(sync_dir: &Path) -> bool {
    let Some(home) = home_dir() else {
        return false;
    };
    let claude_dir = home.join(".claude");
    if !claude_dir.is_dir() {
        return false;
    }
    let dst_root = sync_dir.join("claude-config");
    let _ = std::fs::create_dir_all(&dst_root);
    let claude_md = claude_dir.join("CLAUDE.md");
    if claude_md.exists() {
        let _ = std::fs::copy(&claude_md, dst_root.join("CLAUDE.md"));
    }
    copy_dir_md(&claude_dir.join("memory"), &dst_root.join("memory"));
    copy_dir_recursive(&claude_dir.join("skills"), &dst_root.join("skills"));
    copy_root_markdown_files(&claude_dir, &dst_root.join("root-docs"), &["CLAUDE.md"]);
    let projects_dir = claude_dir.join("projects");
    if projects_dir.is_dir() {
        if let Ok(entries) = std::fs::read_dir(&projects_dir) {
            for entry in entries.flatten() {
                let proj_path = entry.path();
                let proj_memory = proj_path.join("memory");
                if proj_memory.is_dir() {
                    let proj_name = proj_path
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_default();
                    copy_dir_md(
                        &proj_memory,
                        &dst_root.join("projects").join(&proj_name).join("memory"),
                    );
                }
            }
        }
    }
    copy_project_knowledge_dirs(&projects_dir, &dst_root.join("projects"));
    true
}

fn sync_cursor_config(sync_dir: &Path) -> bool {
    let Some(home) = home_dir() else {
        return false;
    };
    let cursor_dir = home.join(".cursor");
    if !cursor_dir.is_dir() {
        return false;
    }
    let dst_root = sync_dir.join("cursor-config");
    let _ = std::fs::create_dir_all(&dst_root);
    let rules_src = cursor_dir.join("rules");
    if rules_src.is_dir() {
        let rules_dst = dst_root.join("rules");
        let _ = std::fs::create_dir_all(&rules_dst);
        if let Ok(entries) = std::fs::read_dir(&rules_src) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().is_some_and(|e| e == "mdc") {
                    let _ = std::fs::copy(&path, rules_dst.join(path.file_name().unwrap()));
                }
            }
        }
    }
    copy_dir_recursive(&cursor_dir.join("skills"), &dst_root.join("skills"));
    copy_root_markdown_files(&cursor_dir, &dst_root.join("root-docs"), &[]);
    copy_project_knowledge_dirs(&cursor_dir.join("projects"), &dst_root.join("projects"));
    let mcp_json = cursor_dir.join("mcp.json");
    if mcp_json.exists() {
        let _ = std::fs::copy(&mcp_json, dst_root.join("mcp.json"));
    }
    true
}

fn index_snapshot_dir(sync_dir: &Path, folder: &str) {
    let root = sync_dir.join(folder);
    if !root.is_dir() {
        return;
    }
    for entry in walkdir::WalkDir::new(&root).into_iter().filter_map(|e| e.ok()) {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let Ok(rel) = path.strip_prefix(sync_dir) else {
            continue;
        };
        let rel = rel.to_string_lossy().replace('\\', "/");
        if rel.ends_with(".md") || rel.ends_with(".json") || rel.ends_with(".mdc") {
            let _ = content::index_file_if_db_exists(sync_dir, &rel);
        }
    }
}

/// Sync snapshots for one config folder (used before listing snapshots).
pub fn sync_folder(sync_dir: &Path, folder: &str) -> bool {
    let did = if folder.starts_with("claude-config") {
        sync_claude_config(sync_dir)
    } else if folder.starts_with("cursor-config") {
        sync_cursor_config(sync_dir)
    } else {
        false
    };
    if did {
        index_snapshot_dir(sync_dir, folder);
    }
    did
}

/// Sync both Claude/Cursor snapshots, index them, and commit locally.
pub fn sync_all(sync_dir: &Path) -> Result<usize, String> {
    let mut synced = 0usize;
    if sync_claude_config(sync_dir) {
        index_snapshot_dir(sync_dir, "claude-config");
        synced += 1;
    }
    if sync_cursor_config(sync_dir) {
        index_snapshot_dir(sync_dir, "cursor-config");
        synced += 1;
    }
    if synced > 0 {
        let _ = content::commit_local_change(sync_dir, "config: sync snapshots");
    }
    Ok(synced)
}

#[tauri::command]
pub async fn sync_config_snapshots() -> Result<usize, String> {
    crate::state::run_blocking(|| {
        let sync_dir = crate::overview::resolve_sync_dir();
        let count = sync_all(&sync_dir)?;
        if count > 0 {
            crate::git_queue::enqueue("config: sync snapshots");
        }
        Ok(count)
    })
    .await
}
