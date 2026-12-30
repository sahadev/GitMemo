//! OAuth foundation for GitMemo 1.5.
//!
//! Providers:
//! - GitHub: OAuth App Device Flow (no client secret, works on desktop/CLI/mobile).
//! - Gitee: OAuth 2.0 Authorization Code with a `127.0.0.1` loopback callback.
//!
//! Tokens are stored through a [`SecretStore`] (OS keychain in production). They must
//! never be written to `config.toml`, the content repository, or logs.

use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub mod gitee;
pub mod github;
pub mod secret_store;
#[cfg(test)]
mod test_support;

pub use secret_store::{KeyringStore, SecretStore};

/// Public Client ID of the default GitMemo GitHub OAuth App (Device Flow).
/// Client IDs are public identifiers; Device Flow uses no client secret.
/// Users can override it with `GITMEMO_GITHUB_CLIENT_ID`.
pub const DEFAULT_GITHUB_CLIENT_ID: &str = "Ov23liLCv8tzLgjytpOs";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    GitHub,
    Gitee,
}

impl Provider {
    pub fn as_str(self) -> &'static str {
        match self {
            Provider::GitHub => "github",
            Provider::Gitee => "gitee",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Provider::GitHub => "GitHub",
            Provider::Gitee => "Gitee",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value.trim().to_ascii_lowercase().as_str() {
            "github" | "gh" => Some(Provider::GitHub),
            "gitee" => Some(Provider::Gitee),
            _ => None,
        }
    }

    pub fn keyring_account(self) -> String {
        format!("oauth:{}", self.as_str())
    }

    /// Map an HTTPS remote URL to the OAuth provider that owns it.
    pub fn from_https_remote_url(remote_url: &str) -> Option<Self> {
        let lower = remote_url.trim().to_ascii_lowercase();
        if !lower.starts_with("https://") {
            return None;
        }
        if lower.contains("github.com") {
            Some(Provider::GitHub)
        } else if lower.contains("gitee.com") {
            Some(Provider::Gitee)
        } else {
            None
        }
    }
}

/// Load a stored OAuth token for an HTTPS GitHub/Gitee remote from the OS keychain.
pub fn stored_token_for_remote(remote_url: &str) -> Option<TokenSet> {
    let provider = Provider::from_https_remote_url(remote_url)?;
    let store = crate::auth::KeyringStore::new();
    TokenSet::load(provider, &store).ok().flatten()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthenticatedUser {
    pub login: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RepoInfo {
    pub name: String,
    pub full_name: String,
    pub clone_url: String,
    pub html_url: String,
    pub private: bool,
    #[serde(default)]
    pub description: Option<String>,
}

impl RepoInfo {
    pub fn is_match_for(&self, repo_name: &str) -> bool {
        self.private && self.name.eq_ignore_ascii_case(repo_name)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TokenSet {
    pub provider: Provider,
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: Option<String>,
    /// Unix epoch seconds.
    #[serde(default)]
    pub expires_at: Option<i64>,
    /// Unix epoch seconds.
    #[serde(default)]
    pub refresh_expires_at: Option<i64>,
    #[serde(default)]
    pub scopes: Option<String>,
    #[serde(default = "default_token_type")]
    pub token_type: String,
    pub account_login: String,
}

fn default_token_type() -> String {
    "bearer".to_string()
}

impl TokenSet {
    /// Masked token safe for terminal / logs.
    pub fn hint(&self) -> String {
        mask_token(&self.access_token)
    }

    pub fn store(&self, store: &dyn SecretStore) -> Result<()> {
        let payload = serde_json::to_string(self)?;
        store
            .set(&self.provider.keyring_account(), &payload)
            .with_context(|| format!("保存 {} token 到钥匙串失败", self.provider.label()))
    }

    pub fn load(provider: Provider, store: &dyn SecretStore) -> Result<Option<Self>> {
        match store.get(&provider.keyring_account())? {
            Some(payload) => {
                let token: TokenSet = serde_json::from_str(&payload)
                    .with_context(|| format!("解析钥匙串里的 {} token 失败", provider.label()))?;
                Ok(Some(token))
            }
            None => Ok(None),
        }
    }

    pub fn delete(provider: Provider, store: &dyn SecretStore) -> Result<()> {
        store.delete(&provider.keyring_account())
    }

    /// True when the access token has an expiry and is within `skew` of expiring.
    pub fn expires_within(&self, skew: Duration) -> bool {
        match self.expires_at {
            Some(expires_at) => {
                let now = unix_now();
                expires_at <= now + skew.as_secs() as i64
            }
            None => false,
        }
    }
}

pub fn mask_token(token: &str) -> String {
    let chars: Vec<char> = token.chars().collect();
    if chars.len() <= 8 {
        return "••••".to_string();
    }
    let head: String = chars.iter().take(4).collect();
    let tail: String = chars.iter().skip(chars.len() - 4).collect();
    format!("{head}••••{tail}")
}

pub fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub fn expiry_from_now(expires_in: Option<i64>) -> Option<i64> {
    expires_in.map(|secs| unix_now() + secs)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Endpoints {
    pub github_api: String,
    pub github_login: String,
    pub gitee_api: String,
    pub gitee_oauth: String,
}

impl Default for Endpoints {
    fn default() -> Self {
        Self {
            github_api: "https://api.github.com".to_string(),
            github_login: "https://github.com".to_string(),
            gitee_api: "https://gitee.com/api/v5".to_string(),
            gitee_oauth: "https://gitee.com".to_string(),
        }
    }
}

impl Endpoints {
    pub fn github_api_base(&self) -> &str {
        self.github_api.trim_end_matches('/')
    }

    pub fn github_login_base(&self) -> &str {
        self.github_login.trim_end_matches('/')
    }

    pub fn gitee_api_base(&self) -> &str {
        self.gitee_api.trim_end_matches('/')
    }

    pub fn gitee_oauth_base(&self) -> &str {
        self.gitee_oauth.trim_end_matches('/')
    }
}

pub struct AuthClient {
    agent: ureq::Agent,
    endpoints: Endpoints,
}

impl AuthClient {
    pub fn new() -> Self {
        Self::with_endpoints(Endpoints::default())
    }

    pub fn with_endpoints(endpoints: Endpoints) -> Self {
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(10))
            .timeout_read(Duration::from_secs(25))
            .timeout_write(Duration::from_secs(25))
            .build();
        Self { agent, endpoints }
    }

    pub fn endpoints(&self) -> &Endpoints {
        &self.endpoints
    }

    pub fn fetch_user(&self, provider: Provider, access_token: &str) -> Result<AuthenticatedUser> {
        let (status, body) = match provider {
            Provider::GitHub => {
                let url = format!("{}/user", self.endpoints.github_api_base());
                let auth = format!("Bearer {access_token}");
                let headers = [
                    ("Authorization", auth.as_str()),
                    ("Accept", "application/vnd.github+json"),
                    ("X-GitHub-Api-Version", "2022-11-28"),
                    ("User-Agent", "gitmemo"),
                ];
                let resp = self.get_json(&url, &headers)?;
                (resp.status, resp.body)
            }
            Provider::Gitee => {
                let url = format!(
                    "{}/user?access_token={}",
                    self.endpoints.gitee_api_base(),
                    percent_encode(access_token)
                );
                let headers = [("Accept", "application/json"), ("User-Agent", "gitmemo")];
                let resp = self.get_json(&url, &headers)?;
                (resp.status, resp.body)
            }
        };
        if status != 200 {
            bail!(
                "获取 {} 用户信息失败（HTTP {}）：{}",
                provider.label(),
                status,
                api_error_message(&body)
            );
        }
        let login = body
            .get("login")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("{} 用户响应缺少 login", provider.label()))?
            .to_string();
        Ok(AuthenticatedUser {
            login,
            name: body
                .get("name")
                .and_then(|v| v.as_str())
                .map(ToOwned::to_owned),
            avatar_url: body
                .get("avatar_url")
                .and_then(|v| v.as_str())
                .map(ToOwned::to_owned),
        })
    }

    pub fn list_repos(&self, provider: Provider, access_token: &str) -> Result<Vec<RepoInfo>> {
        match provider {
            Provider::GitHub => {
                let url = format!(
                    "{}/user/repos?per_page=100&affiliation=owner&sort=updated",
                    self.endpoints.github_api_base()
                );
                let auth = format!("Bearer {access_token}");
                let headers = [
                    ("Authorization", auth.as_str()),
                    ("Accept", "application/vnd.github+json"),
                    ("X-GitHub-Api-Version", "2022-11-28"),
                    ("User-Agent", "gitmemo"),
                ];
                let resp = self.get_json(&url, &headers)?;
                if resp.status != 200 {
                    bail!(
                        "获取 GitHub 仓库列表失败（HTTP {}）：{}",
                        resp.status,
                        api_error_message(&resp.body)
                    );
                }
                let items = resp
                    .body
                    .as_array()
                    .ok_or_else(|| anyhow!("GitHub 仓库列表响应不是数组"))?;
                Ok(items.iter().filter_map(parse_repo_json).collect())
            }
            Provider::Gitee => {
                let url = format!(
                    "{}/user/repos?access_token={}&type=all&sort=updated&direction=desc&per_page=100",
                    self.endpoints.gitee_api_base(),
                    percent_encode(access_token)
                );
                let headers = [("Accept", "application/json"), ("User-Agent", "gitmemo")];
                let resp = self.get_json(&url, &headers)?;
                if resp.status != 200 {
                    bail!(
                        "获取 Gitee 仓库列表失败（HTTP {}）：{}",
                        resp.status,
                        api_error_message(&resp.body)
                    );
                }
                let items = resp
                    .body
                    .as_array()
                    .ok_or_else(|| anyhow!("Gitee 仓库列表响应不是数组"))?;
                Ok(items.iter().filter_map(parse_repo_json).collect())
            }
        }
    }

    pub fn discover_repo(
        &self,
        provider: Provider,
        access_token: &str,
        repo_name: &str,
    ) -> Result<Option<RepoInfo>> {
        let repos = self.list_repos(provider, access_token)?;
        Ok(repos.into_iter().find(|r| r.is_match_for(repo_name)))
    }

    pub fn create_private_repo(
        &self,
        provider: Provider,
        access_token: &str,
        name: &str,
        description: &str,
    ) -> Result<RepoInfo> {
        match provider {
            Provider::GitHub => {
                let url = format!("{}/user/repos", self.endpoints.github_api_base());
                let auth = format!("Bearer {access_token}");
                let headers = [
                    ("Authorization", auth.as_str()),
                    ("Accept", "application/vnd.github+json"),
                    ("X-GitHub-Api-Version", "2022-11-28"),
                    ("User-Agent", "gitmemo"),
                ];
                let payload = serde_json::json!({
                    "name": name,
                    "private": true,
                    "description": description,
                    "auto_init": false
                });
                let resp = self.post_json(&url, &headers, &payload)?;
                if resp.status != 200 && resp.status != 201 {
                    bail!(
                        "创建 GitHub 私有仓库失败（HTTP {}）：{}",
                        resp.status,
                        api_error_message(&resp.body)
                    );
                }
                parse_repo_json(&resp.body).ok_or_else(|| anyhow!("GitHub 建库响应无法解析"))
            }
            Provider::Gitee => {
                let url = format!(
                    "{}/user/repos?access_token={}",
                    self.endpoints.gitee_api_base(),
                    percent_encode(access_token)
                );
                let headers = [("Accept", "application/json"), ("User-Agent", "gitmemo")];
                let form = [
                    ("access_token", access_token),
                    ("name", name),
                    ("private", "true"),
                    ("description", description),
                    ("auto_init", "false"),
                ];
                let resp = self.post_form_json(&url, &headers, &form)?;
                if resp.status != 200 && resp.status != 201 {
                    bail!(
                        "创建 Gitee 私有仓库失败（HTTP {}）：{}",
                        resp.status,
                        api_error_message(&resp.body)
                    );
                }
                parse_repo_json(&resp.body).ok_or_else(|| anyhow!("Gitee 建库响应无法解析"))
            }
        }
    }

    pub(crate) fn get_json(
        &self,
        url: &str,
        headers: &[(&str, &str)],
    ) -> Result<HttpResponse> {
        let mut req = self.agent.get(url);
        for (key, value) in headers {
            req = req.set(key, value);
        }
        parse_ureq_response(req.call(), "GET")
    }

    pub(crate) fn post_form_json(
        &self,
        url: &str,
        headers: &[(&str, &str)],
        form: &[(&str, &str)],
    ) -> Result<HttpResponse> {
        let mut req = self.agent.post(url);
        for (key, value) in headers {
            req = req.set(key, value);
        }
        parse_ureq_response(req.send_form(form), "POST")
    }

    pub(crate) fn post_json(
        &self,
        url: &str,
        headers: &[(&str, &str)],
        body: &serde_json::Value,
    ) -> Result<HttpResponse> {
        let mut req = self.agent.post(url);
        for (key, value) in headers {
            req = req.set(key, value);
        }
        let text = serde_json::to_string(body)?;
        parse_ureq_response(
            req.set("Content-Type", "application/json").send_string(&text),
            "POST",
        )
    }
}

impl Default for AuthClient {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug)]
pub(crate) struct HttpResponse {
    pub status: u16,
    pub body: serde_json::Value,
}

fn parse_ureq_response(
    result: std::result::Result<ureq::Response, ureq::Error>,
    transport_context: &str,
) -> Result<HttpResponse> {
    let (status, text) = match result {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.into_string().context("读取 HTTP 响应失败")?;
            (status, text)
        }
        Err(ureq::Error::Status(code, resp)) => {
            let text = resp.into_string().unwrap_or_default();
            (code, text)
        }
        Err(ureq::Error::Transport(err)) => {
            bail!("{transport_context} 网络请求失败：{err}");
        }
    };
    let body = if text.trim().is_empty() {
        serde_json::Value::Object(serde_json::Map::new())
    } else {
        serde_json::from_str(&text).unwrap_or_else(|_| {
            let snippet: String = text.chars().take(300).collect();
            serde_json::json!({ "message": snippet })
        })
    };
    Ok(HttpResponse { status, body })
}

pub(crate) fn api_error_message(body: &serde_json::Value) -> String {
    let message = body
        .get("message")
        .or_else(|| body.get("error_description"))
        .or_else(|| body.get("error"))
        .and_then(|v| v.as_str());
    match message {
        Some(text) => text.to_string(),
        None => body.to_string().chars().take(300).collect(),
    }
}

pub(crate) fn parse_repo_json(value: &serde_json::Value) -> Option<RepoInfo> {
    let name = value.get("name").and_then(|v| v.as_str())?.to_string();
    let full_name = value
        .get("full_name")
        .and_then(|v| v.as_str())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| name.clone());
    let html_url = value
        .get("html_url")
        .and_then(|v| v.as_str())
        .map(ToOwned::to_owned)
        .unwrap_or_default();
    let clone_url = value
        .get("clone_url")
        .and_then(|v| v.as_str())
        .map(ToOwned::to_owned)
        .or_else(|| value.get("git_http_url").and_then(|v| v.as_str()).map(ToOwned::to_owned))
        .or_else(|| {
            let host = if html_url.contains("gitee.com") {
                Some("https://gitee.com")
            } else if html_url.contains("github.com") {
                Some("https://github.com")
            } else {
                None
            }?;
            Some(format!("{host}/{full_name}.git"))
        })
        .unwrap_or_else(|| format!("https://github.com/{full_name}.git"));
    let http_url = if html_url.is_empty() {
        format!("https://github.com/{full_name}")
    } else {
        html_url
    };
    Some(RepoInfo {
        name,
        full_name,
        clone_url,
        html_url: http_url,
        private: value
            .get("private")
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        description: value
            .get("description")
            .and_then(|v| v.as_str())
            .map(ToOwned::to_owned),
    })
}

/// RFC 3986 percent encoding for the unreserved set, enough for query values.
pub(crate) fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

pub(crate) fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
                match u8::from_str_radix(hex, 16) {
                    Ok(byte) => {
                        out.push(byte);
                        i += 3;
                    }
                    Err(_) => {
                        out.push(bytes[i]);
                        i += 1;
                    }
                }
            }
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            byte => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::secret_store::MemoryStore;

    #[test]
    fn token_set_roundtrip_and_hint() {
        let store = MemoryStore::default();
        let token = TokenSet {
            provider: Provider::GitHub,
            access_token: "gho_1234567890abcdef".to_string(),
            refresh_token: Some("ghr_refresh".to_string()),
            expires_at: Some(1_900_000_000),
            refresh_expires_at: None,
            scopes: Some("repo".to_string()),
            token_type: "bearer".to_string(),
            account_login: "alice".to_string(),
        };
        token.store(&store).unwrap();
        let loaded = TokenSet::load(Provider::GitHub, &store).unwrap().unwrap();
        assert_eq!(loaded.access_token, token.access_token);
        assert_eq!(loaded.hint(), "gho_••••cdef");
        assert!(TokenSet::load(Provider::Gitee, &store).unwrap().is_none());
        TokenSet::delete(Provider::GitHub, &store).unwrap();
        assert!(TokenSet::load(Provider::GitHub, &store).unwrap().is_none());
    }

    #[test]
    fn mask_short_tokens() {
        assert_eq!(mask_token("short"), "••••");
        assert_eq!(mask_token("123456789"), "1234••••6789");
    }

    #[test]
    fn provider_parse() {
        assert_eq!(Provider::parse("GitHub"), Some(Provider::GitHub));
        assert_eq!(Provider::parse("gitee"), Some(Provider::Gitee));
        assert_eq!(Provider::parse("gitlab"), None);
    }

    #[test]
    fn percent_encoding_roundtrip() {
        let source = "projects user_info /回调?a=b&c=d";
        let encoded = percent_encode(source);
        assert!(!encoded.contains(' '));
        assert_eq!(percent_decode(&encoded), source);
    }

    #[test]
    fn github_discover_and_create_private_repo() {
        let server = crate::auth::test_support::MockServer::start(|method, path, _body| {
            let path = path.split('?').next().unwrap_or(path);
            match (method, path) {
                ("GET", "/api/user/repos") => (
                    200,
                    r#"[{"name":"other","full_name":"alice/other","html_url":"https://github.com/alice/other","clone_url":"https://github.com/alice/other.git","private":true},{"name":"gitmemo-data","full_name":"alice/gitmemo-data","html_url":"https://github.com/alice/gitmemo-data","clone_url":"https://github.com/alice/gitmemo-data.git","private":true}]"#.to_string(),
                ),
                ("POST", "/api/user/repos") => (
                    201,
                    r#"{"name":"gitmemo-new","full_name":"alice/gitmemo-new","html_url":"https://github.com/alice/gitmemo-new","clone_url":"https://github.com/alice/gitmemo-new.git","private":true}"#.to_string(),
                ),
                _ => (404, r#"{"message":"not found"}"#.to_string()),
            }
        });
        let client = AuthClient::with_endpoints(Endpoints {
            github_api: format!("{}/api", server.base),
            github_login: server.base.clone(),
            gitee_api: "http://127.0.0.1:9".to_string(),
            gitee_oauth: "http://127.0.0.1:9".to_string(),
        });
        let found = client
            .discover_repo(Provider::GitHub, "token", "gitmemo-data")
            .unwrap()
            .expect("repo should be discovered");
        assert_eq!(found.full_name, "alice/gitmemo-data");
        assert!(found.private);
        let created = client
            .create_private_repo(Provider::GitHub, "token", "gitmemo-new", "desc")
            .unwrap();
        assert_eq!(created.full_name, "alice/gitmemo-new");
        assert_eq!(created.clone_url, "https://github.com/alice/gitmemo-new.git");
    }

    #[test]
    fn gitee_discover_handles_missing_clone_url() {
        let server = crate::auth::test_support::MockServer::start(|method, path, _body| {
            let path = path.split('?').next().unwrap_or(path);
            match (method, path) {
                ("GET", "/api/user/repos") => (
                    200,
                    r#"[{"name":"gitmemo-data","full_name":"bob/gitmemo-data","html_url":"https://gitee.com/bob/gitmemo-data","private":true,"description":"memory"}]"#.to_string(),
                ),
                _ => (404, r#"{"message":"not found"}"#.to_string()),
            }
        });
        let client = AuthClient::with_endpoints(Endpoints {
            github_api: "http://127.0.0.1:9".to_string(),
            github_login: "http://127.0.0.1:9".to_string(),
            gitee_api: format!("{}/api", server.base),
            gitee_oauth: server.base.clone(),
        });
        let found = client
            .discover_repo(Provider::Gitee, "token", "gitmemo-data")
            .unwrap()
            .expect("repo should be discovered");
        assert_eq!(found.clone_url, "https://gitee.com/bob/gitmemo-data.git");
        assert_eq!(found.html_url, "https://gitee.com/bob/gitmemo-data");
        assert!(found.private);
    }
}
