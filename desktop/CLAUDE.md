# GitMemo Desktop — Architecture Rules

## Process Rule: Confirm Before Implementing

For any non-trivial feature or architectural change, always present the design/approach to the user for confirmation BEFORE writing code. This avoids wasted effort and ensures alignment.

## State Management: Global-First Principle

All shared state MUST live in a Zustand store (`useAppStore`). Component-level `useState` is ONLY for:

1. **UI-only ephemeral state** — modal open/close, input focus, copy feedback animation
2. **Form draft state** — editing branch name, editing remote URL (not yet saved)
3. **Derived computations** from global state (e.g. `const editorConfigured = claudeEnabled || cursorEnabled`)

**Never** use `useState` for:
- Backend runtime status (clipboard watching, file watcher, settings)
- Feature flags / integration toggles (Claude enabled, Cursor enabled)
- Theme / locale preferences
- App metadata (version, release info)

**Never** use `window.dispatchEvent` to sync state between components — the Zustand store is the single source of truth.

### Adding New Global State

1. Add the state field and refresh action to `useAppStore.ts`
2. If the backend emits events for this state, add a listener in `initAppListeners()`
3. Components read via `const { field } = useAppStore()`
4. After mutating (invoke), call the `refresh*()` action — do NOT set state optimistically

### Existing Stores

| Store | Scope |
|-------|-------|
| `useAppStore` | App-wide: clipboard status, settings, integration flags, theme, app meta |
| `useSync` | Git sync: sync state machine, git status |
| `useI18n` | Internationalization: locale, translation function |

## Tauri Command Threading Rule

All `#[tauri::command]` functions that perform I/O, spawn subprocesses, or do any non-trivial work MUST be `async` and use `tokio::task::spawn_blocking` to offload the work. Synchronous Tauri commands block the IPC thread pool and freeze the UI.

```rust
// WRONG — blocks IPC thread
#[tauri::command]
pub fn my_command() -> Result<Data, String> {
    do_heavy_work()
}

// CORRECT — runs on a dedicated thread
#[tauri::command]
pub async fn my_command() -> Result<Data, String> {
    tokio::task::spawn_blocking(do_heavy_work)
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}
```

If the same logic is also called from non-async contexts (e.g. tray menu handlers inside `std::thread::spawn`), extract a `pub(crate) fn my_command_blocking()` and call it from both places.

## Index, Background Work, and Long-Running Rules

1. **Single index writer**: Desktop writes to `.metadata/index.db` must go through `commands::index_service` (`enqueue_index_file`, `enqueue_remove_file`, `sync_folder_blocking`, `rebuild_blocking`). Never open a write connection directly from a Tauri command, the file watcher, or a request handler. Read paths use `database::open_existing` (WAL read-only, no `index.lock`) and never run `sync_index_folder` / `build_index` during pagination.
2. **No unbounded folder scans in list APIs**: list pages must be backed by indexed queries (including clip kind filtering via the `-screenshot.md` convention). Filesystem scans are only a bootstrap/fallback path.
3. **One background queue per concern**: git sync uses `commands::git_queue`; clipboard polling uses a single generation-checked worker; watcher events are coalesced with trailing debounce. Do not add per-action `std::thread::spawn` for file writes, index updates, or git commits.
4. **Command threading is enforced**: every `#[tauri::command]` doing I/O must be `async` and use `tokio::task::spawn_blocking`. The allowlist and check live in `desktop/src-tauri/tests/architecture_guard.rs`.
5. **Media**: list thumbnails use `read_image_thumbnail` and the disk cache under `.metadata/thumbnails`; full-size images are only loaded for the detail view. Renderer image cache is bounded by both entry count and bytes.
6. **Frontend lifetime**: heavy pages are kept in a small LRU (max 4); paginated lists cap loaded rows; watcher subscribers only run for the active page.
