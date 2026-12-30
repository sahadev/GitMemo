# GitMemo 2.0 · Desktop Prototype

Open `index.html` to view the interactive desktop prototype. No external dependencies; works offline.

The visual direction is inspired by `clarity-ios/docs/brand/index.html`: Forest / Cream / Coral palette, tracked uppercase eyebrows, rounded cards, and restrained linework — with one unified sans-serif typeface across the whole desktop UI.

The prototype renders as a fixed 1440 × 900 desktop window and scales to fit any preview pane, so the desktop layout (sidebar, split panes, keyboard-first flows) stays intact. It is not a mobile layout.

This revision follows `docs/2.0-functional-inventory.md` and `docs/2.0-interface-requirements.md` (including the confirmed decisions):

- Note: unified Manual / Scratch / Plan / Imported; per-note toolbar with Edit/Save (manual, scratch, import), Read-only snapshot badge for Plan; Star, Copy path, Delete (undo/confirm; plan has "also delete original" option); Starred filter; page has the single primary New Note action.
- Conversations: independent read-only type; per-card toolbar Star / Copy path / Delete; detail modal with toolbar; Starred filter; Capture now.
- Clips: per-card toolbar Star / Copy / Path / Sync / Delete; single delete undo toast; Select mode with batch delete and batch screenshot sync; Sync pending; Clean up now; Starred filter; auto-cleanup rules banner.
- Imports: independent type; Starred filter; detail modal with Star / Copy path / Delete toolbar; import size limit.
- Editor config, Local files, Vault, Settings, Overview, Onboarding, global search: retained from the previous visual pass and aligned with the provisional spec where applicable.
- No unimplemented actions are shown as available (e.g. Clip/Conversation/ConfigSnapshot have no Edit; Vault has no manual add/edit; ConfigSnapshot has no Delete).

Use the `Prototype` pill at the bottom to switch between Onboarding and Library. Direct links via query params:

- `?view=app&page=overview|notes|conversations|clips|imports|config|localfiles|vault|settings`
- `?step=github|gitee|success`

> The Android view layer will get its own independent mobile prototype sharing the same logic layer — no shared UI code.
