use std::fs;
use std::path::{Path, PathBuf};

/// Commands below are allowed to stay synchronous because they only touch
/// in-memory flags or immediately hand work to a thread/main-loop callback.
const ALLOWED_SYNC_COMMANDS: &[&str] = &[
    "get_runtime_platform",
    "get_runtime_info",
    "app_ready",
    "frontend_loaded",
    "print_current_window",
    "pending_clip_image_count",
    "start_clipboard_watch",
    "stop_clipboard_watch",
    "stop_external_file_watcher",
    "restart_file_watcher",
    "sync_remote_init",
    "send_desktop_notification",
    // Android-only heavy implementations have separate cfg(target_os = "android")
    // variants; they are not part of the desktop build.
    "mobile_git_spike_sync",
    "mobile_git_diagnose_saved_remote",
];

fn collect_rs_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_rs_files(&path, out);
        } else if path.extension().and_then(|ext| ext.to_str()) == Some("rs") {
            out.push(path);
        }
    }
}

fn sync_command_name(lines: &[&str], command_line: usize) -> Option<String> {
    let mut index = command_line + 1;
    while index < lines.len() {
        let line = lines[index].trim();
        if line.starts_with("#[") || line.is_empty() || line.starts_with("//") {
            index += 1;
            continue;
        }
        let rest = if let Some(rest) = line.strip_prefix("pub fn ") {
            rest
        } else if let Some(rest) = line.strip_prefix("fn ") {
            rest
        } else {
            return None;
        };
        let name = rest
            .split(['(', ' ', '<'])
            .next()
            .unwrap_or_default()
            .to_string();
        return Some(name);
    }
    None
}

#[test]
fn tauri_commands_must_not_block_the_main_thread() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut files = Vec::new();
    collect_rs_files(&root, &mut files);

    let mut violations = Vec::new();
    for file in files {
        let content = fs::read_to_string(&file).unwrap_or_default();
        let lines: Vec<&str> = content.lines().collect();
        for (index, line) in lines.iter().enumerate() {
            if line.trim() != "#[tauri::command]" {
                continue;
            }
            if let Some(name) = sync_command_name(&lines, index) {
                if !ALLOWED_SYNC_COMMANDS.contains(&name.as_str()) {
                    violations.push(format!("{}: {}", file.display(), name));
                }
            }
        }
    }

    assert!(
        violations.is_empty(),
        "Synchronous Tauri commands must be converted to async + spawn_blocking \
         (or explicitly allowlisted when they are pure in-memory/handoff commands):\n{}",
        violations.join("\n")
    );
}
