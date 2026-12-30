use crate::utils::{
    datetime::{frontmatter_record_datetime_raw, record_timestamp_for_markdown},
    frontmatter::scalar_value as frontmatter_value,
    title::extract_display_title,
};
use anyhow::Result;
use fs4::fs_std::FileExt;
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::OpenOptions;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const INDEX_SCHEMA_VERSION: &str = "3";
const INDEX_BUSY_TIMEOUT: Duration = Duration::from_secs(30);

pub struct SearchResult {
    pub source_type: String, // "conversation" or "note"
    pub title: String,
    pub file_path: String,
    pub snippet: String,
    pub date: String,
}

#[allow(dead_code)]
pub struct DocumentListItem {
    pub file_path: String,
    pub activity_ts: i64,
}

#[allow(dead_code)]
pub struct DocumentListPage {
    pub items: Vec<DocumentListItem>,
    pub total: usize,
}

#[allow(dead_code)]
pub struct RecentDocumentItem {
    pub title: String,
    pub file_path: String,
    pub activity_at: String,
    pub activity_ts: i64,
}

#[allow(dead_code)]
pub struct DashboardStats {
    pub conversation_count: usize,
    pub note_manual_count: usize,
    pub note_scratch_count: usize,
    pub clip_count: usize,
    pub plan_count: usize,
    pub indexed_file_count: usize,
    pub total_size_bytes: u64,
}

struct DocumentIndexRecord<'a> {
    file_path: &'a str,
    source_type: &'a str,
    title: &'a str,
    content: &'a str,
    date: &'a str,
    activity_at: &'a str,
    activity_ts: i64,
    file_mtime_ms: i64,
    file_size: u64,
}

pub struct Stats {
    pub conversation_count: u32,
    pub note_manual_count: u32,
    pub note_scratch_count: u32,
}

pub fn open_or_create(db_path: &Path) -> Result<Connection> {
    let _guard = db_path
        .parent()
        .and_then(|parent| parent.parent())
        .map(acquire_index_write_lock)
        .transpose()?;
    open_or_create_unlocked(db_path)
}

/// Open an existing index for read-only queries without taking the write lock
/// or running schema initialization. Used by desktop read paths after the
/// single-writer index worker has created the database.
pub fn open_existing(db_path: &Path) -> Result<Connection> {
    if !db_path.exists() {
        anyhow::bail!("Index database does not exist: {}", db_path.display());
    }
    let conn = Connection::open(db_path)?;
    conn.busy_timeout(INDEX_BUSY_TIMEOUT)?;
    conn.execute_batch("PRAGMA query_only = ON; PRAGMA temp_store = MEMORY;")?;
    Ok(conn)
}

fn open_or_create_unlocked(db_path: &Path) -> Result<Connection> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let conn = Connection::open(db_path)?;
    conn.busy_timeout(INDEX_BUSY_TIMEOUT)?;
    configure_connection(&conn)?;
    init_schema(&conn)?;
    Ok(conn)
}

fn configure_connection(conn: &Connection) -> Result<()> {
    let _: String = conn.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
    conn.execute_batch(
        "
        PRAGMA synchronous = NORMAL;
        PRAGMA temp_store = MEMORY;
        ",
    )?;
    Ok(())
}

struct IndexWriteLockGuard {
    file: std::fs::File,
}

impl Drop for IndexWriteLockGuard {
    fn drop(&mut self) {
        let _ = self.file.unlock();
    }
}

pub fn index_db_path(sync_dir: &Path) -> PathBuf {
    crate::storage::files::metadata_dir(sync_dir).join("index.db")
}

fn index_lock_path(sync_dir: &Path) -> PathBuf {
    crate::storage::files::metadata_dir(sync_dir).join("index.lock")
}

fn acquire_index_file_lock(lock_path: PathBuf) -> Result<IndexWriteLockGuard> {
    const LOCK_TIMEOUT: Duration = Duration::from_secs(15);
    const LOCK_RETRY: Duration = Duration::from_millis(25);
    if let Some(dir) = lock_path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&lock_path)?;
    let started = std::time::Instant::now();
    loop {
        if file.try_lock_exclusive()? {
            return Ok(IndexWriteLockGuard { file });
        }
        if started.elapsed() >= LOCK_TIMEOUT {
            return Err(anyhow::anyhow!(
                "Timed out waiting for index write lock {}",
                lock_path.display()
            ));
        }
        std::thread::sleep(LOCK_RETRY);
    }
}

fn acquire_index_write_lock(sync_dir: &Path) -> Result<IndexWriteLockGuard> {
    acquire_index_file_lock(index_lock_path(sync_dir))
}

fn with_index_write_lock<T>(sync_dir: &Path, f: impl FnOnce() -> Result<T>) -> Result<T> {
    let _guard = acquire_index_write_lock(sync_dir)?;
    f()
}

pub fn rebuild_index(sync_dir: &Path) -> Result<u32> {
    with_index_write_lock(sync_dir, || {
        let db_path = index_db_path(sync_dir);
        if db_path.exists() {
            std::fs::remove_file(&db_path)?;
        }
        let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
        let _ = std::fs::remove_file(db_path.with_extension("db-shm"));
        let conn = open_or_create_unlocked(&db_path)?;
        with_immediate_transaction(&conn, || build_index_unlocked(&conn, sync_dir))
    })
}

fn with_immediate_transaction<T>(conn: &Connection, f: impl FnOnce() -> Result<T>) -> Result<T> {
    conn.execute_batch("BEGIN IMMEDIATE")?;
    match f() {
        Ok(value) => {
            conn.execute_batch("COMMIT")?;
            Ok(value)
        }
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(err)
        }
    }
}

fn init_schema(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS documents (
            id          TEXT PRIMARY KEY,
            file_path   TEXT NOT NULL UNIQUE,
            source_type TEXT NOT NULL,
            title       TEXT NOT NULL,
            created_at  TEXT NOT NULL,
            activity_at TEXT NOT NULL DEFAULT '',
            activity_ts INTEGER NOT NULL DEFAULT 0,
            file_mtime_ms INTEGER NOT NULL DEFAULT 0,
            file_size INTEGER NOT NULL DEFAULT 0,
            content_hash TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_docs_type ON documents(source_type);
        CREATE INDEX IF NOT EXISTS idx_docs_created ON documents(created_at);
        CREATE INDEX IF NOT EXISTS idx_docs_file_path ON documents(file_path);

        CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
            doc_id,
            title,
            content,
            tokenize='unicode61'
        );

        CREATE TABLE IF NOT EXISTS metadata (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        ",
    )?;
    let added_activity_at = ensure_column(
        conn,
        "documents",
        "activity_at",
        "ALTER TABLE documents ADD COLUMN activity_at TEXT NOT NULL DEFAULT ''",
    )?;
    let added_activity_ts = ensure_column(
        conn,
        "documents",
        "activity_ts",
        "ALTER TABLE documents ADD COLUMN activity_ts INTEGER NOT NULL DEFAULT 0",
    )?;
    let added_file_mtime_ms = ensure_column(
        conn,
        "documents",
        "file_mtime_ms",
        "ALTER TABLE documents ADD COLUMN file_mtime_ms INTEGER NOT NULL DEFAULT 0",
    )?;
    let added_file_size = ensure_column(
        conn,
        "documents",
        "file_size",
        "ALTER TABLE documents ADD COLUMN file_size INTEGER NOT NULL DEFAULT 0",
    )?;
    if added_activity_at || added_activity_ts || added_file_mtime_ms || added_file_size {
        conn.execute("DELETE FROM metadata WHERE key = 'last_index_time'", [])?;
    }
    let known_index_version: Option<String> = conn
        .query_row(
            "SELECT value FROM metadata WHERE key = 'index_schema_version'",
            [],
            |row| row.get(0),
        )
        .ok();
    if known_index_version.as_deref() != Some(INDEX_SCHEMA_VERSION) {
        conn.execute("DELETE FROM metadata WHERE key = 'last_index_time'", [])?;
    }
    conn.execute_batch(
        "
        CREATE INDEX IF NOT EXISTS idx_docs_activity ON documents(activity_ts);
        ",
    )?;
    Ok(())
}

fn ensure_column(conn: &Connection, table: &str, column: &str, alter_sql: &str) -> Result<bool> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({})", table))?;
    let columns = stmt.query_map([], |row| row.get::<_, String>(1))?;
    for name in columns {
        if name? == column {
            return Ok(false);
        }
    }
    conn.execute(alter_sql, [])?;
    Ok(true)
}

fn content_hash(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    format!("{:x}", hasher.finalize())
}

fn system_time_millis(time: SystemTime) -> i64 {
    time.duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn file_metadata_snapshot(path: &Path) -> (SystemTime, i64, u64) {
    let meta = path.metadata().ok();
    let modified_time = meta
        .as_ref()
        .and_then(|m| m.modified().ok())
        .unwrap_or(std::time::UNIX_EPOCH);
    let file_mtime_ms = system_time_millis(modified_time);
    let file_size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
    (modified_time, file_mtime_ms, file_size)
}

/// Extract tags from frontmatter (supports "tags: a, b, c" and "tags: [a, b, c]")
#[allow(dead_code)]
fn frontmatter_tags(content: &str) -> String {
    frontmatter_value(content, "tags")
        .map(|value| {
            value
                .trim_start_matches('[')
                .trim_end_matches(']')
                .to_string()
        })
        .unwrap_or_default()
}

/// Index a single file into the database
#[allow(dead_code)]
pub fn index_file(
    conn: &Connection,
    file_path: &str,
    source_type: &str,
    title: &str,
    content: &str,
    date: &str,
) -> Result<()> {
    index_file_with_activity(
        conn,
        DocumentIndexRecord {
            file_path,
            source_type,
            title,
            content,
            date,
            activity_at: date,
            activity_ts: 0,
            file_mtime_ms: 0,
            file_size: 0,
        },
    )
}

fn index_file_with_activity(conn: &Connection, record: DocumentIndexRecord<'_>) -> Result<()> {
    let hash = content_hash(record.content);
    let id = content_hash(record.file_path);

    // Check if already indexed with same hash
    let existing: Option<(String, String, i64, i64, u64)> = conn
        .query_row(
            "SELECT content_hash, activity_at, activity_ts, file_mtime_ms, file_size FROM documents WHERE id = ?1",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
        )
        .ok();

    if existing.as_ref().is_some_and(
        |(
            existing_hash,
            existing_activity_at,
            existing_activity_ts,
            existing_file_mtime_ms,
            existing_file_size,
        )| {
            existing_hash == &hash
                && existing_activity_at == record.activity_at
                && *existing_activity_ts == record.activity_ts
                && *existing_file_mtime_ms == record.file_mtime_ms
                && *existing_file_size == record.file_size
        },
    ) {
        return Ok(()); // No change
    }

    // Upsert document
    conn.execute(
        "INSERT OR REPLACE INTO documents (id, file_path, source_type, title, created_at, activity_at, activity_ts, file_mtime_ms, file_size, content_hash) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            id,
            record.file_path,
            record.source_type,
            record.title,
            record.date,
            record.activity_at,
            record.activity_ts,
            record.file_mtime_ms,
            record.file_size,
            hash
        ],
    )?;

    // Update FTS index
    conn.execute("DELETE FROM search_index WHERE doc_id = ?1", params![id])?;
    conn.execute(
        "INSERT INTO search_index (doc_id, title, content) VALUES (?1, ?2, ?3)",
        params![id, record.title, record.content],
    )?;

    Ok(())
}

fn skip_index_path(path: &Path) -> bool {
    let s = path.to_string_lossy();
    s.contains("/.git/")
        || s.contains("/.metadata/")
        || s.contains("\\.git\\")
        || s.contains("\\.metadata\\")
}

/// Subdirectory (relative to sync root) and FTS `source_type` for each tree.
const INDEX_ROOTS: &[(&str, &str)] = &[
    ("conversations", "conversation"),
    // Legacy daily notes remain searchable, but GitMemo no longer exposes
    // daily journals as a first-class write surface.
    ("notes/daily", "note"),
    ("notes/manual", "note"),
    ("notes/scratch", "note"),
    ("notes/imports", "note"),
    ("clips", "clip"),
    ("plans", "plan"),
    ("claude-config", "config"),
    ("cursor-config", "config"),
    ("imports", "import"),
];

fn build_index_unlocked(conn: &Connection, sync_dir: &Path) -> Result<u32> {
    let mut count = 0u32;
    let mut seen_paths = HashSet::new();

    for &(subdir, source_type) in INDEX_ROOTS {
        let dir = sync_dir.join(subdir);
        if !dir.exists() {
            continue;
        }

        for entry in walkdir::WalkDir::new(&dir)
            .into_iter()
            .filter_map(|e| e.ok())
            .filter(|e| e.path().extension().is_some_and(|ext| ext == "md"))
            .filter(|e| !skip_index_path(e.path()))
        {
            let path = entry.path();
            let content = std::fs::read_to_string(path)?;
            let (modified_time, file_mtime_ms, file_size) = file_metadata_snapshot(path);
            let (activity_at, activity_ts) = record_timestamp_for_markdown(&content, modified_time);

            let rel_path = path
                .strip_prefix(sync_dir)
                .unwrap_or(path)
                .to_string_lossy()
                .replace('\\', "/");
            let title = extract_title(path, &rel_path, &content);
            let date = extract_record_date(path, &content);
            seen_paths.insert(rel_path.clone());

            index_file_with_activity(
                conn,
                DocumentIndexRecord {
                    file_path: &rel_path,
                    source_type,
                    title: &title,
                    content: &content,
                    date: &date,
                    activity_at: &activity_at,
                    activity_ts,
                    file_mtime_ms,
                    file_size,
                },
            )?;
            count += 1;
        }
    }

    let stale_docs: Vec<(String, String)> = {
        let mut stmt = conn.prepare("SELECT id, file_path FROM documents")?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.filter_map(|row| row.ok())
            .filter(|(_, file_path)| !seen_paths.contains(file_path))
            .collect()
    };

    for (id, _) in stale_docs {
        conn.execute("DELETE FROM documents WHERE id = ?1", params![id])?;
        conn.execute("DELETE FROM search_index WHERE doc_id = ?1", params![id])?;
    }

    set_last_index_time(conn)?;
    Ok(count)
}

/// Build index from markdown files under known GitMemo subtrees (full-text search + MCP).
pub fn build_index(conn: &Connection, sync_dir: &Path) -> Result<u32> {
    with_index_write_lock(sync_dir, || {
        with_immediate_transaction(conn, || build_index_unlocked(conn, sync_dir))
    })
}

fn get_last_index_time(conn: &Connection) -> Option<std::time::SystemTime> {
    conn.query_row(
        "SELECT value FROM metadata WHERE key = 'last_index_time'",
        [],
        |row| {
            let s: String = row.get(0)?;
            let epoch_secs: u64 = s.parse().unwrap_or(0);
            Ok(std::time::UNIX_EPOCH + std::time::Duration::from_secs(epoch_secs))
        },
    )
    .ok()
}

#[allow(dead_code)]
pub fn index_is_ready(conn: &Connection) -> Result<bool> {
    let exists: u32 = conn.query_row(
        "SELECT COUNT(*) FROM metadata WHERE key = 'last_index_time'",
        [],
        |row| row.get(0),
    )?;
    Ok(exists > 0)
}

fn set_last_index_time(conn: &Connection) -> Result<()> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs();
    conn.execute(
        "INSERT OR REPLACE INTO metadata (key, value) VALUES ('index_schema_version', ?1)",
        params![INDEX_SCHEMA_VERSION],
    )?;
    conn.execute(
        "INSERT OR REPLACE INTO metadata (key, value) VALUES ('last_index_time', ?1)",
        params![now.to_string()],
    )?;
    Ok(())
}

/// Incremental index: only rebuild if any .md file is newer than the last index time.
pub fn build_index_if_needed(conn: &Connection, sync_dir: &Path) -> Result<u32> {
    let last_index = get_last_index_time(conn);

    let needs_rebuild = match last_index {
        None => true,
        Some(last_time) => INDEX_ROOTS.iter().any(|&(subdir, _)| {
            let dir = sync_dir.join(subdir);
            if !dir.exists() {
                return false;
            }
            walkdir::WalkDir::new(&dir)
                .into_iter()
                .filter_map(|e| e.ok())
                .filter(|e| e.path().extension().is_some_and(|ext| ext == "md"))
                .filter(|e| !skip_index_path(e.path()))
                .any(|e| {
                    e.metadata()
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .is_some_and(|mtime| mtime > last_time)
                })
        }),
    };

    if needs_rebuild {
        let count = build_index(conn, sync_dir)?;
        Ok(count)
    } else {
        Ok(0)
    }
}

#[allow(dead_code)]
fn source_type_for_folder(folder: &str) -> Option<&'static str> {
    if folder.starts_with("conversations") {
        Some("conversation")
    } else if folder.starts_with("clips") {
        Some("clip")
    } else if folder.starts_with("plans") {
        Some("plan")
    } else if folder.starts_with("claude-config") || folder.starts_with("cursor-config") {
        Some("config")
    } else if folder.starts_with("imports") {
        Some("import")
    } else if folder.starts_with("notes") {
        Some("note")
    } else {
        None
    }
}

#[allow(dead_code)]
fn source_type_for_rel_path(rel_path: &str) -> Option<&'static str> {
    if rel_path.starts_with("conversations/") {
        Some("conversation")
    } else if rel_path.starts_with("clips/") {
        Some("clip")
    } else if rel_path.starts_with("plans/") {
        Some("plan")
    } else if rel_path.starts_with("claude-config/") || rel_path.starts_with("cursor-config/") {
        Some("config")
    } else if rel_path.starts_with("imports/") {
        Some("import")
    } else if rel_path.starts_with("notes/") {
        Some("note")
    } else {
        None
    }
}

fn extract_title(path: &Path, rel_path: &str, content: &str) -> String {
    extract_display_title(path, rel_path, content)
}

fn extract_record_date(path: &Path, content: &str) -> String {
    frontmatter_record_datetime_raw(content).unwrap_or_else(|| {
        path.file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .chars()
            .take(10)
            .collect()
    })
}

#[allow(dead_code)]
fn is_indexed_markdown(path: &Path) -> bool {
    path.extension().and_then(|ext| ext.to_str()) == Some("md") && !skip_index_path(path)
}

fn collect_markdown_snapshots(
    sync_dir: &Path,
    folder: &str,
) -> Result<Vec<(String, PathBuf, i64, u64)>> {
    let target = sync_dir.join(folder);
    if !target.exists() {
        return Ok(Vec::new());
    }

    let mut files = Vec::new();
    for entry in walkdir::WalkDir::new(&target)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .filter(|e| is_indexed_markdown(e.path()))
    {
        let path = entry.path().to_path_buf();
        let rel_path = path
            .strip_prefix(sync_dir)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        let (_, file_mtime_ms, file_size) = file_metadata_snapshot(&path);
        files.push((rel_path, path, file_mtime_ms, file_size));
    }
    Ok(files)
}

fn sync_index_folder_unlocked(conn: &Connection, sync_dir: &Path, folder: &str) -> Result<()> {
    let index_was_ready = get_last_index_time(conn).is_some();
    let mut changed = false;
    let files = collect_markdown_snapshots(sync_dir, folder)?;
    let source_type = source_type_for_folder(folder);
    let folder_prefix = format!("{}/%", folder.trim_matches('/'));

    let existing_rows: Vec<(String, i64, u64)> = if let Some(source_type) = source_type {
        let mut stmt = conn.prepare(
            "SELECT file_path, file_mtime_ms, file_size
             FROM documents
             WHERE file_path LIKE ?1 AND source_type = ?2",
        )?;
        let rows = stmt.query_map(params![folder_prefix, source_type], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?;
        rows.filter_map(|r| r.ok()).collect()
    } else {
        let mut stmt = conn.prepare(
            "SELECT file_path, file_mtime_ms, file_size
             FROM documents
             WHERE file_path LIKE ?1",
        )?;
        let rows = stmt.query_map(params![folder_prefix], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?;
        rows.filter_map(|r| r.ok()).collect()
    };

    let existing: std::collections::HashMap<String, (i64, u64)> = existing_rows
        .into_iter()
        .map(|(path, mtime, size)| (path, (mtime, size)))
        .collect();
    let seen: HashSet<String> = files
        .iter()
        .map(|(rel_path, _, _, _)| rel_path.clone())
        .collect();

    for (rel_path, path, file_mtime_ms, file_size) in files {
        if existing
            .get(&rel_path)
            .is_some_and(|(known_mtime, known_size)| {
                *known_mtime == file_mtime_ms && *known_size == file_size
            })
        {
            continue;
        }
        let content = std::fs::read_to_string(&path)?;
        let modified_time = path
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .unwrap_or(std::time::UNIX_EPOCH);
        let Some(source_type) = source_type_for_rel_path(&rel_path) else {
            continue;
        };
        let (activity_at, activity_ts) = record_timestamp_for_markdown(&content, modified_time);
        let title = extract_title(&path, &rel_path, &content);
        let date = extract_record_date(&path, &content);
        index_file_with_activity(
            conn,
            DocumentIndexRecord {
                file_path: &rel_path,
                source_type,
                title: &title,
                content: &content,
                date: &date,
                activity_at: &activity_at,
                activity_ts,
                file_mtime_ms,
                file_size,
            },
        )?;
        changed = true;
    }

    for rel_path in existing.keys() {
        if !seen.contains(rel_path) && remove_relative_file_unlocked(conn, rel_path)? {
            changed = true;
        }
    }

    if changed && index_was_ready {
        set_last_index_time(conn)?;
    }

    Ok(())
}

#[allow(dead_code)]
pub fn sync_index_folder(conn: &Connection, sync_dir: &Path, folder: &str) -> Result<()> {
    with_index_write_lock(sync_dir, || {
        with_immediate_transaction(conn, || sync_index_folder_unlocked(conn, sync_dir, folder))
    })
}

fn index_relative_file_unlocked(
    conn: &Connection,
    sync_dir: &Path,
    rel_path: &str,
) -> Result<bool> {
    let index_was_ready = get_last_index_time(conn).is_some();
    let Some(source_type) = source_type_for_rel_path(rel_path) else {
        return Ok(false);
    };
    let full_path = sync_dir.join(rel_path);
    if full_path.extension().and_then(|ext| ext.to_str()) != Some("md") {
        return Ok(false);
    }
    if !full_path.is_file() || skip_index_path(&full_path) {
        return Ok(false);
    }

    let content = std::fs::read_to_string(&full_path)?;
    let (modified_time, file_mtime_ms, file_size) = file_metadata_snapshot(&full_path);
    let (activity_at, activity_ts) = record_timestamp_for_markdown(&content, modified_time);
    let title = extract_title(&full_path, rel_path, &content);
    let date = extract_record_date(&full_path, &content);

    index_file_with_activity(
        conn,
        DocumentIndexRecord {
            file_path: rel_path,
            source_type,
            title: &title,
            content: &content,
            date: &date,
            activity_at: &activity_at,
            activity_ts,
            file_mtime_ms,
            file_size,
        },
    )?;
    if index_was_ready {
        set_last_index_time(conn)?;
    }
    Ok(true)
}

#[allow(dead_code)]
pub fn index_relative_file(conn: &Connection, sync_dir: &Path, rel_path: &str) -> Result<bool> {
    with_index_write_lock(sync_dir, || {
        with_immediate_transaction(conn, || {
            index_relative_file_unlocked(conn, sync_dir, rel_path)
        })
    })
}

fn remove_relative_file_unlocked(conn: &Connection, rel_path: &str) -> Result<bool> {
    let index_was_ready = get_last_index_time(conn).is_some();
    let id = content_hash(rel_path);
    let changed = conn.execute("DELETE FROM documents WHERE id = ?1", params![id.clone()])? > 0;
    conn.execute("DELETE FROM search_index WHERE doc_id = ?1", params![id])?;
    if changed && index_was_ready {
        set_last_index_time(conn)?;
    }
    Ok(changed)
}

#[allow(dead_code)]
pub fn remove_relative_file(conn: &Connection, sync_dir: &Path, rel_path: &str) -> Result<bool> {
    with_index_write_lock(sync_dir, || {
        with_immediate_transaction(conn, || remove_relative_file_unlocked(conn, rel_path))
    })
}

#[allow(dead_code)]
/// 统计 activity_ts 不早于 cutoff（毫秒）的条目数，用于仪表盘「本周新增」。
pub fn count_documents_active_since(conn: &Connection, cutoff_ms: i64) -> Result<usize> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM documents WHERE activity_ts >= ?1",
        params![cutoff_ms],
        |row| row.get(0),
    )?;
    Ok(count as usize)
}

/// 最近一次活动时间戳（毫秒），没有条目时为 0。
pub fn latest_activity_ts(conn: &Connection) -> Result<i64> {
    let ts: i64 = conn.query_row(
        "SELECT COALESCE(MAX(activity_ts), 0) FROM documents",
        [],
        |row| row.get(0),
    )?;
    Ok(ts)
}

pub fn list_documents_page(
    conn: &Connection,
    folder: &str,
    offset: usize,
    limit: usize,
) -> Result<DocumentListPage> {
    list_documents_page_with_clip_kind(conn, folder, offset, limit, None)
}

/// Like [`list_documents_page`], but can filter clip documents by kind using the
/// established filename convention: clipboard-image companions end in
/// `-screenshot.md`, text clips do not. This lets filtered clipboard pages stay
/// O(page size) instead of reading every clip file's head on each request.
pub fn list_documents_page_with_clip_kind(
    conn: &Connection,
    folder: &str,
    offset: usize,
    limit: usize,
    clip_kind: Option<&str>,
) -> Result<DocumentListPage> {
    let folder_trimmed = folder.trim_matches('/');
    let folder_prefix = format!("{}/%", folder_trimmed);
    let source_type = source_type_for_folder(folder);
    let clip_condition = if folder_trimmed == "clips" {
        match clip_kind {
            Some("image") => " AND file_path LIKE '%-screenshot.md'",
            Some("text") => " AND file_path NOT LIKE '%-screenshot.md'",
            _ => "",
        }
    } else {
        ""
    };

    let total_sql = if source_type.is_some() {
        format!(
            "SELECT COUNT(*) FROM documents WHERE file_path LIKE ?1 AND source_type = ?2{}",
            clip_condition
        )
    } else {
        format!(
            "SELECT COUNT(*) FROM documents WHERE file_path LIKE ?1{}",
            clip_condition
        )
    };
    let total: usize = if let Some(source_type) = source_type {
        conn.query_row(&total_sql, params![folder_prefix, source_type], |row| {
            row.get(0)
        })?
    } else {
        conn.query_row(&total_sql, params![folder_prefix], |row| row.get(0))?
    };
    let offset = offset.min(total);

    let list_sql = if source_type.is_some() {
        format!(
            "SELECT file_path, activity_ts
             FROM documents
             WHERE file_path LIKE ?1 AND source_type = ?2{}
             ORDER BY activity_ts DESC, file_path ASC
             LIMIT ?3 OFFSET ?4",
            clip_condition
        )
    } else {
        format!(
            "SELECT file_path, activity_ts
             FROM documents
             WHERE file_path LIKE ?1{}
             ORDER BY activity_ts DESC, file_path ASC
             LIMIT ?2 OFFSET ?3",
            clip_condition
        )
    };

    let items = if let Some(source_type) = source_type {
        let mut stmt = conn.prepare(&list_sql)?;
        let rows = stmt.query_map(params![folder_prefix, source_type, limit, offset], |row| {
            Ok(DocumentListItem {
                file_path: row.get(0)?,
                activity_ts: row.get(1)?,
            })
        })?;
        rows.filter_map(|r| r.ok()).collect()
    } else {
        let mut stmt = conn.prepare(&list_sql)?;
        let rows = stmt.query_map(params![folder_prefix, limit, offset], |row| {
            Ok(DocumentListItem {
                file_path: row.get(0)?,
                activity_ts: row.get(1)?,
            })
        })?;
        rows.filter_map(|r| r.ok()).collect()
    };

    Ok(DocumentListPage { items, total })
}

/// Recent non-screenshot clip markdown paths, newest activity first.
pub fn recent_clip_paths(conn: &Connection, limit: usize) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT file_path
         FROM documents
         WHERE source_type = 'clip'
           AND file_path LIKE 'clips/%'
           AND file_path NOT LIKE '%-screenshot.md'
         ORDER BY activity_ts DESC, file_path ASC
         LIMIT ?1",
    )?;
    let rows = stmt.query_map(params![limit], |row| row.get::<_, String>(0))?;
    Ok(rows.filter_map(|row| row.ok()).collect())
}

/// Count indexed documents under one top-level folder.
pub fn count_documents_in_folder(conn: &Connection, folder: &str) -> Result<usize> {
    let folder_prefix = format!("{}/%", folder.trim_matches('/'));
    let total: usize = conn.query_row(
        "SELECT COUNT(*) FROM documents WHERE file_path LIKE ?1",
        params![folder_prefix],
        |row| row.get(0),
    )?;
    Ok(total)
}

#[allow(dead_code)]
pub fn list_recent_documents(conn: &Connection, limit: usize) -> Result<Vec<RecentDocumentItem>> {
    let mut stmt = conn.prepare(
        "SELECT title, file_path, activity_at, activity_ts
         FROM documents
         WHERE file_path LIKE 'conversations/%'
            OR file_path LIKE 'notes/scratch/%'
            OR file_path LIKE 'notes/manual/%'
            OR file_path LIKE 'clips/%'
            OR file_path LIKE 'plans/%'
         ORDER BY activity_ts DESC, file_path ASC
         LIMIT ?1",
    )?;

    let rows = stmt.query_map(params![limit], |row| {
        Ok(RecentDocumentItem {
            title: row.get(0)?,
            file_path: row.get(1)?,
            activity_at: row.get(2)?,
            activity_ts: row.get(3)?,
        })
    })?;

    Ok(rows.filter_map(|row| row.ok()).collect())
}

#[allow(dead_code)]
pub fn get_dashboard_stats(conn: &Connection) -> Result<DashboardStats> {
    conn.query_row(
        "SELECT
             SUM(CASE WHEN file_path LIKE 'conversations/%' THEN 1 ELSE 0 END),
             SUM(CASE WHEN file_path LIKE 'notes/manual/%' THEN 1 ELSE 0 END),
             SUM(CASE WHEN file_path LIKE 'notes/scratch/%' THEN 1 ELSE 0 END),
             SUM(CASE WHEN file_path LIKE 'clips/%' THEN 1 ELSE 0 END),
             SUM(CASE WHEN file_path LIKE 'plans/%' THEN 1 ELSE 0 END),
             SUM(CASE
                 WHEN file_path LIKE 'conversations/%'
                   OR file_path LIKE 'notes/manual/%'
                   OR file_path LIKE 'notes/scratch/%'
                   OR file_path LIKE 'clips/%'
                   OR file_path LIKE 'plans/%'
                 THEN 1 ELSE 0
             END),
             SUM(CASE
                 WHEN file_path LIKE 'conversations/%'
                   OR file_path LIKE 'notes/manual/%'
                   OR file_path LIKE 'notes/scratch/%'
                   OR file_path LIKE 'clips/%'
                   OR file_path LIKE 'plans/%'
                 THEN file_size ELSE 0
             END)
         FROM documents",
        [],
        |row| {
            Ok(DashboardStats {
                conversation_count: row.get::<_, Option<usize>>(0)?.unwrap_or(0),
                note_manual_count: row.get::<_, Option<usize>>(1)?.unwrap_or(0),
                note_scratch_count: row.get::<_, Option<usize>>(2)?.unwrap_or(0),
                clip_count: row.get::<_, Option<usize>>(3)?.unwrap_or(0),
                plan_count: row.get::<_, Option<usize>>(4)?.unwrap_or(0),
                indexed_file_count: row.get::<_, Option<usize>>(5)?.unwrap_or(0),
                total_size_bytes: row.get::<_, Option<u64>>(6)?.unwrap_or(0),
            })
        },
    )
    .map_err(Into::into)
}

/// Full-text search
pub fn search(
    conn: &Connection,
    query: &str,
    type_filter: &str,
    limit: usize,
) -> Result<Vec<SearchResult>> {
    let sql = "SELECT d.source_type, d.title, d.file_path, snippet(search_index, 2, '**', '**', '...', 20) as snip, d.activity_at
         FROM search_index si
         JOIN documents d ON d.id = si.doc_id
         WHERE search_index MATCH ?1 AND (?3 = 'all' OR d.source_type = ?3)
         ORDER BY d.activity_ts DESC, d.file_path ASC
         LIMIT ?2";

    let mut stmt = conn.prepare(sql)?;
    let results = stmt
        .query_map(params![query, limit, type_filter], |row| {
            Ok(SearchResult {
                source_type: row.get(0)?,
                title: row.get(1)?,
                file_path: row.get(2)?,
                snippet: row.get(3)?,
                date: row.get(4)?,
            })
        })?
        .filter_map(|r| r.ok())
        .collect();

    Ok(results)
}

/// LIKE-based search fallback for CJK and other languages where FTS5 unicode61 tokenizer fails.
#[allow(dead_code)]
pub fn search_like(
    conn: &Connection,
    query: &str,
    type_filter: &str,
    limit: usize,
) -> Result<Vec<SearchResult>> {
    let pattern = format!("%{}%", query);

    let sql = "SELECT d.source_type, d.title, d.file_path, si.content, d.activity_at
         FROM search_index si
         JOIN documents d ON d.id = si.doc_id
         WHERE (si.title LIKE ?1 OR si.content LIKE ?1) AND (?3 = 'all' OR d.source_type = ?3)
         ORDER BY d.activity_ts DESC, d.file_path ASC
         LIMIT ?2";

    let mut stmt = conn.prepare(sql)?;
    let results = stmt
        .query_map(params![pattern, limit, type_filter], |row| {
            let content: String = row.get(3)?;
            // Extract a snippet around the match
            let snippet = extract_snippet(&content, query, 60);
            Ok(SearchResult {
                source_type: row.get(0)?,
                title: row.get(1)?,
                file_path: row.get(2)?,
                snippet,
                date: row.get(4)?,
            })
        })?
        .filter_map(|r| r.ok())
        .collect();

    Ok(results)
}

/// Smart search: try FTS5 first, fall back to LIKE for CJK queries.
#[allow(dead_code)]
pub fn search_smart(
    conn: &Connection,
    query: &str,
    type_filter: &str,
    limit: usize,
) -> Result<Vec<SearchResult>> {
    let mut by_path = HashMap::new();
    for result in search(conn, query, type_filter, limit)? {
        by_path.insert(result.file_path.clone(), result);
    }
    for result in search_like(conn, query, type_filter, limit).unwrap_or_default() {
        by_path.entry(result.file_path.clone()).or_insert(result);
    }

    let mut results: Vec<_> = by_path.into_values().collect();
    results.sort_by(|a, b| {
        b.date
            .cmp(&a.date)
            .then_with(|| a.file_path.cmp(&b.file_path))
    });
    results.truncate(limit);
    Ok(results)
}

/// Extract a short snippet around the first occurrence of `needle` in `haystack`.
#[allow(dead_code)]
fn extract_snippet(haystack: &str, needle: &str, context_chars: usize) -> String {
    let flat: String = haystack
        .chars()
        .map(|c| if c == '\n' || c == '\r' { ' ' } else { c })
        .collect();
    let chars: Vec<char> = flat.chars().collect();
    if let Some(char_pos) = flat.find(needle).and_then(|byte_pos| {
        // Convert byte position to char position
        flat[..byte_pos].chars().count().into()
    }) {
        let needle_char_len = needle.chars().count();
        let start = char_pos.saturating_sub(context_chars);
        let end = (char_pos + needle_char_len + context_chars).min(chars.len());
        let snippet_chars: String = chars[start..end].iter().collect();
        let mut snippet = String::new();
        if start > 0 {
            snippet.push_str("...");
        }
        snippet.push_str(snippet_chars.trim());
        if end < chars.len() {
            snippet.push_str("...");
        }
        snippet
    } else {
        let preview: String = chars.iter().take(120).collect();
        if chars.len() > 120 {
            format!("{}...", preview.trim())
        } else {
            preview.trim().to_string()
        }
    }
}

/// List recent documents
pub fn recent(conn: &Connection, limit: usize, days: u32) -> Result<Vec<SearchResult>> {
    let cutoff = chrono::Local::now() - chrono::Duration::days(days as i64);
    let cutoff_str = cutoff.format("%Y-%m-%d").to_string();

    let mut stmt = conn.prepare(
        "SELECT source_type, title, file_path, '', created_at
         FROM documents
         WHERE source_type = 'conversation' AND created_at >= ?1
         ORDER BY created_at DESC
         LIMIT ?2",
    )?;

    let results = stmt
        .query_map(params![cutoff_str, limit], |row| {
            Ok(SearchResult {
                source_type: row.get(0)?,
                title: row.get(1)?,
                file_path: row.get(2)?,
                snippet: row.get(3)?,
                date: row.get(4)?,
            })
        })?
        .filter_map(|r| r.ok())
        .collect();

    Ok(results)
}

/// Get stats
pub fn get_stats(conn: &Connection) -> Result<Stats> {
    let conversation_count: u32 = conn.query_row(
        "SELECT COUNT(*) FROM documents WHERE source_type = 'conversation'",
        [],
        |row| row.get(0),
    )?;

    let note_manual_count: u32 = conn.query_row(
        "SELECT COUNT(*) FROM documents WHERE file_path LIKE 'notes/manual/%'",
        [],
        |row| row.get(0),
    )?;

    let note_scratch_count: u32 = conn.query_row(
        "SELECT COUNT(*) FROM documents WHERE file_path LIKE 'notes/scratch/%'",
        [],
        |row| row.get(0),
    )?;

    Ok(Stats {
        conversation_count,
        note_manual_count,
        note_scratch_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::datetime::frontmatter_record_datetime_raw;

    fn in_memory_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        conn
    }

    #[test]
    fn test_content_hash_deterministic() {
        let h1 = content_hash("hello world");
        let h2 = content_hash("hello world");
        assert_eq!(h1, h2);
        assert_ne!(h1, content_hash("different"));
    }

    #[test]
    fn test_frontmatter_time_extracts_date() {
        let content = "---\ntitle: Test\ndate: 2025-01-15\n---\n\n# Hello";
        assert_eq!(
            frontmatter_record_datetime_raw(content),
            Some("2025-01-15".to_string())
        );
    }

    #[test]
    fn test_frontmatter_time_updated() {
        let content = "---\nupdated: 2025-03-20 10:00\n---\n\nBody";
        assert_eq!(
            frontmatter_record_datetime_raw(content),
            Some("2025-03-20 10:00".to_string())
        );
    }

    #[test]
    fn test_frontmatter_time_none() {
        assert_eq!(frontmatter_record_datetime_raw("No frontmatter here"), None);
    }

    #[test]
    fn test_extract_title_prefers_frontmatter_title() {
        let content = "---\ntitle: \"Dashboard: quick note\"\n---\n\n# Fallback heading";
        assert_eq!(
            extract_title(
                Path::new("notes/scratch/2026-07-10-002.md"),
                "notes/scratch/2026-07-10-002.md",
                content,
            ),
            "Dashboard: quick note"
        );
    }

    #[test]
    fn test_index_file_and_search() {
        let conn = in_memory_db();
        index_file(
            &conn,
            "conversations/test.md",
            "conversation",
            "Test Title",
            "Some content about Rust",
            "2025-01-15",
        )
        .unwrap();

        let results = search(&conn, "Rust", "all", 10).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].title, "Test Title");
        assert_eq!(results[0].source_type, "conversation");
    }

    #[test]
    fn test_search_type_filter() {
        let conn = in_memory_db();
        index_file(
            &conn,
            "conversations/a.md",
            "conversation",
            "Conv",
            "hello world",
            "2025-01-01",
        )
        .unwrap();
        index_file(
            &conn,
            "notes/scratch/b.md",
            "note",
            "Note",
            "hello world",
            "2025-01-01",
        )
        .unwrap();

        let all = search(&conn, "hello", "all", 10).unwrap();
        assert_eq!(all.len(), 2);

        let convs = search(&conn, "hello", "conversation", 10).unwrap();
        assert_eq!(convs.len(), 1);
        assert_eq!(convs[0].source_type, "conversation");

        let notes = search(&conn, "hello", "note", 10).unwrap();
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].source_type, "note");
    }

    #[test]
    fn test_search_no_results() {
        let conn = in_memory_db();
        let results = search(&conn, "nonexistent", "all", 10).unwrap();
        assert!(results.is_empty());
    }

    #[test]
    fn test_search_orders_and_limits_by_activity_time() {
        let conn = in_memory_db();
        index_file_with_activity(
            &conn,
            DocumentIndexRecord {
                file_path: "notes/scratch/old.md",
                source_type: "note",
                title: "Old",
                content: "needle ordered",
                date: "2026-04-01T09:00:00+08:00",
                activity_at: "2026-04-01T09:00:00+08:00",
                activity_ts: chrono::DateTime::parse_from_rfc3339("2026-04-01T09:00:00+08:00")
                    .unwrap()
                    .timestamp_millis(),
                file_mtime_ms: 0,
                file_size: 0,
            },
        )
        .unwrap();
        index_file_with_activity(
            &conn,
            DocumentIndexRecord {
                file_path: "notes/scratch/new.md",
                source_type: "note",
                title: "New",
                content: "needle ordered",
                date: "2026-05-20T09:00:00+08:00",
                activity_at: "2026-05-20T09:00:00+08:00",
                activity_ts: chrono::DateTime::parse_from_rfc3339("2026-05-20T09:00:00+08:00")
                    .unwrap()
                    .timestamp_millis(),
                file_mtime_ms: 0,
                file_size: 0,
            },
        )
        .unwrap();

        let limited = search(&conn, "needle ordered", "all", 1).unwrap();

        assert_eq!(limited.len(), 1);
        assert_eq!(limited[0].title, "New");
    }

    #[test]
    fn test_search_like_orders_and_limits_by_activity_time() {
        let conn = in_memory_db();
        index_file_with_activity(
            &conn,
            DocumentIndexRecord {
                file_path: "notes/scratch/old-cjk.md",
                source_type: "note",
                title: "旧内容",
                content: "中文排序",
                date: "2026-04-01T09:00:00+08:00",
                activity_at: "2026-04-01T09:00:00+08:00",
                activity_ts: chrono::DateTime::parse_from_rfc3339("2026-04-01T09:00:00+08:00")
                    .unwrap()
                    .timestamp_millis(),
                file_mtime_ms: 0,
                file_size: 0,
            },
        )
        .unwrap();
        index_file_with_activity(
            &conn,
            DocumentIndexRecord {
                file_path: "notes/scratch/new-cjk.md",
                source_type: "note",
                title: "新内容",
                content: "中文排序",
                date: "2026-05-20T09:00:00+08:00",
                activity_at: "2026-05-20T09:00:00+08:00",
                activity_ts: chrono::DateTime::parse_from_rfc3339("2026-05-20T09:00:00+08:00")
                    .unwrap()
                    .timestamp_millis(),
                file_mtime_ms: 0,
                file_size: 0,
            },
        )
        .unwrap();

        let limited = search_like(&conn, "中文", "all", 1).unwrap();

        assert_eq!(limited.len(), 1);
        assert_eq!(limited[0].title, "新内容");
    }

    #[test]
    fn test_search_smart_merges_like_matches_when_fts_has_results() {
        let conn = in_memory_db();
        index_file_with_activity(
            &conn,
            DocumentIndexRecord {
                file_path: "clips/2026-05-20/fts.md",
                source_type: "clip",
                title: "普通密码",
                content: "密码: token",
                date: "2026-05-20T09:00:00+08:00",
                activity_at: "2026-05-20T09:00:00+08:00",
                activity_ts: chrono::DateTime::parse_from_rfc3339("2026-05-20T09:00:00+08:00")
                    .unwrap()
                    .timestamp_millis(),
                file_mtime_ms: 0,
                file_size: 0,
            },
        )
        .unwrap();
        index_file_with_activity(
            &conn,
            DocumentIndexRecord {
                file_path: "clips/2026-05-25/cjk-substring.md",
                source_type: "clip",
                title: "默认密码是",
                content: "默认密码是：cesa-admin",
                date: "2026-05-25T20:39:35+08:00",
                activity_at: "2026-05-25T20:39:35+08:00",
                activity_ts: chrono::DateTime::parse_from_rfc3339("2026-05-25T20:39:35+08:00")
                    .unwrap()
                    .timestamp_millis(),
                file_mtime_ms: 0,
                file_size: 0,
            },
        )
        .unwrap();

        let results = search_smart(&conn, "密码", "all", 10).unwrap();

        assert!(results
            .iter()
            .any(|r| r.file_path == "clips/2026-05-20/fts.md"));
        assert!(results
            .iter()
            .any(|r| r.file_path == "clips/2026-05-25/cjk-substring.md"));
    }

    #[test]
    fn test_get_stats() {
        let conn = in_memory_db();
        index_file(
            &conn,
            "conversations/a.md",
            "conversation",
            "A",
            "content",
            "2025-01-01",
        )
        .unwrap();
        index_file(
            &conn,
            "conversations/b.md",
            "conversation",
            "B",
            "content",
            "2025-01-02",
        )
        .unwrap();
        index_file(
            &conn,
            "notes/daily/c.md",
            "note",
            "C",
            "content",
            "2025-01-03",
        )
        .unwrap();
        index_file(
            &conn,
            "notes/manual/d.md",
            "note",
            "D",
            "content",
            "2025-01-04",
        )
        .unwrap();
        index_file(
            &conn,
            "notes/scratch/e.md",
            "note",
            "E",
            "content",
            "2025-01-05",
        )
        .unwrap();

        let stats = get_stats(&conn).unwrap();
        assert_eq!(stats.conversation_count, 2);
        assert_eq!(stats.note_manual_count, 1);
        assert_eq!(stats.note_scratch_count, 1);
    }

    #[test]
    fn test_index_file_dedup_by_hash() {
        let conn = in_memory_db();
        index_file(
            &conn,
            "test.md",
            "conversation",
            "T",
            "content v1",
            "2025-01-01",
        )
        .unwrap();
        // Same content, same hash - should be a no-op
        index_file(
            &conn,
            "test.md",
            "conversation",
            "T",
            "content v1",
            "2025-01-01",
        )
        .unwrap();

        let count: u32 = conn
            .query_row("SELECT COUNT(*) FROM documents", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn test_index_file_updates_on_change() {
        let conn = in_memory_db();
        index_file(
            &conn,
            "test.md",
            "conversation",
            "T",
            "content v1",
            "2025-01-01",
        )
        .unwrap();
        // Different content → different hash → should update
        index_file(
            &conn,
            "test.md",
            "conversation",
            "T Updated",
            "content v2",
            "2025-01-01",
        )
        .unwrap();

        let title: String = conn
            .query_row(
                "SELECT title FROM documents WHERE file_path = 'test.md'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(title, "T Updated");
    }

    #[test]
    fn test_metadata_index_time() {
        let conn = in_memory_db();
        assert!(get_last_index_time(&conn).is_none());
        set_last_index_time(&conn).unwrap();
        assert!(get_last_index_time(&conn).is_some());
    }

    #[test]
    fn test_build_index_with_tempdir() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path();

        // Create a conversation file
        let conv_dir = base.join("conversations/2025-01");
        std::fs::create_dir_all(&conv_dir).unwrap();
        std::fs::write(
            conv_dir.join("01-15-test.md"),
            "---\ndate: 2025-01-15\n---\n\n# Test Conversation\n\nHello world",
        )
        .unwrap();

        // Create a daily note
        let daily_dir = base.join("notes/daily");
        std::fs::create_dir_all(&daily_dir).unwrap();
        std::fs::write(
            daily_dir.join("2025-01-15.md"),
            "---\ndate: 2025-01-15\n---\n\n# 2025-01-15\n\nDaily note content",
        )
        .unwrap();

        let conn = in_memory_db();
        let count = build_index(&conn, base).unwrap();
        assert_eq!(count, 2);

        let stats = get_stats(&conn).unwrap();
        assert_eq!(stats.conversation_count, 1);
        assert_eq!(stats.note_manual_count, 0);
        assert_eq!(stats.note_scratch_count, 0);
    }

    #[test]
    fn test_list_documents_page_orders_by_activity_time() {
        let expected_activity_ts =
            chrono::DateTime::parse_from_rfc3339("2026-05-07T14:09:00+08:00")
                .unwrap()
                .timestamp_millis();
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path();
        let conv_dir = base.join("conversations/2026-03");
        std::fs::create_dir_all(&conv_dir).unwrap();
        std::fs::write(
            conv_dir.join("03-01-old.md"),
            "---\ntitle: Old\ndate: 2026-03-01T09:00:00+08:00\n---\n\n# Old\n",
        )
        .unwrap();
        std::fs::write(
            conv_dir.join("03-02-updated.md"),
            "---\ntitle: Updated\ndate: 2026-03-02T09:00:00+08:00\nupdated: 2026-05-07T14:09:00+08:00\n---\n\n# Updated\n",
        )
        .unwrap();

        let conn = in_memory_db();
        build_index(&conn, base).unwrap();
        let page = list_documents_page(&conn, "conversations", 0, 10).unwrap();

        assert_eq!(page.total, 2);
        assert!(page.items[0].file_path.ends_with("03-02-updated.md"));
        assert_eq!(page.items[0].activity_ts, expected_activity_ts);
        assert!(page.items[1].file_path.ends_with("03-01-old.md"));
    }

    #[test]
    fn test_list_documents_page_with_clip_kind_filters_screenshots() {
        let conn = in_memory_db();
        index_file(
            &conn,
            "clips/2026-01-01/10-00-00-hello.md",
            "clip",
            "hello",
            "hello body",
            "2026-01-01",
        )
        .unwrap();
        index_file(
            &conn,
            "clips/2026-01-01/10-01-00-screenshot.md",
            "clip",
            "screenshot",
            "![screenshot](10-01-00-screenshot.png)",
            "2026-01-01",
        )
        .unwrap();

        let text_page =
            list_documents_page_with_clip_kind(&conn, "clips", 0, 10, Some("text")).unwrap();
        assert_eq!(text_page.total, 1);
        assert_eq!(text_page.items[0].file_path, "clips/2026-01-01/10-00-00-hello.md");

        let image_page =
            list_documents_page_with_clip_kind(&conn, "clips", 0, 10, Some("image")).unwrap();
        assert_eq!(image_page.total, 1);
        assert_eq!(
            image_page.items[0].file_path,
            "clips/2026-01-01/10-01-00-screenshot.md"
        );

        let all_page = list_documents_page(&conn, "clips", 0, 10).unwrap();
        assert_eq!(all_page.total, 2);
    }

    #[test]
    fn test_list_recent_documents_orders_across_dashboard_folders() {
        let conn = in_memory_db();
        let old_ts = chrono::DateTime::parse_from_rfc3339("2026-04-01T09:00:00+08:00")
            .unwrap()
            .timestamp_millis();
        let new_ts = chrono::DateTime::parse_from_rfc3339("2026-05-20T09:00:00+08:00")
            .unwrap()
            .timestamp_millis();

        index_file_with_activity(
            &conn,
            DocumentIndexRecord {
                file_path: "conversations/old.md",
                source_type: "conversation",
                title: "Old",
                content: "old",
                date: "2026-04-01T09:00:00+08:00",
                activity_at: "2026-04-01T09:00:00+08:00",
                activity_ts: old_ts,
                file_mtime_ms: 0,
                file_size: 0,
            },
        )
        .unwrap();
        index_file_with_activity(
            &conn,
            DocumentIndexRecord {
                file_path: "clips/new.md",
                source_type: "clip",
                title: "New",
                content: "new",
                date: "2026-05-20T09:00:00+08:00",
                activity_at: "2026-05-20T09:00:00+08:00",
                activity_ts: new_ts,
                file_mtime_ms: 0,
                file_size: 0,
            },
        )
        .unwrap();
        index_file_with_activity(
            &conn,
            DocumentIndexRecord {
                file_path: "imports/ignored.md",
                source_type: "import",
                title: "Ignored",
                content: "ignored",
                date: "2026-06-01T09:00:00+08:00",
                activity_at: "2026-06-01T09:00:00+08:00",
                activity_ts: new_ts + 1,
                file_mtime_ms: 0,
                file_size: 0,
            },
        )
        .unwrap();

        let items = list_recent_documents(&conn, 2).unwrap();

        assert_eq!(items.len(), 2);
        assert_eq!(items[0].file_path, "clips/new.md");
        assert_eq!(items[0].title, "New");
        assert_eq!(items[0].activity_at, "2026-05-20T09:00:00+08:00");
        assert_eq!(items[1].file_path, "conversations/old.md");
    }

    #[test]
    fn test_get_dashboard_stats_counts_known_dashboard_folders() {
        let conn = in_memory_db();
        let activity_ts = chrono::DateTime::parse_from_rfc3339("2026-05-20T09:00:00+08:00")
            .unwrap()
            .timestamp_millis();

        for (file_path, source_type, file_size) in [
            ("conversations/a.md", "conversation", 10),
            ("notes/manual/b.md", "note", 20),
            ("notes/scratch/c.md", "note", 30),
            ("clips/d.md", "clip", 40),
            ("plans/e.md", "plan", 50),
            ("imports/ignored.md", "import", 60),
        ] {
            index_file_with_activity(
                &conn,
                DocumentIndexRecord {
                    file_path,
                    source_type,
                    title: file_path,
                    content: file_path,
                    date: "2026-05-20T09:00:00+08:00",
                    activity_at: "2026-05-20T09:00:00+08:00",
                    activity_ts,
                    file_mtime_ms: 0,
                    file_size,
                },
            )
            .unwrap();
        }

        let stats = get_dashboard_stats(&conn).unwrap();

        assert_eq!(stats.conversation_count, 1);
        assert_eq!(stats.note_manual_count, 1);
        assert_eq!(stats.note_scratch_count, 1);
        assert_eq!(stats.clip_count, 1);
        assert_eq!(stats.plan_count, 1);
        assert_eq!(stats.indexed_file_count, 5);
        assert_eq!(stats.total_size_bytes, 150);
    }

    #[test]
    fn test_sync_index_folder_refreshes_changed_file() {
        let expected_activity_ts =
            chrono::DateTime::parse_from_rfc3339("2026-05-07T14:09:00+08:00")
                .unwrap()
                .timestamp_millis();
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path();
        let conv_dir = base.join("conversations/2026-03");
        std::fs::create_dir_all(&conv_dir).unwrap();
        let path = conv_dir.join("03-01-topic.md");
        std::fs::write(
            &path,
            "---\ntitle: Topic\ndate: 2026-03-01T09:00:00+08:00\n---\n\n# Topic\n",
        )
        .unwrap();

        let conn = in_memory_db();
        build_index(&conn, base).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
        std::fs::write(
            &path,
            "---\ntitle: Topic\ndate: 2026-03-01T09:00:00+08:00\nupdated: 2026-05-07T14:09:00+08:00\n---\n\n# Topic\n",
        )
        .unwrap();

        sync_index_folder(&conn, base, "conversations").unwrap();
        let page = list_documents_page(&conn, "conversations", 0, 10).unwrap();

        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].activity_ts, expected_activity_ts);
    }

    #[test]
    fn test_concurrent_index_writes_are_serialized() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().to_path_buf();
        let conv_dir = base.join("conversations/2026-06");
        std::fs::create_dir_all(&conv_dir).unwrap();
        for i in 0..12 {
            std::fs::write(
                conv_dir.join(format!("06-{:02}-item.md", i + 1)),
                format!(
                    "---\ndate: 2026-06-{:02}T09:00:00+08:00\n---\n\n# Item {}\n\nBody {}",
                    i + 1,
                    i + 1,
                    i + 1
                ),
            )
            .unwrap();
        }

        let mut handles = Vec::new();
        for i in 0..8 {
            let sync_dir = base.clone();
            handles.push(std::thread::spawn(move || {
                let conn = open_or_create(&index_db_path(&sync_dir)).unwrap();
                if i % 2 == 0 {
                    build_index(&conn, &sync_dir).unwrap();
                } else {
                    let rel_path = format!("conversations/2026-06/06-{:02}-item.md", i + 1);
                    index_relative_file(&conn, &sync_dir, &rel_path).unwrap();
                }
            }));
        }

        for handle in handles {
            handle.join().unwrap();
        }

        let conn = open_or_create(&index_db_path(&base)).unwrap();
        let page = list_documents_page(&conn, "conversations", 0, 20).unwrap();
        assert_eq!(page.total, 12);
    }

    #[test]
    fn test_extract_snippet_found() {
        let text = "This is a long text about Rust programming language and its features.";
        let snippet = extract_snippet(text, "Rust", 10);
        assert!(snippet.contains("Rust"));
    }

    #[test]
    fn test_extract_snippet_not_found() {
        let text = "Hello world";
        let snippet = extract_snippet(text, "xyz", 10);
        assert_eq!(snippet, "Hello world");
    }
}
