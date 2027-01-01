//! Background auto commit + push queue for desktop-initiated writes.
//!
//! Local commits happen synchronously in the core write path (notify:false);
//! this queue coalesces bursts and pushes them to the remote in the background,
//! emitting `git-sync-start` / `git-sync-end` so the UI can reflect sync state.

use crate::overview::resolve_sync_dir;
use crate::state::resolve_state_dir;
use crate::git_sync::write_sync_log_at;
use gitmemo_core::storage::{git, pending_images};
use gitmemo_core::utils::sanitize::git_error_for_user;
use serde::Serialize;
use std::sync::{Condvar, Mutex, Once, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const BATCH_WINDOW: Duration = Duration::from_millis(1200);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitSyncEvent {
    pub ok: bool,
    pub message: String,
}

struct QueueState {
    pending: bool,
    first_pending_at: Option<Instant>,
    latest_message: Option<String>,
}

struct SyncQueue {
    state: Mutex<QueueState>,
    cv: Condvar,
}

static QUEUE: OnceLock<SyncQueue> = OnceLock::new();
static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
static WORKER_STARTED: Once = Once::new();

pub fn init(app: AppHandle) {
    let _ = APP_HANDLE.set(app);
}

fn queue() -> &'static SyncQueue {
    QUEUE.get_or_init(|| SyncQueue {
        state: Mutex::new(QueueState {
            pending: false,
            first_pending_at: None,
            latest_message: None,
        }),
        cv: Condvar::new(),
    })
}

fn ensure_worker() {
    WORKER_STARTED.call_once(|| {
        let _ = std::thread::Builder::new()
            .name("gitmemo-git-queue".into())
            .spawn(worker_loop);
    });
}

/// Queue a background commit + push after a local write.
pub fn enqueue(message: impl Into<String>) {
    let queue = queue();
    {
        let mut state = queue.state.lock().unwrap_or_else(|err| err.into_inner());
        state.latest_message = Some(message.into());
        if !state.pending {
            state.pending = true;
            state.first_pending_at = Some(Instant::now());
        }
        queue.cv.notify_one();
    }
    ensure_worker();
}

/// Immediately commit + push an allowed set of pending screenshots in the
/// background (used when `commit_clipboard_images` is enabled). Registers the
/// files as pending until the commit succeeds so failures stay retryable.
pub fn schedule_screenshot_sync(
    sync_dir: std::path::PathBuf,
    png_rel: String,
    md_rel: String,
) -> Result<(), String> {
    let refs = vec![png_rel.clone(), md_rel.clone()];
    pending_images::add(&sync_dir, &[png_rel.as_str(), md_rel.as_str()])
        .map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        if let Some(handle) = APP_HANDLE.get() {
            let _ = handle.emit("git-sync-start", ());
        }
        let ref_refs: Vec<&str> = refs.iter().map(String::as_str).collect();
        let result = git::commit_and_push_allowing(&sync_dir, "clip: screenshot", &ref_refs);
        let event = match result {
            Ok(outcome) if outcome.push_error.is_some() => GitSyncEvent {
                ok: false,
                message: git_error_for_user(
                    outcome.push_error.unwrap_or_else(|| "push failed".into()),
                ),
            },
            Ok(_) => {
                let refs_slice: Vec<&str> = refs.iter().map(String::as_str).collect();
                let _ = pending_images::remove(&sync_dir, &refs_slice);
                GitSyncEvent {
                    ok: true,
                    message: "Synced".into(),
                }
            }
            Err(error) => GitSyncEvent {
                ok: false,
                message: git_error_for_user(error.to_string()),
            },
        };
        if !event.ok {
            let state_dir = resolve_state_dir(&sync_dir);
            write_sync_log_at(&state_dir, "background sync", false, &event.message, None);
        }
        if let Some(handle) = APP_HANDLE.get() {
            let _ = handle.emit("git-sync-end", &event);
        }
    });
    Ok(())
}

fn next_message() -> String {
    let queue = queue();
    let mut state = queue.state.lock().unwrap_or_else(|err| err.into_inner());
    loop {
        if state.pending {
            let deadline = state
                .first_pending_at
                .unwrap_or_else(Instant::now)
                + BATCH_WINDOW;
            loop {
                let now = Instant::now();
                if now >= deadline {
                    break;
                }
                let (next, _) = queue
                    .cv
                    .wait_timeout(state, deadline.saturating_duration_since(now))
                    .unwrap_or_else(|err| err.into_inner());
                state = next;
            }
            let message = state
                .latest_message
                .take()
                .unwrap_or_else(|| "auto: sync".to_string());
            state.pending = false;
            state.first_pending_at = None;
            return message;
        }
        state = queue
            .cv
            .wait(state)
            .unwrap_or_else(|err| err.into_inner());
    }
}

fn worker_loop() {
    loop {
        let message = next_message();
        run_sync(message);
    }
}

fn run_sync(message: String) {
    let dir = resolve_sync_dir();
    if !dir.exists() {
        return;
    }
    if let Some(handle) = APP_HANDLE.get() {
        let _ = handle.emit("git-sync-start", ());
    }
    let result = git::commit_and_push(&dir, &message);
    let event = match result {
        Ok(outcome) if outcome.push_error.is_some() => GitSyncEvent {
            ok: false,
            message: git_error_for_user(
                outcome.push_error.unwrap_or_else(|| "push failed".into()),
            ),
        },
        Ok(outcome) if !git::has_remote(&dir) => GitSyncEvent {
            ok: true,
            message: if outcome.committed {
                "Saved locally".into()
            } else {
                "No changes".into()
            },
        },
        Ok(outcome) => GitSyncEvent {
            ok: true,
            message: if outcome.committed {
                "Synced".into()
            } else if outcome.pushed {
                "Pushed".into()
            } else {
                "No changes".into()
            },
        },
        Err(error) => GitSyncEvent {
            ok: false,
            message: git_error_for_user(error.to_string()),
        },
    };
    if !event.ok {
        let state_dir = resolve_state_dir(&dir);
        write_sync_log_at(&state_dir, "background sync", false, &event.message, None);
    }
    if let Some(handle) = APP_HANDLE.get() {
        let _ = handle.emit("git-sync-end", &event);
    }
}

