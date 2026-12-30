//! Gitee OAuth 2.0 Authorization Code flow with a loopback callback.

use super::{
    api_error_message, expiry_from_now, percent_decode, percent_encode, AuthClient, Provider,
    TokenSet,
};
use anyhow::{anyhow, bail, Context, Result};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const DEFAULT_SCOPES: &str = "projects user_info";

/// Build the Gitee authorization URL the user's browser should open.
pub fn authorize_url(
    oauth_base: &str,
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    scopes: &str,
) -> String {
    format!(
        "{}/oauth/authorize?client_id={}&redirect_uri={}&response_type=code&state={}&scope={}",
        oauth_base.trim_end_matches('/'),
        percent_encode(client_id),
        percent_encode(redirect_uri),
        percent_encode(state),
        percent_encode(scopes)
    )
}

/// Unguessable OAuth state value without pulling in a random-number dependency.
pub fn generate_state() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    let thread_id = format!("{:?}", std::thread::current().id());
    let seed = format!("{nanos}:{pid}:{thread_id}");
    let digest = Sha256::digest(seed.as_bytes());
    let mut out = String::with_capacity(32);
    for byte in digest.iter().take(16) {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

/// Wait for the Gitee loopback redirect on `127.0.0.1`, validate `state`, return `code`.
pub fn wait_for_callback(
    listener: &TcpListener,
    expected_state: &str,
    timeout: Duration,
) -> Result<String> {
    listener
        .set_nonblocking(true)
        .context("设置回调监听为非阻塞失败")?;
    let deadline = Instant::now() + timeout;
    loop {
        if Instant::now() >= deadline {
            bail!("等待 Gitee 授权回调超时，请重新发起授权");
        }
        match listener.accept() {
            Ok((stream, _addr)) => {
                match handle_callback_connection(stream, expected_state) {
                    CallbackResult::Code(code) => return Ok(code),
                    CallbackResult::Ignored => continue,
                    CallbackResult::Failed(message) => bail!(message),
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(err) => {
                return Err(anyhow!("接收授权回调失败：{err}"));
            }
        }
    }
}

enum CallbackResult {
    Code(String),
    Ignored,
    Failed(String),
}

fn handle_callback_connection(mut stream: TcpStream, expected_state: &str) -> CallbackResult {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let mut buf = Vec::new();
    let mut tmp = [0u8; 2048];
    loop {
        match stream.read(&mut tmp) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() > 16 * 1024 {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    let request = String::from_utf8_lossy(&buf);
    let first_line = request.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    if method != "GET" || !path.starts_with("/oauth/gitee/callback") {
        let _ = respond_html(&mut stream, 404, "Not found", "未找到回调路径。");
        return CallbackResult::Ignored;
    }
    let mut code: Option<String> = None;
    let mut state: Option<String> = None;
    let mut error: Option<String> = None;
    let mut error_description: Option<String> = None;
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let value = percent_decode(value);
        match key {
            "code" => code = Some(value),
            "state" => state = Some(value),
            "error" => error = Some(value),
            "error_description" => error_description = Some(value),
            _ => {}
        }
    }
    if let Some(error) = error {
        let detail = error_description.unwrap_or_else(|| error.clone());
        let _ = respond_html(
            &mut stream,
            200,
            "授权未完成",
            &format!("Gitee 返回错误：{}。可以关闭此页面回到终端。", escape_html(&detail)),
        );
        return CallbackResult::Failed(format!("Gitee 授权被拒绝或失败：{detail}"));
    }
    if state.as_deref() != Some(expected_state) {
        let _ = respond_html(
            &mut stream,
            400,
            "授权校验失败",
            "OAuth state 不匹配，请重新发起授权。",
        );
        return CallbackResult::Failed("OAuth state 校验失败".to_string());
    }
    let Some(code) = code.filter(|value| !value.is_empty()) else {
        let _ = respond_html(&mut stream, 400, "缺少授权码", "回调里没有 code 参数。");
        return CallbackResult::Failed("Gitee 回调缺少 code 参数".to_string());
    };
    let _ = respond_html(
        &mut stream,
        200,
        "GitMemo 授权完成",
        "已收到 Gitee 授权码，可以关闭此页面回到终端。",
    );
    CallbackResult::Code(code)
}

fn respond_html(stream: &mut TcpStream, status: u16, title: &str, message: &str) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        _ => "Not Found",
    };
    let body = format!(
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>{}</title><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"></head><body style=\"font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f3f2ee;color:#0f1115\"><div style=\"background:#fff;border:1px solid #e7e4dd;border-radius:18px;padding:28px 32px;max-width:420px;text-align:center\"><h2 style=\"margin:0 0 10px;font-size:20px\">{}</h2><p style=\"margin:0;color:#5b616c;line-height:1.6;font-size:14px\">{}</p></div></body></html>",
        escape_html(title),
        escape_html(title),
        escape_html(message)
    );
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    );
    stream.write_all(response.as_bytes())?;
    let _ = stream.flush();
    Ok(())
}

fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

impl AuthClient {
    /// Exchange the callback `code` for a Gitee access token and fetch the user.
    pub fn gitee_exchange_code(
        &self,
        client_id: &str,
        client_secret: &str,
        code: &str,
        redirect_uri: &str,
    ) -> Result<TokenSet> {
        let url = format!("{}/oauth/token", self.endpoints.gitee_oauth_base());
        let headers = [
            ("Accept", "application/json"),
            ("User-Agent", "gitmemo"),
        ];
        let form = [
            ("grant_type", "authorization_code"),
            ("code", code),
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("redirect_uri", redirect_uri),
        ];
        let resp = self.post_form_json(&url, &headers, &form)?;
        if resp.status != 200 || resp.body.get("access_token").is_none() {
            bail!(
                "用 code 换取 Gitee access_token 失败（HTTP {}）：{}",
                resp.status,
                api_error_message(&resp.body)
            );
        }
        let access_token = resp
            .body
            .get("access_token")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();
        if access_token.is_empty() {
            bail!("Gitee 返回了空的 access_token");
        }
        let user = self.fetch_user(Provider::Gitee, &access_token)?;
        Ok(TokenSet {
            provider: Provider::Gitee,
            access_token,
            refresh_token: resp
                .body
                .get("refresh_token")
                .and_then(|v| v.as_str())
                .map(ToOwned::to_owned),
            expires_at: expiry_from_now(resp.body.get("expires_in").and_then(|v| v.as_i64())),
            refresh_expires_at: None,
            scopes: resp
                .body
                .get("scope")
                .and_then(|v| v.as_str())
                .map(ToOwned::to_owned)
                .or_else(|| Some(DEFAULT_SCOPES.to_string())),
            token_type: resp
                .body
                .get("token_type")
                .and_then(|v| v.as_str())
                .unwrap_or("bearer")
                .to_string(),
            account_login: user.login,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::test_support::MockServer;
    use crate::auth::Endpoints;
    use std::thread;

    #[test]
    fn authorize_url_encodes_parameters() {
        let url = authorize_url(
            "https://gitee.com/",
            "cid",
            "http://127.0.0.1:8787/oauth/gitee/callback",
            "state-1",
            DEFAULT_SCOPES,
        );
        assert!(url.starts_with("https://gitee.com/oauth/authorize?"));
        assert!(url.contains("response_type=code"));
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A8787%2Foauth%2Fgitee%2Fcallback"));
        assert!(url.contains("scope=projects%20user_info"));
    }

    #[test]
    fn loopback_callback_returns_code() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = thread::spawn(move || {
            let mut stream = TcpStream::connect(addr).unwrap();
            stream
                .write_all(
                    b"GET /oauth/gitee/callback?code=the-code&state=state-1 HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
                )
                .unwrap();
            let mut response = String::new();
            stream.read_to_string(&mut response).unwrap();
            assert!(response.contains("200 OK"));
            assert!(response.contains("GitMemo 授权完成"));
        });
        let code = wait_for_callback(&listener, "state-1", Duration::from_secs(3)).unwrap();
        assert_eq!(code, "the-code");
        client.join().unwrap();
    }

    #[test]
    fn loopback_callback_rejects_bad_state() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let client = thread::spawn(move || {
            let mut stream = TcpStream::connect(addr).unwrap();
            stream
                .write_all(
                    b"GET /oauth/gitee/callback?code=the-code&state=wrong HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
                )
                .unwrap();
            let mut response = String::new();
            let _ = stream.read_to_string(&mut response);
            assert!(response.contains("400 Bad Request"));
        });
        let err = wait_for_callback(&listener, "state-1", Duration::from_secs(3)).unwrap_err();
        assert!(err.to_string().contains("state"));
        client.join().unwrap();
    }

    #[test]
    fn exchange_code_persists_refresh_fields() {
        let server = MockServer::start(|_method, path, _body| match path.split('?').next().unwrap_or(path) {
            "/oauth/token" => (
                200,
                r#"{"access_token":"gitee_token_123456","refresh_token":"gitee_refresh_1","expires_in":86400,"scope":"projects user_info","token_type":"bearer"}"#.to_string(),
            ),
            "/api/user" => (
                200,
                r#"{"login":"bob","name":"Bob"}"#.to_string(),
            ),
            _ => (404, r#"{"message":"not found"}"#.to_string()),
        });
        let client = AuthClient::with_endpoints(Endpoints {
            github_api: "http://127.0.0.1:9".to_string(),
            github_login: "http://127.0.0.1:9".to_string(),
            gitee_api: format!("{}/api", server.base),
            gitee_oauth: server.base.clone(),
        });
        let token = client
            .gitee_exchange_code("cid", "secret", "code", "http://127.0.0.1:8787/oauth/gitee/callback")
            .unwrap();
        assert_eq!(token.provider, Provider::Gitee);
        assert_eq!(token.account_login, "bob");
        assert_eq!(token.hint(), "gite••••3456");
        assert_eq!(token.refresh_token.as_deref(), Some("gitee_refresh_1"));
        assert!(token.expires_at.is_some());
    }
}
