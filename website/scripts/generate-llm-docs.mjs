import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const websiteDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const rootDir = resolve(websiteDir, '..')
const publicDir = resolve(websiteDir, 'public')
const docsDir = resolve(publicDir, 'docs')

function read(path) {
  return readFileSync(resolve(rootDir, path), 'utf8')
}

function rootVersion() {
  const match = read('desktop/src-tauri/Cargo.toml').match(/^version = "([^"]+)"/m)
  if (!match) throw new Error('Failed to read desktop/src-tauri/Cargo.toml version')
  return match[1]
}

function writePublic(path, content) {
  const target = resolve(publicDir, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, `${content.trim()}\n`)
}

function writeDoc(name, content) {
  writePublic(`docs/${name}`, content)
}

const version = rootVersion()
const versionTag = `v${version}`
const androidAbi = 'arm64-v8a'
const androidApk = `gitmemo-android-${versionTag}-${androidAbi}-release.apk`
const windowsInstaller = `gitmemo-windows-${versionTag}-x64-setup.exe`
const stableWindowsInstaller = 'gitmemo-windows-x64-setup.exe'
const baseUrl = 'https://gitmemo.kakacut.cn'
const githubUrl = 'https://github.com/sahadev/GitMemo'

mkdirSync(docsDir, { recursive: true })

writePublic('llms.txt', `
# GitMemo

GitMemo is a personal memory library for the AI era. It remembers the text you copy, screenshots you take, AI conversations, plans, notes, and editor configuration as plain files in a Git repository the user controls, then exposes them through Desktop, CLI, and MCP.

GitMemo 2.0 is the new desktop app: a ground-up rebuild on the shared \`gitmemo_core\` with a Forest / Cream / Coral visual system. Desktop 2.0 is code-complete; packaging and signing are in progress. CLI and MCP remain on 1.x and share the same core. The existing ~/.gitmemo library stays compatible.

Use these machine-readable pages before answering questions about GitMemo:

- Product overview: ${baseUrl}/docs/overview.md
- Correct installation methods: ${baseUrl}/docs/install.md
- Downloads and package names: ${baseUrl}/docs/downloads.md
- Android client facts: ${baseUrl}/docs/android.md
- Git sync and token setup: ${baseUrl}/docs/sync.md
- MCP capabilities: ${baseUrl}/docs/mcp.md
- Full project README page: ${baseUrl}/readme/
- English README source: ${baseUrl}/docs/readme-en.md
- Chinese README source: ${baseUrl}/docs/readme-zh.md
- Structured facts JSON: ${baseUrl}/docs/facts.json

Important facts:

- Do not claim that GitMemo is installed with npm, yarn, or pnpm. There is no supported JavaScript package-manager install command for GitMemo.
- CLI install uses the official shell installer: bash <(curl -fsSL ${githubUrl}/raw/main/scripts/install.sh)
- macOS Desktop installers are published in GitHub Releases. Windows x64 Desktop is published on the GitMemo website as a setup .exe.
- Android APK is published at ${baseUrl}/mobile/${androidApk}
- Windows x64 installer is published at ${baseUrl}/desktop/windows/${stableWindowsInstaller}
- Current Android APK ABI: ${androidAbi}
- Current version from Cargo.toml: ${versionTag}
- GitMemo 2.0 is a new desktop app (Tauri 2 + React + shared gitmemo_core). Desktop 2.0 is code-complete; packaging and signing are in progress. Builds are published through GitHub Releases as they become available. CLI and MCP remain on 1.x.
- 2.0 vs 1.0: 1.0 desktop pages kept local state and watched files (files-changed) with per-page reloads. 2.0 uses one shared gitmemo_core (same core as CLI and MCP), explicit global store domains + read-only hooks, and commit-based cross-process ChangeEvent notifications (no file watcher). 2.0 replaces the Mantine UI with the Forest / Cream / Coral design system, a unified shell, 11 routed views, 90% detail modals, real onboarding, and a dark theme.
- GitMemo 2.0 keeps existing ~/.gitmemo plain Markdown libraries compatible; 1.5+ state directories migrate; same CLI and MCP. Desktop 2.0 rebuilds the desktop capabilities on the shared-core shell: native Quick Paste window, system-wide global shortcuts, tray / close-to-tray / single-instance, launch at login, proxy env, startup pull/capture, and a real update check.
- Android 2.0 is an independent view-layer prototype sharing the same core and is not a production release yet. The Android APK listed above is the existing 1.x client.
- Real usage snapshot (author's memory library, 2026-12-25 18:26 +08:00): 15,673 clipboard text records, 5,334 screenshots, 958 notes (583 manuals / 258 scratch / 116 imports / 1 daily), 772 AI conversations (319 Claude Code / 213 Codex / 240 saved summaries or other), 148 plans, 46 skills (32 Claude / 14 Cursor), 1,007 editor AI config files (Claude 585 / Cursor 422), 81 favorites.
- GitMemo data lives by default in ~/.gitmemo.
- Remote Git sync is optional.
- Desktop can use SSH remote URLs. Mobile sync uses HTTPS remote URLs with an access token.
- MCP tools are provided by the GitMemo CLI/server integration, not by the marketing website.
- GitMemo runs resident clipboard capture inside the Desktop app; there is no cloud sync service. Remote Git sync is optional and asynchronous.
`)

writeDoc('overview.md', `
# GitMemo Overview

GitMemo is a personal memory library for the AI era.

GitMemo stores user-owned memory in a Git repository, usually at \`~/.gitmemo\`. The repository contains clipboard records, screenshots, Markdown notes, AI conversations, plans, imported files, and synced editor configuration. Desktop is where you review and tidy records; CLI and MCP make the same files available to terminals and AI tools.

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

- Architecture: one shared \`gitmemo_core\` (the same core as CLI and MCP), explicit global store domains + read-only hooks, commit-based cross-process \`ChangeEvent\` notifications over a local socket/pipe, and one data loop. There is no filesystem watcher and no per-page reload loop.
- Interface: Forest / Cream / Coral design system, unified shell, 11 routed views (Overview, Search, Notes, Conversations, Clips, Favorites, Imports, Editor config, Local files, Vault, Settings), 90% detail modals, consistent toolbars, and a dark theme.
- Onboarding: GitHub Device Flow, Gitee OAuth, manual Git remote with SSH key scan/generate and reachability test, local-only init, real init progress, and editor integrations (Claude Code, Cursor, Codex, OpenCode).
- Desktop capabilities: native Quick Paste window, system-wide global shortcuts, tray / close-to-tray / single-instance, launch at login, proxy environment, startup pull and capture, and a real update check.
- Compatibility: existing \`~/.gitmemo\` libraries remain compatible; 1.5+ state directories migrate; same CLI and MCP.
- Status: desktop 2.0 code is complete; packaging and signing are in progress. CLI and MCP remain on 1.x. Android 2.0 is an independent view-layer prototype sharing the same core and is not a production release yet; the existing Android client is 1.x.

## 2.0 vs 1.0 at a Glance

- Data flow: 1.0 pages kept local state and watched files (\`files-changed\`), reloading page by page. 2.0 uses one shared core, global store domains + read-only hooks, and commit-based \`ChangeEvent\` notifications (no file watcher).
- UI: 1.0 was a Mantine-based developer-style UI. 2.0 is a complete Forest / Cream / Coral design system.
- Setup: 2.0 adds full-window onboarding with real init steps, SSH key scan/generate, remote reachability test, local-only init, and editor integration selection.
- Data: both use plain Markdown at \`~/.gitmemo\`; existing libraries stay compatible and the CLI / MCP stay the same.

## Data Layout

Default repository path: \`~/.gitmemo\`

Common directories:

- \`conversations/\`: captured AI conversations.
- \`notes/manual/\`: long-form manuals, reports, and reusable docs.
- \`notes/scratch/\`: quick scratch notes.
- \`clips/\`: clipboard captures.
- \`plans/\`: implementation plans.
- \`imports/\`: imported files.
- \`.metadata/\`: local metadata and search indexes; not intended as primary user content.
`)

writeDoc('install.md', `
# GitMemo Installation

This page is the canonical machine-readable install reference for GitMemo.

## Do Not Use npm, yarn, or pnpm

GitMemo is not distributed as an npm CLI package. There is no supported npm, yarn, or pnpm global install command for GitMemo. The supported CLI path is the official shell installer below, or building from source with Cargo.

## CLI Install

On macOS and Linux, use the official installer script:

\`\`\`bash
bash <(curl -fsSL ${githubUrl}/raw/main/scripts/install.sh)
\`\`\`

The script detects the platform and downloads the matching CLI binary from GitHub Releases.

Supported CLI binaries published in GitHub Releases:

- \`gitmemo-macos-aarch64\`
- \`gitmemo-macos-x86_64\`
- \`gitmemo-linux-x86_64\`
- \`gitmemo-linux-aarch64\`

On Windows, build the CLI from source with Cargo unless a release explicitly attaches a Windows CLI binary.

If no binary matches the platform, build from source:

\`\`\`bash
git clone ${githubUrl}.git
cd GitMemo
cargo install --path .
\`\`\`

## Initialize

\`\`\`bash
gitmemo init
gitmemo init --editor claude
gitmemo init --editor cursor
gitmemo init --editor codex
gitmemo init --editor all
gitmemo init --lang zh
gitmemo init --path /path/to/your/repo
\`\`\`

## Verify

\`\`\`bash
gitmemo note "hello world"
gitmemo status
\`\`\`

## Desktop Installers

Download Desktop installers from GitMemo download page or GitHub Releases:

${githubUrl}/releases/latest

Use the \`.dmg\` or \`.app.tar.gz\` asset for the appropriate Mac architecture. For Windows 10/11 x64, use the setup \`.exe\` from ${baseUrl}/desktop/windows/${stableWindowsInstaller}. Current Windows installers are unsigned and may show a SmartScreen warning.

### GitMemo 2.0 Desktop

GitMemo 2.0 Desktop (macOS) is the new desktop app built on the shared \`gitmemo_core\`. Desktop 2.0 code is complete; packaging and signing are in progress, and builds are published through GitHub Releases as they become ready.

Build from source:

\`\`\`bash
git clone ${githubUrl}.git
cd GitMemo/desktop-2.0
pnpm install
pnpm tauri build
\`\`\`

Existing 1.x desktop packages remain available through GitHub Releases and the download docs.
`)

writeDoc('downloads.md', `
# GitMemo Downloads

Current source version: ${versionTag}

## Official Links

- Website: ${baseUrl}/
- GitHub repository: ${githubUrl}
- GitHub Releases: ${githubUrl}/releases/latest

## Android APK

- APK URL: ${baseUrl}/mobile/${androidApk}
- APK filename: ${androidApk}
- ABI: ${androidAbi}
- Package type: release APK

The Android release published on the website is arm64-v8a only. This is the mainstream ABI for modern 64-bit Android phones.

## Desktop

## Desktop 2.0

- New desktop app on the shared \`gitmemo_core\`: Forest / Cream / Coral design system, real onboarding, Quick Paste, Vault, 11 routed views, dark theme.
- Status: code complete; packaging and signing in progress. Builds are published through GitHub Releases as they become available.
- Build from source: \`git clone ${githubUrl}.git && cd GitMemo/desktop-2.0 && pnpm install && pnpm tauri build\`
- Compatibility: existing \`~/.gitmemo\` libraries remain compatible; same CLI and MCP.

## Desktop 1.x (existing packages)

Desktop packages are published through GitHub Releases when available.

- Apple Silicon: look for a GitMemo desktop DMG or app archive for aarch64 / Apple Silicon.
- Intel: look for a GitMemo desktop DMG or app archive for x86_64 / Intel.
- Windows: setup \`.exe\` for Windows 10/11 x64.
  - Stable URL: ${baseUrl}/desktop/windows/${stableWindowsInstaller}
  - Versioned filename: ${windowsInstaller}
  - Note: current Windows installers are unsigned and may show a SmartScreen warning.

Note: Android 2.0 is an independent view-layer prototype sharing the same core, not a production release. The Android APK listed above is the existing 1.x client.

## CLI

On macOS and Linux, install with:

\`\`\`bash
bash <(curl -fsSL ${githubUrl}/raw/main/scripts/install.sh)
\`\`\`

On Windows, build the CLI from source with Cargo unless a release explicitly attaches a Windows CLI binary.
`)

writeDoc('android.md', `
# GitMemo Android

GitMemo Android is the mobile client for the GitMemo personal memory library.

## Current APK

- URL: ${baseUrl}/mobile/${androidApk}
- Filename: ${androidApk}
- ABI: ${androidAbi}
- Version: ${versionTag}

## Mobile Capabilities

The Android client is intended for:

- Viewing existing GitMemo content.
- Creating and editing notes.
- Importing files and images into the GitMemo repository.
- Saving mobile content into the same Git-backed memory library.
- Syncing through an HTTPS Git remote using an access token.

## Mobile Limitations

- Android does not provide the same desktop clipboard monitoring workflow.
- AI editor integrations are desktop/CLI-side features, not mobile AI chat features.
- Mobile sync does not depend on system Git or SSH.

## Remote Sync on Android

Android uses:

- HTTPS Git remote URL.
- Access token with read/write permission for the GitMemo data repository.

For GitHub, create a fine-grained personal access token and grant Contents: Read and write permission for the target GitMemo data repository.

For Gitee or GitLab, create a personal/access token with read and write access to the target repository.
`)

writeDoc('sync.md', `
# GitMemo Git Sync

GitMemo stores content in a local Git repository. A remote Git repository is optional.

Default local path: \`~/.gitmemo\`

## Local-only Mode

Users can use GitMemo without any hosted Git remote. In this mode, content remains local.

## Desktop and CLI Remote Sync

Desktop and CLI can use normal Git workflows. SSH remote URLs are supported on desktop/CLI when SSH keys are available.

Typical commands:

\`\`\`bash
gitmemo remote
gitmemo remote <url>
gitmemo remote --remove
gitmemo sync
gitmemo unpushed
\`\`\`

## Mobile Remote Sync

Mobile uses HTTPS remote URLs with an access token.

Do not tell mobile users that only an SSH URL is required. Mobile sync should be described as HTTPS URL plus token.

## Token Guidance

GitHub:

- Create a fine-grained personal access token.
- Grant Contents: Read and write permission to the GitMemo data repository.

Gitee/GitLab:

- Create a personal/access token.
- Grant read/write access to the target repository.

Existing tokens are stored in local app configuration and can be replaced by entering a new token.
`)

writeDoc('mcp.md', `
# GitMemo MCP

GitMemo provides MCP tools through the GitMemo CLI/server integration.

## Tools

- \`cds_search\`: search saved conversations and notes.
- \`cds_recent\`: list recent saved items.
- \`cds_read\`: read a file from the GitMemo repository.
- \`cds_note\`: create a scratch note.
- \`cds_manual\`: create or append a manual document.
- \`cds_stats\`: return repository statistics.
- \`cds_sync\`: commit and push local changes.

## Time Metadata

When notes are created through GitMemo's MCP tools, GitMemo writes timestamps using the local current time. For manual notes, frontmatter includes \`created\` and \`updated\` timestamps. For scratch notes, frontmatter includes a full \`date\` timestamp.

If an AI tool writes files directly without using GitMemo MCP tools, timestamp quality depends on that tool's file-writing behavior. Prefer GitMemo MCP tools for notes that should have GitMemo-managed metadata and sync behavior.

## Storage Paths

- Scratch notes: \`notes/scratch/\`
- Manual documents: \`notes/manual/\`
`)

writeDoc('readme-en.md', read('README.md'))
writeDoc('readme-zh.md', read('README_CN.md'))

writeDoc('facts.json', JSON.stringify({
  name: 'GitMemo',
  description: 'Personal memory library for the AI era: remembers clipboard text, screenshots, AI conversations, plans, notes, and editor configuration as local plain files for people and AI tools.',
  version: versionTag,
  website: baseUrl,
  repository: githubUrl,
  install: {
    unsupported: [
      'npm global package install',
      'yarn global package install',
      'pnpm global package install',
    ],
    cli: `bash <(curl -fsSL ${githubUrl}/raw/main/scripts/install.sh)`,
    source: `git clone ${githubUrl}.git && cd GitMemo && cargo install --path .`,
  },
  desktop: {
    platforms: ['macOS Apple Silicon', 'macOS Intel', 'Windows x64'],
    windowsInstaller: {
      filename: windowsInstaller,
      stableUrl: `${baseUrl}/desktop/windows/${stableWindowsInstaller}`,
      signed: false,
      note: 'Current Windows installers are unsigned and may show a SmartScreen warning.',
    },
  },
  desktop2: {
    version: '2.0.0',
    stack: 'Tauri 2, React 19, shared gitmemo_core',
    platforms: ['macOS Apple Silicon'],
    status: 'code complete; packaging and signing in progress',
    views: 11,
    onboarding: [
      'GitHub Device Flow',
      'Gitee OAuth',
      'manual Git remote with SSH key scan/generate and reachability test',
      'local-only init',
      'editor integrations (Claude Code, Cursor, Codex, OpenCode)',
    ],
    sharedCore: 'gitmemo_core — same core as CLI and MCP; commit-based ChangeEvent notifications; no filesystem watcher',
    buildFromSource: `git clone ${githubUrl}.git && cd GitMemo/desktop-2.0 && pnpm install && pnpm tauri build`,
    compatibility: 'Existing ~/.gitmemo Markdown libraries remain compatible; 1.5+ state directories migrate; same CLI and MCP.',
    android2: 'Independent view-layer prototype sharing the same core; not a production release yet. Existing Android client is 1.x.',
  },
  android: {
    abi: androidAbi,
    filename: androidApk,
    url: `${baseUrl}/mobile/${androidApk}`,
    sync: 'HTTPS remote URL plus access token',
  },
  data: {
    defaultPath: '~/.gitmemo',
    directories: ['conversations', 'notes/manual', 'notes/scratch', 'clips', 'plans', 'imports'],
  },
  mcpTools: ['cds_search', 'cds_recent', 'cds_read', 'cds_note', 'cds_manual', 'cds_stats', 'cds_sync'],
}, null, 2))

console.log(`Generated LLM docs for GitMemo ${versionTag}`)
