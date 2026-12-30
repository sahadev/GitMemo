use anyhow::{anyhow, bail, Context, Result};
use console::style;
use gitmemo_core::auth::{
    gitee, github, AuthClient, KeyringStore, Provider, RepoInfo, TokenSet,
};
use gitmemo_core::services::onboarding;
use gitmemo_core::storage;
use gitmemo_core::utils::config::Config;
use std::io::IsTerminal;
use std::net::TcpListener;
use std::process::Command;
use std::time::Duration;

use crate::cli::AuthAction;

pub fn cmd_auth(action: AuthAction) -> Result<()> {
    match action {
        AuthAction::Github {
            client_id,
            repo,
            create_repo,
            no_browser,
        } => github_login(client_id, repo, create_repo, no_browser),
        AuthAction::Gitee {
            client_id,
            callback_bind,
            repo,
            create_repo,
            no_browser,
            timeout_secs,
        } => gitee_login(
            client_id,
            callback_bind,
            repo,
            create_repo,
            no_browser,
            timeout_secs,
        ),
        AuthAction::Status => auth_status(),
        AuthAction::Logout { provider } => auth_logout(provider),
    }
}

fn resolve_option(flag: Option<String>, env_key: &str) -> Option<String> {
    flag.map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .or_else(|| {
            std::env::var(env_key)
                .ok()
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty())
        })
}

fn github_login(
    client_id: Option<String>,
    repo_name: String,
    create_repo: bool,
    no_browser: bool,
) -> Result<()> {
    let client_id = resolve_option(client_id, "GITMEMO_GITHUB_CLIENT_ID")
        .or_else(|| {
            let builtin = gitmemo_core::auth::DEFAULT_GITHUB_CLIENT_ID.trim();
            if builtin.is_empty() {
                None
            } else {
                Some(builtin.to_string())
            }
        })
        .ok_or_else(|| {
            anyhow!("缺少 GitHub OAuth App Client ID：传 --client-id 或设置 GITMEMO_GITHUB_CLIENT_ID")
        })?;
    let client = AuthClient::new();
    let info = client.start_device_flow(&client_id, "repo")?;

    println!();
    println!("  {}", style("GitHub 设备授权").bold().cyan());
    println!("  1. 在浏览器打开：{}", style(&info.verification_uri).underlined());
    println!(
        "  2. 输入配对码：{}",
        style(&info.user_code).bold().yellow()
    );
    println!("  {}", style("等待你在 GitHub 上确认授权…").dim());
    if !no_browser {
        open_browser(&info.verification_uri);
    }

    let mut interval = info.interval.max(1);
    let deadline = std::time::Instant::now() + Duration::from_secs(info.expires_in.max(60));
    loop {
        if std::time::Instant::now() >= deadline {
            bail!("GitHub 配对码已过期，请重新运行 auth github");
        }
        std::thread::sleep(Duration::from_secs(interval));
        match client.poll_device_flow(&client_id, &info.device_code)? {
            github::DevicePollOutcome::Pending => continue,
            github::DevicePollOutcome::SlowDown { interval: next } => {
                interval = next.max(1);
                continue;
            }
            github::DevicePollOutcome::AccessDenied => {
                bail!("你在 GitHub 上取消了授权")
            }
            github::DevicePollOutcome::Expired => {
                bail!("GitHub 配对码已过期，请重新运行 auth github")
            }
            github::DevicePollOutcome::Error(message) => bail!("{message}"),
            github::DevicePollOutcome::Authorized { token, user } => {
                let store = KeyringStore::new();
                token.store(&store)?;
                println!();
                println!(
                    "  {} 已登录 GitHub：{}（token {}，已存入系统钥匙串）",
                    style("✓").green(),
                    style(format!("@{}", user.login)).bold(),
                    token.hint()
                );
                finish_login(&client, &token, &repo_name, create_repo)?;
                return Ok(());
            }
        }
    }
}

fn gitee_login(
    client_id: Option<String>,
    callback_bind: String,
    repo_name: String,
    create_repo: bool,
    no_browser: bool,
    timeout_secs: u64,
) -> Result<()> {
    let client_id = resolve_option(client_id, "GITMEMO_GITEE_CLIENT_ID").ok_or_else(|| {
        anyhow!("缺少 Gitee OAuth App Client ID：传 --client-id 或设置 GITMEMO_GITEE_CLIENT_ID")
    })?;
    let client_secret = match resolve_option(None, "GITMEMO_GITEE_CLIENT_SECRET") {
        Some(secret) => secret,
        None if std::io::stdin().is_terminal() => dialoguer::Password::new()
            .with_prompt("Gitee Client Secret")
            .interact()
            .context("读取 Gitee Client Secret 失败")?,
        None => bail!("缺少 Gitee Client Secret：设置环境变量 GITMEMO_GITEE_CLIENT_SECRET"),
    };

    let callback_bind = callback_bind.trim().to_string();
    let listener = TcpListener::bind(&callback_bind)
        .with_context(|| format!("无法监听回调地址 {callback_bind}（端口可能被占用）"))?;
    let redirect_uri = format!("http://{callback_bind}/oauth/gitee/callback");
    let client = AuthClient::new();
    let state = gitee::generate_state();
    let url = gitee::authorize_url(
        client.endpoints().gitee_oauth_base(),
        &client_id,
        &redirect_uri,
        &state,
        gitee::DEFAULT_SCOPES,
    );

    println!();
    println!("  {}", style("Gitee OAuth 授权").bold().cyan());
    println!("  在浏览器完成授权（回调到 {redirect_uri}）：");
    println!("  {}", style(&url).underlined());
    println!("  {}", style("等待 Gitee 回调…").dim());
    if !no_browser {
        open_browser(&url);
    }

    let code = gitee::wait_for_callback(&listener, &state, Duration::from_secs(timeout_secs.max(30)))?;
    let token = client.gitee_exchange_code(&client_id, &client_secret, &code, &redirect_uri)?;
    let store = KeyringStore::new();
    token.store(&store)?;
    println!();
    println!(
        "  {} 已登录 Gitee：{}（token {}，已存入系统钥匙串）",
        style("✓").green(),
        style(format!("@{}", token.account_login)).bold(),
        token.hint()
    );
    finish_login(&client, &token, &repo_name, create_repo)?;
    Ok(())
}

fn finish_login(
    client: &AuthClient,
    token: &TokenSet,
    repo_name: &str,
    create_repo: bool,
) -> Result<()> {
    match onboarding::resolve_or_create_repo(client, token, repo_name, create_repo)? {
        None => {
            println!(
                "  {} 未找到名为 {} 的私有仓库；加 --create-repo 可自动创建并初始化同步，或用 --repo 指定名称。",
                style("!").yellow(),
                style(repo_name).bold()
            );
        }
        Some((repo, created)) => {
            if created {
                print_repo("已创建私有仓库", &repo);
            } else {
                print_repo("发现已有私有仓库", &repo);
            }
            let sync_dir = storage::files::sync_dir();
            let lang = Config::load(&Config::config_path())
                .map(|config| config.lang)
                .unwrap_or_else(|_| "zh".to_string());
            match onboarding::attach_remote(&sync_dir, &repo, &lang) {
                Ok(outcome) => {
                    if outcome.initialized_local && outcome.pulled {
                        println!(
                            "  {} 已接入本地仓库 {}：已从远端拉取",
                            style("✓").green(),
                            style(sync_dir.display().to_string()).bold()
                        );
                    } else if outcome.initialized_local {
                        println!(
                            "  {} 已接入本地仓库 {}：远端为空，已创建初始提交并推送",
                            style("✓").green(),
                            style(sync_dir.display().to_string()).bold()
                        );
                    } else {
                        println!(
                            "  {} 已接入本地仓库 {}：已同步并合并远端提交",
                            style("✓").green(),
                            style(sync_dir.display().to_string()).bold()
                        );
                    }
                }
                Err(err) => {
                    println!(
                        "  {} 授权成功，但接入本地仓库失败：{err}",
                        style("!").yellow()
                    );
                    return Err(err);
                }
            }
        }
    }
    Ok(())
}

fn print_repo(prefix: &str, repo: &RepoInfo) {
    println!("  {} {}：{}", style("→").cyan(), prefix, style(&repo.full_name).bold());
    println!("    网页：{}", repo.html_url);
    println!("    克隆：{}", repo.clone_url);
}

fn auth_status() -> Result<()> {
    let store = KeyringStore::new();
    println!();
    println!("  {}", style("OAuth 登录状态").bold().cyan());
    for provider in [Provider::GitHub, Provider::Gitee] {
        match TokenSet::load(provider, &store) {
            Ok(Some(token)) => {
                println!(
                    "  {} {}：@{} · token {} · scopes {} · refresh {}",
                    style("✓").green(),
                    provider.label(),
                    token.account_login,
                    token.hint(),
                    token.scopes.as_deref().unwrap_or("-"),
                    if token.refresh_token.is_some() { "有" } else { "无" }
                );
            }
            Ok(None) => {
                println!("  {} {}：未登录", style("·").dim(), provider.label());
            }
            Err(err) => {
                println!("  {} {}：读取钥匙串失败（{err}）", style("!").yellow(), provider.label());
            }
        }
    }
    Ok(())
}

fn auth_logout(provider: Option<String>) -> Result<()> {
    let store = KeyringStore::new();
    let providers: Vec<Provider> = match provider {
        Some(value) => vec![
            Provider::parse(&value)
                .ok_or_else(|| anyhow!("不支持的 provider：{value}（可选 github / gitee）"))?,
        ],
        None => vec![Provider::GitHub, Provider::Gitee],
    };
    for item in providers {
        TokenSet::delete(item, &store)?;
        println!("  {} 已清除 {} 的 OAuth 凭据", style("✓").green(), item.label());
    }
    Ok(())
}

fn open_browser(url: &str) -> bool {
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(url).status();
    #[cfg(target_os = "windows")]
    let result = Command::new("cmd").args(["/C", "start", "", url]).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(url).status();
    result.map(|status| status.success()).unwrap_or(false)
}
