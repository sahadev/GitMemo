//! Tauri command layer for GitMemo 2.0 content views.
//!
//! All business logic lives in `gitmemo_core::services::{content, favorites}`;
//! these commands only resolve the configured library, offload blocking work
//! with `spawn_blocking`, and map errors to strings.

use crate::git_queue;
use crate::overview::resolve_sync_dir;
use gitmemo_core::services::content::{
    self, CaptureNowResult, ClipImageData, ClipImageEntry, ContentDetail, ContentListPage, CreateNoteResult,
    DeleteContentResult, ListContentParams, SaveClipsAsNoteResult, SavedAttachment, SaveContentResult, SearchPage,
    SyncImagesResult, UndoDeleteResult,
};
use gitmemo_core::services::favorites::{
    self, FavoriteEntry, SetFavoriteResult,
};

const DEFAULT_LIST_LIMIT: usize = 20;

async fn run_blocking<T, F>(work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn list_content(
    folder: String,
    kind: Option<String>,
    source: Option<String>,
    query: Option<String>,
    starred_only: Option<bool>,
    unread_only: Option<bool>,
    sort: Option<String>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<ContentListPage, String> {
    let params = ListContentParams {
        folder,
        kind,
        source,
        query,
        starred_only: starred_only.unwrap_or(false),
        unread_only: unread_only.unwrap_or(false),
        sort,
        offset: offset.unwrap_or(0),
        limit: limit.unwrap_or(DEFAULT_LIST_LIMIT),
    };
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        if params.folder.starts_with("claude-config")
            || params.folder.starts_with("cursor-config")
        {
            crate::config_sync::sync_folder(&sync_dir, &params.folder);
        }
        content::list_content_at(&sync_dir, params).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn read_content(path: String) -> Result<ContentDetail, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::read_content_at(&sync_dir, &path).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn save_content(path: String, content: String) -> Result<SaveContentResult, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::save_content_at(&sync_dir, &path, &content).map_err(|e| e.to_string())
    })
    .await?;
    git_queue::enqueue("content: save");
    Ok(result)
}

#[tauri::command]
pub async fn save_pasted_attachment(
    base64_data: String,
    mime_type: String,
    file_name: Option<String>,
) -> Result<SavedAttachment, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::save_pasted_attachment_at(
            &sync_dir,
            &base64_data,
            &mime_type,
            file_name.as_deref(),
        )
        .map_err(|e| e.to_string())
    })
    .await?;
    git_queue::enqueue("attach: pasted file");
    Ok(result)
}

#[tauri::command]
pub async fn create_note(
    title: Option<String>,
    content: String,
    kind: String,
) -> Result<CreateNoteResult, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::create_note_at(&sync_dir, title.as_deref(), &content, &kind)
            .map_err(|e| e.to_string())
    })
    .await?;
    git_queue::enqueue("content: create note");
    Ok(result)
}

#[tauri::command]
pub async fn delete_content(path: String) -> Result<DeleteContentResult, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::delete_content_at(&sync_dir, &path).map_err(|e| e.to_string())
    })
    .await?;
    git_queue::enqueue("content: delete");
    Ok(result)
}

#[tauri::command]
pub async fn undo_delete() -> Result<UndoDeleteResult, String> {
    let result = run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        content::undo_delete_at(&sync_dir).map_err(|e| e.to_string())
    })
    .await?;
    git_queue::enqueue("content: undo delete");
    Ok(result)
}

#[tauri::command]
pub async fn set_favorite(path: String, favorite: bool) -> Result<SetFavoriteResult, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        favorites::set_favorite_at(&sync_dir, &path, favorite)
    })
    .await?;
    git_queue::enqueue("favorites: update");
    Ok(result)
}

#[tauri::command]
pub async fn list_favorites() -> Result<Vec<FavoriteEntry>, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        favorites::list_favorites_at(&sync_dir)
    })
    .await
}

#[tauri::command]
pub async fn search_content(
    query: String,
    r#type: Option<String>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<SearchPage, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::search_content_at(
            &sync_dir,
            &query,
            r#type.as_deref(),
            offset.unwrap_or(0),
            limit.unwrap_or(DEFAULT_LIST_LIMIT),
        )
        .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn save_clips_as_note(paths: Vec<String>) -> Result<SaveClipsAsNoteResult, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::save_clips_as_note_at(&sync_dir, &paths).map_err(|e| e.to_string())
    })
    .await?;
    git_queue::enqueue("content: save clips as note");
    Ok(result)
}

#[tauri::command]
pub async fn capture_conversations_now() -> Result<CaptureNowResult, String> {
    let result = run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        content::capture_conversations_now_at(&sync_dir).map_err(|e| e.to_string())
    })
    .await?;
    git_queue::enqueue("conversations: capture");
    Ok(result)
}

#[tauri::command]
pub async fn read_clip_image(image_path: String) -> Result<ClipImageData, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::read_clip_image_data_at(&sync_dir, &image_path).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn list_clip_images() -> Result<Vec<ClipImageEntry>, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        content::list_clip_images_at(&sync_dir).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn delete_clip_image(image_path: String) -> Result<DeleteContentResult, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::delete_clip_image_at(&sync_dir, &image_path).map_err(|e| e.to_string())
    })
    .await?;
    git_queue::enqueue("content: delete clip image");
    Ok(result)
}

#[tauri::command]
pub async fn undo_delete_image() -> Result<UndoDeleteResult, String> {
    let result = run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        content::undo_delete_image_at(&sync_dir).map_err(|e| e.to_string())
    })
    .await?;
    git_queue::enqueue("content: undo delete image");
    Ok(result)
}

#[tauri::command]
pub async fn pending_clip_image_count() -> Result<usize, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        Ok(content::pending_clip_image_count_at(&sync_dir))
    })
    .await
}

#[tauri::command]
pub async fn sync_clip_image(image_path: String) -> Result<SyncImagesResult, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        content::sync_clip_image_at(&sync_dir, &image_path).map_err(|e| e.to_string())
    })
    .await?;
    if result.committed {
        git_queue::enqueue("content: sync screenshot");
    }
    Ok(result)
}

#[tauri::command]
pub async fn sync_pending_clip_images() -> Result<SyncImagesResult, String> {
    let result = run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        content::sync_pending_clip_images_at(&sync_dir).map_err(|e| e.to_string())
    })
    .await?;
    if result.committed {
        git_queue::enqueue("content: sync pending screenshots");
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;
    use std::path::Path;
    use std::process::Command;
    use std::sync::Mutex;

    static ENV_LOCK: Mutex<()> = Mutex::new(());

    struct EnvGuard {
        saved: Vec<(&'static str, Option<OsString>)>,
    }

    impl EnvGuard {
        fn set(key: &'static str, value: &Path) -> Self {
            let mut guard = Self { saved: Vec::new() };
            guard.push(key);
            std::env::set_var(key, value);
            guard
        }

        fn push(&mut self, key: &'static str) {
            if !self.saved.iter().any(|(saved_key, _)| *saved_key == key) {
                self.saved.push((key, std::env::var_os(key)));
            }
        }

        fn set_extra(&mut self, key: &'static str, value: &Path) {
            self.push(key);
            std::env::set_var(key, value);
        }
    }

    impl Drop for EnvGuard {
        fn drop(&mut self) {
            for (key, value) in self.saved.drain(..) {
                match value {
                    Some(value) => std::env::set_var(key, value),
                    None => std::env::remove_var(key),
                }
            }
        }
    }

    #[tokio::test]
    async fn tauri_commands_work_against_a_temp_library() {
        let _lock = ENV_LOCK.lock().unwrap();
        let temp = tempfile::tempdir().unwrap();
        let library = temp.path().join("library");
        let state = temp.path().join("state");
        std::fs::create_dir_all(&library).unwrap();
        std::fs::create_dir_all(&state).unwrap();
        let status = Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(&library)
            .status()
            .unwrap();
        assert!(status.success());
        gitmemo_core::storage::files::create_directory_structure(&library).unwrap();
        gitmemo_core::storage::files::write_note(
            &library,
            "notes/manual/alpha.md",
            "---\ntitle: Alpha\ndate: 2025-05-01T10:00:00+08:00\n---\n\n# Alpha\n\ncommand test body\n",
        )
        .unwrap();

        let mut env = EnvGuard::set("GITMEMO_PATH", &library);
        env.set_extra("GITMEMO_STATE_DIR", &state);

        let page = list_content(
            "notes".to_string(),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            Some(10),
        )
        .await
        .unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].path, "notes/manual/alpha.md");

        let detail = read_content("notes/manual/alpha.md".to_string()).await.unwrap();
        assert!(detail.exists);
        assert_eq!(detail.title, "Alpha");
        assert!(detail.content.contains("command test body"));

        let created = create_note(
            None,
            "scratch from command".to_string(),
            "scratch".to_string(),
        )
        .await
        .unwrap();
        assert!(created.detail.path.starts_with("notes/scratch/"));
        assert!(created.committed);

        let favorite = set_favorite("notes/manual/alpha.md".to_string(), true)
            .await
            .unwrap();
        assert!(favorite.favorite);
        assert!(favorite.committed);
        let favorites = list_favorites().await.unwrap();
        assert_eq!(favorites.len(), 1);
        assert_eq!(favorites[0].title, "Alpha");

        let deleted = delete_content("notes/manual/alpha.md".to_string())
            .await
            .unwrap();
        assert_eq!(deleted.deleted_paths, vec!["notes/manual/alpha.md"]);
        assert!(state.join("content-trash-manifest.json").is_file());

        let undone = undo_delete().await.unwrap();
        assert_eq!(undone.restored_paths, vec!["notes/manual/alpha.md"]);
        assert!(library.join("notes/manual/alpha.md").is_file());

        let search = search_content(
            "command test".to_string(),
            Some("note".to_string()),
            None,
            Some(10),
        )
        .await
        .unwrap();
        assert!(search.items.iter().any(|item| item.path == "notes/manual/alpha.md"));

        drop(env);
        drop(_lock);
    }
}
