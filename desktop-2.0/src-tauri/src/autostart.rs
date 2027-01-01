//! OS launch-at-login enforcement for the desktop `autostart` setting.
//!
//! The settings file remains the single source of truth for the UI; the Tauri
//! command layer applies the change to the OS when the setting toggles.

use crate::state::home_dir;
use std::path::{Path, PathBuf};

pub(crate) const LAUNCH_AGENT_LABEL: &str = "dev.gitmemo.desktop.v2";
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub(crate) const WINDOWS_RUN_VALUE: &str = "GitMemo";
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) const LINUX_DESKTOP_FILE: &str = "gitmemo.desktop";

/// Apply the persisted autostart value to the current OS account.
pub(crate) fn apply(enabled: bool) -> Result<(), String> {
    let exe = if enabled {
        Some(
            std::env::current_exe()
                .map_err(|error| format!("Cannot resolve current executable: {error}"))?,
        )
    } else {
        None
    };
    let home = home_dir();
    apply_with(enabled, exe.as_deref(), home.as_deref())
}

fn apply_with(enabled: bool, exe: Option<&Path>, home: Option<&Path>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        apply_macos(enabled, exe, home)
    }
    #[cfg(target_os = "linux")]
    {
        apply_linux(enabled, exe, home)
    }
    #[cfg(target_os = "windows")]
    {
        let _ = home;
        apply_windows(enabled, exe)
    }
    #[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
    {
        let _ = (enabled, exe, home);
        Ok(())
    }
}

pub(crate) fn launch_agent_path(home: &Path) -> PathBuf {
    home.join("Library")
        .join("LaunchAgents")
        .join(format!("{LAUNCH_AGENT_LABEL}.plist"))
}

fn xml_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            other => out.push(other),
        }
    }
    out
}

pub(crate) fn launch_agent_plist_content(label: &str, exe: &Path) -> String {
    let program = xml_escape(&exe.to_string_lossy());
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
         <plist version=\"1.0\">\n\
         <dict>\n\
         \t<key>Label</key>\n\
         \t<string>{}</string>\n\
         \t<key>ProgramArguments</key>\n\
         \t<array>\n\
         \t\t<string>{}</string>\n\
         \t</array>\n\
         \t<key>RunAtLoad</key>\n\
         \t<true/>\n\
         </dict>\n\
         </plist>\n",
        xml_escape(label),
        program
    )
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn linux_desktop_entry_path(home: &Path) -> PathBuf {
    home.join(".config").join("autostart").join(LINUX_DESKTOP_FILE)
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn desktop_exec_quote(exe: &str) -> String {
    let needs_quotes = exe.chars().any(|ch| {
        ch.is_whitespace() || matches!(ch, '"' | '\'' | '\\' | '`' | '$' | '<' | '>' | '~' | '|' | '&' | ';' | '*' | '?' | '#' | '(' | ')')
    });
    if !needs_quotes {
        return exe.to_string();
    }
    let mut escaped = String::with_capacity(exe.len() + 2);
    escaped.push('"');
    for ch in exe.chars() {
        match ch {
            '\\' | '"' | '`' | '$' => {
                escaped.push('\\');
                escaped.push(ch);
            }
            other => escaped.push(other),
        }
    }
    escaped.push('"');
    escaped
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn linux_desktop_entry_content(exe: &Path) -> String {
    format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name=GitMemo\n\
         Comment=GitMemo personal memory library\n\
         Exec={}\n\
         Terminal=false\n\
         X-GNOME-Autostart-enabled=true\n",
        desktop_exec_quote(&exe.to_string_lossy())
    )
}

fn remove_file_if_present(path: &Path) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("Failed to remove {}: {error}", path.display())),
    }
}

#[cfg(target_os = "macos")]
fn apply_macos(enabled: bool, exe: Option<&Path>, home: Option<&Path>) -> Result<(), String> {
    let home = home.ok_or_else(|| "HOME not set".to_string())?;
    let path = launch_agent_path(home);
    if enabled {
        let exe = exe.ok_or_else(|| "Cannot resolve current executable".to_string())?;
        crate::state::write_string_atomic(
            &path,
            &launch_agent_plist_content(LAUNCH_AGENT_LABEL, exe),
        )?;
        Ok(())
    } else {
        remove_file_if_present(&path)
    }
}

#[cfg(target_os = "linux")]
fn apply_linux(enabled: bool, exe: Option<&Path>, home: Option<&Path>) -> Result<(), String> {
    let home = home.ok_or_else(|| "HOME not set".to_string())?;
    let path = linux_desktop_entry_path(home);
    if enabled {
        let exe = exe.ok_or_else(|| "Cannot resolve current executable".to_string())?;
        crate::state::write_string_atomic(&path, &linux_desktop_entry_content(exe))?;
        Ok(())
    } else {
        remove_file_if_present(&path)
    }
}

#[cfg(target_os = "windows")]
fn apply_windows(enabled: bool, exe: Option<&Path>) -> Result<(), String> {
    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    let mut command = gitmemo_core::platform::background_command("reg.exe");
    if enabled {
        let exe = exe.ok_or_else(|| "Cannot resolve current executable".to_string())?;
        command
            .args(["add", RUN_KEY, "/v", WINDOWS_RUN_VALUE, "/t", "REG_SZ", "/d"])
            .arg(exe.as_os_str())
            .arg("/f");
    } else {
        command.args(["delete", RUN_KEY, "/v", WINDOWS_RUN_VALUE, "/f"]);
    }
    let output = command
        .output()
        .map_err(|error| format!("Failed to update Windows startup registry: {error}"))?;
    if output.status.success() {
        return Ok(());
    }
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if !enabled && stderr.to_ascii_lowercase().contains("unable to find") {
        return Ok(());
    }
    Err(format!(
        "Failed to update Windows startup registry: {}",
        if stderr.is_empty() {
            format!("reg.exe exited with status {}", output.status)
        } else {
            stderr
        }
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_agent_plist_contains_required_keys_and_escapes_paths() {
        let plist = launch_agent_plist_content(
            LAUNCH_AGENT_LABEL,
            Path::new("/Applications/GitMemo & Co.app/Contents/MacOS/GitMemo"),
        );
        assert!(plist.contains("<key>Label</key>"));
        assert!(plist.contains("<string>dev.gitmemo.desktop.v2</string>"));
        assert!(plist.contains("<key>RunAtLoad</key>"));
        assert!(plist.contains("<true/>"));
        assert!(plist.contains("<key>ProgramArguments</key>"));
        assert!(plist.contains("/Applications/GitMemo &amp; Co.app/Contents/MacOS/GitMemo"));
        assert!(plist.contains("</plist>"));
    }

    #[test]
    fn desktop_entry_quotes_paths_with_spaces() {
        let simple = linux_desktop_entry_content(Path::new("/opt/gitmemo/GitMemo"));
        assert!(simple.contains("[Desktop Entry]"));
        assert!(simple.contains("Exec=/opt/gitmemo/GitMemo\n"));
        assert!(simple.contains("X-GNOME-Autostart-enabled=true"));

        let spaced = linux_desktop_entry_content(Path::new("/opt/GitMemo App/GitMemo"));
        assert!(spaced.contains("Exec=\"/opt/GitMemo App/GitMemo\"\n"));
    }

    #[test]
    fn path_helpers_use_expected_locations() {
        let home = Path::new("/tmp/example-home");
        assert_eq!(
            launch_agent_path(home),
            PathBuf::from("/tmp/example-home/Library/LaunchAgents/dev.gitmemo.desktop.v2.plist")
        );
        assert_eq!(
            linux_desktop_entry_path(home),
            PathBuf::from("/tmp/example-home/.config/autostart/gitmemo.desktop")
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_apply_writes_and_removes_launch_agent_in_temp_home() {
        let home = tempfile::tempdir().unwrap();
        let exe = Path::new("/Applications/GitMemo.app/Contents/MacOS/GitMemo");
        apply_with(true, Some(exe), Some(home.path())).unwrap();
        let path = launch_agent_path(home.path());
        assert!(path.is_file());
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(content.contains("<string>/Applications/GitMemo.app/Contents/MacOS/GitMemo</string>"));
        assert!(content.contains("<key>RunAtLoad</key>"));

        apply_with(false, None, Some(home.path())).unwrap();
        assert!(!path.exists());
        // Disabling again is a no-op.
        apply_with(false, None, Some(home.path())).unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_apply_writes_and_removes_desktop_entry_in_temp_home() {
        let home = tempfile::tempdir().unwrap();
        let exe = Path::new("/opt/gitmemo/GitMemo");
        apply_with(true, Some(exe), Some(home.path())).unwrap();
        let path = linux_desktop_entry_path(home.path());
        assert!(path.is_file());
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(content.contains("Exec=/opt/gitmemo/GitMemo"));
        apply_with(false, None, Some(home.path())).unwrap();
        assert!(!path.exists());
    }
}
