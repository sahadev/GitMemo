# GitMemo 定位与文案总纲

本文件是所有对外与对内物料的单一叙事来源：定位、目标用户、三层通俗表达、术语、事实边界与文案规则。README、官网、应用内文案、文档和发布说明都以本文件为准。

更新时间：2026-12-25。

## 一句话定位

**GitMemo，AI 时代的个人记忆库。**

English: **GitMemo — your personal memory library for the AI era.**

一句话解释：

- 中文：**自动记下你复制过、截过、聊过、写过的重要东西，随时找得到，也能让你的 AI 工具接着用；内容以普通文件保存在你自己的电脑里。**
- English: **GitMemo remembers the text you copy, screenshots you take, conversations you have with AI, and notes you write — searchable by you and readable by your AI tools, stored as plain files on your computer.**

## 目标用户

- 每天使用 Claude Code、Cursor、Codex、OpenCode 等 AI 工具和终端的开发者、产品与运营人员。
- 同时在多台设备、多个编辑器、多个 AI 工具之间切换，需要找回之前内容的人。
- 关心本地数据归属、纯文本可迁移性和 Git 版本历史的人。
- 已经在用剪贴板工具、截图工具或 AI 聊天记录，希望这些内容能被自己和 AI 再次检索的人。

## 通俗三层模型

对外使用「它帮你做三件事」：

1. **自动记下来（Remember it）**
   - 剪贴板文字与截图、AI 对话、计划、编辑器配置、外部文件、快记。
   - 这一层产出的是自动记录，不是已经整理好的知识。
2. **随时找得到（Find it）**
   - 本地 SQLite FTS5 搜索、CLI、MCP Server。
   - 人和 AI 工具都能查询、读取和写入；AI 工具可用 MCP 直接读取记忆库。
3. **数据归你（Own it）**
   - Desktop 用来查看记录、筛选、收藏、把片段整理成笔记或计划、管理隐私与 Vault。
   - 内容以普通 Markdown 与资产保存在本地 Git 仓库（通常 `~/.gitmemo`），远端 Git 是可选的备份与跨设备异步同步。

内部架构文档仍可使用「上下文层 / capture / index / curation」等术语，但所有对外物料的主品类名统一为 **AI 时代的个人记忆库**，不用「个人上下文层」「本地记忆助手」「第二大脑」等替代。

## 核心边界（我们是什么，不是什么）

- 是一个装在电脑上的个人记忆库；不是云端笔记服务，也不是实时多端同步 SaaS。
- Desktop 是查看与整理的控制台；不是通用笔记编辑器，不替代 Obsidian、Notion 等写作工具。
- 编辑器会话记录依赖各编辑器的原生机制（hooks、rules、MCP、本地日志）；Desktop 的剪贴板监听是本地进程内常驻能力。
- 本地 Git 仓库是数据载体；远端 Git 是可选的备份与跨设备同步手段，不要求联网才能使用本地能力。
- 只记录用户开启的能力范围；敏感剪贴板内容默认脱敏，可写入本地 Vault。
- 不写「永久保留」「永不丢失」「毫秒级」「比 X 快」等无法验证的绝对表述。
- 不拿具体竞品做未经核实的参数对比，用产品类别和边界说明差异。

## 事实边界

已经存在、可以写进物料的能力：

- Desktop 剪贴板监听（文本与截图）、自动刷新、系统通知、全局快捷键、托盘。
- 敏感内容自动脱敏、本地 Vault、可选是否把截图提交到 Git。
- 笔记（manual/scratch）、计划、收藏、导入文件、Markdown 阅读与编辑、PDF 导出。
- Claude Code、Cursor、Codex、OpenCode 的编辑器集成与保存方式。
- CLI、MCP 工具（搜索、读取、创建笔记/手册、统计、触发同步）。
- SQLite FTS5 全文索引、本地 Git 仓库、可选远端同步。
- Desktop（macOS、Windows）、Android 客户端、CLI。
- `clips/` 每月会持续累积自动记录；当前没有内置自动过期或容量配额，不要在现有物料里写成已有功能。若需要，以「路线图 / 设计原则」出现。

真实案例数据（截至 2026-12-25 18:26 +08:00，作者自己的记忆库）：

- clips：15,673 个 Markdown 自动记录、5,334 张截图、共 21,056 个文件、1.2 GB（另含 38 个 jpg、9 个 svg、1 个 ico）。
- 2026-03 到 2026-12 每月新增 clip：182 / 1,922 / 1,976 / 1,694 / 2,561 / 2,076 / 1,425 / 1,080 / 1,428 / 1,329。
- notes：958 个 Markdown（583 manual / 258 scratch / 116 imports / 1 daily）；conversations：772；plans：148；favorites：81；claude-config：585 个文件（含 32 个 skill、531 个 skill 文件）；cursor-config：422 个文件（含 14 个 skill、420 个 skill 文件）。
- Git 提交：1,510 次；`~/.gitmemo` 总大小 2.3 GB。

这组数据同时说明它能记录哪些 AI 时代内容：

| 类型 | 数量 | 细分 |
| --- | --- | --- |
| 剪贴板文字 | 15,673 条 | 链接、代码片段、Prompt、报错信息、文档摘录 |
| 截图 | 5,334 张 PNG | AI 回答、报错界面、设计稿、聊天截图 |
| Git 提交 | 1,510 次 | 记忆库的版本历史 |
| 编辑器 AI 配置 | 1,007 个文件 | Claude 585（skills 531、项目记忆 47、memory 6、CLAUDE.md 1）；Cursor 422（skills 420、rule 1、mcp.json 1） |
| 笔记 | 958 篇 | 583 手册、258 便签、116 导入笔记、1 日记 |
| AI 对话 | 772 段 | 319 Claude Code、240 保存的问答摘要或其他、213 Codex |
| 计划 | 148 份 | Plan Mode 产出、实施步骤、风险和下一步动作 |
| 收藏 | 81 条 | 笔记 47、剪贴板 32、对话 1、外部文件 1 |
| 其他图片/图标 | 48 个 | JPG 38、SVG 9、ICO 1 |
| Skills | 46 个 | Claude 32 个（531 文件）、Cursor 14 个（420 文件）；共 951 文件 |

引用这组数据时必须带快照时间，并说明这是作者自己的真实使用记录，不是行业统计或基准测试。

## 术语表

| 中文 | English | 含义 |
| --- | --- | --- |
| 个人记忆库 | personal memory library | 对外唯一主品类名 |
| 自动记下来 | remember it | 剪贴板、截图、AI 对话、计划、配置的常驻记录 |
| 随时找得到 | find it | 本地搜索、CLI、MCP |
| 数据归你 | own it | 普通文件 + 本地 Git 仓库 + 可选远端同步 |
| 自动记录 | automatic record | 自动保存、尚未整理的内容，如 clips 与导入文件 |
| 笔记 / 计划 / 收藏 | notes / plans / favorites | 人工整理并长期保留的内容 |
| 记忆库 | memory library | 对外提代 `~/.gitmemo` 时的说法；技术文档可写 context repository / 同步目录 |
| MCP | MCP | 首次出现写「MCP，让 Claude / Cursor / Codex / OpenCode 直接读写记忆库」，后文可简称 MCP |
| Git 仓库 | Git repository | 面向普通用户时解释为「存在你自己的电脑里，可选备份到 GitHub / Gitee」 |

## 文案规则

- 先写具体行为，再写抽象价值；能用例子说明就不堆形容词。
- 面向普通用户的句子优先用「记忆、记住、找得到、存在电脑里、写笔记」；「上下文」「采集层」「检索层」「所有权层」留在内部文档。
- 描述现状用现在时；未实现能力明确标为路线图，不写成现有功能。
- 中英文信息对等，同一段落不新增对方没有的事实。
- 真实案例必须带时间、范围和来源说明。
