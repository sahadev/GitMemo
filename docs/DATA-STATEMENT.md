# Data & Storage Statement（数据与存储声明）

This document explains what GitMemo keeps in Git, what stays local under `.metadata/` or other ignored paths, and how the personal memory library positioning maps to storage on disk.

---

## English

### 1. Content in Git

Plain files under paths such as `conversations/`, `notes/`, `clips/`, `plans/`, `favorites/`, `imports/`, `claude-config/`, and `cursor-config/` are the tracked memory library. They are version-controlled with Git and pushed when you configure a remote. Git is the source of truth for tracked content. Layout matches the "Data structure" section in [README.md](../README.md) / [README_CN.md](../README_CN.md).

Not every capture has to reach the remote: clipboard screenshots stay out of Git by default and can be synced manually from their detail view. Sensitive clipboard entries sent to the local Vault are not part of the synced content.

### 2. What `.metadata/` is

Under the sync root (usually `~/.gitmemo/`), `.metadata/` holds device-local data that supports the app rather than user-authored content:

| Path | Purpose |
|------|---------|
| `.metadata/config.toml` | GitMemo runtime configuration (sync path, remote-related settings) |
| `.metadata/desktop_settings.toml` | Desktop preferences (clipboard capture, shortcuts, proxy, sensitive-content action) |
| `.metadata/index.db` | SQLite full-text search index and document metadata, rebuildable with `gitmemo reindex` |
| `.metadata/thumbnails/` | Local thumbnail cache generated for clipboard screenshots; safe to delete |
| `.metadata/pending_sync_images.json` | Local registry of screenshots waiting for manual sync |
| `.metadata/git-network.lock` | Cross-process Git network serialization helper |

`.metadata/` is ignored by the repository `.gitignore`; it is not committed and not pushed.

Desktop also stores local-only state outside the sync repo, such as `unread-state.json` under the app data directory. That state describes which files changed on this machine and never syncs.

### 3. Relation to "complete retention"

Complete retention refers to files that participate in your Git workflow: persisted, versioned, and auditable through Git. The search index and thumbnail cache are local helpers rebuilt from content; they are not the source of truth.

### 4. Other ignored paths

Paths such as `.ssh/`, `.backups/`, and `vault/` are ignored by design. Vault entries are local sensitive clipboard records and are not pushed. Treat these paths as local-only, not as tracked memory-library content.

---

## 中文

### 1. 由 Git 管理的内容

以下目录中的普通文件属于被跟踪的记忆库：`conversations/`、`notes/`、`clips/`、`plans/`、`favorites/`、`imports/`、`claude-config/`、`cursor-config/`。它们由 Git 版本化管理；配置远程仓库后会随 `push` 上传。Git 是这些内容的真实来源。目录结构见 [README_CN.md](../README_CN.md)「数据结构」。

不是所有捕获都必须进入远端：剪贴板截图默认不提交到 Git，可以在详情页手动同步；进入本地 Vault 的敏感剪贴板条目不参与同步。

### 2. `.metadata/` 是什么

在同步根目录（通常是 `~/.gitmemo/`）下，`.metadata/` 保存本机运行辅助数据，而不是用户主动编写的内容：

| 路径 | 用途 |
|------|------|
| `.metadata/config.toml` | GitMemo 运行配置（同步路径、远程相关设置） |
| `.metadata/desktop_settings.toml` | Desktop 偏好设置（剪贴板监听、快捷键、代理、敏感内容处理方式） |
| `.metadata/index.db` | SQLite 全文搜索索引与文档元数据，可用 `gitmemo reindex` 重建 |
| `.metadata/thumbnails/` | 为剪贴板截图生成的本地缩略图缓存，可安全删除 |
| `.metadata/pending_sync_images.json` | 待手动同步截图的本地登记表 |
| `.metadata/git-network.lock` | 跨进程 Git 网络操作串行化锁文件 |

`.metadata/` 已写入仓库的 `.gitignore`，不会提交，也不会推送到远程。

Desktop 还会在应用数据目录保存本地状态，例如 `unread-state.json`，只记录本机文件的新旧变化，不同步。

### 3. 与「完整保留」的关系

「完整保留」指纳入 Git 工作流、由 Git 持久化并可追溯的文件。搜索索引和缩略图缓存是由内容重新生成的本地辅助数据，不承担真实来源的角色。

### 4. 其他被忽略的目录

`.ssh/`、`.backups/`、`vault/` 等路径按设计不进入 Git。Vault 保存本地敏感剪贴板记录，不会推送。请把这些路径视为本机数据，不要当作已同步的记忆库内容。

---

*This statement may change as the product evolves; the repository code and READMEs are authoritative.*
*本声明随产品实现演进可能更新；以当前仓库代码与 README 为准。*
