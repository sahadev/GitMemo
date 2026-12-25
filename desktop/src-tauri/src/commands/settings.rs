use super::sync_log;
use super::skills::install_save_skill;
#[cfg(desktop)]
use crate::show_main_window_from_app;
use gitmemo_core::storage::{files, git};
use gitmemo_core::utils::config::Config;
use gitmemo_core::utils::sanitize::git_error_for_user;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
#[cfg(desktop)]
use std::str::FromStr;
#[cfg(desktop)]
use tauri::Emitter;
#[cfg(desktop)]
use tauri_plugin_autostart::ManagerExt;
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

const SETTINGS_FILE: &str = "desktop_settings.toml";
const CLI_MANIFEST_URL: &str =
    "https://github.com/sahadev/GitMemo/releases/latest/download/cli-latest.json";
const CLI_RELEASES_URL: &str = "https://api.github.com/repos/sahadev/GitMemo/releases?per_page=50";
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopSettings {
    pub autostart: bool,
    #[serde(default = "default_true")]
    pub clipboard_autostart: bool,
    #[serde(default = "default_true")]
    pub clipboard_auto_refresh: bool,
    /// When off (default), captured clipboard images are saved locally but stay
    /// out of git until they are synced from their detail page.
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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

fn normalize_import_file_size_limit_kb(kb: u64) -> u64 {
    kb.clamp(IMPORT_FILE_SIZE_LIMIT_MIN_KB, IMPORT_FILE_SIZE_LIMIT_MAX_KB)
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

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            autostart: false,
            clipboard_autostart: true,
            clipboard_auto_refresh: true,
            commit_clipboard_images: false,
            control_copy_paste: false,
            sensitive_clipboard_action: SensitiveClipboardAction::Redact,
            vault_enabled: false,
            proxy_mode: ProxyMode::default(),
            proxy_url: String::new(),
            shortcuts: KeyboardShortcuts::default(),
            import_file_size_limit_kb: IMPORT_FILE_SIZE_LIMIT_DEFAULT_KB,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AppMeta {
    pub version: String,
    pub release_time: String,
    pub requires_cli: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct CliStatus {
    pub installed: bool,
    pub path: String,
    pub version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    /// True when the installed CLI predates [`gitmemo_core::storage::git::MIN_COMPATIBLE_CLI_VERSION`].
    /// Such a build stages every clipboard capture it finds, so it must not be
    /// used to write the repository.
    pub below_minimum: bool,
    /// Lowest CLI version that can filter clipboard captures. Shown so the user
    /// sees the exact target instead of "some newer version".
    pub minimum_version: String,
    pub update_url: Option<String>,
    pub release_url: Option<String>,
    pub notes: Vec<String>,
    pub check_error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CliManifest {
    version: String,
    tag: Option<String>,
    #[serde(default)]
    notes: Vec<String>,
    release_url: Option<String>,
    assets: HashMap<String, CliManifestAsset>,
}

#[derive(Debug, Deserialize)]
struct CliManifestAsset {
    name: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: Option<String>,
    assets: Vec<GithubReleaseAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubReleaseAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, Clone)]
struct CliUpdateInfo {
    version: String,
    update_url: Option<String>,
    release_url: Option<String>,
    notes: Vec<String>,
}

#[cfg(desktop)]
fn settings_path() -> std::path::PathBuf {
    files::sync_dir().join(".metadata").join(SETTINGS_FILE)
}

#[cfg(not(desktop))]
fn settings_path() -> std::path::PathBuf {
    std::env::var("HOME")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir())
        .join(".gitmemo")
        .join(".metadata")
        .join(SETTINGS_FILE)
}

fn load_settings() -> DesktopSettings {
    let path = settings_path();
    if path.exists() {
        if let Ok(content) = std::fs::read_to_string(&path) {
            if let Ok(mut settings) = toml::from_str::<DesktopSettings>(&content) {
                settings.import_file_size_limit_kb =
                    normalize_import_file_size_limit_kb(settings.import_file_size_limit_kb);
                return settings;
            }
        }
    }
    DesktopSettings::default()
}

pub fn current_settings() -> DesktopSettings {
    load_settings()
}

pub fn import_file_size_limit_bytes() -> u64 {
    normalize_import_file_size_limit_kb(load_settings().import_file_size_limit_kb) * 1024
}

fn save_settings(settings: &DesktopSettings) -> Result<(), String> {
    let path = settings_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let content = toml::to_string_pretty(settings).map_err(|e| e.to_string())?;
    std::fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(())
}

fn shortcut_values(shortcuts: &KeyboardShortcuts) -> [(&'static str, &str); 6] {
    [
        ("global_search", &shortcuts.global_search),
        ("app_search", &shortcuts.app_search),
        ("quick_note", &shortcuts.quick_note),
        ("find_in_document", &shortcuts.find_in_document),
        ("edit_selected", &shortcuts.edit_selected),
        ("delete_selected", &shortcuts.delete_selected),
    ]
}

#[cfg(desktop)]
fn validate_shortcuts(shortcuts: &KeyboardShortcuts) -> Result<(), String> {
    let mut seen = std::collections::HashMap::<String, &'static str>::new();
    for (name, value) in shortcut_values(shortcuts) {
        Shortcut::from_str(value).map_err(|e| format!("Invalid shortcut {name}: {e}"))?;
        let normalized = value.to_ascii_lowercase().replace(' ', "");
        if let Some(existing) = seen.insert(normalized, name) {
            return Err(format!("Shortcut conflict: {existing} and {name}"));
        }
    }
    Ok(())
}

#[cfg(not(desktop))]
fn validate_shortcuts(shortcuts: &KeyboardShortcuts) -> Result<(), String> {
    for (name, value) in shortcut_values(shortcuts) {
        if value.trim().is_empty() {
            return Err(format!("Invalid shortcut {name}: empty"));
        }
    }
    Ok(())
}

#[cfg(desktop)]
fn register_global_shortcuts_for(
    app: &tauri::AppHandle,
    shortcuts: &KeyboardShortcuts,
) -> Result<(), String> {
    let shortcut = Shortcut::from_str(&shortcuts.global_search)
        .map_err(|e| format!("Invalid global search shortcut: {e}"))?;

    let global_shortcut = app.global_shortcut();
    let _ = global_shortcut.unregister_all();

    let app_handle = app.clone();
    global_shortcut
        .on_shortcut(shortcut, move |_app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            show_main_window_from_app(&app_handle);
            let _ = app_handle.emit("global-shortcut-search", ());
        })
        .map_err(|e| format!("{e:?}"))?;
    Ok(())
}

#[cfg(desktop)]
pub fn register_global_shortcuts(app: &tauri::AppHandle) -> Result<(), String> {
    register_global_shortcuts_for(app, &load_settings().shortcuts)
}

#[cfg(not(desktop))]
#[allow(dead_code)]
pub fn register_global_shortcuts(_app: &tauri::AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(desktop)]
pub fn should_autostart_clipboard() -> bool {
    load_settings().clipboard_autostart
}

#[tauri::command]
pub async fn get_app_meta() -> Result<AppMeta, String> {
    tokio::task::spawn_blocking(move || get_app_meta_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn get_app_meta_sync() -> Result<AppMeta, String> {
    Ok(AppMeta {
        version: env!("CARGO_PKG_VERSION").to_string(),
        release_time: option_env!("GITMEMO_RELEASE_TIME")
            .unwrap_or("")
            .to_string(),
        requires_cli: false,
    })
}

#[cfg(not(target_os = "android"))]
fn cli_version(path: &str) -> String {
    let Ok(output) = gitmemo_core::platform::background_command(path)
        .arg("--version")
        .output()
    else {
        return String::new();
    };
    if !output.status.success() {
        return String::new();
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout
        .split_whitespace()
        .last()
        .unwrap_or("")
        .trim_start_matches('v')
        .to_string()
}

fn parse_version_core(version: &str) -> Option<(u64, u64, u64)> {
    let version = version.trim().trim_start_matches('v');
    let core = version
        .split(|c: char| !(c.is_ascii_digit() || c == '.'))
        .next()
        .unwrap_or("");
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch))
}

fn version_is_newer(latest: &str, installed: &str) -> bool {
    if latest.is_empty() || installed.is_empty() {
        return false;
    }

    match (parse_version_core(latest), parse_version_core(installed)) {
        (Some(latest), Some(installed)) => latest > installed,
        _ => latest != installed,
    }
}

#[cfg(not(target_os = "android"))]
fn cli_manifest_asset_key() -> Option<&'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Some("darwin-aarch64"),
        ("macos", "x86_64") => Some("darwin-x86_64"),
        ("linux", "x86_64") => Some("linux-x86_64"),
        ("linux", "aarch64") => Some("linux-aarch64"),
        ("windows", "x86_64") => Some("windows-x86_64"),
        _ => None,
    }
}

#[cfg(not(target_os = "android"))]
fn cli_release_asset_name() -> Option<&'static str> {
    gitmemo_core::platform::cli_release_asset_name()
}

#[cfg(not(target_os = "android"))]
fn fetch_json(url: &str) -> Result<Vec<u8>, String> {
    let output = gitmemo_core::platform::background_command("curl")
        .args([
            "-sL",
            "--connect-timeout",
            "3",
            "--max-time",
            "8",
            "-H",
            "Accept: application/vnd.github+json",
            url,
        ])
        .output()
        .map_err(|e| format!("Failed to fetch {url}: {e}"))?;

    if !output.status.success() {
        return Err(format!("Request failed: {url}"));
    }

    Ok(output.stdout)
}

#[cfg(not(target_os = "android"))]
fn cli_update_from_manifest() -> Result<CliUpdateInfo, String> {
    let body = fetch_json(CLI_MANIFEST_URL)?;
    let manifest: CliManifest = serde_json::from_slice(&body)
        .map_err(|e| format!("Failed to parse CLI update manifest: {e}"))?;
    let asset_key = cli_manifest_asset_key().ok_or_else(|| "Unsupported CLI platform".to_string())?;
    let platform_asset_name = cli_release_asset_name().unwrap_or_default();
    let asset = manifest
        .assets
        .get(asset_key)
        .or_else(|| {
            manifest
                .assets
                .values()
                .find(|asset| asset.name == platform_asset_name)
        });

    Ok(CliUpdateInfo {
        version: manifest.version.trim_start_matches('v').to_string(),
        update_url: asset.map(|asset| asset.url.clone()),
        release_url: manifest.release_url.or_else(|| {
            manifest
                .tag
                .map(|tag| format!("https://github.com/sahadev/GitMemo/releases/tag/{tag}"))
        }),
        notes: manifest.notes,
    })
}

#[cfg(not(target_os = "android"))]
fn cli_update_from_recent_releases() -> Result<CliUpdateInfo, String> {
    let asset_name = cli_release_asset_name().ok_or_else(|| "Unsupported CLI platform".to_string())?;
    let body = fetch_json(CLI_RELEASES_URL)?;
    let releases: Vec<GithubRelease> = serde_json::from_slice(&body)
        .map_err(|e| format!("Failed to parse GitHub releases response: {e}"))?;

    for release in releases {
        if let Some(asset) = release.assets.iter().find(|asset| asset.name == asset_name) {
            let version = release.tag_name.trim_start_matches('v').to_string();
            return Ok(CliUpdateInfo {
                version,
                update_url: Some(asset.browser_download_url.clone()),
                release_url: release.html_url,
                notes: Vec::new(),
            });
        }
    }

    Err("No CLI release found for this platform".to_string())
}

/// Cache for the latest CLI release lookup.
///
/// Both lookups hit github.com (up to 8s each), and `get_cli_status` runs every
/// time the dashboard becomes visible. Without a cache, switching pages stalled
/// the UI for seconds waiting on a network round trip that changes at most once
/// per release.
#[cfg(not(target_os = "android"))]
fn latest_cli_update_info() -> Result<CliUpdateInfo, String> {
    use std::sync::{Mutex, OnceLock};
    use std::time::{Duration, Instant};

    const TTL: Duration = Duration::from_secs(600);

    static CACHE: OnceLock<Mutex<Option<(CliUpdateInfo, Instant)>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(None));

    if let Ok(guard) = cache.lock() {
        if let Some((info, fetched_at)) = guard.as_ref() {
            if fetched_at.elapsed() < TTL {
                return Ok(info.clone());
            }
        }
    }

    let fresh = cli_update_from_manifest().or_else(|_| cli_update_from_recent_releases())?;
    if let Ok(mut guard) = cache.lock() {
        *guard = Some((fresh.clone(), Instant::now()));
    }
    Ok(fresh)
}

#[tauri::command]
pub async fn get_cli_status() -> Result<CliStatus, String> {
    tokio::task::spawn_blocking(get_cli_status_blocking)
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(not(target_os = "android"))]
fn get_cli_status_blocking() -> Result<CliStatus, String> {
    {
        let update_info = latest_cli_update_info();

        let Some(path) = crate::platform::find_gitmemo_cli() else {
            let latest = update_info.ok();
            return Ok(CliStatus {
                installed: false,
                path: String::new(),
                version: String::new(),
                latest_version: latest.as_ref().map(|info| info.version.clone()),
                update_available: false,
                below_minimum: false,
                minimum_version: gitmemo_core::storage::git::MIN_COMPATIBLE_CLI_VERSION.to_string(),
                update_url: latest.as_ref().and_then(|info| info.update_url.clone()),
                release_url: latest.as_ref().and_then(|info| info.release_url.clone()),
                notes: latest.map(|info| info.notes).unwrap_or_default(),
                check_error: None,
            });
        };
        let version = cli_version(&path);
        let (latest_version, update_available, update_url, release_url, notes, check_error) =
            match update_info {
                Ok(info) => {
                    let update_available = version_is_newer(&info.version, &version);
                    (
                        Some(info.version),
                        update_available,
                        info.update_url,
                        info.release_url,
                        info.notes,
                        None,
                    )
                }
                Err(e) => (None, false, None, None, Vec::new(), Some(e)),
            };

        let below_minimum = version_is_newer(
            gitmemo_core::storage::git::MIN_COMPATIBLE_CLI_VERSION,
            &version,
        );

        Ok(CliStatus {
            installed: true,
            path,
            version,
            latest_version,
            update_available,
            below_minimum,
            minimum_version: gitmemo_core::storage::git::MIN_COMPATIBLE_CLI_VERSION.to_string(),
            update_url,
            release_url,
            notes,
            check_error,
        })
    }
}

#[cfg(target_os = "android")]
fn get_cli_status_blocking() -> Result<CliStatus, String> {
    {
        Ok(CliStatus {
            installed: false,
            path: String::new(),
            version: String::new(),
            latest_version: None,
            update_available: false,
            below_minimum: false,
            minimum_version: String::new(),
            update_url: None,
            release_url: None,
            notes: Vec::new(),
            check_error: None,
        })
    }
}


#[cfg(desktop)]
#[tauri::command]
pub async fn get_settings(app: tauri::AppHandle) -> Result<DesktopSettings, String> {
    tokio::task::spawn_blocking(move || get_settings_sync(app))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(desktop)]
fn get_settings_sync(app: tauri::AppHandle) -> Result<DesktopSettings, String> {
    let mut settings = load_settings();
    if let Ok(autostart) = app.autolaunch().is_enabled() {
        settings.autostart = autostart;
    }
    Ok(settings)
}

#[cfg(not(desktop))]
#[tauri::command]
pub async fn get_settings() -> Result<DesktopSettings, String> {
    Ok(load_settings())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn set_autostart(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_autostart_sync(app, enabled))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(desktop)]
fn set_autostart_sync(app: tauri::AppHandle, enabled: bool) -> Result<String, String> {
    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch.enable().map_err(|e| format!("{e:?}"))?;
    } else {
        autolaunch.disable().map_err(|e| format!("{e:?}"))?;
    }

    let mut settings = load_settings();
    settings.autostart = enabled;
    save_settings(&settings)?;

    Ok(if enabled {
        "Auto-start enabled".into()
    } else {
        "Auto-start disabled".into()
    })
}

#[cfg(not(desktop))]
#[tauri::command]
pub async fn set_autostart() -> Result<String, String> {
    Err("Auto-start is not available on mobile".into())
}

#[tauri::command]
pub async fn set_clipboard_autostart(enabled: bool) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_clipboard_autostart_sync(enabled))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_clipboard_autostart_sync(enabled: bool) -> Result<String, String> {
    let mut settings = load_settings();
    settings.clipboard_autostart = enabled;
    save_settings(&settings)?;

    Ok(if enabled {
        "Clipboard auto-start enabled".into()
    } else {
        "Clipboard auto-start disabled".into()
    })
}

#[tauri::command]
pub async fn set_clipboard_auto_refresh(enabled: bool) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_clipboard_auto_refresh_sync(enabled))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_clipboard_auto_refresh_sync(enabled: bool) -> Result<String, String> {
    let mut settings = load_settings();
    settings.clipboard_auto_refresh = enabled;
    save_settings(&settings)?;

    Ok(if enabled {
        "Clipboard auto-refresh enabled".into()
    } else {
        "Clipboard auto-refresh disabled".into()
    })
}

#[tauri::command]
pub async fn set_commit_clipboard_images(enabled: bool) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_commit_clipboard_images_sync(enabled))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_commit_clipboard_images_sync(enabled: bool) -> Result<String, String> {
    let mut settings = load_settings();
    settings.commit_clipboard_images = enabled;
    save_settings(&settings)?;

    Ok(if enabled {
        "Clipboard image auto-commit enabled".into()
    } else {
        "Clipboard image auto-commit disabled".into()
    })
}

#[tauri::command]
pub async fn set_control_copy_paste(enabled: bool) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_control_copy_paste_sync(enabled))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_control_copy_paste_sync(enabled: bool) -> Result<String, String> {
    let mut settings = load_settings();
    settings.control_copy_paste = enabled;
    save_settings(&settings)?;

    Ok(if enabled {
        "Control copy/paste enabled".into()
    } else {
        "Control copy/paste disabled".into()
    })
}

#[tauri::command]
pub async fn set_sensitive_clipboard_action(action: SensitiveClipboardAction) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_sensitive_clipboard_action_sync(action))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_sensitive_clipboard_action_sync(action: SensitiveClipboardAction) -> Result<String, String> {
    let mut settings = load_settings();
    settings.sensitive_clipboard_action = action;
    save_settings(&settings)?;
    Ok("ok".into())
}

#[tauri::command]
pub async fn set_vault_enabled(enabled: bool) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_vault_enabled_sync(enabled))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_vault_enabled_sync(enabled: bool) -> Result<String, String> {
    let mut settings = load_settings();
    settings.vault_enabled = enabled;
    save_settings(&settings)?;
    Ok("ok".into())
}

#[tauri::command]
pub async fn set_import_file_size_limit_kb(kb: u64) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_import_file_size_limit_kb_sync(kb))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_import_file_size_limit_kb_sync(kb: u64) -> Result<String, String> {
    let mut settings = load_settings();
    settings.import_file_size_limit_kb = normalize_import_file_size_limit_kb(kb);
    save_settings(&settings)?;
    Ok("ok".into())
}

#[tauri::command]
pub async fn set_shortcuts(
    app: tauri::AppHandle,
    shortcuts: KeyboardShortcuts,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_shortcuts_sync(app, shortcuts))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_shortcuts_sync(
    app: tauri::AppHandle,
    shortcuts: KeyboardShortcuts,
) -> Result<String, String> {
    validate_shortcuts(&shortcuts)?;
    #[cfg(not(desktop))]
    let _ = &app;
    let mut settings = load_settings();
    #[cfg(desktop)]
    if let Err(e) = register_global_shortcuts_for(&app, &shortcuts) {
        let _ = register_global_shortcuts_for(&app, &settings.shortcuts);
        return Err(e);
    }
    #[cfg(desktop)]
    let previous_shortcuts = settings.shortcuts.clone();
    settings.shortcuts = shortcuts;
    if let Err(e) = save_settings(&settings) {
        #[cfg(desktop)]
        let _ = register_global_shortcuts_for(&app, &previous_shortcuts);
        return Err(e);
    }
    Ok("ok".into())
}

#[tauri::command]
pub async fn set_proxy(mode: String, url: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_proxy_sync(mode, url))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_proxy_sync(mode: String, url: String) -> Result<String, String> {
    let proxy_mode = match mode.as_str() {
        "none" => ProxyMode::None,
        "custom" => ProxyMode::Custom,
        _ => ProxyMode::System,
    };

    if proxy_mode == ProxyMode::Custom && !url.is_empty() {
        url::Url::parse(&url).map_err(|e| format!("Invalid proxy URL: {e}"))?;
    }

    let mut settings = load_settings();
    settings.proxy_mode = proxy_mode;
    settings.proxy_url = url;
    save_settings(&settings)?;

    apply_proxy_env();
    Ok("ok".into())
}

pub fn apply_proxy_env() {
    let settings = load_settings();
    match settings.proxy_mode {
        ProxyMode::None => {
            std::env::remove_var("HTTP_PROXY");
            std::env::remove_var("HTTPS_PROXY");
            std::env::set_var("NO_PROXY", "*");
        }
        ProxyMode::Custom if !settings.proxy_url.is_empty() => {
            std::env::set_var("HTTP_PROXY", &settings.proxy_url);
            std::env::set_var("HTTPS_PROXY", &settings.proxy_url);
            std::env::remove_var("NO_PROXY");
        }
        _ => {
            // System: detect platform system proxy and set env vars
            std::env::remove_var("NO_PROXY");
            if let Some(proxy) = crate::platform::detect_system_proxy() {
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
pub async fn get_branch() -> Result<String, String> {
    tokio::task::spawn_blocking(move || get_branch_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn get_branch_sync() -> Result<String, String> {
    let config_path = gitmemo_core::utils::config::Config::config_path();
    if config_path.exists() {
        let config =
            gitmemo_core::utils::config::Config::load(&config_path).map_err(|e| e.to_string())?;
        Ok(config.git.branch)
    } else {
        Ok("main".into())
    }
}

#[tauri::command]
pub async fn set_branch(name: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_branch_sync(name))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_branch_sync(name: String) -> Result<String, String> {
    let config_path = gitmemo_core::utils::config::Config::config_path();
    let mut config =
        gitmemo_core::utils::config::Config::load(&config_path).map_err(|e| e.to_string())?;
    let old = config.git.branch.clone();
    config.git.branch = name.clone();
    config.save(&config_path).map_err(|e| e.to_string())?;

    let sync_dir = files::sync_dir();
    git::setup_tracking(&sync_dir, &name);

    Ok(format!("{} → {}", old, name))
}

#[tauri::command]
pub async fn test_remote_sync() -> Result<String, String> {
    let result = tokio::task::spawn_blocking(test_remote_sync_blocking)
        .await
        .map_err(|e| format!("Task join error: {e}"))?;
    if let Err(err) = &result {
        sync_log::write_sync_log("test remote sync", false, err, None);
    }
    result
}

fn test_remote_sync_blocking() -> Result<String, String> {
    let sync_dir = files::sync_dir();
    if !sync_dir.exists() {
        return Err("GitMemo not initialized".into());
    }
    let test_path = sync_dir.join("notes/scratch/.sync-test");
    std::fs::write(
        &test_path,
        format!("sync test at {:?}\n", std::time::SystemTime::now()),
    )
    .map_err(|e| format!("Write failed: {e}"))?;
    let result = git::commit_and_push(&sync_dir, "test: sync connection test")
        .map_err(|e| format!("Push failed: {}", git_error_for_user(e.to_string())))?;
    if let Some(err) = result.push_error {
        let _ = std::fs::remove_file(&test_path);
        let _ = git::commit_and_push(&sync_dir, "test: cleanup sync test");
        return Err(format!("Push failed: {}", git_error_for_user(err)));
    }
    let _ = std::fs::remove_file(&test_path);
    let cleanup = git::commit_and_push(&sync_dir, "test: cleanup sync test")
        .map_err(|e| format!("Cleanup push failed: {}", git_error_for_user(e.to_string())))?;
    if let Some(err) = cleanup.push_error {
        return Err(format!("Cleanup push failed: {}", git_error_for_user(err)));
    }
    Ok("Sync OK".to_string())
}

#[tauri::command]
pub async fn get_ssh_public_key() -> Result<String, String> {
    tokio::task::spawn_blocking(move || get_ssh_public_key_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn get_ssh_public_key_sync() -> Result<String, String> {
    let config_path = Config::config_path();
    if config_path.exists() {
        if let Ok(config) = Config::load(&config_path) {
            if let Some(path) = config.git.ssh_key_path {
                let key = gitmemo_core::utils::ssh::read_public_key(std::path::Path::new(&path))
                    .map_err(|e| e.to_string())?;
                return Ok(key);
            }
        }
    }

    let home = std::env::var("HOME").map_err(|_| "HOME not set".to_string())?;
    let ssh_dir = std::path::PathBuf::from(home).join(".ssh");
    for name in ["id_ed25519.pub", "id_rsa.pub", "id_ecdsa.pub"] {
        let path = ssh_dir.join(name);
        if path.exists() {
            let key = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
            return Ok(key.trim().to_string());
        }
    }
    Err("No SSH public key found".to_string())
}

#[tauri::command]
pub async fn set_remote(url: String, access_token: Option<String>) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_remote_sync(url, access_token))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_remote_sync(url: String, access_token: Option<String>) -> Result<String, String> {
    let url = url.trim().to_string();
    let config_path = gitmemo_core::utils::config::Config::config_path();
    let mut config =
        gitmemo_core::utils::config::Config::load(&config_path).map_err(|e| e.to_string())?;

    let provided_token = access_token
        .as_deref()
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .map(ToOwned::to_owned);

    #[cfg(target_os = "android")]
    {
        if !url.is_empty() {
            if !(url.starts_with("https://") || url.starts_with("http://")) {
                return Err("Android currently supports HTTPS Git URLs only".to_string());
            }
            let token = provided_token
                .clone()
                .or_else(|| config.git.access_token.clone())
                .filter(|token| !token.trim().is_empty())
                .ok_or_else(|| "Access token is required for Android HTTPS sync".to_string())?;
            config.git.access_token = Some(token);
        } else {
            config.git.access_token = None;
        }
    }

    #[cfg(not(target_os = "android"))]
    {
        if let Some(token) = provided_token {
            config.git.access_token = Some(token);
        } else if url.is_empty() {
            config.git.access_token = None;
        }
    }

    config.git.remote = url.clone();
    config.save(&config_path).map_err(|e| e.to_string())?;

    let sync_dir = files::sync_dir();
    #[cfg(target_os = "android")]
    {
        if url.is_empty() {
            if let Ok(repo) = git2::Repository::open(&sync_dir) {
                let _ = repo.remote_delete("origin");
            }
            return Ok("ok".to_string());
        }
        git::init_repo(&sync_dir, &url).map_err(|e| git_error_for_user(e.to_string()))?;
        git::pull(&sync_dir).map_err(|e| git_error_for_user(e.to_string()))?;
        return Ok("ok".to_string());
    }

    #[cfg(not(target_os = "android"))]
    {
        if url.is_empty() {
            let _ = gitmemo_core::platform::background_command("git")
                .args(["remote", "remove", "origin"])
                .current_dir(&sync_dir)
                .output();
        } else {
            let check = gitmemo_core::platform::background_command("git")
                .args(["remote", "get-url", "origin"])
                .current_dir(&sync_dir)
                .output();
            if check.map(|o| o.status.success()).unwrap_or(false) {
                let _ = gitmemo_core::platform::background_command("git")
                    .args(["remote", "set-url", "origin", &url])
                    .current_dir(&sync_dir)
                    .output();
            } else {
                let _ = gitmemo_core::platform::background_command("git")
                    .args(["remote", "add", "origin", &url])
                    .current_dir(&sync_dir)
                    .output();
            }
            git::setup_tracking(&sync_dir, &config.git.branch);
        }

        Ok("ok".to_string())
    }
}

// ── Helper ──────────────────────────────────────────────────────────────────

fn update_config_lang(lang: &str) -> Result<(), String> {
    let config_path = Config::config_path();
    if !config_path.exists() {
        return Ok(());
    }

    let mut config = Config::load(&config_path).map_err(|e| e.to_string())?;
    if config.lang == lang {
        return Ok(());
    }

    config.lang = lang.to_string();
    config.save(&config_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_language(lang: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || set_language_sync(lang))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn set_language_sync(lang: String) -> Result<String, String> {
    match lang.as_str() {
        "en" | "zh" => update_config_lang(&lang)?,
        _ => return Err("Unsupported language".into()),
    }
    Ok(lang)
}

fn claude_md_path() -> std::path::PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    std::path::PathBuf::from(home)
        .join(".claude")
        .join("CLAUDE.md")
}

fn cursor_rules_path() -> std::path::PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    std::path::PathBuf::from(home)
        .join(".cursor")
        .join("rules")
        .join("gitmemo.mdc")
}

fn cursor_skills_dir() -> std::path::PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    std::path::PathBuf::from(home)
        .join(".cursor")
        .join("skills")
}

fn opencode_agents_md_path() -> std::path::PathBuf {
    gitmemo_core::inject::opencode_agents_md::path()
}

fn opencode_config_path() -> std::path::PathBuf {
    gitmemo_core::inject::opencode_mcp::config_path()
}

fn opencode_command_path() -> std::path::PathBuf {
    gitmemo_core::inject::opencode_command::path()
}

fn claude_skills_dir() -> std::path::PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    std::path::PathBuf::from(home)
        .join(".claude")
        .join("skills")
}

fn install_claude_skills(lang: String) -> Result<(), String> {
    use gitmemo_core::inject::session_log_skill;
    use gitmemo_core::utils::i18n::Lang;

    let sync_dir = files::sync_dir().to_string_lossy().to_string();
    let lang_enum = Lang::parse(&lang);
    let skills = claude_skills_dir();
    install_save_skill(&skills)?;

    let session_log_dir = skills.join("gitmemo-session-log");
    session_log_skill::install(&session_log_dir, &sync_dir, lang_enum)
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn install_cursor_skills(lang: String) -> Result<(), String> {
    use gitmemo_core::inject::session_log_skill;
    use gitmemo_core::utils::i18n::Lang;

    let sync_dir = files::sync_dir().to_string_lossy().to_string();
    let lang_enum = Lang::parse(&lang);
    let skills = cursor_skills_dir();
    install_save_skill(&skills)?;

    let session_log_dir = skills.join("gitmemo-session-log");
    session_log_skill::install(&session_log_dir, &sync_dir, lang_enum)
        .map_err(|e| e.to_string())?;
    Ok(())
}

// ── Claude integration (delegates to gitmemo_core::inject) ──────────────────

#[tauri::command]
pub async fn get_claude_integration_status() -> Result<bool, String> {
    tokio::task::spawn_blocking(move || get_claude_integration_status_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn get_claude_integration_status_sync() -> Result<bool, String> {
    let path = claude_md_path();
    if !path.exists() {
        return Ok(false);
    }
    let content = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    Ok(content.contains(gitmemo_core::inject::claude_md::MARKER_START))
}

#[tauri::command]
pub async fn setup_claude_integration(lang: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || setup_claude_integration_sync(lang))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn setup_claude_integration_sync(lang: String) -> Result<String, String> {
    use gitmemo_core::inject::claude_md;
    use gitmemo_core::utils::i18n::Lang;

    update_config_lang(&lang)?;

    let path = claude_md_path();
    let sync_dir = files::sync_dir().to_string_lossy().to_string();
    let lang_enum = Lang::parse(&lang);

    claude_md::inject(&path, &sync_dir, lang_enum).map_err(|e| e.to_string())?;
    install_claude_skills(lang)?;
    Ok("enabled".into())
}

#[tauri::command]
pub async fn update_claude_skills(lang: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || update_claude_skills_sync(lang))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn update_claude_skills_sync(lang: String) -> Result<String, String> {
    update_config_lang(&lang)?;
    install_claude_skills(lang)?;
    Ok("updated".into())
}

#[tauri::command]
pub async fn remove_claude_integration() -> Result<String, String> {
    tokio::task::spawn_blocking(move || remove_claude_integration_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn remove_claude_integration_sync() -> Result<String, String> {
    use gitmemo_core::inject::claude_md;

    let path = claude_md_path();
    claude_md::remove(&path).map_err(|e| e.to_string())?;

    // Clean up empty file
    if path.exists() {
        if let Ok(content) = std::fs::read_to_string(&path) {
            if content.trim().is_empty() {
                let _ = std::fs::remove_file(&path);
            }
        }
    }
    Ok("disabled".into())
}

// ── Cursor integration (delegates to gitmemo_core::inject) ──────────────────

#[tauri::command]
pub async fn get_cursor_integration_status() -> Result<bool, String> {
    tokio::task::spawn_blocking(move || get_cursor_integration_status_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn get_cursor_integration_status_sync() -> Result<bool, String> {
    let path = cursor_rules_path();
    Ok(path.exists())
}

#[tauri::command]
pub async fn setup_cursor_integration(lang: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || setup_cursor_integration_sync(lang))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn setup_cursor_integration_sync(lang: String) -> Result<String, String> {
    use gitmemo_core::inject::cursor_rules;
    use gitmemo_core::utils::i18n::Lang;

    update_config_lang(&lang)?;

    let sync_dir = files::sync_dir().to_string_lossy().to_string();
    let lang_enum = Lang::parse(&lang);

    // 1. Write gitmemo.mdc
    cursor_rules::inject(&cursor_rules_path(), &sync_dir, lang_enum).map_err(|e| e.to_string())?;

    // 2. Write bundled skills
    install_cursor_skills(lang)?;

    Ok("enabled".into())
}

#[tauri::command]
pub async fn update_cursor_skills(lang: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || update_cursor_skills_sync(lang))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn update_cursor_skills_sync(lang: String) -> Result<String, String> {
    update_config_lang(&lang)?;
    install_cursor_skills(lang)?;
    Ok("updated".into())
}

#[tauri::command]
pub async fn remove_cursor_integration() -> Result<String, String> {
    tokio::task::spawn_blocking(move || remove_cursor_integration_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn remove_cursor_integration_sync() -> Result<String, String> {
    use gitmemo_core::inject::cursor_rules;

    cursor_rules::remove(&cursor_rules_path()).map_err(|e| e.to_string())?;

    let skills = cursor_skills_dir();
    for name in ["save", "gitmemo-session-log"] {
        let skill_dir = skills.join(name);
        if skill_dir.exists() {
            let _ = std::fs::remove_dir_all(&skill_dir);
        }
    }

    Ok("disabled".into())
}

// ── OpenCode integration (AGENTS.md rules + /save command + MCP, no capture) ─

#[tauri::command]
pub async fn get_opencode_integration_status() -> Result<bool, String> {
    tokio::task::spawn_blocking(move || get_opencode_integration_status_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn get_opencode_integration_status_sync() -> Result<bool, String> {
    Ok(gitmemo_core::inject::opencode_agents_md::is_injected(
        &opencode_agents_md_path(),
    ) && gitmemo_core::inject::opencode_command::is_installed(
        &opencode_command_path(),
    ))
}

#[tauri::command]
pub async fn setup_opencode_integration(lang: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || setup_opencode_integration_sync(lang))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn setup_opencode_integration_sync(lang: String) -> Result<String, String> {
    use gitmemo_core::inject::{opencode_agents_md, opencode_command, opencode_mcp};
    use gitmemo_core::utils::i18n::Lang;

    update_config_lang(&lang)?;

    let sync_dir = files::sync_dir().to_string_lossy().to_string();
    let lang_enum = Lang::parse(&lang);

    opencode_agents_md::inject(&opencode_agents_md_path(), &sync_dir, lang_enum)
        .map_err(|e| e.to_string())?;

    opencode_command::install(&opencode_command_path()).map_err(|e| e.to_string())?;

    let session_log_dir = gitmemo_core::inject::opencode_config_dir()
        .join("skills")
        .join("gitmemo-session-log");
    gitmemo_core::inject::session_log_skill::install(&session_log_dir, &sync_dir, lang_enum)
        .map_err(|e| e.to_string())?;

    let cli_path = crate::platform::gitmemo_command_for_registration();
    opencode_mcp::register(&opencode_config_path(), &cli_path).map_err(|e| e.to_string())?;

    Ok("enabled".into())
}

#[tauri::command]
pub async fn remove_opencode_integration() -> Result<String, String> {
    tokio::task::spawn_blocking(move || remove_opencode_integration_sync())
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

fn remove_opencode_integration_sync() -> Result<String, String> {
    use gitmemo_core::inject::{opencode_agents_md, opencode_command, opencode_mcp};

    let path = opencode_agents_md_path();
    opencode_agents_md::remove(&path).map_err(|e| e.to_string())?;

    // Clean up an AGENTS.md that only held our block.
    if path.exists() {
        if let Ok(content) = std::fs::read_to_string(&path) {
            if content.trim().is_empty() {
                let _ = std::fs::remove_file(&path);
            }
        }
    }

    opencode_command::remove(&opencode_command_path()).map_err(|e| e.to_string())?;

    let session_log_dir = gitmemo_core::inject::opencode_config_dir()
        .join("skills")
        .join("gitmemo-session-log");
    if session_log_dir.exists() {
        let _ = std::fs::remove_dir_all(&session_log_dir);
    }

    opencode_mcp::unregister(&opencode_config_path()).map_err(|e| e.to_string())?;

    Ok("disabled".into())
}

#[cfg(test)]
mod tests {
    use super::{parse_version_core, version_is_newer, DesktopSettings};

    #[test]
    fn parses_version_core_with_prefix_and_suffix() {
        assert_eq!(parse_version_core("v1.2.3"), Some((1, 2, 3)));
        assert_eq!(parse_version_core("1.2.3-beta.1"), Some((1, 2, 3)));
    }

    #[test]
    fn version_newer_only_flags_real_cli_updates() {
        assert!(!version_is_newer("1.0.108", "1.0.108"));
        assert!(!version_is_newer("1.0.107", "1.0.109"));
        assert!(version_is_newer("1.0.109", "1.0.107"));
        assert!(version_is_newer("1.1.0", "1.0.109"));
    }

    #[test]
    fn clipboard_auto_refresh_defaults_to_enabled_for_existing_settings() {
        let settings = toml::from_str::<DesktopSettings>(
            r#"
autostart = false
clipboard_autostart = true
control_copy_paste = false
vault_enabled = false
proxy_mode = "system"
proxy_url = ""
import_file_size_limit_kb = 2048
"#,
        )
        .expect("settings should deserialize");

        assert!(settings.clipboard_auto_refresh);
    }
}
