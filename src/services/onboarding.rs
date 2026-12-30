//! 1.5 onboarding: login-as-init.
//!
//! Given a stored OAuth token, discover (or explicitly create) the private GitMemo
//! repository and attach the local `~/.gitmemo` repository to it over HTTPS.

use anyhow::{anyhow, Context, Result};
use std::path::Path;

use crate::auth::{AuthClient, RepoInfo, TokenSet};
use crate::storage::git;
use crate::utils::config::{Config, GitConfig};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectOutcome {
    pub repo: RepoInfo,
    pub repo_created: bool,
    pub initialized_local: bool,
    pub pulled: bool,
}

/// Discover the repository under the authenticated account; optionally create a
/// private one when none exists. Returns `Ok(None)` when nothing is found and
/// creation was not requested.
pub fn resolve_or_create_repo(
    client: &AuthClient,
    token: &TokenSet,
    repo_name: &str,
    create_if_missing: bool,
) -> Result<Option<(RepoInfo, bool)>> {
    let repos = client.list_repos(token.provider, &token.access_token)?;
    if let Some(repo) = repos.iter().find(|repo| repo.is_match_for(repo_name)).cloned() {
        return Ok(Some((repo, false)));
    }
    // Existing GitMemo users may have a 1.0 repo under an older name (e.g. gitmemo-doc-2).
    // Attach to a single unambiguous private GitHub/Gitee repo containing "gitmemo"
    // instead of silently creating a second empty repository.
    let legacy_candidates: Vec<&RepoInfo> = repos
        .iter()
        .filter(|repo| {
            repo.private
                && (repo.name.to_ascii_lowercase().contains("gitmemo")
                    || repo
                        .description
                        .as_deref()
                        .map(|desc| desc.to_ascii_lowercase().contains("gitmemo"))
                        .unwrap_or(false))
        })
        .collect();
    if legacy_candidates.len() == 1 {
        return Ok(Some((legacy_candidates[0].clone(), false)));
    }
    if !create_if_missing {
        return Ok(None);
    }
    let repo = client.create_private_repo(
        token.provider,
        &token.access_token,
        repo_name,
        "GitMemo personal memory library",
    )?;
    Ok(Some((repo, true)))
}

/// Attach `sync_dir` to `repo` using HTTPS (+ keychain OAuth token) and bring it
/// in sync: an existing remote is cloned; an empty remote gets an initial commit.
pub fn attach_remote(sync_dir: &Path, repo: &RepoInfo, lang: &str) -> Result<ConnectOutcome> {
    let initialized_local = !sync_dir.join(".git").exists();
    let metadata_dir = crate::storage::files::metadata_dir(sync_dir);
    std::fs::create_dir_all(&metadata_dir)
        .with_context(|| format!("创建目录失败：{}", metadata_dir.display()))?;

    let config_path = metadata_dir.join("config.toml");
    if config_path.exists() {
        // Keep a rollback copy of the 1.0 configuration before pointing it at HTTPS/OAuth.
        let backup_dir = sync_dir.join(".backups");
        let _ = std::fs::create_dir_all(&backup_dir);
        let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
        let backup_path = backup_dir.join(format!("config.toml.pre-1.5-{stamp}.bak"));
        let _ = std::fs::copy(&config_path, backup_path);
    }

    let config = Config {
        git: GitConfig {
            remote: repo.clone_url.clone(),
            branch: "main".to_string(),
            ssh_key_path: None,
            // Tokens live in the OS keychain, never in config.toml.
            access_token: None,
        },
        lang: lang.to_string(),
    };
    config.save(&config_path)?;

    git::init_repo(sync_dir, &repo.clone_url)?;
    let pulled = git::pull(sync_dir).with_context(|| {
        format!(
            "从 {} 拉取失败（本地仓库：{}）",
            repo.clone_url,
            sync_dir.display()
        )
    })?;

    if !pulled {
        // Empty remote (newly created repo) — create the standard directory structure.
        crate::storage::files::create_directory_structure(sync_dir)?;
    } else {
        ensure_standard_dirs(sync_dir)?;
    }

    let message = if initialized_local && !pulled {
        "init: gitmemo"
    } else {
        "sync: connect OAuth remote"
    };
    let sync = git::commit_and_push(sync_dir, message)?;
    if let Some(err) = sync.push_error {
        return Err(anyhow!("推送本地仓库失败：{err}"));
    }
    git::setup_tracking(sync_dir, "main");

    Ok(ConnectOutcome {
        repo: repo.clone(),
        repo_created: false,
        initialized_local,
        pulled,
    })
}

/// Full login-as-init: resolve/create the remote repo, then attach the local repo.
pub fn connect_provider_repo(
    sync_dir: &Path,
    token: &TokenSet,
    repo_name: &str,
    create_if_missing: bool,
    lang: &str,
) -> Result<Option<ConnectOutcome>> {
    let client = AuthClient::new();
    let Some((repo, created)) =
        resolve_or_create_repo(&client, token, repo_name, create_if_missing)?
    else {
        return Ok(None);
    };
    let mut outcome = attach_remote(sync_dir, &repo, lang)?;
    outcome.repo_created = created;
    outcome.repo = repo;
    Ok(Some(outcome))
}

fn ensure_standard_dirs(sync_dir: &Path) -> Result<()> {
    for dir in [
        "conversations",
        "favorites/items",
        "notes/manual",
        "notes/scratch",
    ] {
        std::fs::create_dir_all(sync_dir.join(dir))?;
    }
    std::fs::create_dir_all(crate::storage::files::metadata_dir(sync_dir))?;
    let gitignore = sync_dir.join(".gitignore");
    if !gitignore.exists() {
        std::fs::write(&gitignore, ".metadata/\n.ssh/\n.backups/\n")?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn init_bare_with_commit(bare: &Path, work: &Path, file: &str, content: &str) {
        std::fs::create_dir_all(bare).unwrap();
        let status = Command::new("git")
            .args(["init", "--bare", "--initial-branch=main"])
            .arg(bare)
            .status()
            .unwrap();
        assert!(status.success());
        std::fs::create_dir_all(work).unwrap();
        for args in [
            vec!["init", "--initial-branch=main"],
            vec!["config", "user.email", "test@example.com"],
            vec!["config", "user.name", "Test"],
        ] {
            assert!(Command::new("git").args(&args).current_dir(work).status().unwrap().success());
        }
        let target = work.join(file);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(target, content).unwrap();
        assert!(Command::new("git").args(["add", "-A"]).current_dir(work).status().unwrap().success());
        assert!(Command::new("git").args(["commit", "-m", "seed"]).current_dir(work).status().unwrap().success());
        assert!(Command::new("git").args(["remote", "add", "origin"]).arg(bare).current_dir(work).status().unwrap().success());
        assert!(Command::new("git").args(["push", "-u", "origin", "main"]).current_dir(work).status().unwrap().success());
    }

    #[test]
    fn attach_existing_remote_clones_content_and_writes_config() {
        let tmp = tempfile::tempdir().unwrap();
        let bare = tmp.path().join("remote.git");
        let seed = tmp.path().join("seed");
        init_bare_with_commit(&bare, &seed, "notes/welcome.md", "# hello\n");

        let local = tmp.path().join("local");
        let repo = RepoInfo {
            name: "gitmemo-data".to_string(),
            full_name: "tester/gitmemo-data".to_string(),
            clone_url: bare.to_string_lossy().to_string(),
            html_url: "https://example.com/tester/gitmemo-data".to_string(),
            private: true,
            description: None,
        };
        let outcome = attach_remote(&local, &repo, "zh").unwrap();
        assert!(outcome.initialized_local);
        assert!(outcome.pulled);
        assert!(local.join("notes/welcome.md").exists());
        let loaded = Config::load(&crate::storage::files::metadata_dir(&local).join("config.toml")).unwrap();
        assert_eq!(loaded.git.remote, repo.clone_url);
        assert_eq!(loaded.git.branch, "main");
        assert!(loaded.git.access_token.is_none());
    }
}
