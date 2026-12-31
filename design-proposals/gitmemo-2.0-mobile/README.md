# GitMemo 2.0 · Android (Mobile) Prototype

An independent, offline, single-file interactive prototype of the **GitMemo 2.0 Android view layer**. It shares the logic model and visual identity with the desktop prototype — it does **not** reuse desktop layouts, chrome, or interaction patterns.

- **Open:** `design-proposals/gitmemo-2.0-mobile/index.html` in any modern browser. No network, build step, or external assets (icons are inline SVG, "screenshots" are inline SVG illustrations).
- **Logical viewport:** 393 × 852 inside a phone frame, scaled to fit the browser window.
- **Presentation:** at 1440 × 900 the prototype rail sits on the left, the phone in the middle, and a "Now viewing / Try this" inspector on the right. Below 1180 px the rail becomes a `Screens` drawer and the inspector hides; the phone scales down to any viewport.
- **English-only UI**, matching the desktop prototype.

## Prototype controls (outside the phone)

- **Left rail:** direct jumps to every onboarding step, app tab, detail view, and sheet (Quick note, Share text/image, Starred, SAF file picker, Sync logs). The active jump is highlighted as you navigate inside the phone.
- **Sync state:** `Synced / Unpushed / Syncing / Failed` switches the global sync state at any time; `Syncing` runs the real progress flow and finishes as `Synced`, `Failed` opens the Sync screen with error detail + log.
- **Reset prototype data:** restores demo content, sync state, and returns to Onboarding.
- **Right inspector:** explains the current screen and lists what to try. Not part of the phone UI.
- **Direct links:** `?screen=home|notes|library|conversations|imports|clips|search|sync|settings`, `?jump=<rail key>` (e.g. `?jump=sheet:picker`, `?jump=detail:edit`, `?jump=sync:failed`), `?step=github|gh_wait|repo|init_fail|gitee|manual|…`.

Inside the phone everything is tappable: bottom navigation, segmented Library tabs, filter chips, sort sheet, cards, back arrows, FABs, sheets, toasts with **Undo**, and form fields. `Esc` closes a sheet or goes back; `Enter/Space` activates card rows.

## Covered screens and flows

### Onboarding (V0)
- **Welcome:** forest hero, three principles, GitHub / Gitee / local-only / advanced HTTPS entry points.
- **GitHub (Device Flow, Custom Tabs concept):** large one-time code with copy feedback → mock Custom Tab consent page (`Authorize GitMemo` / `Simulate expired code` / close tab) → auth error with retry or "choose another way".
- **Gitee (own OAuth app):** callback URL (`gitmemo://oauth/gitee`) with copy, Client ID + secret fields with inline validation, "Use demo credentials", Custom Tab consent with Authorize / Deny / Cancel, denied state with retry.
- **Repository step:** signed-in account, "Use existing repository" (recommended) vs "Create a new private repository", switch account.
- **Initialization:** five labeled steps with progress bar and spinner/check states; **failure state** keeps completed steps, shows cause, retries from the failed step or goes back to repository options.
- **Success:** check mark, attached repository card, `Open GitMemo`; switching accounts restarts cleanly.
- **Local only:** explains app-private storage, no backup, Sync shows "Local only"; local init → app with Local-only sync banner; Sync offers **Connect a remote** (HTTPS flow that returns to Sync as Synced).
- **Advanced HTTPS + token:** URL/branch/token fields, "Use demo values", inline validation (HTTP/SSH rejected, short token rejected), "Test connection only", simulated 401 on obviously bad credentials, then init.
- **Auth result:** every wait state has cancel/back; tokens are only ever described as stored in Android Keystore.

### App shell
- 5-tab bottom navigation (M3-style active pill): **Home · Library · Clips · Search · Settings**. Library badge shows local unread count; badge clears as items are opened.
- Global sync status: dark sync banner on Home, compact sync pill in Library / Clips / Search / Settings app bars, opening the Sync screen.
- No desktop sidebar, topbar, tray, shortcuts, or keyboard hints. Android-style large-title headers, compact detail app bars, bottom sheets, FABs, segmented controls, chips, and safe-area bottom padding.

### Home (V1)
- Greeting with date eyebrow + avatar → Settings.
- Single global sync banner (state-aware: Synced / unpushed count / Syncing / Failed / Local only) → Sync.
- 2 × 2 stats: Notes, Conversations, Clips, Favorites. Counts update live when notes/clips/imports/conversations are added, deleted, or restored. Tiles jump to Notes, Conversations, Clips; Favorites opens the cross-type **Starred** sheet.
- Today's Review card (a note saved 21 Dec ≥ 7 days before the demo date) → note detail.
- Recent activity list → real objects; reflects deletions.
- Extended **Quick note** FAB.

### Library
Segmented control: **Notes / Conversations / Imports** (counts visible in each header pill).
- **Notes:** filters All / Manual / Scratch / Plan / Imported / ★ Starred, sort sheet (Recently updated / Title A–Z / Kind), search affordance in the app bar, unread dots, star toggles, path footer, load-more style footer copy, empty state per filter, round New note FAB.
- **Note detail:** rendered Markdown (headings, lists, blockquotes, inline code, code blocks), kind/starred chips, updated/source/editability line, path pill, Copy text / Copy path. Top app bar has coral **Edit** (only for editable notes), star, overflow.
  - **Plan** notes: no Edit button, gold read-only banner naming the capturing editor and original plan file; overflow → Delete asks with a checkbox "Also delete the original plan file".
  - **Imported Markdown** notes: editable (per confirmed §8.1) with a brown source banner naming the import origin.
  - **Editor:** full-screen, bottom navigation hidden; Write/Preview toggle; formatting toolbar (H, B, I, bullet/numbered list, quote, inline code, code block, link) that edits the selection; live character count; empty save rejected with a toast; Save returns to the reader with "Updated Just now" and queues a commit (global sync becomes unpushed); Cancel discards with a toast.
  - **Delete:** confirmation sheet → optimistic remove → toast **Undo** restores the note, counts, and favorites.
- **Conversations:** read-only list with All / Claude Code / Codex / ★ Starred chips, unread dots, source dots, message/model metadata. Detail: title, meta grid (source, messages, model, project, session, captured), path, transcript with USER/ASSISTANT labels and code blocks, "N earlier messages kept in the captured file", read-only chip, no Edit. Overflow: Copy path, Copy title, Star/Unstar, Delete → confirm (2.0 delete command) → Undo toast.
- **Imports:** All / ★ Starred chips + coral **Import files** button. Cards show file-type badge, name, type/size/date, source, and companion `.md` path. Detail is read-only: badge, chips, source/stored/companion rows, inline image preview for PNG/SVG, "no inline preview" explanation for PDF/DOCX, companion note rendered read-only. Delete confirms (original + companion, 2.0 command) → Undo toast.

### System file picker (SAF) and Imports flow
- **Import files** opens a bottom-sheet document picker ("Open from Files", `Files › Recent`, limit indicator).
- Files: `design-tokens.pdf`, `api-contract.yaml`, `meeting-notes.md`, `raw-export.zip`.
- Import runs through validating → importing → result:
  - PDF/YAML → added to Imports with generated companion note and path; counts and sync state update.
  - Markdown → routed to **Notes** as an editable `Imported` note ("Markdown imports become Notes, not Imports").
  - ZIP → rejected with `too_large` and an explicit reason. Raising **Import size limit** in Settings (to 20 MB) makes the ZIP importable on the next attempt — the limit is live, not decoration.
- Rejection sheet offers "Choose another file"; success offers "Done" / "Import another".

### Clips (V4, mobile scope)
- Honest mobile capture strip: "Shared to GitMemo — on Android, capture arrives through the share sheet" → opens share intake.
- Pending-screenshot strip ("2 screenshots are local only" + **Sync**) and per-card Pending sync / Synced chips; syncing commits and clears the pending count.
- Filters All / Text / Images / ★ Starred; search icon opens Search scoped to Clips.
- Feed: text cards (tracked `TEXT · CLIPBOARD` label, Redacted / Prompt / Code / Starred chips, monospace for code-like clips, tags, time, star) and image cards (header strip with kind + sync chip, inline SVG "screenshot" illustration, title/time/size/status, star).
- Detail: full text with redaction note, or full image preview with dimensions/size, KV rows (path, image, retention, tags), primary action (Copy text / Sync screenshot to Git / Copy path). Read-only on Android; overflow: copy, star, delete (removes immediately with Undo toast, pending count handled).
- No desktop batch bar, Image Cleanup, or multi-select.

### Search (V9, mobile)
- Full-screen tab: search field, type chips (All / Notes / Conversations / Clips / Imports), index footer.
- Empty query: rescue chips, recent searches, "Browse a section" tiles with live counts.
- Typing shows a short skeleton/loading state then highlighted results (title + snippet with `<mark>`), path and date; zero matches show a dedicated empty state with "Clear search" and "Search all types".
- Opening a result uses that object's native detail; Back returns to Search with query, type filter, and results preserved. Search covers live data (new notes, clips, imports) and all rich text.

### Sync (V12)
- States: **Synced**, **Unpushed** (n count), **Syncing** (live 4-step progress: connect → pull → push → index), **Failed**, plus **Local only** when no remote is configured.
- Hero card with state chip, repo chip, status title, sub-line, progress steps or Sync/Retry button, and security/conflict note.
- Counters: Unpushed, Dirty, Behind, pending Shots.
- Failure card: "Push rejected (non-fast-forward)" summary, explanation of fixed conflict policy (local wins, remote kept as `.conflict` copy), **View log**, **Copy details**, **Retry**.
- Detail rows: Remote (copy), Branch `main → origin/main`, Conflicts, Connection test ("Testing…" → "Reachable · 184 ms"), Sync logs count.
- **Sync logs** bottom sheet: timestamped monospace lines, error/warn/ok colors, Copy log, token-free note.
- Local-only state: no fake Sync button; "Connect a remote" opens the HTTPS onboarding flow and returns to Sync as Synced.
- Editing/saving/deleting/sharing locally moves Synced → Unpushed so the chip, Home banner, and Sync screen stay consistent. Sync now runs the global flow from anywhere and ends in Synced (or Unpushed if edits happened mid-sync).

### Settings (V10, mobile groups)
- **Account:** avatar, name, email, GitHub handle chip, Keystore token chip.
- **Sync & repository:** Remote (→ Sync), Branch + conflict summary, Sync logs (sheet), Access token (Keystore, no chevron).
- **Capture & preferences:** toggles for Commit screenshots automatically, Redact sensitive text, Sync failure notifications (copy reflects state immediately); Clip retention → sheet with usage bar (1.2 / 4 GB), 30-day text expiry, 4 GB quota, never-clean rules, last cleanup, **Clean up now** (busy → result, updates "Last cleanup"); Import size limit → radio sheet (1–20 MB, live in picker).
- **Language:** radio sheet English / 简体中文 (saves preference; prototype copy stays English and a toast says so).
- **About:** app version, CLI & MCP info sheet (runs on your computers, not Android), Check for updates sheet (Google Play, no desktop updater), Send feedback (copies address).
- **Sign out** with confirmation (token removed from Keystore; repository untouched) → returns to Welcome.
- Deliberately absent: Vault, Local files / Editor workspace, editor config snapshots, editor integration management, proxy, shortcuts, launch at login, tray, updater download, Image Cleanup.

### Sheets, dialogs, feedback
- **Quick note** bottom sheet: Scratch / Manual segment, optional title, body textarea, Template and Paste helpers (sample clipboard text), inline hint, disabled Save until non-empty, empty rejection toast; saving swaps to an inline success state with note preview, **View note**, **Done**.
- **Share intake** (`Shared to GitMemo`): text from Chrome (Save to Clips / Save as scratch note / Dismiss) and image from Screenshots (Save to Clips / Dismiss), with source card, preview, Received chip; saved state shows caption, preview, View / Done. Text → new text clip + queued commit; note → scratch note; image → image clip with Pending sync and +1 pending screenshot.
- **Starred** cross-type sheet, **sort / language / limit** radio sheets, **more** action sheets, **confirm** sheets (with optional checkbox), retention, log, CLI/update info, SAF picker (pick / importing / done / rejected).
- **Toasts** with Undo (notes, conversations, imports, clips, plan snapshot) or contextual actions; positioned above FABs.

## Android-specific design decisions

1. **Independent mobile view layer.** Bottom navigation, large-title headers, compact detail app bars, bottom sheets, segmented controls, chips, FAB, and touch-first lists — no desktop split panes, sidebars, toolbars, or keyboard hints. Shares only the logic-layer capabilities (stats, recent activity, review item, unified notes, lists/filters/sort, favorites, unread, sync status/logs, import/validation, share/capture, SAF, Keystore).
2. **OAuth via Custom Tabs.** GitHub keeps Device Flow with a pairing code; Gitee uses the user's own OAuth app with an app-link callback (`gitmemo://oauth/gitee`) instead of the desktop loopback. Both are rendered as a mock browser tab with consent scopes. Tokens are described as living in Android Keystore only.
3. **No SSH on Android.** Manual setup is HTTPS + token with branch; SSH scanning/generation stays on desktop. After a failed remote pull, completed steps are preserved and retried from the failure point.
4. **Capture through the OS, not the background.** No background clipboard polling, tray, or global shortcuts. Capture paths are system share intake (text/image), quick note, and SAF file imports. The Clips screen says this explicitly.
5. **SAF routing and validation.** Non-Markdown → Imports + companion `.md` (read-only on Android); Markdown → editable `Imported` Note; oversize → `too_large` rejection using the live import limit from Settings.
6. **Read-only boundaries on mobile.** Conversations are read-only (delete allowed with confirm + Undo). Plan notes are read-only snapshots with optional source deletion. Import companion notes and Clips are read-only on Android. Manual, scratch, and imported Markdown notes are editable (§8.1 lists `import-md` as editable).
7. **Global sync, single source.** One sync state drives Home banner, top-bar pills, Sync hero, counters, and rail state. Failures never block local edits; new local changes queue as Unpushed. Conflict policy is fixed and visible.
8. **Touch targets & ergonomics.** Primary buttons 48–50 px, icon buttons 44 px, list rows ≥ 50–58 px, bottom-nav items 58 px; chips/segmented controls are 38–40 px visually with expanded hit areas or container padding to ≥ 44 px. Bottom nav reserves 20 px safe area; sheets reserve 24 px; the editor hides bottom navigation and adds bottom padding for the gesture area.
9. **No decorative gradient slop.** Flat forest/cream/coral/sage/gold surfaces, restrained radii, 1 px hairlines, tracked uppercase eyebrows, one system sans-serif; monospace is reserved for logs, code, and paths. Image "screenshots" are hand-built inline SVG scenes in the same palette.

## Demo data and logic fidelity

- Summary totals match the desktop prototype (420 notes, 156 conversations, 1,280 clips, 38 favorites, 64 imports) while lists show a sample set with footers such as "Showing 8 sample notes of 420 in your library". Totals increment/decrement as you create, import, delete, and undo.
- Filters, sorting, and search run client-side in the prototype for instant feedback; the copy states these are logic-layer query parameters in the real app.
- Starring updates the favorites total and Starred sheet but deliberately does not flip the sync state (in the real logic layer favorites are committed; this prototype keeps sync transitions tied to content edits/share/import so reviewers can drive sync state predictably).
- Cleanup ("Clean up now") simulates a result and updates "Last cleanup" rather than removing seeded samples.
- Clipboard copying uses `navigator.clipboard` when available and always shows the copy toast (file:// contexts may block the real clipboard API).
- "2.0 new logic" touchpoints are visible where docs require them: Clip retention/cleanup, conversation delete + Undo, import delete (original + companion) + Undo.
- All state is in memory; reloading (or Reset prototype data) restores the seed.

## Scope exclusions (desktop-only in 2.0)

- Local files (ExternalFile / Editor workspace / anonymous files) and editor integration management.
- Editor config snapshots (AI Config) and their read-only browsers.
- Vault (encrypted local secrets) — not present in lists, settings, or empty states.
- Desktop proxy, global shortcuts, launch at login, tray, close-to-tray, desktop updater/changelog download, crash log viewer.
- Clips batch mode, **Image Cleanup** screen, Clip Cleaner gestures, multi-select "save as note".
- Quick Paste window, desktop DropZone, interactive Markdown fences demo, in-document editor find/replace bar, split preview.
- Conversation editing (desktop-only per §8.3) and Favorites as a standalone navigation view (represented by per-view ★ filters + Home Starred sheet).

## Open questions

1. **Gitee on Android:** should mobile require the user's own OAuth app credentials (as shown), or should a GitMemo-owned Gitee client be introduced? The prototype follows the docs' self-built OAuth app model with an app-link callback; the callback scheme needs final naming.
2. **Android local-only storage:** path/name and whether users can export or adopt a library stored elsewhere (SAF directory) later. Prototype uses app-private storage and explicitly warns there is no backup.
3. **Imported Markdown note editing on Android:** prototype allows it per §8.1/§8.3; if mobile should stay stricter (manual/scratch only), hide `Edit` for `kind=import` notes.
4. **Delete commands on mobile:** conversation/import delete rely on the planned 2.0 delete+undo commands. If those ship desktop-only initially, mobile should hide these items instead of confirming.
5. **Today's Review on mobile Home:** included as a lightweight reading prompt; confirm whether it should remain or move to a dedicated "Review" surface.
6. **Background sync & notifications:** prototype only triggers sync manually/after edits and shows a preference toggle for failure notifications. Real cadence (WorkManager constraints, Android 13+ notification permission) needs definition.
7. **Clip editing / "save as note":** mobile Clips are read-only; confirm whether turning a text clip into a scratch note (or editing its companion Markdown) is in the Android first release.
8. **Language switching:** the preference is saved, but prototype copy is English-only.

## Verification and known limitations

- Verified in headless Chrome via CDP (`1440 × 900`) with a scripted walkthrough and 100+ DOM assertions covering: full GitHub / Gitee / local-only / HTTPS onboarding flows plus error paths (validation, denied, expired, init failure + retry); Home; Quick note create → editor format → preview → save; Notes filters/sort; Plan read-only + checkbox delete + Undo; Conversations filter/detail/delete + Undo; Imports detail; SAF picker reject/import PDF/import Markdown; Clips filters/detail/sync single & pending/delete + Undo; Share text/image saved flows; Search loading/results/filter/empty/rescue/detail/back-preserves-query; Sync failed/log/copy/retry/syncing/synced/test/unpushed; Settings toggles/retention cleanup/language/limit/CLI/sign-out. Final run: **0 failed assertions, 0 JS exceptions**.
- Viewport checks: 1440 × 900, 1120 × 800 and 390 × 844 (true phone width via device emulation) scale the phone correctly; narrow layouts expose the `Screens` drawer.
- **Known limitations:** sample demo data (not wired to a real Git repository); clipboard writes may be blocked on `file://` (toasts still confirm); system back gesture / hardware back is not emulated (use in-app back, browser back is not intercepted, `Esc` works); sheets do not trap focus; state is not persisted across reloads; screenshots inside the phone are illustrative SVGs, not real capture outputs.
