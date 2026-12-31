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

Zustand stores live under `src/stores/` (barrel export `src/stores/index.ts`). `useAppStore` holds the app view plus persisted preferences (`theme`, `locale`, `sidebarCollapsed`) via `zustand/middleware` `persist` (localStorage key `gitmemo-2.0-app`). `useDataStore` is the single gateway to backend/database data. It owns two caches:
- `queries`: single-entity / aggregate snapshots (`QuerySnapshot<T>`), e.g. `overview`
- `pagedQueries`: paginated list snapshots (`PagedQuerySnapshot<T>`) with `loadMore` / `refresh` / stale-response protection

## Data access rule

Database / Tauri IPC access is only allowed through this chain:

1. `src/services/` — the only place calling `invoke` (`fetchOverview` → `get_overview`; browser dev falls back to mock data)
2. `src/stores/dataStore.ts` — store actions call services and cache results globally (`loadOverview`, `fetchQuery`, `fetchPagedQuery`, invalidation, optimistic `setQueryData` / `setPagedQueryData`)
3. `src/hooks/` — hooks derived from the global store (`useOverview`, `useQuerySnapshot`, `usePagedQuery`)
4. Components / pages — consume only these hooks; never import `src/services/` or call `invoke` directly

Add a new data need by adding a service function, a named store action, and a domain hook (wrapping `useQuerySnapshot` or `usePagedQuery` with a fixed loader).

## Hooks

Shared React hooks live under `src/hooks/` (barrel export `src/hooks/index.ts`):

- Feedback/overlays: `useToast` (+ `ToastProvider`), `useTimedCopy`, `useModalA11y`, `useMenuKeyboardNav`, `useClickOutside`, `useDisclosure`
- Data/interaction: `usePagedList`, `useAutoLoadMore`, `useListNavigation`, `useListKeyboardNavigation`, `useDebouncedValue`, `useAsyncAction`, `useSelection`, `useKeyboardShortcuts`, `useResizablePanel`
- Runtime/format: `usePlatform` / `usePlatformFlags`, `useRelativeTimeTick`

`ToastProvider` is mounted in `src/main.tsx`; the Onboarding copy button uses `useTimedCopy`.

## Data verification

`src/DataCheckPage.tsx` is a temporary diagnostics view (opened from the library view, or via `VITE_START_VIEW=library pnpm build`) that renders the real `useOverview()` global-store snapshot from the local library.

The Tauri command `get_overview` (`src-tauri/src/overview.rs`) reads the local GitMemo library (`~/.gitmemo` by default, `GITMEMO_PATH` override) and its SQLite index (`GITMEMO_STATE_DIR`, or app state dir, or legacy `.metadata/index.db`). It computes:

- `totalItems = notes.total + conversations.total + clips.total + imports`
- `notes = manual + scratch + plan + daily` (from `notes/manual`, `notes/scratch`, `plans`, `notes/daily`)
- `conversations = claudeCode + codex + other` (indexed conversations grouped by tool source/path)
- `clips = text + images` (image clips are `clips/**/*-screenshot.md`)
- `imports` (`notes/imports/` + `imports/`), `favorites` (`favorites/items/*.json`)
- `repositorySizeMb` (git object size), `unpushedItems` (git ahead count)
- `recentActivity` (latest indexed rows in conversations/notes/clips/plans, with live git state)
- `storage` (recursive `clips/` size against the 4 GB quota) and `cli` (installed `gitmemo --version` vs `MIN_COMPATIBLE_CLI_VERSION`)
- `meta` (sync dir, index db path, indexed document count, computation time)
