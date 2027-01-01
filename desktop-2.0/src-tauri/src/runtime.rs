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
use std::time::Duration;

const LATEST_RELEASE_URL: &str = "https://api.github.com/repos/sahadev/GitMemo/releases/latest";
const UPDATE_CHECK_TIMEOUT: Duration = Duration::from_secs(5);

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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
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

fn parse_version_number(part: &str) -> Option<u64> {
    if part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    part.parse().ok()
}

fn parse_semver(input: &str) -> Option<(u64, u64, u64)> {
    let trimmed = input.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next().unwrap_or(trimmed);
    let mut parts = core.split('.');
    let major = parse_version_number(parts.next()?)?;
    let minor = match parts.next() {
        Some(part) => parse_version_number(part)?,
        None => 0,
    };
    let patch = match parts.next() {
        Some(part) => parse_version_number(part)?,
        None => 0,
    };
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn version_is_newer(latest: &str, current: &str) -> Option<bool> {
    let latest = parse_semver(latest)?;
    let current = parse_semver(current)?;
    Some(latest > current)
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ReleaseInfo {
    version: String,
    html_url: Option<String>,
    published_at: Option<String>,
    notes: Option<String>,
}

fn parse_latest_release_payload(body: &str) -> Result<ReleaseInfo, String> {
    let value: serde_json::Value = serde_json::from_str(body)
        .map_err(|error| format!("Invalid release response: {error}"))?;
    let tag_name = value
        .get("tag_name")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| "Release response is missing tag_name".to_string())?;
    let version = tag_name.trim_start_matches(['v', 'V']).to_string();
    let name = value
        .get("name")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let html_url = value
        .get("html_url")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned);
    let published_at = value
        .get("published_at")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned);
    let notes = value
        .get("body")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| name.map(ToOwned::to_owned));
    Ok(ReleaseInfo {
        version,
        html_url,
        published_at,
        notes,
    })
}

fn build_update_result(current: &str, release: &ReleaseInfo) -> Result<UpdateCheckResult, String> {
    let newer = version_is_newer(&release.version, current).ok_or_else(|| {
        format!(
            "Could not compare release version \"{}\" with current version \"{}\"",
            release.version, current
        )
    })?;
    let message = if newer {
        format!("GitMemo {} is available", release.version)
    } else {
        "You're running the latest version".to_string()
    };
    Ok(UpdateCheckResult {
        available: newer,
        current_version: current.to_string(),
        latest_version: Some(release.version.clone()),
        release_url: release.html_url.clone(),
        published_at: release.published_at.clone(),
        notes: release.notes.clone(),
        message,
    })
}

fn fetch_latest_release() -> Result<ReleaseInfo, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(UPDATE_CHECK_TIMEOUT)
        .timeout_read(UPDATE_CHECK_TIMEOUT)
        .timeout_write(UPDATE_CHECK_TIMEOUT)
        .timeout(UPDATE_CHECK_TIMEOUT)
        .build();
    let user_agent = format!("GitMemo/{}", env!("CARGO_PKG_VERSION"));
    let response = agent
        .get(LATEST_RELEASE_URL)
        .set("User-Agent", &user_agent)
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|error| match error {
            ureq::Error::Status(status, _) => {
                format!("Update check failed: GitHub API returned HTTP {status}")
            }
            ureq::Error::Transport(transport) => format!("Update check failed: {transport}"),
        })?;
    let body = response
        .into_string()
        .map_err(|error| format!("Failed to read update response: {error}"))?;
    parse_latest_release_payload(&body)
}

fn check_for_updates_sync() -> Result<UpdateCheckResult, String> {
    let release = fetch_latest_release()?;
    build_update_result(env!("CARGO_PKG_VERSION"), &release)
}

#[tauri::command]
pub async fn check_for_updates() -> Result<UpdateCheckResult, String> {
    run_blocking(check_for_updates_sync).await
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

    #[test]
    fn parses_and_compares_semver_tags() {
        assert_eq!(parse_semver("2.0.0"), Some((2, 0, 0)));
        assert_eq!(parse_semver("v2.1.3"), Some((2, 1, 3)));
        assert_eq!(parse_semver(" V3.0.0-beta.1 "), Some((3, 0, 0)));
        assert_eq!(parse_semver("2.1"), Some((2, 1, 0)));
        assert_eq!(parse_semver("2"), Some((2, 0, 0)));
        assert_eq!(parse_semver("2.x.0"), None);
        assert_eq!(parse_semver(""), None);

        assert_eq!(version_is_newer("v2.0.1", "2.0.0"), Some(true));
        assert_eq!(version_is_newer("2.0.0", "2.0.0"), Some(false));
        assert_eq!(version_is_newer("1.9.9", "2.0.0"), Some(false));
        assert_eq!(version_is_newer("2.1.0", "2.0.0"), Some(true));
        assert_eq!(version_is_newer("not-a-version", "2.0.0"), None);
    }

    #[test]
    fn parses_release_payload_and_builds_update_result() {
        let release = parse_latest_release_payload(
            r#"{
                "tag_name": "v2.0.1",
                "name": "GitMemo 2.0.1",
                "html_url": "https://github.com/sahadev/GitMemo/releases/tag/v2.0.1",
                "published_at": "2027-01-02T08:00:00Z",
                "body": "Bug fixes and improvements"
            }"#,
        )
        .unwrap();
        assert_eq!(release.version, "2.0.1");
        assert_eq!(release.notes.as_deref(), Some("Bug fixes and improvements"));

        let result = build_update_result("2.0.0", &release).unwrap();
        assert!(result.available);
        assert_eq!(result.current_version, "2.0.0");
        assert_eq!(result.latest_version.as_deref(), Some("2.0.1"));
        assert_eq!(
            result.release_url.as_deref(),
            Some("https://github.com/sahadev/GitMemo/releases/tag/v2.0.1")
        );
        assert_eq!(result.published_at.as_deref(), Some("2027-01-02T08:00:00Z"));
        assert_eq!(result.notes.as_deref(), Some("Bug fixes and improvements"));
        assert!(result.message.contains("2.0.1"));

        let latest = build_update_result(
            "2.0.0",
            &ReleaseInfo {
                version: "2.0.0".to_string(),
                html_url: None,
                published_at: None,
                notes: None,
            },
        )
        .unwrap();
        assert!(!latest.available);
        assert_eq!(latest.message, "You're running the latest version");

        assert!(parse_latest_release_payload("{}").is_err());
        assert!(parse_latest_release_payload("not json").is_err());
        assert!(build_update_result(
            "2.0.0",
            &ReleaseInfo {
                version: "nightly".to_string(),
                html_url: None,
                published_at: None,
                notes: None,
            },
        )
        .is_err());
    }

    #[test]
    fn update_check_result_serializes_camel_case_fields() {
        let result = UpdateCheckResult {
            available: true,
            current_version: "2.0.0".to_string(),
            latest_version: Some("2.0.1".to_string()),
            release_url: Some("https://example.com/release".to_string()),
            published_at: Some("2027-01-02T08:00:00Z".to_string()),
            notes: Some("notes".to_string()),
            message: "GitMemo 2.0.1 is available".to_string(),
        };
        let value = serde_json::to_value(&result).unwrap();
        assert_eq!(value["available"], true);
        assert_eq!(value["currentVersion"], "2.0.0");
        assert_eq!(value["latestVersion"], "2.0.1");
        assert_eq!(value["releaseUrl"], "https://example.com/release");
        assert_eq!(value["publishedAt"], "2027-01-02T08:00:00Z");
        assert_eq!(value["notes"], "notes");
        assert_eq!(value["message"], "GitMemo 2.0.1 is available");

        let minimal = UpdateCheckResult {
            available: false,
            current_version: "2.0.0".to_string(),
            latest_version: None,
            release_url: None,
            published_at: None,
            notes: None,
            message: "You're running the latest version".to_string(),
        };
        let value = serde_json::to_value(&minimal).unwrap();
        assert!(value.get("latestVersion").is_none());
        assert!(value.get("releaseUrl").is_none());
    }
}

/// Open an http(s) URL in the system default browser.
#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("Only http(s) URLs can be opened externally".into());
    }
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(trimmed).status();
    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("cmd")
        .args(["/C", "start", "", trimmed])
        .status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(trimmed).status();
    match status {
        Ok(s) if s.success() => Ok(()),
        Ok(_) => Err("Failed to open the system browser".into()),
        Err(e) => Err(format!("Failed to open the system browser: {e}")),
    }
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdaterProgress {
    downloaded: u64,
    total: Option<u64>,
    percent: Option<u32>,
}

/// Download and install the latest signed release via the Tauri updater, then restart.
#[tauri::command]
pub async fn install_app_update(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Emitter;
    use tauri_plugin_updater::UpdaterExt;
    let updater = app.updater().map_err(|error| error.to_string())?;
    let update = updater
        .check()
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "GitMemo is already up to date".to_string())?;
    let mut downloaded: u64 = 0;
    let handle = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                downloaded = downloaded.saturating_add(chunk as u64);
                let percent = total
                    .filter(|value| *value > 0)
                    .map(|value| ((downloaded.min(value) * 100) / value) as u32);
                let _ = handle.emit(
                    "updater-progress",
                    UpdaterProgress {
                        downloaded,
                        total,
                        percent,
                    },
                );
            },
            || {},
        )
        .await
        .map_err(|error| error.to_string())?;
    app.restart();
    Ok(())
}
