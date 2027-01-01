# GitMemo 2.0 · Desktop

Blank desktop project scaffold for GitMemo 2.0.

- Tauri 2 (Rust shell)
- React 19 + TypeScript
- Vite 7

## Development

```bash
pnpm install
pnpm tauri dev
```

## Build

```bash
pnpm tauri build
```

The macOS app bundle is written to `src-tauri/target/release/bundle/macos/GitMemo.app`.

> Visual direction, feature inventory and desktop/Android view-layer boundaries live in `../design-proposals/gitmemo-2.0-desktop/` and `../docs/2.0-*.md`.

## UI components

Basic primitives live under `src/components/ui/` (barrel export `src/components/ui/index.ts`):

- `Button`, `IconButton`
- `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `SegmentedControl`
- `Badge`, `Card`, `Tabs`, `Dialog`, `EmptyState`, `Kbd`
- `icons` (shared inline SVG icons), `cx` helper, `ui.css`

Design tokens live in `src/styles/tokens.css`. Component classes are prefixed with `ui-` and can be imported from `src/components/ui`.

## Stores

Zustand stores live under `src/stores/` (barrel export `src/stores/index.ts`). `useAppStore` holds the app view plus persisted preferences (`theme`, `locale`, `sidebarCollapsed`) via `zustand/middleware` `persist` (localStorage key `gitmemo-2.0-app`). `useDataStore` is the single gateway to backend/database data, organized as explicit domain slices (no query keys): `overview`, content lists (`notes`, `plans`, `imports`, `conversations`, `clips`, `editorConfig`), `clipImages`, `contentDetail`, `favorites`, `search`, `settings`, `gitStatus`/`sync`/`syncLogs`/`crashLogs`, `cli`, `integrations`, `unread`, `externalFiles`/`externalFileDetail`, `editorWorkspace`, `vault`, `appMeta`. Each slice has explicit load/mutation actions and a read-only hook wrapper.

## Data access rule

Database / Tauri IPC access is only allowed through this chain:

1. `src/services/` — the only place calling Tauri `invoke`/`listen`
2. `src/stores/dataStore.ts` — explicit domain slices; store actions call services and own all fetched data and loading/error status
3. `src/hooks/` — the only layer that imports stores; every store read/write is wrapped by a hook (`useOverview`, `useAppView`, `useTheme`, …)
4. Components / pages — consume only hooks; never import `src/stores/`, `src/services/`, or call `invoke` directly

Fetching is triggered only at initialization, by a manual refresh control, synchronously after a desktop-initiated commit (`commitAndRefreshOverview` awaits the commit service then reloads the affected domain), or by a core commit change event from another process. There is no filesystem watcher. Hooks never fetch on their own.

Cross-process change notifications are a core capability (`gitmemo_core::storage::events`): core commit operations publish a `ChangeEvent` over a local socket/pipe; the desktop Rust layer subscribes once and forwards it as the Tauri event `library-changed`; the single app-shell hook `useLibraryChanges()` bridges that into the data store. Desktop-initiated commits use `CommitOptions { notify: false }` because they already refresh synchronously. Add a new data domain by adding a service function, an explicit slice + action in `dataStore`, and a read-only domain hook.

## Hooks

Shared React hooks live under `src/hooks/` (barrel export `src/hooks/index.ts`):

- Feedback/overlays: `useToast` (+ `ToastProvider`), `useTimedCopy`, `useModalA11y`, `useMenuKeyboardNav`, `useClickOutside`, `useDisclosure`
- Data/interaction: `usePagedList`, `useAutoLoadMore`, `useListNavigation`, `useListKeyboardNavigation`, `useDebouncedValue`, `useAsyncAction`, `useSelection`, `useKeyboardShortcuts`, `useResizablePanel`
- Runtime/format: `usePlatform` / `usePlatformFlags`, `useRelativeTimeTick`
- Data domains: `useOverview`, `useNotes`, `usePlans`, `useImports`, `useConversations`, `useClips`, `useClipImages`, `useContentDetail`, `useFavorites`, `useSearch`, `useEditorConfig`, `useSettings`, `useGitSync`, `useCli`, `useIntegrations`, `useUnread`, `useExternalFiles`, `useEditorWorkspace`, `useVault`, `useAppMeta`, `useLibraryChanges`

`ToastProvider` is mounted in `src/main.tsx`; the Onboarding copy button uses `useTimedCopy`.

## View layer

`src/App.tsx` shows Onboarding first, then `src/components/shell/AppShell.tsx` with the prototype-faithful sidebar/topbar and the 11 routed pages under `src/pages/` (`Overview`, `Search`, `Notes`, `Conversations`, `Clips`, `Favorites`, `Imports`, `Editor config`, `Local files`, `Vault`, `Settings`). `src/components/overlays/GlobalOverlays.tsx` mounts the global search overlay, Quick Paste, file drop chooser and global shortcuts. Shared content helpers live in `src/components/content/` (`Markdown`, `ContentModal`). Visual CSS is ported from the approved prototype into `src/styles/prototype.css` plus page-local CSS files.

For local development without a visible desktop window: `VITE_START_VIEW=library pnpm build` opens the library shell directly instead of the onboarding flow.

## Overview data

The shared core service `gitmemo_core::services::overview` (used by the thin Tauri command `get_overview` in `src-tauri/src/overview.rs`) reads the local GitMemo library (`~/.gitmemo` by default, `GITMEMO_PATH` override) and its SQLite index (`GITMEMO_STATE_DIR`, or app state dir, or legacy `.metadata/index.db`). It computes:

- `totalItems = notes.total + conversations.total + clips.total + imports`
- `notes = manual + scratch + plan + daily` (from `notes/manual`, `notes/scratch`, `plans`, `notes/daily`)
- `conversations = claudeCode + codex + other` (indexed conversations grouped by tool source/path)
- `clips = text + images` (image clips are `clips/**/*-screenshot.md`)
- `imports` (`notes/imports/` + `imports/`), `favorites` (`favorites/items/*.json`)
- `repositorySizeMb` (git object size), `unpushedItems` (git ahead count)
- `recentActivity` (latest indexed rows in conversations/notes/clips/plans, with live git state)
- `storage` (recursive `clips/` size against the 4 GB quota) and `cli` (installed `gitmemo --version` vs `MIN_COMPATIBLE_CLI_VERSION`)
- `meta` (sync dir, index db path, indexed document count, computation time)

The commit loop is `commit_library_changes` (Rust: local git commit via `commit_only`, no push) → store `commitAndRefreshOverview` → `loadOverview()` in the same call chain. It is exposed to components only through `useOverview().commitAndRefreshOverview`.

## Release

- Startup gate calls `get_bootstrap_state`: an existing initialized library opens directly into the library shell; a fresh install enters the real onboarding flow.
- Onboarding uses the shared core APIs through hooks: GitHub Device Flow / Gitee OAuth, manual Git remote with SSH key scan/generate and remote test, local-only init, editor integrations, real init steps, and `finalize_onboarding` for OAuth libraries (builds index + applies integrations).
- Desktop shell features: native tray, close-to-tray, single-instance focus, launch-at-login enforcement, proxy environment application, startup pull + conversation capture, system-wide global shortcuts (`global_search`, `app_search`, `quick_note`, `quick_paste`), and a separate native Quick Paste window (`quick-paste.html`).
- Packaging: `pnpm tauri build` produces `GitMemo.app` and `GitMemo_2.0.0_aarch64.dmg` under `src-tauri/target/release/bundle/`.
