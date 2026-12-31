import { useEffect, useMemo, useRef, useState } from "react";
import ContentModal from "../components/content/ContentModal";
import Markdown from "../components/content/Markdown";
import {
  Badge,
  Button,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  Dialog,
  EditIcon,
  EmptyState,
  ExportIcon,
  ExternalIcon,
  EyeIcon,
  FolderIcon,
  Input,
  MoreIcon,
  NoteIcon,
  RefreshIcon,
  SaveIcon,
  SearchIcon,
  Spinner,
  SplitIcon,
  StarIcon,
  TrashIcon,
  XIcon,
  type BadgeTone,
} from "../components/ui";
import {
  useClickOutside,
  useContentDetail,
  useDebouncedValue,
  useFavorites,
  useKeyboardShortcuts,
  useMenuKeyboardNav,
  usePage,
  useTimedCopy,
  useToast,
  type FavoriteEntry,
} from "../hooks";
import "./favorites.css";

type SourceFilter = "all" | "note" | "clip" | "conversation" | "plan" | "import" | "config" | "external";

const SOURCE_FILTERS: { key: SourceFilter; label: string; emptyLabel: string }[] = [
  { key: "all", label: "All", emptyLabel: "favorite" },
  { key: "note", label: "Notes", emptyLabel: "Note" },
  { key: "clip", label: "Clips", emptyLabel: "Clip" },
  { key: "conversation", label: "Conversations", emptyLabel: "Conversation" },
  { key: "plan", label: "Plans", emptyLabel: "Plan" },
  { key: "import", label: "Imports", emptyLabel: "Import" },
  { key: "config", label: "Config", emptyLabel: "Config" },
  { key: "external", label: "External", emptyLabel: "External file" },
];

const FAVORITES_PAGE_SIZE = 8;
const SOURCE_TONE: Record<string, BadgeTone> = {
  note: "note",
  clip: "clip",
  conversation: "conversation",
  plan: "plan",
  import: "import",
  config: "config",
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function matchesSourceFilter(entry: FavoriteEntry, filter: SourceFilter): boolean {
  if (filter === "all") return true;
  if (filter === "external") return entry.isExternal || entry.sourceType === "external";
  if (filter === "note") {
    return ["note", "manual", "scratch", "daily"].includes(entry.sourceType);
  }
  return entry.sourceType === filter;
}

function sourceMeta(entry: FavoriteEntry): { label: string; tone: BadgeTone } {
  if (entry.isExternal || entry.sourceType === "external") {
    return { label: "External file", tone: "neutral" };
  }
  switch (entry.sourceType) {
    case "note":
      return { label: "Note", tone: "note" };
    case "clip":
      return { label: "Clip", tone: "clip" };
    case "conversation":
      return { label: "Conversation", tone: "conversation" };
    case "plan":
      return { label: "Plan", tone: "plan" };
    case "import":
      return { label: "Import", tone: "import" };
    case "config":
      return { label: "Config", tone: "config" };
    default: {
      const relPath = entry.relPath ?? "";
      if (relPath.startsWith("conversations/")) return { label: "Conversation", tone: "conversation" };
      if (relPath.startsWith("clips/")) return { label: "Clip", tone: "clip" };
      if (relPath.startsWith("plans/") || relPath.startsWith("notes/plan/")) {
        return { label: "Plan", tone: "plan" };
      }
      if (relPath.startsWith("imports/") || relPath.startsWith("notes/imports/")) {
        return { label: "Import", tone: "import" };
      }
      if (relPath.startsWith("claude-config/") || relPath.startsWith("cursor-config/")) {
        return { label: "Config", tone: "config" };
      }
      if (relPath.startsWith("notes/")) return { label: "Note", tone: "note" };
      return { label: entry.source || "File", tone: SOURCE_TONE[entry.sourceType] ?? "neutral" };
    }
  }
}

function entryPath(entry: FavoriteEntry): string {
  return entry.relPath ?? entry.absolutePath ?? entry.targetId;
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

export default function FavoritesPage() {
  const favorites = useFavorites();
  const content = useContentDetail();
  const { setPage } = usePage();
  const { showToast } = useToast();
  const { copied, copyText } = useTimedCopy<"path" | "content">({ resetDelay: 1500 });

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput, 180);
  const [visibleLimit, setVisibleLimit] = useState(FAVORITES_PAGE_SIZE);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [split, setSplit] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busyTargetId, setBusyTargetId] = useState<string | null>(null);

  const menuAnchorRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useMenuKeyboardNav(menuOpen, () => setMenuOpen(false));
  useClickOutside(menuAnchorRef, () => setMenuOpen(false), menuOpen);

  /* Page bootstrap: favorites are loaded once by the page, refreshed manually. */
  useEffect(() => {
    void favorites.load();
  }, [favorites.load]);

  useEffect(
    () => () => {
      content.closeContent();
    },
    [content.closeContent],
  );

  useEffect(() => {
    setVisibleLimit(FAVORITES_PAGE_SIZE);
  }, [sourceFilter, debouncedSearch]);

  useEffect(() => {
    setEditing(false);
    setSplit(false);
    setDraft("");
    setSaveError(null);
    setMenuOpen(false);
    setConfirmDeleteOpen(false);
  }, [selectedId]);

  const counts = useMemo(() => {
    const next: Record<SourceFilter, number> = {
      all: favorites.items.length,
      note: 0,
      clip: 0,
      conversation: 0,
      plan: 0,
      import: 0,
      config: 0,
      external: 0,
    };
    for (const entry of favorites.items) {
      for (const filter of SOURCE_FILTERS) {
        if (filter.key !== "all" && matchesSourceFilter(entry, filter.key)) {
          next[filter.key] += 1;
        }
      }
    }
    return next;
  }, [favorites.items]);

  const normalizedQuery = debouncedSearch.trim().toLowerCase();
  const filtered = useMemo(() => {
    return favorites.items.filter((entry) => {
      if (!matchesSourceFilter(entry, sourceFilter)) return false;
      if (!normalizedQuery) return true;
      return [entry.title, entry.preview, entry.source, entry.sourceType, entry.relPath, entry.absolutePath]
        .filter(Boolean)
        .join("\n")
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [favorites.items, sourceFilter, normalizedQuery]);

  const visibleItems = filtered.slice(0, visibleLimit);
  const hasMoreLocal = filtered.length > visibleLimit;
  const initialLoading = (favorites.loading || favorites.status === "idle") && favorites.items.length === 0;

  const selectedEntry = selectedId
    ? favorites.items.find((entry) => entry.targetId === selectedId) ?? null
    : null;
  const selectedIsExternal = Boolean(
    selectedEntry && (selectedEntry.isExternal || (!selectedEntry.relPath && selectedEntry.absolutePath)),
  );
  const selectedTargetPath = selectedEntry ? entryPath(selectedEntry) : "";
  const selectedRelPath = selectedEntry?.relPath ?? null;
  const detail = content.detail;
  const modalOpen = selectedEntry !== null;
  const detailLoading =
    !selectedIsExternal && !detail && (content.status === "loading" || content.status === "idle");
  const detailError =
    !selectedIsExternal && !detail && content.status === "error"
      ? content.error ?? "Could not load this favorite."
      : null;
  const refreshError =
    !selectedIsExternal && detail && content.status === "error" ? content.error : null;

  const canEditDetail = Boolean(
    !selectedIsExternal && detail && detail.exists && content.canEdit && !detail.isBinary,
  );
  const canDeleteDetail = Boolean(
    !selectedIsExternal && detail && detail.exists && content.canDelete,
  );
  const allowPdf = Boolean(
    !selectedIsExternal &&
      detail &&
      detail.exists &&
      !detail.isBinary &&
      detail.sourceType !== "conversation" &&
      detail.kind !== "conversation" &&
      !detail.path.startsWith("conversations/"),
  );
  const detailTitle =
    detail?.title?.trim() || selectedEntry?.title?.trim() || "Untitled favorite";
  const selectedMeta = selectedEntry ? sourceMeta(selectedEntry) : null;
  const selectedBusy = Boolean(selectedEntry && busyTargetId === selectedEntry.targetId);

  /* If a selected favorite disappears from the list (unfavorited or deleted elsewhere), close it. */
  useEffect(() => {
    if (selectedId && !selectedEntry) {
      content.closeContent();
      setSelectedId(null);
    }
  }, [selectedId, selectedEntry, content.closeContent]);

  const closeDetailModal = () => {
    setMenuOpen(false);
    setConfirmDeleteOpen(false);
    setEditing(false);
    setSplit(false);
    setDraft("");
    setSaveError(null);
    content.closeContent();
    setSelectedId(null);
  };

  const resetFilters = () => {
    setSourceFilter("all");
    setSearchInput("");
  };

  const openEntry = (entry: FavoriteEntry) => {
    if (!entry.exists) {
      showToast("Missing target — source no longer exists", { tone: "error" });
      return;
    }
    setSelectedId(entry.targetId);
    if (entry.isExternal || !entry.relPath) {
      showToast("External files are managed in Local files");
      return;
    }
    void content.openContent(entry.relPath);
  };

  const handleRefreshList = () => {
    void favorites.refresh();
  };

  const handleRefreshDetail = async () => {
    if (!selectedEntry) return;
    if (selectedIsExternal || !selectedRelPath) {
      await favorites.refresh();
      return;
    }
    await Promise.all([content.refreshContent(), favorites.refresh()]);
  };

  const handleUnfavorite = async (entry: FavoriteEntry) => {
    if (busyTargetId) return;
    const wasSelected = selectedId === entry.targetId;
    setBusyTargetId(entry.targetId);
    try {
      await favorites.unfavorite(entry);
      if (wasSelected) closeDetailModal();
      showToast("Removed from favorites", { tone: "success" });
    } catch (error) {
      showToast(`Could not remove favorite: ${errorMessage(error)}`, { tone: "error" });
    } finally {
      setBusyTargetId(null);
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

  const handleConfirmDelete = async () => {
    if (deleting || !selectedEntry) return;
    setDeleting(true);
    try {
      const result = await content.deleteCurrentContent();
      closeDetailModal();
      showToast(result.message || "Deleted", { tone: "success" });
    } catch (error) {
      showToast(`Delete failed: ${errorMessage(error)}`, { tone: "error" });
    } finally {
      setDeleting(false);
    }
  };

  const handleOpenLocalFiles = () => {
    closeDetailModal();
    setPage("localfiles");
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

  const handleReveal = () => {
    setMenuOpen(false);
    showToast("Reveal in file manager is not available in this build.");
  };

  const handleCopyFullPath = () => {
    setMenuOpen(false);
    void handleCopyPath(selectedTargetPath);
  };

  const handleExportPdf = () => {
    setMenuOpen(false);
    showToast("Export PDF is not available in this build.");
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
        shortcut: "CmdOrCtrl+E",
        handler: () => {
          if (!editing) startEdit();
        },
        enabled: modalOpen && !editing && canEditDetail && !menuOpen && !confirmDeleteOpen,
      },
      {
        shortcut: "CmdOrCtrl+R",
        handler: () => {
          void handleRefreshDetail();
        },
        enabled: modalOpen && !editing && !menuOpen && !confirmDeleteOpen,
      },
    ],
    { enabled: modalOpen },
  );

  const resetButton = (
    <Button variant="soft" size="sm" onClick={resetFilters}>
      Show all favorites
    </Button>
  );

  const renderMoreMenu = (includePdf: boolean) => {
    if (!selectedEntry || !selectedTargetPath) return null;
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
            <button type="button" className="more-item" role="menuitem" onClick={handleReveal}>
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

  const renderExternalDetail = (entry: FavoriteEntry) => {
    const meta = sourceMeta(entry);
    const targetPath = entryPath(entry);
    return (
      <>
        <div className="detail-toolbar in-modal" role="toolbar" aria-label="Favorite detail toolbar">
          <span className="dt-title">
            {entry.title || "External file"}
            <small>External file · {entry.source || "Local"}</small>
          </span>
          <div className="dt-spacer" />
          <button
            type="button"
            className="dt-btn"
            title="Refresh (⌘R)"
            aria-label="Refresh"
            onClick={() => void handleRefreshDetail()}
            disabled={favorites.loading}
          >
            <RefreshIcon className="ico" />
          </button>
          <button
            type="button"
            className="dt-btn is-active"
            title="Remove from favorites"
            aria-label="Remove from favorites"
            disabled={selectedBusy}
            onClick={() => void handleUnfavorite(entry)}
          >
            <StarIcon className="ico" />
          </button>
          <button
            type="button"
            className="dt-btn"
            title="Copy path"
            aria-label="Copy path"
            onClick={() => void handleCopyPath(targetPath)}
          >
            {copied === "path" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
          </button>
          <span className="dt-sep" />
          {renderMoreMenu(false)}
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
        <div className="detail-meta fav-detail-meta">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          <span>{entry.source || "Local"}</span>
          <span className="dot" />
          <code title={targetPath}>{targetPath}</code>
          <span className="dot" />
          <span>{formatLongDate(entry.modifiedAt, entry.modifiedTs)}</span>
          {entry.favoritedAt ? (
            <>
              <span className="dot" />
              <span>Starred {formatShortDate(entry.favoritedAt)}</span>
            </>
          ) : null}
        </div>
        <div className="fav-modal-state">
          <div className="fav-modal-state-icon">
            <ExternalIcon className="ico" />
          </div>
          <strong>External file</strong>
          <p>
            External files are opened, edited, and managed from Local files. This favorite keeps
            the file handy and can be removed at any time.
          </p>
          <code className="fav-modal-path">{targetPath}</code>
          <div className="fav-modal-state-actions">
            <Button
              variant="forest"
              size="sm"
              leadingIcon={<FolderIcon className="ico" />}
              onClick={handleOpenLocalFiles}
            >
              Open Local files
            </Button>
            <Button
              variant="soft"
              size="sm"
              loading={selectedBusy}
              onClick={() => void handleUnfavorite(entry)}
            >
              Unfavorite
            </Button>
          </div>
        </div>
      </>
    );
  };

  const renderReadToolbar = (entry: FavoriteEntry) => {
    return (
      <div className="detail-toolbar in-modal" role="toolbar" aria-label="Favorite detail toolbar">
        <span className="dt-title">
          {detailTitle}
          <small>
            {[selectedMeta?.label, detail?.source || entry.source].filter(Boolean).join(" · ") ||
              "Favorite"}
          </small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className="dt-btn"
          title="Refresh (⌘R)"
          aria-label="Refresh"
          onClick={() => void handleRefreshDetail()}
          disabled={content.loading || favorites.loading}
        >
          <RefreshIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn is-active"
          title="Remove from favorites"
          aria-label="Remove from favorites"
          disabled={selectedBusy}
          onClick={() => void handleUnfavorite(entry)}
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
        {selectedTargetPath ? (
          <button
            type="button"
            className="dt-btn"
            title="Copy path"
            aria-label="Copy path"
            onClick={() => void handleCopyPath(selectedTargetPath)}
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

  const renderEditToolbar = (entry: FavoriteEntry) => {
    return (
      <div className="detail-toolbar in-modal" role="toolbar" aria-label="Favorite editor toolbar">
        <span className="dt-title">
          {detailTitle}
          <small>Editing</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className="dt-btn is-active"
          title="Remove from favorites"
          aria-label="Remove from favorites"
          disabled={selectedBusy}
          onClick={() => void handleUnfavorite(entry)}
        >
          <StarIcon className="ico" />
        </button>
        <button
          type="button"
          className={`dt-btn${split ? " accent" : ""}`}
          title="Toggle split preview (⌘\)"
          aria-label="Toggle split preview"
          aria-pressed={split}
          onClick={() => setSplit((value) => !value)}
          disabled={saving}
        >
          <SplitIcon className="ico" />
        </button>
        <span className="dt-sep" />
        <button
          type="button"
          className="dt-btn"
          title="Cancel editing · Preview (Esc)"
          aria-label="Cancel editing"
          onClick={cancelEdit}
          disabled={saving}
        >
          <EyeIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn save"
          title="Save (⌘S)"
          aria-label="Save"
          onClick={() => void saveEdit()}
          disabled={saving}
        >
          {saving ? <Spinner /> : <SaveIcon className="ico" />}
        </button>
      </div>
    );
  };

  const renderLibraryDetail = (entry: FavoriteEntry) => {
    const meta = selectedMeta ?? sourceMeta(entry);
    const metaPath = detail?.path ?? selectedTargetPath;
    const metaSource = detail?.source || entry.source || "Favorite";
    const metaDate = formatLongDate(
      detail?.modifiedAt ?? entry.modifiedAt,
      detail?.modifiedTs ?? entry.modifiedTs,
    );
    return (
      <>
        {editing && detail ? renderEditToolbar(entry) : renderReadToolbar(entry)}
        {detailLoading ? (
          <div className="fav-modal-state" role="status">
            <Spinner />
            <span>Loading favorite…</span>
          </div>
        ) : detailError ? (
          <div className="fav-modal-state" role="alert">
            <strong>Couldn't load this favorite</strong>
            <p>{detailError}</p>
            <div className="fav-modal-state-actions">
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
        ) : editing && detail ? (
          <>
            {saveError ? (
              <div className="fav-save-error" role="alert">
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
                  aria-label="Edit favorite content"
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
                aria-label="Edit favorite content"
                disabled={saving}
                autoFocus
              />
            )}
          </>
        ) : detail ? (
          <>
            {refreshError ? (
              <div className="fav-error-banner" role="alert">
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
            <div className="detail-meta fav-detail-meta">
              <Badge tone={meta.tone}>{meta.label}</Badge>
              <span>{metaSource}</span>
              <span className="dot" />
              <code title={metaPath}>{metaPath}</code>
              <span className="dot" />
              <span>{metaDate}</span>
              {entry.favoritedAt ? (
                <>
                  <span className="dot" />
                  <span>Starred {formatShortDate(entry.favoritedAt)}</span>
                </>
              ) : null}
            </div>
            {!detail.exists ? (
              <div className="fav-modal-state">
                <strong>Missing target</strong>
                <p>
                  The original file can no longer be found at <code>{entryPath(entry)}</code>. The
                  favorite stays listed until you remove it, or the file returns. Content is
                  unavailable while missing.
                </p>
                <div className="fav-modal-state-actions">
                  <Button
                    variant="soft"
                    size="sm"
                    leadingIcon={<RefreshIcon className="ico" />}
                    loading={content.loading}
                    onClick={() => void handleRefreshDetail()}
                  >
                    Refresh
                  </Button>
                  <Button
                    variant="soft"
                    size="sm"
                    loading={selectedBusy}
                    onClick={() => void handleUnfavorite(entry)}
                  >
                    Unfavorite
                  </Button>
                </div>
              </div>
            ) : detail.isBinary ? (
              <div className="fav-modal-state">
                {detail.imageBase64 && detail.imageMime ? (
                  <img
                    className="fav-binary-image"
                    src={`data:${detail.imageMime};base64,${detail.imageBase64}`}
                    alt={detail.title || "Binary preview"}
                  />
                ) : null}
                <strong>Binary file</strong>
                <p>This item is stored as a binary file and has no Markdown body to preview or edit.</p>
                <code className="fav-modal-path">{detail.path}</code>
              </div>
            ) : (
              <Markdown className="modal-transcript" content={detail.content} />
            )}
          </>
        ) : (
          <div className="fav-modal-state" role="status">
            <Spinner />
            <span>Loading favorite…</span>
          </div>
        )}
      </>
    );
  };

  const modalTitle = selectedIsExternal
    ? selectedEntry?.title || "External file"
    : detailTitle;

  return (
    <section className="page active">
      <div className="page-head">
        <div>
          <h1>Favorites</h1>
          <div className="eyebrow">FAVORITES · CROSS-TYPE COLLECTION</div>
        </div>
        <div className="page-head-actions">
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={favorites.loading}
            onClick={handleRefreshList}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="filter-row" role="group" aria-label="Filter favorites by source">
        {SOURCE_FILTERS.map((filter) => (
          <button
            key={filter.key}
            type="button"
            className={`filter-pill${sourceFilter === filter.key ? " active" : ""}`}
            aria-pressed={sourceFilter === filter.key}
            onClick={() => setSourceFilter(filter.key)}
          >
            {filter.label} <span className="count">{counts[filter.key]}</span>
          </button>
        ))}
        <span className="filter-spacer" />
        <div className="fav-toolbar-search">
          <Input
            inputSize="sm"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search favorites…"
            aria-label="Search favorites"
            leading={<SearchIcon className="ico" />}
            trailing={
              searchInput ? (
                <button
                  type="button"
                  className="fav-search-clear"
                  aria-label="Clear search"
                  onClick={() => setSearchInput("")}
                >
                  <XIcon className="ico" />
                </button>
              ) : undefined
            }
          />
        </div>
      </div>

      {favorites.status === "error" && favorites.items.length > 0 ? (
        <div className="fav-error-banner" role="alert">
          <span>Could not refresh favorites: {favorites.error ?? "Unknown error"}</span>
          <button type="button" className="link-btn" onClick={handleRefreshList}>
            Retry
          </button>
        </div>
      ) : null}

      {initialLoading ? (
        <div className="empty-state paper fav-list-state" role="status">
          <Spinner />
          <span>Loading favorites…</span>
        </div>
      ) : favorites.items.length === 0 && favorites.status === "error" ? (
        <EmptyState
          className="empty-state paper"
          icon={<StarIcon className="ico" />}
          title="Couldn't load favorites"
          description={favorites.error ?? "Favorites could not be loaded right now."}
          action={
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              onClick={handleRefreshList}
            >
              Try again
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          className="empty-state paper"
          icon={<StarIcon className="ico" />}
          title={
            favorites.items.length === 0
              ? "No favorites yet"
              : normalizedQuery
                ? "No favorites match"
                : `No ${SOURCE_FILTERS.find((filter) => filter.key === sourceFilter)?.emptyLabel ?? "favorite"} favorites`
          }
          description={
            favorites.items.length === 0
              ? "Star notes, clips, conversations, plans, imports, or files to keep them together here."
              : normalizedQuery
                ? `Nothing matches “${debouncedSearch.trim()}”. Clear the search or filter to browse everything you have starred.`
                : "Nothing matches this filter. Clear it to browse everything you have starred."
          }
          action={
            favorites.items.length === 0 ? (
              <div className="fav-empty-actions">
                <Button variant="soft" size="sm" onClick={() => setPage("notes")}>
                  Browse Notes
                </Button>
                <Button variant="soft" size="sm" onClick={() => setPage("clips")}>
                  Browse Clips
                </Button>
              </div>
            ) : (
              resetButton
            )
          }
        />
      ) : (
        <>
          <div className="fav-grid" id="fav-grid">
            {visibleItems.map((entry) => {
              const meta = sourceMeta(entry);
              const pathLabel = entryPath(entry);
              const busy = busyTargetId !== null;
              return (
                <article
                  key={entry.targetId}
                  className="fav-card"
                  data-missing={entry.exists ? undefined : "true"}
                  role="button"
                  tabIndex={0}
                  aria-label={`${meta.label}: ${entry.title || "Untitled favorite"}${entry.exists ? "" : " — missing target"}`}
                  onClick={() => openEntry(entry)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openEntry(entry);
                    }
                  }}
                >
                  <div className="fav-top">
                    <div className="fav-badges">
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </div>
                    <button
                      type="button"
                      className="fav-star-btn"
                      aria-label="Remove from favorites"
                      title="Remove from favorites"
                      disabled={busy}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleUnfavorite(entry);
                      }}
                    >
                      <StarIcon className="ico fav-star" />
                    </button>
                  </div>
                  <div className="fav-title">{entry.title || "Untitled favorite"}</div>
                  <div className="fav-excerpt">
                    {entry.exists
                      ? entry.preview || "No preview available."
                      : "The original file can no longer be found at this path. The favorite stays listed until you remove it, or the file returns."}
                  </div>
                  {!entry.exists ? (
                    <div className="fav-missing-row">
                      <span className="fav-missing">⚠ Missing target — source no longer exists</span>
                      <button
                        type="button"
                        className="link-btn fav-unfavorite-btn"
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleUnfavorite(entry);
                        }}
                      >
                        Unfavorite
                      </button>
                    </div>
                  ) : null}
                  <div className="fav-foot">
                    <span title={pathLabel}>{pathLabel}</span>
                    <span>{formatShortDate(entry.modifiedAt || entry.favoritedAt, entry.modifiedTs)}</span>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="pagination-bar">
            <span>
              Showing {visibleItems.length} of {filtered.length} favorites
            </span>
            {hasMoreLocal ? (
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<ChevronDownIcon className="ico" />}
                onClick={() => setVisibleLimit((limit) => limit + FAVORITES_PAGE_SIZE)}
              >
                Load more
              </Button>
            ) : null}
          </div>
        </>
      )}

      {selectedEntry ? (
        <ContentModal
          open
          detail
          hideHead
          title={modalTitle}
          onClose={handleModalClose}
        >
          {selectedIsExternal
            ? renderExternalDetail(selectedEntry)
            : renderLibraryDetail(selectedEntry)}
        </ContentModal>
      ) : null}

      <Dialog
        open={confirmDeleteOpen && Boolean(selectedEntry)}
        onClose={() => {
          if (!deleting) setConfirmDeleteOpen(false);
        }}
        size="sm"
        title="Delete this item?"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              onClick={() => setConfirmDeleteOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          This moves <code>{selectedTargetPath}</code> to the content trash and removes it from
          favorites.
        </p>
      </Dialog>
    </section>
  );
}
