//! App settings persisted to `<state_dir>/desktop_settings.toml` using the
//! legacy TOML layout, plus the library language stored in `<state_dir>/config.toml`.

use crate::overview::resolve_sync_dir;
use crate::state::{resolve_state_dir, run_blocking, write_string_atomic};
use gitmemo_core::utils::config::{Config, GitConfig};
use serde::{Deserialize, Serialize};
use std::path::Path;

pub const SETTINGS_FILE: &str = "desktop_settings.toml";
pub const IMPORT_FILE_SIZE_LIMIT_MIN_KB: u64 = 500;
pub const IMPORT_FILE_SIZE_LIMIT_MAX_KB: u64 = 20 * 1024;
pub const IMPORT_FILE_SIZE_LIMIT_DEFAULT_KB: u64 = 2 * 1024;
pub const TEXT_CLIP_RETENTION_DEFAULT_DAYS: u32 = 30;
pub const CLIPS_QUOTA_DEFAULT_GB: u32 = 4;

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ProxyMode {
    #[default]
    System,
    None,
    Custom,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum SensitiveClipboardAction {
    #[default]
    Redact,
    Plaintext,
}

fn default_true() -> bool {
    true
}
fn default_global_search_shortcut() -> String {
    "CmdOrCtrl+Shift+G".into()
}
fn default_app_search_shortcut() -> String {
    "CmdOrCtrl+K".into()
}
fn default_quick_note_shortcut() -> String {
    "CmdOrCtrl+N".into()
}
fn default_find_in_document_shortcut() -> String {
    "CmdOrCtrl+F".into()
}
fn default_edit_selected_shortcut() -> String {
    "CmdOrCtrl+E".into()
}
fn default_delete_selected_shortcut() -> String {
    "CmdOrCtrl+Delete".into()
}
fn default_refresh_selected_shortcut() -> String {
    "CmdOrCtrl+R".into()
}
fn default_favorite_selected_shortcut() -> String {
    "CmdOrCtrl+Shift+S".into()
}
fn default_toggle_split_preview_shortcut() -> String {
    "CmdOrCtrl+\\".into()
}
fn default_copy_selected_shortcut() -> String {
    "CmdOrCtrl+Shift+C".into()
}
fn default_more_actions_shortcut() -> String {
    "CmdOrCtrl+.".into()
}
fn default_import_file_size_limit_kb() -> u64 {
    IMPORT_FILE_SIZE_LIMIT_DEFAULT_KB
}
fn default_text_clip_retention_days() -> u32 {
    TEXT_CLIP_RETENTION_DEFAULT_DAYS
}
fn default_clips_quota_gb() -> u32 {
    CLIPS_QUOTA_DEFAULT_GB
}

fn normalize_text_clip_retention_days(days: u32) -> u32 {
    match days {
        0 | 30 | 90 => days,
        _ => TEXT_CLIP_RETENTION_DEFAULT_DAYS,
    }
}

fn normalize_clips_quota_gb(gb: u32) -> u32 {
    match gb {
        4 | 8 | 16 => gb,
        _ => CLIPS_QUOTA_DEFAULT_GB,
    }
}
fn default_language() -> String {
    "en".into()
}

fn normalize_import_file_size_limit_kb(kb: u64) -> u64 {
    kb.clamp(
        IMPORT_FILE_SIZE_LIMIT_MIN_KB,
        IMPORT_FILE_SIZE_LIMIT_MAX_KB,
    )
}

// ── Persisted TOML layout (snake_case, legacy-compatible) ───────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
struct KeyboardShortcutsFile {
    #[serde(default = "default_global_search_shortcut")]
    global_search: String,
    #[serde(default = "default_app_search_shortcut")]
    app_search: String,
    #[serde(default = "default_quick_note_shortcut")]
    quick_note: String,
    #[serde(default = "default_find_in_document_shortcut")]
    find_in_document: String,
    #[serde(default = "default_edit_selected_shortcut")]
    edit_selected: String,
    #[serde(default = "default_delete_selected_shortcut")]
    delete_selected: String,
    #[serde(default = "default_refresh_selected_shortcut")]
    refresh_selected: String,
    #[serde(default = "default_favorite_selected_shortcut")]
    favorite_selected: String,
    #[serde(default = "default_toggle_split_preview_shortcut")]
    toggle_split_preview: String,
    #[serde(default = "default_copy_selected_shortcut")]
    copy_selected: String,
    #[serde(default = "default_more_actions_shortcut")]
    more_actions: String,
}

impl Default for KeyboardShortcutsFile {
    fn default() -> Self {
        Self {
            global_search: default_global_search_shortcut(),
            app_search: default_app_search_shortcut(),
            quick_note: default_quick_note_shortcut(),
            find_in_document: default_find_in_document_shortcut(),
            edit_selected: default_edit_selected_shortcut(),
            delete_selected: default_delete_selected_shortcut(),
            refresh_selected: default_refresh_selected_shortcut(),
            favorite_selected: default_favorite_selected_shortcut(),
            toggle_split_preview: default_toggle_split_preview_shortcut(),
            copy_selected: default_copy_selected_shortcut(),
            more_actions: default_more_actions_shortcut(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SettingsFile {
    #[serde(default)]
    autostart: bool,
    #[serde(default = "default_true")]
    clipboard_autostart: bool,
    #[serde(default = "default_true")]
    clipboard_auto_refresh: bool,
    #[serde(default)]
    commit_clipboard_images: bool,
    #[serde(default)]
    control_copy_paste: bool,
    #[serde(default)]
    sensitive_clipboard_action: SensitiveClipboardAction,
    #[serde(default)]
    vault_enabled: bool,
    #[serde(default)]
    proxy_mode: ProxyMode,
    #[serde(default)]
    proxy_url: String,
    #[serde(default)]
    shortcuts: KeyboardShortcutsFile,
    #[serde(default = "default_import_file_size_limit_kb")]
    import_file_size_limit_kb: u64,
    #[serde(default = "default_text_clip_retention_days")]
    text_clip_retention_days: u32,
    #[serde(default = "default_clips_quota_gb")]
    clips_quota_gb: u32,
}

impl Default for SettingsFile {
    fn default() -> Self {
        Self {
            autostart: false,
            clipboard_autostart: true,
            clipboard_auto_refresh: true,
            commit_clipboard_images: false,
            control_copy_paste: false,
            sensitive_clipboard_action: SensitiveClipboardAction::Redact,
            vault_enabled: false,
            proxy_mode: ProxyMode::System,
            proxy_url: String::new(),
            shortcuts: KeyboardShortcutsFile::default(),
            import_file_size_limit_kb: IMPORT_FILE_SIZE_LIMIT_DEFAULT_KB,
            text_clip_retention_days: TEXT_CLIP_RETENTION_DEFAULT_DAYS,
            clips_quota_gb: CLIPS_QUOTA_DEFAULT_GB,
        }
    }
}

// ── API DTOs (camelCase) ────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct KeyboardShortcuts {
    #[serde(default = "default_global_search_shortcut")]
    pub global_search: String,
    #[serde(default = "default_app_search_shortcut")]
    pub app_search: String,
    #[serde(default = "default_quick_note_shortcut")]
    pub quick_note: String,
    #[serde(default = "default_find_in_document_shortcut")]
    pub find_in_document: String,
    #[serde(default = "default_edit_selected_shortcut")]
    pub edit_selected: String,
    #[serde(default = "default_delete_selected_shortcut")]
    pub delete_selected: String,
    #[serde(default = "default_refresh_selected_shortcut")]
    pub refresh_selected: String,
    #[serde(default = "default_favorite_selected_shortcut")]
    pub favorite_selected: String,
    #[serde(default = "default_toggle_split_preview_shortcut")]
    pub toggle_split_preview: String,
    #[serde(default = "default_copy_selected_shortcut")]
    pub copy_selected: String,
    #[serde(default = "default_more_actions_shortcut")]
    pub more_actions: String,
}

impl Default for KeyboardShortcuts {
    fn default() -> Self {
        Self {
            global_search: default_global_search_shortcut(),
            app_search: default_app_search_shortcut(),
            quick_note: default_quick_note_shortcut(),
            find_in_document: default_find_in_document_shortcut(),
            edit_selected: default_edit_selected_shortcut(),
            delete_selected: default_delete_selected_shortcut(),
            refresh_selected: default_refresh_selected_shortcut(),
            favorite_selected: default_favorite_selected_shortcut(),
            toggle_split_preview: default_toggle_split_preview_shortcut(),
            copy_selected: default_copy_selected_shortcut(),
            more_actions: default_more_actions_shortcut(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default)]
    pub autostart: bool,
    #[serde(default = "default_true")]
    pub clipboard_autostart: bool,
    #[serde(default = "default_true")]
    pub clipboard_auto_refresh: bool,
    #[serde(default)]
    pub commit_clipboard_images: bool,
    #[serde(default)]
    pub control_copy_paste: bool,
    #[serde(default)]
    pub sensitive_clipboard_action: SensitiveClipboardAction,
    #[serde(default)]
    pub vault_enabled: bool,
    #[serde(default)]
    pub proxy_mode: ProxyMode,
    #[serde(default)]
    pub proxy_url: String,
    #[serde(default)]
    pub shortcuts: KeyboardShortcuts,
    #[serde(default = "default_import_file_size_limit_kb")]
    pub import_file_size_limit_kb: u64,
    #[serde(default = "default_text_clip_retention_days")]
    pub text_clip_retention_days: u32,
    #[serde(default = "default_clips_quota_gb")]
    pub clips_quota_gb: u32,
    #[serde(default = "default_language")]
    pub language: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            autostart: false,
            clipboard_autostart: true,
            clipboard_auto_refresh: true,
            commit_clipboard_images: false,
            control_copy_paste: false,
            sensitive_clipboard_action: SensitiveClipboardAction::Redact,
            vault_enabled: false,
            proxy_mode: ProxyMode::System,
            proxy_url: String::new(),
            shortcuts: KeyboardShortcuts::default(),
            import_file_size_limit_kb: IMPORT_FILE_SIZE_LIMIT_DEFAULT_KB,
            text_clip_retention_days: TEXT_CLIP_RETENTION_DEFAULT_DAYS,
            clips_quota_gb: CLIPS_QUOTA_DEFAULT_GB,
            language: default_language(),
        }
    }
}

impl From<&SettingsFile> for Settings {
    fn from(file: &SettingsFile) -> Self {
        Self {
            autostart: file.autostart,
            clipboard_autostart: file.clipboard_autostart,
            clipboard_auto_refresh: file.clipboard_auto_refresh,
            commit_clipboard_images: file.commit_clipboard_images,
            control_copy_paste: file.control_copy_paste,
            sensitive_clipboard_action: file.sensitive_clipboard_action.clone(),
            vault_enabled: file.vault_enabled,
            proxy_mode: file.proxy_mode.clone(),
            proxy_url: file.proxy_url.clone(),
            shortcuts: KeyboardShortcuts {
                global_search: file.shortcuts.global_search.clone(),
                app_search: file.shortcuts.app_search.clone(),
                quick_note: file.shortcuts.quick_note.clone(),
                find_in_document: file.shortcuts.find_in_document.clone(),
                edit_selected: file.shortcuts.edit_selected.clone(),
                delete_selected: file.shortcuts.delete_selected.clone(),
                refresh_selected: file.shortcuts.refresh_selected.clone(),
                favorite_selected: file.shortcuts.favorite_selected.clone(),
                toggle_split_preview: file.shortcuts.toggle_split_preview.clone(),
                copy_selected: file.shortcuts.copy_selected.clone(),
                more_actions: file.shortcuts.more_actions.clone(),
            },
            import_file_size_limit_kb: normalize_import_file_size_limit_kb(
                file.import_file_size_limit_kb,
            ),
            text_clip_retention_days: normalize_text_clip_retention_days(
                file.text_clip_retention_days,
            ),
            clips_quota_gb: normalize_clips_quota_gb(file.clips_quota_gb),
            language: default_language(),
        }
    }
}

impl From<&Settings> for SettingsFile {
    fn from(settings: &Settings) -> Self {
        Self {
            autostart: settings.autostart,
            clipboard_autostart: settings.clipboard_autostart,
            clipboard_auto_refresh: settings.clipboard_auto_refresh,
            commit_clipboard_images: settings.commit_clipboard_images,
            control_copy_paste: settings.control_copy_paste,
            sensitive_clipboard_action: settings.sensitive_clipboard_action.clone(),
            vault_enabled: settings.vault_enabled,
            proxy_mode: settings.proxy_mode.clone(),
            proxy_url: settings.proxy_url.trim().to_string(),
            shortcuts: KeyboardShortcutsFile {
                global_search: settings.shortcuts.global_search.clone(),
                app_search: settings.shortcuts.app_search.clone(),
                quick_note: settings.shortcuts.quick_note.clone(),
                find_in_document: settings.shortcuts.find_in_document.clone(),
                edit_selected: settings.shortcuts.edit_selected.clone(),
                delete_selected: settings.shortcuts.delete_selected.clone(),
                refresh_selected: settings.shortcuts.refresh_selected.clone(),
                favorite_selected: settings.shortcuts.favorite_selected.clone(),
                toggle_split_preview: settings.shortcuts.toggle_split_preview.clone(),
                copy_selected: settings.shortcuts.copy_selected.clone(),
                more_actions: settings.shortcuts.more_actions.clone(),
            },
            import_file_size_limit_kb: normalize_import_file_size_limit_kb(
                settings.import_file_size_limit_kb,
            ),
            text_clip_retention_days: normalize_text_clip_retention_days(
                settings.text_clip_retention_days,
            ),
            clips_quota_gb: normalize_clips_quota_gb(settings.clips_quota_gb),
        }
    }
}

// ── Load / save ─────────────────────────────────────────────────────────────

fn settings_path(state_dir: &Path) -> std::path::PathBuf {
    state_dir.join(SETTINGS_FILE)
}

fn config_path(state_dir: &Path) -> std::path::PathBuf {
    state_dir.join("config.toml")
}

/// Read `lang` from `<state_dir>/config.toml`, defaulting to `"en"`.
pub(crate) fn load_language_at(state_dir: &Path) -> String {
    let path = config_path(state_dir);
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return default_language();
    };
    let Ok(value) = toml::from_str::<toml::Value>(&raw) else {
        return default_language();
    };
    value
        .get("lang")
        .and_then(|lang| lang.as_str())
        .map(str::trim)
        .filter(|lang| !lang.is_empty())
        .unwrap_or("en")
        .to_string()
}

fn save_language_at(state_dir: &Path, lang: &str) -> Result<(), String> {
    if !matches!(lang, "en" | "zh") {
        return Err(format!("Unsupported language: {lang}"));
    }
    let path = config_path(state_dir);
    let existed = path.exists();
    let mut config = if existed {
        Config::load(&path).map_err(|e| format!("Failed to read config.toml: {e}"))?
    } else {
        Config {
            git: GitConfig {
                remote: String::new(),
                branch: "main".to_string(),
                ssh_key_path: None,
                access_token: None,
            },
            lang: lang.to_string(),
        }
    };
    if existed && config.lang == lang {
        return Ok(());
    }
    config.lang = lang.to_string();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    config.save(&path).map_err(|e| e.to_string())
}

pub(crate) fn load_settings_at(state_dir: &Path) -> Settings {
    let path = settings_path(state_dir);
    let mut settings = match std::fs::read_to_string(&path) {
        Ok(content) => match toml::from_str::<SettingsFile>(&content) {
            Ok(file) => Settings::from(&file),
            Err(_) => Settings::default(),
        },
        Err(_) => Settings::default(),
    };
    settings.import_file_size_limit_kb =
        normalize_import_file_size_limit_kb(settings.import_file_size_limit_kb);
    settings.text_clip_retention_days =
        normalize_text_clip_retention_days(settings.text_clip_retention_days);
    settings.clips_quota_gb = normalize_clips_quota_gb(settings.clips_quota_gb);
    settings.language = load_language_at(state_dir);
    settings
}

fn validate_proxy_url(mode: &ProxyMode, url: &str) -> Result<(), String> {
    if *mode != ProxyMode::Custom || url.is_empty() {
        return Ok(());
    }
    let parsed = url::Url::parse(url).map_err(|e| format!("Invalid proxy URL: {e}"))?;
    match parsed.scheme() {
        "http" | "https" | "socks4" | "socks5" | "socks5h" => {}
        other => return Err(format!("Invalid proxy URL scheme: {other}")),
    }
    if parsed.host_str().unwrap_or("").is_empty() {
        return Err("Invalid proxy URL: missing host".to_string());
    }
    Ok(())
}

fn normalize_and_validate_settings(settings: &mut Settings) -> Result<(), String> {
    settings.import_file_size_limit_kb =
        normalize_import_file_size_limit_kb(settings.import_file_size_limit_kb);
    settings.text_clip_retention_days =
        normalize_text_clip_retention_days(settings.text_clip_retention_days);
    settings.clips_quota_gb = normalize_clips_quota_gb(settings.clips_quota_gb);
    settings.proxy_url = settings.proxy_url.trim().to_string();
    validate_proxy_url(&settings.proxy_mode, &settings.proxy_url)?;

    let language = settings.language.trim().to_string();
    if !matches!(language.as_str(), "en" | "zh") {
        return Err(format!("Unsupported language: {language}"));
    }
    settings.language = language;
    Ok(())
}

pub(crate) fn save_settings_at(state_dir: &Path, mut settings: Settings) -> Result<Settings, String> {
    normalize_and_validate_settings(&mut settings)?;

    let file = SettingsFile::from(&settings);
    let content = toml::to_string_pretty(&file).map_err(|e| e.to_string())?;
    write_string_atomic(&settings_path(state_dir), &content)?;
    save_language_at(state_dir, &settings.language)?;
    Ok(settings)
}

pub(crate) fn set_clipboard_autostart_at(state_dir: &Path, enabled: bool) -> Result<(), String> {
    let mut settings = load_settings_at(state_dir);
    if settings.clipboard_autostart == enabled {
        return Ok(());
    }
    settings.clipboard_autostart = enabled;
    save_settings_at(state_dir, settings)?;
    Ok(())
}

#[tauri::command]
pub async fn get_settings() -> Result<Settings, String> {
    run_blocking(|| {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        Ok(load_settings_at(&state_dir))
    })
    .await
}

fn detect_system_proxy() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let output = std::process::Command::new("scutil").arg("--proxy").output().ok()?;
        if !output.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&output.stdout);
        let mut https_host: Option<String> = None;
        let mut https_port: Option<String> = None;
        let mut http_host: Option<String> = None;
        let mut http_port: Option<String> = None;
        for line in text.lines() {
            let line = line.trim();
            if let Some(value) = line.strip_prefix("HTTPSProxy : ") {
                https_host = Some(value.trim().to_string());
            } else if let Some(value) = line.strip_prefix("HTTPSPort : ") {
                https_port = Some(value.trim().to_string());
            } else if let Some(value) = line.strip_prefix("HTTPProxy : ") {
                http_host = Some(value.trim().to_string());
            } else if let Some(value) = line.strip_prefix("HTTPPort : ") {
                http_port = Some(value.trim().to_string());
            }
        }
        let (host, port) = match (https_host, https_port) {
            (Some(h), Some(p)) if !h.is_empty() => (h, p),
            _ => match (http_host, http_port) {
                (Some(h), Some(p)) if !h.is_empty() => (h, p),
                _ => return None,
            },
        };
        return Some(format!("http://{host}:{port}"));
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// Apply proxy settings to the process environment before network operations.
pub fn apply_proxy_env() {
    let sync_dir = resolve_sync_dir();
    let state_dir = resolve_state_dir(&sync_dir);
    let settings = load_settings_at(&state_dir);
    match settings.proxy_mode {
        ProxyMode::None => {
            std::env::remove_var("HTTP_PROXY");
            std::env::remove_var("HTTPS_PROXY");
            std::env::set_var("NO_PROXY", "*");
        }
        ProxyMode::Custom if !settings.proxy_url.trim().is_empty() => {
            std::env::set_var("HTTP_PROXY", settings.proxy_url.trim());
            std::env::set_var("HTTPS_PROXY", settings.proxy_url.trim());
            std::env::remove_var("NO_PROXY");
        }
        _ => {
            std::env::remove_var("NO_PROXY");
            if let Some(proxy) = detect_system_proxy() {
                std::env::set_var("HTTP_PROXY", &proxy);
                std::env::set_var("HTTPS_PROXY", &proxy);
            } else {
                std::env::remove_var("HTTP_PROXY");
                std::env::remove_var("HTTPS_PROXY");
            }
        }
    }
}

#[tauri::command]
pub async fn save_settings(
    app: tauri::AppHandle,
    mut settings: Settings,
) -> Result<Settings, String> {
    let saved = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        // Validate before touching OS launch-at-login state so a rejected
        // settings payload cannot leave the OS and settings file out of sync.
        normalize_and_validate_settings(&mut settings)?;
        let previous = load_settings_at(&state_dir);
        let autostart_changed = previous.autostart != settings.autostart;
        if autostart_changed {
            crate::autostart::apply(settings.autostart)
                .map_err(|error| format!("Failed to update auto-start: {error}"))?;
        }
        match save_settings_at(&state_dir, settings) {
            Ok(saved) => Ok(saved),
            Err(error) => {
                if autostart_changed {
                    let _ = crate::autostart::apply(previous.autostart);
                }
                Err(error)
            }
        }
    })
    .await?;

    // Re-register global shortcuts from a blocking thread; registration errors
    // are logged and must never fail an otherwise successful settings save.
    apply_proxy_env();
    let shortcut_app = app.clone();
    let shortcuts = saved.shortcuts.clone();
    let _ = run_blocking(move || {
        crate::shortcuts::apply_settings_shortcuts(&shortcut_app, &shortcuts);
        Ok(())
    })
    .await;

    Ok(saved)
}

#[tauri::command]
pub async fn update_settings(
    app: tauri::AppHandle,
    settings: Settings,
) -> Result<Settings, String> {
    save_settings(app, settings).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_returns_defaults() {
        let tmp = tempfile::tempdir().unwrap();
        let settings = load_settings_at(tmp.path());
        assert_eq!(settings, Settings::default());
        assert!(settings.clipboard_autostart);
        assert!(settings.clipboard_auto_refresh);
        assert_eq!(settings.import_file_size_limit_kb, 2048);
        assert_eq!(settings.language, "en");
    }

    #[test]
    fn roundtrip_writes_legacy_toml_layout() {
        let tmp = tempfile::tempdir().unwrap();
        let mut settings = Settings::default();
        settings.autostart = true;
        settings.commit_clipboard_images = true;
        settings.vault_enabled = true;
        settings.proxy_mode = ProxyMode::Custom;
        settings.proxy_url = " http://127.0.0.1:7890 ".to_string();
        settings.sensitive_clipboard_action = SensitiveClipboardAction::Plaintext;
        settings.import_file_size_limit_kb = 4096;
        settings.shortcuts.app_search = "CmdOrCtrl+Shift+K".to_string();
        settings.language = "zh".to_string();

        let saved = save_settings_at(tmp.path(), settings).unwrap();
        assert_eq!(saved.proxy_url, "http://127.0.0.1:7890");

        let raw = std::fs::read_to_string(tmp.path().join(SETTINGS_FILE)).unwrap();
        assert!(raw.contains("autostart = true"));
        assert!(raw.contains("clipboard_autostart = true"));
        assert!(raw.contains("clipboard_auto_refresh = true"));
        assert!(raw.contains("commit_clipboard_images = true"));
        assert!(raw.contains("control_copy_paste = false"));
        assert!(raw.contains("sensitive_clipboard_action = \"plaintext\""));
        assert!(raw.contains("vault_enabled = true"));
        assert!(raw.contains("proxy_mode = \"custom\""));
        assert!(raw.contains("proxy_url = \"http://127.0.0.1:7890\""));
        assert!(raw.contains("import_file_size_limit_kb = 4096"));
        assert!(raw.contains("[shortcuts]"));
        assert!(raw.contains("global_search = \"CmdOrCtrl+Shift+G\""));
        assert!(raw.contains("app_search = \"CmdOrCtrl+Shift+K\""));

        let loaded = load_settings_at(tmp.path());
        assert_eq!(loaded, saved);

        let config_raw = std::fs::read_to_string(tmp.path().join("config.toml")).unwrap();
        assert!(config_raw.contains("lang = \"zh\""));
    }

    #[test]
    fn clamps_import_limit_and_validates_proxy_and_language() {
        let tmp = tempfile::tempdir().unwrap();
        let mut settings = Settings::default();
        settings.import_file_size_limit_kb = 10;
        let saved = save_settings_at(tmp.path(), settings).unwrap();
        assert_eq!(saved.import_file_size_limit_kb, 500);

        let mut settings = Settings::default();
        settings.import_file_size_limit_kb = 99_999;
        let saved = save_settings_at(tmp.path(), settings).unwrap();
        assert_eq!(saved.import_file_size_limit_kb, 20 * 1024);

        let mut settings = Settings::default();
        settings.proxy_mode = ProxyMode::Custom;
        settings.proxy_url = "not a url".to_string();
        assert!(save_settings_at(tmp.path(), settings).is_err());

        let mut settings = Settings::default();
        settings.proxy_mode = ProxyMode::Custom;
        settings.proxy_url = "ftp://127.0.0.1:21".to_string();
        assert!(save_settings_at(tmp.path(), settings).is_err());

        let mut settings = Settings::default();
        settings.language = "fr".to_string();
        assert!(save_settings_at(tmp.path(), settings).is_err());
    }

    #[test]
    fn defaults_include_all_eleven_shortcuts_and_retention_fields() {
        let defaults = Settings::default();
        assert_eq!(defaults.shortcuts.refresh_selected, "CmdOrCtrl+R");
        assert_eq!(defaults.shortcuts.favorite_selected, "CmdOrCtrl+Shift+S");
        assert_eq!(defaults.shortcuts.toggle_split_preview, "CmdOrCtrl+\\");
        assert_eq!(defaults.shortcuts.copy_selected, "CmdOrCtrl+Shift+C");
        assert_eq!(defaults.shortcuts.more_actions, "CmdOrCtrl+.");
        assert_eq!(defaults.text_clip_retention_days, 30);
        assert_eq!(defaults.clips_quota_gb, 4);
    }

    #[test]
    fn persists_retention_quota_and_extra_shortcuts() {
        let tmp = tempfile::tempdir().unwrap();
        let mut settings = Settings::default();
        settings.text_clip_retention_days = 90;
        settings.clips_quota_gb = 16;
        settings.shortcuts.toggle_split_preview = "CmdOrCtrl+Shift+P".to_string();
        let saved = save_settings_at(tmp.path(), settings).unwrap();
        assert_eq!(saved.text_clip_retention_days, 90);
        assert_eq!(saved.clips_quota_gb, 16);
        let raw = std::fs::read_to_string(tmp.path().join(SETTINGS_FILE)).unwrap();
        assert!(raw.contains("text_clip_retention_days = 90"));
        assert!(raw.contains("clips_quota_gb = 16"));
        assert!(raw.contains("refresh_selected = \"CmdOrCtrl+R\""));
        assert!(raw.contains("toggle_split_preview = \"CmdOrCtrl+Shift+P\""));
        assert!(raw.contains("more_actions = \"CmdOrCtrl+.\""));
        assert_eq!(load_settings_at(tmp.path()), saved);

        let mut zero = Settings::default();
        zero.text_clip_retention_days = 0;
        zero.clips_quota_gb = 8;
        let saved_zero = save_settings_at(tmp.path(), zero).unwrap();
        assert_eq!(saved_zero.text_clip_retention_days, 0);
        assert_eq!(saved_zero.clips_quota_gb, 8);

        let mut invalid = Settings::default();
        invalid.text_clip_retention_days = 7;
        invalid.clips_quota_gb = 5;
        let normalized = save_settings_at(tmp.path(), invalid).unwrap();
        assert_eq!(normalized.text_clip_retention_days, 30);
        assert_eq!(normalized.clips_quota_gb, 4);
    }

    #[test]
    fn missing_retention_fields_in_legacy_toml_use_defaults() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(
            tmp.path().join(SETTINGS_FILE),
            "[shortcuts]\nglobal_search = \"CmdOrCtrl+Shift+G\"\n",
        )
        .unwrap();
        let loaded = load_settings_at(tmp.path());
        assert_eq!(loaded.text_clip_retention_days, 30);
        assert_eq!(loaded.clips_quota_gb, 4);
        assert_eq!(loaded.shortcuts.refresh_selected, "CmdOrCtrl+R");
        assert_eq!(loaded.shortcuts.app_search, "CmdOrCtrl+K");
    }

    #[test]
    fn reads_partial_legacy_settings_with_defaults() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(
            tmp.path().join(SETTINGS_FILE),
            "autostart = false\nclipboard_autostart = true\ncontrol_copy_paste = false\nvault_enabled = false\nproxy_mode = \"system\"\nproxy_url = \"\"\nimport_file_size_limit_kb = 100\n",
        )
        .unwrap();
        let loaded = load_settings_at(tmp.path());
        assert!(loaded.clipboard_auto_refresh);
        assert_eq!(loaded.import_file_size_limit_kb, 500);
        assert_eq!(loaded.proxy_mode, ProxyMode::System);
    }
}
