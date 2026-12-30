//! GitHub OAuth App Device Flow.

use super::{
    api_error_message, expiry_from_now, AuthClient, AuthenticatedUser, Provider, TokenSet,
};
use anyhow::{anyhow, bail, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeviceCodeInfo {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DevicePollOutcome {
    Pending,
    SlowDown { interval: u64 },
    Authorized {
        token: TokenSet,
        user: AuthenticatedUser,
    },
    AccessDenied,
    Expired,
    Error(String),
}

impl AuthClient {
    /// Step 1 of GitHub Device Flow: request a device code + user code.
    pub fn start_device_flow(&self, client_id: &str, scope: &str) -> Result<DeviceCodeInfo> {
        let url = format!("{}/login/device/code", self.endpoints.github_login_base());
        let headers = [
            ("Accept", "application/json"),
            ("User-Agent", "gitmemo"),
        ];
        let form = [("client_id", client_id), ("scope", scope)];
        let resp = self.post_form_json(&url, &headers, &form)?;
        if resp.status != 200 || resp.body.get("device_code").is_none() {
            let message = api_error_message(&resp.body);
            if resp.status == 404 {
                bail!(
                    "GitHub 拒绝了设备码请求（HTTP 404）：Client ID 可能不正确，或 OAuth App 未开启 Device Flow。{message}"
                );
            }
            bail!(
                "向 GitHub 申请设备码失败（HTTP {}）：{}",
                resp.status,
                message
            );
        }
        let device_code = resp
            .body
            .get("device_code")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("GitHub 设备码响应缺少 device_code"))?
            .to_string();
        let user_code = resp
            .body
            .get("user_code")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("GitHub 设备码响应缺少 user_code"))?
            .to_string();
        let verification_uri = resp
            .body
            .get("verification_uri")
            .and_then(|v| v.as_str())
            .unwrap_or("https://github.com/login/device")
            .to_string();
        Ok(DeviceCodeInfo {
            device_code,
            user_code,
            verification_uri,
            expires_in: resp
                .body
                .get("expires_in")
                .and_then(|v| v.as_u64())
                .unwrap_or(900),
            interval: resp
                .body
                .get("interval")
                .and_then(|v| v.as_u64())
                .unwrap_or(5)
                .max(1),
        })
    }

    /// Poll Step 3 of GitHub Device Flow until the user authorizes or an error occurs.
    pub fn poll_device_flow(
        &self,
        client_id: &str,
        device_code: &str,
    ) -> Result<DevicePollOutcome> {
        let url = format!("{}/login/oauth/access_token", self.endpoints.github_login_base());
        let headers = [
            ("Accept", "application/json"),
            ("User-Agent", "gitmemo"),
        ];
        let form = [
            ("client_id", client_id),
            ("device_code", device_code),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ];
        let resp = self.post_form_json(&url, &headers, &form)?;
        let body = &resp.body;

        if let Some(access_token) = body.get("access_token").and_then(|v| v.as_str()) {
            if access_token.is_empty() {
                bail!("GitHub 返回了空的 access_token");
            }
            let user = self.fetch_user(Provider::GitHub, access_token)?;
            let token = TokenSet {
                provider: Provider::GitHub,
                access_token: access_token.to_string(),
                refresh_token: body
                    .get("refresh_token")
                    .and_then(|v| v.as_str())
                    .map(ToOwned::to_owned),
                expires_at: expiry_from_now(body.get("expires_in").and_then(|v| v.as_i64())),
                refresh_expires_at: expiry_from_now(
                    body.get("refresh_token_expires_in").and_then(|v| v.as_i64()),
                ),
                scopes: body
                    .get("scope")
                    .and_then(|v| v.as_str())
                    .map(ToOwned::to_owned),
                token_type: body
                    .get("token_type")
                    .and_then(|v| v.as_str())
                    .unwrap_or("bearer")
                    .to_string(),
                account_login: user.login.clone(),
            };
            return Ok(DevicePollOutcome::Authorized { token, user });
        }

        let error = body
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown_error");
        match error {
            "authorization_pending" => Ok(DevicePollOutcome::Pending),
            "slow_down" => Ok(DevicePollOutcome::SlowDown {
                interval: body
                    .get("interval")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(10)
                    .max(1),
            }),
            "access_denied" => Ok(DevicePollOutcome::AccessDenied),
            "expired_token" => Ok(DevicePollOutcome::Expired),
            "device_flow_disabled" => Ok(DevicePollOutcome::Error(
                "这个 GitHub OAuth App 没有开启 Device Flow：请到应用设置里勾选 Enable Device Flow 后再试。"
                    .to_string(),
            )),
            "incorrect_client_credentials" => Ok(DevicePollOutcome::Error(
                "GitHub Client ID 不正确，请检查 OAuth App 的 Client ID。".to_string(),
            )),
            "incorrect_device_code" => Ok(DevicePollOutcome::Error(
                "GitHub 设备码无效，请重新发起授权。".to_string(),
            )),
            other => {
                let desc = body
                    .get("error_description")
                    .and_then(|v| v.as_str())
                    .unwrap_or(other);
                Ok(DevicePollOutcome::Error(format!(
                    "GitHub 授权失败：{desc}"
                )))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::test_support::MockServer;
    use crate::auth::Endpoints;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    fn client_for(server: &MockServer) -> AuthClient {
        AuthClient::with_endpoints(Endpoints {
            github_api: format!("{}/api", server.base),
            github_login: server.base.clone(),
            gitee_api: "http://127.0.0.1:9".to_string(),
            gitee_oauth: "http://127.0.0.1:9".to_string(),
        })
    }

    #[test]
    fn device_flow_start_and_poll_success() {
        let polls = Arc::new(AtomicUsize::new(0));
        let polls_for_server = polls.clone();
        let server = MockServer::start(move |method, path, _body| match (method, path) {
            ("POST", "/login/device/code") => (
                200,
                r#"{"device_code":"dev123","user_code":"ABCD-EFGH","verification_uri":"https://github.com/login/device","expires_in":900,"interval":5}"#.to_string(),
            ),
            ("POST", "/login/oauth/access_token") => {
                let n = polls_for_server.fetch_add(1, Ordering::SeqCst);
                if n == 0 {
                    (200, r#"{"error":"authorization_pending"}"#.to_string())
                } else {
                    (200, r#"{"access_token":"gho_secret_token_1234","token_type":"bearer","scope":"repo"}"#.to_string())
                }
            }
            ("GET", "/api/user") => (
                200,
                r#"{"login":"alice","name":"Alice","avatar_url":"https://example.com/a.png"}"#.to_string(),
            ),
            _ => (404, r#"{"message":"not found"}"#.to_string()),
        });
        let client = client_for(&server);
        let info = client.start_device_flow("client-id", "repo").unwrap();
        assert_eq!(info.user_code, "ABCD-EFGH");
        assert_eq!(info.interval, 5);

        let first = client.poll_device_flow("client-id", "dev123").unwrap();
        assert_eq!(first, DevicePollOutcome::Pending);

        let second = client.poll_device_flow("client-id", "dev123").unwrap();
        match second {
            DevicePollOutcome::Authorized { token, user } => {
                assert_eq!(user.login, "alice");
                assert_eq!(token.account_login, "alice");
                assert_eq!(token.hint(), "gho_••••1234");
                assert_eq!(token.scopes.as_deref(), Some("repo"));
                assert!(token.expires_at.is_none());
            }
            other => panic!("unexpected outcome: {other:?}"),
        }
    }

    #[test]
    fn device_flow_handles_errors() {
        let server = MockServer::start(|_method, path, _body| match path {
            "/login/oauth/access_token" => (
                200,
                r#"{"error":"device_flow_disabled"}"#.to_string(),
            ),
            _ => (404, r#"{"message":"not found"}"#.to_string()),
        });
        let client = client_for(&server);
        match client.poll_device_flow("client-id", "dev").unwrap() {
            DevicePollOutcome::Error(message) => assert!(message.contains("Device Flow")),
            other => panic!("unexpected outcome: {other:?}"),
        }
        let err = client.start_device_flow("bad", "repo").unwrap_err().to_string();
        assert!(err.contains("404"));
    }
}
