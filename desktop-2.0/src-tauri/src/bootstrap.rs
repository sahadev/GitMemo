//! Startup bootstrap state, library initialization, SSH key helpers and
//! remote reachability checks for onboarding.

use crate::integrations::{production_opencode_paths, update_integration_at};
use crate::overview::resolve_sync_dir;
use crate::state::{home_dir, resolve_state_dir, run_blocking};
use gitmemo_core::services::search;
use gitmemo_core::storage::{database, files, git};
use gitmemo_core::utils::config::{Config, GitConfig};
use gitmemo_core::utils::git_url::{validate_branch_name, validate_git_remote_url};
use gitmemo_core::utils::sanitize::{filter_sensitive, git_error_for_user};
use gitmemo_core::utils::ssh::{self, SshKeyCandidate as CoreSshKeyCandidate};
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::time::{Duration, Instant};

const DEFAULT_BRANCH: &str = "main";
const DEFAULT_LANG: &str = "en";
const GIT_REMOTE_TEST_TIMEOUT: Duration = Duration::from_secs(10);
const INIT_COMMIT_MESSAGE: &str = "chore: initialize GitMemo library";
const GITIGNORE_CONTENT: &str = ".metadata/\n.ssh/\n.backups/\n";

// ── Bootstrap state ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapState {
    pub initialized: bool,
    pub sync_dir: String,
    pub remote: String,
    pub branch: String,
    pub library_ready: bool,
    pub has_config: bool,
}

fn read_config_from_candidates(sync_dir: &Path, state_dir: &Path) -> (bool, Config) {
    let default_config = Config {
        git: GitConfig {
            remote: String::new(),
            branch: DEFAULT_BRANCH.to_string(),
            ssh_key_path: None,
            access_token: None,
        },
        lang: DEFAULT_LANG.to_string(),
    };
    let candidates = [
        state_dir.join("config.toml"),
        sync_dir.join(".metadata").join("config.toml"),
    ];
    let mut has_config = false;
    for candidate in candidates {
        if !candidate.is_file() {
            continue;
        }
        has_config = true;
        if let Ok(config) = Config::load(&candidate) {
            return (has_config, config);
        }
    }
    (has_config, default_config)
}

pub(crate) fn bootstrap_state_at(sync_dir: &Path, state_dir: &Path) -> BootstrapState {
    let (has_config, config) = read_config_from_candidates(sync_dir, state_dir);
    let has_git = sync_dir.is_dir() && sync_dir.join(".git").exists();
    let has_content_dirs = ["notes", "conversations", "favorites", "clips", "plans", "imports"]
        .iter()
        .any(|folder| sync_dir.join(folder).is_dir());
    let library_ready = has_git && has_content_dirs;
    let initialized = has_git && (has_config || has_content_dirs);
    let branch = if config.git.branch.trim().is_empty() {
        DEFAULT_BRANCH.to_string()
    } else {
        config.git.branch
    };
    BootstrapState {
        initialized,
        sync_dir: sync_dir.to_string_lossy().to_string(),
        remote: config.git.remote,
        branch,
        library_ready,
        has_config,
    }
}

fn resolved_bootstrap_state() -> BootstrapState {
    let sync_dir = resolve_sync_dir();
    let state_dir = resolve_state_dir(&sync_dir);
    bootstrap_state_at(&sync_dir, &state_dir)
}

#[tauri::command]
pub async fn get_bootstrap_state() -> Result<BootstrapState, String> {
    run_blocking(|| Ok(resolved_bootstrap_state())).await
}

/// Alias kept for callers that use the initialization-status naming.
#[tauri::command]
pub async fn get_init_status() -> Result<BootstrapState, String> {
    get_bootstrap_state().await
}

// ── Initialization ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InitRequest {
    /// Empty string means local-only mode.
    #[serde(default)]
    pub git_url: String,
    #[serde(default)]
    pub branch: Option<String>,
    #[serde(default)]
    pub ssh_key_path: Option<String>,
    #[serde(default)]
    pub lang: Option<String>,
    #[serde(default)]
    pub editors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InitStep {
    pub id: String,
    pub title: String,
    pub ok: bool,
    pub message: String,
}

fn make_step(id: &str, title: &str, ok: bool, message: impl Into<String>) -> InitStep {
    InitStep {
        id: id.to_string(),
        title: title.to_string(),
        ok,
        message: message.into(),
    }
}

thread_local! {
    static STEP_SINK: std::cell::RefCell<Option<Box<dyn Fn(&InitStep)>>> = std::cell::RefCell::new(None);
}

fn emit_step(step: &InitStep) {
    STEP_SINK.with(|cell| {
        if let Some(sink) = cell.borrow().as_ref() {
            sink(step);
        }
    });
}

fn with_init_progress<T>(app: &tauri::AppHandle, work: impl FnOnce() -> T) -> T {
    use tauri::Emitter;
    let handle = app.clone();
    STEP_SINK.with(|cell| {
        *cell.borrow_mut() = Some(Box::new(move |step: &InitStep| {
            let _ = handle.emit("setup-init-progress", step.clone());
        }));
    });
    let result = work();
    STEP_SINK.with(|cell| *cell.borrow_mut() = None);
    result
}

#[derive(Debug, Clone, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FinalizeOnboardingRequest {
    #[serde(default)]
    pub editors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FinalizeOnboardingResult {
    pub ok: bool,
    pub sync_dir: String,
    pub steps: Vec<InitStep>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InitResult {
    pub ok: bool,
    pub sync_dir: String,
    pub steps: Vec<InitStep>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ssh_public_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deploy_keys_url: Option<String>,
    pub remote: String,
    pub branch: String,
}

impl InitResult {
    fn new(sync_dir: &Path, remote: &str, branch: &str) -> Self {
        Self {
            ok: true,
            sync_dir: sync_dir.to_string_lossy().to_string(),
            steps: Vec::new(),
            ssh_public_key: None,
            deploy_keys_url: None,
            remote: remote.to_string(),
            branch: branch.to_string(),
        }
    }

    fn ok_step(&mut self, id: &str, title: &str, message: impl Into<String>) {
        let step = make_step(id, title, true, message);
        emit_step(&step);
        self.steps.push(step);
    }

    fn err_step(&mut self, id: &str, title: &str, message: impl Into<String>) {
        self.ok = false;
        let step = make_step(id, title, false, message);
        emit_step(&step);
        self.steps.push(step);
    }
}

impl FinalizeOnboardingResult {
    fn new(sync_dir: &Path) -> Self {
        Self {
            ok: true,
            sync_dir: sync_dir.to_string_lossy().to_string(),
            steps: Vec::new(),
        }
    }

    fn push_step(&mut self, step: InitStep) {
        if !step.ok {
            self.ok = false;
        }
        emit_step(&step);
        self.steps.push(step);
    }

    fn ok_step(&mut self, id: &str, title: &str, message: impl Into<String>) {
        self.push_step(make_step(id, title, true, message));
    }

    fn err_step(&mut self, id: &str, title: &str, message: impl Into<String>) {
        self.push_step(make_step(id, title, false, message));
    }
}

fn normalize_branch(input: Option<&str>) -> Result<String, String> {
    match input.map(str::trim).filter(|value| !value.is_empty()) {
        Some(value) => validate_branch_name(value),
        None => Ok(DEFAULT_BRANCH.to_string()),
    }
}

fn normalize_lang(input: Option<&str>) -> Result<String, String> {
    match input.map(str::trim).filter(|value| !value.is_empty()) {
        None => Ok(DEFAULT_LANG.to_string()),
        Some("en") => Ok("en".to_string()),
        Some("zh") => Ok("zh".to_string()),
        Some(other) => Err(format!("Unsupported language: {other}")),
    }
}

fn normalize_ssh_key_path(input: Option<&str>) -> Option<String> {
    input
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

fn normalize_editors(editors: &[String]) -> Vec<String> {
    let mut result = Vec::new();
    for editor in editors {
        let id = editor.trim().to_ascii_lowercase();
        if !matches!(id.as_str(), "claude" | "cursor" | "codex" | "opencode") {
            continue;
        }
        if !result.contains(&id) {
            result.push(id);
        }
    }
    result
}

fn editor_title(editor: &str) -> &'static str {
    match editor {
        "claude" => "Claude Code",
        "cursor" => "Cursor",
        "codex" => "Codex",
        "opencode" => "OpenCode",
        _ => "Editor",
    }
}

fn inspect_ssh_key(key_path: &Path) -> Result<String, String> {
    match ssh::is_private_key_encrypted(key_path) {
        Ok(true) => Err(
            "SSH private key requires a passphrase; generate a dedicated GitMemo key for background sync"
                .to_string(),
        ),
        Err(error) => Err(format!("SSH key error: {error}")),
        Ok(false) => ssh::read_public_key(key_path).map_err(|error| format!("SSH key error: {error}")),
    }
}

/// Apply the selected editor integrations through the same connect path used by
/// the Settings → Integrations toggle. Returns the recorded steps and whether
/// every editor succeeded.
fn apply_editor_integrations(paths: &InitPaths<'_>, editors: &[String]) -> (Vec<InitStep>, bool) {
    let editors = normalize_editors(editors);
    let mut steps = Vec::new();
    let mut all_ok = true;
    if editors.is_empty() {
        return (steps, true);
    }
    let Some(home) = paths.home else {
        steps.push(make_step(
            "editors",
            "Editor integrations",
            false,
            "HOME/USERPROFILE not set",
        ));
        return (steps, false);
    };
    for editor in editors {
        let title = editor_title(&editor);
        match update_integration_at(
            home,
            paths.opencode_primary,
            paths.opencode_legacy,
            paths.sync_dir,
            paths.state_dir,
            &editor,
            "connect",
        ) {
            Ok(update) => {
                if editor == "codex" {
                    let message = if update.connected {
                        "Codex session capture enabled".to_string()
                    } else {
                        "Codex folder not found; session capture activates once Codex is installed"
                            .to_string()
                    };
                    steps.push(make_step(&editor, title, true, message));
                } else if update.connected {
                    steps.push(make_step(
                        &editor,
                        title,
                        true,
                        format!("{title} integration enabled"),
                    ));
                } else {
                    all_ok = false;
                    steps.push(make_step(
                        &editor,
                        title,
                        false,
                        format!("{title} integration could not be connected"),
                    ));
                }
            }
            Err(error) => {
                all_ok = false;
                steps.push(make_step(
                    &editor,
                    title,
                    false,
                    format!("Setup failed: {error}"),
                ));
            }
        }
    }
    (steps, all_ok)
}

fn create_structure_at(sync_dir: &Path, pulled_existing: bool) -> Result<(), String> {
    if pulled_existing {
        for dir in [
            "conversations",
            "favorites/items",
            "notes/manual",
            "notes/scratch",
            "clips",
            "plans",
            "imports",
            "claude-config",
        ] {
            std::fs::create_dir_all(sync_dir.join(dir)).map_err(|error| error.to_string())?;
        }
        let metadata_dir = files::metadata_dir_target(sync_dir);
        std::fs::create_dir_all(&metadata_dir).map_err(|error| error.to_string())?;
        let gitignore = sync_dir.join(".gitignore");
        if !gitignore.exists() {
            std::fs::write(&gitignore, GITIGNORE_CONTENT).map_err(|error| error.to_string())?;
        }
        Ok(())
    } else {
        files::create_directory_structure(sync_dir).map_err(|error| error.to_string())?;
        for dir in ["clips", "plans", "imports", "claude-config"] {
            std::fs::create_dir_all(sync_dir.join(dir)).map_err(|error| error.to_string())?;
        }
        Ok(())
    }
}

fn ensure_index_at(sync_dir: &Path, state_dir: &Path) -> Result<(), String> {
    let default_target = files::metadata_dir_target(sync_dir);
    if state_dir == default_target {
        search::ensure_indexed(sync_dir)
            .map(|_| ())
            .map_err(|error| error.to_string())
    } else {
        let db_path = state_dir.join("index.db");
        let conn = database::open_or_create(&db_path).map_err(|error| error.to_string())?;
        database::build_index_if_needed(&conn, sync_dir).map_err(|error| error.to_string())?;
        Ok(())
    }
}

// ── Remote helpers ──────────────────────────────────────────────────────────

fn git_remote_command(args: &[&str], ssh_key_path: Option<&str>, cwd: Option<&Path>) -> Command {
    let mut command = gitmemo_core::platform::background_command("git");
    command.args(args);
    if let Some(cwd) = cwd {
        command.current_dir(cwd);
    }
    command
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "Never")
        .env(
            "GIT_SSH_COMMAND",
            gitmemo_core::platform::git_ssh_command(ssh_key_path),
        );
    command
}

fn run_command_with_timeout(
    mut command: Command,
    timeout: Duration,
) -> Result<(ExitStatus, String, String), String> {
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|error| error.to_string())?;
    let stdout_handle = child.stdout.take().map(|mut pipe| {
        std::thread::spawn(move || {
            let mut buffer = Vec::new();
            let _ = pipe.read_to_end(&mut buffer);
            buffer
        })
    });
    let stderr_handle = child.stderr.take().map(|mut pipe| {
        std::thread::spawn(move || {
            let mut buffer = Vec::new();
            let _ = pipe.read_to_end(&mut buffer);
            buffer
        })
    });
    let started = Instant::now();
    let status = loop {
        match child.try_wait().map_err(|error| error.to_string())? {
            Some(status) => break status,
            None => {
                if started.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!(
                        "git command timed out after {}s",
                        timeout.as_secs()
                    ));
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    };
    let stdout = stdout_handle
        .and_then(|handle| handle.join().ok())
        .unwrap_or_default();
    let stderr = stderr_handle
        .and_then(|handle| handle.join().ok())
        .unwrap_or_default();
    Ok((
        status,
        String::from_utf8_lossy(&stdout).trim().to_string(),
        String::from_utf8_lossy(&stderr).trim().to_string(),
    ))
}

enum RemoteProbe {
    HasBranch,
    Empty,
    Unreachable(String),
}

fn probe_remote_branch(
    sync_dir: &Path,
    ssh_key_path: Option<&str>,
    branch: &str,
) -> RemoteProbe {
    let command = git_remote_command(
        &["ls-remote", "--heads", "origin", branch],
        ssh_key_path,
        Some(sync_dir),
    );
    match run_command_with_timeout(command, GIT_REMOTE_TEST_TIMEOUT) {
        Ok((status, stdout, stderr)) => {
            if status.success() {
                if stdout.trim().is_empty() {
                    RemoteProbe::Empty
                } else {
                    RemoteProbe::HasBranch
                }
            } else {
                let detail = if stderr.is_empty() { stdout } else { stderr };
                RemoteProbe::Unreachable(git_error_for_user(detail))
            }
        }
        Err(error) => RemoteProbe::Unreachable(format!("Remote check failed: {error}")),
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitRemoteTestResult {
    pub ok: bool,
    pub message: String,
}

pub(crate) fn test_git_remote_at(url: &str) -> GitRemoteTestResult {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return GitRemoteTestResult {
            ok: false,
            message: "Git remote URL is empty".to_string(),
        };
    }
    let remote = match validate_git_remote_url(trimmed) {
        Ok(remote) => remote,
        Err(error) => {
            return GitRemoteTestResult {
                ok: false,
                message: error,
            };
        }
    };
    let command = git_remote_command(&["ls-remote", &remote], None, None);
    match run_command_with_timeout(command, GIT_REMOTE_TEST_TIMEOUT) {
        Ok((status, _stdout, _stderr)) if status.success() => GitRemoteTestResult {
            ok: true,
            message: "Remote is reachable".to_string(),
        },
        Ok((_, stdout, stderr)) => {
            let detail = if stderr.trim().is_empty() {
                stdout
            } else {
                stderr
            };
            GitRemoteTestResult {
                ok: false,
                message: git_error_for_user(detail),
            }
        }
        Err(error) => GitRemoteTestResult {
            ok: false,
            message: filter_sensitive(&format!("Failed to test remote: {error}")),
        },
    }
}

#[tauri::command]
pub async fn test_git_remote(url: String) -> Result<GitRemoteTestResult, String> {
    run_blocking(move || Ok(test_git_remote_at(&url))).await
}

// ── SSH key helpers ─────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SshKeyCandidateDto {
    pub path: String,
    pub public_key: String,
    pub source: String,
    pub recommended: bool,
    pub reason: Option<String>,
    pub encrypted: bool,
}

impl From<CoreSshKeyCandidate> for SshKeyCandidateDto {
    fn from(candidate: CoreSshKeyCandidate) -> Self {
        Self {
            path: candidate.path,
            public_key: candidate.public_key,
            source: candidate.source,
            recommended: candidate.recommended,
            reason: candidate.reason,
            encrypted: candidate.encrypted,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SshKeyScanResult {
    pub candidates: Vec<SshKeyCandidateDto>,
    pub recommended_key_path: Option<String>,
    pub deploy_keys_url: Option<String>,
}

fn scan_result_from_candidates(
    git_url: &str,
    candidates: Vec<CoreSshKeyCandidate>,
) -> SshKeyScanResult {
    let mut candidates: Vec<SshKeyCandidateDto> =
        candidates.into_iter().map(SshKeyCandidateDto::from).collect();
    if !candidates.iter().any(|candidate| candidate.recommended) {
        if let Some(candidate) = candidates
            .iter_mut()
            .find(|candidate| !candidate.encrypted)
        {
            candidate.recommended = true;
        }
    }
    let recommended_key_path = candidates
        .iter()
        .find(|candidate| candidate.recommended)
        .map(|candidate| candidate.path.clone());
    SshKeyScanResult {
        candidates,
        recommended_key_path,
        deploy_keys_url: ssh::deploy_keys_url(git_url),
    }
}

#[tauri::command]
pub async fn scan_ssh_keys(git_url: Option<String>) -> Result<SshKeyScanResult, String> {
    run_blocking(move || {
        let git_url = git_url.unwrap_or_default();
        let candidates = ssh::list_ssh_key_candidates(&git_url);
        Ok(scan_result_from_candidates(&git_url, candidates))
    })
    .await
}

#[tauri::command]
pub async fn generate_ssh_key(git_url: Option<String>) -> Result<SshKeyCandidateDto, String> {
    run_blocking(move || {
        let git_url = git_url.unwrap_or_default();
        let candidate = ssh::generate_key_candidate(&git_url).map_err(|error| error.to_string())?;
        Ok(SshKeyCandidateDto::from(candidate))
    })
    .await
}

// ── init_gitmemo ────────────────────────────────────────────────────────────

pub(crate) struct InitPaths<'a> {
    pub sync_dir: &'a Path,
    pub state_dir: &'a Path,
    pub home: Option<&'a Path>,
    pub opencode_primary: &'a Path,
    pub opencode_legacy: &'a Path,
}

pub(crate) fn init_gitmemo_at(paths: &InitPaths<'_>, request: InitRequest) -> InitResult {
    let raw_remote = request.git_url.trim().to_string();
    let mut result = InitResult::new(paths.sync_dir, &raw_remote, DEFAULT_BRANCH);

    let branch = match normalize_branch(request.branch.as_deref()) {
        Ok(branch) => branch,
        Err(error) => {
            result.err_step("validate", "Validate setup inputs", error);
            return result;
        }
    };
    result.branch = branch.clone();

    let lang = match normalize_lang(request.lang.as_deref()) {
        Ok(lang) => lang,
        Err(error) => {
            result.err_step("validate", "Validate setup inputs", error);
            return result;
        }
    };

    let remote = if raw_remote.is_empty() {
        String::new()
    } else {
        match validate_git_remote_url(&raw_remote) {
            Ok(remote) => remote,
            Err(error) => {
                result.err_step("validate", "Validate setup inputs", error);
                return result;
            }
        }
    };
    result.remote = remote.clone();
    if !remote.is_empty() {
        result.deploy_keys_url = ssh::deploy_keys_url(&remote);
    }
    let ssh_key_path = normalize_ssh_key_path(request.ssh_key_path.as_deref());

    // 1. Directories
    if let Err(error) = std::fs::create_dir_all(paths.sync_dir)
        .and_then(|_| std::fs::create_dir_all(paths.state_dir))
    {
        result.err_step(
            "directories",
            "Prepare library directory",
            format!("Failed to create directories: {error}"),
        );
        return result;
    }
    result.ok_step(
        "directories",
        "Prepare library directory",
        "Library and state directories are ready",
    );

    // 2. Git init
    if let Err(error) = git::init_repo(paths.sync_dir, &remote) {
        result.err_step(
            "git_init",
            "Initialize Git repository",
            format!("Git init failed: {error}"),
        );
        return result;
    }
    result.ok_step(
        "git_init",
        "Initialize Git repository",
        if remote.is_empty() {
            "Initialized local Git repository"
        } else {
            "Initialized Git repository and configured origin"
        },
    );

    // 3. SSH key (only for SSH remotes)
    if !remote.is_empty() && ssh::is_ssh_url(&remote) {
        let Some(key_path) = ssh_key_path.as_deref() else {
            result.err_step("ssh_key", "SSH key", "SSH key selection required");
            return result;
        };
        match inspect_ssh_key(Path::new(key_path)) {
            Ok(public_key) => {
                result.ssh_public_key = Some(public_key);
                result.deploy_keys_url = ssh::deploy_keys_url(&remote);
                result.ok_step("ssh_key", "SSH key", "SSH key selected");
            }
            Err(error) => {
                result.err_step("ssh_key", "SSH key", error);
                return result;
            }
        }
    }

    // 4. Config
    let config = Config {
        git: GitConfig {
            remote: remote.clone(),
            branch: branch.clone(),
            ssh_key_path: ssh_key_path.clone(),
            access_token: None,
        },
        lang: lang.clone(),
    };
    let config_path = paths.state_dir.join("config.toml");
    match config.save(&config_path) {
        Ok(()) => result.ok_step("config", "Save configuration", "Configuration saved"),
        Err(error) => result.err_step(
            "config",
            "Save configuration",
            format!("Config save failed: {error}"),
        ),
    }

    // 5. Remote probe + pull existing content before laying down our own files.
    let mut remote_ready = false;
    let mut pulled_existing = false;
    if !remote.is_empty() {
        match probe_remote_branch(paths.sync_dir, ssh_key_path.as_deref(), &branch) {
            RemoteProbe::HasBranch => match git::fetch_branch(paths.sync_dir, &branch) {
                Ok((true, _stdout, _stderr)) => {
                    match git::checkout_remote_branch(paths.sync_dir, &branch) {
                        Ok(()) => {
                            pulled_existing = true;
                            remote_ready = true;
                            git::setup_tracking(paths.sync_dir, &branch);
                            result.ok_step(
                                "pull",
                                "Pull remote content",
                                format!("Pulled existing content from origin/{branch}"),
                            );
                        }
                        Err(error) => result.err_step(
                            "pull",
                            "Pull remote content",
                            format!(
                                "Failed to check out remote branch: {}",
                                git_error_for_user(error.to_string())
                            ),
                        ),
                    }
                }
                Ok((false, stdout, stderr)) => {
                    let detail = format!("{stdout} {stderr}");
                    result.err_step(
                        "pull",
                        "Pull remote content",
                        format!("Failed to fetch remote branch: {}", git_error_for_user(detail)),
                    );
                }
                Err(error) => result.err_step(
                    "pull",
                    "Pull remote content",
                    format!("Failed to fetch remote branch: {}", git_error_for_user(error.to_string())),
                ),
            },
            RemoteProbe::Empty => {
                remote_ready = true;
                result.ok_step(
                    "remote",
                    "Git remote",
                    "Remote is reachable and has no existing branch",
                );
            }
            RemoteProbe::Unreachable(message) => {
                result.err_step(
                    "remote",
                    "Git remote",
                    format!("Remote is not reachable: {message}"),
                );
            }
        }
    }

    // 6. Directory structure
    match create_structure_at(paths.sync_dir, pulled_existing) {
        Ok(()) => result.ok_step(
            "structure",
            "Create library folders",
            "Library folders and ignore rules are ready",
        ),
        Err(error) => result.err_step(
            "structure",
            "Create library folders",
            format!("Failed to create library folders: {error}"),
        ),
    }

    // 7. Search index
    match ensure_index_at(paths.sync_dir, paths.state_dir) {
        Ok(()) => result.ok_step("index", "Build search index", "Search index is ready"),
        Err(error) => result.err_step(
            "index",
            "Build search index",
            format!("Index build failed: {error}"),
        ),
    }

    // 8. Editor integrations
    let (editor_steps, editors_ok) = apply_editor_integrations(paths, &request.editors);
    result.steps.extend(editor_steps);
    if !editors_ok {
        result.ok = false;
    }

    // 9. Initial commit
    let mut committed = false;
    let mut commit_ok = false;
    match git::commit_only_with_options(
        paths.sync_dir,
        INIT_COMMIT_MESSAGE,
        git::CommitOptions { notify: false },
    ) {
        Ok(sync) => {
            committed = sync.committed;
            commit_ok = true;
            if sync.committed {
                result.ok_step("commit", "Create initial commit", "Initial commit created");
            } else if pulled_existing {
                result.ok_step(
                    "commit",
                    "Create initial commit",
                    "Remote content is already up to date",
                );
            } else {
                result.ok_step(
                    "commit",
                    "Create initial commit",
                    "No local changes to commit",
                );
            }
        }
        Err(error) => result.err_step(
            "commit",
            "Create initial commit",
            format!("Commit failed: {}", git_error_for_user(error.to_string())),
        ),
    }

    // 10. Push + tracking for remotes
    if !remote.is_empty() && remote_ready && commit_ok {
        if pulled_existing && !committed {
            result.ok_step("push", "Push to remote", "Remote is already up to date");
            git::setup_tracking(paths.sync_dir, &branch);
            result.ok_step(
                "tracking",
                "Configure branch tracking",
                format!("Tracking origin/{branch}"),
            );
        } else {
            match git::push_branch(paths.sync_dir, &branch) {
                Ok((true, _)) => {
                    result.ok_step(
                        "push",
                        "Push to remote",
                        format!("Pushed local content to origin/{branch}"),
                    );
                    git::setup_tracking(paths.sync_dir, &branch);
                    result.ok_step(
                        "tracking",
                        "Configure branch tracking",
                        format!("Tracking origin/{branch}"),
                    );
                }
                Ok((false, push_error)) => {
                    let detail = push_error.unwrap_or_else(|| "remote rejected push".to_string());
                    result.err_step(
                        "push",
                        "Push to remote",
                        format!("Push failed: {}", git_error_for_user(detail)),
                    );
                }
                Err(error) => result.err_step(
                    "push",
                    "Push to remote",
                    format!("Push failed: {}", git_error_for_user(error.to_string())),
                ),
            }
        }
    }

    result.ok = result.steps.iter().all(|step| step.ok);
    result
}

#[tauri::command]
pub async fn init_gitmemo(app: tauri::AppHandle, request: InitRequest) -> Result<InitResult, String> {
    let app_handle = app.clone();
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let home = home_dir();
        let (opencode_primary, opencode_legacy) = match home.as_deref() {
            Some(home) => production_opencode_paths(home),
            None => (PathBuf::new(), PathBuf::new()),
        };
        let paths = InitPaths {
            sync_dir: &sync_dir,
            state_dir: &state_dir,
            home: home.as_deref(),
            opencode_primary: &opencode_primary,
            opencode_legacy: &opencode_legacy,
        };
        Ok(with_init_progress(&app_handle, || init_gitmemo_at(&paths, request)))
    })
    .await
}

/// Alias for callers that prefer the onboarding-library naming.
#[tauri::command]
pub async fn initialize_library(app: tauri::AppHandle, request: InitRequest) -> Result<InitResult, String> {
    init_gitmemo(app, request).await
}

// ── finalize_onboarding ─────────────────────────────────────────────────────

fn git_command_text(sync_dir: &Path, args: &[&str]) -> Option<String> {
    let output = gitmemo_core::platform::background_command("git")
        .args(args)
        .current_dir(sync_dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "Never")
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn current_git_remote(sync_dir: &Path) -> String {
    git_command_text(sync_dir, &["remote", "get-url", "origin"]).unwrap_or_default()
}

fn current_git_branch(sync_dir: &Path) -> String {
    let branch = git_command_text(sync_dir, &["symbolic-ref", "--quiet", "--short", "HEAD"])
        .unwrap_or_else(|| DEFAULT_BRANCH.to_string());
    validate_branch_name(&branch).unwrap_or_else(|_| DEFAULT_BRANCH.to_string())
}

fn ensure_onboarding_config_at(sync_dir: &Path, state_dir: &Path) -> Result<String, String> {
    std::fs::create_dir_all(state_dir)
        .map_err(|error| format!("Failed to create state directory: {error}"))?;
    let config_path = state_dir.join("config.toml");
    if config_path.is_file() {
        Config::load(&config_path)
            .map_err(|error| format!("Failed to read config.toml: {error}"))?;
        return Ok("Configuration already exists".to_string());
    }
    let legacy_path = sync_dir.join(".metadata").join("config.toml");
    if legacy_path != config_path && legacy_path.is_file() {
        if let Ok(config) = Config::load(&legacy_path) {
            config
                .save(&config_path)
                .map_err(|error| format!("Config save failed: {error}"))?;
            return Ok("Configuration saved from library metadata".to_string());
        }
    }
    let config = Config {
        git: GitConfig {
            remote: current_git_remote(sync_dir),
            branch: current_git_branch(sync_dir),
            ssh_key_path: None,
            access_token: None,
        },
        lang: DEFAULT_LANG.to_string(),
    };
    config
        .save(&config_path)
        .map_err(|error| format!("Config save failed: {error}"))?;
    Ok("Configuration created".to_string())
}

pub(crate) fn finalize_onboarding_at(
    paths: &InitPaths<'_>,
    request: FinalizeOnboardingRequest,
) -> FinalizeOnboardingResult {
    let mut result = FinalizeOnboardingResult::new(paths.sync_dir);
    if !paths.sync_dir.is_dir() {
        result.err_step(
            "validate",
            "Validate library",
            format!(
                "GitMemo library not found at {}",
                paths.sync_dir.display()
            ),
        );
        result.ok = false;
        return result;
    }
    result.ok_step("validate", "Validate library", "Library directory found");

    match ensure_onboarding_config_at(paths.sync_dir, paths.state_dir) {
        Ok(message) => result.ok_step("config", "Ensure configuration", message),
        Err(error) => result.err_step("config", "Ensure configuration", error),
    }

    match create_structure_at(paths.sync_dir, true) {
        Ok(()) => result.ok_step(
            "structure",
            "Ensure library folders",
            "Library folders and ignore rules are ready",
        ),
        Err(error) => result.err_step(
            "structure",
            "Ensure library folders",
            format!("Failed to create library folders: {error}"),
        ),
    }

    match ensure_index_at(paths.sync_dir, paths.state_dir) {
        Ok(()) => result.ok_step("index", "Build search index", "Search index is ready"),
        Err(error) => result.err_step(
            "index",
            "Build search index",
            format!("Index build failed: {error}"),
        ),
    }

    let (editor_steps, editors_ok) = apply_editor_integrations(paths, &request.editors);
    result.steps.extend(editor_steps);
    if !editors_ok {
        result.ok = false;
    }

    result.ok = result.ok && result.steps.iter().all(|step| step.ok);
    result
}

/// Finalize onboarding after an OAuth connect flow created/attached the local
/// library. Ensures config + folders exist, builds the SQLite index so the
/// overview works immediately, and applies the selected editor integrations.
///
/// Accepts both `{ request: { editors } }` and `{ editors }` invoke payloads.
#[tauri::command]
pub async fn finalize_onboarding(
    app: tauri::AppHandle,
    request: Option<FinalizeOnboardingRequest>,
    editors: Option<Vec<String>>,
) -> Result<FinalizeOnboardingResult, String> {
    let app_handle = app.clone();
    run_blocking(move || {
        let request = request.unwrap_or_default();
        let editors = if !request.editors.is_empty() {
            request.editors
        } else {
            editors.unwrap_or_default()
        };
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let home = home_dir();
        let (opencode_primary, opencode_legacy) = match home.as_deref() {
            Some(home) => production_opencode_paths(home),
            None => (PathBuf::new(), PathBuf::new()),
        };
        let paths = InitPaths {
            sync_dir: &sync_dir,
            state_dir: &state_dir,
            home: home.as_deref(),
            opencode_primary: &opencode_primary,
            opencode_legacy: &opencode_legacy,
        };
        Ok(with_init_progress(&app_handle, || {
            finalize_onboarding_at(
                &paths,
                FinalizeOnboardingRequest { editors },
            )
        }))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_paths<'a>(
        tmp: &'a tempfile::TempDir,
        sync_dir: &'a Path,
        state_dir: &'a Path,
        home: &'a Path,
        primary: &'a Path,
        legacy: &'a Path,
    ) -> InitPaths<'a> {
        let _ = tmp;
        InitPaths {
            sync_dir,
            state_dir,
            home: Some(home),
            opencode_primary: primary,
            opencode_legacy: legacy,
        }
    }

    #[test]
    fn bootstrap_state_missing_and_partial_repos() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("library");
        let state = tmp.path().join("state");
        std::fs::create_dir_all(&state).unwrap();

        let missing = bootstrap_state_at(&sync, &state);
        assert!(!missing.initialized);
        assert!(!missing.library_ready);
        assert!(!missing.has_config);
        assert_eq!(missing.branch, "main");
        assert_eq!(missing.remote, "");
        assert_eq!(missing.sync_dir, sync.to_string_lossy());

        // Only a git directory is not enough.
        std::fs::create_dir_all(sync.join(".git")).unwrap();
        let git_only = bootstrap_state_at(&sync, &state);
        assert!(!git_only.initialized);
        assert!(!git_only.library_ready);

        // Config alone with .git is considered initialized.
        std::fs::write(
            state.join("config.toml"),
            "[git]\nremote = \"https://github.com/example/memory.git\"\nbranch = \"release/2.0\"\n\nlang = \"en\"\n",
        )
        .unwrap();
        let with_config = bootstrap_state_at(&sync, &state);
        assert!(with_config.initialized);
        assert!(!with_config.library_ready);
        assert!(with_config.has_config);
        assert_eq!(with_config.remote, "https://github.com/example/memory.git");
        assert_eq!(with_config.branch, "release/2.0");
    }

    #[test]
    fn bootstrap_state_recognizes_existing_library_and_legacy_config_fallback() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("library");
        let state = tmp.path().join("state");
        std::fs::create_dir_all(sync.join(".git")).unwrap();
        std::fs::create_dir_all(sync.join("notes/manual")).unwrap();
        std::fs::create_dir_all(&state).unwrap();

        let with_dirs = bootstrap_state_at(&sync, &state);
        assert!(with_dirs.initialized);
        assert!(with_dirs.library_ready);
        assert!(!with_dirs.has_config);

        let legacy_config = sync.join(".metadata/config.toml");
        std::fs::create_dir_all(legacy_config.parent().unwrap()).unwrap();
        std::fs::write(
            &legacy_config,
            "[git]\nremote = \"git@github.com:example/memory.git\"\nbranch = \"main\"\n\nlang = \"en\"\n",
        )
        .unwrap();
        let legacy = bootstrap_state_at(&sync, &state);
        assert!(legacy.initialized);
        assert!(legacy.has_config);
        assert_eq!(legacy.remote, "git@github.com:example/memory.git");
    }

    #[test]
    fn parses_camel_case_init_request_from_frontend_payload() {
        let request: InitRequest = serde_json::from_str(
            r#"{"gitUrl":"git@github.com:example/memory.git","branch":"main","sshKeyPath":"/tmp/key","lang":"en","editors":["claude","codex"]}"#,
        )
        .unwrap();
        assert_eq!(request.git_url, "git@github.com:example/memory.git");
        assert_eq!(request.branch.as_deref(), Some("main"));
        assert_eq!(request.ssh_key_path.as_deref(), Some("/tmp/key"));
        assert_eq!(request.lang.as_deref(), Some("en"));
        assert_eq!(request.editors, vec!["claude", "codex"]);

        let minimal: InitRequest = serde_json::from_str(r#"{"gitUrl":""}"#).unwrap();
        assert_eq!(minimal.branch, None);
        assert_eq!(minimal.lang, None);
        assert!(minimal.editors.is_empty());
    }

    #[test]
    fn local_only_init_creates_repository_config_index_and_first_commit() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("library");
        let state = tmp.path().join("state");
        let home = tmp.path().join("home");
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");
        let paths = temp_paths(&tmp, &sync, &state, &home, &primary, &legacy);

        let result = init_gitmemo_at(
            &paths,
            InitRequest {
                git_url: String::new(),
                branch: None,
                ssh_key_path: None,
                lang: None,
                editors: Vec::new(),
            },
        );
        assert!(result.ok, "steps: {:?}", result.steps);
        assert_eq!(result.remote, "");
        assert_eq!(result.branch, "main");
        assert!(result.ssh_public_key.is_none());
        let ids: Vec<&str> = result.steps.iter().map(|step| step.id.as_str()).collect();
        assert!(ids.contains(&"directories"));
        assert!(ids.contains(&"git_init"));
        assert!(ids.contains(&"config"));
        assert!(ids.contains(&"structure"));
        assert!(ids.contains(&"index"));
        assert!(ids.contains(&"commit"));
        assert!(result.steps.iter().all(|step| step.ok));

        assert!(sync.join(".git").exists());
        assert!(sync.join("notes/manual").is_dir());
        assert!(sync.join("conversations").is_dir());
        assert!(sync.join("favorites/items").is_dir());
        assert!(sync.join("clips").is_dir());
        assert!(sync.join(".gitignore").is_file());
        assert!(state.join("config.toml").is_file());
        assert!(state.join("index.db").is_file());

        let config = Config::load(&state.join("config.toml")).unwrap();
        assert_eq!(config.git.remote, "");
        assert_eq!(config.git.branch, "main");
        assert_eq!(config.lang, "en");
        let (_, message, _) = git::last_commit_info(&sync);
        assert_eq!(message, INIT_COMMIT_MESSAGE);

        let bootstrap = bootstrap_state_at(&sync, &state);
        assert!(bootstrap.initialized);
        assert!(bootstrap.library_ready);
        assert!(bootstrap.has_config);
        assert_eq!(bootstrap.branch, "main");
    }

    #[test]
    fn local_init_applies_selected_editor_integrations_in_temp_home() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("library");
        let state = tmp.path().join("state");
        let home = tmp.path().join("home");
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");
        let paths = temp_paths(&tmp, &sync, &state, &home, &primary, &legacy);

        let result = init_gitmemo_at(
            &paths,
            InitRequest {
                git_url: String::new(),
                branch: Some("main".to_string()),
                ssh_key_path: None,
                lang: Some("en".to_string()),
                editors: vec![
                    "claude".to_string(),
                    "cursor".to_string(),
                    "opencode".to_string(),
                    "codex".to_string(),
                    "unknown".to_string(),
                ],
            },
        );
        assert!(result.ok, "steps: {:?}", result.steps);
        assert!(home.join(".claude/CLAUDE.md").is_file());
        assert!(home.join(".claude/skills/save/SKILL.md").is_file());
        assert!(home.join(".cursor/rules/gitmemo.mdc").is_file());
        assert!(primary.join("AGENTS.md").is_file());
        assert!(primary.join("commands/save.md").is_file());
        let codex_step = result.steps.iter().find(|step| step.id == "codex").unwrap();
        assert!(codex_step.ok);
        assert!(codex_step.message.contains("Codex"));
        assert!(result.steps.iter().all(|step| step.ok));
    }

    #[test]
    fn init_validates_branch_language_and_remote_without_touching_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("library");
        let state = tmp.path().join("state");
        let home = tmp.path().join("home");
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");
        let paths = temp_paths(&tmp, &sync, &state, &home, &primary, &legacy);

        let bad_branch = init_gitmemo_at(
            &paths,
            InitRequest {
                branch: Some("bad branch".to_string()),
                ..Default::default()
            },
        );
        assert!(!bad_branch.ok);
        assert_eq!(bad_branch.steps[0].id, "validate");
        assert!(!sync.exists());

        let bad_lang = init_gitmemo_at(
            &paths,
            InitRequest {
                lang: Some("fr".to_string()),
                ..Default::default()
            },
        );
        assert!(!bad_lang.ok);
        assert_eq!(bad_lang.steps[0].id, "validate");

        let bad_remote = init_gitmemo_at(
            &paths,
            InitRequest {
                git_url: "not a remote".to_string(),
                ..Default::default()
            },
        );
        assert!(!bad_remote.ok);
        assert_eq!(bad_remote.steps[0].id, "validate");
        assert!(!sync.exists());
    }

    #[test]
    fn ssh_remote_without_key_fails_with_deploy_keys_url_and_no_network() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("library");
        let state = tmp.path().join("state");
        let home = tmp.path().join("home");
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");
        let paths = temp_paths(&tmp, &sync, &state, &home, &primary, &legacy);

        let result = init_gitmemo_at(
            &paths,
            InitRequest {
                git_url: "git@github.com:example/memory.git".to_string(),
                ..Default::default()
            },
        );
        assert!(!result.ok);
        let ssh_step = result.steps.iter().find(|step| step.id == "ssh_key").unwrap();
        assert!(!ssh_step.ok);
        assert!(ssh_step.message.contains("SSH key"));
        assert_eq!(
            result.deploy_keys_url.as_deref(),
            Some("https://github.com/example/memory/settings/keys")
        );
        assert!(result.ssh_public_key.is_none());
        assert!(!state.join("config.toml").exists());
    }

    #[test]
    fn inspect_ssh_key_rejects_encrypted_and_reads_public_key() {
        let tmp = tempfile::tempdir().unwrap();
        let encrypted = tmp.path().join("encrypted_key");
        std::fs::write(
            &encrypted,
            "-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\n-----END RSA PRIVATE KEY-----\n",
        )
        .unwrap();
        let error = inspect_ssh_key(&encrypted).unwrap_err();
        assert!(error.contains("passphrase"));

        let private = tmp.path().join("id_ed25519");
        std::fs::write(&private, "dummy unencrypted content").unwrap();
        std::fs::write(
            private.with_extension("pub"),
            "ssh-ed25519 AAAAC3Nza test@example\n",
        )
        .unwrap();
        assert_eq!(
            inspect_ssh_key(&private).unwrap(),
            "ssh-ed25519 AAAAC3Nza test@example"
        );
    }

    #[test]
    fn ssh_scan_shape_is_camel_case_and_picks_first_unencrypted_fallback() {
        let candidates = vec![
            CoreSshKeyCandidate {
                path: "/home/.ssh/id_ed25519".to_string(),
                public_key: "ssh-ed25519 AAAA".to_string(),
                source: "default_name".to_string(),
                recommended: false,
                reason: Some("Found in ~/.ssh/id_ed25519".to_string()),
                encrypted: true,
            },
            CoreSshKeyCandidate {
                path: "/home/.ssh/id_rsa".to_string(),
                public_key: "ssh-rsa BBBB".to_string(),
                source: "default_name".to_string(),
                recommended: false,
                reason: None,
                encrypted: false,
            },
        ];
        let result = scan_result_from_candidates("git@github.com:example/repo.git", candidates);
        assert_eq!(result.recommended_key_path.as_deref(), Some("/home/.ssh/id_rsa"));
        assert_eq!(
            result.deploy_keys_url.as_deref(),
            Some("https://github.com/example/repo/settings/keys")
        );
        let value = serde_json::to_value(&result).unwrap();
        assert_eq!(value["recommendedKeyPath"], "/home/.ssh/id_rsa");
        assert_eq!(value["candidates"][0]["publicKey"], "ssh-ed25519 AAAA");
        assert_eq!(value["candidates"][1]["recommended"], true);
        assert_eq!(value["candidates"][1]["encrypted"], false);
    }

    #[test]
    fn test_git_remote_rejects_empty_and_invalid_urls_without_network() {
        let empty = test_git_remote_at("   ");
        assert!(!empty.ok);
        assert!(empty.message.contains("empty"));

        let invalid = test_git_remote_at("not a remote");
        assert!(!invalid.ok);
        assert!(!invalid.message.is_empty());
    }

    #[test]
    fn init_result_serializes_camel_case_shape() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("library");
        let state = tmp.path().join("state");
        let home = tmp.path().join("home");
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");
        let paths = temp_paths(&tmp, &sync, &state, &home, &primary, &legacy);
        let result = init_gitmemo_at(&paths, InitRequest::default());
        let value = serde_json::to_value(&result).unwrap();
        assert_eq!(value["ok"], true);
        assert!(value["syncDir"].is_string());
        assert_eq!(value["remote"], "");
        assert_eq!(value["branch"], "main");
        assert!(value["steps"].is_array());
        assert!(value["steps"][0]["id"].is_string());
        assert!(value["steps"][0]["title"].is_string());
        assert_eq!(value["steps"][0]["ok"], true);
        assert!(value["steps"][0]["message"].is_string());
        assert!(value.get("sshPublicKey").is_none());
    }

    #[test]
    fn finalize_onboarding_builds_config_folders_index_and_editor_integrations() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("library");
        let state = tmp.path().join("state");
        let home = tmp.path().join("home");
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");
        let paths = temp_paths(&tmp, &sync, &state, &home, &primary, &legacy);

        std::fs::create_dir_all(&sync).unwrap();
        git::init_repo(&sync, "https://github.com/example/memory.git").unwrap();
        std::fs::create_dir_all(sync.join("notes/manual")).unwrap();
        std::fs::write(
            sync.join("notes/manual/hello.md"),
            "---\ntitle: Hello\ndate: 2025-05-01T10:00:00+08:00\n---\n\n# Hello\n\nhello world\n",
        )
        .unwrap();

        let request: FinalizeOnboardingRequest =
            serde_json::from_str(r#"{"editors":["claude","cursor","opencode","codex"]}"#).unwrap();
        let result = finalize_onboarding_at(&paths, request);
        assert!(result.ok, "steps: {:?}", result.steps);
        assert_eq!(result.sync_dir, sync.to_string_lossy());
        let ids: Vec<&str> = result.steps.iter().map(|step| step.id.as_str()).collect();
        for expected in [
            "validate",
            "config",
            "structure",
            "index",
            "claude",
            "cursor",
            "opencode",
            "codex",
        ] {
            assert!(ids.contains(&expected), "missing step {expected}: {ids:?}");
        }
        assert!(result.steps.iter().all(|step| step.ok));

        let config = Config::load(&state.join("config.toml")).unwrap();
        assert_eq!(config.git.remote, "https://github.com/example/memory.git");
        assert_eq!(config.git.branch, "main");
        assert_eq!(config.lang, "en");

        for dir in [
            "conversations",
            "favorites/items",
            "notes/scratch",
            "clips",
            "plans",
            "imports",
            "claude-config",
        ] {
            assert!(sync.join(dir).is_dir(), "missing dir {dir}");
        }
        assert!(sync.join(".gitignore").is_file());

        let db_path = state.join("index.db");
        assert!(db_path.is_file());
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        let count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM documents WHERE file_path LIKE '%hello.md'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);

        assert!(home.join(".claude/CLAUDE.md").is_file());
        assert!(home.join(".cursor/rules/gitmemo.mdc").is_file());
        assert!(primary.join("AGENTS.md").is_file());

        // Calling again is idempotent and preserves the existing config.
        let second = finalize_onboarding_at(&paths, FinalizeOnboardingRequest::default());
        assert!(second.ok, "steps: {:?}", second.steps);
        let config_step = second.steps.iter().find(|step| step.id == "config").unwrap();
        assert!(config_step.ok);
        assert_eq!(config_step.message, "Configuration already exists");
        let config_after = Config::load(&state.join("config.toml")).unwrap();
        assert_eq!(config_after.git.remote, "https://github.com/example/memory.git");

        let value = serde_json::to_value(&second).unwrap();
        assert_eq!(value["ok"], true);
        assert!(value["syncDir"].is_string());
        assert!(value["steps"].is_array());
        assert!(value["steps"][0]["id"].is_string());
    }

    #[test]
    fn finalize_onboarding_rejects_missing_library() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("missing-library");
        let state = tmp.path().join("state");
        let home = tmp.path().join("home");
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");
        let paths = temp_paths(&tmp, &sync, &state, &home, &primary, &legacy);

        let result = finalize_onboarding_at(&paths, FinalizeOnboardingRequest::default());
        assert!(!result.ok);
        assert_eq!(result.steps.len(), 1);
        assert_eq!(result.steps[0].id, "validate");
        assert!(!result.steps[0].ok);
        assert_eq!(result.sync_dir, sync.to_string_lossy());
        assert!(!sync.exists());
        assert!(!state.exists());
    }

    #[test]
    fn finalize_onboarding_creates_empty_remote_config_without_git() {
        let tmp = tempfile::tempdir().unwrap();
        let sync = tmp.path().join("library");
        let state = tmp.path().join("state");
        let home = tmp.path().join("home");
        let primary = home.join(".config/opencode");
        let legacy = home.join(".opencode");
        let paths = temp_paths(&tmp, &sync, &state, &home, &primary, &legacy);
        std::fs::create_dir_all(&sync).unwrap();

        let result = finalize_onboarding_at(&paths, FinalizeOnboardingRequest::default());
        assert!(result.ok, "steps: {:?}", result.steps);
        let config = Config::load(&state.join("config.toml")).unwrap();
        assert_eq!(config.git.remote, "");
        assert_eq!(config.git.branch, "main");
        assert_eq!(config.lang, "en");
        assert!(state.join("index.db").is_file());
        assert!(sync.join("notes/manual").is_dir());
    }
}
