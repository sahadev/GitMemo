# GitMemo

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![GitHub Release](https://img.shields.io/github/v/release/sahadev/GitMemo?logo=github&label=release)](https://github.com/sahadev/GitMemo/releases/latest)
[![GitHub Issues](https://img.shields.io/github/issues/sahadev/GitMemo?logo=github)](https://github.com/sahadev/GitMemo/issues)

[English](README.md) | [中文](README_CN.md)

> **GitMemo — your personal memory library for the AI era.**

GitMemo is a personal memory library for your computer. It quietly remembers the text you copy, screenshots you take, conversations you have with AI, plans you make, and notes you write. Everything is stored as plain files in a local folder you own, searchable from Desktop, CLI, and MCP, and readable by your AI tools.

The things worth keeping are scattered across clipboard buffers, screenshots, AI chat windows, terminal scrollback, editor rules, project plans, and downloads. GitMemo keeps them in one place you can open with any text editor and reuse from both sides: your own review and your AI tools.

It does three things:

1. **Remember it** — clipboard text and screenshots, AI conversations, plans, editor configuration, external files, and quick notes.
2. **Find it** — a local SQLite FTS5 search index, CLI, and an MCP server that lets Claude Code, Cursor, Codex, OpenCode, and other MCP-capable tools read and write the same memory library.
3. **Own it** — GitMemo Desktop is where you check what was remembered, filter and favorite items, turn clips into notes or plans, manage privacy, and sync through Git when you want it. Everything lives in plain files in a Git repository you control.

## Nine months in a real user's memory library

This is a real snapshot of the author's GitMemo memory library on 2026-12-25 18:26 (+08:00), after nine months of daily use with Desktop clipboard monitoring enabled. It shows what a memory library actually collects in the AI era:

| What it remembers | Volume | Breakdown |
|------|--------|----------|
| Clipboard text | 15,673 Markdown records | Links, code snippets, prompts, error messages, doc excerpts |
| Screenshots | 5,334 PNG files | AI answers, error dialogs, design mockups, chat screenshots, plus 48 other image/icon files |
| AI conversations | 772 | 319 Claude Code captures, 213 Codex captures, 240 saved Q&A summaries or other records |
| Notes | 958 Markdown files | 583 manuals, 258 scratch notes, 116 imported notes, 1 daily note |
| Plans | 148 | Plan-mode output, implementation steps, risks, next actions |
| Skills | 46 | 32 Claude skills (531 files) and 14 Cursor skills (420 files) |
| Editor AI configs | 1,007 files | Claude 585: CLAUDE.md 1, memory 6, project memory 47, skill files 531. Cursor 422: mcp.json 1, rule 1, skill files 420 |
| Favorites | 81 | 47 notes, 32 clips, 1 conversation, 1 external file |
| Git commits | 1,510 | Version history of the memory library |

Raw clips take 21,056 files and 1.2 GB. Monthly clipboard records from 2026-03 to 2026-12: 182 / 1,922 / 1,976 / 1,694 / 2,561 / 2,076 / 1,425 / 1,080 / 1,428 / 1,329.

The ratio matters: most files are automatic records, while notes and favorites stay small. GitMemo is built for that shape: recording stays automatic, curation stays selective, and both live in the same memory library.

## Install

### GitMemo Desktop (macOS and Windows)

1. Download from the [GitMemo download page](https://gitmemo.kakacut.cn/#downloads) or GitHub Releases.
2. **macOS**: use the `.dmg` (or `.app.tar.gz`). **Windows**: use the x64 setup `.exe`. Current Windows installers are unsigned; SmartScreen may warn you.
3. Finish initialization inside the app, or run the CLI installer and `gitmemo init` first.

> macOS builds are signed; if macOS blocks launch, treat it as an environment-specific issue and report it.
> Linux desktop installers are not published yet; use the CLI.

### CLI install (macOS and Linux)

```bash
bash <(curl -fsSL https://github.com/sahadev/GitMemo/raw/main/scripts/install.sh)
```

<details>
<summary>Manual download / build from source</summary>

Download the CLI binary for your platform from [GitHub Releases](https://github.com/sahadev/GitMemo/releases/latest) (`gitmemo-macos-aarch64`, `gitmemo-macos-x86_64`, `gitmemo-linux-x86_64`, `gitmemo-linux-aarch64`), then:

```bash
chmod +x gitmemo-macos-aarch64
sudo mv gitmemo-macos-aarch64 /usr/local/bin/gitmemo
```

Or build from source:

```bash
git clone https://github.com/sahadev/GitMemo.git
cd GitMemo
cargo install --path .
```

</details>

## Initialize

```bash
# Interactive setup: choose Claude Code / Cursor / Codex / OpenCode / all
gitmemo init

# Or choose explicitly
gitmemo init --editor claude
gitmemo init --editor cursor
gitmemo init --editor codex
gitmemo init --editor opencode
gitmemo init --editor all

# Language and storage
gitmemo init --lang zh
gitmemo init --lang en
gitmemo init --path /path/to/your/repo
```

Follow the prompts: choose editors, enter a Git remote URL or skip for local-only mode, and add the generated SSH public key to your repo's Deploy Keys if you use a remote.

## Desktop: where you look things up and tidy them

Desktop reads the same folder as the CLI (usually `~/.gitmemo`). Day to day it is where you check what was remembered, search it, and curate the small part worth keeping:

- Dashboard with recording status, sync state, recent items, and quick note
- Clipboard monitoring for text and screenshots, with sensitive-text redaction and local Vault
- Full-text search across conversations, notes, clips, plans, files, and config
- Markdown reading, editing, and PDF export for notes and manuals
- Favorites and multi-select cleanup for automatically saved clips
- Quick Paste window, global shortcuts, system tray, and desktop notifications
- Plans from Claude Code and Cursor imported into `plans/`
- Current desktop packages target **macOS** (Apple Silicon + Intel) and **Windows x64**

### What it remembers

| Source | Storage | Notes |
|--------|---------|-------|
| Clipboard text | `clips/YYYY-MM-DD/*.md` | Saved automatically when monitoring is on; short content and duplicates are filtered |
| Screenshots / clipboard images | `clips/YYYY-MM-DD/*-screenshot.md` + `.png` | Screenshots stay local until you choose to sync them from the detail view |
| AI conversations | `conversations/YYYY-MM/*.md` | Editor-specific capture below |
| Notes and manuals | `notes/manual/`, `notes/scratch/` | Human-curated content |
| Plans | `plans/` | Imported from Claude Code / Cursor Plan Mode |
| AI memory and rules | `claude-config/`, `cursor-config/` | Global instructions, memory, skills, rules, MCP config, project context |
| Imported files | `imports/` | Drag-and-drop files from Desktop |

## Editor capture

- **Claude Code**: `CLAUDE.md` instruction, PostToolUse hook, `/save` skill, session-log skill, and MCP server. Sessions can be saved by the hook or with `gitmemo capture`.
- **Cursor**: global Cursor rule, `/save` skill, session-log skill, `cds_sync` MCP tool, and MCP server. Use `/save` when the skill is available.
- **Codex**: read-only capture from local `~/.codex/history.jsonl` and session JSONL files via `gitmemo capture` (or Desktop's capture action). GitMemo does not inject Codex config or a `/save` skill.
- **OpenCode**: rules in `~/.config/opencode/AGENTS.md`, `/save` command, session-log skill, and MCP registration. OpenCode sessions are saved on demand through `/save` or MCP tools; they are not imported automatically.

To check Codex capture without writing files, run `gitmemo capture --dry-run` after a Codex session.

### AI preferences and rules

GitMemo syncs the user-authored preference and context files used by supported AI tools, not a model's hidden internal state. Examples include global `CLAUDE.md`, Claude memory and skills, Cursor rules and skills, OpenCode `AGENTS.md`/commands/skills, MCP config, and project memory. Once inside the memory library, they are searchable, versioned, and available to future sessions and devices.

## Verify it works

```bash
gitmemo note "hello world"
gitmemo status
```

If you see the note file and a Git commit, the local capture and sync paths are working.

## Commands

```
gitmemo init               # Initialize configuration
gitmemo status             # Show config and sync status
gitmemo sync               # Sync local changes to Git (commit + push)
gitmemo remote             # Show current remote repository
gitmemo remote <url>       # Set remote repository (enables sync)
gitmemo remote --remove    # Remove remote (switch to local-only)
gitmemo branch             # Show current sync branch
gitmemo branch main        # Switch sync branch to "main"
gitmemo note "quick note"  # Create a scratch note
gitmemo manual "Title"     # Create a manual
gitmemo search "docker"    # Full-text search conversations and notes
gitmemo recent             # List recent conversations
gitmemo capture            # Import Claude Code and Codex session logs
gitmemo stats              # Show statistics
gitmemo unpushed           # Show unpushed commits
gitmemo reindex            # Rebuild search index
gitmemo uninstall          # Remove configs (keeps data)
```

## MCP and AI tools

The GitMemo MCP server lets compatible AI tools search history, list recent items, read files, create notes or manuals, inspect stats, and trigger sync. MCP is part of the CLI/server integration, not the marketing website. The tool names and transport are documented in [docs/technical-architecture.md](docs/technical-architecture.md) and the generated machine-readable docs at `/llms.txt`.

## Data structure

```
~/.gitmemo/
├── conversations/          # Captured AI chats and Q&A summaries
│   └── YYYY-MM/
├── notes/
│   ├── manual/             # Long-form manuals and research docs
│   ├── scratch/            # Quick notes
│   └── daily/
├── clips/                  # Automatically saved clipboard records
│   └── YYYY-MM-DD/
├── plans/                  # Implementation plans
├── imports/                # Imported files
├── favorites/              # Favorited item records
├── claude-config/          # Claude instructions, memory, skills, project context
├── cursor-config/          # Cursor rules, skills, MCP config, project docs
├── vault/                  # Local sensitive clipboard entries (not synced)
└── .metadata/              # Local config, indexes, thumbnails (not synced)
```

Content files are plain Markdown and assets readable in any editor. `.metadata/` holds local configuration, the rebuildable SQLite search index, thumbnail cache, and other device-local helpers; see the [Data & storage statement](docs/DATA-STATEMENT.md). Tracked content stays in your Git repository after uninstalling the app.

## Supported editors

| Editor | Capture mechanism | Git sync | MCP |
|--------|-------------------|----------|-----|
| **Claude Code** | `CLAUDE.md`, hooks, `/save`, native logs | PostToolUse hook + `gitmemo capture` | `~/.claude.json` |
| **Cursor** | Cursor rules (`.mdc`) and skills | `cds_sync` MCP tool | `~/.cursor/mcp.json` |
| **Codex** | Native local logs under `~/.codex` | `gitmemo capture` | — |
| **OpenCode** | Rules, `/save` command, session-log skill in `~/.config/opencode/` | MCP tools (`gitmemo`) | `~/.config/opencode/opencode.json` |

## Uninstall

```bash
# Remove injected editor configs, keep content
gitmemo uninstall

# Remove configs and delete all data
gitmemo uninstall --remove-data
```

## Development

```bash
git clone https://github.com/sahadev/GitMemo.git
cd GitMemo
cargo build
cargo test
cargo run --help
```

Architecture rules for the desktop app live in [desktop/CLAUDE.md](desktop/CLAUDE.md). Product positioning and copy rules live in [docs/POSITIONING.md](docs/POSITIONING.md). The system design is described in [docs/technical-architecture.md](docs/technical-architecture.md).

## Special contribution

[Semantic Logic Modeling Skill](https://github.com/sahadev/semantic-logic-modeling-skill) contributed a practical method for turning branch-heavy rules, UI states, capture flows, and sync decisions into named predicates and controlled result functions. It helps keep business logic readable, moves complex decisions out of JSX, and gives future contributors and agents a clearer map of each branch before changing behavior.

## License

MIT

## Star History

<a href="https://star-history.com/#sahadev/GitMemo&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=sahadev/GitMemo&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=sahadev/GitMemo&type=Date&theme=light" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=sahadev/GitMemo&type=Date" />
  </picture>
</a>
