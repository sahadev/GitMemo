import { useEffect, useRef, useState } from "react";
import ContentModal from "../components/content/ContentModal";
import PrintDocument from "../components/content/PrintDocument";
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
import { t } from "../i18n";
import { formatMonthDay } from "../utils/datetime";

const SORT_OPTIONS: Array<{ label: string; value: ContentSort }> = [
  { label: t("Updated"), value: "updated" },
  { label: t("Created"), value: "created" },
  { label: t("Title"), value: "title" },
];

const FOLDER_OPTIONS: Array<SegmentedOption<EditorConfigFolder>> = [
  { value: "claude-config", label: t("Claude Code") },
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
  { id: "memory", label: t("Memory"), query: "/memory/" },
  { id: "skills", label: t("Skills"), query: "/skills/" },
  { id: "config", label: t("Config"), query: "claude-config/settings.json" },
  { id: "rules", label: t("Rules"), query: "claude-config/CLAUDE.md" },
  { id: "docs", label: t("Docs"), query: "docs/" },
];

const CURSOR_TABS: CategoryTab[] = [
  { id: "rules", label: t("Rules"), query: "cursor-config/rules/" },
  { id: "mcp", label: "MCP", query: "cursor-config/mcp.json" },
  { id: "skills", label: t("Skills"), query: "/skills/" },
  { id: "docs", label: t("Docs"), query: "docs/" },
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
    return t("Today {0}", date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
  }
  if (dayDiff === 1) return t("Yesterday");
  const sameYear = date.getFullYear() === now.getFullYear();
  return formatMonthDay(date, { year: !sameYear });
}

function formatLongDate(value?: string | null, ts?: number): string {
  const date = parseDate(value, ts);
  if (!date) return "—";
  return formatMonthDay(date, { year: true, time: true });
}

function joinLibraryPath(libraryDir: string, relPath: string): string {
  const trimmed = libraryDir.trim().replace(/[\\/]+$/, "");
  if (!trimmed) return "";
  const sep = trimmed.includes("\\") && !trimmed.includes("/") ? "\\" : "/";
  const rel = relPath.replace(/^[\\/]+/, "").split("/").join(sep);
  return `${trimmed}${sep}${rel}`;
}

function integrationStatusMeta(item: IntegrationStatus): { label: string; tone: BadgeTone } {
  if (!item.connected) return { label: t("Not configured"), tone: "neutral" };
  if (item.id === "codex") return { label: t("Read-only capture"), tone: "config" };
  if (item.id === "opencode") return { label: t("Save on demand"), tone: "config" };
  return { label: t("Connected"), tone: "success" };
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
      return { mark: "X", coral: true, hint: t("~/.codex → read-only capture") };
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
      ? t("Reveal in Finder")
      : platformFlags.os === "windows"
        ? t("Reveal in Explorer")
        : t("Reveal in File Manager");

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
      ? content.error ?? t("Couldn't load this snapshot.")
      : null;
  const refreshError = detail && content.status === "error" ? content.error : null;
  const metaSize = detail?.sizeBytes ?? activeItem?.sizeBytes ?? 0;
  const metaModifiedAt = detail?.modifiedAt ?? activeItem?.modifiedAt;
  const metaModifiedTs = detail?.modifiedTs ?? activeItem?.modifiedTs;
  const sourceLabel =
    detail?.source || (detailPath.startsWith("cursor-config/") ? "Cursor" : "Claude Code");
  const modalTitle = fileName(detailPath) || detail?.title?.trim() || t("Snapshot");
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
          ? t("Snapshots synced from {0} editor{1}", count, count === 1 ? "" : "s")
          : t("No local editor config found to sync"),
        { tone: count > 0 ? "success" : "default" },
      );
    } catch (error) {
      showToast(t("Snapshot sync failed: {0}", errorMessage(error)), { tone: "error" });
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
          ? t("{0} connected", item.label)
          : result.message === "disabled"
            ? t("{0} disconnected", item.label)
            : result.message ||
              `${item.label} ${result.connected ? "connected" : "disconnected"}`;
      showToast(message, { tone: changed ? "success" : "default" });
    } catch (error) {
      showToast(t("Could not update {0}: {1}", item.label, errorMessage(error)), { tone: "error" });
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
      showToast(next ? t("Added to favorites") : t("Removed from favorites"), { tone: "success" });
    } catch (error) {
      showToast(t("Could not update favorite: {0}", errorMessage(error)), { tone: "error" });
    } finally {
      setStarBusy(false);
    }
  };

  const handleCopyPath = async (pathValue: string) => {
    if (!pathValue) return;
    const ok = await copyText(pathValue, "path");
    if (ok) showToast(t("Path copied"), { tone: "success" });
  };

  const handleCopyFullPath = async () => {
    setMenuOpen(false);
    if (!metaPath) return;
    if (!detailFullPath) {
      const ok = await copyText(metaPath, "full");
      if (ok) showToast(t("Library folder not loaded · relative path copied"));
      return;
    }
    const ok = await copyText(detailFullPath, "full");
    if (ok) showToast(t("Full path copied"), { tone: "success" });
  };

  const handleReveal = async () => {
    setMenuOpen(false);
    if (!metaPath) return;
    if (!detailFullPath) {
      showToast(t("Library folder is not available yet"), { tone: "error" });
      return;
    }
    try {
      await revealPath(detailFullPath);
      showToast(t("Revealed in file manager"), { tone: "success" });
    } catch (error) {
      showToast(t("Couldn't reveal file: {0}", errorMessage(error)), { tone: "error" });
    }
  };

  const handleExportPdf = () => {
    setMenuOpen(false);
    if (typeof window.print !== "function") {
      showToast(t("Printing is not available in this environment"), { tone: "error" });
      return;
    }
    showToast(t("Opening print dialog · choose Save as PDF"));
    window.setTimeout(() => {
      try {
        void printDocument();
      } catch (error) {
        showToast(t("Could not open print dialog: {0}", errorMessage(error)), { tone: "error" });
      }
    }, 60);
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
    ? t("No snapshot files match")
    : editor.starredOnly
      ? t("No starred snapshot files")
      : t("No snapshot files");
  const emptyDescription = searchActive
    ? t("Nothing matches “{0}” in {1} snapshots. Clear the search or choose another section.", searchInput.trim() || activeSearch, folderLabel)
    : editor.starredOnly
      ? t("Nothing matches the Starred filter in this section. Clear the filter to browse all snapshot files.")
      : t("No {0} snapshot files in {1}. Sync the snapshot from your editor, or choose another section to browse.", folderLabel, activeTab.label);
  const emptyAction = searchActive ? (
    <Button variant="soft" size="sm" onClick={clearSearch}>
      {t("Clear search")}
    </Button>
  ) : editor.starredOnly ? (
    <Button variant="soft" size="sm" onClick={() => void editor.load({ starredOnly: false })}>
      {t("Show all files")}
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
      {t("Sync snapshot")}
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
          {item.summary ? t(item.summary) : t("No status details are available for this editor.")}
        </p>
        <div className="config-foot config-integration-foot">
          <span>
            {integrations.loadedAt
              ? t("Checked {0}", formatShortDate(integrations.loadedAt))
              : t("Not checked yet")}
          </span>
          <div className="config-integration-actions">
            {connectedFolder ? (
              <button
                type="button"
                className="link-btn"
                onClick={() => viewFolderSnapshots(connectedFolder)}
              >
                {t("View files →")}
              </button>
            ) : null}
            <Button
              variant="soft"
              size="sm"
              loading={busy}
              disabled={!busy && anyBusy}
              onClick={() => void handleIntegrationToggle(item)}
            >
              {item.connected ? t("Disconnect") : t("Connect")}
            </Button>
          </div>
        </div>
      </div>
    );
  };

  const renderDetailToolbar = () => (
    <div className="detail-toolbar in-modal" role="toolbar" aria-label={t("Snapshot detail toolbar")}>
      <span className="dt-title">
        {modalTitle}
        <small>{[sourceLabel, metaPath].filter(Boolean).join(" · ")}</small>
      </span>
      <div className="dt-spacer" />
      <button
        type="button"
        className="dt-btn"
        title={t("Refresh (⌘R)")}
        aria-label={t("Refresh snapshot")}
        disabled={content.loading}
        onClick={() => void handleRefreshDetail()}
      >
        <RefreshIcon className="ico" />
      </button>
      <button
        type="button"
        className={`dt-btn${isStarred ? " is-active" : ""}`}
        title={isStarred ? t("Remove from favorites") : t("Add to favorites")}
        aria-label={isStarred ? t("Remove from favorites") : t("Add to favorites")}
        aria-pressed={isStarred}
        disabled={starBusy || !metaPath || detailLoading}
        onClick={() => void toggleStar()}
      >
        <StarIcon className="ico" />
      </button>
      <button
        type="button"
        className="dt-btn"
        title={t("Copy path")}
        aria-label={t("Copy path")}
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
          title={t("More actions")}
          aria-label={t("More actions")}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <MoreIcon className="ico" />
        </button>
        {menuOpen ? (
          <div className="more-menu" role="menu" aria-label={t("More actions")} ref={menuRef} tabIndex={-1}>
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
              {t("Copy full path on this device")}
            </button>
            {allowPdf ? (
              <button
                type="button"
                className="more-item"
                role="menuitem"
                onClick={handleExportPdf}
              >
                <ExportIcon className="ico" />
                {t("Export PDF")}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="dt-btn"
        title={t("Close (Esc)")}
        aria-label={t("Close")}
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
          <span>{t("Loading snapshot…")}</span>
        </div>
      );
    }
    if (detailError) {
      return (
        <div className="config-modal-state" role="alert">
          <strong>{t("Couldn't load this snapshot")}</strong>
          <p>{detailError}</p>
          <div className="config-modal-state-actions">
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              loading={content.loading}
              onClick={() => void handleRefreshDetail()}
            >
              {t("Retry")}
            </Button>
            <Button variant="soft" size="sm" onClick={closeDetailModal}>
              {t("Close")}
            </Button>
          </div>
        </div>
      );
    }
    if (!detail) {
      return (
        <div className="config-modal-state" role="status">
          <Spinner />
          <span>{t("Loading snapshot…")}</span>
        </div>
      );
    }
    return (
      <>
        {refreshError ? (
          <div className="config-error-banner" role="alert">
            <span>{t("Couldn't refresh snapshot:")} {refreshError}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => void handleRefreshDetail()}
            >
              {t("Retry")}
            </button>
          </div>
        ) : null}
        <div className="detail-meta config-detail-meta">
          <Badge tone="config">{t("Read-only")}</Badge>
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
              <span>{t("Starred")}</span>
            </>
          ) : null}
        </div>
        {!detail.exists ? (
          <div className="config-modal-state">
            <strong>{t("Snapshot file missing")}</strong>
            <p>
              {t("This snapshot can no longer be found at")} <code>{metaPath}</code>{t(". Sync the snapshot again or refresh to re-check.")}
            </p>
            <div className="config-modal-state-actions">
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={content.loading}
                onClick={() => void handleRefreshDetail()}
              >
                {t("Refresh")}
              </Button>
              <Button variant="soft" size="sm" onClick={closeDetailModal}>
                {t("Close")}
              </Button>
            </div>
          </div>
        ) : detail.isBinary ? (
          <div className="modal-transcript config-binary-note">
            <div className="config-binary-head">
              <ConfigIcon className="ico" />
              <strong>{t("Binary file — preview not available")}</strong>
            </div>
            <p>{t("This snapshot file is binary and can't be previewed as text.")}</p>
            <dl className="config-binary-meta">
              <div>
                <dt>{t("Source")}</dt>
                <dd>{sourceLabel}</dd>
              </div>
              <div>
                <dt>{t("Path")}</dt>
                <dd>
                  <code>{detail.path}</code>
                </dd>
              </div>
              <div>
                <dt>{t("Size")}</dt>
                <dd>{formatFileSize(detail.sizeBytes)}</dd>
              </div>
              <div>
                <dt>{t("Updated")}</dt>
                <dd>{formatLongDate(detail.modifiedAt, detail.modifiedTs)}</dd>
              </div>
            </dl>
          </div>
        ) : !detail.content.trim() ? (
          <div className="modal-transcript config-binary-note">
            <div className="config-binary-head">
              <ConfigIcon className="ico" />
              <strong>{t("This snapshot file is empty")}</strong>
            </div>
            <p>
              <code>{detail.path}</code> {t("contains no text content yet.")}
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
          <h1>{t("Editor config")}</h1>
          <div className="eyebrow">{t("EDITOR CONFIG · SNAPSHOTS")}</div>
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
            {t("Sync snapshot")}
          </Button>
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={refreshingAll}
            disabled={refreshingAll}
            onClick={() => void handleRefreshAll()}
          >
            {t("Refresh")}
          </Button>
        </div>
      </div>

      <section className="config-integrations" aria-label={t("Editor integrations")}>
        <div className="config-section-head">
          <div className="config-section-title">
            <h3>{t("Editor integrations")}</h3>
            <span>{t("Injection &amp; capture")}</span>
          </div>
          <div className="config-section-tools">
            <button type="button" className="link-btn" onClick={() => setPage("localfiles")}>
              {t("Editor workspace →")}
            </button>
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              loading={integrations.loading}
              disabled={Boolean(integrations.updating)}
              onClick={() => void handleRefreshIntegrations()}
            >
              {t("Refresh")}
            </Button>
          </div>
        </div>

        {integrationsLoading ? (
          <div className="config-integrations-state" role="status">
            <Spinner />
            <span>{t("Loading editor integrations…")}</span>
          </div>
        ) : integrations.status === "error" && integrations.items.length === 0 ? (
          <EmptyState
            className="empty-state paper config-empty"
            icon={<ConfigIcon className="ico" />}
            title={t("Couldn't load editor integrations")}
            description={integrations.error ?? t("Integration status is unavailable right now.")}
            action={
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={integrations.loading}
                onClick={() => void handleRefreshIntegrations()}
              >
                {t("Try again")}
              </Button>
            }
          />
        ) : integrations.items.length === 0 ? (
          <EmptyState
            className="empty-state paper config-empty"
            icon={<ConfigIcon className="ico" />}
            title={t("No editor integrations")}
            description={t("No supported AI editors were detected on this device.")}
            action={
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={integrations.loading}
                onClick={() => void handleRefreshIntegrations()}
              >
                {t("Refresh")}
              </Button>
            }
          />
        ) : (
          <>
            {integrations.error ? (
              <div className="config-error-banner" role="alert">
                <span>{t("Couldn't refresh integrations:")} {integrations.error}</span>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => void handleRefreshIntegrations()}
                >
                  {t("Retry")}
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
          <h3 style={{ fontSize: 18 }}>{t("Snapshot browser")}</h3>
          <span>
            {editor.loadedAt
              ? t("Read-only · Loaded {0}", formatShortDate(editor.loadedAt))
              : t("Read-only · refreshed from the local editor before listing")}
          </span>
        </div>
        <div className="config-browser-top">
          <SegmentedControl
            options={FOLDER_OPTIONS}
            value={editor.folder}
            onChange={(value) => void handleFolderChange(value)}
            ariaLabel={t("Snapshot source editor")}
          />
          <SegmentedControl
            options={tabs.map((tab) => ({ value: tab.id, label: tab.label }))}
            value={activeTab.id}
            onChange={(value) => void handleSubTabChange(value)}
            ariaLabel={t("Snapshot section")}
          />
          <span className="config-browser-spacer" />
          <div className="config-search">
            <Input
              inputSize="sm"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={t("Search {0} snapshots…", folderLabel)}
              aria-label={t("Search snapshot files")}
              leading={<SearchIcon className="ico" />}
              trailing={
                searchInput ? (
                  <button
                    type="button"
                    className="config-search-clear"
                    aria-label={t("Clear search")}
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
            {t("Starred")}
          </button>
          <div className="config-sort">
            <Select
              selectSize="sm"
              options={SORT_OPTIONS}
              value={editor.sort}
              aria-label={t("Sort snapshot files")}
              title={t("Sort snapshot files")}
              onChange={(event) => handleSortChange(event.target.value as ContentSort)}
            />
          </div>
        </div>

        {searchActive ? (
          <div className="config-search-banner">
            <span>
              {t("Search results for “{0}” across all {1} snapshots", activeSearch, folderLabel)}
            </span>
            <button type="button" className="link-btn" onClick={clearSearch}>
              {t("Clear search")}
            </button>
          </div>
        ) : null}

        {editor.error && editor.items.length > 0 ? (
          <div className="config-error-banner" role="alert">
            <span>{t("Couldn't refresh snapshots:")} {editor.error}</span>
            <button type="button" className="link-btn" onClick={() => void editor.refresh()}>
              {t("Retry")}
            </button>
          </div>
        ) : null}

        {initialLoading ? (
          <div className="config-browser-state" role="status">
            <Spinner />
            <span>{t("Loading snapshot files…")}</span>
          </div>
        ) : editor.status === "error" && editor.items.length === 0 ? (
          <EmptyState
            className="empty-state paper config-empty"
            icon={<ConfigIcon className="ico" />}
            title={t("Couldn't load snapshot files")}
            description={editor.error ?? t("Snapshot files could not be loaded right now.")}
            action={
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={editor.loading}
                onClick={() => void editor.refresh()}
              >
                {t("Try again")}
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
                const rowBadge = editor.folder === "cursor-config" ? "CU" : t("CL");
                const name = fileName(item.path);
                return (
                  <button
                    type="button"
                    className={`snapshot-row${activePath === item.path ? " active" : ""}`}
                    key={item.path}
                    title={item.path}
                    aria-label={t("Open snapshot {0}", name)}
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
                      <StarIcon className="ico snapshot-star" aria-label={t("Starred")} />
                    ) : null}
                    <Badge tone="config" className="snapshot-chip">
                      {t("Read-only")}
                    </Badge>
                  </button>
                );
              })}
            </div>
            <div ref={sentinelRef} className="config-sentinel" aria-hidden="true" />
            <div className="pagination-bar config-pagination">
              <span>
                {t("Showing {0} of {1} snapshot files", editor.items.length, visibleTotal)}
              </span>
              {editor.hasMore ? (
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<ChevronDownIcon className="ico" />}
                  loading={editor.loadingMore}
                  onClick={() => void editor.loadMore()}
                >
                  {t("Load more")}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>

      {modalOpen ? (
        <ContentModal open detail hideHead title={modalTitle} onClose={handleModalClose}>
          {detail && detail.exists && !detail.isBinary && detail.content.trim() ? (
            <PrintDocument
              title={modalTitle}
              meta={[sourceLabel, metaPath].filter(Boolean).join(" · ")}
              {...(isMarkdownPath(detail.path)
                ? { markdown: detail.content, filePath: detail.path }
                : { pre: detail.content })}
            />
          ) : null}
          {renderDetailToolbar()}
          {renderDetailBody()}
        </ContentModal>
      ) : null}
    </section>
  );
}
