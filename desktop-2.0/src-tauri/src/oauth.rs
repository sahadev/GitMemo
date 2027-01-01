//! OAuth client configuration and provider login flows for onboarding.
//!
//! GitHub uses OAuth App Device Flow; Gitee uses OAuth 2.0 Authorization Code
//! with a `127.0.0.1:8787` loopback callback. Tokens are stored in the OS
//! keychain through `gitmemo_core::auth::KeyringStore` and never written to
//! `config.toml` or the repository.

use crate::overview::resolve_sync_dir;
use crate::state::{resolve_state_dir, run_blocking};
use gitmemo_core::auth::{gitee, github, AuthClient, KeyringStore, Provider, TokenSet};
use gitmemo_core::services::onboarding;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

const DEFAULT_REPO_NAME: &str = "gitmemo-data";
const GITEE_CALLBACK_BIND: &str = "127.0.0.1:8787";
const OAUTH_CLIENTS_FILE: &str = "oauth_clients.json";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
struct OAuthClientConfig {
    #[serde(default)]
    github_client_id: String,
    #[serde(default)]
    gitee_client_id: String,
    #[serde(default)]
    gitee_client_secret: String,
}

#[derive(Debug, Clone)]
struct GithubDeviceState {
    client_id: String,
    device_code: String,
    repo_name: String,
    create_repo: bool,
    lang: String,
}

static GITHUB_DEVICE: Mutex<Option<GithubDeviceState>> = Mutex::new(None);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OAuthClientStatus {
    pub github_client_id: String,
    pub github_configured: bool,
    pub gitee_client_id: String,
    pub gitee_configured: bool,
    pub gitee_callback: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OAuthDeviceInfo {
    pub user_code: String,
    pub verification_uri: String,
    pub interval: u64,
    pub expires_in: u64,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OAuthPollResult {
    /// pending | authorized | error
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wait_seconds: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_login: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repo_full_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repo_html_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repo_clone_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repo_created: Option<bool>,
}

fn oauth_client_config_path(state_dir: &Path) -> PathBuf {
    state_dir.join(OAUTH_CLIENTS_FILE)
}

fn read_client_config_file(path: &Path) -> OAuthClientConfig {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<OAuthClientConfig>(&raw).ok())
        .unwrap_or_default()
}

fn non_empty_env(env: impl Fn(&str) -> Option<String>, key: &str) -> Option<String> {
    env(key)
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn apply_client_defaults(config: &mut OAuthClientConfig, env: impl Fn(&str) -> Option<String>) {
    if config.github_client_id.trim().is_empty() {
        if let Some(value) = non_empty_env(&env, "GITMEMO_GITHUB_CLIENT_ID") {
            config.github_client_id = value;
        }
    }
    if config.github_client_id.trim().is_empty() {
        config.github_client_id = gitmemo_core::auth::DEFAULT_GITHUB_CLIENT_ID
            .trim()
            .to_string();
    }
    if config.gitee_client_id.trim().is_empty() {
        if let Some(value) = non_empty_env(&env, "GITMEMO_GITEE_CLIENT_ID") {
            config.gitee_client_id = value;
        }
    }
    if config.gitee_client_secret.trim().is_empty() {
        if let Some(value) = non_empty_env(&env, "GITMEMO_GITEE_CLIENT_SECRET") {
            config.gitee_client_secret = value;
        }
    }
}

fn load_client_config_at(path: &Path) -> OAuthClientConfig {
    let mut config = read_client_config_file(path);
    apply_client_defaults(&mut config, |key| std::env::var(key).ok());
    config
}

fn save_client_config_at(path: &Path, config: &OAuthClientConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let raw = serde_json::to_string_pretty(config).map_err(|error| error.to_string())?;
    std::fs::write(path, raw).map_err(|error| error.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn status_from_config(config: &OAuthClientConfig) -> OAuthClientStatus {
    OAuthClientStatus {
        github_client_id: config.github_client_id.clone(),
        github_configured: !config.github_client_id.trim().is_empty(),
        gitee_client_id: config.gitee_client_id.clone(),
        gitee_configured: !config.gitee_client_id.trim().is_empty()
            && !config.gitee_client_secret.trim().is_empty(),
        gitee_callback: format!("http://{GITEE_CALLBACK_BIND}/oauth/gitee/callback"),
    }
}

fn update_client_credentials(
    config: &mut OAuthClientConfig,
    provider: Provider,
    client_id: &str,
    client_secret: Option<&str>,
) -> Result<(), String> {
    let client_id = client_id.trim();
    if client_id.is_empty() {
        return Err("Client ID is required".to_string());
    }
    match provider {
        Provider::GitHub => {
            config.github_client_id = client_id.to_string();
        }
        Provider::Gitee => {
            let secret = client_secret
                .map(str::trim)
                .filter(|value| !value.is_empty());
            if let Some(secret) = secret {
                config.gitee_client_secret = secret.to_string();
            }
            if config.gitee_client_secret.trim().is_empty() {
                return Err("Gitee Client Secret is required".to_string());
            }
            config.gitee_client_id = client_id.to_string();
        }
    }
    Ok(())
}

fn resolved_state_dir() -> PathBuf {
    let sync_dir = resolve_sync_dir();
    resolve_state_dir(&sync_dir)
}

fn normalized_lang(lang: Option<String>) -> String {
    lang.map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "en".to_string())
}

fn normalized_repo(repo: Option<String>) -> String {
    repo.map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_REPO_NAME.to_string())
}

#[tauri::command]
pub async fn oauth_get_client_status() -> Result<OAuthClientStatus, String> {
    run_blocking(|| {
        let config = load_client_config_at(&oauth_client_config_path(&resolved_state_dir()));
        Ok(status_from_config(&config))
    })
    .await
}

#[tauri::command]
pub async fn oauth_save_client(
    provider: String,
    client_id: String,
    client_secret: Option<String>,
) -> Result<OAuthClientStatus, String> {
    run_blocking(move || {
        let provider = Provider::parse(&provider)
            .ok_or_else(|| format!("Unsupported provider: {provider}"))?;
        let path = oauth_client_config_path(&resolved_state_dir());
        let mut config = load_client_config_at(&path);
        update_client_credentials(
            &mut config,
            provider,
            &client_id,
            client_secret.as_deref(),
        )?;
        save_client_config_at(&path, &config)?;
        Ok(status_from_config(&config))
    })
    .await
}

#[tauri::command]
pub async fn oauth_github_start(
    repo: Option<String>,
    create_repo: Option<bool>,
    lang: Option<String>,
) -> Result<OAuthDeviceInfo, String> {
    run_blocking(move || {
        let config = load_client_config_at(&oauth_client_config_path(&resolved_state_dir()));
        let client_id = config.github_client_id.trim().to_string();
        if client_id.is_empty() {
            return Err("Configure the GitHub OAuth App Client ID first".to_string());
        }
        let client = AuthClient::new();
        let info = client
            .start_device_flow(&client_id, "repo")
            .map_err(|error| error.to_string())?;
        *GITHUB_DEVICE
            .lock()
            .map_err(|_| "OAuth state lock failed".to_string())? = Some(GithubDeviceState {
            client_id,
            device_code: info.device_code.clone(),
            repo_name: normalized_repo(repo),
            create_repo: create_repo.unwrap_or(true),
            lang: normalized_lang(lang),
        });
        Ok(OAuthDeviceInfo {
            user_code: info.user_code,
            verification_uri: info.verification_uri,
            interval: info.interval,
            expires_in: info.expires_in,
        })
    })
    .await
}

#[tauri::command]
pub async fn oauth_github_poll() -> Result<OAuthPollResult, String> {
    run_blocking(|| {
        let device = GITHUB_DEVICE
            .lock()
            .map_err(|_| "OAuth state lock failed".to_string())?
            .clone();
        let Some(device) = device else {
            return Ok(OAuthPollResult {
                status: "error".to_string(),
                error: Some("No GitHub authorization is in progress. Start again.".to_string()),
                ..Default::default()
            });
        };
        let client = AuthClient::new();
        match client
            .poll_device_flow(&device.client_id, &device.device_code)
            .map_err(|error| error.to_string())?
        {
            github::DevicePollOutcome::Pending => Ok(OAuthPollResult {
                status: "pending".to_string(),
                ..Default::default()
            }),
            github::DevicePollOutcome::SlowDown { interval } => Ok(OAuthPollResult {
                status: "pending".to_string(),
                wait_seconds: Some(interval),
                ..Default::default()
            }),
            github::DevicePollOutcome::AccessDenied => {
                clear_github_device();
                Ok(OAuthPollResult {
                    status: "error".to_string(),
                    error: Some("Authorization was cancelled on GitHub.".to_string()),
                    ..Default::default()
                })
            }
            github::DevicePollOutcome::Expired => {
                clear_github_device();
                Ok(OAuthPollResult {
                    status: "error".to_string(),
                    error: Some(
                        "The GitHub device code has expired. Start authorization again.".to_string(),
                    ),
                    ..Default::default()
                })
            }
            github::DevicePollOutcome::Error(message) => {
                clear_github_device();
                Ok(OAuthPollResult {
                    status: "error".to_string(),
                    error: Some(message),
                    ..Default::default()
                })
            }
            github::DevicePollOutcome::Authorized { token, user } => {
                clear_github_device();
                finish_token(Provider::GitHub.as_str(), &token, &user.login, &device)
            }
        }
    })
    .await
}

#[tauri::command]
pub async fn oauth_github_cancel() -> Result<(), String> {
    run_blocking(|| {
        clear_github_device();
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn oauth_gitee_login(
    repo: Option<String>,
    create_repo: Option<bool>,
    lang: Option<String>,
) -> Result<OAuthPollResult, String> {
    run_blocking(move || {
        let config = load_client_config_at(&oauth_client_config_path(&resolved_state_dir()));
        let client_id = config.gitee_client_id.trim().to_string();
        let client_secret = config.gitee_client_secret.trim().to_string();
        if client_id.is_empty() || client_secret.is_empty() {
            return Err(
                "Configure the Gitee OAuth app Client ID and Client Secret first".to_string(),
            );
        }
        let listener = std::net::TcpListener::bind(GITEE_CALLBACK_BIND).map_err(|error| {
            format!(
                "Could not listen on Gitee callback {GITEE_CALLBACK_BIND} (port may be in use): {error}"
            )
        })?;
        let redirect_uri = format!("http://{GITEE_CALLBACK_BIND}/oauth/gitee/callback");
        let state = gitee::generate_state();
        let client = AuthClient::new();
        let url = gitee::authorize_url(
            client.endpoints().gitee_oauth_base(),
            &client_id,
            &redirect_uri,
            &state,
            gitee::DEFAULT_SCOPES,
        );
        if !open_browser(&url) {
            return Err(format!(
                "Could not open the system browser. Open this URL to authorize: {url}"
            ));
        }
        let code = gitee::wait_for_callback(&listener, &state, Duration::from_secs(300))
            .map_err(|error| format!("Gitee authorization failed: {error}"))?;
        let token = client
            .gitee_exchange_code(&client_id, &client_secret, &code, &redirect_uri)
            .map_err(|error| error.to_string())?;
        let device = GithubDeviceState {
            client_id,
            device_code: String::new(),
            repo_name: normalized_repo(repo),
            create_repo: create_repo.unwrap_or(true),
            lang: normalized_lang(lang),
        };
        finish_token(
            Provider::Gitee.as_str(),
            &token,
            &token.account_login.clone(),
            &device,
        )
    })
    .await
}

fn clear_github_device() {
    if let Ok(mut guard) = GITHUB_DEVICE.lock() {
        *guard = None;
    }
}

fn finish_token(
    provider: &str,
    token: &TokenSet,
    user_login: &str,
    device: &GithubDeviceState,
) -> Result<OAuthPollResult, String> {
    let store = KeyringStore::new();
    token
        .store(&store)
        .map_err(|error| format!("Failed to store {provider} token in the system keychain: {error}"))?;
    let sync_dir = resolve_sync_dir();
    let outcome = onboarding::connect_provider_repo(
        &sync_dir,
        token,
        &device.repo_name,
        device.create_repo,
        &device.lang,
    )
    .map_err(|error| format!("Failed to connect repository: {error}"))?
    .ok_or_else(|| {
        "No GitMemo private repository was found. Try again or create one in your account first."
            .to_string()
    })?;
    Ok(OAuthPollResult {
        status: "authorized".to_string(),
        provider: Some(provider.to_string()),
        user_login: Some(user_login.to_string()),
        repo_full_name: Some(outcome.repo.full_name.clone()),
        repo_html_url: Some(outcome.repo.html_url.clone()),
        repo_clone_url: Some(outcome.repo.clone_url.clone()),
        repo_created: Some(outcome.repo_created),
        ..Default::default()
    })
}

fn open_browser(url: &str) -> bool {
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg(url).status();
    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("cmd")
        .args(["/C", "start", "", url])
        .status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(url).status();
    #[cfg(not(any(target_os = "macos", target_os = "windows", unix)))]
    let result: Result<std::process::ExitStatus, std::io::Error> = Err(std::io::Error::new(
        std::io::ErrorKind::Unsupported,
        "unsupported platform",
    ));
    result.map(|status| status.success()).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_reports_default_github_client_and_gitee_callback() {
        let mut config = OAuthClientConfig::default();
        apply_client_defaults(&mut config, |_| None);
        assert_eq!(
            config.github_client_id,
            gitmemo_core::auth::DEFAULT_GITHUB_CLIENT_ID
        );
        assert!(config.gitee_client_id.is_empty());
        assert!(config.gitee_client_secret.is_empty());

        let status = status_from_config(&config);
        assert!(status.github_configured);
        assert!(!status.gitee_configured);
        assert_eq!(
            status.gitee_callback,
            "http://127.0.0.1:8787/oauth/gitee/callback"
        );

        config.gitee_client_id = "gitee-id".to_string();
        assert!(!status_from_config(&config).gitee_configured);
        config.gitee_client_secret = "gitee-secret".to_string();
        assert!(status_from_config(&config).gitee_configured);
    }

    #[test]
    fn env_overrides_fill_missing_fields_but_do_not_replace_saved_values() {
        let mut config = OAuthClientConfig::default();
        apply_client_defaults(&mut config, |key| match key {
            "GITMEMO_GITHUB_CLIENT_ID" => Some(" env-gh ".to_string()),
            "GITMEMO_GITEE_CLIENT_ID" => Some(" env-gitee-id ".to_string()),
            "GITMEMO_GITEE_CLIENT_SECRET" => Some(" env-gitee-secret ".to_string()),
            _ => None,
        });
        assert_eq!(config.github_client_id, "env-gh");
        assert_eq!(config.gitee_client_id, "env-gitee-id");
        assert_eq!(config.gitee_client_secret, "env-gitee-secret");

        let mut saved = OAuthClientConfig {
            github_client_id: "file-gh".to_string(),
            gitee_client_id: "file-gitee-id".to_string(),
            gitee_client_secret: "file-gitee-secret".to_string(),
        };
        apply_client_defaults(&mut saved, |_| Some("env-value".to_string()));
        assert_eq!(saved.github_client_id, "file-gh");
        assert_eq!(saved.gitee_client_id, "file-gitee-id");
        assert_eq!(saved.gitee_client_secret, "file-gitee-secret");
    }

    #[test]
    fn update_client_credentials_validates_required_fields() {
        let mut config = OAuthClientConfig::default();
        assert!(update_client_credentials(&mut config, Provider::GitHub, "  ", None).is_err());
        update_client_credentials(&mut config, Provider::GitHub, " gh-id ", None).unwrap();
        assert_eq!(config.github_client_id, "gh-id");

        assert!(update_client_credentials(&mut config, Provider::Gitee, "gitee-id", None).is_err());
        assert!(update_client_credentials(&mut config, Provider::Gitee, "gitee-id", Some("  ")).is_err());
        assert!(config.gitee_client_id.is_empty());

        update_client_credentials(&mut config, Provider::Gitee, " gitee-id ", Some(" secret "))
            .unwrap();
        assert_eq!(config.gitee_client_id, "gitee-id");
        assert_eq!(config.gitee_client_secret, "secret");

        // Subsequent updates can keep the existing secret.
        update_client_credentials(&mut config, Provider::Gitee, "gitee-id-2", None).unwrap();
        assert_eq!(config.gitee_client_id, "gitee-id-2");
        assert_eq!(config.gitee_client_secret, "secret");
    }

    #[test]
    fn client_config_roundtrips_with_legacy_snake_case_layout_and_0600_mode() {
        let tmp = tempfile::tempdir().unwrap();
        let path = oauth_client_config_path(tmp.path());
        assert_eq!(path, tmp.path().join("oauth_clients.json"));

        let config = OAuthClientConfig {
            github_client_id: "gh-client".to_string(),
            gitee_client_id: "gitee-client".to_string(),
            gitee_client_secret: "gitee-secret".to_string(),
        };
        save_client_config_at(&path, &config).unwrap();

        let raw = std::fs::read_to_string(&path).unwrap();
        let value: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(value["github_client_id"], "gh-client");
        assert_eq!(value["gitee_client_id"], "gitee-client");
        assert_eq!(value["gitee_client_secret"], "gitee-secret");

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }

        let loaded = load_client_config_at(&path);
        assert_eq!(loaded, config);
        let status = status_from_config(&loaded);
        assert_eq!(status.github_client_id, "gh-client");
        assert!(status.github_configured);
        assert_eq!(status.gitee_client_id, "gitee-client");
        assert!(status.gitee_configured);
    }

    #[test]
    fn defaults_for_repo_and_lang_are_english_and_gitmemo_data() {
        assert_eq!(normalized_repo(None), "gitmemo-data");
        assert_eq!(normalized_repo(Some("  ".to_string())), "gitmemo-data");
        assert_eq!(normalized_repo(Some(" custom ".to_string())), "custom");
        assert_eq!(normalized_lang(None), "en");
        assert_eq!(normalized_lang(Some("  ".to_string())), "en");
        assert_eq!(normalized_lang(Some("zh".to_string())), "zh");
    }

    #[test]
    fn poll_result_serializes_camel_case_and_skips_none() {
        let result = OAuthPollResult {
            status: "authorized".to_string(),
            provider: Some("github".to_string()),
            user_login: Some("alice".to_string()),
            repo_full_name: Some("alice/gitmemo-data".to_string()),
            repo_created: Some(true),
            ..Default::default()
        };
        let value = serde_json::to_value(&result).unwrap();
        assert_eq!(value["status"], "authorized");
        assert_eq!(value["userLogin"], "alice");
        assert_eq!(value["repoFullName"], "alice/gitmemo-data");
        assert_eq!(value["repoCreated"], true);
        assert!(value.get("waitSeconds").is_none());
        assert!(value.get("error").is_none());
        assert!(value.get("user_login").is_none());
    }

    #[test]
    fn cancel_clears_pending_device_state() {
        *GITHUB_DEVICE.lock().unwrap() = Some(GithubDeviceState {
            client_id: "cid".to_string(),
            device_code: "dev".to_string(),
            repo_name: "gitmemo-data".to_string(),
            create_repo: true,
            lang: "en".to_string(),
        });
        clear_github_device();
        assert!(GITHUB_DEVICE.lock().unwrap().is_none());
    }
}
