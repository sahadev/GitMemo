//! Runtime/settings extras: git remote/branch updates, SSH public key, content
//! reveal and a network-free update check.

use crate::overview::resolve_sync_dir;
use crate::state::{
    require_home_dir, resolve_state_dir, reveal_in_file_manager, run_blocking,
};
use gitmemo_core::services::content::normalize_rel_path;
use gitmemo_core::storage::git;
use gitmemo_core::utils::config::{Config, GitConfig};
use gitmemo_core::utils::git_url::{validate_branch_name, validate_git_remote_url};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteResult {
    pub remote: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BranchResult {
    pub branch: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub available: bool,
    pub current_version: String,
    pub message: String,
}

fn config_path_at(state_dir: &Path) -> PathBuf {
    state_dir.join("config.toml")
}

fn default_config(state_dir: &Path) -> Config {
    Config {
        git: GitConfig {
            remote: String::new(),
            branch: "main".to_string(),
            ssh_key_path: None,
            access_token: None,
        },
        lang: crate::settings::load_language_at(state_dir),
    }
}

fn load_or_default_config_at(state_dir: &Path) -> Result<Config, String> {
    let path = config_path_at(state_dir);
    if path.exists() {
        Config::load(&path).map_err(|e| format!("Failed to read config.toml: {e}"))
    } else {
        Ok(default_config(state_dir))
    }
}

fn save_config_at(state_dir: &Path, config: &Config) -> Result<(), String> {
    let path = config_path_at(state_dir);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    config.save(&path).map_err(|e| e.to_string())
}

fn git_command_in(sync_dir: &Path, args: &[&str]) -> Result<std::process::Output, String> {
    gitmemo_core::platform::background_command("git")
        .args(args)
        .current_dir(sync_dir)
        .output()
        .map_err(|e| e.to_string())
}

pub(crate) fn set_remote_at(
    sync_dir: &Path,
    state_dir: &Path,
    url: &str,
) -> Result<RemoteResult, String> {
    let trimmed = url.trim();
    let remote = if trimmed.is_empty() {
        String::new()
    } else {
        validate_git_remote_url(trimmed)?
    };

    let mut config = load_or_default_config_at(state_dir)?;
    config.git.remote = remote.clone();
    if remote.is_empty() {
        config.git.access_token = None;
    }
    save_config_at(state_dir, &config)?;

    if sync_dir.join(".git").exists() {
        if remote.is_empty() {
            let _ = git_command_in(sync_dir, &["remote", "remove", "origin"]);
        } else {
            let existing = git_command_in(sync_dir, &["remote", "get-url", "origin"])?;
            let output = if existing.status.success() {
                git_command_in(sync_dir, &["remote", "set-url", "origin", &remote])?
            } else {
                git_command_in(sync_dir, &["remote", "add", "origin", &remote])?
            };
            if !output.status.success() {
                let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                return Err(format!("Failed to update git remote: {stderr}"));
            }
        }
    }

    Ok(RemoteResult { remote })
}

pub(crate) fn set_branch_at(
    sync_dir: &Path,
    state_dir: &Path,
    name: &str,
) -> Result<BranchResult, String> {
    let branch = validate_branch_name(name)?;
    let mut config = load_or_default_config_at(state_dir)?;
    config.git.branch = branch.clone();
    save_config_at(state_dir, &config)?;

    if sync_dir.join(".git").exists() {
        git::setup_tracking(sync_dir, &branch);
    }

    Ok(BranchResult { branch })
}

pub(crate) fn ssh_public_key_at(home: &Path, state_dir: &Path) -> Result<String, String> {
    let config_path = config_path_at(state_dir);
    if config_path.exists() {
        if let Ok(config) = Config::load(&config_path) {
            if let Some(key_path) = config
                .git
                .ssh_key_path
                .as_deref()
                .map(str::trim)
                .filter(|path| !path.is_empty())
            {
                if let Ok(key) = gitmemo_core::utils::ssh::read_public_key(Path::new(key_path)) {
                    let trimmed = key.trim().to_string();
                    if !trimmed.is_empty() {
                        return Ok(trimmed);
                    }
                }
            }
        }
    }

    let ssh_dir = home.join(".ssh");
    for name in ["id_ed25519.pub", "id_rsa.pub", "id_ecdsa.pub"] {
        let path = ssh_dir.join(name);
        if path.is_file() {
            let key = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
            let trimmed = key.trim().to_string();
            if !trimmed.is_empty() {
                return Ok(trimmed);
            }
        }
    }
    Err("No SSH public key found".to_string())
}

pub(crate) fn resolve_content_path_at(sync_dir: &Path, path: &str) -> Result<PathBuf, String> {
    let rel = normalize_rel_path(path).map_err(|e| e.to_string())?;
    let full = sync_dir.join(&rel);
    let base = sync_dir
        .canonicalize()
        .map_err(|e| format!("GitMemo library not found: {e}"))?;
    if full.exists() {
        let canonical = full
            .canonicalize()
            .map_err(|e| format!("Failed to resolve path: {e}"))?;
        if !canonical.starts_with(&base) {
            return Err("Invalid path".to_string());
        }
        return Ok(canonical);
    }
    // Allow revealing a path whose parent exists inside the library while still
    // rejecting symlinked parents that escape it.
    let parent = full
        .parent()
        .ok_or_else(|| "Invalid path".to_string())?;
    let mut ancestor = Some(parent);
    while let Some(candidate) = ancestor {
        if candidate.exists() {
            let canonical = candidate
                .canonicalize()
                .map_err(|e| format!("Failed to resolve path: {e}"))?;
            if !canonical.starts_with(&base) {
                return Err("Invalid path".to_string());
            }
            break;
        }
        ancestor = candidate.parent();
    }
    Ok(full)
}

pub(crate) fn reveal_content_at(sync_dir: &Path, path: &str) -> Result<(), String> {
    let target = resolve_content_path_at(sync_dir, path)?;
    if !target.exists() {
        return Err(format!("File not found: {path}"));
    }
    reveal_in_file_manager(&target)
}

#[tauri::command]
pub async fn set_remote(url: String) -> Result<RemoteResult, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        set_remote_at(&sync_dir, &state_dir, &url)
    })
    .await
}

#[tauri::command]
pub async fn set_branch(name: String) -> Result<BranchResult, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        set_branch_at(&sync_dir, &state_dir, &name)
    })
    .await
}

#[tauri::command]
pub async fn get_ssh_public_key() -> Result<String, String> {
    run_blocking(|| {
        let home = require_home_dir()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        ssh_public_key_at(&home, &state_dir)
    })
    .await
}

#[tauri::command]
pub async fn reveal_content(path: String) -> Result<(), String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        reveal_content_at(&sync_dir, &path)
    })
    .await
}

#[tauri::command]
pub async fn check_for_updates() -> Result<UpdateCheckResult, String> {
    Ok(UpdateCheckResult {
        available: false,
        current_version: env!("CARGO_PKG_VERSION").to_string(),
        message: "You're running the latest version".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn init_repo(dir: &Path) {
        std::fs::create_dir_all(dir).unwrap();
        let status = Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(dir)
            .status()
            .unwrap();
        assert!(status.success());
    }

    #[test]
    fn set_remote_validates_persists_and_updates_origin() {
        let tmp = tempfile::tempdir().unwrap();
        let library = tmp.path().join("library");
        let state = tmp.path().join("state");
        init_repo(&library);
        std::fs::create_dir_all(&state).unwrap();

        let result = set_remote_at(
            &library,
            &state,
            "https://github.com/example/memory.git",
        )
        .unwrap();
        assert_eq!(result.remote, "https://github.com/example/memory.git");
        let config = Config::load(&state.join("config.toml")).unwrap();
        assert_eq!(config.git.remote, "https://github.com/example/memory.git");
        let output = Command::new("git")
            .args(["remote", "get-url", "origin"])
            .current_dir(&library)
            .output()
            .unwrap();
        assert!(output.status.success());
        assert_eq!(
            String::from_utf8_lossy(&output.stdout).trim(),
            "https://github.com/example/memory.git"
        );

        let updated = set_remote_at(&library, &state, "git@github.com:example/memory.git").unwrap();
        assert_eq!(updated.remote, "git@github.com:example/memory.git");
        let output = Command::new("git")
            .args(["remote", "get-url", "origin"])
            .current_dir(&library)
            .output()
            .unwrap();
        assert_eq!(
            String::from_utf8_lossy(&output.stdout).trim(),
            "git@github.com:example/memory.git"
        );

        assert!(set_remote_at(&library, &state, "not a remote").is_err());
        // Invalid input does not overwrite the saved config.
        let config = Config::load(&state.join("config.toml")).unwrap();
        assert_eq!(config.git.remote, "git@github.com:example/memory.git");

        let cleared = set_remote_at(&library, &state, "").unwrap();
        assert_eq!(cleared.remote, "");
        let output = Command::new("git")
            .args(["remote", "get-url", "origin"])
            .current_dir(&library)
            .output()
            .unwrap();
        assert!(!output.status.success());
    }

    #[test]
    fn set_branch_validates_and_persists() {
        let tmp = tempfile::tempdir().unwrap();
        let library = tmp.path().join("library");
        let state = tmp.path().join("state");
        init_repo(&library);
        std::fs::create_dir_all(&state).unwrap();

        let result = set_branch_at(&library, &state, "release/2.0").unwrap();
        assert_eq!(result.branch, "release/2.0");
        let config = Config::load(&state.join("config.toml")).unwrap();
        assert_eq!(config.git.branch, "release/2.0");
        assert_eq!(config.lang, "en");
        assert!(set_branch_at(&library, &state, "bad branch name").is_err());
        let config = Config::load(&state.join("config.toml")).unwrap();
        assert_eq!(config.git.branch, "release/2.0");
    }

    #[test]
    fn ssh_public_key_reads_config_key_or_default_candidate() {
        let tmp = tempfile::tempdir().unwrap();
        let home = tmp.path().join("home");
        let state = tmp.path().join("state");
        std::fs::create_dir_all(home.join(".ssh")).unwrap();
        std::fs::create_dir_all(&state).unwrap();
        assert!(ssh_public_key_at(&home, &state).is_err());

        let default_pub = home.join(".ssh/id_ed25519.pub");
        std::fs::write(&default_pub, "ssh-ed25519 AAA default@host\n").unwrap();
        assert_eq!(
            ssh_public_key_at(&home, &state).unwrap(),
            "ssh-ed25519 AAA default@host"
        );

        let configured_private = tmp.path().join("custom_key");
        let configured_public = tmp.path().join("custom_key.pub");
        std::fs::write(&configured_public, "ssh-ed25519 BBB configured@host\n").unwrap();
        std::fs::write(
            state.join("config.toml"),
            format!(
                "[git]\nremote = \"\"\nbranch = \"main\"\nssh_key_path = {:?}\n",
                configured_private.to_string_lossy()
            ),
        )
        .unwrap();
        assert_eq!(
            ssh_public_key_at(&home, &state).unwrap(),
            "ssh-ed25519 BBB configured@host"
        );
    }

    #[test]
    fn resolve_content_path_rejects_escapes() {
        let tmp = tempfile::tempdir().unwrap();
        let library = tmp.path().join("library");
        std::fs::create_dir_all(library.join("notes")).unwrap();
        std::fs::write(library.join("notes/a.md"), "# A\n").unwrap();

        let resolved = resolve_content_path_at(&library, "notes/a.md").unwrap();
        assert!(resolved.ends_with("notes/a.md"));
        assert!(resolve_content_path_at(&library, "../outside.md").is_err());
        assert!(resolve_content_path_at(&library, "/etc/passwd").is_err());

        #[cfg(unix)]
        {
            let outside = tmp.path().join("outside.md");
            std::fs::write(&outside, "outside").unwrap();
            std::os::unix::fs::symlink(&outside, library.join("notes/link.md")).unwrap();
            assert!(resolve_content_path_at(&library, "notes/link.md").is_err());
        }
    }
}
