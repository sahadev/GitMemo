use gitmemo_core::storage::database;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Sender, SyncSender};
use std::sync::OnceLock;
use std::time::Duration;

/// Serializes desktop-side index mutations through one dedicated worker thread,
/// so request handlers and the file watcher never touch SQLite write locks.
enum IndexJob {
    IndexFile { dir: PathBuf, rel_path: String },
    RemoveFile { dir: PathBuf, rel_path: String },
    SyncFolder { dir: PathBuf, folder: String },
    Rebuild { dir: PathBuf },
}

struct IndexTask {
    job: IndexJob,
    ack: Option<SyncSender<()>>,
}

static TASK_TX: OnceLock<Sender<IndexTask>> = OnceLock::new();

fn index_db_path(dir: &Path) -> PathBuf {
    gitmemo_core::storage::files::metadata_dir(dir).join("index.db")
}

fn run_job(job: IndexJob) {
    match job {
        IndexJob::IndexFile { dir, rel_path } => {
            let db_path = index_db_path(&dir);
            match database::open_or_create(&db_path) {
                Ok(conn) => {
                    if let Err(err) = database::index_relative_file(&conn, &dir, &rel_path) {
                        log::warn!("Index worker failed to index '{}': {}", rel_path, err);
                    }
                }
                Err(err) => log::warn!("Index worker failed to open index: {}", err),
            }
        }
        IndexJob::RemoveFile { dir, rel_path } => {
            let db_path = index_db_path(&dir);
            match database::open_or_create(&db_path) {
                Ok(conn) => {
                    if let Err(err) = database::remove_relative_file(&conn, &dir, &rel_path) {
                        log::warn!("Index worker failed to remove '{}': {}", rel_path, err);
                    }
                }
                Err(err) => log::warn!("Index worker failed to open index: {}", err),
            }
        }
        IndexJob::SyncFolder { dir, folder } => {
            let db_path = index_db_path(&dir);
            match database::open_or_create(&db_path) {
                Ok(conn) => {
                    let result = match database::index_is_ready(&conn) {
                        Ok(true) => database::sync_index_folder(&conn, &dir, &folder),
                        Ok(false) | Err(_) => database::build_index(&conn, &dir).map(|_| ()),
                    };
                    if let Err(err) = result {
                        log::warn!("Index worker failed to sync folder '{}': {}", folder, err);
                    }
                }
                Err(err) => log::warn!("Index worker failed to open index: {}", err),
            }
        }
        IndexJob::Rebuild { dir } => {
            let db_path = index_db_path(&dir);
            match database::open_or_create(&db_path) {
                Ok(conn) => {
                    if let Err(err) = database::build_index(&conn, &dir) {
                        log::warn!("Index worker failed to rebuild index: {}", err);
                    }
                }
                Err(err) => log::warn!("Index worker failed to open index: {}", err),
            }
        }
    }
}

fn sender() -> &'static Sender<IndexTask> {
    TASK_TX.get_or_init(|| {
        let (tx, rx) = mpsc::channel::<IndexTask>();
        let _ = std::thread::Builder::new()
            .name("gitmemo-index-writer".into())
            .spawn(move || {
                while let Ok(task) = rx.recv() {
                    let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        run_job(task.job);
                    }));
                    if let Some(ack) = task.ack {
                        let _ = ack.send(());
                    }
                }
            });
        tx
    })
}

fn enqueue(job: IndexJob, ack: Option<SyncSender<()>>) {
    let _ = sender().send(IndexTask { job, ack });
}

fn wait_ack(rx: mpsc::Receiver<()>, timeout: Duration) -> bool {
    rx.recv_timeout(timeout).is_ok()
}

pub fn enqueue_index_file(dir: impl Into<PathBuf>, rel_path: impl Into<String>) {
    enqueue(
        IndexJob::IndexFile {
            dir: dir.into(),
            rel_path: rel_path.into(),
        },
        None,
    );
}

pub fn index_file_blocking(dir: &Path, rel_path: &str, timeout: Duration) -> bool {
    let (tx, rx) = mpsc::sync_channel(1);
    enqueue(
        IndexJob::IndexFile {
            dir: dir.to_path_buf(),
            rel_path: rel_path.to_string(),
        },
        Some(tx),
    );
    wait_ack(rx, timeout)
}

pub fn enqueue_remove_file(dir: impl Into<PathBuf>, rel_path: impl Into<String>) {
    enqueue(
        IndexJob::RemoveFile {
            dir: dir.into(),
            rel_path: rel_path.into(),
        },
        None,
    );
}

pub fn remove_file_blocking(dir: &Path, rel_path: &str, timeout: Duration) -> bool {
    let (tx, rx) = mpsc::sync_channel(1);
    enqueue(
        IndexJob::RemoveFile {
            dir: dir.to_path_buf(),
            rel_path: rel_path.to_string(),
        },
        Some(tx),
    );
    wait_ack(rx, timeout)
}

pub fn sync_folder_blocking(dir: &Path, folder: &str, timeout: Duration) -> bool {
    let (tx, rx) = mpsc::sync_channel(1);
    enqueue(
        IndexJob::SyncFolder {
            dir: dir.to_path_buf(),
            folder: folder.to_string(),
        },
        Some(tx),
    );
    wait_ack(rx, timeout)
}

pub fn enqueue_rebuild(dir: impl Into<PathBuf>) {
    enqueue(IndexJob::Rebuild { dir: dir.into() }, None);
}

pub fn rebuild_blocking(dir: &Path, timeout: Duration) -> bool {
    let (tx, rx) = mpsc::sync_channel(1);
    enqueue(
        IndexJob::Rebuild {
            dir: dir.to_path_buf(),
        },
        Some(tx),
    );
    wait_ack(rx, timeout)
}
