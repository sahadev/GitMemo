# GitMemo

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![GitHub Release](https://img.shields.io/github/v/release/sahadev/GitMemo?logo=github&label=release)](https://github.com/sahadev/GitMemo/releases/latest)
[![GitHub Issues](https://img.shields.io/github/issues/sahadev/GitMemo?logo=github)](https://github.com/sahadev/GitMemo/issues)

[English](README.md) | [中文](README_CN.md)

> **Capture locally. Keep it in Git. Let you and your AI remember.**

GitMemo is a local-first context layer for you and your AI tools. It runs quietly on your machine, captures the working context you would otherwise lose, keeps it as plain files in a Git repository you own, and makes it searchable through Desktop, CLI, and MCP.

Working context lives in too many short-lived places: clipboard buffers, screenshots, AI chat windows, terminal scrollback, editor rules, project plans, downloaded files. GitMemo gives that material a durable home you can inspect with any text editor and reuse from both sides: your own review and your AI tools.

The product is built around three layers:

1. **Capture** — clipboard text and screenshots, AI conversations, plans, editor configuration, external files, and quick notes.
2. **Memory and retrieval** — a local SQLite FTS5 index, full-text search, CLI, and an MCP server that lets AI tools read and write the same context.
3. **Curation and ownership** — GitMemo Desktop is the control surface for viewing captures, filtering, favoriting, turning raw captures into notes or plans, managing privacy, and syncing through Git when you want it.

## One real machine, nine months in

This is a snapshot from the author's own daily machine on 2026-12-25 17:28 (+08:00), with Desktop clipboard monitoring enabled:

| Item | Volume |
|------|--------|
| Clipboard captures | 15,664 Markdown clips + 5,331 screenshots (21,044 files, 1.2 GB) |
| Notes | 957 Markdown files |
| AI conversations | 772 |
| Plans | 148 |
| Favorites | 81 |
| Editor AI configs | 585 Claude files, 422 Cursor files |
| Git commits | 1,504 |

Monthly clipboard captures from 2026-03 to 2026-12: 182 / 1,922 / 1,976 / 1,694 / 2,561 / 2,076 / 1,425 / 1,080 / 1,428 / 1,320.

The ratio matters: most files are passive captures, while notes and favorites are deliberately small. GitMemo is designed for that shape — resident capture keeps the raw context, and the Desktop app plus search and MCP make it useful without requiring manual filing.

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

## Desktop as the capture console

Desktop reads the same sync directory as the CLI (usually `~/.gitmemo`). Day to day it is where you check what was captured, search it, and curate the small part worth keeping:

- Dashboard with capture status, sync state, recent context, and quick note
- Clipboard monitoring for text and screenshots, with sensitive-text redaction and local Vault
- Full-text search across conversations, notes, clips, plans, files, and config
- Markdown reading, editing, and PDF export for notes and manuals
- Favorites and multi-select cleanup for raw captures
- Quick Paste window, global shortcuts, system tray, and desktop notifications
- Plans from Claude Code and Cursor imported into `plans/`
- Current desktop packages target **macOS** (Apple Silicon + Intel) and **Windows x64**

### What gets captured

| Source | Storage | Notes |
|--------|---------|-------|
| Clipboard text | `clips/YYYY-MM-DD/*.md` | Auto-captured when monitoring is on; short content and duplicates are filtered |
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

### AI preferences as working context

GitMemo syncs the user-authored preference and context files used by supported AI tools, not a model's hidden internal state. Examples include global `CLAUDE.md`, Claude memory and skills, Cursor rules and skills, OpenCode `AGENTS.md`/commands/skills, MCP config, and project memory. Once inside the context repo, they are searchable, versioned, and available to future sessions and devices.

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
├── clips/                  # Raw clipboard captures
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
