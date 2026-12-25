# GitMemo

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![GitHub Release](https://img.shields.io/github/v/release/sahadev/GitMemo?logo=github&label=release)](https://github.com/sahadev/GitMemo/releases/latest)
[![GitHub Issues](https://img.shields.io/github/issues/sahadev/GitMemo?logo=github)](https://github.com/sahadev/GitMemo/issues)

[English](README.md) | [中文](README_CN.md)

> **本地常驻，Git 持有，让你和 AI 都能记住。**

GitMemo 是一个本地常驻、Git 持有、人与 AI 共用的个人上下文层。它在本机安静运行，把容易丢失的工作上下文保存为纯文本与资产，放进你自己控制的 Git 仓库，并通过 Desktop、CLI 和 MCP 让这些内容可检索、可复用。

工作上下文散落在太多短暂的地方：剪贴板、截图、AI 聊天窗口、终端滚动区、编辑器规则、项目计划和下载目录。GitMemo 给这些材料一个长期可查的位置，用任何文本编辑器都能打开，也同时服务于你自己和你的 AI 工具。

产品由三层组成：

1. **采集层**：剪贴板文本与截图、AI 会话、计划、编辑器配置、外部文件和快记。
2. **记忆与检索层**：本地 SQLite FTS5 索引、全文搜索、CLI 与 MCP Server，让 AI 工具可以读写同一份上下文。
3. **整理与所有权层**：Desktop 是控制台，用来查看采集状态、筛选、收藏、把原始捕获整理成笔记或计划、管理隐私，以及按需通过 Git 同步。

## 一台真实机器，九个月之后

以下是作者本机在 2026-12-25 17:28 (+08:00) 的真实快照，开启了 Desktop 剪贴板监听：

| 项目 | 数据 |
|------|------|
| 剪贴板捕获 | 15,664 个 Markdown clip + 5,331 张截图（共 21,044 个文件，1.2 GB） |
| 笔记 | 957 个 Markdown 文件 |
| AI 对话 | 772 |
| 计划 | 148 |
| 收藏 | 81 |
| 编辑器 AI 配置 | Claude 585 个文件，Cursor 422 个文件 |
| Git 提交 | 1,504 次 |

2026-03 到 2026-12 每月新增剪辑：182 / 1,922 / 1,976 / 1,694 / 2,561 / 2,076 / 1,425 / 1,080 / 1,428 / 1,320。

这组比例很重要：绝大多数文件是被动采集的原始上下文，笔记和收藏只占很小的比例。GitMemo 就是为这种形态设计的：常驻采集保存原始上下文，Desktop、搜索和 MCP 让这些内容不必手动归档也能被找到和复用。

## 安装

### GitMemo Desktop（macOS 与 Windows）

1. 从 [GitMemo 下载页](https://gitmemo.kakacut.cn/#downloads) 或 GitHub Releases 下载安装包。
2. **macOS** 使用 `.dmg`（或 `.app.tar.gz`）；**Windows** 使用 x64 安装包 `.exe`。当前 Windows 安装包未签名，SmartScreen 可能给出提示。
3. 在应用内完成初始化，或先安装 CLI 并运行 `gitmemo init`。

> macOS 版本已签名；如果系统仍然拦截启动，请按环境问题反馈。
> Linux 桌面安装包暂未发布，可以使用 CLI。

### CLI 安装（macOS 与 Linux）

```bash
bash <(curl -fsSL https://github.com/sahadev/GitMemo/raw/main/scripts/install.sh)
```

<details>
<summary>手动下载 / 从源码构建</summary>

从 [GitHub Releases](https://github.com/sahadev/GitMemo/releases/latest) 下载对应平台的 CLI 二进制（`gitmemo-macos-aarch64`、`gitmemo-macos-x86_64`、`gitmemo-linux-x86_64`、`gitmemo-linux-aarch64`），然后：

```bash
chmod +x gitmemo-macos-aarch64
sudo mv gitmemo-macos-aarch64 /usr/local/bin/gitmemo
```

或者从源码构建：

```bash
git clone https://github.com/sahadev/GitMemo.git
cd GitMemo
cargo install --path .
```

</details>

## 初始化

```bash
# 交互式初始化：选择 Claude Code / Cursor / Codex / OpenCode / 全部
gitmemo init

# 或直接指定
gitmemo init --editor claude
gitmemo init --editor cursor
gitmemo init --editor codex
gitmemo init --editor opencode
gitmemo init --editor all

# 语言与存储路径
gitmemo init --lang zh
gitmemo init --lang en
gitmemo init --path /path/to/your/repo
```

按提示选择编辑器、填写 Git 远程地址或跳过进入纯本地模式；使用远程仓库时，把生成的 SSH 公钥加入仓库的 Deploy Keys。

## Desktop 是采集控制台

Desktop 与 CLI 读取同一个同步目录，通常是 `~/.gitmemo`。日常使用中，它负责查看采集了什么、搜索内容，以及整理值得长期保留的那一小部分：

- 仪表盘：采集状态、同步状态、最近上下文和快记
- 剪贴板监听：捕获文本与截图，敏感内容自动脱敏，支持本地 Vault
- 全文搜索：覆盖对话、笔记、剪贴板、计划、文件和配置
- Markdown 阅读、编辑与 PDF 导出
- 收藏与多选清理原始捕获
- 快速粘贴窗口、全局快捷键、系统托盘和桌面通知
- 自动导入 Claude Code 与 Cursor 的计划到 `plans/`
- 当前桌面安装包面向 **macOS**（Apple Silicon + Intel）和 **Windows x64**

### 会采集什么

| 来源 | 存储位置 | 说明 |
|------|----------|------|
| 剪贴板文本 | `clips/YYYY-MM-DD/*.md` | 开启监听后自动捕获；短内容和重复内容会被过滤 |
| 截图 / 剪贴板图片 | `clips/YYYY-MM-DD/*-screenshot.md` + `.png` | 截图默认留在本地，可在详情页选择同步 |
| AI 对话 | `conversations/YYYY-MM/*.md` | 见下方编辑器接入说明 |
| 笔记与手册 | `notes/manual/`、`notes/scratch/` | 人工整理内容 |
| 计划 | `plans/` | 从 Claude Code / Cursor 的计划模式导入 |
| AI 记忆与规则 | `claude-config/`、`cursor-config/` | 全局指令、记忆、skills、rules、MCP 配置与项目上下文 |
| 导入文件 | `imports/` | 通过 Desktop 拖拽导入 |

## 编辑器采集

- **Claude Code**：通过 `CLAUDE.md` 指令、PostToolUse Hook、`/save` skill、会话日志 skill 和 MCP Server 接入。会话可由 Hook 保存，也可以运行 `gitmemo capture`。
- **Cursor**：通过全局 Cursor rule、`/save` skill、会话日志 skill、`cds_sync` MCP 工具和 MCP Server 接入。有对应 skill 时使用 `/save`。
- **Codex**：以只读方式从本机 `~/.codex/history.jsonl` 和会话 JSONL 文件导入，使用 `gitmemo capture` 或 Desktop 的捕获操作。GitMemo 不向 Codex 注入配置，也不安装 `/save` skill。
- **OpenCode**：在 `~/.config/opencode/AGENTS.md` 写入规则，安装 `/save` 命令和会话日志 skill，并注册 MCP。OpenCode 会话通过 `/save` 或 MCP 工具按需保存，不会自动导入。

想在不写入文件的情况下验证 Codex 捕获，可以在 Codex 会话后运行 `gitmemo capture --dry-run`。

### AI 偏好作为工作上下文

GitMemo 同步的是用户自己编写的偏好与上下文文件，不是模型隐藏的内部状态。例如全局 `CLAUDE.md`、Claude memory 与 skills、Cursor rules 与 skills、OpenCode 的 `AGENTS.md`/commands/skills、MCP 配置和项目记忆。它们进入上下文仓库后，会变得可搜索、有版本记录，并能用于未来的会话和设备。

## 验证是否工作

```bash
gitmemo note "hello world"
gitmemo status
```

看到笔记文件和新的 Git 提交，说明本地捕获与同步链路正常。

## 命令

```
gitmemo init               # 初始化配置
gitmemo status             # 查看配置与同步状态
gitmemo sync               # 同步本地改动到 Git（commit + push）
gitmemo remote             # 查看当前远程仓库
gitmemo remote <url>       # 设置远程仓库（启用同步）
gitmemo remote --remove    # 移除远程仓库（切回纯本地）
gitmemo branch             # 查看当前同步分支
gitmemo branch main        # 切换同步分支到 "main"
gitmemo note "quick note"  # 创建一条便签
gitmemo manual "Title"     # 创建一篇手册
gitmemo search "docker"    # 全文搜索对话和笔记
gitmemo recent             # 列出最近的对话
gitmemo capture            # 导入 Claude Code 与 Codex 会话日志
gitmemo stats              # 查看统计信息
gitmemo unpushed           # 查看未推送提交
gitmemo reindex            # 重建搜索索引
gitmemo uninstall          # 移除配置（保留数据）
```

## MCP 与 AI 工具

GitMemo MCP Server 让兼容的 AI 工具搜索历史、列出最近条目、读取文件、创建便签或手册、查看统计并触发同步。MCP 属于 CLI/服务端集成，不在官网里运行。工具名和传输方式见 [docs/technical-architecture.md](docs/technical-architecture.md) 以及 `/llms.txt` 生成的机器可读文档。

## 数据结构

```
~/.gitmemo/
├── conversations/          # 捕获的 AI 对话与问答摘要
│   └── YYYY-MM/
├── notes/
│   ├── manual/             # 长期手册、调研与设计文档
│   ├── scratch/            # 快速便签
│   └── daily/
├── clips/                  # 原始剪贴板捕获
│   └── YYYY-MM-DD/
├── plans/                  # 执行计划
├── imports/                # 导入的文件
├── favorites/              # 收藏记录
├── claude-config/          # Claude 指令、记忆、skills、项目上下文
├── cursor-config/          # Cursor rules、skills、MCP 配置、项目文档
├── vault/                  # 本地敏感剪贴板条目（不同步）
└── .metadata/              # 本地配置、索引、缩略图（不同步）
```

内容文件都是普通 Markdown 与资产，可用任意编辑器打开。`.metadata/` 保存本地配置、可重建的 SQLite 搜索索引、缩略图缓存和其他本机辅助数据，详见 [数据与存储声明](docs/DATA-STATEMENT.md)。卸载应用后，已被 Git 跟踪的内容仍保留在仓库中。

## 支持的编辑器

| 编辑器 | 采集方式 | Git 同步 | MCP |
|--------|----------|----------|-----|
| **Claude Code** | `CLAUDE.md`、hooks、`/save`、本机会话日志 | PostToolUse Hook + `gitmemo capture` | `~/.claude.json` |
| **Cursor** | Cursor rules（`.mdc`）与 skills | `cds_sync` MCP 工具 | `~/.cursor/mcp.json` |
| **Codex** | `~/.codex` 下的本机日志 | `gitmemo capture` | — |
| **OpenCode** | `~/.config/opencode/` 下的规则、`/save`、会话日志 skill | MCP 工具（`gitmemo`） | `~/.config/opencode/opencode.json` |

## 卸载

```bash
# 移除注入的编辑器配置，保留内容
gitmemo uninstall

# 移除配置并删除全部数据
gitmemo uninstall --remove-data
```

## 开发

```bash
git clone https://github.com/sahadev/GitMemo.git
cd GitMemo
cargo build
cargo test
cargo run --help
```

桌面端架构约束见 [desktop/CLAUDE.md](desktop/CLAUDE.md)，定位与文案总纲见 [docs/POSITIONING.md](docs/POSITIONING.md)，系统设计见 [docs/technical-architecture.md](docs/technical-architecture.md)。

## 特别贡献

[Semantic Logic Modeling Skill](https://github.com/sahadev/semantic-logic-modeling-skill) 为 GitMemo 的重构提供了一套把复杂分支规则、UI 状态、采集流程和同步决策拆成具名谓词与受控结果函数的方法。它让业务逻辑更容易阅读，把复杂判断从 JSX 中移出，也让后续贡献者和代理在修改行为前能看清每个分支的含义。

## 许可证

MIT

## Star History

<a href="https://star-history.com/#sahadev/GitMemo&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=sahadev/GitMemo&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=sahadev/GitMemo&type=Date&theme=light" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=sahadev/GitMemo&type=Date" />
  </picture>
</a>
