# GitMemo 定位与文案总纲

本文件是所有对外与对内物料的单一叙事来源：定位、目标用户、三层模型、术语、事实边界与文案规则。README、官网、应用内文案、文档和发布说明都以本文件为准。

更新时间：2026-12-25。

## 一句话定位

**GitMemo 是本地常驻、Git 持有、人与 AI 共用的个人上下文层。**

English: **GitMemo is a local-first context layer that captures work context on your machine, keeps it in a Git repository you own, and makes it retrievable for you and your AI tools.**

Tagline：

- 中文：本地常驻的个人上下文层：为人和 AI 保存、检索、复用工作记忆。
- English: **Capture locally. Keep it in Git. Let you and your AI remember.**

## 目标用户

- 每天使用 Claude Code、Cursor、Codex、OpenCode 等 AI 工具和终端的开发者、产品与运营人员。
- 同时在多台设备、多个编辑器、多个 AI 工具之间切换，需要恢复工作上下文的人。
- 关心本地数据所有权、纯文本可迁移性和 Git 版本历史的人。
- 已经在用剪贴板工具、截图工具或 AI 聊天记录，但希望这些内容能被自己和 AI 再次检索的人。

## 三层模型

1. **采集层（Capture）**
   - 常驻、被动、低摩擦地收集工作上下文：剪贴板文本与截图、AI 会话、计划、编辑器规则与配置、外部文件、快记。
   - 这一层产出的是原始捕获（raw captures），不是已经整理好的知识。
2. **记忆与检索层（Memory & Retrieval）**
   - 本地 SQLite 索引、全文搜索、CLI、MCP Server。
   - 人和 AI 工具都能查询、读取和写入；AI 工具是一等消费者。
3. **整理与所有权层（Curation & Ownership）**
   - Desktop 控制台用于查看采集状态、筛选、检索、收藏、整理为笔记或计划、管理隐私与 Vault。
   - Git 仓库存放可移植的纯文本与资产，承担版本化、备份和跨设备异步同步。

## 核心边界（我们是什么，不是什么）

- 是常驻本地上下文采集器与检索层；不是云端笔记服务，也不是实时多端同步 SaaS。
- Desktop 是采集与整理控制台；不是通用笔记编辑器，不替代 Obsidian、Notion 等写作工具。
- 编辑器会话采集依赖各编辑器的原生机制（hooks、rules、MCP、本地日志）；Desktop 的剪贴板监听是本地进程内常驻能力。
- 本地 Git 仓库是数据载体；远端 Git 是可选的备份与跨设备同步手段，不要求联网才能使用本地能力。
- 只采集用户开启的能力范围；敏感剪贴板内容默认脱敏，可写入本地 Vault。

## 事实边界

已经存在、可以写进物料的能力：

- Desktop 剪贴板监听（文本与截图）、自动刷新、系统通知、全局快捷键、托盘。
- 敏感内容自动脱敏、本地 Vault、可选是否把截图提交到 Git。
- 笔记（manual/scratch）、计划、收藏、导入文件、Markdown 阅读与编辑、PDF 导出。
- Claude Code、Cursor、Codex、OpenCode 的编辑器集成与保存方式。
- CLI、MCP 工具（搜索、读取、创建笔记/手册、统计、触发同步）。
- SQLite FTS5 全文索引、本地 Git 仓库、可选远端同步。
- Desktop（macOS、Windows）、Android 客户端、CLI。
- `clips/` 每月会持续累积原始捕获；当前没有内置自动过期或容量配额，不要在现有物料里写成已有功能。若需要，以「路线图 / 设计原则」出现。

真实案例数据（截至 2026-12-25 17:28 +08:00，作者本机）：

- clips：15,664 个 Markdown 捕获、5,331 张截图、共 21,044 个文件、1.2 GB。
- 2026-03 到 2026-12 每月新增 clip：182 / 1,922 / 1,976 / 1,694 / 2,561 / 2,076 / 1,425 / 1,080 / 1,428 / 1,320。
- notes：957 个 Markdown；conversations：772；plans：148；favorites：81；claude-config：585 个文件；cursor-config：422 个文件。
- Git 提交：1,504 次；`~/.gitmemo` 总大小 2.3 GB。

引用这组数据时必须带快照时间，并说明这是作者本机的真实使用记录，不是行业统计或基准测试。

## 术语表

| 中文 | English | 含义 |
| --- | --- | --- |
| 个人上下文层 | Personal Context Layer | 产品类别，不使用「知识库」作为唯一称谓 |
| 本地常驻 | resident / local-first | Desktop 在本机运行并采集，不依赖云端服务 |
| 采集 | capture | 把剪贴板、会话、配置等上下文保存下来 |
| 原始捕获 | raw capture | 自动捕获、尚未整理的内容，如 clips 与导入文件 |
| 记忆与检索 | memory & retrieval | 索引、搜索、CLI、MCP |
| 整理 | curation | 人工筛选、收藏、转笔记/计划 |
| 上下文仓库 | context repo | 本地 Git 仓库 `~/.gitmemo` |
| 上下文 | context | 优先于泛泛的「知识」；具体内容可直接写对话、计划、配置、片段 |

## 文案规则

- 先写具体行为，再写抽象价值；能用例子说明就不堆形容词。
- 描述现状用现在时；未实现能力明确标为路线图，不写成现有功能。
- 不写「永久保留」「永不丢失」「毫秒级」「比 X 快」这类无法验证的绝对表述。
- 不拿具体竞品做未经核实的参数对比（体积、价格、能力），用产品类别和边界说明差异。
- 避免「第二大脑」「AI 赋能」「无缝」「一站式」「解锁」等套话。
- 中英文信息对等，同一段落不新增对方没有的事实。
- 真实案例必须带时间、范围和来源说明。
