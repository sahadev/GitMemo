use std::sync::atomic::{AtomicU64, Ordering};

use crate::overview::resolve_sync_dir;
use crate::state::resolve_state_dir;

#[cfg(desktop)]
mod desktop {
    use super::*;
    use base64::Engine;
    use sha2::{Digest, Sha256};
    use std::path::{Path, PathBuf};
    use std::time::UNIX_EPOCH;

    const DEFAULT_MAX_EDGE: u32 = 480;
    const THUMBNAIL_CACHE_DIR: &str = "thumbnails";
    const PRUNE_EVERY: u64 = 100;
    const PRUNE_KEEP: usize = 2000;
    static GENERATED_SINCE_PRUNE: AtomicU64 = AtomicU64::new(0);

    fn cache_dir(sync_dir: &Path) -> PathBuf {
        resolve_state_dir(sync_dir).join(THUMBNAIL_CACHE_DIR)
    }

    fn cache_key(file_path: &str, full_path: &Path, max_edge: u32) -> String {
        let mut hasher = Sha256::new();
        hasher.update(file_path.as_bytes());
        hasher.update(b"|");
        hasher.update(max_edge.to_le_bytes());
        if let Ok(meta) = full_path.metadata() {
            let mtime_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis())
                .unwrap_or(0);
            hasher.update(mtime_ms.to_le_bytes());
            hasher.update(meta.len().to_le_bytes());
        }
        format!("{:x}", hasher.finalize())
    }

    fn prune_cache(dir: &Path) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        let mut files: Vec<(PathBuf, std::time::SystemTime)> = entries
            .filter_map(|entry| entry.ok())
            .filter_map(|entry| {
                let path = entry.path();
                let meta = entry.metadata().ok()?;
                if !meta.is_file() {
                    return None;
                }
                Some((path, meta.modified().ok()?))
            })
            .collect();
        if files.len() <= PRUNE_KEEP {
            return;
        }
        files.sort_by(|a, b| b.1.cmp(&a.1));
        for (path, _) in files.into_iter().skip(PRUNE_KEEP) {
            let _ = std::fs::remove_file(path);
        }
    }

    pub fn read_thumbnail_sync(file_path: &str, max_edge: Option<u32>) -> Result<String, String> {
        let max_edge = max_edge.unwrap_or(DEFAULT_MAX_EDGE).clamp(64, 2048);
        let sync_dir = resolve_sync_dir();
        let rel = file_path.trim().replace('\\', "/");
        let rel = rel.trim_start_matches('/');
        if rel.is_empty() || rel.contains("..") || Path::new(rel).is_absolute() {
            return Err("Invalid image path".to_string());
        }
        let full_path = sync_dir.join(rel);
        if !full_path.is_file() {
            return Err(format!("File not found: {file_path}"));
        }
        let dir = cache_dir(&sync_dir);
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let key = cache_key(rel, &full_path, max_edge);
        let cache_path = dir.join(format!("{key}.png"));

        if !cache_path.is_file() {
            let source = std::fs::read(&full_path).map_err(|e| e.to_string())?;
            let image = image::load_from_memory(&source).map_err(|e| e.to_string())?;
            let width = image.width().min(max_edge);
            let height = image.height().min(max_edge);
            let thumb = image::imageops::thumbnail(&image, width, height);
            thumb
                .save_with_format(&cache_path, image::ImageFormat::Png)
                .map_err(|e| e.to_string())?;
            let count = GENERATED_SINCE_PRUNE.fetch_add(1, Ordering::Relaxed) + 1;
            if count % PRUNE_EVERY == 0 {
                prune_cache(&dir);
            }
        }

        let bytes = std::fs::read(&cache_path).map_err(|e| e.to_string())?;
        Ok(base64::engine::general_purpose::STANDARD.encode(&bytes))
    }
}

#[tauri::command]
pub async fn read_image_thumbnail(
    file_path: String,
    max_edge: Option<u32>,
) -> Result<String, String> {
    #[cfg(desktop)]
    {
        tokio::task::spawn_blocking(move || desktop::read_thumbnail_sync(&file_path, max_edge))
            .await
            .map_err(|e| format!("Task join error: {e}"))?
    }
    #[cfg(not(desktop))]
    {
        let _ = (file_path, max_edge);
        Err("Image thumbnails are only available on desktop".into())
    }
}
