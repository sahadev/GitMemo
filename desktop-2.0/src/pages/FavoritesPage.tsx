import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  PageTopCollapseButton,
  PageTopRestore,
  usePageTopCollapse,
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
  usePendingOpenPath,
  useDebouncedValue,
  useExternalFiles,
  useFavorites,
  useKeyboardShortcuts,
  useMenuKeyboardNav,
  useOverview,
  usePage,
  usePlatformFlags,
  useTimedCopy,
  useToast,
  type FavoriteEntry,
  useShortcutSettings,
  useDocumentPrint,
} from "../hooks";
import "./favorites.css";
import { t } from "../i18n";
import { formatMonthDay } from "../utils/datetime";

type SourceFilter = "all" | "note" | "clip" | "conversation" | "plan" | "import" | "config" | "external";

const SOURCE_FILTERS: { key: SourceFilter; label: string; emptyLabel: string }[] = [
  { key: "all", label: t("All"), emptyLabel: "favorite" },
  { key: "note", label: t("Notes"), emptyLabel: t("Note") },
  { key: "clip", label: t("Clips"), emptyLabel: t("Clip") },
  { key: "conversation", label: t("Conversations"), emptyLabel: t("Conversation") },
  { key: "plan", label: t("Plans"), emptyLabel: t("Plan") },
  { key: "import", label: t("Imports"), emptyLabel: t("Import") },
  { key: "config", label: t("Config"), emptyLabel: t("Config") },
  { key: "external", label: t("External"), emptyLabel: t("External file") },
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

function joinPath(directory: string, relativePath: string): string {
  const separator = directory.includes("\\") && !directory.includes("/") ? "\\" : "/";
  const base = directory.endsWith("/") || directory.endsWith("\\") ? directory.slice(0, -1) : directory;
  return `${base}${separator}${relativePath.replace(/^[\\/]+/, "")}`;
}

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown|mdx|mdc)$/i.test(path);
}

function formatBytes(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) return "—";
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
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
    return { label: t("External file"), tone: "neutral" };
  }
  switch (entry.sourceType) {
    case "note":
      return { label: t("Note"), tone: "note" };
    case "clip":
      return { label: t("Clip"), tone: "clip" };
    case "conversation":
      return { label: t("Conversation"), tone: "conversation" };
    case "plan":
      return { label: t("Plan"), tone: "plan" };
    case "import":
      return { label: t("Import"), tone: "import" };
    case "config":
      return { label: t("Config"), tone: "config" };
    default: {
      const relPath = entry.relPath ?? "";
      if (relPath.startsWith("conversations/")) return { label: t("Conversation"), tone: "conversation" };
      if (relPath.startsWith("clips/")) return { label: t("Clip"), tone: "clip" };
      if (relPath.startsWith("plans/") || relPath.startsWith("notes/plan/")) {
        return { label: t("Plan"), tone: "plan" };
      }
      if (relPath.startsWith("imports/") || relPath.startsWith("notes/imports/")) {
        return { label: t("Import"), tone: "import" };
      }
      if (relPath.startsWith("claude-config/") || relPath.startsWith("cursor-config/")) {
        return { label: t("Config"), tone: "config" };
      }
      if (relPath.startsWith("notes/")) return { label: t("Note"), tone: "note" };
      return { label: entry.source || t("File"), tone: SOURCE_TONE[entry.sourceType] ?? "neutral" };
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

export default function FavoritesPage() {
  const printDocument = useDocumentPrint();
  const favorites = useFavorites();
  const pageTop = usePageTopCollapse("gitmemo-favorites-page-top-collapsed");
  const content = useContentDetail();
  const { pendingOpenPath, consumePendingOpenPath } = usePendingOpenPath();
  const external = useExternalFiles();
  const { meta: overviewMeta } = useOverview();
  const platform = usePlatformFlags();
  const { setPage } = usePage();
  const { showToast } = useToast();
  const shortcuts = useShortcutSettings();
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
  const externalRequestRef = useRef(0);
  const menuRef = useMenuKeyboardNav(menuOpen, () => setMenuOpen(false));
  useClickOutside(menuAnchorRef, () => setMenuOpen(false), menuOpen);

  /* Page bootstrap: favorites are loaded once by the page, refreshed manually. */
  useEffect(() => {
    void favorites.load();
  }, [favorites.load]);

  useEffect(
    () => () => {
      externalRequestRef.current += 1;
      content.closeContent();
      external.closeExternalFile();
    },
    [content.closeContent, external.closeExternalFile],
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
  const selectedTargetPath = selectedEntry
    ? selectedIsExternal
      ? selectedEntry.absolutePath ?? entryPath(selectedEntry)
      : selectedEntry.relPath ?? entryPath(selectedEntry)
    : "";
  const selectedRelPath = selectedEntry?.relPath ?? null;
  const detail = content.detail;
  const externalDetail = selectedIsExternal ? external.detail : null;
  const modalOpen = selectedEntry !== null;
  const detailLoading =
    !selectedIsExternal && !detail && (content.status === "loading" || content.status === "idle");
  const detailError =
    !selectedIsExternal && !detail && content.status === "error"
      ? content.error ?? t("Could not load this favorite.")
      : null;
  const refreshError =
    !selectedIsExternal && detail && content.status === "error" ? content.error : null;
  const externalLoading =
    selectedIsExternal && !externalDetail && external.detailStatus !== "error";
  const externalError =
    selectedIsExternal && !externalDetail && external.detailStatus === "error"
      ? external.detailError ?? t("Could not read this external file.")
      : null;

  const canEditDetail = selectedIsExternal
    ? Boolean(externalDetail) && !external.detailLoading
    : Boolean(detail && detail.exists && content.canEdit && !detail.isBinary);
  const canDeleteDetail = Boolean(
    !selectedIsExternal && detail && detail.exists && content.canDelete,
  );
  const allowPdf = selectedIsExternal
    ? Boolean(externalDetail)
    : Boolean(
        detail &&
          detail.exists &&
          !detail.isBinary &&
          detail.sourceType !== "conversation" &&
          detail.kind !== "conversation" &&
          !detail.path.startsWith("conversations/"),
      );
  const detailTitle = selectedIsExternal
    ? basename(externalDetail?.path ?? selectedTargetPath) || selectedEntry?.title?.trim() || t("Untitled favorite")
    : detail?.title?.trim() || selectedEntry?.title?.trim() || t("Untitled favorite");
  const selectedMeta = selectedEntry ? sourceMeta(selectedEntry) : null;
  const selectedBusy = Boolean(selectedEntry && busyTargetId === selectedEntry.targetId);
  const revealLabel =
    platform.os === "windows"
      ? t("Reveal in File Explorer")
      : platform.os === "linux"
        ? t("Reveal in File Manager")
        : t("Reveal in Finder");

  /* If a selected favorite disappears from the list (unfavorited or deleted elsewhere), close it. */
  useEffect(() => {
    if (selectedId && !selectedEntry) {
      externalRequestRef.current += 1;
      content.closeContent();
      external.closeExternalFile();
      setSelectedId(null);
    }
  }, [selectedId, selectedEntry, content.closeContent, external.closeExternalFile]);

  const closeDetailModal = () => {
    setMenuOpen(false);
    setConfirmDeleteOpen(false);
    setEditing(false);
    setSplit(false);
    setDraft("");
    setSaveError(null);
    externalRequestRef.current += 1;
    content.closeContent();
    external.closeExternalFile();
    setSelectedId(null);
  };

  const resetFilters = () => {
    setSourceFilter("all");
    setSearchInput("");
  };

  const loadExternalFavorite = async (entry: FavoriteEntry) => {
    const absolutePath = entry.absolutePath?.trim();
    if (!absolutePath) return;
    const requestId = ++externalRequestRef.current;
    try {
      await external.addExternalFile(absolutePath);
    } catch {
      /* Already indexed or the file can't be added — openExternalFile reports the real error. */
    }
    if (externalRequestRef.current !== requestId) return;
    await external.openExternalFile(absolutePath);
  };

  const openEntry = (entry: FavoriteEntry) => {
    const isExternalEntry = entry.isExternal || (!entry.relPath && Boolean(entry.absolutePath));
    if (!isExternalEntry && !entry.exists) {
      showToast(t("Missing target — source no longer exists"), { tone: "error" });
      return;
    }
    const absolutePath = isExternalEntry ? entry.absolutePath?.trim() : "";
    if (isExternalEntry && !absolutePath) {
      showToast(t("External favorite has no path"), { tone: "error" });
      return;
    }
    setSelectedId(entry.targetId);
    if (isExternalEntry) {
      externalRequestRef.current += 1;
      content.closeContent();
      external.closeExternalFile();
      void loadExternalFavorite(entry);
      return;
    }
    externalRequestRef.current += 1;
    external.closeExternalFile();
    if (entry.relPath) void content.openContent(entry.relPath);
  };

  useEffect(() => {
    if (!pendingOpenPath) return;
    const match = favorites.items.find(
      (entry) => entry.relPath === pendingOpenPath || entry.targetId === pendingOpenPath,
    );
    if (!match) return;
    consumePendingOpenPath();
    openEntry(match);
  }, [pendingOpenPath, favorites.items, consumePendingOpenPath]);

  const handleRefreshList = () => {
    void favorites.refresh();
  };

  const handleRefreshDetail = async () => {
    if (!selectedEntry) return;
    if (selectedIsExternal || !selectedRelPath) {
      await Promise.all([favorites.refresh(), loadExternalFavorite(selectedEntry)]);
      return;
    }
    await Promise.all([content.refreshContent(), favorites.refresh()]);
  };

  const handleUnfavorite = async (entry: FavoriteEntry) => {
    if (busyTargetId) return;
    const wasSelected = selectedId === entry.targetId;
    const isExternalEntry = entry.isExternal || !entry.relPath;
    setBusyTargetId(entry.targetId);
    try {
      await favorites.unfavorite(entry);
      if (isExternalEntry) external.closeExternalFile();
      if (wasSelected) closeDetailModal();
      showToast(
        isExternalEntry ? t("Removed from favorites · file on disk untouched") : t("Removed from favorites"),
        { tone: "success" },
      );
    } catch (error) {
      showToast(t("Could not remove favorite: {0}", errorMessage(error)), { tone: "error" });
    } finally {
      setBusyTargetId(null);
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

  const startEdit = () => {
    if (!canEditDetail) return;
    const sourceContent = selectedIsExternal ? externalDetail?.content ?? "" : detail?.content ?? "";
    setDraft(sourceContent);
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
      if (selectedIsExternal) {
        await external.saveExternalFileDetail(draft);
        setEditing(false);
        setSplit(false);
        setDraft("");
        showToast(t("File saved"), { tone: "success" });
      } else {
        const result = await content.saveContentDetail(draft);
        setEditing(false);
        setSplit(false);
        setDraft("");
        showToast(result.committed ? t("Saved · committed to Git") : t("Saved"), { tone: "success" });
      }
    } catch (error) {
      const message = errorMessage(error);
      setSaveError(message);
      showToast(t("Save failed: {0}", message), { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (deleting || !selectedEntry) return;
    if (selectedIsExternal) {
      await handleUnfavorite(selectedEntry);
      return;
    }
    setDeleting(true);
    try {
      const result = await content.deleteCurrentContent();
      closeDetailModal();
      if (result.canUndo) {
        showToast(result.message || t("Moved to Recently Deleted"), {
          duration: 7000,
          action: {
            label: t("Undo"),
            onClick: async () => {
              try {
                const undone = await content.undoDelete();
                showToast(undone.message || t("Restored from Recently Deleted"), { tone: "success" });
              } catch (error) {
                showToast(t("Couldn't undo delete: {0}", errorMessage(error)), { tone: "error" });
              }
            },
          },
        });
      } else {
        showToast(result.message || t("Deleted"), { tone: "success" });
      }
    } catch (error) {
      showToast(t("Delete failed: {0}", errorMessage(error)), { tone: "error" });
    } finally {
      setDeleting(false);
    }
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

  const handleReveal = async () => {
    setMenuOpen(false);
    if (!selectedEntry) return;
    try {
      if (selectedIsExternal) {
        await external.revealPath(selectedTargetPath);
      } else {
        await content.revealContent(content.detail?.path ?? selectedRelPath ?? selectedTargetPath);
      }
      showToast(t("Revealed in file manager"), { tone: "success" });
    } catch (error) {
      showToast(t("Couldn't reveal file: {0}", errorMessage(error)), { tone: "error" });
    }
  };

  const handleCopyFullPath = async () => {
    setMenuOpen(false);
    if (!selectedEntry || !selectedTargetPath) return;
    let target = selectedTargetPath;
    let relativeFallback = false;
    if (!selectedIsExternal) {
      const syncDir = overviewMeta?.syncDir?.trim() || "";
      const rel = content.detail?.path ?? selectedRelPath ?? selectedTargetPath;
      if (syncDir) target = joinPath(syncDir, rel);
      else {
        target = rel;
        relativeFallback = true;
      }
    }
    const ok = await copyText(target, "path");
    if (ok) {
      showToast(relativeFallback ? t("Relative path copied · {0}", target) : t("Full path copied · {0}", target), {
        tone: "success",
      });
    }
  };

  const handleExportPdf = () => {
    setMenuOpen(false);
    if (typeof window.print !== "function") {
      showToast(t("Printing isn't available in this environment"), { tone: "error" });
      return;
    }
    showToast(t("Opening print dialog…"));
    window.setTimeout(() => {
      try {
        void printDocument();
      } catch (error) {
        showToast(t("Couldn't open the print dialog: {0}", errorMessage(error)), { tone: "error" });
      }
    }, 80);
  };

  function focusFavoriteCard(delta: number) {
    const cards = Array.from(
      document.querySelectorAll<HTMLElement>('.page-keepalive[aria-hidden="false"] .fav-card'),
    );
    if (cards.length === 0) return;
    const current = cards.indexOf(document.activeElement as HTMLElement);
    const next =
      current === -1
        ? delta > 0
          ? 0
          : cards.length - 1
        : Math.min(cards.length - 1, Math.max(0, current + delta));
    cards[next]?.focus({ preventScroll: true });
    cards[next]?.scrollIntoView({ block: "nearest" });
  }

  useKeyboardShortcuts(
    [
      { shortcut: "ArrowDown", enabled: !modalOpen && !confirmDeleteOpen, handler: () => focusFavoriteCard(1) },
      { shortcut: "ArrowUp", enabled: !modalOpen && !confirmDeleteOpen, handler: () => focusFavoriteCard(-1) },
      {
        shortcut: "Escape",
        enabled: modalOpen && !confirmDeleteOpen && !menuOpen,
        handler: closeDetailModal,
      },
    ],
    { enabled: !modalOpen || !confirmDeleteOpen },
  );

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

  const resetButton = (
    <Button variant="soft" size="sm" onClick={resetFilters}>
      {t("Show all favorites")}
    </Button>
  );

  const renderMoreMenu = (includePdf: boolean) => {
    if (!selectedEntry || !selectedTargetPath) return null;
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
            <button
              type="button"
              className="more-item"
              role="menuitem"
              onClick={() => void handleReveal()}
            >
              <FolderIcon className="ico" />
              {revealLabel}
            </button>
            <button type="button" className="more-item" role="menuitem" onClick={() => void handleCopyFullPath()}>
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

  const renderExternalDetail = (entry: FavoriteEntry) => {
    const meta = sourceMeta(entry);
    const targetPath = entry.absolutePath ?? entryPath(entry);
    const extDetail = externalDetail;
    const isMarkdown = isMarkdownPath(extDetail?.path ?? targetPath);
    const loading = externalLoading;
    const error = externalError;
    const looksMissing = !entry.exists || /not found|no such file/i.test(error ?? "");

    if (editing && extDetail) {
      return (
        <>
          {renderEditToolbar(entry)}
          {renderEditSurface(isMarkdown)}
        </>
      );
    }

    return (
      <>
        <div className="detail-toolbar in-modal" role="toolbar" aria-label={t("Favorite detail toolbar")}>
          <span className="dt-title">
            {detailTitle}
            <small>{t("External file ·")} {entry.source || t("Local")}</small>
          </span>
          <div className="dt-spacer" />
          <button
            type="button"
            className="dt-btn"
            title={t("Refresh (⌘R)")}
            aria-label={t("Refresh")}
            onClick={() => void handleRefreshDetail()}
            disabled={external.detailLoading}
          >
            <RefreshIcon className="ico" />
          </button>
          <button
            type="button"
            className="dt-btn is-active"
            title={t("Remove from favorites")}
            aria-label={t("Remove from favorites")}
            disabled={selectedBusy}
            onClick={() => void handleUnfavorite(entry)}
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
          {extDetail ? (
            <button
              type="button"
              className="dt-btn"
              title={t("Copy content")}
              aria-label={t("Copy content")}
              onClick={() => void handleCopyContent(extDetail.content)}
            >
              {copied === "content" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
            </button>
          ) : null}
          <button
            type="button"
            className="dt-btn"
            title={t("Copy path")}
            aria-label={t("Copy path")}
            onClick={() => void handleCopyPath(targetPath)}
          >
            {copied === "path" ? <CheckIcon className="ico" /> : <NoteIcon className="ico" />}
          </button>
          <button
            type="button"
            className="dt-btn danger"
            title={t("Remove from favorites (file on disk is kept)")}
            aria-label={t("Remove from favorites")}
            disabled={selectedBusy}
            onClick={() => void handleUnfavorite(entry)}
          >
            <TrashIcon className="ico" />
          </button>
          <span className="dt-sep" />
          {renderMoreMenu(Boolean(extDetail))}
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
        {loading ? (
          <div className="fav-modal-state" role="status">
            <Spinner />
            <span>{t("Loading file…")}</span>
          </div>
        ) : error || !extDetail ? (
          <div className="fav-modal-state" role="alert">
            <div className="fav-modal-state-icon">
              <ExternalIcon className="ico" />
            </div>
            <strong>{looksMissing ? t("Missing file") : t("Couldn't open external file")}</strong>
            <p>
              {looksMissing
                ? t("The original file can no longer be found at this path. The favorite stays listed until you remove it, or the file returns.")
                : t("This external file could not be opened right now.")}
            </p>
            {error ? <p className="fav-external-error-detail">{error}</p> : null}
            <code className="fav-modal-path">{targetPath}</code>
            <div className="fav-modal-state-actions">
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={external.detailLoading}
                onClick={() => void handleRefreshDetail()}
              >
                {t("Retry")}
              </Button>
              <Button
                variant="soft"
                size="sm"
                loading={selectedBusy}
                onClick={() => void handleUnfavorite(entry)}
              >
                {t("Unfavorite")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="detail-meta fav-detail-meta">
              <Badge tone={meta.tone}>{meta.label}</Badge>
              <span>{entry.source || t("Local")}</span>
              <span className="dot" />
              <code title={extDetail.path}>{extDetail.path}</code>
              {Number.isFinite(extDetail.sizeBytes) ? (
                <>
                  <span className="dot" />
                  <span>{formatBytes(extDetail.sizeBytes)}</span>
                </>
              ) : null}
              {extDetail.modifiedAt || entry.modifiedAt ? (
                <>
                  <span className="dot" />
                  <span>
                    {formatLongDate(extDetail.modifiedAt || entry.modifiedAt, entry.modifiedTs)}
                  </span>
                </>
              ) : null}
              {entry.favoritedAt ? (
                <>
                  <span className="dot" />
                  <span>{t("Starred")} {formatShortDate(entry.favoritedAt)}</span>
                </>
              ) : null}
            </div>
            {extDetail.content.length > 0 ? (
              isMarkdown ? (
                <Markdown className="modal-transcript" content={extDetail.content} />
              ) : (
                <pre className="modal-transcript fav-external-pre">{extDetail.content}</pre>
              )
            ) : (
              <div className="modal-transcript fav-external-empty">
                {t("This file is empty. Choose Edit to add content.")}
              </div>
            )}
          </>
        )}
      </>
    );
  };

  const renderReadToolbar = (entry: FavoriteEntry) => {
    return (
      <div className="detail-toolbar in-modal" role="toolbar" aria-label={t("Favorite detail toolbar")}>
        <span className="dt-title">
          {detailTitle}
          <small>
            {[selectedMeta?.label, detail?.source || entry.source].filter(Boolean).join(" · ") ||
              t("Favorite")}
          </small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className="dt-btn"
          title={t("Refresh (⌘R)")}
          aria-label={t("Refresh")}
          onClick={() => void handleRefreshDetail()}
          disabled={content.loading || favorites.loading}
        >
          <RefreshIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn is-active"
          title={t("Remove from favorites")}
          aria-label={t("Remove from favorites")}
          disabled={selectedBusy}
          onClick={() => void handleUnfavorite(entry)}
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
        {selectedTargetPath ? (
          <button
            type="button"
            className="dt-btn"
            title={t("Copy path")}
            aria-label={t("Copy path")}
            onClick={() => void handleCopyPath(selectedTargetPath)}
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

  const renderEditToolbar = (entry: FavoriteEntry) => {
    return (
      <div className="detail-toolbar in-modal" role="toolbar" aria-label={t("Favorite editor toolbar")}>
        <span className="dt-title">
          {detailTitle}
          <small>{t("Editing")}</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className="dt-btn is-active"
          title={t("Remove from favorites")}
          aria-label={t("Remove from favorites")}
          disabled={selectedBusy}
          onClick={() => void handleUnfavorite(entry)}
        >
          <StarIcon className="ico" />
        </button>
        <button
          type="button"
          className={`dt-btn${split ? " accent" : ""}`}
          title={t("Toggle split preview (⌘\\)")}
          aria-label={t("Toggle split preview")}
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
          title={t("Cancel editing · Preview (Esc)")}
          aria-label={t("Cancel editing")}
          onClick={cancelEdit}
          disabled={saving}
        >
          <EyeIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn save"
          title={t("Save (⌘S)")}
          aria-label={t("Save")}
          onClick={() => void saveEdit()}
          disabled={saving}
        >
          {saving ? <Spinner /> : <SaveIcon className="ico" />}
        </button>
      </div>
    );
  };

  const renderEditSurface = (markdownPreview: boolean) => (
    <>
      {saveError ? (
        <div className="fav-save-error" role="alert">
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
            aria-label={t("Edit favorite content")}
            disabled={saving}
            autoFocus
          />
          {markdownPreview ? (
            <Markdown className="preview-pane" content={draft} />
          ) : (
            <pre className="preview-pane fav-external-pre">{draft || " "}</pre>
          )}
        </div>
      ) : (
        <textarea
          className="edit-area"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          spellCheck={false}
          aria-label={t("Edit favorite content")}
          disabled={saving}
          autoFocus
        />
      )}
    </>
  );

  const renderLibraryDetail = (entry: FavoriteEntry) => {
    const meta = selectedMeta ?? sourceMeta(entry);
    const metaPath = detail?.path ?? selectedTargetPath;
    const metaSource = detail?.source || entry.source || t("Favorite");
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
            <span>{t("Loading favorite…")}</span>
          </div>
        ) : detailError ? (
          <div className="fav-modal-state" role="alert">
            <strong>{t("Couldn't load this favorite")}</strong>
            <p>{detailError}</p>
            <div className="fav-modal-state-actions">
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
        ) : editing && detail ? (
          renderEditSurface(true)
        ) : detail ? (
          <>
            {refreshError ? (
              <div className="fav-error-banner" role="alert">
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
                  <span>{t("Starred")} {formatShortDate(entry.favoritedAt)}</span>
                </>
              ) : null}
            </div>
            {!detail.exists ? (
              <div className="fav-modal-state">
                <strong>{t("Missing target")}</strong>
                <p>
                  {t("The original file can no longer be found at")} <code>{entryPath(entry)}</code>{t(". The favorite stays listed until you remove it, or the file returns. Content is unavailable while missing.")}
                </p>
                <div className="fav-modal-state-actions">
                  <Button
                    variant="soft"
                    size="sm"
                    leadingIcon={<RefreshIcon className="ico" />}
                    loading={content.loading}
                    onClick={() => void handleRefreshDetail()}
                  >
                    {t("Refresh")}
                  </Button>
                  <Button
                    variant="soft"
                    size="sm"
                    loading={selectedBusy}
                    onClick={() => void handleUnfavorite(entry)}
                  >
                    {t("Unfavorite")}
                  </Button>
                </div>
              </div>
            ) : detail.isBinary ? (
              <div className="fav-modal-state">
                {detail.imageBase64 && detail.imageMime ? (
                  <img
                    className="fav-binary-image"
                    src={`data:${detail.imageMime};base64,${detail.imageBase64}`}
                    alt={detail.title || t("Binary preview")}
                  />
                ) : null}
                <strong>{t("Binary file")}</strong>
                <p>{t("This item is stored as a binary file and has no Markdown body to preview or edit.")}</p>
                <code className="fav-modal-path">{detail.path}</code>
              </div>
            ) : (
              <Markdown className="modal-transcript" content={detail.content} filePath={detail.path} />
            )}
          </>
        ) : (
          <div className="fav-modal-state" role="status">
            <Spinner />
            <span>{t("Loading favorite…")}</span>
          </div>
        )}
      </>
    );
  };

  const modalTitle = detailTitle;
  const printableContent =
    selectedEntry && !editing
      ? selectedIsExternal
        ? externalDetail?.content ?? null
        : allowPdf && detail
          ? detail.content
          : null
      : null;
  const printableIsMarkdown = selectedIsExternal
    ? isMarkdownPath(externalDetail?.path ?? selectedTargetPath)
    : true;
  const printableMeta = selectedIsExternal
    ? [selectedMeta?.label ?? t("External file"), selectedEntry?.source, externalDetail?.path ?? selectedTargetPath]
        .filter(Boolean)
        .join(" · ")
    : [
        selectedMeta?.label,
        detail?.source,
        detail?.path ?? selectedTargetPath,
        detail ? formatLongDate(detail.modifiedAt, detail.modifiedTs) : null,
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <section className="page active">
      {pageTop.collapsed ? (
        <PageTopRestore title={t("Favorites")} onExpand={pageTop.expand} />
      ) : (
        <>
      <div className="page-head">
        <div>
          <h1>{t("Favorites")}</h1>
          <div className="eyebrow">{t("FAVORITES · CROSS-TYPE COLLECTION")}</div>
        </div>
        <div className="page-head-actions">
          <PageTopCollapseButton title={t("Favorites")} onClick={pageTop.collapse} />
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={favorites.loading}
            onClick={handleRefreshList}
          >
            {t("Refresh")}
          </Button>
        </div>
      </div>

      <div className="filter-row" role="group" aria-label={t("Filter favorites by source")}>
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
            placeholder={t("Search favorites…")}
            aria-label={t("Search favorites")}
            leading={<SearchIcon className="ico" />}
            trailing={
              searchInput ? (
                <button
                  type="button"
                  className="fav-search-clear"
                  aria-label={t("Clear search")}
                  onClick={() => setSearchInput("")}
                >
                  <XIcon className="ico" />
                </button>
              ) : undefined
            }
          />
        </div>
      </div>
        </>
      )}

      {favorites.status === "error" && favorites.items.length > 0 ? (
        <div className="fav-error-banner" role="alert">
          <span>{t("Could not refresh favorites:")} {favorites.error ?? t("Unknown error")}</span>
          <button type="button" className="link-btn" onClick={handleRefreshList}>
            {t("Retry")}
          </button>
        </div>
      ) : null}

      {initialLoading ? (
        <div className="empty-state paper fav-list-state" role="status">
          <Spinner />
          <span>{t("Loading favorites…")}</span>
        </div>
      ) : favorites.items.length === 0 && favorites.status === "error" ? (
        <EmptyState
          className="empty-state paper"
          icon={<StarIcon className="ico" />}
          title={t("Couldn't load favorites")}
          description={favorites.error ?? t("Favorites could not be loaded right now.")}
          action={
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              onClick={handleRefreshList}
            >
              {t("Try again")}
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          className="empty-state paper"
          icon={<StarIcon className="ico" />}
          title={
            favorites.items.length === 0
              ? t("No favorites yet")
              : normalizedQuery
                ? t("No favorites match")
                : t("No {0} favorites", SOURCE_FILTERS.find((filter) => filter.key === sourceFilter)?.emptyLabel ?? "favorite")
          }
          description={
            favorites.items.length === 0
              ? t("Star notes, clips, conversations, plans, imports, or files to keep them together here.")
              : normalizedQuery
                ? t("Nothing matches “{0}”. Clear the search or filter to browse everything you have starred.", debouncedSearch.trim())
                : t("Nothing matches this filter. Clear it to browse everything you have starred.")
          }
          action={
            favorites.items.length === 0 ? (
              <div className="fav-empty-actions">
                <Button variant="soft" size="sm" onClick={() => setPage("notes")}>
                  {t("Browse Notes")}
                </Button>
                <Button variant="soft" size="sm" onClick={() => setPage("clips")}>
                  {t("Browse Clips")}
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
                  aria-label={`${meta.label}: ${entry.title || t("Untitled favorite")}${entry.exists ? "" : " — missing target"}`}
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
                      aria-label={t("Remove from favorites")}
                      title={t("Remove from favorites")}
                      disabled={busy}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleUnfavorite(entry);
                      }}
                    >
                      <StarIcon className="ico fav-star" />
                    </button>
                  </div>
                  <div className="fav-title">{entry.title || t("Untitled favorite")}</div>
                  <div className="fav-excerpt">
                    {entry.exists
                      ? entry.preview || t("No preview available.")
                      : t("The original file can no longer be found at this path. The favorite stays listed until you remove it, or the file returns.")}
                  </div>
                  {!entry.exists ? (
                    <div className="fav-missing-row">
                      <span className="fav-missing">{t("⚠ Missing target — source no longer exists")}</span>
                      <button
                        type="button"
                        className="link-btn fav-unfavorite-btn"
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleUnfavorite(entry);
                        }}
                      >
                        {t("Unfavorite")}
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
              {t("Showing {0} of {1} favorites", visibleItems.length, filtered.length)}
            </span>
            {hasMoreLocal ? (
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<ChevronDownIcon className="ico" />}
                onClick={() => setVisibleLimit((limit) => limit + FAVORITES_PAGE_SIZE)}
              >
                {t("Load more")}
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
        title={t("Delete this item?")}
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              onClick={() => setConfirmDeleteOpen(false)}
              disabled={deleting}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t("Delete")}
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          {t("This moves")} <code>{selectedTargetPath}</code> {t("to the content trash and removes it from favorites.")}
        </p>
      </Dialog>

      {printableContent !== null
        ? createPortal(
            <div className="sp-print-doc" aria-hidden="true">
              <h1>{detailTitle}</h1>
              <div className="sp-print-meta">{printableMeta}</div>
              {printableIsMarkdown ? (
                <Markdown className="sp-print-body" content={printableContent} />
              ) : (
                <pre className="sp-print-body fav-print-pre">{printableContent}</pre>
              )}
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
