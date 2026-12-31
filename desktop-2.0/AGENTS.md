# GitMemo 2.0 Desktop — Agent Rules

## Data access (hard rule)

Any database / Tauri IPC access must go through global state and hooks derived from it. Never call `invoke`, `src/services/*`, or backend data sources directly from components/pages.

Required chain:

1. `src/services/` — the only layer that calls Tauri `invoke`.
2. `src/stores/dataStore.ts` — explicit domain slices (no generic query keys / query cache); the only layer that calls services and the only owner of fetched data and loading/error status.
3. `src/hooks/` — the only layer allowed to import Zustand stores; every store slice and action is wrapped by a hook (`useOverview`, `useAppView`, `useTheme`, …).
4. Components / pages — consume only hooks; never import `src/stores/*` or call `useDataStore` / `useAppStore` / `useXxxStore` directly.

When adding a new data need: add a service function → add an explicit domain slice + loading action → add a read-only domain hook. No shortcuts.

### Single source of truth

- One domain = one global state slice = one loading action = one refresh loop. Do not introduce generic query keys or per-key query caches.
- Hooks are read-only selectors: they never trigger fetches automatically (no `useEffect(() => load..., ...)` inside hooks), never copy fetched data into local `useState`, and never use local caches for database data. Fetching is triggered only by: (1) initialization, (2) a manual refresh control, or (3) a successful commit — the action that commits synchronously reloads the affected domain before resolving (`commitAndRefreshOverview`). There is no filesystem watcher or change-event listener in the frontend.
- Every store read/write, including actions (e.g. `loadOverview`), must be exposed through a hook. Components/pages must not import `src/stores` directly.
- Fetching is triggered by a single owner per domain: page bootstrap, a single refresh control, or the future backend event bridge. Do not design for multiple simultaneous refresh triggers.
- Changes that affect data must go through the domain action/store so every consumer updates from the same global object.

## UI / platform conventions

- All basic UI primitives live under `src/components/ui/` (barrel export `src/components/ui/index.ts`). Reuse them instead of ad-hoc controls.
- Design tokens live in `src/styles/tokens.css`; component styles use the `ui-` prefix and derive from tokens.
- Desktop UI is English-only, fixed 1440×900 window, Forest/Cream/Coral palette.
- Tauri windows: only Quick Paste may be a separate native window; all other dialogs/modals are in-main-window overlays.
