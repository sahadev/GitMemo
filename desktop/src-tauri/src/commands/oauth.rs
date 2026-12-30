use gitmemo_core::auth::{gitee, github, AuthClient, KeyringStore, Provider, TokenSet};
use gitmemo_core::services::onboarding;
use gitmemo_core::storage::files;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

const DEFAULT_REPO_NAME: &str = "gitmemo-data";
const GITEE_CALLBACK_BIND: &str = "127.0.0.1:8787";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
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

#[derive(Debug, Serialize)]
pub struct OAuthClientStatus {
    pub github_client_id: String,
    pub github_configured: bool,
    pub gitee_client_id: String,
    pub gitee_configured: bool,
    pub gitee_callback: String,
}

#[derive(Debug, Serialize)]
pub struct OAuthDeviceInfo {
    pub user_code: String,
    pub verification_uri: String,
    pub interval: u64,
    pub expires_in: u64,
}

#[derive(Debug, Default, Serialize)]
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

fn client_config_path() -> PathBuf {
    files::state_dir().join("oauth_clients.json")
}

fn load_client_config() -> OAuthClientConfig {
    let mut cfg = std::fs::read_to_string(client_config_path())
        .ok()
        .and_then(|raw| serde_json::from_str::<OAuthClientConfig>(&raw).ok())
        .unwrap_or_default();
    if cfg.github_client_id.trim().is_empty() {
        if let Ok(value) = std::env::var("GITMEMO_GITHUB_CLIENT_ID") {
            cfg.github_client_id = value.trim().to_string();
        }
    }
    if cfg.github_client_id.trim().is_empty() {
        cfg.github_client_id = gitmemo_core::auth::DEFAULT_GITHUB_CLIENT_ID
            .trim()
            .to_string();
    }
    if cfg.gitee_client_id.trim().is_empty() {
        if let Ok(value) = std::env::var("GITMEMO_GITEE_CLIENT_ID") {
            cfg.gitee_client_id = value.trim().to_string();
        }
    }
    if cfg.gitee_client_secret.trim().is_empty() {
        if let Ok(value) = std::env::var("GITMEMO_GITEE_CLIENT_SECRET") {
            cfg.gitee_client_secret = value.trim().to_string();
        }
    }
    cfg
}

fn save_client_config(cfg: &OAuthClientConfig) -> Result<(), String> {
    let path = client_config_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    let raw = serde_json::to_string_pretty(cfg).map_err(|err| err.to_string())?;
    std::fs::write(&path, raw).map_err(|err| err.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn status_from_config(cfg: &OAuthClientConfig) -> OAuthClientStatus {
    OAuthClientStatus {
        github_client_id: cfg.github_client_id.clone(),
        github_configured: !cfg.github_client_id.trim().is_empty(),
        gitee_client_id: cfg.gitee_client_id.clone(),
        gitee_configured: !cfg.gitee_client_id.trim().is_empty()
            && !cfg.gitee_client_secret.trim().is_empty(),
        gitee_callback: format!("http://{GITEE_CALLBACK_BIND}/oauth/gitee/callback"),
    }
}

#[tauri::command]
pub fn oauth_get_client_status() -> OAuthClientStatus {
    status_from_config(&load_client_config())
}

#[tauri::command]
pub fn oauth_save_client(
    provider: String,
    client_id: String,
    client_secret: Option<String>,
) -> Result<OAuthClientStatus, String> {
    let provider = Provider::parse(&provider).ok_or_else(|| "不支持的平台".to_string())?;
    let client_id = client_id.trim().to_string();
    if client_id.is_empty() {
        return Err("请填写 Client ID".to_string());
    }
    let mut cfg = load_client_config();
    match provider {
        Provider::GitHub => {
            cfg.github_client_id = client_id;
        }
        Provider::Gitee => {
            let secret = client_secret
                .map(|value| value.trim().to_string())
                .unwrap_or_default();
            if !secret.is_empty() {
                cfg.gitee_client_secret = secret;
            }
            if cfg.gitee_client_secret.trim().is_empty() {
                return Err("请填写 Gitee Client Secret".to_string());
            }
            cfg.gitee_client_id = client_id;
        }
    }
    save_client_config(&cfg)?;
    Ok(status_from_config(&cfg))
}

#[tauri::command]
pub async fn oauth_github_start(
    repo: Option<String>,
    create_repo: Option<bool>,
    lang: Option<String>,
) -> Result<OAuthDeviceInfo, String> {
    tokio::task::spawn_blocking(move || {
        let cfg = load_client_config();
        let client_id = cfg.github_client_id.trim().to_string();
        if client_id.is_empty() {
            return Err("请先配置 GitHub OAuth App 的 Client ID".to_string());
        }
        let client = AuthClient::new();
        let info = client
            .start_device_flow(&client_id, "repo")
            .map_err(|err| err.to_string())?;
        *GITHUB_DEVICE.lock().map_err(|_| "OAuth 状态锁失败".to_string())? =
            Some(GithubDeviceState {
                client_id,
                device_code: info.device_code.clone(),
                repo_name: repo
                    .map(|value| value.trim().to_string())
                    .filter(|value| !value.is_empty())
                    .unwrap_or_else(|| DEFAULT_REPO_NAME.to_string()),
                create_repo: create_repo.unwrap_or(true),
                lang: lang.unwrap_or_else(|| "zh".to_string()),
            });
        Ok(OAuthDeviceInfo {
            user_code: info.user_code,
            verification_uri: info.verification_uri,
            interval: info.interval,
            expires_in: info.expires_in,
        })
    })
    .await
    .map_err(|err| format!("Task join error: {err}"))?
}

#[tauri::command]
pub async fn oauth_github_poll() -> Result<OAuthPollResult, String> {
    tokio::task::spawn_blocking(|| {
        let device = GITHUB_DEVICE
            .lock()
            .map_err(|_| "OAuth 状态锁失败".to_string())?
            .clone();
        let Some(device) = device else {
            return Ok(OAuthPollResult {
                status: "error".to_string(),
                error: Some("当前没有进行中的 GitHub 授权，请重新开始".to_string()),
                ..Default::default()
            });
        };
        let client = AuthClient::new();
        match client
            .poll_device_flow(&device.client_id, &device.device_code)
            .map_err(|err| err.to_string())?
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
                    error: Some("你在 GitHub 上取消了授权".to_string()),
                    ..Default::default()
                })
            }
            github::DevicePollOutcome::Expired => {
                clear_github_device();
                Ok(OAuthPollResult {
                    status: "error".to_string(),
                    error: Some("GitHub 配对码已过期，请重新发起授权".to_string()),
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
                finish_token(&provider_key(Provider::GitHub), &token, &user.login, &device)
            }
        }
    })
    .await
    .map_err(|err| format!("Task join error: {err}"))?
}

#[tauri::command]
pub async fn oauth_gitee_login(
    repo: Option<String>,
    create_repo: Option<bool>,
    lang: Option<String>,
) -> Result<OAuthPollResult, String> {
    tokio::task::spawn_blocking(move || {
        let cfg = load_client_config();
        let client_id = cfg.gitee_client_id.trim().to_string();
        let client_secret = cfg.gitee_client_secret.trim().to_string();
        if client_id.is_empty() || client_secret.is_empty() {
            return Err("请先配置 Gitee OAuth 应用的 Client ID 与 Client Secret".to_string());
        }
        let listener = std::net::TcpListener::bind(GITEE_CALLBACK_BIND).map_err(|err| {
            format!("无法监听 Gitee 回环回调 {GITEE_CALLBACK_BIND}（端口可能被占用）：{err}")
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
            return Err(format!("无法打开系统浏览器，请手动打开这个地址完成授权：{url}"));
        }
        let code = gitee::wait_for_callback(&listener, &state, Duration::from_secs(300))
            .map_err(|err| err.to_string())?;
        let token = client
            .gitee_exchange_code(&client_id, &client_secret, &code, &redirect_uri)
            .map_err(|err| err.to_string())?;
        finish_token(
            &provider_key(Provider::Gitee),
            &token,
            &token.account_login.clone(),
            &GithubDeviceState {
                client_id,
                device_code: String::new(),
                repo_name: repo
                    .map(|value| value.trim().to_string())
                    .filter(|value| !value.is_empty())
                    .unwrap_or_else(|| DEFAULT_REPO_NAME.to_string()),
                create_repo: create_repo.unwrap_or(true),
                lang: lang.unwrap_or_else(|| "zh".to_string()),
            },
        )
    })
    .await
    .map_err(|err| format!("Task join error: {err}"))?
}

fn provider_key(provider: Provider) -> String {
    provider.as_str().to_string()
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
    token.store(&store).map_err(|err| err.to_string())?;
    let sync_dir = files::sync_dir();
    let outcome = onboarding::connect_provider_repo(
        &sync_dir,
        token,
        &device.repo_name,
        device.create_repo,
        &device.lang,
    )
    .map_err(|err| err.to_string())?
    .ok_or_else(|| "未找到 GitMemo 私有仓库；请重试或先在账号下创建仓库".to_string())?;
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
    result.map(|status| status.success()).unwrap_or(false)
}
