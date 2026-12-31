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

Zustand stores live under `src/stores/` (barrel export `src/stores/index.ts`). `useAppStore` holds the app view plus persisted preferences (`theme`, `locale`, `sidebarCollapsed`) via `zustand/middleware` `persist` (localStorage key `gitmemo-2.0-app`). `useDataStore` holds the homepage data — overview statistics, recent activity, clip storage summary and CLI status — with explicit setters and a `refreshOverview` loading/error flow (currently seeded with mock data until the logic layer is wired).

## Hooks

Shared React hooks live under `src/hooks/` (barrel export `src/hooks/index.ts`):

- Feedback/overlays: `useToast` (+ `ToastProvider`), `useTimedCopy`, `useModalA11y`, `useMenuKeyboardNav`, `useClickOutside`, `useDisclosure`
- Data/interaction: `usePagedList`, `useAutoLoadMore`, `useListNavigation`, `useListKeyboardNavigation`, `useDebouncedValue`, `useAsyncAction`, `useSelection`, `useKeyboardShortcuts`, `useResizablePanel`
- Runtime/format: `usePlatform` / `usePlatformFlags`, `useRelativeTimeTick`

`ToastProvider` is mounted in `src/main.tsx`; the Onboarding copy button uses `useTimedCopy`.
