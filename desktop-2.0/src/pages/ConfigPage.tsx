import { useEffect, useRef, useState } from "react";
import ContentModal from "../components/content/ContentModal";
import Markdown from "../components/content/Markdown";
import {
  Badge,
  Button,
  CheckIcon,
  ChevronDownIcon,
  ConfigIcon,
  CopyIcon,
  EmptyState,
  ExportIcon,
  FolderIcon,
  Input,
  MoreIcon,
  RefreshIcon,
  SearchIcon,
  SegmentedControl,
  Select,
  Spinner,
  StarIcon,
  XIcon,
  type BadgeTone,
  type SegmentedOption,
} from "../components/ui";
import {
  useAppMeta,
  useAutoLoadMore,
  useClickOutside,
  useContentDetail,
  useDebouncedValue,
  useEditorConfig,
  useExternalFiles,
  useGitSync,
  useIntegrations,
  useKeyboardShortcuts,
  useMenuKeyboardNav,
  usePage,
  usePlatformFlags,
  useTimedCopy,
  useToast,
  type ContentItem,
  type ContentSort,
  type EditorConfigFilter,
  type EditorConfigFolder,
  type IntegrationStatus,
  useShortcutSettings,
  useDocumentPrint,
} from "../hooks";
import "./config.css";

const SORT_OPTIONS: Array<{ label: string; value: ContentSort }> = [
  { label: "Updated", value: "updated" },
  { label: "Created", value: "created" },
  { label: "Title", value: "title" },
];

const FOLDER_OPTIONS: Array<SegmentedOption<EditorConfigFolder>> = [
  { value: "claude-config", label: "Claude Code" },
  { value: "cursor-config", label: "Cursor" },
];

interface CategoryTab {
  id: string;
  label: string;
  /**
   * Backend `query` string used to narrow the folder list to this section.
   * `list_content` only supports a single substring filter over path + content,
   * so section tabs are mapped to distinctive path fragments from the real
   * `claude-config/` / `cursor-config/` snapshot layout.
   */
  query: string;
}

const CLAUDE_TABS: CategoryTab[] = [
  { id: "memory", label: "Memory", query: "/memory/" },
  { id: "skills", label: "Skills", query: "/skills/" },
  { id: "config", label: "Config", query: "claude-config/settings.json" },
  { id: "rules", label: "Rules", query: "claude-config/CLAUDE.md" },
  { id: "docs", label: "Docs", query: "docs/" },
];

const CURSOR_TABS: CategoryTab[] = [
  { id: "rules", label: "Rules", query: "cursor-config/rules/" },
  { id: "mcp", label: "MCP", query: "cursor-config/mcp.json" },
  { id: "skills", label: "Skills", query: "/skills/" },
  { id: "docs", label: "Docs", query: "docs/" },
];

const MARKDOWN_EXTENSIONS = new Set(["md", "markdown", "mdx", "mdc", "txt", "text"]);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function tabsFor(folder: EditorConfigFolder): CategoryTab[] {
  return folder === "cursor-config" ? CURSOR_TABS : CLAUDE_TABS;
}

function categoryQuery(folder: EditorConfigFolder, tabId: string): string {
  const tabs = tabsFor(folder);
  return (tabs.find((tab) => tab.id === tabId) ?? tabs[0]).query;
}

function fileName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function fileExtension(path: string): string {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function isMarkdownPath(path: string): boolean {
  return MARKDOWN_EXTENSIONS.has(fileExtension(path));
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function parseDate(value?: string | null, ts?: number): Date | null {
  if (value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (typeof ts === "number" && ts > 0) {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

function formatShortDate(value?: string | null, ts?: number): string {
  const date = parseDate(value, ts);
  if (!date) return "—";
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((todayStart - dateStart) / 86400000);
  if (dayDiff === 0) {
    return `Today ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  }
  if (dayDiff === 1) return "Yesterday";
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function formatLongDate(value?: string | null, ts?: number): string {
  const date = parseDate(value, ts);
  if (!date) return "—";
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function joinLibraryPath(libraryDir: string, relPath: string): string {
  const trimmed = libraryDir.trim().replace(/[\\/]+$/, "");
  if (!trimmed) return "";
  const sep = trimmed.includes("\\") && !trimmed.includes("/") ? "\\" : "/";
  const rel = relPath.replace(/^[\\/]+/, "").split("/").join(sep);
  return `${trimmed}${sep}${rel}`;
}

function integrationStatusMeta(item: IntegrationStatus): { label: string; tone: BadgeTone } {
  if (!item.connected) return { label: "Not configured", tone: "neutral" };
  if (item.id === "codex") return { label: "Read-only capture", tone: "config" };
  if (item.id === "opencode") return { label: "Save on demand", tone: "config" };
  return { label: "Connected", tone: "success" };
}

function integrationPresentation(item: IntegrationStatus): {
  mark: string;
  coral: boolean;
  hint: string;
} {
  switch (item.id) {
    case "claude":
      return { mark: "C", coral: false, hint: "~/.claude → claude-config/" };
    case "cursor":
      return { mark: "C", coral: true, hint: "~/.cursor → cursor-config/" };
    case "opencode":
      return { mark: "O", coral: false, hint: "~/.config/opencode → AGENTS.md" };
    case "codex":
      return { mark: "X", coral: true, hint: "~/.codex → read-only capture" };
    default:
      return {
        mark: item.label.trim().charAt(0).toUpperCase() || "E",
        coral: false,
        hint: item.id,
      };
  }
}

export default function ConfigPage() {
  const printDocument = useDocumentPrint();
  const shortcuts = useShortcutSettings();
  const editor = useEditorConfig();
  const content = useContentDetail();
  const integrations = useIntegrations();
  const { syncing, syncNow } = useGitSync();
  const { showToast } = useToast();
  const { setPage } = usePage();
  const platformFlags = usePlatformFlags();
  const appMeta = useAppMeta();
  const { revealPath } = useExternalFiles();
  const { copied, copyText } = useTimedCopy<"path" | "full">({ resetDelay: 1500 });

  const [subTab, setSubTab] = useState<string>(() => {
    const tabs = tabsFor(editor.folder);
    return tabs.find((tab) => tab.query === editor.filter.query)?.id ?? tabs[0].id;
  });
  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput, 220);
  const lastSearchRef = useRef("");
  const [activePath, setActivePath] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [starBusy, setStarBusy] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const bootstrappedRef = useRef(false);
  const browserRef = useRef<HTMLDivElement | null>(null);
  const menuAnchorRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useMenuKeyboardNav(menuOpen, () => setMenuOpen(false));
  useClickOutside(menuAnchorRef, () => setMenuOpen(false), menuOpen);

  const tabs = tabsFor(editor.folder);
  const activeTab = tabs.find((tab) => tab.id === subTab) ?? tabs[0];
  const activeTabQueryRef = useRef(activeTab.query);
  activeTabQueryRef.current = activeTab.query;
  const folderLabel = editor.folder === "cursor-config" ? "Cursor" : "Claude Code";
  const revealLabel =
    platformFlags.os === "macos"
      ? "Reveal in Finder"
      : platformFlags.os === "windows"
        ? "Reveal in Explorer"
        : "Reveal in File Manager";

  /* Page bootstrap: load the current snapshot folder, integrations and library path once. */
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    const initialTabs = tabsFor(editor.folder);
    const initialTab =
      initialTabs.find((tab) => tab.query === editor.filter.query) ?? initialTabs[0];
    const params: Partial<EditorConfigFilter> = { folder: editor.folder };
    if (editor.filter.query !== initialTab.query) params.query = initialTab.query;
    void editor.load(params);
    void integrations.load();
    if (appMeta.status === "idle") void appMeta.load();
    // Bootstrapping is intentionally once per mount; hooks actions are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      content.closeContent();
    },
    [content.closeContent],
  );

  /* Debounced backend search overrides the section query while text is present. */
  useEffect(() => {
    const next = debouncedSearch.trim();
    if (next === lastSearchRef.current) return;
    lastSearchRef.current = next;
    if (next) {
      void editor.load({ query: next });
    } else {
      void editor.load({ query: activeTabQueryRef.current });
    }
  }, [debouncedSearch, editor.load]);

  const { sentinelRef } = useAutoLoadMore({
    hasMore: editor.hasMore,
    loading: editor.loading || editor.loadingMore,
    loadingMore: editor.loadingMore,
    onLoadMore: editor.loadMore,
  });

  const activeSearch = searchInput.trim() ? debouncedSearch.trim() : "";
  const searchActive = Boolean(activeSearch);
  const visibleTotal = Math.max(editor.total, editor.items.length);
  const initialLoading = (editor.loading || editor.status === "idle") && editor.items.length === 0;
  const integrationsLoading =
    (integrations.loading || integrations.status === "idle") && integrations.items.length === 0;

  const activeItem = activePath
    ? editor.items.find((item) => item.path === activePath) ?? null
    : null;
  const detail = content.detail;
  const detailPath = detail?.path ?? activePath ?? "";
  const metaPath = detail?.path ?? activePath ?? "";
  const modalOpen = activePath !== null;
  const detailLoading = !detail && (content.status === "loading" || content.status === "idle");
  const detailError =
    !detail && content.status === "error"
      ? content.error ?? "Couldn't load this snapshot."
      : null;
  const refreshError = detail && content.status === "error" ? content.error : null;
  const metaSize = detail?.sizeBytes ?? activeItem?.sizeBytes ?? 0;
  const metaModifiedAt = detail?.modifiedAt ?? activeItem?.modifiedAt;
  const metaModifiedTs = detail?.modifiedTs ?? activeItem?.modifiedTs;
  const sourceLabel =
    detail?.source || (detailPath.startsWith("cursor-config/") ? "Cursor" : "Claude Code");
  const modalTitle = fileName(detailPath) || detail?.title?.trim() || "Snapshot";
  const isStarred = Boolean(detail?.starred ?? activeItem?.starred);
  const allowPdf = Boolean(
    detail && detail.exists && !detail.isBinary && isMarkdownPath(detailPath),
  );
  const libraryDir = appMeta.appMeta?.libraryDir?.trim() || "";
  const detailFullPath = libraryDir && metaPath ? joinLibraryPath(libraryDir, metaPath) : "";

  const handleRefreshAll = async () => {
    if (refreshingAll) return;
    setRefreshingAll(true);
    try {
      await Promise.all([editor.refresh(), integrations.refresh()]);
    } finally {
      setRefreshingAll(false);
    }
  };

  const handleSyncSnapshot = async () => {
    if (syncing) return;
    try {
      const count = await editor.syncEditorConfigSnapshots();
      showToast(
        count > 0
          ? `Snapshots synced from ${count} editor${count === 1 ? "" : "s"}`
          : "No local editor config found to sync",
        { tone: count > 0 ? "success" : "default" },
      );
    } catch (error) {
      showToast(`Snapshot sync failed: ${errorMessage(error)}`, { tone: "error" });
    }
  };

  const handleRefreshIntegrations = async () => {
    if (integrations.updating) return;
    await integrations.refresh();
  };

  const handleIntegrationToggle = async (item: IntegrationStatus) => {
    if (integrations.updating) return;
    const action = item.connected ? "disconnect" : "connect";
    try {
      const result = await integrations.updateIntegration(item.id, action);
      const changed = result.connected !== item.connected;
      const message =
        result.message === "enabled"
          ? `${item.label} connected`
          : result.message === "disabled"
            ? `${item.label} disconnected`
            : result.message ||
              `${item.label} ${result.connected ? "connected" : "disconnected"}`;
      showToast(message, { tone: changed ? "success" : "default" });
    } catch (error) {
      showToast(`Could not update ${item.label}: ${errorMessage(error)}`, { tone: "error" });
    }
  };

  const handleFolderChange = async (next: EditorConfigFolder) => {
    if (next === editor.folder) return;
    lastSearchRef.current = "";
    setSearchInput("");
    const nextTab = tabsFor(next)[0];
    setSubTab(nextTab.id);
    // `setEditorConfigFolder` reloads on its own only while the slice is active
    // and keeps the current query; switch the category query in the same request.
    if (editor.status === "idle") {
      await editor.setFolder(next);
      await editor.load({ folder: next, query: nextTab.query });
    } else if (nextTab.query === editor.filter.query) {
      await editor.setFolder(next);
    } else {
      await editor.load({ folder: next, query: nextTab.query });
    }
  };

  const handleSubTabChange = async (nextId: string) => {
    const searching = Boolean(searchInput.trim());
    if (nextId === activeTab.id && !searching) return;
    lastSearchRef.current = "";
    setSearchInput("");
    if (nextId !== activeTab.id) setSubTab(nextId);
    const nextQuery = categoryQuery(editor.folder, nextId);
    if (nextQuery === editor.filter.query) return;
    await editor.load({ query: nextQuery });
  };

  const clearSearch = () => {
    lastSearchRef.current = "";
    setSearchInput("");
    const query = activeTab.query;
    if (editor.filter.query !== query) void editor.load({ query });
  };

  const toggleStarredOnly = () => {
    void editor.load({ starredOnly: !editor.starredOnly });
  };

  const handleSortChange = (value: ContentSort) => {
    void editor.load({ sort: value });
  };

  const viewFolderSnapshots = (folder: EditorConfigFolder) => {
    if (folder !== editor.folder) void handleFolderChange(folder);
    browserRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const openSnapshot = (item: ContentItem) => {
    setMenuOpen(false);
    setStarBusy(false);
    setActivePath(item.path);
    void content.openContent(item.path);
  };

  const closeDetailModal = () => {
    setMenuOpen(false);
    setStarBusy(false);
    content.closeContent();
    setActivePath(null);
  };

  const handleModalClose = () => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    closeDetailModal();
  };

  const handleRefreshDetail = async () => {
    if (!activePath) return;
    await content.refreshContent();
  };

  const toggleStar = async () => {
    if (!metaPath || starBusy) return;
    const next = !isStarred;
    setStarBusy(true);
    try {
      await content.setContentFavorite(next);
      showToast(next ? "Added to favorites" : "Removed from favorites", { tone: "success" });
    } catch (error) {
      showToast(`Could not update favorite: ${errorMessage(error)}`, { tone: "error" });
    } finally {
      setStarBusy(false);
    }
  };

  const handleCopyPath = async (pathValue: string) => {
    if (!pathValue) return;
    const ok = await copyText(pathValue, "path");
    if (ok) showToast("Path copied", { tone: "success" });
  };

  const handleCopyFullPath = async () => {
    setMenuOpen(false);
    if (!metaPath) return;
    if (!detailFullPath) {
      const ok = await copyText(metaPath, "full");
      if (ok) showToast("Library folder not loaded · relative path copied");
      return;
    }
    const ok = await copyText(detailFullPath, "full");
    if (ok) showToast("Full path copied", { tone: "success" });
  };

  const handleReveal = async () => {
    setMenuOpen(false);
    if (!metaPath) return;
    if (!detailFullPath) {
      showToast("Library folder is not available yet", { tone: "error" });
      return;
    }
    try {
      await revealPath(detailFullPath);
      showToast("Revealed in file manager", { tone: "success" });
    } catch (error) {
      showToast(`Couldn't reveal file: ${errorMessage(error)}`, { tone: "error" });
    }
  };

  const handleExportPdf = () => {
    setMenuOpen(false);
    showToast("Export PDF isn't available in this build · use your system print dialog");
  };

  useKeyboardShortcuts(
    [
      {
        shortcut: shortcuts.refreshSelected,
        handler: () => {
          void handleRefreshDetail();
        },
        enabled: modalOpen && !menuOpen,
      },
    ],
    { enabled: modalOpen },
  );

  const emptyTitle = searchActive
    ? "No snapshot files match"
    : editor.starredOnly
      ? "No starred snapshot files"
      : "No snapshot files";
  const emptyDescription = searchActive
    ? `Nothing matches “${searchInput.trim() || activeSearch}” in ${folderLabel} snapshots. Clear the search or choose another section.`
    : editor.starredOnly
      ? "Nothing matches the Starred filter in this section. Clear the filter to browse all snapshot files."
      : `No ${folderLabel} snapshot files in ${activeTab.label}. Sync the snapshot from your editor, or choose another section to browse.`;
  const emptyAction = searchActive ? (
    <Button variant="soft" size="sm" onClick={clearSearch}>
      Clear search
    </Button>
  ) : editor.starredOnly ? (
    <Button variant="soft" size="sm" onClick={() => void editor.load({ starredOnly: false })}>
      Show all files
    </Button>
  ) : (
    <Button
      variant="soft"
      size="sm"
      leadingIcon={<RefreshIcon className="ico" />}
      loading={syncing}
      disabled={syncing}
      onClick={() => void handleSyncSnapshot()}
    >
      Sync snapshot
    </Button>
  );

  const renderIntegrationCard = (item: IntegrationStatus, index: number) => {
    const presentation = integrationPresentation(item);
    const status = integrationStatusMeta(item);
    const busy = integrations.updating === item.id;
    const anyBusy = Boolean(integrations.updating);
    const connectedFolder =
      item.id === "claude"
        ? ("claude-config" as const)
        : item.id === "cursor"
          ? ("cursor-config" as const)
          : null;
    return (
      <div
        className={`config-card config-integration-card${item.connected ? "" : " is-off"}`}
        key={item.id || `${item.label}-${index}`}
      >
        <div className="config-head">
          <div className="config-title">
            <div className={`config-mark${presentation.coral ? " coral" : ""}`}>
              {presentation.mark}
            </div>
            <div>
              <h3>{item.label}</h3>
              <span>{presentation.hint}</span>
            </div>
          </div>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        <p className="config-integration-summary">
          {item.summary || "No status details are available for this editor."}
        </p>
        <div className="config-foot config-integration-foot">
          <span>
            {integrations.loadedAt
              ? `Checked ${formatShortDate(integrations.loadedAt)}`
              : "Not checked yet"}
          </span>
          <div className="config-integration-actions">
            {connectedFolder ? (
              <button
                type="button"
                className="link-btn"
                onClick={() => viewFolderSnapshots(connectedFolder)}
              >
                View files →
              </button>
            ) : null}
            <Button
              variant="soft"
              size="sm"
              loading={busy}
              disabled={!busy && anyBusy}
              onClick={() => void handleIntegrationToggle(item)}
            >
              {item.connected ? "Disconnect" : "Connect"}
            </Button>
          </div>
        </div>
      </div>
    );
  };

  const renderDetailToolbar = () => (
    <div className="detail-toolbar in-modal" role="toolbar" aria-label="Snapshot detail toolbar">
      <span className="dt-title">
        {modalTitle}
        <small>{[sourceLabel, metaPath].filter(Boolean).join(" · ")}</small>
      </span>
      <div className="dt-spacer" />
      <button
        type="button"
        className="dt-btn"
        title="Refresh (⌘R)"
        aria-label="Refresh snapshot"
        disabled={content.loading}
        onClick={() => void handleRefreshDetail()}
      >
        <RefreshIcon className="ico" />
      </button>
      <button
        type="button"
        className={`dt-btn${isStarred ? " is-active" : ""}`}
        title={isStarred ? "Remove from favorites" : "Add to favorites"}
        aria-label={isStarred ? "Remove from favorites" : "Add to favorites"}
        aria-pressed={isStarred}
        disabled={starBusy || !metaPath || detailLoading}
        onClick={() => void toggleStar()}
      >
        <StarIcon className="ico" />
      </button>
      <button
        type="button"
        className="dt-btn"
        title="Copy path"
        aria-label="Copy path"
        disabled={!metaPath}
        onClick={() => void handleCopyPath(metaPath)}
      >
        {copied === "path" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
      </button>
      <span className="dt-sep" />
      <div className="dt-menu-anchor" ref={menuAnchorRef}>
        <button
          type="button"
          className={`dt-btn${menuOpen ? " accent" : ""}`}
          title="More actions"
          aria-label="More actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <MoreIcon className="ico" />
        </button>
        {menuOpen ? (
          <div className="more-menu" role="menu" aria-label="More actions" ref={menuRef} tabIndex={-1}>
            <button
              type="button"
              className="more-item"
              role="menuitem"
              onClick={() => void handleReveal()}
            >
              <FolderIcon className="ico" />
              {revealLabel}
            </button>
            <button
              type="button"
              className="more-item"
              role="menuitem"
              onClick={() => void handleCopyFullPath()}
            >
              <CopyIcon className="ico" />
              Copy full path on this device
            </button>
            {allowPdf ? (
              <button
                type="button"
                className="more-item"
                role="menuitem"
                onClick={handleExportPdf}
              >
                <ExportIcon className="ico" />
                Export PDF
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="dt-btn"
        title="Close (Esc)"
        aria-label="Close"
        onClick={closeDetailModal}
      >
        <XIcon className="ico" />
      </button>
    </div>
  );

  const renderDetailBody = () => {
    if (detailLoading) {
      return (
        <div className="config-modal-state" role="status">
          <Spinner />
          <span>Loading snapshot…</span>
        </div>
      );
    }
    if (detailError) {
      return (
        <div className="config-modal-state" role="alert">
          <strong>Couldn't load this snapshot</strong>
          <p>{detailError}</p>
          <div className="config-modal-state-actions">
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              loading={content.loading}
              onClick={() => void handleRefreshDetail()}
            >
              Retry
            </Button>
            <Button variant="soft" size="sm" onClick={closeDetailModal}>
              Close
            </Button>
          </div>
        </div>
      );
    }
    if (!detail) {
      return (
        <div className="config-modal-state" role="status">
          <Spinner />
          <span>Loading snapshot…</span>
        </div>
      );
    }
    return (
      <>
        {refreshError ? (
          <div className="config-error-banner" role="alert">
            <span>Couldn't refresh snapshot: {refreshError}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => void handleRefreshDetail()}
            >
              Retry
            </button>
          </div>
        ) : null}
        <div className="detail-meta config-detail-meta">
          <Badge tone="config">Read-only</Badge>
          <span>{sourceLabel}</span>
          <span className="dot" />
          <code title={metaPath}>{metaPath || "—"}</code>
          <span className="dot" />
          <span>{formatFileSize(metaSize)}</span>
          <span className="dot" />
          <span>{formatLongDate(metaModifiedAt, metaModifiedTs)}</span>
          {isStarred ? (
            <>
              <span className="dot" />
              <span>Starred</span>
            </>
          ) : null}
        </div>
        {!detail.exists ? (
          <div className="config-modal-state">
            <strong>Snapshot file missing</strong>
            <p>
              This snapshot can no longer be found at <code>{metaPath}</code>. Sync the snapshot
              again or refresh to re-check.
            </p>
            <div className="config-modal-state-actions">
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={content.loading}
                onClick={() => void handleRefreshDetail()}
              >
                Refresh
              </Button>
              <Button variant="soft" size="sm" onClick={closeDetailModal}>
                Close
              </Button>
            </div>
          </div>
        ) : detail.isBinary ? (
          <div className="modal-transcript config-binary-note">
            <div className="config-binary-head">
              <ConfigIcon className="ico" />
              <strong>Binary file — preview not available</strong>
            </div>
            <p>This snapshot file is binary and can't be previewed as text.</p>
            <dl className="config-binary-meta">
              <div>
                <dt>Source</dt>
                <dd>{sourceLabel}</dd>
              </div>
              <div>
                <dt>Path</dt>
                <dd>
                  <code>{detail.path}</code>
                </dd>
              </div>
              <div>
                <dt>Size</dt>
                <dd>{formatFileSize(detail.sizeBytes)}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{formatLongDate(detail.modifiedAt, detail.modifiedTs)}</dd>
              </div>
            </dl>
          </div>
        ) : !detail.content.trim() ? (
          <div className="modal-transcript config-binary-note">
            <div className="config-binary-head">
              <ConfigIcon className="ico" />
              <strong>This snapshot file is empty</strong>
            </div>
            <p>
              <code>{detail.path}</code> contains no text content yet.
            </p>
          </div>
        ) : isMarkdownPath(detail.path) ? (
          <Markdown className="modal-transcript" content={detail.content} />
        ) : (
          <pre className="modal-transcript config-pre">{detail.content}</pre>
        )}
      </>
    );
  };

  return (
    <section className="page active" aria-busy={editor.loading || integrations.loading}>
      <div className="page-head">
        <div>
          <h1>Editor config</h1>
          <div className="eyebrow">EDITOR CONFIG · SNAPSHOTS</div>
        </div>
        <div className="page-head-actions">
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={syncing}
            disabled={syncing}
            onClick={() => void handleSyncSnapshot()}
          >
            Sync snapshot
          </Button>
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={refreshingAll}
            disabled={refreshingAll}
            onClick={() => void handleRefreshAll()}
          >
            Refresh
          </Button>
        </div>
      </div>

      <section className="config-integrations" aria-label="Editor integrations">
        <div className="config-section-head">
          <div className="config-section-title">
            <h3>Editor integrations</h3>
            <span>Injection &amp; capture</span>
          </div>
          <div className="config-section-tools">
            <button type="button" className="link-btn" onClick={() => setPage("localfiles")}>
              Editor workspace →
            </button>
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              loading={integrations.loading}
              disabled={Boolean(integrations.updating)}
              onClick={() => void handleRefreshIntegrations()}
            >
              Refresh
            </Button>
          </div>
        </div>

        {integrationsLoading ? (
          <div className="config-integrations-state" role="status">
            <Spinner />
            <span>Loading editor integrations…</span>
          </div>
        ) : integrations.status === "error" && integrations.items.length === 0 ? (
          <EmptyState
            className="empty-state paper config-empty"
            icon={<ConfigIcon className="ico" />}
            title="Couldn't load editor integrations"
            description={integrations.error ?? "Integration status is unavailable right now."}
            action={
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={integrations.loading}
                onClick={() => void handleRefreshIntegrations()}
              >
                Try again
              </Button>
            }
          />
        ) : integrations.items.length === 0 ? (
          <EmptyState
            className="empty-state paper config-empty"
            icon={<ConfigIcon className="ico" />}
            title="No editor integrations"
            description="No supported AI editors were detected on this device."
            action={
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={integrations.loading}
                onClick={() => void handleRefreshIntegrations()}
              >
                Refresh
              </Button>
            }
          />
        ) : (
          <>
            {integrations.error ? (
              <div className="config-error-banner" role="alert">
                <span>Couldn't refresh integrations: {integrations.error}</span>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => void handleRefreshIntegrations()}
                >
                  Retry
                </button>
              </div>
            ) : null}
            <div className="config-grid config-integration-grid">
              {integrations.items.map(renderIntegrationCard)}
            </div>
          </>
        )}
      </section>

      <div className="panel config-browser" ref={browserRef}>
        <div className="section-title">
          <h3 style={{ fontSize: 18 }}>Snapshot browser</h3>
          <span>
            {editor.loadedAt
              ? `Read-only · Loaded ${formatShortDate(editor.loadedAt)}`
              : "Read-only · refreshed from the local editor before listing"}
          </span>
        </div>
        <div className="config-browser-top">
          <SegmentedControl
            options={FOLDER_OPTIONS}
            value={editor.folder}
            onChange={(value) => void handleFolderChange(value)}
            ariaLabel="Snapshot source editor"
          />
          <SegmentedControl
            options={tabs.map((tab) => ({ value: tab.id, label: tab.label }))}
            value={activeTab.id}
            onChange={(value) => void handleSubTabChange(value)}
            ariaLabel="Snapshot section"
          />
          <span className="config-browser-spacer" />
          <div className="config-search">
            <Input
              inputSize="sm"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={`Search ${folderLabel} snapshots…`}
              aria-label="Search snapshot files"
              leading={<SearchIcon className="ico" />}
              trailing={
                searchInput ? (
                  <button
                    type="button"
                    className="config-search-clear"
                    aria-label="Clear search"
                    onClick={clearSearch}
                  >
                    <XIcon className="ico" />
                  </button>
                ) : undefined
              }
            />
          </div>
          <button
            type="button"
            className={`filter-pill config-starred-pill${editor.starredOnly ? " active" : ""}`}
            aria-pressed={editor.starredOnly}
            onClick={toggleStarredOnly}
          >
            <StarIcon className="ico config-filter-star" />
            Starred
          </button>
          <div className="config-sort">
            <Select
              selectSize="sm"
              options={SORT_OPTIONS}
              value={editor.sort}
              aria-label="Sort snapshot files"
              title="Sort snapshot files"
              onChange={(event) => handleSortChange(event.target.value as ContentSort)}
            />
          </div>
        </div>

        {searchActive ? (
          <div className="config-search-banner">
            <span>
              Search results for “{activeSearch}” across all {folderLabel} snapshots
            </span>
            <button type="button" className="link-btn" onClick={clearSearch}>
              Clear search
            </button>
          </div>
        ) : null}

        {editor.error && editor.items.length > 0 ? (
          <div className="config-error-banner" role="alert">
            <span>Couldn't refresh snapshots: {editor.error}</span>
            <button type="button" className="link-btn" onClick={() => void editor.refresh()}>
              Retry
            </button>
          </div>
        ) : null}

        {initialLoading ? (
          <div className="config-browser-state" role="status">
            <Spinner />
            <span>Loading snapshot files…</span>
          </div>
        ) : editor.status === "error" && editor.items.length === 0 ? (
          <EmptyState
            className="empty-state paper config-empty"
            icon={<ConfigIcon className="ico" />}
            title="Couldn't load snapshot files"
            description={editor.error ?? "Snapshot files could not be loaded right now."}
            action={
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={editor.loading}
                onClick={() => void editor.refresh()}
              >
                Try again
              </Button>
            }
          />
        ) : editor.items.length === 0 ? (
          <EmptyState
            className="config-empty"
            compact
            icon={<ConfigIcon className="ico" />}
            title={emptyTitle}
            description={emptyDescription}
            action={emptyAction}
          />
        ) : (
          <>
            <div
              className={`snapshot-list${editor.loading ? " is-loading" : ""}`}
              id="snapshot-list"
            >
              {editor.items.map((item) => {
                const rowBadge = editor.folder === "cursor-config" ? "CU" : "CL";
                const name = fileName(item.path);
                return (
                  <button
                    type="button"
                    className={`snapshot-row${activePath === item.path ? " active" : ""}`}
                    key={item.path}
                    title={item.path}
                    aria-label={`Open snapshot ${name}`}
                    onClick={() => openSnapshot(item)}
                  >
                    <span className="file-badge code snapshot-badge">{rowBadge}</span>
                    <span className="snap-copy">
                      <strong>{name}</strong>
                      <span>
                        {item.path} · {formatFileSize(item.sizeBytes)} ·{" "}
                        {formatShortDate(item.modifiedAt, item.modifiedTs)}
                      </span>
                    </span>
                    {item.starred ? (
                      <StarIcon className="ico snapshot-star" aria-label="Starred" />
                    ) : null}
                    <Badge tone="config" className="snapshot-chip">
                      Read-only
                    </Badge>
                  </button>
                );
              })}
            </div>
            <div ref={sentinelRef} className="config-sentinel" aria-hidden="true" />
            <div className="pagination-bar config-pagination">
              <span>
                Showing {editor.items.length} of {visibleTotal} snapshot{" "}
                {visibleTotal === 1 ? "file" : "files"}
              </span>
              {editor.hasMore ? (
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<ChevronDownIcon className="ico" />}
                  loading={editor.loadingMore}
                  onClick={() => void editor.loadMore()}
                >
                  Load more
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>

      {modalOpen ? (
        <ContentModal open detail hideHead title={modalTitle} onClose={handleModalClose}>
          {renderDetailToolbar()}
          {renderDetailBody()}
        </ContentModal>
      ) : null}
    </section>
  );
}
