//! Clipboard capture commands, polling thread and clip cleanup for GitMemo 2.0.
//!
//! Text clip rules, secret scanning and cleanup live in
//! `gitmemo_core::services::clipboard`. This module owns the desktop-only bits:
//! the arboard watcher thread, PNG encoding, settings persistence and Tauri
//! change events.

use crate::git_queue;
use crate::overview::resolve_sync_dir;
use crate::settings::{load_settings_at, set_clipboard_autostart_at, SensitiveClipboardAction};
use crate::state::{
    now_rfc3339_local, resolve_state_dir, run_blocking, write_string_atomic,
};
use gitmemo_core::services::clipboard as core_clipboard;
use gitmemo_core::services::clipboard::{ClipCleanupResult, ClipSaveOutcome};
use gitmemo_core::services::content;
use gitmemo_core::storage::events::{ChangeEvent, ChangeScope};
use gitmemo_core::storage::{git, pending_images};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const POLL_INTERVAL_MS: u64 = 300;
const MAX_CLIPBOARD_IMAGE_PIXELS: u64 = 25_000_000;
const CLEANUP_STATE_FILE: &str = "cleanup-state.json";

static SUPPRESS_CAPTURE_UNTIL_MS: AtomicU64 = AtomicU64::new(0);

pub(crate) fn is_watching() -> bool {
    WATCHING.load(Ordering::SeqCst)
}
static WATCHING: AtomicBool = AtomicBool::new(false);
static WATCH_RUN_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardStatus {
    pub watching: bool,
    pub clips_count: usize,
    pub pending_images: usize,
}

pub(crate) fn clipboard_status_at(sync_dir: &Path) -> ClipboardStatus {
    ClipboardStatus {
        watching: WATCHING.load(Ordering::SeqCst),
        clips_count: core_clipboard::count_clips_at(sync_dir),
        pending_images: content::pending_clip_image_count_at(sync_dir),
    }
}

pub(crate) fn save_text_with_settings_at(
    sync_dir: &Path,
    state_dir: &Path,
    content: &str,
) -> Result<ClipSaveOutcome, String> {
    let settings = load_settings_at(state_dir);
    let redact_sensitive =
        settings.sensitive_clipboard_action != SensitiveClipboardAction::Plaintext;
    let vault_dir = state_dir.join("vault");
    core_clipboard::save_clip_text_at(
        sync_dir,
        content,
        redact_sensitive,
        settings.vault_enabled,
        &vault_dir,
    )
    .map_err(|e| e.to_string())
}

fn emit_library_change(app: &AppHandle, paths: Vec<String>) {
    let event = ChangeEvent {
        scope: ChangeScope::Clips,
        commit_id: None,
        changed_paths: paths,
        at: now_rfc3339_local(),
    };
    let _ = app.emit("library-changed", event);
}

// ── Text capture commands ───────────────────────────────────────────────────

#[tauri::command]
pub async fn get_clipboard_status() -> Result<ClipboardStatus, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        Ok(clipboard_status_at(&sync_dir))
    })
    .await
}

#[tauri::command]
pub async fn start_clipboard_watch(app: AppHandle) -> Result<ClipboardStatus, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        start_watch_with_app(&app)?;
        set_clipboard_autostart_at(&state_dir, true)?;
        Ok(clipboard_status_at(&sync_dir))
    })
    .await
}

#[tauri::command]
pub async fn stop_clipboard_watch() -> Result<ClipboardStatus, String> {
    run_blocking(|| {
        WATCHING.store(false, Ordering::SeqCst);
        WATCH_RUN_ID.fetch_add(1, Ordering::SeqCst);
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        set_clipboard_autostart_at(&state_dir, false)?;
        Ok(clipboard_status_at(&sync_dir))
    })
    .await
}

#[tauri::command]
pub async fn read_clipboard_now(app: AppHandle) -> Result<ClipSaveOutcome, String> {
    run_blocking(move || {
        let text = read_system_clipboard_text()?;
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let outcome = save_text_with_settings_at(&sync_dir, &state_dir, &text)?;
        if outcome.saved {
            if let Some(path) = &outcome.path {
                emit_library_change(&app, vec![path.clone()]);
                git_queue::enqueue("clip: clipboard text");
            }
        }
        Ok(outcome)
    })
    .await
}

#[tauri::command]
pub async fn save_clipboard_text(
    app: AppHandle,
    content: String,
) -> Result<ClipSaveOutcome, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let outcome = save_text_with_settings_at(&sync_dir, &state_dir, &content)?;
        if outcome.saved {
            if let Some(path) = &outcome.path {
                emit_library_change(&app, vec![path.clone()]);
                git_queue::enqueue("clip: clipboard text");
            }
        }
        Ok(outcome)
    })
    .await
}

// ── Cleanup commands ────────────────────────────────────────────────────────

pub(crate) fn cleanup_state_path(state_dir: &Path) -> PathBuf {
    state_dir.join(CLEANUP_STATE_FILE)
}

pub(crate) fn read_cleanup_state_at(state_dir: &Path) -> Result<Option<ClipCleanupResult>, String> {
    let path = cleanup_state_path(state_dir);
    if !path.exists() {
        return Ok(None);
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    if raw.trim().is_empty() {
        return Ok(None);
    }
    serde_json::from_str::<ClipCleanupResult>(&raw)
        .map(Some)
        .map_err(|e| format!("Failed to read cleanup state: {e}"))
}

pub(crate) fn cleanup_clips_at(
    sync_dir: &Path,
    state_dir: &Path,
    now: &chrono::DateTime<chrono::Local>,
) -> Result<(ClipCleanupResult, Vec<String>), String> {
    let settings = load_settings_at(state_dir);
    let outcome = core_clipboard::cleanup_clips_at(
        sync_dir,
        state_dir,
        settings.text_clip_retention_days,
        settings.clips_quota_gb,
        now,
    )
    .map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(&outcome.result).map_err(|e| e.to_string())?;
    write_string_atomic(&cleanup_state_path(state_dir), &json)?;
    Ok((outcome.result, outcome.removed_paths))
}

#[tauri::command]
pub async fn cleanup_clips(app: AppHandle) -> Result<ClipCleanupResult, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        let now = chrono::Local::now();
        let (result, removed_paths) = cleanup_clips_at(&sync_dir, &state_dir, &now)?;
        if !removed_paths.is_empty() {
            emit_library_change(&app, removed_paths);
            git_queue::enqueue("clip: cleanup");
        }
        Ok(result)
    })
    .await
}

#[tauri::command]
pub async fn get_cleanup_state() -> Result<Option<ClipCleanupResult>, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        read_cleanup_state_at(&state_dir)
    })
    .await
}

// ── Clipboard watcher thread ────────────────────────────────────────────────

fn watch_active(run_id: u64) -> bool {
    WATCHING.load(Ordering::SeqCst) && WATCH_RUN_ID.load(Ordering::SeqCst) == run_id
}

fn start_watch_with_app(app: &AppHandle) -> Result<(), String> {
    let sync_dir = resolve_sync_dir();
    if !sync_dir.exists() {
        return Err(format!(
            "GitMemo library not found at {}",
            sync_dir.display()
        ));
    }
    if WATCHING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
    {
        let run_id = WATCH_RUN_ID.fetch_add(1, Ordering::SeqCst) + 1;
        let app_handle = app.clone();
        std::thread::spawn(move || {
            poll_loop(app_handle, run_id);
        });
    }
    Ok(())
}

/// Toggle clipboard watching from the tray menu and persist the setting.
pub(crate) fn toggle_watch_from_tray(app: &AppHandle) -> Result<bool, String> {
    let sync_dir = resolve_sync_dir();
    let state_dir = resolve_state_dir(&sync_dir);
    if WATCHING.load(Ordering::SeqCst) {
        WATCHING.store(false, Ordering::SeqCst);
        WATCH_RUN_ID.fetch_add(1, Ordering::SeqCst);
        set_clipboard_autostart_at(&state_dir, false)?;
        Ok(false)
    } else {
        start_watch_with_app(app)?;
        set_clipboard_autostart_at(&state_dir, true)?;
        Ok(true)
    }
}

/// Start watching at app launch when `clipboard_autostart` is enabled.
pub(crate) fn auto_start_if_enabled(app: &AppHandle) {
    let sync_dir = resolve_sync_dir();
    if !sync_dir.exists() {
        return;
    }
    let state_dir = resolve_state_dir(&sync_dir);
    let settings = load_settings_at(&state_dir);
    if settings.clipboard_autostart {
        let _ = start_watch_with_app(app);
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn write_with_arboard(text: &str) -> Result<(), String> {
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| format!("Clipboard unavailable: {e}"))?;
    clipboard
        .set_text(text.to_string())
        .map_err(|e| format!("Clipboard write failed: {e}"))
}


/// Raw clipboard text read for the Control copy/paste bridge (never saves a clip).
#[tauri::command]
pub async fn read_clipboard_text_raw() -> Result<String, String> {
    read_system_clipboard_text()
}

/// Write text to the system clipboard while suppressing clipboard capture for a
/// short window so copying a clip/secret never re-enters history.
#[tauri::command]
pub async fn clear_clipboard_if_unchanged(secret: String) -> Result<bool, String> {
    run_blocking(move || {
        let current = read_system_clipboard_text()?;
        if current != secret {
            return Ok(false);
        }
        SUPPRESS_CAPTURE_UNTIL_MS.store(now_ms().saturating_add(1500), Ordering::SeqCst);
        #[cfg(target_os = "macos")]
        {
            use std::sync::{Arc, Mutex};
            let slot: Arc<Mutex<Result<(), String>>> = Arc::new(Mutex::new(Ok(())));
            let slot_main = Arc::clone(&slot);
            dispatch2::run_on_main(move |_mtm| {
                let outcome = write_with_arboard("");
                if let Ok(mut guard) = slot_main.lock() {
                    *guard = outcome;
                }
            });
            let result = slot
                .lock()
                .map_err(|_| "Clipboard lock poisoned".to_string())?
                .clone();
            result?;
        }
        #[cfg(not(target_os = "macos"))]
        {
            write_with_arboard("")?;
        }
        Ok(true)
    })
    .await
}


/// Copy raw image bytes to the system clipboard while suppressing capture so
/// copying an image out of GitMemo never creates a duplicate clip.
pub(crate) fn write_image_to_clipboard(bytes: &[u8]) -> Result<(), String> {
    let image = image::load_from_memory(bytes).map_err(|e| format!("Unsupported image format: {e}"))?;
    let rgba = image.to_rgba8();
    let width = rgba.width() as usize;
    let height = rgba.height() as usize;
    let raw = rgba.into_raw();
    SUPPRESS_CAPTURE_UNTIL_MS.store(now_ms().saturating_add(1500), Ordering::SeqCst);
    #[cfg(target_os = "macos")]
    {
        use std::sync::{Arc, Mutex};
        let slot: Arc<Mutex<Result<(), String>>> = Arc::new(Mutex::new(Ok(())));
        let slot_main = Arc::clone(&slot);
        dispatch2::run_on_main(move |_mtm| {
            let outcome = (|| -> Result<(), String> {
                let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
                clipboard
                    .set_image(arboard::ImageData {
                        width,
                        height,
                        bytes: std::borrow::Cow::Owned(raw),
                    })
                    .map_err(|e| e.to_string())
            })();
            if let Ok(mut guard) = slot_main.lock() {
                *guard = outcome;
            }
        });
        return slot
            .lock()
            .map_err(|_| "Clipboard lock poisoned".to_string())?
            .clone();
    }
    #[cfg(not(target_os = "macos"))]
    {
        let mut clipboard = arboard::Clipboard::new().map_err(|e| e.to_string())?;
        clipboard
            .set_image(arboard::ImageData {
                width,
                height,
                bytes: std::borrow::Cow::Owned(raw),
            })
            .map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn write_clipboard_text(text: String, suppress_ms: Option<u64>) -> Result<(), String> {
    run_blocking(move || {
        let window = suppress_ms.unwrap_or(1500);
        SUPPRESS_CAPTURE_UNTIL_MS.store(now_ms().saturating_add(window), Ordering::SeqCst);
        #[cfg(target_os = "macos")]
        {
            use std::sync::{Arc, Mutex};
            let slot: Arc<Mutex<Result<(), String>>> = Arc::new(Mutex::new(Ok(())));
            let slot_main = Arc::clone(&slot);
            let text_for_main = text.clone();
            dispatch2::run_on_main(move |_mtm| {
                let outcome = write_with_arboard(&text_for_main);
                if let Ok(mut guard) = slot_main.lock() {
                    *guard = outcome;
                }
            });
            let result = slot
                .lock()
                .map_err(|_| "Clipboard lock poisoned".to_string())?
                .clone();
            result
        }
        #[cfg(not(target_os = "macos"))]
        {
            write_with_arboard(&text)
        }
    })
    .await
}

fn read_with_arboard() -> Result<String, String> {
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| format!("Clipboard unavailable: {e}"))?;
    match clipboard.get_text() {
        Ok(text) => Ok(text),
        Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
        Err(error) => Err(format!("Clipboard read failed: {error}")),
    }
}

fn read_system_clipboard_text() -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        use std::sync::{Arc, Mutex};
        let slot: Arc<Mutex<Result<String, String>>> = Arc::new(Mutex::new(Ok(String::new())));
        let slot_main = Arc::clone(&slot);
        dispatch2::run_on_main(move |_mtm| {
            let outcome = read_with_arboard();
            if let Ok(mut guard) = slot_main.lock() {
                *guard = outcome;
            }
        });
        let result = slot
            .lock()
            .map_err(|_| "Clipboard lock poisoned".to_string())?
            .clone();
        result
    }
    #[cfg(not(target_os = "macos"))]
    {
        read_with_arboard()
    }
}

enum PendingClip {
    Text(String),
    Image {
        width: usize,
        height: usize,
        bytes: Vec<u8>,
    },
}

fn content_hash(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    format!("{:x}", hasher.finalize())
}

fn image_hash(img: &arboard::ImageData) -> String {
    let mut hasher = Sha256::new();
    hasher.update((img.width as u32).to_le_bytes());
    hasher.update((img.height as u32).to_le_bytes());
    let bytes = img.bytes.as_ref();
    let sample_len = 8192.min(bytes.len());
    hasher.update(&bytes[..sample_len]);
    if bytes.len() > sample_len {
        hasher.update(&bytes[bytes.len() - sample_len..]);
    }
    format!("{:x}", hasher.finalize())
}

fn collect_pending_clips(
    clipboard: &mut arboard::Clipboard,
    last_text_hash: &mut String,
    last_image_hash: &mut String,
) -> Vec<PendingClip> {
    if now_ms() < SUPPRESS_CAPTURE_UNTIL_MS.load(Ordering::SeqCst) {
        if let Ok(text) = clipboard.get_text() {
            if !text.is_empty() {
                *last_text_hash = content_hash(&text);
            }
        }
        if let Ok(img) = clipboard.get_image() {
            if img.width > 0 && img.height > 0 {
                *last_image_hash = image_hash(&img);
            }
        }
        return Vec::new();
    }
    let mut pending = Vec::new();
    let img_result = clipboard.get_image();
    let has_raster_image = matches!(&img_result, Ok(img) if img.width > 0 && img.height > 0);

    if let Ok(text) = clipboard.get_text() {
        if !text.is_empty() {
            let hash = content_hash(&text);
            if hash != *last_text_hash {
                if has_raster_image && core_clipboard::is_redundant_image_data_url(&text) {
                    *last_text_hash = hash;
                } else if core_clipboard::is_clipboard_file_list(&text) {
                    *last_text_hash = hash;
                } else if text.len() >= core_clipboard::MIN_CLIP_TEXT_LEN {
                    *last_text_hash = hash;
                    pending.push(PendingClip::Text(text));
                } else {
                    *last_text_hash = hash;
                }
            }
        }
    }

    if let Ok(img) = img_result {
        if img.width > 0 && img.height > 0 {
            let hash = image_hash(&img);
            if hash != *last_image_hash {
                *last_image_hash = hash;
                pending.push(PendingClip::Image {
                    width: img.width,
                    height: img.height,
                    bytes: img.bytes.to_vec(),
                });
            }
        }
    }

    pending
}

struct SavedClipImage {
    md_rel: String,
    png_rel: String,
}

fn save_clip_image_at(
    sync_dir: &Path,
    width: usize,
    height: usize,
    bytes: Vec<u8>,
    commit_images: bool,
) -> Result<SavedClipImage, String> {
    if !sync_dir.exists() {
        return Err(format!(
            "GitMemo library not found at {}",
            sync_dir.display()
        ));
    }
    let w = width as u64;
    let h = height as u64;
    let pixels = w.checked_mul(h).ok_or("Invalid image dimensions")?;
    if pixels == 0 {
        return Err("Empty image".into());
    }
    if pixels > MAX_CLIPBOARD_IMAGE_PIXELS {
        return Err(format!(
            "Image too large ({}x{}), max {} pixels",
            width, height, MAX_CLIPBOARD_IMAGE_PIXELS
        ));
    }
    let expected_len = (pixels as usize)
        .checked_mul(4)
        .ok_or("Image buffer size overflow")?;
    if bytes.len() != expected_len {
        return Err(format!(
            "Bad RGBA size: got {} bytes, need {} for {}x{}",
            bytes.len(),
            expected_len,
            width,
            height
        ));
    }
    let w32 = u32::try_from(width).map_err(|_| "Width too large")?;
    let h32 = u32::try_from(height).map_err(|_| "Height too large")?;

    let now = chrono::Local::now();
    let date_str = now.format("%Y-%m-%d").to_string();
    let time_str = now.format("%H-%M-%S").to_string();
    let date_dir = sync_dir.join("clips").join(&date_str);
    std::fs::create_dir_all(&date_dir).map_err(|e| e.to_string())?;

    let mut base = format!("{time_str}-screenshot");
    let mut counter = 1usize;
    while date_dir.join(format!("{base}.png")).exists() || date_dir.join(format!("{base}.md")).exists()
    {
        base = format!("{time_str}-{counter}-screenshot");
        counter += 1;
    }
    let png_filename = format!("{base}.png");
    let md_filename = format!("{base}.md");
    let png_rel = format!("clips/{date_str}/{png_filename}");
    let md_rel = format!("clips/{date_str}/{md_filename}");
    let png_path = sync_dir.join(&png_rel);
    let md_path = sync_dir.join(&md_rel);

    let img_buf: image::ImageBuffer<image::Rgba<u8>, Vec<u8>> =
        image::ImageBuffer::from_raw(w32, h32, bytes).ok_or("Failed to create image buffer")?;
    img_buf
        .save_with_format(&png_path, image::ImageFormat::Png)
        .map_err(|e| format!("Failed to save PNG: {e}"))?;

    let timestamp = now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false);
    let md = format!(
        "---\ndate: {}\nsource: clipboard-image\nwidth: {}\nheight: {}\n---\n\n![screenshot]({})\n",
        timestamp, width, height, png_filename
    );
    std::fs::write(&md_path, md).map_err(|e| e.to_string())?;
    content::index_file_if_db_exists(sync_dir, &md_rel).map_err(|e| e.to_string())?;

    if commit_images && sync_dir.join(".git").exists() {
        // Commit + push in a background thread so the clipboard poll loop never
        // blocks on git; register pending first so a failure stays retryable.
        git_queue::schedule_screenshot_sync(sync_dir.to_path_buf(), png_rel.clone(), md_rel.clone())?;
    } else {
        pending_images::add(sync_dir, &[png_rel.as_str(), md_rel.as_str()])
            .map_err(|e| format!("Failed to mark screenshot as pending: {e}"))?;
    }

    Ok(SavedClipImage { md_rel, png_rel })
}

fn flush_pending_clips(pending: Vec<PendingClip>, app: &AppHandle) {
    for item in pending {
        match item {
            PendingClip::Text(text) => {
                let sync_dir = resolve_sync_dir();
                let state_dir = resolve_state_dir(&sync_dir);
                match save_text_with_settings_at(&sync_dir, &state_dir, &text) {
                    Ok(outcome) if outcome.saved => {
                        if let Some(path) = outcome.path {
                            emit_library_change(app, vec![path]);
                            git_queue::enqueue("clip: clipboard text");
                        }
                    }
                    Ok(_) => {}
                    Err(error) => eprintln!("[gitmemo] clipboard text save skipped: {error}"),
                }
            }
            PendingClip::Image {
                width,
                height,
                bytes,
            } => {
                let sync_dir = resolve_sync_dir();
                let state_dir = resolve_state_dir(&sync_dir);
                let commit_images = load_settings_at(&state_dir).commit_clipboard_images;
                match save_clip_image_at(&sync_dir, width, height, bytes, commit_images) {
                    Ok(saved) => {
                        emit_library_change(app, vec![saved.md_rel, saved.png_rel]);
                    }
                    Err(error) => eprintln!("[gitmemo] clipboard image save skipped: {error}"),
                }
            }
        }
    }
}

fn sleep_while_active(run_id: u64, duration_ms: u64) {
    let mut remaining = duration_ms;
    while remaining > 0 && watch_active(run_id) {
        let step = remaining.min(40);
        std::thread::sleep(std::time::Duration::from_millis(step));
        remaining -= step;
    }
}

fn poll_loop(app: AppHandle, run_id: u64) {
    #[cfg(target_os = "macos")]
    {
        use std::sync::{Arc, Mutex};
        let state = Arc::new(Mutex::new((String::new(), String::new())));
        if !watch_active(run_id) {
            return;
        }
        dispatch2::run_on_main(|_mtm| {
            let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
            let (ref mut last_text_hash, ref mut last_image_hash) = *guard;
            let Ok(mut clipboard) = arboard::Clipboard::new() else {
                eprintln!("[gitmemo] failed to init clipboard");
                if WATCH_RUN_ID.load(Ordering::SeqCst) == run_id {
                    WATCHING.store(false, Ordering::SeqCst);
                }
                return;
            };
            if let Ok(text) = clipboard.get_text() {
                if !text.is_empty() {
                    *last_text_hash = content_hash(&text);
                }
            }
            if let Ok(img) = clipboard.get_image() {
                if img.width > 0 && img.height > 0 {
                    *last_image_hash = image_hash(&img);
                }
            }
        });
        while watch_active(run_id) {
            let state_c = Arc::clone(&state);
            let pending = dispatch2::run_on_main(move |_mtm| {
                let mut guard = state_c.lock().unwrap_or_else(|e| e.into_inner());
                let (ref mut last_text_hash, ref mut last_image_hash) = *guard;
                match arboard::Clipboard::new() {
                    Ok(mut clipboard) => {
                        collect_pending_clips(&mut clipboard, last_text_hash, last_image_hash)
                    }
                    Err(error) => {
                        eprintln!("[gitmemo] failed to init clipboard: {error}");
                        Vec::new()
                    }
                }
            });
            if !watch_active(run_id) {
                break;
            }
            flush_pending_clips(pending, &app);
            if !watch_active(run_id) {
                break;
            }
            sleep_while_active(run_id, POLL_INTERVAL_MS);
        }
        return;
    }

    #[cfg(not(target_os = "macos"))]
    {
        let mut clipboard = match arboard::Clipboard::new() {
            Ok(clipboard) => clipboard,
            Err(error) => {
                eprintln!("[gitmemo] failed to init clipboard: {error}");
                if WATCH_RUN_ID.load(Ordering::SeqCst) == run_id {
                    WATCHING.store(false, Ordering::SeqCst);
                }
                return;
            }
        };
        let mut last_text_hash = clipboard
            .get_text()
            .ok()
            .filter(|text| !text.is_empty())
            .map(|text| content_hash(&text))
            .unwrap_or_default();
        let mut last_image_hash = clipboard
            .get_image()
            .ok()
            .filter(|img| img.width > 0 && img.height > 0)
            .map(|img| image_hash(&img))
            .unwrap_or_default();
        while watch_active(run_id) {
            let pending =
                collect_pending_clips(&mut clipboard, &mut last_text_hash, &mut last_image_hash);
            if !watch_active(run_id) {
                break;
            }
            flush_pending_clips(pending, &app);
            sleep_while_active(run_id, POLL_INTERVAL_MS);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Local, TimeZone};
    use std::process::Command;

    fn temp_library() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let status = Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(dir.path())
            .status()
            .unwrap();
        assert!(status.success());
        gitmemo_core::storage::files::create_directory_structure(dir.path()).unwrap();
        dir
    }

    #[test]
    fn save_text_uses_settings_redaction_and_emits_no_files_for_short_text() {
        let dir = temp_library();
        let state = dir.path().join("state");
        std::fs::create_dir_all(&state).unwrap();
        let outcome = save_text_with_settings_at(
            dir.path(),
            &state,
            "OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz1234567890",
        )
        .unwrap();
        assert!(outcome.saved);
        assert!(outcome.redacted);
        let raw = std::fs::read_to_string(dir.path().join(outcome.path.unwrap())).unwrap();
        assert!(raw.contains("OPENAI_API_KEY=***"));

        let short = save_text_with_settings_at(dir.path(), &state, "short").unwrap();
        assert!(!short.saved);
        assert!(short.path.is_none());
    }

    #[test]
    fn cleanup_persists_state_file_and_returns_last_result() {
        let dir = temp_library();
        let state = dir.path().join("state");
        std::fs::create_dir_all(&state).unwrap();
        let old = dir.path().join("clips/2020-01-01/10-00-00-old.md");
        std::fs::create_dir_all(old.parent().unwrap()).unwrap();
        std::fs::write(
            &old,
            "---\ndate: 2020-01-01T10:00:00+08:00\nsource: clipboard\nchars: 12\n---\n\nold clip body\n",
        )
        .unwrap();

        let now = Local.with_ymd_and_hms(2026, 1, 15, 12, 0, 0).unwrap();
        let (result, removed_paths) = cleanup_clips_at(dir.path(), &state, &now).unwrap();
        assert_eq!(result.removed_count, 1);
        assert!(!old.exists());
        assert_eq!(removed_paths, vec!["clips/2020-01-01/10-00-00-old.md"]);
        assert!(cleanup_state_path(&state).is_file());
        let state_after = read_cleanup_state_at(&state).unwrap().unwrap();
        assert_eq!(state_after, result);
        assert_eq!(clipboard_status_at(dir.path()).clips_count, 0);
    }

    #[test]
    fn saves_screenshot_pair_and_registers_pending_image() {
        let dir = temp_library();
        let rgba = vec![255u8; 2 * 2 * 4];
        let saved = save_clip_image_at(dir.path(), 2, 2, rgba.clone(), false).unwrap();
        assert!(saved.png_rel.starts_with("clips/"));
        assert!(saved.png_rel.ends_with("-screenshot.png"));
        assert!(saved.md_rel.ends_with("-screenshot.md"));
        assert!(dir.path().join(&saved.png_rel).is_file());
        let md = std::fs::read_to_string(dir.path().join(&saved.md_rel)).unwrap();
        assert!(md.contains("source: clipboard-image"));
        assert!(md.contains("width: 2"));
        assert!(gitmemo_core::storage::pending_images::contains(
            dir.path(),
            &saved.png_rel
        ));
        assert_eq!(content::pending_clip_image_count_at(dir.path()), 1);

        assert!(save_clip_image_at(dir.path(), 0, 2, vec![], false).is_err());
        assert!(save_clip_image_at(dir.path(), 2, 2, vec![1, 2, 3], false).is_err());
    }
}
