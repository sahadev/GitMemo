//! Local crash diagnostics: panic hook + frontend error reports written to state_dir/crash_logs.

use crate::overview::resolve_sync_dir;
use crate::state::resolve_state_dir;
use std::fs;
use std::io::Write;
use std::path::PathBuf;

fn crash_log_dir() -> PathBuf {
    let sync_dir = resolve_sync_dir();
    resolve_state_dir(&sync_dir).join("crash_logs")
}

pub(crate) fn write_crash_log(kind: &str, message: &str) {
    let dir = crash_log_dir();
    let _ = fs::create_dir_all(&dir);
    let now = chrono::Local::now();
    let filename = now.format("crash_%Y-%m-%d_%H-%M-%S.log").to_string();
    let path = dir.join(filename);
    let content = format!(
        "=== GitMemo Crash Log ===\nTime: {}\nKind: {}\nVersion: {}\nOS: {}/{}\n\n{}\n",
        now.to_rfc3339(),
        kind,
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        message,
    );
    if let Ok(mut file) = fs::File::create(&path) {
        let _ = file.write_all(content.as_bytes());
    }
    let latest = dir.join("latest.log");
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(&latest) {
        let _ = file.write_all(format!("\n---\n{content}").as_bytes());
    }
}

pub(crate) fn install_panic_hook() {
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let payload = if let Some(value) = info.payload().downcast_ref::<&str>() {
            (*value).to_string()
        } else if let Some(value) = info.payload().downcast_ref::<String>() {
            value.clone()
        } else {
            "unknown panic payload".to_string()
        };
        let location = info
            .location()
            .map(|loc| format!("{}:{}:{}", loc.file(), loc.line(), loc.column()))
            .unwrap_or_else(|| "unknown location".to_string());
        let message = format!(
            "PANIC at {location}\nPayload: {payload}\n\nBacktrace:\n{}",
            std::backtrace::Backtrace::force_capture(),
        );
        write_crash_log("panic", &message);
        default_hook(info);
    }));
}

#[tauri::command]
pub async fn report_frontend_error(message: String, source: Option<String>) -> Result<(), String> {
    let kind = source.unwrap_or_else(|| "frontend".to_string());
    write_crash_log(&format!("frontend-{kind}"), &message);
    Ok(())
}
