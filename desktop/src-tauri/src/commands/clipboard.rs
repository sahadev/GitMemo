use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
#[cfg(desktop)]
use tauri::Emitter;

use super::settings::{self, SensitiveClipboardAction};
use super::vault;
use gitmemo_core::services::secrets;
use gitmemo_core::storage::database;

static WATCHING: AtomicBool = AtomicBool::new(false);
static WATCH_RUN_ID: AtomicU64 = AtomicU64::new(1);

#[cfg(desktop)]
fn clipboard_watch_active(run_id: u64) -> bool {
    WATCHING.load(Ordering::SeqCst) && WATCH_RUN_ID.load(Ordering::SeqCst) == run_id
}

fn index_clip_file(sync_dir: &std::path::Path, rel_path: &str) {
    super::index_service::index_file_blocking(
        sync_dir,
        rel_path,
        std::time::Duration::from_secs(2),
    );
}

fn unindex_clip_file(sync_dir: &std::path::Path, rel_path: &str) {
    super::index_service::enqueue_remove_file(sync_dir.to_path_buf(), rel_path.to_string());
}

#[cfg(desktop)]
pub fn is_watching() -> bool {
    WATCHING.load(Ordering::SeqCst)
}

#[derive(Debug, Clone, Serialize)]
pub struct ClipboardEvent {
    pub saved: bool,
    pub path: String,
    pub preview: String,
    pub timestamp: String,
    pub sensitive: bool,
    pub redacted: bool,
    pub vault_saved: bool,
}

#[derive(Debug, Serialize)]
pub struct ClipboardStatus {
    pub watching: bool,
    pub clips_count: usize,
    pub clips_dir: String,
}

// ── get_clipboard_status — works on all platforms ──

#[tauri::command]
pub async fn get_clipboard_status() -> Result<ClipboardStatus, String> {
    tokio::task::spawn_blocking(get_clipboard_status_sync)
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn get_clipboard_status_sync() -> Result<ClipboardStatus, String> {
    let sync_dir = gitmemo_core::storage::files::sync_dir();
    let clips_dir = sync_dir.join("clips");

    let count = match database::open_existing(
        &gitmemo_core::storage::files::metadata_dir(&sync_dir).join("index.db"),
    ) {
        Ok(conn) => database::count_documents_in_folder(&conn, "clips").unwrap_or(0),
        Err(_) => {
            if clips_dir.exists() {
                walkdir::WalkDir::new(&clips_dir)
                    .into_iter()
                    .filter_map(|e| e.ok())
                    .filter(|e| e.path().extension().is_some_and(|ext| ext == "md"))
                    .count()
            } else {
                0
            }
        }
    };

    Ok(ClipboardStatus {
        watching: WATCHING.load(Ordering::SeqCst),
        clips_count: count,
        clips_dir: clips_dir.to_string_lossy().to_string(),
    })
}

// ── save_clipboard_now — works on all platforms (text only) ──

#[tauri::command]
pub async fn save_clipboard_now(content: String) -> Result<ClipboardEvent, String> {
    tokio::task::spawn_blocking(move || save_clip_content(&content))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

// ── Desktop: full clipboard polling with arboard/image ──

#[cfg(desktop)]
#[tauri::command]
pub fn start_clipboard_watch(app: tauri::AppHandle) -> Result<String, String> {
    let sync_dir = gitmemo_core::storage::files::sync_dir();
    if !sync_dir.exists() {
        return Err("GitMemo not initialized. Run `gitmemo init` first.".into());
    }
    if WATCHING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok("Clipboard watch already running".into());
    }
    let run_id = WATCH_RUN_ID.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = app.emit("tray-clipboard-update", ());
    std::thread::spawn(move || {
        desktop_poll::clipboard_poll_loop(app, run_id);
    });
    Ok("Clipboard watch started".into())
}

#[cfg(desktop)]
#[tauri::command]
pub fn stop_clipboard_watch(app: tauri::AppHandle) -> Result<String, String> {
    WATCHING.store(false, Ordering::SeqCst);
    WATCH_RUN_ID.fetch_add(1, Ordering::SeqCst);
    let _ = app.emit("tray-clipboard-update", ());
    Ok("Clipboard watch stopped".into())
}

// ── Mobile stubs ──

#[cfg(not(desktop))]
#[tauri::command]
pub fn start_clipboard_watch(_app: tauri::AppHandle) -> Result<String, String> {
    Err("Background clipboard monitoring is not available on mobile".into())
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn stop_clipboard_watch(_app: tauri::AppHandle) -> Result<String, String> {
    Ok("Not running".into())
}

// ── Shared text clip saving (no arboard/image dependency) ──

fn local_timestamp(now: &chrono::DateTime<chrono::Local>) -> String {
    now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

/// Check recent 100 clips for duplicates and remove old ones if found
fn remove_duplicate_clips(sync_dir: &std::path::Path, new_content: &str) -> Result<(), String> {
    let clips_dir = sync_dir.join("clips");
    if !clips_dir.exists() {
        return Ok(());
    }

    // Prefer the SQLite index for the recent-clip window; walking every clip on
    // every copy gets linearly slower as the history grows.
    let indexed: Option<Vec<std::path::PathBuf>> = (|| {
        let db_path = gitmemo_core::storage::files::metadata_dir(sync_dir).join("index.db");
        let conn = database::open_existing(&db_path).ok()?;
        if !database::index_is_ready(&conn).ok()? {
            return None;
        }
        let paths = database::recent_clip_paths(&conn, 100).ok()?;
        Some(paths.into_iter().map(|rel| sync_dir.join(rel)).collect())
    })();

    let recent_clips: Vec<std::path::PathBuf> = match indexed {
        Some(paths) => paths,
        None => {
            let mut clip_files: Vec<_> = walkdir::WalkDir::new(&clips_dir)
                .into_iter()
                .filter_map(|e| e.ok())
                .filter(|e| {
                    e.path().extension().is_some_and(|ext| ext == "md")
                        && e.path().file_name().is_some_and(|name| {
                            let name_str = name.to_string_lossy();
                            !name_str.contains("screenshot")
                        })
                })
                .filter_map(|e| {
                    let path = e.path().to_path_buf();
                    let metadata = std::fs::metadata(&path).ok()?;
                    let modified = metadata.modified().ok()?;
                    Some((path, modified))
                })
                .collect();
            clip_files.sort_by(|a, b| b.1.cmp(&a.1));
            clip_files.into_iter().take(100).map(|(path, _)| path).collect()
        }
    };

    // Extract content from markdown files and check for duplicates
    for path in recent_clips {
        if !path.is_file() {
            continue;
        }
        if let Ok(file_content) = std::fs::read_to_string(&path) {
            // Extract the actual content after frontmatter
            let content = extract_clip_content(&file_content);

            // If content matches, delete the old file
            if content.trim() == new_content.trim() {
                if let Err(e) = std::fs::remove_file(&path) {
                    log::warn!("Failed to remove duplicate clip {:?}: {}", path, e);
                } else {
                    log::info!("Removed duplicate clip: {:?}", path);
                    if let Ok(rel) = path.strip_prefix(sync_dir) {
                        unindex_clip_file(sync_dir, &rel.to_string_lossy().replace('\\', "/"));
                    }
                    super::git_queue::enqueue("clip: remove duplicate".to_string());
                }
                break; // Only remove the first (most recent) duplicate
            }
        }
    }

    Ok(())
}

/// Extract actual content from markdown file (skip frontmatter)
fn extract_clip_content(file_content: &str) -> String {
    let lines: Vec<&str> = file_content.lines().collect();

    // Check if file starts with frontmatter
    if lines.first() == Some(&"---") {
        // Find the closing ---
        if let Some(end_idx) = lines.iter().skip(1).position(|&line| line == "---") {
            // Content starts after the second ---
            return lines[(end_idx + 2)..].join("\n");
        }
    }

    // No frontmatter, return as is
    file_content.to_string()
}

fn should_redact_sensitive_clipboard(
    sensitive: bool,
    action: &SensitiveClipboardAction,
) -> bool {
    sensitive && action != &SensitiveClipboardAction::Plaintext
}

fn should_save_sensitive_clipboard_to_vault(
    sensitive: bool,
    vault_enabled: bool,
    vault_unlocked: bool,
) -> bool {
    sensitive && vault_enabled && vault_unlocked
}

pub(crate) fn save_clip_content(content: &str) -> Result<ClipboardEvent, String> {
    use gitmemo_core::storage::files;

    let sync_dir = files::sync_dir();
    if !sync_dir.exists() {
        return Err("GitMemo not initialized".into());
    }

    let scan = secrets::scan_text(content);
    let sensitive = scan.has_secret;
    let desktop_settings = settings::current_settings();
    let should_redact = should_redact_sensitive_clipboard(
        sensitive,
        &desktop_settings.sensitive_clipboard_action,
    );
    let clip_content = if should_redact {
        secrets::redact_text(content)
    } else {
        content.to_string()
    };
    let vault_saved = if should_save_sensitive_clipboard_to_vault(
        sensitive,
        desktop_settings.vault_enabled,
        vault::is_unlocked(),
    ) {
        match vault::save_clipboard_secret(content, secrets::dominant_kind(&scan)) {
            Ok(_) => true,
            Err(e) => {
                log::warn!("Sensitive clipboard vault save skipped: {}", e);
                false
            }
        }
    } else {
        false
    };

    // Check for duplicates in recent 100 clips and remove if found
    if let Err(e) = remove_duplicate_clips(&sync_dir, &clip_content) {
        log::warn!("Failed to check/remove duplicates: {}", e);
    }

    let now = chrono::Local::now();
    let date_str = now.format("%Y-%m-%d").to_string();
    let time_str = now.format("%H-%M-%S").to_string();

    let clips_dir = sync_dir.join("clips").join(&date_str);
    std::fs::create_dir_all(&clips_dir).map_err(|e| e.to_string())?;

    let title: String = clip_content
        .lines()
        .next()
        .unwrap_or("clip")
        .chars()
        .take(30)
        .collect::<String>()
        .trim()
        .to_string();

    let safe_title: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();

    let filename = format!("{}-{}.md", time_str, safe_title);
    let full_path = clips_dir.join(&filename);
    let rel_path = format!("clips/{}/{}", date_str, filename);

    let md = format!(
        "---\ndate: {}\nsource: clipboard\nchars: {}\n---\n\n{}\n",
        local_timestamp(&now),
        clip_content.len(),
        clip_content
    );
    std::fs::write(&full_path, &md).map_err(|e| e.to_string())?;
    index_clip_file(&sync_dir, &rel_path);

    let msg = format!("clip: {}", title.chars().take(40).collect::<String>());
    super::git_queue::enqueue(msg);

    let preview: String = clip_content.chars().take(80).collect();

    Ok(ClipboardEvent {
        saved: true,
        path: rel_path,
        preview,
        timestamp: now.format("%H:%M:%S").to_string(),
        sensitive,
        redacted: should_redact,
        vault_saved,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sensitive_clipboard_redacts_by_default() {
        assert!(should_redact_sensitive_clipboard(
            true,
            &SensitiveClipboardAction::Redact
        ));
        assert!(!should_redact_sensitive_clipboard(
            true,
            &SensitiveClipboardAction::Plaintext
        ));
        assert!(!should_redact_sensitive_clipboard(
            false,
            &SensitiveClipboardAction::Redact
        ));
    }

    #[test]
    fn vault_save_requires_sensitive_enabled_and_unlocked() {
        assert!(should_save_sensitive_clipboard_to_vault(true, true, true));
        assert!(!should_save_sensitive_clipboard_to_vault(false, true, true));
        assert!(!should_save_sensitive_clipboard_to_vault(true, false, true));
        assert!(!should_save_sensitive_clipboard_to_vault(true, true, false));
    }
}

// ── Desktop polling internals (arboard, image, dispatch2) ──

#[cfg(desktop)]
pub(crate) mod desktop_poll {
    use super::*;
    use gitmemo_core::storage::{files, git};
    use sha2::{Digest, Sha256};
    use std::path::Path;
    use std::sync::atomic::Ordering;
    #[cfg(target_os = "macos")]
    use std::sync::{Arc, Mutex};
    use tauri::{AppHandle, Emitter};

    const MIN_LENGTH: usize = 10;
    const POLL_INTERVAL_MS: u64 = 300;

    fn local_timestamp(now: &chrono::DateTime<chrono::Local>) -> String {
        now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
    }

    enum PendingClip {
        Text(String),
        Image {
            width: usize,
            height: usize,
            bytes: Vec<u8>,
        },
    }

    fn is_redundant_image_data_url(text: &str) -> bool {
        let t = text.trim_start();
        t.starts_with("data:image/") && t.contains(";base64,")
    }

    fn is_clipboard_file_list(text: &str) -> bool {
        let mut saw_path = false;
        for line in text.lines().map(str::trim).filter(|line| !line.is_empty()) {
            if let Some(url) = line.strip_prefix("file://") {
                let candidate = format!("file://{}", url);
                if let Ok(parsed) = url::Url::parse(&candidate) {
                    if let Ok(path) = parsed.to_file_path() {
                        if path.exists() {
                            saw_path = true;
                            continue;
                        }
                    }
                }
            }
            let path = Path::new(line);
            if path.is_absolute() && path.exists() {
                saw_path = true;
                continue;
            }
            return false;
        }
        saw_path
    }

    fn collect_pending_clips(
        clipboard: &mut arboard::Clipboard,
        last_text_hash: &mut String,
        last_image_hash: &mut String,
    ) -> Vec<PendingClip> {
        let mut pending = Vec::new();
        let img_result = clipboard.get_image();
        let has_raster_image = matches!(&img_result, Ok(img) if img.width > 0 && img.height > 0);

        if let Ok(text) = clipboard.get_text() {
            if !text.is_empty() {
                let hash = content_hash(&text);
                if hash != *last_text_hash {
                    if has_raster_image && is_redundant_image_data_url(&text) {
                        *last_text_hash = hash;
                    } else {
                        if is_clipboard_file_list(&text) {
                            // Finder and many tools place copied files on the clipboard as
                            // file:// or absolute paths. Treat that as a system clipboard
                            // artifact, not as an implicit request to import files.
                            *last_text_hash = hash;
                        } else if text.len() >= MIN_LENGTH {
                            *last_text_hash = hash;
                            pending.push(PendingClip::Text(text));
                        }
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

    fn flush_pending_clips(pending: Vec<PendingClip>) -> Vec<ClipboardEvent> {
        let mut events = Vec::new();
        for item in pending {
            match item {
                PendingClip::Text(text) => {
                    if let Ok(event) = save_clip_content(&text) {
                        events.push(event);
                    }
                }
                PendingClip::Image {
                    width,
                    height,
                    bytes,
                } => match save_clip_image_from_rgba(width, height, bytes) {
                    Ok(event) => events.push(event),
                    Err(e) => log::warn!("clipboard image save skipped: {}", e),
                },
            }
        }
        events
    }

    fn sleep_while_active(run_id: u64, duration_ms: u64) {
        let mut remaining = duration_ms;
        while remaining > 0 && clipboard_watch_active(run_id) {
            let step = remaining.min(40);
            std::thread::sleep(std::time::Duration::from_millis(step));
            remaining -= step;
        }
    }

    pub fn clipboard_poll_loop(app: AppHandle, run_id: u64) {
        #[cfg(target_os = "macos")]
        {
            let state = Arc::new(Mutex::new((String::new(), String::new())));
            if !clipboard_watch_active(run_id) {
                return;
            }
            dispatch2::run_on_main(|_mtm| {
                let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
                let (ref mut last_text_hash, ref mut last_image_hash) = *guard;
                let mut clipboard = match arboard::Clipboard::new() {
                    Ok(cb) => cb,
                    Err(e) => {
                        log::error!("Failed to init clipboard: {}", e);
                        if WATCH_RUN_ID.load(Ordering::SeqCst) == run_id {
                            WATCHING.store(false, Ordering::SeqCst);
                        }
                        return;
                    }
                };
                if let Ok(t) = clipboard.get_text() {
                    if !t.is_empty() {
                        *last_text_hash = content_hash(&t);
                    }
                }
                if let Ok(img) = clipboard.get_image() {
                    if img.width > 0 && img.height > 0 {
                        *last_image_hash = image_hash(&img);
                    }
                }
            });
            while clipboard_watch_active(run_id) {
                let state_c = Arc::clone(&state);
                let events = dispatch2::run_on_main(move |_mtm| {
                    let mut guard = state_c.lock().unwrap_or_else(|e| e.into_inner());
                    let (ref mut last_text_hash, ref mut last_image_hash) = *guard;
                    let mut clipboard = match arboard::Clipboard::new() {
                        Ok(cb) => cb,
                        Err(e) => {
                            log::error!("Failed to init clipboard: {}", e);
                            return Vec::new();
                        }
                    };
                    collect_pending_clips(&mut clipboard, last_text_hash, last_image_hash)
                });
                if !clipboard_watch_active(run_id) {
                    break;
                }
                let events = flush_pending_clips(events);
                if !clipboard_watch_active(run_id) {
                    break;
                }
                for event in events {
                    let _ = app.emit("clipboard-saved", &event);
                }
                sleep_while_active(run_id, POLL_INTERVAL_MS);
            }
            return;
        }

        #[cfg(not(target_os = "macos"))]
        {
            let mut clipboard = match arboard::Clipboard::new() {
                Ok(cb) => cb,
                Err(e) => {
                    log::error!("Failed to init clipboard: {}", e);
                    if WATCH_RUN_ID.load(Ordering::SeqCst) == run_id {
                        WATCHING.store(false, Ordering::SeqCst);
                    }
                    return;
                }
            };
            let mut last_text_hash = clipboard
                .get_text()
                .ok()
                .filter(|t| !t.is_empty())
                .map(|t| content_hash(&t))
                .unwrap_or_default();
            let mut last_image_hash = clipboard
                .get_image()
                .ok()
                .filter(|img| img.width > 0 && img.height > 0)
                .map(|img| image_hash(&img))
                .unwrap_or_default();
            while clipboard_watch_active(run_id) {
                let pending = collect_pending_clips(
                    &mut clipboard,
                    &mut last_text_hash,
                    &mut last_image_hash,
                );
                if !clipboard_watch_active(run_id) {
                    break;
                }
                for event in flush_pending_clips(pending) {
                    let _ = app.emit("clipboard-saved", &event);
                }
                sleep_while_active(run_id, POLL_INTERVAL_MS);
            }
        }
    }

    fn content_hash(content: &str) -> String {
        let mut hasher = Sha256::new();
        hasher.update(content.as_bytes());
        format!("{:x}", hasher.finalize())
    }

    fn image_hash(img: &arboard::ImageData) -> String {
        let mut hasher = Sha256::new();
        hasher.update(&(img.width as u32).to_le_bytes());
        hasher.update(&(img.height as u32).to_le_bytes());
        let bytes = img.bytes.as_ref();
        let sample_len = 8192.min(bytes.len());
        hasher.update(&bytes[..sample_len]);
        if bytes.len() > sample_len {
            hasher.update(&bytes[bytes.len() - sample_len..]);
        }
        format!("{:x}", hasher.finalize())
    }

    const MAX_CLIPBOARD_IMAGE_PIXELS: u64 = 25_000_000;

    fn save_clip_image_from_rgba(
        width: usize,
        height: usize,
        bytes: Vec<u8>,
    ) -> Result<ClipboardEvent, String> {
        let sync_dir = files::sync_dir();
        if !sync_dir.exists() {
            return Err("GitMemo not initialized".into());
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

        let clips_dir = sync_dir.join("clips").join(&date_str);
        std::fs::create_dir_all(&clips_dir).map_err(|e| e.to_string())?;

        let png_filename = format!("{}-screenshot.png", time_str);
        let png_path = clips_dir.join(&png_filename);

        let img_buf: image::ImageBuffer<image::Rgba<u8>, Vec<u8>> =
            image::ImageBuffer::from_raw(w32, h32, bytes).ok_or("Failed to create image buffer")?;
        img_buf
            .save_with_format(&png_path, image::ImageFormat::Png)
            .map_err(|e| format!("Failed to save PNG: {}", e))?;

        let md_filename = format!("{}-screenshot.md", time_str);
        let md_path = clips_dir.join(&md_filename);
        let rel_path = format!("clips/{}/{}", date_str, md_filename);

        let md = format!(
            "---\ndate: {}\nsource: clipboard-image\nwidth: {}\nheight: {}\n---\n\n![screenshot]({})\n",
            local_timestamp(&now), width, height, png_filename
        );
        std::fs::write(&md_path, &md).map_err(|e| e.to_string())?;
        index_clip_file(&sync_dir, &rel_path);

        // Keep the image out of git until the user syncs it from its detail
        // page. Both files are registered so the detail page can show the pair,
        // but the commit filter below is driven by path rules, not by this
        // registry - a damaged registry must never stage the image.
        let png_rel = format!("clips/{}/{}", date_str, png_filename);
        if settings::current_settings().commit_clipboard_images {
            let dir = sync_dir.clone();
            let allowed: Vec<String> = vec![png_rel.clone(), rel_path.clone()];
            std::thread::spawn(move || {
                let refs: Vec<&str> = allowed.iter().map(|s| s.as_str()).collect();
                let _ = git::commit_and_push_allowing(&dir, "clip: screenshot", &refs);
            });
        } else if let Err(e) =
            gitmemo_core::storage::pending_images::add(&sync_dir, &[&png_rel, &rel_path])
        {
            log::error!("Failed to mark screenshot as pending sync: {}", e);
        }

        Ok(ClipboardEvent {
            saved: true,
            path: rel_path,
            preview: format!("Screenshot {}x{}", width, height),
            timestamp: now.format("%H:%M:%S").to_string(),
            sensitive: false,
            redacted: false,
            vault_saved: false,
        })
    }
}
