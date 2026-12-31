# GitMemo 2.0 Desktop — Agent Rules

## Data access (hard rule)

Any database / Tauri IPC access must go through global state and hooks derived from it. Never call `invoke`, `src/services/*`, or backend data sources directly from components/pages.

Required chain:

1. `src/services/` — the only layer that calls Tauri `invoke`.
2. `src/stores/dataStore.ts` — the only layer that calls services; owns `queries` and `pagedQueries` caches plus all loading/error/refresh/invalidation actions.
3. `src/hooks/` — hooks derived from the global store (`useOverview`, `useQuerySnapshot`, `usePagedQuery`, or domain wrappers with fixed loaders).
4. Components / pages — consume only these hooks.

When adding a new data need: add a service function → add a named store action → add a domain hook. No shortcuts.

### Single source of truth

- Global state holds exactly one cached snapshot per query key / list key; every component reads that same snapshot through derived hooks.
- Hooks must never fetch into local component state (`useState`) or use local per-component caches (`usePagedList` etc.) for database data. Only the store owns fetched data and loading/error status.
- One query key = one in-flight request. Concurrent mounts, multiple components using the same hook, and repeated refreshes must reuse the in-flight promise or the ready cache; they must never issue duplicate Tauri/DB queries.
- Changes that affect cached data must go through store mutations or invalidation (`setQueryData`, `setPagedQueryData`, `invalidateQuery`, `invalidatePagedQueries`) so all consumers update together.

## UI / platform conventions

- All basic UI primitives live under `src/components/ui/` (barrel export `src/components/ui/index.ts`). Reuse them instead of ad-hoc controls.
- Design tokens live in `src/styles/tokens.css`; component styles use the `ui-` prefix and derive from tokens.
- Desktop UI is English-only, fixed 1440×900 window, Forest/Cream/Coral palette.
- Tauri windows: only Quick Paste may be a separate native window; all other dialogs/modals are in-main-window overlays.
