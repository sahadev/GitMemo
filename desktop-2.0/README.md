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
