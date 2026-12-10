//! OpenCode slash commands live in `~/.config/opencode/commands/` (XDG aware).
//!
//! OpenCode loads skills from `~/.claude/skills`, but it does not turn skills into
//! slash commands: `/save` only exists when a command file defines it. Install a
//! `save` command whose template carries the same procedure as the save skill, so
//! the command works even when the Claude/Cursor skill was never installed.

use anyhow::{Context, Result};
use std::path::{Path, PathBuf};

const COMMAND_NAME: &str = "save";
const SKILL_MARKDOWN: &str = include_str!("../../skills/save/SKILL.md");
const DESCRIPTION: &str = "Save the current conversation to GitMemo";

/// `~/.config/opencode/commands/save.md` (or `$XDG_CONFIG_HOME/opencode/...`).
pub fn path() -> PathBuf {
    crate::inject::opencode_config_dir()
        .join("commands")
        .join(format!("{COMMAND_NAME}.md"))
}

/// The save skill body without its frontmatter, which cannot be reused verbatim:
/// OpenCode would parse the skill's `name:` line as command metadata.
fn skill_body() -> &'static str {
    let raw = SKILL_MARKDOWN.trim_start_matches('\u{feff}');
    let Some(rest) = raw.strip_prefix("---") else {
        return raw.trim();
    };
    let Some(end) = rest.find("\n---") else {
        return raw.trim();
    };
    rest[end + 4..].trim_start_matches(['\r', '\n']).trim()
}

/// Markdown for the `/save` command: command frontmatter plus the skill procedure.
pub fn generate() -> String {
    format!("---\ndescription: {DESCRIPTION}\n---\n\n{}\n", skill_body())
}

/// Write the `/save` command, creating `commands/` when needed.
pub fn install(command_path: &Path) -> Result<()> {
    if let Some(parent) = command_path.parent() {
        std::fs::create_dir_all(parent)
            .with_context(|| format!("Failed to create {}", parent.display()))?;
    }
    std::fs::write(command_path, generate())
        .with_context(|| format!("Failed to write {}", command_path.display()))
}

/// Remove only the GitMemo command, then drop `commands/` if it became empty.
pub fn remove(command_path: &Path) -> Result<()> {
    if command_path.exists() {
        std::fs::remove_file(command_path)
            .with_context(|| format!("Failed to remove {}", command_path.display()))?;
    }
    if let Some(parent) = command_path.parent() {
        let is_empty = parent
            .read_dir()
            .map(|mut entries| entries.next().is_none())
            .unwrap_or(false);
        if is_empty {
            let _ = std::fs::remove_dir(parent);
        }
    }
    Ok(())
}

/// Whether the `/save` command file is present.
pub fn is_installed(command_path: &Path) -> bool {
    command_path.is_file()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_path(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("gitmemo-opencode-command-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join(name)
    }

    #[test]
    fn generated_command_has_frontmatter_and_skill_body() {
        let markdown = generate();
        assert!(markdown.starts_with("---\ndescription: "));
        assert!(markdown.contains("Save Conversation to GitMemo"));
        // The skill's own frontmatter must not leak into the command.
        assert!(!markdown.contains("name: save"));
        assert!(markdown.contains("~/.gitmemo/conversations/"));
    }

    #[test]
    fn install_and_remove_roundtrip() {
        let dir = temp_path("install");
        let command_path = dir.join("commands").join("save.md");
        std::fs::remove_file(&command_path).ok();

        install(&command_path).unwrap();
        assert!(is_installed(&command_path));

        remove(&command_path).unwrap();
        assert!(!command_path.exists());
        // Empty `commands/` created by install is cleaned up as well.
        assert!(!command_path.parent().unwrap().exists());

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn remove_keeps_other_commands() {
        let dir = temp_path("keep");
        let commands_dir = dir.join("commands");
        std::fs::create_dir_all(&commands_dir).unwrap();
        std::fs::write(commands_dir.join("review.md"), "review").unwrap();

        let command_path = commands_dir.join("save.md");
        install(&command_path).unwrap();
        remove(&command_path).unwrap();

        assert!(!command_path.exists());
        assert_eq!(
            std::fs::read_to_string(commands_dir.join("review.md")).unwrap(),
            "review"
        );

        std::fs::remove_dir_all(&dir).ok();
    }
}
