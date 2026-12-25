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
