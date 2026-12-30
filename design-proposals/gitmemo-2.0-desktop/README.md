# GitMemo 2.0 · Desktop Prototype

Open `index.html` to view the interactive desktop prototype. No external dependencies; works offline.

The visual direction is inspired by `clarity-ios/docs/brand/index.html`: Forest / Cream / Coral palette, tracked uppercase eyebrows, rounded cards, and restrained linework — with one unified sans-serif typeface across the whole desktop UI.

The prototype renders as a fixed 1440 × 900 desktop window and scales to fit any preview pane, so the desktop layout (sidebar, split panes, keyboard-first flows) stays intact. It is not a mobile layout.

This revision follows `docs/2.0-functional-inventory.md` and `docs/2.0-interface-requirements.md` (including the confirmed decisions):

- Note: unified Manual / Scratch / Plan / Imported; full document detail toolbar matching the reference — Refresh, Favorite, Edit, Delete, More menu (Reveal in Finder, Copy full path on this device, Export PDF); editing state with split preview toggle, Cancel, Save, and Markdown formatting toolbar; Plan read-only; Starred filter; page has the single primary New Note action.
- Conversations: editable read-only-on-mobile detail modal with full toolbar (Refresh, Favorite, Edit/Save/Cancel, Split preview, Delete, More — no Export PDF); per-card toolbar; Starred filter; Capture now.
- Clips: feed/masonry layout so text cards never leave blank space; image cards are image-only with status overlays at top/bottom and hover overlay actions (Star, Sync, Copy, Path, Delete); text cards keep visible per-card actions; detail modal with full toolbar & editing; Select mode adds Save as note + batch delete + batch screenshot sync; Sync pending; Clean up now; top More menu (Image Cleanup, Save current clipboard, Start/Stop watching).
- Imports: independent type; Starred filter; detail modal with full toolbar (Refresh, Favorite, Edit/Preview toggle, Split, Delete, More with Export PDF); import size limit.
- Editor config: snapshots open with read-only detail toolbar (Refresh, Favorite, More); Local files: external/editor rows open detail modal with edit/split/delete/more and page toolbar actions.
- Favorites: standalone cross-type view with detail toolbar (edit when applicable, split preview, More/Export PDF, favorite remove).
- Settings: appearance, language, large file cleanup, sync logs, full 11-shortcut cloud, updates/about; Overview, Onboarding, global search retained.
- No unimplemented actions are shown as available (e.g. ConfigSnapshot has no Edit/Delete; Vault has no manual add/edit).

Use the `Prototype` pill at the bottom to switch between Onboarding and Library. Direct links via query params:

- `?view=app&page=overview|notes|conversations|clips|imports|config|localfiles|vault|settings`
- `?step=github|gitee|success`

> The Android view layer will get its own independent mobile prototype sharing the same logic layer — no shared UI code.
