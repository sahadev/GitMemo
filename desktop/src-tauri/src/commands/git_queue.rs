use super::{notes::GitSyncEvent, sync_log};
use gitmemo_core::storage::{files, git};
use gitmemo_core::utils::sanitize::git_error_for_user;
use std::sync::{Condvar, Mutex, OnceLock, Once};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// Coalesce bursts of background writes (clipboard captures, rapid edits, imports)
/// into one commit/push cycle instead of spawning a thread per action.
const BATCH_WINDOW: Duration = Duration::from_millis(1200);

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

pub fn enqueue(message: String) {
    let queue = queue();
    {
        let mut state = queue.state.lock().unwrap_or_else(|err| err.into_inner());
        state.latest_message = Some(message);
        if !state.pending {
            state.pending = true;
            state.first_pending_at = Some(Instant::now());
        }
        queue.cv.notify_one();
    }
    ensure_worker();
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
    let dir = files::sync_dir();
    if !dir.exists() {
        return;
    }
    if let Some(handle) = APP_HANDLE.get() {
        let _ = handle.emit("git-sync-start", ());
    }
    let sync_event = match git::commit_and_push(&dir, &message) {
        Ok(result) if result.push_error.is_some() => GitSyncEvent {
            ok: false,
            message: git_error_for_user(
                result.push_error.unwrap_or_else(|| "push failed".into()),
            ),
        },
        Ok(result) if !git::has_remote(&dir) => GitSyncEvent {
            ok: true,
            message: if result.committed {
                "Saved locally".into()
            } else {
                "No changes".into()
            },
        },
        Ok(result) => GitSyncEvent {
            ok: true,
            message: if result.committed {
                "Synced".into()
            } else if result.pushed {
                "Pushed".into()
            } else {
                "No changes".into()
            },
        },
        Err(e) => GitSyncEvent {
            ok: false,
            message: git_error_for_user(e.to_string()),
        },
    };
    if let Some(handle) = APP_HANDLE.get() {
        let _ = handle.emit("git-sync-end", &sync_event);
    }
    if !sync_event.ok {
        sync_log::write_sync_log("background sync", false, &sync_event.message, None);
    }
}
