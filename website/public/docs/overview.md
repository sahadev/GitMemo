# GitMemo Overview

GitMemo is a personal memory library for the AI era.

GitMemo stores user-owned memory in a Git repository, usually at `~/.gitmemo`. The repository contains clipboard records, screenshots, Markdown notes, AI conversations, plans, imported files, and synced editor configuration. Desktop is where you review and tidy records; CLI and MCP make the same files available to terminals and AI tools.

## What GitMemo Is

- A personal memory library for the AI era.
- An always-on memory recorder for clipboard text, screenshots, AI sessions, plans, and editor rules.
- A local Git repository of plain Markdown and assets.
- A Desktop curation console plus CLI, MCP server, and Android client.
- A way to capture Claude Code, Cursor, and Codex conversations into searchable Markdown where supported, and to save OpenCode sessions on demand with the /save command.
- An MCP server integration that lets compatible AI tools search, read, create notes, and trigger sync.

## What GitMemo Is Not

- It is not an npm package.
- It is not installed through npm, yarn, or pnpm global package commands.
- It is not an Obsidian plugin.
- It is not a cloud note service.
- It does not require a hosted Git remote.

## GitMemo 2.0 Desktop

GitMemo 2.0 is a ground-up rebuild of the desktop app on the same plain-text library.

- Architecture: one shared `gitmemo_core` (the same core as CLI and MCP), explicit global store domains + read-only hooks, commit-based cross-process `ChangeEvent` notifications over a local socket/pipe, and one data loop. There is no filesystem watcher and no per-page reload loop.
- Interface: Forest / Cream / Coral design system, unified shell, 11 routed views (Overview, Search, Notes, Conversations, Clips, Favorites, Imports, Editor config, Local files, Vault, Settings), 90% detail modals, consistent toolbars, and a dark theme.
- Onboarding: GitHub Device Flow, Gitee OAuth, manual Git remote with SSH key scan/generate and reachability test, local-only init, real init progress, and editor integrations (Claude Code, Cursor, Codex, OpenCode).
- Desktop capabilities: native Quick Paste window, system-wide global shortcuts, tray / close-to-tray / single-instance, launch at login, proxy environment, startup pull and capture, and a real update check.
- Compatibility: existing `~/.gitmemo` libraries remain compatible; 1.5+ state directories migrate; same CLI and MCP.
- Status: desktop 2.0 code is complete; packaging and signing are in progress. CLI and MCP remain on 1.x. Android 2.0 is an independent view-layer prototype sharing the same core and is not a production release yet; the existing Android client is 1.x.

## 2.0 vs 1.0 at a Glance

- Data flow: 1.0 pages kept local state and watched files (`files-changed`), reloading page by page. 2.0 uses one shared core, global store domains + read-only hooks, and commit-based `ChangeEvent` notifications (no file watcher).
- UI: 1.0 was a Mantine-based developer-style UI. 2.0 is a complete Forest / Cream / Coral design system.
- Setup: 2.0 adds full-window onboarding with real init steps, SSH key scan/generate, remote reachability test, local-only init, and editor integration selection.
- Data: both use plain Markdown at `~/.gitmemo`; existing libraries stay compatible and the CLI / MCP stay the same.

## Data Layout

Default repository path: `~/.gitmemo`

Common directories:

- `conversations/`: captured AI conversations.
- `notes/manual/`: long-form manuals, reports, and reusable docs.
- `notes/scratch/`: quick scratch notes.
- `clips/`: clipboard captures.
- `plans/`: implementation plans.
- `imports/`: imported files.
- `.metadata/`: local metadata and search indexes; not intended as primary user content.
