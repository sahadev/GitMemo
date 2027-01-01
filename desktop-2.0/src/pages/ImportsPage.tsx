import { useCallback, useEffect, useRef, useState } from "react";
import ContentModal from "../components/content/ContentModal";
import PrintDocument from "../components/content/PrintDocument";
import Markdown from "../components/content/Markdown";
import {
  Badge,
  Button,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  Dialog,
  EditIcon,
  EmptyState,
  ExportIcon,
  EyeIcon,
  FolderIcon,
  ImportIcon,
  Input,
  MoreIcon,
  NoteIcon,
  PageTopCollapseButton,
  PageTopRestore,
  usePageTopCollapse,
  RefreshIcon,
  SaveIcon,
  SearchIcon,
  Select,
  Spinner,
  SplitIcon,
  StarIcon,
  TrashIcon,
  XIcon,
} from "../components/ui";
import {
  useAutoLoadMore,
  useClickOutside,
  useContentDetail,
  useDebouncedValue,
  useImports,
  useKeyboardShortcuts,
  useListKeyboardNavigation,
  useListNavigation,
  useMenuKeyboardNav,
  useSettings,
  useTimedCopy,
  useToast,
  type ContentItem,
  type ContentSort,
  type ImportResult,
  useShortcutSettings,
  usePendingOpenPath,
  useDocumentPrint,
} from "../hooks";
import "./imports.css";
import { t } from "../i18n";
import { formatMonthDay } from "../utils/datetime";

const SORT_OPTIONS = [
  { label: t("Updated"), value: "updated" },
  { label: t("Title"), value: "title" },
  { label: t("Created"), value: "created" },
];

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "avif"]);
const DOCUMENT_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  "csv",
  "tsv",
  "rtf",
  "odt",
  "ods",
  "odp",
]);
const CODE_EXTENSIONS = new Set([
  "rs",
  "py",
  "js",
  "ts",
  "tsx",
  "jsx",
  "go",
  "java",
  "kt",
  "swift",
  "c",
  "cpp",
  "h",
  "hpp",
  "rb",
  "php",
  "sh",
  "bash",
  "zsh",
  "fish",
  "sql",
  "yaml",
  "yml",
  "toml",
  "json",
  "xml",
  "html",
  "css",
  "scss",
  "sass",
  "less",
  "vue",
  "svelte",
]);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function importExtension(path: string): string {
  const base = (path.split("/").pop() ?? path).replace(/\.(md|markdown)$/i, "");
  const dot = base.lastIndexOf(".");
  if (dot > 0 && dot < base.length - 1) return base.slice(dot + 1).toLowerCase();
  return "md";
}

function importBadge(path: string): { label: string; className: string } {
  const ext = importExtension(path);
  const label = (ext.length > 4 ? ext.slice(0, 4) : ext).toUpperCase() || t("FILE");
  if (ext === "pdf") return { label: "PDF", className: "pdf" };
  if (IMAGE_EXTENSIONS.has(ext)) return { label, className: "img" };
  if (CODE_EXTENSIONS.has(ext)) return { label, className: "code" };
  if (DOCUMENT_EXTENSIONS.has(ext)) return { label, className: "doc" };
  return { label, className: "" };
}

function importNameFromPath(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.(md|markdown)$/i, "");
}

function importDisplayName(item: ContentItem): string {
  const title = item.title.trim();
  if (title) return title;
  return importNameFromPath(item.path) || t("Import");
}

function describeImportOrigin(item: ContentItem): string {
  const preview = item.preview.trim();
  if (preview) {
    const imageMatch = preview.match(/^!\[([^\]]*)\]\(([^)]+)\)/);
    if (imageMatch) return t("Original: {0}", imageMatch[2]);
    const linkMatch = preview.match(/^\[([^\]]+)\]\(([^)]+)\)/);
    if (linkMatch) return t("Original: {0}", linkMatch[1] || linkMatch[2]);
    return preview;
  }
  return item.source || t("Imported file");
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatLimitKb(kb: number): string {
  if (!Number.isFinite(kb) || kb <= 0) return "—";
  if (kb >= 1024) return `${(kb / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
  return `${Math.round(kb)} KB`;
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

export default function ImportsPage() {
  const printDocument = useDocumentPrint();
  const imports = useImports();
  const pageTop = usePageTopCollapse("gitmemo-imports-page-top-collapsed");
  const content = useContentDetail();
  const { settings, loadSettings } = useSettings();
  const { showToast } = useToast();
  const shortcuts = useShortcutSettings();
  const { copied, copyText } = useTimedCopy<"path" | "content">({ resetDelay: 1500 });

  const {
    items,
    total,
    hasMore,
    query,
    sort,
    starredOnly,
    status,
    loading,
    loadingMore,
    error,
    load,
    loadMore,
    refresh,
    deleteContent,
    undoDelete,
    setFavorite,
    importing,
    importMode,
    lastImportResult,
    importError,
    pickAndImportFiles,
  } = imports;

  const [searchInput, setSearchInput] = useState(query);
  const debouncedSearch = useDebouncedValue(searchInput, 220);
  const lastQueryRef = useRef(query);
  const { pendingOpenPath: pendingImportPath, consumePendingOpenPath } = usePendingOpenPath();
  const [activePath, setActivePath] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [split, setSplit] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [starBusy, setStarBusy] = useState(false);
  const [dismissedResult, setDismissedResult] = useState<ImportResult | null>(null);

  const menuAnchorRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useMenuKeyboardNav(menuOpen, () => setMenuOpen(false));
  useClickOutside(menuAnchorRef, () => setMenuOpen(false), menuOpen);

  /* Page bootstrap: imports are loaded once by the page, refreshed manually. */
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(
    () => () => {
      content.closeContent();
    },
    [content.closeContent],
  );

  useEffect(() => {
    const nextQuery = debouncedSearch.trim();
    if (nextQuery === lastQueryRef.current) return;
    lastQueryRef.current = nextQuery;
    void load({ query: nextQuery });
  }, [debouncedSearch, load]);

  useEffect(() => {
    setEditing(false);
    setSplit(false);
    setDraft("");
    setSaveError(null);
    setMenuOpen(false);
    setConfirmDeleteOpen(false);
  }, [activePath]);

  const openImport = useCallback(
    (item: ContentItem) => {
      setActivePath(item.path);
      setMenuOpen(false);
      void content.openContent(item.path);
    },
    [content.openContent],
  );

  const { sentinelRef } = useAutoLoadMore({
    hasMore,
    loading: loading || loadingMore,
    loadingMore,
    onLoadMore: loadMore,
  });

  const { navPrev, navNext } = useListNavigation({
    items,
    selectedKey: activePath,
    getKey: (item) => item.path,
    openItem: (_key, item) => openImport(item),
    hasMore,
    loadingMore,
    loadMore: () => {
      void loadMore();
    },
  });

  useListKeyboardNavigation({
    active: activePath === null && !confirmDeleteOpen,
    disabled: loading || loadingMore,
    navPrev,
    navNext,
  });

  const activeItem = activePath ? items.find((item) => item.path === activePath) ?? null : null;
  const detail = content.detail;
  const detailPath = detail?.path ?? activePath ?? "";
  const modalOpen = activePath !== null;
  const activeBadge = importBadge(detail?.path ?? activePath ?? activeItem?.path ?? "");
  const modalTitle =
    detail?.title?.trim() || activeItem?.title?.trim() || importNameFromPath(activePath ?? "") || t("Import");
  const detailLoading = !detail && (content.status === "loading" || content.status === "idle");
  const detailError =
    !detail && content.status === "error"
      ? content.error ?? t("Could not load this import.")
      : null;
  const refreshError = detail && content.status === "error" ? content.error : null;
  const canEditDetail = Boolean(detail && detail.exists && content.canEdit && !detail.isBinary);
  const canDeleteDetail = Boolean(detail && detail.exists && content.canDelete);
  const isStarred = Boolean(detail?.starred ?? activeItem?.starred);
  const allowPdf = Boolean(
    detail &&
      detail.exists &&
      !detail.isBinary &&
      detail.sourceType !== "conversation" &&
      detail.kind !== "conversation" &&
      !detail.path.startsWith("conversations/"),
  );
  const initialLoading = (loading || status === "idle") && items.length === 0;
  const hasQuery = Boolean(query.trim() || searchInput.trim());
  const importLimitLabel = settings ? formatLimitKb(settings.importFileSizeLimitKb) : "…";
  const visibleImportResult = lastImportResult && lastImportResult !== dismissedResult ? lastImportResult : null;

  const closeDetailModal = () => {
    setMenuOpen(false);
    setConfirmDeleteOpen(false);
    setEditing(false);
    setSplit(false);
    setDraft("");
    setSaveError(null);
    content.closeContent();
    setActivePath(null);
  };

  const resetFilters = () => {
    setSearchInput("");
    lastQueryRef.current = "";
    void load({ query: "", starredOnly: false });
  };

  const handleModalClose = () => {
    if (confirmDeleteOpen) {
      if (!deleting) setConfirmDeleteOpen(false);
      return;
    }
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    if (editing) {
      cancelEdit();
      return;
    }
    closeDetailModal();
  };

  const handleRefreshDetail = async () => {
    const tasks: Promise<unknown>[] = [refresh()];
    if (activePath) tasks.push(content.refreshContent());
    await Promise.all(tasks);
  };

  const startEdit = () => {
    if (!detail || !canEditDetail) return;
    setDraft(detail.content);
    setEditing(true);
    setSplit(false);
    setSaveError(null);
    setMenuOpen(false);
  };

  const cancelEdit = () => {
    setEditing(false);
    setSplit(false);
    setDraft("");
    setSaveError(null);
    showToast(t("Back to preview · changes discarded"));
  };

  const saveEdit = async () => {
    if (!editing || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await content.saveContentDetail(draft);
      setEditing(false);
      setSplit(false);
      setDraft("");
      showToast(result.committed ? t("Saved · committed to Git") : t("Saved"), { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setSaveError(message);
      showToast(t("Save failed: {0}", message), { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const toggleStar = async () => {
    if (!detailPath || starBusy) return;
    const next = !isStarred;
    setStarBusy(true);
    try {
      await setFavorite(detailPath, next);
      showToast(next ? t("Added to favorites") : t("Removed from favorites"), { tone: "success" });
    } catch (error) {
      showToast(t("Could not update favorite: {0}", errorMessage(error)), { tone: "error" });
    } finally {
      setStarBusy(false);
    }
  };

  const handleCopyPath = async (path: string) => {
    if (!path) return;
    const ok = await copyText(path, "path");
    if (ok) showToast(t("Path copied"), { tone: "success" });
  };

  const handleCopyContent = async (text: string) => {
    if (!text) {
      showToast(t("Nothing to copy"));
      return;
    }
    const ok = await copyText(text, "content");
    if (ok) showToast(t("Content copied"), { tone: "success" });
  };

  const handleReveal = async () => {
    setMenuOpen(false);
    const target = detail?.path ?? detailPath;
    if (!target) return;
    try {
      await content.revealContent(target);
    } catch (error) {
      showToast(t("Could not reveal file: {0}", errorMessage(error)), { tone: "error" });
    }
  };

  const handleCopyFullPath = () => {
    setMenuOpen(false);
    void handleCopyPath(detailPath);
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

  const handleConfirmDelete = async () => {
    if (deleting) return;
    const targetPath = detail?.path ?? activePath;
    if (!targetPath) return;
    setDeleting(true);
    try {
      const result = await deleteContent(targetPath);
      closeDetailModal();
      const canUndo = result.canUndo;
      showToast(result.message || t("Import deleted"), {
        tone: "success",
        duration: canUndo ? 8000 : 3000,
        action: canUndo
          ? {
              label: t("Undo"),
              onClick: async () => {
                try {
                  const undone = await undoDelete();
                  showToast(undone.message || t("Import restored"), { tone: "success" });
                } catch (error) {
                  showToast(t("Undo failed: {0}", errorMessage(error)), { tone: "error" });
                }
              },
            }
          : undefined,
      });
    } catch (error) {
      showToast(t("Delete failed: {0}", errorMessage(error)), { tone: "error" });
    } finally {
      setDeleting(false);
    }
  };

  const runPickerImport = async (mode: "files" | "markdown") => {
    if (importing) return;
    try {
      const result = await pickAndImportFiles(mode);
      if (!result) return;
      const importedCount = result.imported.length;
      const rejectedCount = result.rejected.length;
      if (importedCount === 0 && rejectedCount === 0) {
        showToast(result.message || t("Nothing imported"));
        return;
      }
      if (importedCount > 0) setDismissedResult(null);
      const reasons = Array.from(new Set(result.rejected.map((entry) => entry.reason).filter(Boolean)));
      let message =
        importedCount > 0
          ? t("Imported {0} file{1}", importedCount, importedCount === 1 ? "" : "s")
          : result.message || t("No files imported");
      if (rejectedCount > 0) {
        const preview = reasons.slice(0, 2).join("; ");
        message += t(" · {0} rejected", rejectedCount);
        if (preview) {
          message += t(": {0}{1}", preview, reasons.length > 2 ? t(" (+{0} more)", reasons.length - 2) : "");
        }
      }
      showToast(message, {
        tone: importedCount > 0 && rejectedCount === 0 ? "success" : importedCount === 0 ? "error" : "default",
        duration: rejectedCount > 0 ? 5200 : 3000,
      });
    } catch (error) {
      showToast(t("Import failed: {0}", errorMessage(error)), { tone: "error", duration: 5000 });
    }
  };

  useKeyboardShortcuts(
    [
      {
        shortcut: "CmdOrCtrl+S",
        handler: () => {
          void saveEdit();
        },
        enabled: modalOpen && editing,
        allowInEditable: true,
      },
      {
        shortcut: shortcuts.editSelected,
        handler: () => {
          if (!editing) startEdit();
        },
        enabled: modalOpen && !editing && canEditDetail && !menuOpen && !confirmDeleteOpen,
      },
      {
        shortcut: shortcuts.refreshSelected,
        handler: () => {
          void handleRefreshDetail();
        },
        enabled: modalOpen && !editing && !menuOpen && !confirmDeleteOpen,
      },
    ],
    { enabled: modalOpen },
  );

  const renderMoreMenu = (includePdf: boolean) => {
    if (!detailPath) return null;
    return (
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
          <div className="more-menu" role="menu" ref={menuRef} tabIndex={-1}>
            <button type="button" className="more-item" role="menuitem" onClick={() => void handleReveal()}>
              <FolderIcon className="ico" />
              {t("Reveal in Finder")}
            </button>
            <button type="button" className="more-item" role="menuitem" onClick={handleCopyFullPath}>
              <CopyIcon className="ico" />
              {t("Copy full path on this device")}
            </button>
            {includePdf ? (
              <button type="button" className="more-item" role="menuitem" onClick={handleExportPdf}>
                <ExportIcon className="ico" />
                {t("Export PDF")}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  const renderReadToolbar = () => {
    return (
      <div className="detail-toolbar in-modal" role="toolbar" aria-label={t("Import detail toolbar")}>
        <span className="dt-title">
          {modalTitle}
          <small>
            {[t("Import {0}", activeBadge.label), detail?.source || activeItem?.source]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className="dt-btn"
          title={t("Refresh (⌘R)")}
          aria-label={t("Refresh")}
          onClick={() => void handleRefreshDetail()}
          disabled={content.loading || loading}
        >
          <RefreshIcon className="ico" />
        </button>
        <button
          type="button"
          className={`dt-btn${isStarred ? " is-active" : ""}`}
          title={isStarred ? t("Remove favorite") : t("Add favorite")}
          aria-label={isStarred ? t("Remove from favorites") : t("Add to favorites")}
          aria-pressed={isStarred}
          disabled={starBusy || !detailPath}
          onClick={() => void toggleStar()}
        >
          <StarIcon className="ico" />
        </button>
        {canEditDetail ? (
          <button
            type="button"
            className="dt-btn"
            title={t("Edit (⌘E)")}
            aria-label={t("Edit")}
            onClick={startEdit}
          >
            <EditIcon className="ico" />
          </button>
        ) : null}
        {detail && detail.exists && !detail.isBinary ? (
          <button
            type="button"
            className="dt-btn"
            title={t("Copy content")}
            aria-label={t("Copy content")}
            onClick={() => void handleCopyContent(detail.content)}
          >
            {copied === "content" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
          </button>
        ) : null}
        {detailPath ? (
          <button
            type="button"
            className="dt-btn"
            title={t("Copy path")}
            aria-label={t("Copy path")}
            onClick={() => void handleCopyPath(detailPath)}
          >
            {copied === "path" ? <CheckIcon className="ico" /> : <NoteIcon className="ico" />}
          </button>
        ) : null}
        {canDeleteDetail ? (
          <button
            type="button"
            className="dt-btn danger"
            title={t("Delete (⌘Delete)")}
            aria-label={t("Delete")}
            onClick={() => setConfirmDeleteOpen(true)}
          >
            <TrashIcon className="ico" />
          </button>
        ) : null}
        <span className="dt-sep" />
        {renderMoreMenu(allowPdf)}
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
  };

  const renderEditToolbar = () => {
    return (
      <div className="detail-toolbar in-modal" role="toolbar" aria-label={t("Import editor toolbar")}>
        <span className="dt-title">
          {modalTitle}
          <small>{t("Editing companion Markdown")}</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className={`dt-btn${isStarred ? " is-active" : ""}`}
          title={isStarred ? t("Remove favorite") : t("Add favorite")}
          aria-label={isStarred ? t("Remove from favorites") : t("Add to favorites")}
          disabled={starBusy}
          onClick={() => void toggleStar()}
        >
          <StarIcon className="ico" />
        </button>
        <button
          type="button"
          className={`dt-btn${split ? " accent" : ""}`}
          title={t("Toggle split preview (⌘\\)")}
          aria-label={t("Toggle split preview")}
          aria-pressed={split}
          disabled={saving}
          onClick={() => setSplit((value) => !value)}
        >
          <SplitIcon className="ico" />
        </button>
        <span className="dt-sep" />
        <button
          type="button"
          className="dt-btn"
          title={t("Cancel editing · Preview (Esc)")}
          aria-label={t("Cancel editing")}
          disabled={saving}
          onClick={cancelEdit}
        >
          <EyeIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn save"
          title={t("Save (⌘S)")}
          aria-label={t("Save")}
          disabled={saving}
          onClick={() => void saveEdit()}
        >
          {saving ? <Spinner /> : <SaveIcon className="ico" />}
        </button>
      </div>
    );
  };

  const renderDetailBody = () => {
    if (detailLoading) {
      return (
        <div className="imports-modal-state" role="status">
          <Spinner />
          <span>{t("Loading import…")}</span>
        </div>
      );
    }
    if (detailError) {
      return (
        <div className="imports-modal-state" role="alert">
          <strong>{t("Couldn't load this import")}</strong>
          <p>{detailError}</p>
          <div className="imports-modal-state-actions">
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
    if (editing && detail) {
      return (
        <>
          {saveError ? (
            <div className="imports-save-error" role="alert">
              {t("Save failed:")} {saveError}{t(". Your changes are kept in the editor.")}
            </div>
          ) : null}
          {split ? (
            <div className="split-view">
              <textarea
                className="edit-area"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                spellCheck={false}
                aria-label={t("Edit import Markdown")}
                disabled={saving}
                autoFocus
              />
              <Markdown className="preview-pane" content={draft} />
            </div>
          ) : (
            <textarea
              className="edit-area"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              aria-label={t("Edit import Markdown")}
              disabled={saving}
              autoFocus
            />
          )}
        </>
      );
    }
    if (!detail) {
      return (
        <div className="imports-modal-state" role="status">
          <Spinner />
          <span>{t("Loading import…")}</span>
        </div>
      );
    }
    return (
      <>
        {refreshError ? (
          <div className="imports-error-banner" role="alert">
            <span>{t("Refresh failed:")} {refreshError}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => void handleRefreshDetail()}
            >
              {t("Retry")}
            </button>
          </div>
        ) : null}
        <div className="detail-meta imports-detail-meta">
          <Badge tone="import">{activeBadge.label}</Badge>
          <span>{detail.source || activeItem?.source || t("Imported")}</span>
          <span className="dot" />
          <code title={detailPath}>{detailPath || "—"}</code>
          <span className="dot" />
          <span>{formatFileSize(detail.sizeBytes || activeItem?.sizeBytes || 0)}</span>
          <span className="dot" />
          <span>
            {formatLongDate(
              detail.modifiedAt || activeItem?.modifiedAt,
              detail.modifiedTs || activeItem?.modifiedTs,
            )}
          </span>
          {isStarred ? (
            <>
              <span className="dot" />
              <span>{t("Starred")}</span>
            </>
          ) : null}
        </div>
        {!detail.exists ? (
          <div className="imports-modal-state">
            <strong>{t("Missing file")}</strong>
            <p>
              {t("The file for this import can no longer be found at")} <code>{detailPath}</code>{t(". Content is unavailable while it is missing.")}
            </p>
            <div className="imports-modal-state-actions">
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
          <div className="imports-modal-state">
            {detail.imageBase64 && detail.imageMime ? (
              <img
                className="imports-binary-image"
                src={`data:${detail.imageMime};base64,${detail.imageBase64}`}
                alt={detail.title || t("Binary preview")}
              />
            ) : null}
            <strong>{t("Binary file")}</strong>
            <p>{t("This import is stored as a binary file and has no Markdown body to preview or edit.")}</p>
            <code className="imports-modal-path">{detail.path}</code>
          </div>
        ) : (
          <Markdown className="modal-transcript" content={detail.content} filePath={detail.path} />
        )}
      </>
    );
  };

  useEffect(() => {
    if (!pendingImportPath) return;
    if (pendingImportPath.startsWith("imports/") || pendingImportPath.startsWith("notes/imports/")) {
      setActivePath(pendingImportPath);
      void content.openContent(pendingImportPath);
      consumePendingOpenPath();
    }
  }, [pendingImportPath, consumePendingOpenPath, content]);

  const visibleTotal = Math.max(total, items.length);
  const emptyIsPristine = !starredOnly && !hasQuery;
  const emptyTitle = emptyIsPristine
    ? t("No imports yet")
    : starredOnly && !hasQuery
      ? t("No starred imports")
      : t("No imports match");
  const emptyDescription = emptyIsPristine
    ? t("Import Markdown files or other attachments to keep them searchable alongside your notes.")
    : starredOnly && !hasQuery
      ? t("Nothing matches the Starred filter. Clear the filter to browse all imported files.")
      : hasQuery
        ? t("Nothing matches “{0}”. Clear the search or filter to browse imported files.", searchInput.trim() || query.trim())
        : t("Clear the filter to browse imported files.");

  return (
    <section className="page active">
      {pageTop.collapsed ? (
        <PageTopRestore title={t("Imports")} onExpand={pageTop.expand} />
      ) : (
        <>
      <div className="page-head">
        <div>
          <h1>{t("Imports")}</h1>
          <div className="eyebrow">{t("IMPORTS · KEPT AS INDEPENDENT TYPE")}</div>
        </div>
        <div className="page-head-actions">
          <PageTopCollapseButton title={t("Imports")} onClick={pageTop.collapse} />
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<NoteIcon className="ico" />}
            loading={importing && importMode === "markdown"}
            disabled={importing}
            onClick={() => void runPickerImport("markdown")}
            title={t("Choose Markdown files to import")}
          >
            {importing && importMode === "markdown" ? t("Importing…") : t("Import Markdown files")}
          </Button>
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={loading}
            onClick={() => void refresh()}
          >
            {t("Refresh")}
          </Button>
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<ImportIcon className="ico" />}
            loading={importing && importMode === "files"}
            disabled={importing}
            onClick={() => void runPickerImport("files")}
            title={t("Choose files to import")}
          >
            {importing && importMode === "files" ? t("Importing…") : t("Import files")}
          </Button>
        </div>
      </div>

      <div className="filter-row imports-toolbar" role="group" aria-label={t("Filter and sort imports")}>
        <button
          type="button"
          className={`filter-pill${starredOnly ? "" : " active"}`}
          aria-pressed={!starredOnly}
          onClick={() => {
            if (starredOnly) void load({ starredOnly: false });
          }}
        >
          {t("All")}
        </button>
        <button
          type="button"
          className={`filter-pill${starredOnly ? " active" : ""}`}
          aria-pressed={starredOnly}
          onClick={() => void load({ starredOnly: !starredOnly })}
        >
          <StarIcon className="ico imports-filter-star" />
          {t("Starred")} {starredOnly ? <span className="count">{total}</span> : null}
        </button>
        <span className="filter-spacer" />
        <div className="imports-search">
          <Input
            inputSize="sm"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={t("Search imports…")}
            aria-label={t("Search imports")}
            leading={<SearchIcon className="ico" />}
            trailing={
              searchInput ? (
                <button
                  type="button"
                  className="imports-search-clear"
                  aria-label={t("Clear search")}
                  onClick={() => setSearchInput("")}
                >
                  <XIcon className="ico" />
                </button>
              ) : undefined
            }
          />
        </div>
        <div className="imports-sort">
          <Select
            selectSize="sm"
            options={SORT_OPTIONS}
            value={sort}
            aria-label={t("Sort imports")}
            title={t("Sort imports")}
            onChange={(event) => void load({ sort: event.target.value as ContentSort })}
          />
        </div>
        <span className="imports-hint">{t("Import size limit")} {importLimitLabel}</span>
      </div>
        </>
      )}

      {importError ? (
        <div className="imports-error-banner" role="alert">
          <span>{t("Import failed:")} {importError}</span>
        </div>
      ) : null}

      {visibleImportResult ? (
        <div className="imports-result-banner" role="status">
          <div className="imports-result-head">
            <strong>
              {t("Last import · {0} imported", visibleImportResult.imported.length)}
              {visibleImportResult.rejected.length > 0
                ? t(" · {0} rejected", visibleImportResult.rejected.length)
                : ""}
            </strong>
            <button
              type="button"
              className="link-btn"
              onClick={() => setDismissedResult(lastImportResult)}
            >
              {t("Dismiss")}
            </button>
          </div>
          {visibleImportResult.imported.length > 0 ? (
            <div className="imports-result-line">
              {t("Imported:")}{" "}
              {visibleImportResult.imported
                .map((file) => file.originalName || file.destPath)
                .join(", ")}
            </div>
          ) : null}
          {visibleImportResult.rejected.length > 0 ? (
            <ul className="imports-result-rejections">
              {visibleImportResult.rejected.map((entry, index) => (
                <li key={`${entry.path}-${index}`}>
                  <code>{entry.fileName || entry.path}</code>
                  <span>
                    {" "}
                    — {entry.reason}
                    {entry.size !== null ? ` (${formatFileSize(entry.size)})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {visibleImportResult.imported.length === 0 &&
          visibleImportResult.rejected.length === 0 &&
          visibleImportResult.message ? (
            <div className="imports-result-line">{visibleImportResult.message}</div>
          ) : null}
        </div>
      ) : null}

      {error && items.length > 0 ? (
        <div className="imports-error-banner" role="alert">
          <span>{t("Could not refresh imports:")} {error}</span>
          <button type="button" className="link-btn" onClick={() => void refresh()}>
            {t("Retry")}
          </button>
        </div>
      ) : null}

      {initialLoading ? (
        <div className="empty-state paper imports-list-state" role="status">
          <Spinner />
          <span>{t("Loading imports…")}</span>
        </div>
      ) : items.length === 0 && status === "error" ? (
        <EmptyState
          className="empty-state paper"
          icon={<ImportIcon className="ico" />}
          title={t("Couldn't load imports")}
          description={error ?? t("Imports could not be loaded right now.")}
          action={
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              onClick={() => void refresh()}
            >
              {t("Try again")}
            </Button>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          className="empty-state paper"
          icon={<ImportIcon className="ico" />}
          title={emptyTitle}
          description={emptyDescription}
          action={
            emptyIsPristine ? (
              <div className="imports-empty-actions">
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<NoteIcon className="ico" />}
                  loading={importing && importMode === "markdown"}
                  disabled={importing}
                  onClick={() => void runPickerImport("markdown")}
                  title={t("Choose Markdown files to import")}
                >
                  {importing && importMode === "markdown" ? t("Importing…") : t("Import Markdown files")}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leadingIcon={<ImportIcon className="ico" />}
                  loading={importing && importMode === "files"}
                  disabled={importing}
                  onClick={() => void runPickerImport("files")}
                  title={t("Choose files to import")}
                >
                  {importing && importMode === "files" ? t("Importing…") : t("Import files")}
                </Button>
              </div>
            ) : (
              <Button variant="soft" size="sm" onClick={resetFilters}>
                {t("Show all imports")}
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className="import-list" id="imports-list">
            {items.map((item) => {
              const badge = importBadge(item.path);
              const name = importDisplayName(item);
              const origin = describeImportOrigin(item);
              const active = activePath === item.path;
              return (
                <div
                  key={item.path}
                  className={`import-row${active ? " active" : ""}`}
                  data-missing={item.exists ? undefined : "true"}
                  role="button"
                  tabIndex={0}
                  aria-label={t("Open import {0}", name)}
                  onClick={() => openImport(item)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openImport(item);
                    }
                  }}
                >
                  <span className={`file-badge${badge.className ? ` ${badge.className}` : ""}`}>
                    {badge.label}
                  </span>
                  <div className="import-main">
                    <div className="import-name-row">
                      {item.starred ? (
                        <StarIcon className="ico import-star-icon" aria-hidden="true" />
                      ) : null}
                      <span className="import-name">{name}</span>
                      {!item.exists ? <Badge tone="danger">{t("Missing")}</Badge> : null}
                    </div>
                    <div className="import-origin" title={origin}>
                      {origin}
                    </div>
                  </div>
                  <div className="import-companion" title={item.path}>
                    <NoteIcon className="ico" />
                    <code>{item.path}</code>
                  </div>
                  <div className="import-meta">{formatShortDate(item.modifiedAt, item.modifiedTs)}</div>
                  <div className="import-meta">{formatFileSize(item.sizeBytes)}</div>
                  <span className="icon-btn import-chevron" aria-hidden="true">
                    <ChevronRightIcon className="ico" />
                  </span>
                </div>
              );
            })}
          </div>
          <div ref={sentinelRef} className="imports-sentinel" aria-hidden="true" />
          <div className="pagination-bar imports-pagination">
            <span>
              {t("Showing {0} of {1} imports", items.length, visibleTotal)}
            </span>
            {hasMore ? (
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<ChevronDownIcon className="ico" />}
                loading={loadingMore}
                onClick={() => void loadMore()}
              >
                {t("Load more")}
              </Button>
            ) : null}
          </div>
          <p className="imports-foot">
            {t("Import size limit")} {importLimitLabel} · {t("{0} file{1}", visibleTotal, visibleTotal === 1 ? "" : "s")} {t("in Imports.")}
          </p>
        </>
      )}

      {modalOpen ? (
        <ContentModal open detail hideHead title={modalTitle} onClose={handleModalClose}>
          {detail && detail.exists && !editing ? (
            <PrintDocument
              title={detail.title?.trim() || detail.path}
              meta={detail.path}
              {...(detail.isBinary
                ? detail.imageBase64 && detail.imageMime
                  ? { imageSrc: `data:${detail.imageMime};base64,${detail.imageBase64}` }
                  : { pre: detail.content || "" }
                : { markdown: detail.content, filePath: detail.path })}
            />
          ) : null}
          {editing && detail ? renderEditToolbar() : renderReadToolbar()}
          {renderDetailBody()}
        </ContentModal>
      ) : null}

      <Dialog
        open={confirmDeleteOpen}
        onClose={() => {
          if (!deleting) setConfirmDeleteOpen(false);
        }}
        size="sm"
        title={t("Delete import?")}
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={deleting}
              onClick={() => setConfirmDeleteOpen(false)}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t("Delete import")}
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          {t("This removes both the imported file and its companion .md note. You can undo this from the toast right after deleting.")}
        </p>
        {detailPath ? <p className="confirm-msg imports-confirm-path"><code>{detailPath}</code></p> : null}
      </Dialog>
    </section>
  );
}
