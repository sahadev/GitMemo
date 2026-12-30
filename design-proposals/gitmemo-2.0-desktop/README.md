# GitMemo 2.0 · Desktop Prototype

> **Provisional.** This prototype was drawn before the object-level spec and interface requirements were completed. It is kept for visual direction only and will be revised against `docs/2.0-functional-inventory.md` and `docs/2.0-interface-requirements.md` before further iteration.

Open `index.html` to view the interactive desktop prototype. No external dependencies; works offline.

The visual direction is inspired by `clarity-ios/docs/brand/index.html`: Forest / Cream / Coral palette, tracked uppercase eyebrows, rounded cards, and restrained linework — with one unified sans-serif typeface across the whole desktop UI.

The prototype renders as a fixed 1440 × 900 desktop window and scales to fit any preview pane, so the desktop layout (sidebar, split panes, keyboard-first flows) stays intact. It is not a mobile layout.

## Screens covered

- **Onboarding**: Welcome → GitHub Device Flow / Gitee authorization → large device code with one-click Copy + Open authorization page → full success state with countdown into the app.
- **Overview**: Unified stats, recently written items, Capture toggles, Storage & retention (auto-expiry + quota), Today's Review.
- **Notes**: Unified Note list + detail; filter by Manual / Scratch / Plan / Imported, star, copy path, create a new Note.
- **Conversations**: Independent AI conversation archive type.
- **Clips**: Text / Screenshot filters, auto-cleanup banner, redaction and pending-screenshot sync states.
- **Imports**: Independent import file type with companion Markdown.
- **Editor config**: Claude Code / Cursor snapshots and editor integration status.
- **Local files**: External file references and editor workspace files (outside Git).
- **Vault**: Locked / unlocked local encrypted vault.
- **Settings**: Auto-expiry, storage quota, sensitive content, Git sync, and shortcuts.
- **Global search**: `⌘K` or click the search bar; grouped results across content types.

Use the `Prototype` pill at the bottom to switch between Onboarding and Library. Direct links via query params:

- `?view=app&page=overview|notes|conversations|clips|imports|config|localfiles|vault|settings`
- `?step=github|gitee|success`

> The Android view layer will get its own independent mobile prototype sharing the same logic layer — no shared UI code.
