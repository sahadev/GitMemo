use anyhow::{bail, Context, Result};
use console::style;
use gitmemo_core::auth::{Provider, TokenSet};
use gitmemo_core::storage::{files, git, pending_images};
use gitmemo_core::utils::config::Config;
use std::path::{Path, PathBuf};

pub fn cmd_doctor(sync_dir: &Path) -> Result<()> {
    println!();
    println!("  {}", style("GitMemo Doctor").bold().cyan());
    println!();

    let repo_exists = sync_dir.exists();
    println!(
        "  {}：{} {}",
        style("内容仓库").bold(),
        sync_dir.display(),
        if repo_exists {
            style("✓").green().to_string()
        } else {
            style("未初始化").yellow().to_string()
        }
    );
    if !repo_exists {
        return Ok(());
    }

    let target = files::metadata_dir_target(sync_dir);
    let legacy = sync_dir.join(".metadata");
    let state_in_appdata = target != legacy;
    println!(
        "  {}：{}（{}）",
        style("状态目录").bold(),
        target.display(),
        if state_in_appdata {
            if legacy.exists() && !target.exists() {
                "待迁移：当前仍在 .metadata，下次运行会自动迁移"
            } else if target.exists() {
                "应用数据目录 ✓"
            } else {
                "尚未创建"
            }
        } else {
            "自定义仓库沿用 <repo>/.metadata"
        }
    );

    let config_path = target.join("config.toml");
    let legacy_config = legacy.join("config.toml");
    let (config_file, config_source) = if config_path.exists() {
        (Some(config_path), "状态目录")
    } else if legacy_config.exists() {
        (Some(legacy_config), "旧 .metadata")
    } else {
        (None, "无")
    };
    if let Some(path) = config_file {
        match Config::load(&path) {
            Ok(config) => {
                println!(
                    "  配置：{}（{}）· remote={} · branch={}",
                    path.display(),
                    config_source,
                    if config.git.remote.is_empty() {
                        "(local-only)"
                    } else {
                        &config.git.remote
                    },
                    config.git.branch
                );
                if config.git.access_token.is_some() {
                    println!(
                        "  {} 旧配置中仍含明文 access_token（建议改用 gitmemo auth 让它进入系统钥匙串）",
                        style("!").yellow()
                    );
                }
                if !config.git.remote.is_empty() {
                    match gitmemo_core::auth::Provider::from_https_remote_url(&config.git.remote) {
                        Some(provider) => match TokenSet::load(provider, &gitmemo_core::auth::KeyringStore::new()) {
                            Ok(Some(token)) => println!(
                                "  OAuth 凭据：{} @{} · token {} · refresh {}",
                                provider.label(),
                                token.account_login,
                                token.hint(),
                                if token.refresh_token.is_some() { "有" } else { "无" }
                            ),
                            Ok(None) => println!(
                                "  {} 远端为 {} HTTPS，但钥匙串中没有对应 OAuth token（可运行 gitmemo auth）",
                                style("!").yellow(),
                                provider.label()
                            ),
                            Err(err) => println!("  {} 读取钥匙串失败：{err}", style("!").yellow()),
                        },
                        None => println!("  远端不是已知的 HTTPS OAuth 地址（可能是 SSH 或自定义远端）"),
                    }
                }
            }
            Err(err) => println!("  {} 读取配置失败：{err}", style("!").yellow()),
        }
    } else {
        println!("  {} 未找到 config.toml", style("!").yellow());
    }

    if let Ok(repo) = git2::Repository::open(sync_dir) {
        if let Ok(remote) = repo.find_remote("origin") {
            println!("  Git origin：{}", remote.url().unwrap_or("(none)"));
        }
        let size = git::worktree_content_size(sync_dir);
        let repo_size = git::repository_storage_size(sync_dir);
        println!(
            "  体积：工作区 {:.1} MB · Git 对象 {:.1} MB · 跟踪文件 {} 个",
            size as f64 / 1048576.0,
            repo_size as f64 / 1048576.0,
            git::tracked_file_count(sync_dir)
        );
        if let Ok((ahead, behind)) = git::ahead_behind(sync_dir) {
            println!("  同步状态：领先 {ahead} · 落后 {behind}");
        }
    } else {
        println!("  {} 无法打开本地 Git 仓库", style("!").yellow());
    }

    match pending_images::list_checked(sync_dir) {
        Ok(list) => println!("  待同步图片：{} 个（默认不进入提交）", list.len()),
        Err(err) => println!("  {} 待同步图片登记读取失败：{err}", style("!").yellow()),
    }

    let db_path = target.join("index.db");
    if db_path.exists() {
        let size = std::fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);
        println!(
            "  搜索索引：{}（{:.1} MB，可删除后 gitmemo reindex 重建）",
            db_path.display(),
            size as f64 / 1048576.0
        );
    } else {
        println!("  搜索索引：尚未创建（首次启动或 gitmemo reindex 时生成）");
    }

    let backups = config_backups(sync_dir).len();
    println!("  配置备份：{backups} 份（.backups/config.toml.pre-1.5-*.bak）");
    println!();
    Ok(())
}

pub fn cmd_migrate(sync_dir: &Path, dry_run: bool, rollback: bool) -> Result<()> {
    if rollback {
        return rollback_migration(sync_dir);
    }
    let target = files::metadata_dir_target(sync_dir);
    let legacy = sync_dir.join(".metadata");
    let config_path = target.join("config.toml");
    let legacy_config = legacy.join("config.toml");

    if dry_run {
        println!();
        println!("  {}", style("GitMemo 1.5 迁移（dry-run）").bold().cyan());
        println!("  内容仓库：{}", sync_dir.display());
        println!(
            "  状态目录：{} → {}{}",
            legacy.display(),
            target.display(),
            if legacy.exists() && !target.exists() {
                "（将迁移）"
            } else if target.exists() {
                "（已在新位置）"
            } else {
                "（无旧状态）"
            }
        );
        let cfg_file = if config_path.exists() {
            Some(&config_path)
        } else if legacy_config.exists() {
            Some(&legacy_config)
        } else {
            None
        };
        match cfg_file.and_then(|p| Config::load(p).ok()) {
            Some(config) => {
                println!(
                    "  配置：remote={} · branch={} · ssh_key={}",
                    if config.git.remote.is_empty() {
                        "(local-only)"
                    } else {
                        &config.git.remote
                    },
                    config.git.branch,
                    config.git.ssh_key_path.as_deref().unwrap_or("-")
                );
                if let Some(https) = ssh_to_https(&config.git.remote) {
                    let has_token = Provider::from_https_remote_url(&https)
                        .and_then(|p| TokenSet::load(p, &gitmemo_core::auth::KeyringStore::new()).ok().flatten())
                        .is_some();
                    println!(
                        "  SSH 远端可转为 HTTPS：{}（钥匙串 token：{}）",
                        https,
                        if has_token { "有" } else { "无，需先 gitmemo auth" }
                    );
                }
            }
            None => println!("  配置：未找到"),
        }
        println!("  dry-run 未修改任何文件");
        println!();
        return Ok(());
    }

    println!();
    println!("  {}", style("GitMemo 1.5 迁移").bold().cyan());
    if sync_dir == files::sync_dir() && legacy.exists() && !target.exists() {
        println!("  迁移状态目录：{} → {}", legacy.display(), target.display());
    }
    // Trigger legacy state-directory migration (idempotent).
    let state_dir = files::metadata_dir(sync_dir);
    let config_path = state_dir.join("config.toml");
    if !config_path.exists() {
        println!(
            "  {} 未找到 config.toml：{} 需要先运行 gitmemo auth <github|gitee>",
            style("!").yellow(),
            sync_dir.display()
        );
        return Ok(());
    }
    let mut config = Config::load(&config_path)?;
    if let Some(https) = ssh_to_https(&config.git.remote) {
        let has_token = Provider::from_https_remote_url(&https)
            .and_then(|p| TokenSet::load(p, &gitmemo_core::auth::KeyringStore::new()).ok().flatten())
            .is_some();
        if !has_token {
            println!(
                "  {} 远端为 SSH；请先运行 gitmemo auth github 或 gitmemo auth gitee 完成 OAuth 授权，再重跑 migrate",
                style("!").yellow()
            );
            return Ok(());
        }
        config.git.remote = https;
        config.git.ssh_key_path = None;
        config.save(&config_path)?;
        println!("  {} 远端已切换为 HTTPS（使用系统钥匙串 OAuth token）", style("✓").green());
    }
    println!("  {} 状态目录（config/index/缩略图）已使用：{}", style("✓").green(), state_dir.display());
    println!("  内容仓库历史未改写；索引路径已切换（旧索引会在首次启动自动重建）");
    println!();
    Ok(())
}

fn rollback_migration(sync_dir: &Path) -> Result<()> {
    let backups = config_backups(sync_dir);
    let Some(latest) = backups.last() else {
        bail!("没有找到 config.toml.pre-1.5-*.bak 备份，无法回滚");
    };
    let legacy = sync_dir.join(".metadata");
    if sync_dir == files::sync_dir() {
        let state_dir = files::metadata_dir_target(sync_dir);
        if state_dir != legacy && state_dir.is_dir() && !legacy.exists() {
            if let Some(parent) = legacy.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            if std::fs::rename(&state_dir, &legacy).is_err() {
                copy_dir_recursive(&state_dir, &legacy)?;
                let _ = std::fs::remove_dir_all(&state_dir);
            }
            println!("  状态目录已移回：{}", legacy.display());
        }
    }
    std::fs::create_dir_all(&legacy)?;
    std::fs::copy(latest, legacy.join("config.toml"))
        .with_context(|| format!("恢复配置失败：{}", latest.display()))?;
    println!("  {} 已恢复配置备份：{}", style("✓").green(), latest.display());
    println!("  内容仓库未做任何改动；1.0 可重新读取 ~/.gitmemo/.metadata");
    Ok(())
}

fn config_backups(sync_dir: &Path) -> Vec<PathBuf> {
    let dir = sync_dir.join(".backups");
    let mut list: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .map(|entry| entry.path())
                .filter(|path| {
                    path.file_name()
                        .and_then(|name| name.to_str())
                        .map(|name| name.starts_with("config.toml.pre-1.5-") && name.ends_with(".bak"))
                        .unwrap_or(false)
                })
                .collect()
        })
        .unwrap_or_default();
    list.sort();
    list
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let dest = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir_recursive(&entry.path(), &dest)?;
        } else {
            std::fs::copy(entry.path(), dest)?;
        }
    }
    Ok(())
}

fn ssh_to_https(url: &str) -> Option<String> {
    let trimmed = url.trim();
    let (host, path) = if let Some(rest) = trimmed.strip_prefix("git@") {
        let (host, path) = rest.split_once(':')?;
        (host, path)
    } else if let Some(rest) = trimmed.strip_prefix("ssh://git@") {
        let (host, path) = rest.split_once('/')?;
        (host, path)
    } else {
        return None;
    };
    let path = path.trim_start_matches('/');
    if host.is_empty() || path.is_empty() {
        return None;
    }
    let path = if path.ends_with(".git") {
        path.to_string()
    } else {
        format!("{path}.git")
    };
    Some(format!("https://{host}/{path}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_ssh_remotes_to_https() {
        assert_eq!(
            ssh_to_https("git@github.com:alice/gitmemo-data.git").as_deref(),
            Some("https://github.com/alice/gitmemo-data.git")
        );
        assert_eq!(
            ssh_to_https("git@gitee.com:alice/gitmemo-data").as_deref(),
            Some("https://gitee.com/alice/gitmemo-data.git")
        );
        assert_eq!(
            ssh_to_https("https://github.com/alice/gitmemo-data.git"),
            None
        );
    }
}
