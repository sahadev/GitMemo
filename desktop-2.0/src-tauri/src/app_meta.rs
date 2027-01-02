//! Application metadata for the settings/about views.

use crate::overview::resolve_sync_dir;
use crate::state::{resolve_state_dir, run_blocking};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppMeta {
    pub version: String,
    pub name: String,
    pub platform: String,
    pub data_dir: String,
    pub library_dir: String,
}

pub(crate) fn app_meta_at(sync_dir: &Path, state_dir: &Path) -> AppMeta {
    AppMeta {
        version: env!("CARGO_PKG_VERSION").to_string(),
        name: "GitMemo".to_string(),
        platform: std::env::consts::OS.to_string(),
        data_dir: state_dir.to_string_lossy().to_string(),
        library_dir: sync_dir.to_string_lossy().to_string(),
    }
}

#[tauri::command]
pub async fn get_app_meta() -> Result<AppMeta, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        Ok(app_meta_at(&sync_dir, &state_dir))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_meta_uses_package_version_and_paths() {
        let meta = app_meta_at(Path::new("/tmp/lib"), Path::new("/tmp/state"));
        assert_eq!(meta.version, "2.0.0-beta.1");
        assert_eq!(meta.name, "GitMemo");
        assert!(!meta.platform.is_empty());
        assert_eq!(meta.data_dir, "/tmp/state");
        assert_eq!(meta.library_dir, "/tmp/lib");
    }
}
