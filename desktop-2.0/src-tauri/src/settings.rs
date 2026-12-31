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
fn default_import_file_size_limit_kb() -> u64 {
    IMPORT_FILE_SIZE_LIMIT_DEFAULT_KB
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
            },
            import_file_size_limit_kb: normalize_import_file_size_limit_kb(
                file.import_file_size_limit_kb,
            ),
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
            },
            import_file_size_limit_kb: normalize_import_file_size_limit_kb(
                settings.import_file_size_limit_kb,
            ),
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

pub(crate) fn save_settings_at(state_dir: &Path, mut settings: Settings) -> Result<Settings, String> {
    settings.import_file_size_limit_kb =
        normalize_import_file_size_limit_kb(settings.import_file_size_limit_kb);
    settings.proxy_url = settings.proxy_url.trim().to_string();
    validate_proxy_url(&settings.proxy_mode, &settings.proxy_url)?;

    let language = settings.language.trim().to_string();
    if !matches!(language.as_str(), "en" | "zh") {
        return Err(format!("Unsupported language: {language}"));
    }
    settings.language = language.clone();

    let file = SettingsFile::from(&settings);
    let content = toml::to_string_pretty(&file).map_err(|e| e.to_string())?;
    write_string_atomic(&settings_path(state_dir), &content)?;
    save_language_at(state_dir, &language)?;
    Ok(settings)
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

#[tauri::command]
pub async fn save_settings(settings: Settings) -> Result<Settings, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        save_settings_at(&state_dir, settings)
    })
    .await
}

#[tauri::command]
pub async fn update_settings(settings: Settings) -> Result<Settings, String> {
    save_settings(settings).await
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
