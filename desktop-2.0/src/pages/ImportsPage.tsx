import { useCallback, useEffect, useRef, useState } from "react";
import ContentModal from "../components/content/ContentModal";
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

const SORT_OPTIONS = [
  { label: "Updated", value: "updated" },
  { label: "Title", value: "title" },
  { label: "Created", value: "created" },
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
  const label = (ext.length > 4 ? ext.slice(0, 4) : ext).toUpperCase() || "FILE";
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
  return importNameFromPath(item.path) || "Import";
}

function describeImportOrigin(item: ContentItem): string {
  const preview = item.preview.trim();
  if (preview) {
    const imageMatch = preview.match(/^!\[([^\]]*)\]\(([^)]+)\)/);
    if (imageMatch) return `Original: ${imageMatch[2]}`;
    const linkMatch = preview.match(/^\[([^\]]+)\]\(([^)]+)\)/);
    if (linkMatch) return `Original: ${linkMatch[1] || linkMatch[2]}`;
    return preview;
  }
  return item.source || "Imported file";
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
    detail?.title?.trim() || activeItem?.title?.trim() || importNameFromPath(activePath ?? "") || "Import";
  const detailLoading = !detail && (content.status === "loading" || content.status === "idle");
  const detailError =
    !detail && content.status === "error"
      ? content.error ?? "Could not load this import."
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
    showToast("Back to preview · changes discarded");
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
      showToast(result.committed ? "Saved · committed to Git" : "Saved", { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setSaveError(message);
      showToast(`Save failed: ${message}`, { tone: "error" });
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
      showToast(next ? "Added to favorites" : "Removed from favorites", { tone: "success" });
    } catch (error) {
      showToast(`Could not update favorite: ${errorMessage(error)}`, { tone: "error" });
    } finally {
      setStarBusy(false);
    }
  };

  const handleCopyPath = async (path: string) => {
    if (!path) return;
    const ok = await copyText(path, "path");
    if (ok) showToast("Path copied", { tone: "success" });
  };

  const handleCopyContent = async (text: string) => {
    if (!text) {
      showToast("Nothing to copy");
      return;
    }
    const ok = await copyText(text, "content");
    if (ok) showToast("Content copied", { tone: "success" });
  };

  const handleReveal = async () => {
    setMenuOpen(false);
    const target = detail?.path ?? detailPath;
    if (!target) return;
    try {
      await content.revealContent(target);
    } catch (error) {
      showToast(`Could not reveal file: ${errorMessage(error)}`, { tone: "error" });
    }
  };

  const handleCopyFullPath = () => {
    setMenuOpen(false);
    void handleCopyPath(detailPath);
  };

  const handleExportPdf = () => {
    setMenuOpen(false);
    if (typeof window.print !== "function") {
      showToast("Printing is not available in this environment", { tone: "error" });
      return;
    }
    showToast("Opening print dialog · choose Save as PDF");
    window.setTimeout(() => {
      try {
        void printDocument();
      } catch (error) {
        showToast(`Could not open print dialog: ${errorMessage(error)}`, { tone: "error" });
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
      showToast(result.message || "Import deleted", {
        tone: "success",
        duration: canUndo ? 8000 : 3000,
        action: canUndo
          ? {
              label: "Undo",
              onClick: async () => {
                try {
                  const undone = await undoDelete();
                  showToast(undone.message || "Import restored", { tone: "success" });
                } catch (error) {
                  showToast(`Undo failed: ${errorMessage(error)}`, { tone: "error" });
                }
              },
            }
          : undefined,
      });
    } catch (error) {
      showToast(`Delete failed: ${errorMessage(error)}`, { tone: "error" });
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
        showToast(result.message || "Nothing imported");
        return;
      }
      if (importedCount > 0) setDismissedResult(null);
      const reasons = Array.from(new Set(result.rejected.map((entry) => entry.reason).filter(Boolean)));
      let message =
        importedCount > 0
          ? `Imported ${importedCount} file${importedCount === 1 ? "" : "s"}`
          : result.message || "No files imported";
      if (rejectedCount > 0) {
        const preview = reasons.slice(0, 2).join("; ");
        message += ` · ${rejectedCount} rejected${preview ? `: ${preview}${reasons.length > 2 ? ` (+${reasons.length - 2} more)` : ""}` : ""}`;
      }
      showToast(message, {
        tone: importedCount > 0 && rejectedCount === 0 ? "success" : importedCount === 0 ? "error" : "default",
        duration: rejectedCount > 0 ? 5200 : 3000,
      });
    } catch (error) {
      showToast(`Import failed: ${errorMessage(error)}`, { tone: "error", duration: 5000 });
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
          title="More actions"
          aria-label="More actions"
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
              Reveal in Finder
            </button>
            <button type="button" className="more-item" role="menuitem" onClick={handleCopyFullPath}>
              <CopyIcon className="ico" />
              Copy full path on this device
            </button>
            {includePdf ? (
              <button type="button" className="more-item" role="menuitem" onClick={handleExportPdf}>
                <ExportIcon className="ico" />
                Export PDF
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  const renderReadToolbar = () => {
    return (
      <div className="detail-toolbar in-modal" role="toolbar" aria-label="Import detail toolbar">
        <span className="dt-title">
          {modalTitle}
          <small>
            {[`Import ${activeBadge.label}`, detail?.source || activeItem?.source]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className="dt-btn"
          title="Refresh (⌘R)"
          aria-label="Refresh"
          onClick={() => void handleRefreshDetail()}
          disabled={content.loading || loading}
        >
          <RefreshIcon className="ico" />
        </button>
        <button
          type="button"
          className={`dt-btn${isStarred ? " is-active" : ""}`}
          title={isStarred ? "Remove favorite" : "Add favorite"}
          aria-label={isStarred ? "Remove from favorites" : "Add to favorites"}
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
            title="Edit (⌘E)"
            aria-label="Edit"
            onClick={startEdit}
          >
            <EditIcon className="ico" />
          </button>
        ) : null}
        {detail && detail.exists && !detail.isBinary ? (
          <button
            type="button"
            className="dt-btn"
            title="Copy content"
            aria-label="Copy content"
            onClick={() => void handleCopyContent(detail.content)}
          >
            {copied === "content" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
          </button>
        ) : null}
        {detailPath ? (
          <button
            type="button"
            className="dt-btn"
            title="Copy path"
            aria-label="Copy path"
            onClick={() => void handleCopyPath(detailPath)}
          >
            {copied === "path" ? <CheckIcon className="ico" /> : <NoteIcon className="ico" />}
          </button>
        ) : null}
        {canDeleteDetail ? (
          <button
            type="button"
            className="dt-btn danger"
            title="Delete (⌘Delete)"
            aria-label="Delete"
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
          title="Close (Esc)"
          aria-label="Close"
          onClick={closeDetailModal}
        >
          <XIcon className="ico" />
        </button>
      </div>
    );
  };

  const renderEditToolbar = () => {
    return (
      <div className="detail-toolbar in-modal" role="toolbar" aria-label="Import editor toolbar">
        <span className="dt-title">
          {modalTitle}
          <small>Editing companion Markdown</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className={`dt-btn${isStarred ? " is-active" : ""}`}
          title={isStarred ? "Remove favorite" : "Add favorite"}
          aria-label={isStarred ? "Remove from favorites" : "Add to favorites"}
          disabled={starBusy}
          onClick={() => void toggleStar()}
        >
          <StarIcon className="ico" />
        </button>
        <button
          type="button"
          className={`dt-btn${split ? " accent" : ""}`}
          title="Toggle split preview (⌘\)"
          aria-label="Toggle split preview"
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
          title="Cancel editing · Preview (Esc)"
          aria-label="Cancel editing"
          disabled={saving}
          onClick={cancelEdit}
        >
          <EyeIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn save"
          title="Save (⌘S)"
          aria-label="Save"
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
          <span>Loading import…</span>
        </div>
      );
    }
    if (detailError) {
      return (
        <div className="imports-modal-state" role="alert">
          <strong>Couldn't load this import</strong>
          <p>{detailError}</p>
          <div className="imports-modal-state-actions">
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
    if (editing && detail) {
      return (
        <>
          {saveError ? (
            <div className="imports-save-error" role="alert">
              Save failed: {saveError}. Your changes are kept in the editor.
            </div>
          ) : null}
          {split ? (
            <div className="split-view">
              <textarea
                className="edit-area"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                spellCheck={false}
                aria-label="Edit import Markdown"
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
              aria-label="Edit import Markdown"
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
          <span>Loading import…</span>
        </div>
      );
    }
    return (
      <>
        {refreshError ? (
          <div className="imports-error-banner" role="alert">
            <span>Refresh failed: {refreshError}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => void handleRefreshDetail()}
            >
              Retry
            </button>
          </div>
        ) : null}
        <div className="detail-meta imports-detail-meta">
          <Badge tone="import">{activeBadge.label}</Badge>
          <span>{detail.source || activeItem?.source || "Imported"}</span>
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
              <span>Starred</span>
            </>
          ) : null}
        </div>
        {!detail.exists ? (
          <div className="imports-modal-state">
            <strong>Missing file</strong>
            <p>
              The file for this import can no longer be found at <code>{detailPath}</code>. Content
              is unavailable while it is missing.
            </p>
            <div className="imports-modal-state-actions">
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
          <div className="imports-modal-state">
            {detail.imageBase64 && detail.imageMime ? (
              <img
                className="imports-binary-image"
                src={`data:${detail.imageMime};base64,${detail.imageBase64}`}
                alt={detail.title || "Binary preview"}
              />
            ) : null}
            <strong>Binary file</strong>
            <p>This import is stored as a binary file and has no Markdown body to preview or edit.</p>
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
    ? "No imports yet"
    : starredOnly && !hasQuery
      ? "No starred imports"
      : "No imports match";
  const emptyDescription = emptyIsPristine
    ? "Import Markdown files or other attachments to keep them searchable alongside your notes."
    : starredOnly && !hasQuery
      ? "Nothing matches the Starred filter. Clear the filter to browse all imported files."
      : hasQuery
        ? `Nothing matches “${searchInput.trim() || query.trim()}”. Clear the search or filter to browse imported files.`
        : "Clear the filter to browse imported files.";

  return (
    <section className="page active">
      {pageTop.collapsed ? (
        <PageTopRestore title="Imports" onExpand={pageTop.expand} />
      ) : (
        <>
      <div className="page-head">
        <div>
          <h1>Imports</h1>
          <div className="eyebrow">IMPORTS · KEPT AS INDEPENDENT TYPE</div>
        </div>
        <div className="page-head-actions">
          <PageTopCollapseButton title="Imports" onClick={pageTop.collapse} />
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<NoteIcon className="ico" />}
            loading={importing && importMode === "markdown"}
            disabled={importing}
            onClick={() => void runPickerImport("markdown")}
            title="Choose Markdown files to import"
          >
            {importing && importMode === "markdown" ? "Importing…" : "Import Markdown files"}
          </Button>
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={loading}
            onClick={() => void refresh()}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<ImportIcon className="ico" />}
            loading={importing && importMode === "files"}
            disabled={importing}
            onClick={() => void runPickerImport("files")}
            title="Choose files to import"
          >
            {importing && importMode === "files" ? "Importing…" : "Import files"}
          </Button>
        </div>
      </div>

      <div className="filter-row imports-toolbar" role="group" aria-label="Filter and sort imports">
        <button
          type="button"
          className={`filter-pill${starredOnly ? "" : " active"}`}
          aria-pressed={!starredOnly}
          onClick={() => {
            if (starredOnly) void load({ starredOnly: false });
          }}
        >
          All
        </button>
        <button
          type="button"
          className={`filter-pill${starredOnly ? " active" : ""}`}
          aria-pressed={starredOnly}
          onClick={() => void load({ starredOnly: !starredOnly })}
        >
          <StarIcon className="ico imports-filter-star" />
          Starred {starredOnly ? <span className="count">{total}</span> : null}
        </button>
        <span className="filter-spacer" />
        <div className="imports-search">
          <Input
            inputSize="sm"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search imports…"
            aria-label="Search imports"
            leading={<SearchIcon className="ico" />}
            trailing={
              searchInput ? (
                <button
                  type="button"
                  className="imports-search-clear"
                  aria-label="Clear search"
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
            aria-label="Sort imports"
            title="Sort imports"
            onChange={(event) => void load({ sort: event.target.value as ContentSort })}
          />
        </div>
        <span className="imports-hint">Import size limit {importLimitLabel}</span>
      </div>
        </>
      )}

      {importError ? (
        <div className="imports-error-banner" role="alert">
          <span>Import failed: {importError}</span>
        </div>
      ) : null}

      {visibleImportResult ? (
        <div className="imports-result-banner" role="status">
          <div className="imports-result-head">
            <strong>
              Last import · {visibleImportResult.imported.length} imported
              {visibleImportResult.rejected.length > 0
                ? ` · ${visibleImportResult.rejected.length} rejected`
                : ""}
            </strong>
            <button
              type="button"
              className="link-btn"
              onClick={() => setDismissedResult(lastImportResult)}
            >
              Dismiss
            </button>
          </div>
          {visibleImportResult.imported.length > 0 ? (
            <div className="imports-result-line">
              Imported:{" "}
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
          <span>Could not refresh imports: {error}</span>
          <button type="button" className="link-btn" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      ) : null}

      {initialLoading ? (
        <div className="empty-state paper imports-list-state" role="status">
          <Spinner />
          <span>Loading imports…</span>
        </div>
      ) : items.length === 0 && status === "error" ? (
        <EmptyState
          className="empty-state paper"
          icon={<ImportIcon className="ico" />}
          title="Couldn't load imports"
          description={error ?? "Imports could not be loaded right now."}
          action={
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              onClick={() => void refresh()}
            >
              Try again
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
                  title="Choose Markdown files to import"
                >
                  {importing && importMode === "markdown" ? "Importing…" : "Import Markdown files"}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leadingIcon={<ImportIcon className="ico" />}
                  loading={importing && importMode === "files"}
                  disabled={importing}
                  onClick={() => void runPickerImport("files")}
                  title="Choose files to import"
                >
                  {importing && importMode === "files" ? "Importing…" : "Import files"}
                </Button>
              </div>
            ) : (
              <Button variant="soft" size="sm" onClick={resetFilters}>
                Show all imports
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
                  aria-label={`Open import ${name}`}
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
                      {!item.exists ? <Badge tone="danger">Missing</Badge> : null}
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
              Showing {items.length} of {visibleTotal} imports
            </span>
            {hasMore ? (
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<ChevronDownIcon className="ico" />}
                loading={loadingMore}
                onClick={() => void loadMore()}
              >
                Load more
              </Button>
            ) : null}
          </div>
          <p className="imports-foot">
            Import size limit {importLimitLabel} · {visibleTotal} {visibleTotal === 1 ? "file" : "files"} in Imports.
          </p>
        </>
      )}

      {modalOpen ? (
        <ContentModal open detail hideHead title={modalTitle} onClose={handleModalClose}>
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
        title="Delete import?"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={deleting}
              onClick={() => setConfirmDeleteOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              Delete import
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          This removes both the imported file and its companion .md note. You can undo this from
          the toast right after deleting.
        </p>
        {detailPath ? <p className="confirm-msg imports-confirm-path"><code>{detailPath}</code></p> : null}
      </Dialog>
    </section>
  );
}
