//! File import commands for GitMemo 2.0.
//!
//! Non-Markdown files are copied into `imports/` with a companion `.md`
//! metadata record. Markdown files are imported into `notes/imports/` with the
//! legacy frontmatter/title dedupe behavior.

use crate::git_queue;
use crate::overview::resolve_sync_dir;
use crate::settings::load_settings_at;
use crate::state::{resolve_state_dir, run_blocking};
use gitmemo_core::services::content;
use gitmemo_core::utils::frontmatter::block as frontmatter_block;
use gitmemo_core::utils::frontmatter::strip_scalar_quotes;
use serde::Serialize;
use std::path::{Path, PathBuf};

const SKIP_DIRECTORY_NAMES: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    ".metadata",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".svelte-kit",
    ".vite",
    "coverage",
    ".cache",
];

const SUPPORTED_EXTENSIONS: &[&str] = &[
    "md", "markdown", "mdx", "png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "avif",
    "pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "csv", "tsv", "rtf", "odt", "ods", "odp",
    "txt", "log", "text", "conf", "cfg", "ini", "env", "rs", "py", "js", "ts", "tsx", "jsx", "go",
    "java", "kt", "swift", "c", "cpp", "h", "hpp", "rb", "php", "sh", "bash", "zsh", "fish", "sql",
    "yaml", "yml", "toml", "json", "xml", "html", "css", "scss", "sass", "less", "vue", "svelte",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FileCategory {
    Markdown,
    Image,
    Document,
    Code,
    Other,
}

impl FileCategory {
    fn label(self) -> &'static str {
        match self {
            FileCategory::Markdown => "Markdown",
            FileCategory::Image => "Image",
            FileCategory::Document => "Document",
            FileCategory::Code => "Code",
            FileCategory::Other => "Other",
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFile {
    pub original_name: String,
    pub dest_path: String,
    pub category: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportRejection {
    pub path: String,
    pub file_name: String,
    pub size: Option<u64>,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub imported: Vec<ImportedFile>,
    pub rejected: Vec<ImportRejection>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportCheckResult {
    pub accepted: Vec<String>,
    pub rejected: Vec<ImportRejection>,
    pub max_size: u64,
    pub total: usize,
    pub accepted_count: usize,
    pub rejected_count: usize,
}

fn local_timestamp(now: &chrono::DateTime<chrono::Local>) -> String {
    now.to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

fn extension_of(name: &str) -> String {
    Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn is_markdown_extension(ext: &str) -> bool {
    matches!(ext, "md" | "markdown" | "mdx")
}

fn is_markdown_file(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    is_markdown_extension(&ext)
}

fn is_supported_extension(ext: &str) -> bool {
    SUPPORTED_EXTENSIONS.contains(&ext)
}

fn is_supported_file(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    is_supported_extension(&ext)
}

fn category_for(filename: &str) -> FileCategory {
    let ext = extension_of(filename);
    if is_markdown_extension(&ext) {
        return FileCategory::Markdown;
    }
    match ext.as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "svg" | "webp" | "bmp" | "ico" | "avif" => {
            FileCategory::Image
        }
        "pdf" | "doc" | "docx" | "ppt" | "pptx" | "xls" | "xlsx" | "csv" | "tsv" | "rtf"
        | "odt" | "ods" | "odp" | "txt" | "log" | "text" | "conf" | "cfg" | "ini" | "env" => {
            FileCategory::Document
        }
        "rs" | "py" | "js" | "ts" | "tsx" | "jsx" | "go" | "java" | "kt" | "swift" | "c"
        | "cpp" | "h" | "hpp" | "rb" | "php" | "sh" | "bash" | "zsh" | "fish" | "sql" | "yaml"
        | "yml" | "toml" | "json" | "xml" | "html" | "css" | "scss" | "sass" | "less" | "vue"
        | "svelte" => FileCategory::Code,
        _ => FileCategory::Other,
    }
}

fn import_file_size_limit_bytes(state_dir: &Path) -> u64 {
    load_settings_at(state_dir).import_file_size_limit_kb * 1024
}

fn markdown_body(content: &str) -> &str {
    let content = content.trim_start_matches('\u{feff}');
    if !content.starts_with("---") {
        return content;
    }
    let Some(rest) = content.strip_prefix("---") else {
        return content;
    };
    let rest = rest.strip_prefix('\r').unwrap_or(rest);
    let Some(rest) = rest.strip_prefix('\n') else {
        return content;
    };
    let Some(end) = rest.find("\n---") else {
        return content;
    };
    let body = &rest[end + 4..];
    body.strip_prefix("\r\n")
        .or_else(|| body.strip_prefix('\n'))
        .unwrap_or(body)
}

fn frontmatter_value<'a>(content: &'a str, key: &str) -> Option<&'a str> {
    let block = frontmatter_block(content.trim_start_matches('\u{feff}'))?;
    block.lines().find_map(|line| {
        let (candidate, value) = line.trim().split_once(':')?;
        if candidate.trim() != key {
            return None;
        }
        let value = strip_scalar_quotes(value).trim();
        (!value.is_empty()).then_some(value)
    })
}

fn first_markdown_heading(content: &str) -> Option<String> {
    markdown_body(content)
        .lines()
        .find_map(|line| line.trim_start().strip_prefix("# ").map(str::trim))
        .filter(|heading| !heading.is_empty())
        .map(|heading| heading.trim_end_matches('#').trim().to_string())
        .filter(|heading| !heading.is_empty())
}

fn sanitize_import_stem(stem: &str) -> String {
    let mut sanitized = String::new();
    let mut previous_was_space = false;
    for ch in stem.chars() {
        let next = if ch.is_control()
            || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
        {
            ' '
        } else if ch.is_whitespace() {
            ' '
        } else {
            ch
        };
        if next == ' ' {
            if !previous_was_space {
                sanitized.push(' ');
                previous_was_space = true;
            }
        } else {
            sanitized.push(next);
            previous_was_space = false;
        }
    }
    let sanitized = sanitized
        .trim_matches(|ch| ch == ' ' || ch == '_' || ch == '-' || ch == '.')
        .to_string();
    if sanitized.is_empty() {
        "untitled".to_string()
    } else {
        sanitized
            .chars()
            .take(80)
            .collect::<String>()
            .trim_matches(|ch| ch == ' ' || ch == '_' || ch == '-' || ch == '.')
            .to_string()
    }
}

fn file_stem_from_name(file_name: &str) -> String {
    Path::new(file_name)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .filter(|stem| !stem.trim().is_empty())
        .unwrap_or("untitled")
        .to_string()
}

fn import_stem_for_markdown(file_name: &str, content: &str) -> String {
    frontmatter_value(content, "title")
        .map(sanitize_import_stem)
        .or_else(|| first_markdown_heading(content).map(|title| sanitize_import_stem(&title)))
        .filter(|stem| !stem.is_empty())
        .unwrap_or_else(|| sanitize_import_stem(&file_stem_from_name(file_name)))
}

fn unique_markdown_destination(sync_dir: &Path, base_dir: &str, stem: &str) -> String {
    let clean_stem = sanitize_import_stem(stem);
    let mut counter = 0usize;
    loop {
        let suffix = if counter == 0 {
            String::new()
        } else {
            format!("-{counter}")
        };
        let rel = format!("{base_dir}/{clean_stem}{suffix}.md");
        if !sync_dir.join(&rel).exists() {
            return rel;
        }
        counter += 1;
    }
}

fn markdown_destination(sync_dir: &Path, base_dir: &str, file_name: &str, content: &str) -> String {
    let stem = import_stem_for_markdown(file_name, content);
    unique_markdown_destination(sync_dir, base_dir, &stem)
}

fn markdown_import_content(
    file_name: &str,
    content: &str,
    now: &chrono::DateTime<chrono::Local>,
) -> String {
    if content.starts_with("---") {
        return content.to_string();
    }
    let title = file_stem_from_name(file_name);
    format!(
        "---\ntitle: {}\ndate: {}\nsource: import\noriginal: {}\n---\n\n{}\n",
        title,
        local_timestamp(now),
        file_name,
        content
    )
}

fn read_text_lossy(path: &Path) -> Result<String, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("Failed to read file: {e}"))?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn file_name_for_rejection(path: &Path, fallback: &str) -> String {
    path.file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(fallback)
        .to_string()
}

pub(crate) fn check_import_files_at(state_dir: &Path, paths: &[String]) -> ImportCheckResult {
    let max_size = import_file_size_limit_bytes(state_dir);
    let mut accepted = Vec::new();
    let mut rejected = Vec::new();

    for path_str in paths {
        let path = Path::new(path_str);
        let file_name = file_name_for_rejection(path, path_str);
        if !path.exists() {
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: None,
                reason: "missing".into(),
            });
            continue;
        }
        if !path.is_file() {
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: None,
                reason: "not_file".into(),
            });
            continue;
        }
        if !is_supported_file(path) {
            let size = path.metadata().ok().map(|meta| meta.len());
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size,
                reason: "unsupported_type".into(),
            });
            continue;
        }
        match path.metadata() {
            Ok(meta) if meta.len() > max_size => rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: Some(meta.len()),
                reason: "too_large".into(),
            }),
            Ok(_) => accepted.push(path_str.clone()),
            Err(error) => rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: None,
                reason: format!("metadata_error: {error}"),
            }),
        }
    }

    ImportCheckResult {
        total: paths.len(),
        accepted_count: accepted.len(),
        rejected_count: rejected.len(),
        accepted,
        rejected,
        max_size,
    }
}

fn unique_binary_destination(sync_dir: &Path, filename: &str, prefix: &str) -> String {
    let path = Path::new(filename);
    let stem = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .filter(|stem| !stem.trim().is_empty())
        .unwrap_or("file");
    let ext = path.extension().and_then(|ext| ext.to_str()).unwrap_or("");
    let mut counter = 0usize;
    loop {
        let suffix = if counter == 0 {
            String::new()
        } else {
            format!("-{counter}")
        };
        let name = if ext.is_empty() {
            format!("{prefix}-{stem}{suffix}")
        } else {
            format!("{prefix}-{stem}{suffix}.{ext}")
        };
        let rel = format!("imports/{name}");
        let companion = format!("{rel}.md");
        if !sync_dir.join(&rel).exists() && !sync_dir.join(&companion).exists() {
            return rel;
        }
        counter += 1;
    }
}

fn import_non_markdown_single(
    sync_dir: &Path,
    source: &Path,
    max_size: u64,
    now: &chrono::DateTime<chrono::Local>,
) -> Result<ImportedFile, String> {
    let filename = source
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "Invalid file name".to_string())?
        .to_string();
    let meta = source.metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("Not a file".into());
    }
    if meta.len() > max_size {
        return Err(format!(
            "File too large: {} bytes (max {} bytes)",
            meta.len(),
            max_size
        ));
    }
    let category = category_for(&filename);
    if category == FileCategory::Markdown {
        return Err("Unsupported Markdown file type for file import".into());
    }
    let prefix = now.format("%Y%m%d").to_string();
    let dest_rel = unique_binary_destination(sync_dir, &filename, &prefix);
    let dest_full = sync_dir.join(&dest_rel);
    if let Some(parent) = dest_full.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::copy(source, &dest_full).map_err(|e| format!("Failed to copy file: {e}"))?;

    let actual_name = dest_full
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(&filename)
        .to_string();
    let companion_rel = format!("{dest_rel}.md");
    let companion_full = sync_dir.join(&companion_rel);
    if let Some(parent) = companion_full.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let timestamp = local_timestamp(now);
    let md = match category {
        FileCategory::Image => format!(
            "---\ndate: {}\nsource: import\ntype: image\noriginal: {}\n---\n\n![{}]({})\n",
            timestamp, filename, filename, actual_name
        ),
        FileCategory::Code => format!(
            "---\ntitle: {}\ndate: {}\nsource: import\ntype: code\nlanguage: {}\noriginal: {}\n---\n\n[{}]({})\n",
            file_stem_from_name(&filename),
            timestamp,
            extension_of(&filename),
            filename,
            filename,
            actual_name
        ),
        _ => {
            let type_label = match category {
                FileCategory::Document => "document",
                _ => "file",
            };
            format!(
                "---\ntitle: {}\ndate: {}\nsource: import\ntype: {}\noriginal: {}\n---\n\n[{}]({})\n",
                filename, timestamp, type_label, filename, filename, actual_name
            )
        }
    };
    std::fs::write(&companion_full, md).map_err(|e| format!("Failed to write metadata: {e}"))?;
    content::index_file_if_db_exists(sync_dir, &companion_rel).map_err(|e| e.to_string())?;

    Ok(ImportedFile {
        original_name: filename,
        dest_path: dest_rel,
        category: category.label().to_string(),
        size: meta.len(),
    })
}

fn should_skip_directory_entry(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    name.starts_with('.') || SKIP_DIRECTORY_NAMES.contains(&name)
}

fn import_message(imported: usize, rejected: usize) -> String {
    if imported == 0 {
        if rejected == 0 {
            "No files selected".to_string()
        } else {
            format!("No files imported ({rejected} rejected)")
        }
    } else if rejected == 0 {
        format!("Imported {imported} file(s)")
    } else {
        format!("Imported {imported} file(s), {rejected} rejected")
    }
}

fn commit_imports(sync_dir: &Path, imported: &[ImportedFile]) -> Result<(), String> {
    if imported.is_empty() {
        return Ok(());
    }
    let message = if imported.len() == 1 {
        format!("import: {}", imported[0].original_name)
    } else {
        format!("import: {} files", imported.len())
    };
    content::commit_local_change(sync_dir, &message)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

pub(crate) fn import_files_at(
    sync_dir: &Path,
    state_dir: &Path,
    paths: &[String],
) -> Result<ImportResult, String> {
    if !sync_dir.exists() {
        return Err(format!(
            "GitMemo library not found at {}",
            sync_dir.display()
        ));
    }
    let max_size = import_file_size_limit_bytes(state_dir);
    let now = chrono::Local::now();
    let mut imported = Vec::new();
    let mut rejected = Vec::new();

    for path_str in paths {
        let path = Path::new(path_str);
        let file_name = file_name_for_rejection(path, path_str);
        if !path.exists() {
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: None,
                reason: "missing".into(),
            });
            continue;
        }
        if path.is_dir() {
            let entries: Vec<PathBuf> = walkdir::WalkDir::new(path)
                .into_iter()
                .filter_entry(|entry| {
                    entry.depth() == 0
                        || !entry.file_type().is_dir()
                        || !should_skip_directory_entry(entry.path())
                })
                .filter_map(|entry| entry.ok())
                .filter(|entry| entry.path().is_file())
                .filter(|entry| {
                    !entry
                        .path()
                        .components()
                        .any(|component| component.as_os_str().to_string_lossy().starts_with('.'))
                })
                .filter(|entry| is_supported_file(entry.path()))
                .filter(|entry| !is_markdown_file(entry.path()))
                .map(|entry| entry.path().to_path_buf())
                .collect();
            for entry in entries {
                let entry_str = entry.to_string_lossy().to_string();
                let name = file_name_for_rejection(&entry, &entry_str);
                match entry.metadata() {
                    Ok(meta) if meta.len() > max_size => rejected.push(ImportRejection {
                        path: entry_str,
                        file_name: name,
                        size: Some(meta.len()),
                        reason: "too_large".into(),
                    }),
                    Ok(_) => match import_non_markdown_single(sync_dir, &entry, max_size, &now) {
                        Ok(file) => imported.push(file),
                        Err(error) => rejected.push(ImportRejection {
                            path: entry_str,
                            file_name: name,
                            size: entry.metadata().ok().map(|meta| meta.len()),
                            reason: format!("import_error: {error}"),
                        }),
                    },
                    Err(error) => rejected.push(ImportRejection {
                        path: entry_str,
                        file_name: name,
                        size: None,
                        reason: format!("metadata_error: {error}"),
                    }),
                }
            }
            continue;
        }
        if !path.is_file() {
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: None,
                reason: "not_file".into(),
            });
            continue;
        }
        if is_markdown_file(path) || !is_supported_file(path) {
            let size = path.metadata().ok().map(|meta| meta.len());
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size,
                reason: "unsupported_type".into(),
            });
            continue;
        }
        match path.metadata() {
            Ok(meta) if meta.len() > max_size => rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: Some(meta.len()),
                reason: "too_large".into(),
            }),
            Ok(_) => match import_non_markdown_single(sync_dir, path, max_size, &now) {
                Ok(file) => imported.push(file),
                Err(error) => rejected.push(ImportRejection {
                    path: path_str.clone(),
                    file_name,
                    size: path.metadata().ok().map(|meta| meta.len()),
                    reason: format!("import_error: {error}"),
                }),
            },
            Err(error) => rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: None,
                reason: format!("metadata_error: {error}"),
            }),
        }
    }

    commit_imports(sync_dir, &imported)?;
    Ok(ImportResult {
        message: import_message(imported.len(), rejected.len()),
        imported,
        rejected,
    })
}

pub(crate) fn import_markdown_documents_at(
    sync_dir: &Path,
    state_dir: &Path,
    paths: &[String],
) -> Result<ImportResult, String> {
    if !sync_dir.exists() {
        return Err(format!(
            "GitMemo library not found at {}",
            sync_dir.display()
        ));
    }
    let max_size = import_file_size_limit_bytes(state_dir);
    let now = chrono::Local::now();
    let mut imported = Vec::new();
    let mut rejected = Vec::new();

    for path_str in paths {
        let path = Path::new(path_str);
        let file_name = file_name_for_rejection(path, path_str);
        if !path.exists() {
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: None,
                reason: "missing".into(),
            });
            continue;
        }
        if !path.is_file() {
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: None,
                reason: "not_file".into(),
            });
            continue;
        }
        if !is_markdown_file(path) {
            let size = path.metadata().ok().map(|meta| meta.len());
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size,
                reason: "unsupported_type".into(),
            });
            continue;
        }
        let meta = match path.metadata() {
            Ok(meta) => meta,
            Err(error) => {
                rejected.push(ImportRejection {
                    path: path_str.clone(),
                    file_name,
                    size: None,
                    reason: format!("metadata_error: {error}"),
                });
                continue;
            }
        };
        if meta.len() > max_size {
            rejected.push(ImportRejection {
                path: path_str.clone(),
                file_name,
                size: Some(meta.len()),
                reason: "too_large".into(),
            });
            continue;
        }
        let content = match read_text_lossy(path) {
            Ok(content) => content,
            Err(error) => {
                rejected.push(ImportRejection {
                    path: path_str.clone(),
                    file_name,
                    size: Some(meta.len()),
                    reason: format!("metadata_error: {error}"),
                });
                continue;
            }
        };
        let safe_name = file_name
            .replace('\\', "/")
            .rsplit('/')
            .next()
            .unwrap_or("untitled.md")
            .trim()
            .to_string();
        let safe_name = if safe_name.is_empty() {
            "untitled.md".to_string()
        } else {
            safe_name
        };
        let dest_rel = markdown_destination(sync_dir, "notes/imports", &safe_name, &content);
        let dest_full = sync_dir.join(&dest_rel);
        if let Some(parent) = dest_full.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let md = markdown_import_content(&safe_name, &content, &now);
        std::fs::write(&dest_full, md).map_err(|e| e.to_string())?;
        content::index_file_if_db_exists(sync_dir, &dest_rel).map_err(|e| e.to_string())?;
        imported.push(ImportedFile {
            original_name: safe_name,
            dest_path: dest_rel,
            category: FileCategory::Markdown.label().to_string(),
            size: meta.len().max(content.len() as u64),
        });
    }

    commit_imports(sync_dir, &imported)?;
    Ok(ImportResult {
        message: import_message(imported.len(), rejected.len()),
        imported,
        rejected,
    })
}

#[tauri::command]
pub async fn check_import_files(paths: Vec<String>) -> Result<ImportCheckResult, String> {
    run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        Ok(check_import_files_at(&state_dir, &paths))
    })
    .await
}

#[tauri::command]
pub async fn import_files(paths: Vec<String>) -> Result<ImportResult, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        import_files_at(&sync_dir, &state_dir, &paths)
    })
    .await?;
    git_queue::enqueue("imports: files");
    Ok(result)
}

#[tauri::command]
pub async fn import_markdown_documents(paths: Vec<String>) -> Result<ImportResult, String> {
    let result = run_blocking(move || {
        let sync_dir = resolve_sync_dir();
        let state_dir = resolve_state_dir(&sync_dir);
        import_markdown_documents_at(&sync_dir, &state_dir, &paths)
    })
    .await?;
    git_queue::enqueue("imports: markdown");
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn temp_library() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let status = Command::new("git")
            .args(["init", "--quiet"])
            .current_dir(dir.path())
            .status()
            .unwrap();
        assert!(status.success());
        gitmemo_core::storage::files::create_directory_structure(dir.path()).unwrap();
        dir
    }

    #[test]
    fn check_import_files_reports_validation_reasons() {
        let tmp = tempfile::tempdir().unwrap();
        let state = tmp.path().join("state");
        std::fs::create_dir_all(&state).unwrap();
        std::fs::write(
            state.join("desktop_settings.toml"),
            "import_file_size_limit_kb = 500\n",
        )
        .unwrap();
        let dir = tmp.path().join("files");
        std::fs::create_dir_all(&dir).unwrap();
        let good = dir.join("note.md");
        std::fs::write(&good, "# Good\n").unwrap();
        let unsupported = dir.join("archive.bin");
        std::fs::write(&unsupported, "bin").unwrap();
        let big = dir.join("big.md");
        let handle = std::fs::File::create(&big).unwrap();
        handle.set_len(600 * 1024).unwrap();
        drop(handle);

        let result = check_import_files_at(
            &state,
            &[
                good.to_string_lossy().to_string(),
                dir.join("missing.md").to_string_lossy().to_string(),
                dir.to_string_lossy().to_string(),
                unsupported.to_string_lossy().to_string(),
                big.to_string_lossy().to_string(),
            ],
        );
        assert_eq!(result.total, 5);
        assert_eq!(result.accepted, vec![good.to_string_lossy().to_string()]);
        assert_eq!(result.accepted_count, 1);
        assert_eq!(result.rejected_count, 4);
        assert_eq!(result.max_size, 500 * 1024);
        let reasons: Vec<&str> = result.rejected.iter().map(|item| item.reason.as_str()).collect();
        assert!(reasons.contains(&"missing"));
        assert!(reasons.contains(&"not_file"));
        assert!(reasons.contains(&"unsupported_type"));
        assert!(reasons.contains(&"too_large"));
    }

    #[test]
    fn import_files_copies_binaries_with_companions_and_handles_collisions() {
        let library = temp_library();
        let state = library.path().join("state");
        std::fs::create_dir_all(&state).unwrap();
        let source_dir = library.path().join("source");
        std::fs::create_dir_all(&source_dir).unwrap();
        let image = source_dir.join("photo.png");
        std::fs::write(&image, b"png-bytes").unwrap();
        let pdf = source_dir.join("doc.pdf");
        std::fs::write(&pdf, b"%PDF-1.4").unwrap();
        let md = source_dir.join("note.md");
        std::fs::write(&md, "# Note\n").unwrap();

        let result = import_files_at(
            library.path(),
            &state,
            &[
                image.to_string_lossy().to_string(),
                pdf.to_string_lossy().to_string(),
                md.to_string_lossy().to_string(),
            ],
        )
        .unwrap();
        assert_eq!(result.imported.len(), 2);
        assert_eq!(result.rejected.len(), 1);
        assert_eq!(result.rejected[0].reason, "unsupported_type");
        assert!(result.message.contains("Imported 2"));

        let image_import = &result.imported[0];
        assert_eq!(image_import.category, "Image");
        assert!(image_import.dest_path.starts_with("imports/"));
        assert!(image_import.dest_path.ends_with("photo.png"));
        assert!(library.path().join(&image_import.dest_path).is_file());
        let companion = library
            .path()
            .join(format!("{}.md", image_import.dest_path));
        assert!(companion.is_file());
        let md_raw = std::fs::read_to_string(&companion).unwrap();
        assert!(md_raw.contains("source: import"));
        assert!(md_raw.contains("type: image"));
        assert!(md_raw.contains("![photo.png]("));

        let second = import_files_at(
            library.path(),
            &state,
            &[image.to_string_lossy().to_string()],
        )
        .unwrap();
        assert_eq!(second.imported.len(), 1);
        assert_ne!(second.imported[0].dest_path, image_import.dest_path);
        assert!(second.imported[0].dest_path.contains("-1"));
        assert!(!second.rejected.iter().any(|item| item.reason == "missing"));
    }

    #[test]
    fn import_markdown_documents_goes_to_notes_imports_with_dedupe() {
        let library = temp_library();
        let state = library.path().join("state");
        std::fs::create_dir_all(&state).unwrap();
        let source_dir = library.path().join("source");
        std::fs::create_dir_all(&source_dir).unwrap();
        let first = source_dir.join("note.md");
        std::fs::write(
            &first,
            "---\ntitle: \"Frontmatter Title\"\n---\n\n# Heading\n\nBody\n",
        )
        .unwrap();
        let second = source_dir.join("second.md");
        std::fs::write(&second, "# Second Title\n\nContent body\n").unwrap();
        let binary = source_dir.join("binary.pdf");
        std::fs::write(&binary, b"%PDF").unwrap();

        let result = import_markdown_documents_at(
            library.path(),
            &state,
            &[
                first.to_string_lossy().to_string(),
                first.to_string_lossy().to_string(),
                second.to_string_lossy().to_string(),
                binary.to_string_lossy().to_string(),
            ],
        )
        .unwrap();
        assert_eq!(result.imported.len(), 3);
        assert_eq!(result.rejected.len(), 1);
        assert_eq!(result.rejected[0].reason, "unsupported_type");
        assert_eq!(result.imported[0].dest_path, "notes/imports/Frontmatter Title.md");
        assert_eq!(result.imported[1].dest_path, "notes/imports/Frontmatter Title-1.md");
        assert_eq!(result.imported[2].dest_path, "notes/imports/Second Title.md");
        assert!(library
            .path()
            .join("notes/imports/Frontmatter Title.md")
            .is_file());
        // A source without frontmatter gets the legacy wrapper.
        let raw = std::fs::read_to_string(
            library.path().join("notes/imports/Second Title.md"),
        )
        .unwrap();
        assert!(raw.contains("source: import"));
        assert!(raw.contains("original: second.md"));
    }
}
