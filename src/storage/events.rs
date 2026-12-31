//! Cross-process change notifications.
//!
//! Core defines the change event contract and a small local transport. Callers
//! (CLI, MCP, desktop, tests) talk to each other through this module instead of
//! watching files: core commit operations publish events after a successful
//! commit, and upper layers subscribe to receive them.
//!
//! Dependency direction: upper layers depend on this module; this module never
//! knows about Tauri or any UI.

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ChangeScope {
    Notes,
    Clips,
    Conversations,
    Plans,
    Favorites,
    Imports,
    Config,
    Library,
}

impl ChangeScope {
    pub fn as_str(self) -> &'static str {
        match self {
            ChangeScope::Notes => "notes",
            ChangeScope::Clips => "clips",
            ChangeScope::Conversations => "conversations",
            ChangeScope::Plans => "plans",
            ChangeScope::Favorites => "favorites",
            ChangeScope::Imports => "imports",
            ChangeScope::Config => "config",
            ChangeScope::Library => "library",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeEvent {
    pub scope: ChangeScope,
    pub commit_id: Option<String>,
    pub changed_paths: Vec<String>,
    pub at: String,
}

/// Directory holding the local change-notification endpoint for a library.
///
/// Canonical `~/.gitmemo` uses the per-device app state directory (so the socket
/// is not inside the Git worktree); custom repositories keep it under
/// `<repo>/.metadata`. `GITMEMO_EVENTS_DIR` overrides for tests/tooling.
pub fn events_dir(sync_dir: &Path) -> PathBuf {
    if let Ok(dir) = std::env::var("GITMEMO_EVENTS_DIR") {
        let trimmed = dir.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let canonical = crate::storage::files::sync_dir();
    if sync_dir == canonical {
        crate::storage::files::metadata_dir_target(sync_dir)
    } else {
        sync_dir.join(".metadata")
    }
}

/// Map a repository-relative path to the content scope it belongs to.
pub fn classify_scope(rel_path: &str) -> ChangeScope {
    let normalized = rel_path
        .trim_start_matches("./")
        .replace('\\', "/");
    if normalized.starts_with("clips/") {
        ChangeScope::Clips
    } else if normalized.starts_with("conversations/") {
        ChangeScope::Conversations
    } else if normalized.starts_with("plans/") {
        ChangeScope::Plans
    } else if normalized.starts_with("favorites/") {
        ChangeScope::Favorites
    } else if normalized.starts_with("imports/") || normalized.starts_with("notes/imports/") {
        ChangeScope::Imports
    } else if normalized.starts_with("claude-config/") || normalized.starts_with("cursor-config/") {
        ChangeScope::Config
    } else if normalized.starts_with("notes/") {
        ChangeScope::Notes
    } else {
        ChangeScope::Library
    }
}

/// Distinct scopes touched by a set of changed paths, in first-seen order.
pub fn scopes_for_paths(paths: &[String]) -> Vec<ChangeScope> {
    let mut scopes = Vec::new();
    for path in paths {
        let scope = classify_scope(path);
        if !scopes.contains(&scope) {
            scopes.push(scope);
        }
    }
    scopes
}

fn event_scope_for_paths(paths: &[String]) -> ChangeScope {
    let scopes = scopes_for_paths(paths);
    match scopes.as_slice() {
        [] => ChangeScope::Library,
        [single] => *single,
        _ => ChangeScope::Library,
    }
}

/// Publish a single change event after a successful commit. Best-effort: a
/// missing subscriber or transport failure never fails the commit.
pub fn publish_commit_changes(sync_dir: &Path, commit_id: Option<String>, changed_paths: &[String]) {
    let event = ChangeEvent {
        scope: event_scope_for_paths(changed_paths),
        commit_id,
        changed_paths: changed_paths.to_vec(),
        at: chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false),
    };
    publish_change(sync_dir, &event);
}

/// Publish an event to any subscriber of this library. Fire-and-forget.
pub fn publish_change(sync_dir: &Path, event: &ChangeEvent) {
    let dir = events_dir(sync_dir);
    #[cfg(unix)]
    unix_transport::publish(&dir, event);
    #[cfg(not(unix))]
    tcp_transport::publish(&dir, event);
}

/// Active subscription to change events. Dropping it stops the listener.
pub struct ChangeSubscription {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
    cleanup_path: Option<PathBuf>,
}

impl ChangeSubscription {
    /// Ask the listener thread to stop and wait for it to finish.
    pub fn close(mut self) {
        self.stop_inner();
    }

    fn stop_inner(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
        if let Some(path) = self.cleanup_path.take() {
            let _ = std::fs::remove_file(path);
        }
    }
}

impl Drop for ChangeSubscription {
    fn drop(&mut self) {
        self.stop_inner();
    }
}

/// Subscribe to change events for a library. One active subscriber per library
/// is expected (the desktop app); publishing when nobody listens is a no-op.
pub fn subscribe_changes<F>(sync_dir: &Path, handler: F) -> Result<ChangeSubscription>
where
    F: Fn(ChangeEvent) + Send + 'static,
{
    let dir = events_dir(sync_dir);
    std::fs::create_dir_all(&dir)
        .with_context(|| format!("Cannot create event state directory {}", dir.display()))?;
    #[cfg(unix)]
    {
        unix_transport::subscribe(dir, handler)
    }
    #[cfg(not(unix))]
    {
        tcp_transport::subscribe(dir, handler)
    }
}

#[cfg(unix)]
mod unix_transport {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::{UnixListener, UnixStream};
    use std::time::Duration;

    pub(super) fn subscribe<F>(dir: PathBuf, handler: F) -> Result<ChangeSubscription>
    where
        F: Fn(ChangeEvent) + Send + 'static,
    {
        let path = dir.join("changes.sock");
        if path.exists() {
            let _ = std::fs::remove_file(&path);
        }
        let listener = UnixListener::bind(&path)
            .with_context(|| format!("Cannot bind change socket {}", path.display()))?;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
        listener.set_nonblocking(true)?;

        let stop = Arc::new(AtomicBool::new(false));
        let stop_thread = stop.clone();
        let thread_path = path.clone();
        let thread = std::thread::Builder::new()
            .name("gitmemo-change-events".into())
            .spawn(move || {
                while !stop_thread.load(Ordering::SeqCst) {
                    match listener.accept() {
                        Ok((stream, _)) => {
                            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
                            let mut line = String::new();
                            if BufReader::new(stream).read_line(&mut line).is_ok() {
                                let trimmed = line.trim();
                                if !trimmed.is_empty() {
                                    if let Ok(event) = serde_json::from_str::<ChangeEvent>(trimmed) {
                                        handler(event);
                                    }
                                }
                            }
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(25));
                        }
                        Err(_) => break,
                    }
                }
                let _ = std::fs::remove_file(&thread_path);
            })?;

        Ok(ChangeSubscription {
            stop,
            thread: Some(thread),
            cleanup_path: Some(path),
        })
    }

    pub(super) fn publish(dir: &Path, event: &ChangeEvent) {
        let path = dir.join("changes.sock");
        if !path.exists() {
            return;
        }
        let Ok(mut stream) = UnixStream::connect(&path) else {
            return;
        };
        let _ = stream.set_write_timeout(Some(Duration::from_millis(200)));
        if let Ok(mut line) = serde_json::to_string(event) {
            line.push('\n');
            let _ = stream.write_all(line.as_bytes());
            let _ = stream.flush();
        }
    }
}

#[cfg(not(unix))]
mod tcp_transport {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::{SocketAddr, TcpListener, TcpStream};
    use std::time::Duration;

    fn port_file(dir: &Path) -> PathBuf {
        dir.join("changes.port")
    }

    pub(super) fn subscribe<F>(dir: PathBuf, handler: F) -> Result<ChangeSubscription>
    where
        F: Fn(ChangeEvent) + Send + 'static,
    {
        let listener = TcpListener::bind("127.0.0.1:0").context("Cannot bind change listener")?;
        let port = listener.local_addr()?.port();
        let file = port_file(&dir);
        std::fs::write(&file, port.to_string())
            .with_context(|| format!("Cannot write change port file {}", file.display()))?;
        listener.set_nonblocking(true)?;

        let stop = Arc::new(AtomicBool::new(false));
        let stop_thread = stop.clone();
        let thread = std::thread::Builder::new()
            .name("gitmemo-change-events".into())
            .spawn(move || {
                while !stop_thread.load(Ordering::SeqCst) {
                    match listener.accept() {
                        Ok((stream, _)) => {
                            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
                            let mut line = String::new();
                            if BufReader::new(stream).read_line(&mut line).is_ok() {
                                let trimmed = line.trim();
                                if !trimmed.is_empty() {
                                    if let Ok(event) = serde_json::from_str::<ChangeEvent>(trimmed) {
                                        handler(event);
                                    }
                                }
                            }
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(Duration::from_millis(25));
                        }
                        Err(_) => break,
                    }
                }
            })?;

        Ok(ChangeSubscription {
            stop,
            thread: Some(thread),
            cleanup_path: Some(file),
        })
    }

    pub(super) fn publish(dir: &Path, event: &ChangeEvent) {
        let Ok(raw_port) = std::fs::read_to_string(port_file(dir)) else {
            return;
        };
        let Ok(port) = raw_port.trim().parse::<u16>() else {
            return;
        };
        let address = SocketAddr::from(([127, 0, 0, 1], port));
        let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(200)) else {
            return;
        };
        let _ = stream.set_write_timeout(Some(Duration::from_millis(200)));
        if let Ok(mut line) = serde_json::to_string(event) {
            line.push('\n');
            let _ = stream.write_all(line.as_bytes());
            let _ = stream.flush();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    #[test]
    fn classifies_scopes_from_paths() {
        assert_eq!(classify_scope("notes/manual/a.md"), ChangeScope::Notes);
        assert_eq!(classify_scope("clips/2026-12-31/a.md"), ChangeScope::Clips);
        assert_eq!(classify_scope("conversations/2026-11/a.md"), ChangeScope::Conversations);
        assert_eq!(classify_scope("plans/cursor/a.md"), ChangeScope::Plans);
        assert_eq!(classify_scope("favorites/items/a.json"), ChangeScope::Favorites);
        assert_eq!(classify_scope("notes/imports/a.md"), ChangeScope::Imports);
        assert_eq!(classify_scope("claude-config/CLAUDE.md"), ChangeScope::Config);
        assert_eq!(classify_scope("README.md"), ChangeScope::Library);
        let scopes = scopes_for_paths(&[
            "notes/manual/a.md".into(),
            "clips/a.md".into(),
            "notes/scratch/b.md".into(),
        ]);
        assert_eq!(scopes, vec![ChangeScope::Notes, ChangeScope::Clips]);
    }

    #[test]
    fn publish_commit_changes_uses_single_scope_or_library() {
        let dir = tempfile::tempdir().unwrap();
        // No subscriber: publishing must be a silent no-op.
        publish_commit_changes(
            dir.path(),
            Some("abc".into()),
            &["notes/manual/a.md".into()],
        );

        let (tx, rx) = mpsc::channel();
        let _subscription = subscribe_changes(dir.path(), move |event| {
            let _ = tx.send(event);
        })
        .unwrap();
        publish_commit_changes(
            dir.path(),
            Some("abc".into()),
            &["notes/manual/a.md".into()],
        );
        let event = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(event.scope, ChangeScope::Notes);
        assert_eq!(event.commit_id.as_deref(), Some("abc"));
        assert_eq!(event.changed_paths, vec!["notes/manual/a.md".to_string()]);

        publish_commit_changes(
            dir.path(),
            Some("def".into()),
            &["notes/manual/a.md".into(), "clips/a.md".into()],
        );
        let event = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(event.scope, ChangeScope::Library);
    }

    #[test]
    fn core_commit_publishes_change_event() {
        let dir = tempfile::tempdir().unwrap();
        if std::process::Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(dir.path())
            .status()
            .map(|status| !status.success())
            .unwrap_or(true)
        {
            return; // git unavailable in this environment
        }
        std::fs::create_dir_all(dir.path().join("notes/manual")).unwrap();
        std::fs::write(dir.path().join("notes/manual/hello.md"), "# hello\n").unwrap();

        let (tx, rx) = mpsc::channel();
        let _subscription = subscribe_changes(dir.path(), move |event| {
            let _ = tx.send(event);
        })
        .unwrap();

        let result = crate::storage::git::commit_only(dir.path(), "test: add note").unwrap();
        assert!(result.committed);
        let event = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(event.scope, ChangeScope::Notes);
        assert!(event.changed_paths.contains(&"notes/manual/hello.md".to_string()));
        assert!(event.commit_id.is_some());
    }
}
