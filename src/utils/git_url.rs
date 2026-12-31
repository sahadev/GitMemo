//! Validation helpers for git remote URLs and branch names.

use url::Url;

/// Validate a user-supplied git remote URL.
///
/// Accepted forms:
/// - `http://host/path` / `https://host/path`
/// - `ssh://[user@]host[:port]/path`
/// - scp-like `user@host:path`
///
/// Returns the trimmed URL on success.
pub fn validate_git_remote_url(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("Remote URL is empty".to_string());
    }
    if trimmed.chars().any(|ch| ch.is_control() || ch.is_whitespace()) {
        return Err("Invalid remote URL".to_string());
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        let parsed = Url::parse(trimmed).map_err(|e| format!("Invalid remote URL: {e}"))?;
        if parsed.host_str().unwrap_or("").is_empty() {
            return Err("Invalid remote URL: missing host".to_string());
        }
        let path = parsed.path().trim_matches('/');
        if path.is_empty() {
            return Err("Invalid remote URL: missing repository path".to_string());
        }
        if parsed.username().is_empty() && parsed.password().is_some() {
            return Err("Invalid remote URL".to_string());
        }
        return Ok(trimmed.to_string());
    }
    if let Some(rest) = trimmed.strip_prefix("ssh://") {
        let parsed = Url::parse(trimmed).map_err(|e| format!("Invalid remote URL: {e}"))?;
        if parsed.host_str().unwrap_or("").is_empty() {
            return Err("Invalid remote URL: missing host".to_string());
        }
        if parsed.path().trim_matches('/').is_empty() {
            return Err("Invalid remote URL: missing repository path".to_string());
        }
        if rest.is_empty() {
            return Err("Invalid remote URL".to_string());
        }
        return Ok(trimmed.to_string());
    }
    // scp-like syntax: user@host:path
    if let Some((user_host, path)) = trimmed.split_once(':') {
        let Some((user, host)) = user_host.split_once('@') else {
            return Err("Unsupported remote URL scheme".to_string());
        };
        if user.is_empty()
            || host.is_empty()
            || host.contains(['/', '\\', '@'])
            || path.trim_matches('/').is_empty()
            || path.starts_with('/') && path.trim_matches('/').is_empty()
        {
            return Err("Invalid SSH remote URL".to_string());
        }
        if path.starts_with(':') || path.contains(['\n', '\r']) {
            return Err("Invalid SSH remote URL".to_string());
        }
        return Ok(trimmed.to_string());
    }
    Err("Unsupported remote URL (use https://, ssh://, or git@host:path)".to_string())
}

/// Validate a git branch name using the same invariants as `git check-ref-format`.
pub fn validate_branch_name(input: &str) -> Result<String, String> {
    let name = input.trim();
    if name.is_empty() {
        return Err("Branch name is empty".to_string());
    }
    if name.len() > 200 {
        return Err("Branch name is too long".to_string());
    }
    if name.starts_with('-') || name.starts_with('/') || name.ends_with('/') {
        return Err("Invalid branch name".to_string());
    }
    if name.ends_with('.') || name.ends_with(".lock") {
        return Err("Invalid branch name".to_string());
    }
    if name == "@" || name.contains("..") || name.contains("@{") || name.contains("//") {
        return Err("Invalid branch name".to_string());
    }
    if name
        .chars()
        .any(|ch| ch.is_control() || ch.is_whitespace() || matches!(ch, '~' | '^' | ':' | '?' | '*' | '[' | '\\'))
    {
        return Err("Invalid branch name".to_string());
    }
    for component in name.split('/') {
        if component.is_empty()
            || component.starts_with('.')
            || component.ends_with('.')
            || component.ends_with(".lock")
        {
            return Err("Invalid branch name".to_string());
        }
    }
    Ok(name.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_https_ssh_and_scp_remotes() {
        assert_eq!(
            validate_git_remote_url(" https://github.com/user/repo.git ").unwrap(),
            "https://github.com/user/repo.git"
        );
        assert!(validate_git_remote_url("http://git.example.com/team/repo").is_ok());
        assert!(validate_git_remote_url("ssh://git@github.com/user/repo.git").is_ok());
        assert!(validate_git_remote_url("git@github.com:user/repo.git").is_ok());
    }

    #[test]
    fn rejects_unsupported_or_incomplete_remotes() {
        assert!(validate_git_remote_url("").is_err());
        assert!(validate_git_remote_url("ftp://example.com/repo.git").is_err());
        assert!(validate_git_remote_url("https://github.com").is_err());
        assert!(validate_git_remote_url("https://github.com/").is_err());
        assert!(validate_git_remote_url("/local/path/repo").is_err());
        assert!(validate_git_remote_url("github.com:user/repo.git").is_err());
        assert!(validate_git_remote_url("git@github.com:").is_err());
        assert!(validate_git_remote_url("https://github.com/a b/repo").is_err());
    }

    #[test]
    fn validates_branch_names() {
        assert_eq!(validate_branch_name(" main ").unwrap(), "main");
        assert!(validate_branch_name("feature/sync-v2").is_ok());
        assert!(validate_branch_name("").is_err());
        assert!(validate_branch_name("-bad").is_err());
        assert!(validate_branch_name("bad..name").is_err());
        assert!(validate_branch_name("bad name").is_err());
        assert!(validate_branch_name("feature/.hidden").is_err());
        assert!(validate_branch_name("main.lock").is_err());
        assert!(validate_branch_name("a//b").is_err());
    }
}
