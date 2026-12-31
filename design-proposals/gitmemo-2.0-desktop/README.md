# GitMemo 2.0 · Desktop Prototype

Open `index.html` to view the interactive desktop prototype. No external dependencies; works offline.

The visual direction is inspired by `clarity-ios/docs/brand/index.html`: Forest / Cream / Coral palette, tracked uppercase eyebrows, rounded cards, and restrained linework — with one unified sans-serif typeface across the whole desktop UI.

The prototype renders as a fixed 1440 × 900 desktop window and scales to fit any preview pane, so the desktop layout (sidebar, split panes, keyboard-first flows) stays intact. It is not a mobile layout.

This revision follows `docs/2.0-functional-inventory.md`, `docs/2.0-interface-requirements.md` and the exhaustive legacy audit (`docs/2.0-legacy-desktop-audit.md`), covering the legacy capabilities that must not be lost:

- **Shell & system**: collapsible sidebar with persisted state; navigation (Overview, Notes, Conversations, Clips, Favorites) + More submenu (Imports, Editor config, Local files, Vault, Settings); unread badges (Notes / Conversations, 99+ cap logic); sync status card with unpushed count and a sync-failure details dialog (summary, quota hint, copy details, retry); version entry with update dot; logo / image right-click menu (Copy image, Save image, Reveal); system tray popover with clipboard toggle and test notification; global shortcuts (`⌘1–9` switch pages, `⌘⇧G` search overlay, `⌘K` quick search, `⌘N` quick note, `⌘F` find in document, `⌘S` save, `⌘⇧P` Quick Paste).
- **Onboarding**: full setup flow — GitHub Device Flow, Gitee OAuth, manual Git remote (platform cards, Git URL, SSH key selection, Deploy Keys link, branch, test connection), editor integration selection, initialization progress log, result page with deploy keys / SSH public key actions.
- **Overview**: mounted **Onboarding checklist** (5 items, progress, action, Skip, 5-second auto-close when all done); CLI outdated warning bar; Quick Note (icon prefix, header-aligned Save / Open in Notes / Insert template / Paste clipboard / New / Collapse actions, editable-after-save update, `⌘S`/`⌘↵`, Esc clears); 5 gauge cards; full-width Recent activity table with columns Time / Title / Type / Location / State / Source, hide/show persisted, refresh error + Retry. (Per design review, the Overview subtitle, CLI card, Storage & retention card, Capture card and Today's Review card were removed; the sidebar no longer has a separate Search item or remote URL line.)
- **Notes**: resizable and collapsible list pane (drag with magnetic detents, `←/→` 16px, `Shift` 64px, `Home/End`, double-click reset, Esc cancels drag, persisted); quick-create composer in the list (optional title, Enter save, Shift+Enter newline, paste attachments, helper); unread dots; full detail toolbar, editor toolbar, split preview with scroll sync, in-document find bar, delete with Undo, Plan read-only, Starred filter.
- **Search**: dedicated split Search page (search input, rescue suggestions when empty, Browse a section, result list + detail toolbar with Refresh / Favorite / Edit / Split / Delete / Clip Copy / More/Export PDF except Conversation); topbar quick-search overlay retained.
- **Conversations**: captured tool filters, unread dots, editable desktop detail modal with full toolbar (no Export PDF), title click-to-copy, delete confirm + Undo.
- **Clips**: feed/masonry layout; watching/paused chip with first-enable privacy dialog; Read clipboard now; Sync pending; Select mode with Save as note / batch delete / batch screenshot sync; Back to top + total count; per-card and detail toolbars; **Image Cleanup full-screen cleaner** (list with image count/size/sync status, preview with zoom 0.5×–8×, drag pan, Prev/Next, Delete + Undo, ←/→/Delete/Esc keyboard); clip detail editing with split preview.
- **Favorites**: standalone cross-type view with source filters, missing-file card, source badges, editable sources (Conversation desktop editable, PDF hidden; External file saves to original path), missing hint, remove favorite.
- **Imports**: Import Markdown files / Refresh / Import files actions, size limit, full detail toolbar (Preview cancel icon), delete with Undo.
- **Editor config**: Claude/Cursor cards plus snapshot browser with editor tabs × sub-tabs (Memory / Skills / Config / Rules / Docs and Rules / MCP / Skills / Docs), read-only detail modal.
- **Local files**: External files (Open Markdown, Clear missing, Clear all, Refresh, missing row, disk-changed banner with Reload from Disk, Import to GitMemo, Remove from list — never deletes disk, PDF only for Markdown) and Editor workspace (Anonymous / Claude / Cursor / Codex root tabs, Up, New Folder, New File, breadcrumb, direct-disk-edit warning, real local delete confirm).
- **Vault**: four states — disabled → enable → create password (≥8 chars) → locked → unlocked entries; reveal/hide secret, copy (toast notes 30s clipboard clear), delete with Undo, lock, refresh, state chip + nav count.
- **Settings**: six full groups — General (appearance, language, launch at login, mobile safe area note, large file cleanup, proxy System/Direct/Custom + URL validate, Ctrl+C/V bridge); Clipboard (auto-start, auto-refresh, auto-commit images with pending-images confirm, sensitive Redact/Plaintext, Vault mode + Open Vault, import size limit with clamp, retention selects); Sync (remote edit/Test Sync/Create repo/Copy SSH key/Create token, inline branch edit, data dir copy, sync logs modal + refresh/copy/clear, commit link); Integrations (CLI status/install command/Detect, Claude Code/Cursor/OpenCode toggles + Update Skills + Detect, local dirs); Shortcuts (11 rows, click-to-record key capture, modifier requirement, conflict rejection, per-row reset, reset all); About (version/release time, Check for Updates → available → install progress, details/changelog modal, Send feedback, GitHub repo, crash log viewer + clear).
- **Markdown & editor**: formatting toolbar, split preview scroll sync, in-document find bar, 7 interactive Markdown fences demo accessible from the prototype bar.
- **Prototype bar extras**: `Quick Paste` window (Search / `>` Command / `@` File, rescue chips, keyboard nav, footer hints), `Drop files` mode chooser (Open file vs Import to GitMemo, multi-file state, size limit; real drag/drop also works), `Tray` popover, `Image Cleanup`, `Markdown demo`.

The four previously dormant capabilities are now formally wired: Onboarding checklist, Quick Paste window (with `⌘⇧P` entry), Dashboard CLI card + Quick Note expand/collapse, and crash logs in Settings → About.

Click the collapsed `Prototype` pill at the bottom to expand the prototype controls and switch between Onboarding and Library or open the standalone Quick Paste / Drop files / Tray / Image Cleanup / Markdown demo surfaces. Direct links via query params:

- `?view=app&page=overview|search|notes|conversations|clips|favorites|imports|config|localfiles|vault|settings`
- `?step=github|gitee|success`

## Visual design pass

The prototype has been reviewed page by page at 1440 × 900 as a visual design draft:

- Prototype controls collapse into a small floating `Prototype` pill so they no longer cover page content.
- Unified modal system: wider item modal (700px), non-truncated toolbar titles, rich Markdown/transcript typography (headings, uppercase speaker labels, lists, blockquotes, code), and compact confirm/privacy widths.
- Overview: simplified to a single focused column — header title only, quick-note actions moved into the panel header with a pencil icon prefix, removed the CLI card / Storage & retention / Capture / Today's Review cards, and expanded Recent activity to full width with 7 rows. App shell is now flush edge-to-edge: the main cream panel has no rounded corner/gap (no background wedge), the sidebar is full-height, and the collapse toggle lives inside the sidebar (top-right when expanded, centered at the bottom of the rail when collapsed) so it never overlaps content.
- Notes: working visible collapse control, cleaner editor toolbar glyphs, editing view removes the duplicated document header and gives the editor a taller canvas.
- Search: editorial typography for rendered result content.
- Local files: balanced table rows, kept disk-changed banner, missing row, and consistent root switcher.
- Vault: pill-style entry actions with consistent reveal/copy/delete affordance.
- Image Cleanup: 10 images in a compact two-column list that fits the 600px shell; preview remains full-height.
- Quick Paste, Drop dialog, Markdown demo, Settings (six tabs), and Onboarding (OAuth, manual remote, editor selection, init log) checked at 1440 × 900; all overlays fit without clipped controls.
- Focus-visible outlines and subtle sidebar/card depth added.

### Review-driven refinements (round 2)

- Every list has an explicit, styled empty state with contextual copy and a reset/primary action: Notes (list + detail), Conversations, Clips, Favorites, Imports, Local files (external files + editor workspace), Vault, Config snapshot browser, Search page, search overlay, and Image Cleanup.
- Pagination / load more: Notes (4 per page), Conversations (4), Clips (4), Imports (3), Favorites (4), with "Showing X of Y" footers and reset-on-filter behavior.
- Detail modals (notes, conversations, clips, imports, favorites, local files, config snapshots) now open at **90% × 90%** of the 1440×900 interface; Sync logs / confirm / privacy dialogs stay compact.
- Notes toolbar has an "Open in large editor" button (also available while editing) that opens the 90% note modal with full Read / Edit / Split / Save / Delete flow.
- Local files page stacks External files and Editor workspace vertically (no side-by-side columns); Vault uses the full content width; Settings cards are stacked vertically.
- Notes sticky filter bar now sticks flush to the top of the scroll area so scrolled content cannot leak above it.
- Prototype controls live in the topbar (or top-right on Onboarding) and no longer overlay content.
- Page headers follow one pattern on all pages: title first, uppercase eyebrow underneath, no subtitle paragraph.

> The Android view layer will get its own independent mobile prototype sharing the same logic layer — no shared UI code.
