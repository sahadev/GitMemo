use anyhow::{Context, Result};
use std::path::Path;

const SKILL_MARKDOWN: &str = include_str!("../../skills/save/SKILL.md");

/// Install the bundled `/save` skill under `<skills_dir>/save/SKILL.md`.
pub fn install(skills_dir: &Path) -> Result<()> {
    let save_dir = skills_dir.join("save");
    std::fs::create_dir_all(&save_dir)
        .with_context(|| format!("Failed to create {}", save_dir.display()))?;
    std::fs::write(save_dir.join("SKILL.md"), SKILL_MARKDOWN)
        .with_context(|| format!("Failed to write {}", save_dir.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installs_save_skill_file() {
        let tmp = tempfile::tempdir().unwrap();
        install(tmp.path()).unwrap();
        let file = tmp.path().join("save").join("SKILL.md");
        assert!(file.is_file());
        assert!(std::fs::read_to_string(file)
            .unwrap()
            .contains("Save Conversation to GitMemo"));
    }
}
