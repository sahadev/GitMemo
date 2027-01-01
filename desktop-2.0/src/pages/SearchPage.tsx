import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Markdown from "../components/content/Markdown";
import {
  Button,
  Dialog,
  EmptyState,
  Spinner,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  EditIcon,
  ExportIcon,
  FolderIcon,
  MoreIcon,
  RefreshIcon,
  SaveIcon,
  SearchIcon,
  SplitIcon,
  StarIcon,
  TrashIcon,
  XIcon,
  cx,
} from "../components/ui";
import {
  useAutoLoadMore,
  useClickOutside,
  useContentDetail,
  usePendingOpenPath,
  useDebouncedValue,
  useKeyboardShortcuts,
  useMenuKeyboardNav,
  useOverview,
  usePage,
  usePlatformFlags,
  useSearch,
  useTimedCopy,
  useToast,
  type ContentDetail,
  type PageId,
  type SearchItem,
  type SearchTypeFilter,
  useShortcutSettings,
  useDocumentPrint,
} from "../hooks";
import "./search.css";
import { replaceMarkdownBody, stripMarkdownFrontmatter } from "../utils/markdown";
import { t } from "../i18n";
import { formatMonthDay } from "../utils/datetime";

type ChipMeta = { label: string; className: string };
interface DetailBadge {
  text: string;
  primary: boolean;
}

interface ChipSource {
  type?: string;
  sourceType?: string;
  kind?: string;
  path?: string;
}

const TYPE_FILTERS: { value: SearchTypeFilter; label: string }[] = [
  { value: "all", label: t("All") },
  { value: "note", label: t("Notes") },
  { value: "clip", label: t("Clips") },
  { value: "conversation", label: t("Conversations") },
  { value: "plan", label: t("Plans") },
  { value: "import", label: t("Imports") },
  { value: "config", label: t("Config") },
];

const BROWSE_SECTIONS: { page: PageId; label: string }[] = [
  { page: "notes", label: t("Notes") },
  { page: "clips", label: t("Clips") },
  { page: "conversations", label: t("Conversations") },
  { page: "imports", label: t("Imports") },
  { page: "config", label: t("Config") },
];

const BASE_RESCUE_TERMS = ["OAuth", "Clip", "Plan"];

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function joinPath(directory: string, relativePath: string): string {
  const separator = directory.includes("\\") && !directory.includes("/") ? "\\" : "/";
  const base = directory.endsWith("/") || directory.endsWith("\\") ? directory.slice(0, -1) : directory;
  return `${base}${separator}${relativePath.replace(/^[\\/]+/, "")}`;
}

function fallbackTitle(path: string): string {
  const name = path.split("/").filter(Boolean).pop() ?? path;
  return name.replace(/\.md$/i, "");
}

function chipFor(item: ChipSource): ChipMeta {
  const raw = (item.type || item.sourceType || "").toLowerCase();
  const kind = (item.kind || "").toLowerCase();
  const path = item.path || "";
  if (raw === "plan" || kind === "plan" || path.startsWith("plans/") || path.startsWith("notes/plan/")) {
    return { label: t("Plan"), className: "chip-plan" };
  }
  if (raw === "conversation" || kind === "conversation" || path.startsWith("conversations/")) {
    return { label: t("Conversation"), className: "chip-conv" };
  }
  if (raw === "clip" || kind === "clip" || path.startsWith("clips/")) {
    return { label: t("Clip"), className: "chip-clip" };
  }
  if (
    raw === "import" ||
    kind === "import" ||
    path.startsWith("imports/") ||
    path.startsWith("notes/imports/") ||
    path.startsWith("notes/import/")
  ) {
    return { label: t("Import"), className: "chip-import" };
  }
  if (
    raw === "config" ||
    kind === "config" ||
    path.startsWith("claude-config/") ||
    path.startsWith("cursor-config/")
  ) {
    return { label: t("Config"), className: "chip-config" };
  }
  if (raw === "note" || path.startsWith("notes/")) {
    return { label: t("Note"), className: "chip-note" };
  }
  if (!raw) return { label: t("Item"), className: "chip-muted" };
  return { label: raw.charAt(0).toUpperCase() + raw.slice(1), className: "chip-muted" };
}

function isConversationContent(detail: ContentDetail): boolean {
  const raw = (detail.sourceType || detail.kind || "").toLowerCase();
  return raw === "conversation" || detail.kind === "conversation" || detail.path.startsWith("conversations/");
}

function isClipContent(detail: ContentDetail): boolean {
  const raw = (detail.sourceType || detail.kind || "").toLowerCase();
  return raw === "clip" || detail.kind === "clip" || detail.path.startsWith("clips/");
}

function humanizeKind(raw: string): string {
  return raw
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDateLabel(value: string | undefined, timestamp: number | undefined): string {
  const date =
    typeof timestamp === "number" && timestamp > 0
      ? new Date(timestamp)
      : value
        ? new Date(value)
        : null;
  if (!date || Number.isNaN(date.getTime())) return value ? value : "";
  const now = new Date();
  const startOfDay = (input: Date) => new Date(input.getFullYear(), input.getMonth(), input.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const hhmm = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  if (diffDays === 0) return t("Today {0}", hhmm);
  if (diffDays === 1) return t("Yesterday {0}", hhmm);
  if (date.getFullYear() === now.getFullYear()) {
    if (diffDays > 1 && diffDays < 7) return formatMonthDay(date, { time: true });
    return formatMonthDay(date);
  }
  return formatMonthDay(date, { year: true });
}

function renderSnippet(text: string): ReactNode {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((part, index) => {
    if (!part) return null;
    const bold = /^\*\*([^*\n]+)\*\*$/.exec(part);
    if (bold) return <mark key={index}>{bold[1]}</mark>;
    return <span key={index}>{part}</span>;
  });
}

function buildRescueSuggestions(rawQuery: string): string[] {
  const cleaned = rawQuery
    .replace(/["'“”‘’「」『』【】《》()（）\[\]{}<>，,。.、；;：:！!？?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter(Boolean);
  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  const rawLower = rawQuery.trim().toLowerCase();
  const candidates = [cleaned, longest, ...words.slice(0, 2), ...BASE_RESCUE_TERMS];
  const seen = new Set<string>();
  const suggestions: string[] = [];
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (key === rawLower || seen.has(key)) continue;
    seen.add(key);
    suggestions.push(value);
    if (suggestions.length === 4) break;
  }
  return suggestions;
}

function buildDetailBadges(detail: ContentDetail, chip: ChipMeta): DetailBadge[] {
  const badges: DetailBadge[] = [{ text: chip.label, primary: true }];
  const add = (raw: string | undefined) => {
    const text = raw?.trim();
    if (!text) return;
    if (badges.some((badge) => badge.text.toLowerCase() === text.toLowerCase())) return;
    badges.push({ text, primary: false });
  };
  const kindLabel = humanizeKind(detail.kind);
  if (kindLabel && kindLabel.toLowerCase() !== chip.label.toLowerCase()) add(kindLabel);
  if (detail.source && detail.source.toLowerCase() !== chip.label.toLowerCase()) add(detail.source);
  return badges;
}

function toolbarSubtitle(detail: ContentDetail, chip: ChipMeta): string {
  const parts = [chip.label];
  if (detail.source && detail.source.toLowerCase() !== chip.label.toLowerCase()) parts.push(detail.source);
  return parts.join(" · ");
}

function ResultRow({
  item,
  active,
  onSelect,
}: {
  item: SearchItem;
  active: boolean;
  onSelect: (item: SearchItem) => void;
}) {
  const chip = chipFor(item);
  const title = item.title || fallbackTitle(item.path);
  const dateLabel = formatDateLabel(item.modifiedAt || item.date, item.modifiedTs);
  const snippet = item.snippet.replace(/\s+/g, " ").trim();
  const ariaLabel = [
    chip.label,
    title,
    item.starred ? t("Starred") : null,
    item.unread ? t("Unread") : null,
    !item.exists ? t("Missing") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      aria-label={ariaLabel}
      className={cx("search-page-result", active && "active", !item.exists && "is-missing")}
      onClick={() => onSelect(item)}
      title={title}
    >
      <span className={cx("chip", chip.className)}>{chip.label}</span>
      <span className="sp-copy">
        <strong>{title}</strong>
        <span className="sp-snippet">
          {snippet ? renderSnippet(snippet) : <span className="sp-snippet-empty">{item.source || chip.label}</span>}
        </span>
        <span className="sp-meta">
          {!item.exists ? <span className="sp-missing-label">{t("Missing ·")} </span> : null}
          {item.path}
          {dateLabel ? ` · ${dateLabel}` : ""}
        </span>
      </span>
      <span className="sp-flags" aria-hidden="true">
        {item.starred ? <StarIcon className="sp-flag-star" /> : null}
        {item.unread ? <span className="sp-flag-unread" /> : null}
        <ChevronRightIcon className="sp-chevron" />
      </span>
    </button>
  );
}

function SearchSkeleton() {
  return (
    <div className="sp-skeletons" role="status" aria-live="polite" aria-label={t("Searching the library")}>
      {[0, 1, 2, 3, 4].map((index) => (
        <div className="sp-skeleton-row" key={index}>
          <span className="sp-skeleton sp-skeleton-chip" />
          <span className="sp-skeleton-copy">
            <span className="sp-skeleton sp-skeleton-title" />
            <span className="sp-skeleton sp-skeleton-line" />
          </span>
        </div>
      ))}
    </div>
  );
}

const SEARCH_SESSION_KEY = "gitmemo-2.0-search-state";

interface SavedSearchSession {
  query: string;
  type: SearchTypeFilter;
  selectedPath?: string | null;
}

function readSavedSearchSession(): SavedSearchSession | null {
  try {
    const raw = sessionStorage.getItem(SEARCH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSearchSession>;
    const query = typeof parsed.query === "string" ? parsed.query : "";
    const type: SearchTypeFilter = parsed.type === "note" || parsed.type === "conversation" || parsed.type === "clip" ? parsed.type : "all";
    const selectedPath = typeof parsed.selectedPath === "string" ? parsed.selectedPath : null;
    return { query, type, selectedPath };
  } catch {
    return null;
  }
}

export default function SearchPage() {
  const printDocument = useDocumentPrint();
  const {
    query,
    type,
    items,
    total,
    hasMore,
    status,
    loading,
    loadingMore,
    error,
    searchContent,
    loadMore,
    refresh,
    clearSearch,
  } = useSearch();
  const {
    detail,
    path,
    loading: detailLoading,
    error: detailError,
    canEdit,
    canDelete,
    openContent,
    refreshContent,
    closeContent,
    saveContentDetail,
    setContentFavorite,
    deleteCurrentContent,
    revealContent,
    undoDelete,
  } = useContentDetail();
  const { setPage } = usePage();
  const { pendingOpenPath, consumePendingOpenPath } = usePendingOpenPath();
  const { showToast } = useToast();
  const shortcuts = useShortcutSettings();
  const { meta: overviewMeta } = useOverview();
  const flags = usePlatformFlags();
  const { copied, copyText, clearCopied } = useTimedCopy<string>({ resetDelay: 1600 });

  const savedSessionRef = useRef<SavedSearchSession | null>(null);
  if (savedSessionRef.current === null) savedSessionRef.current = readSavedSearchSession();
  const [input, setInput] = useState(() => savedSessionRef.current?.query ?? "");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [split, setSplit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [starBusy, setStarBusy] = useState(false);
  const [refreshingIndex, setRefreshingIndex] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const menuAnchorRef = useRef<HTMLDivElement>(null);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const lastRequestRef = useRef<string>("\u0000all");
  const debouncedInput = useDebouncedValue(input, 220);
  const menuRef = useMenuKeyboardNav(menuOpen, () => setMenuOpen(false));
  useClickOutside(menuAnchorRef, () => setMenuOpen(false), menuOpen);

  const storeQuery = query.trim();
  const hasStoreQuery = storeQuery.length > 0;
  const chip = detail ? chipFor(detail) : null;
  const detailIsConversation = detail ? isConversationContent(detail) : false;
  const detailIsClip = detail ? isClipContent(detail) : false;
  const canExportPdf = Boolean(detail && detail.exists && !detail.isBinary && !detailIsConversation);
  const canCopyClip = Boolean(
    detail && detailIsClip && detail.exists && !detail.isBinary && detail.content.trim().length > 0,
  );
  const detailDateLabel = detail ? formatDateLabel(detail.modifiedAt || detail.date, detail.modifiedTs) : "";
  const detailBadges = detail && chip ? buildDetailBadges(detail, chip) : [];
  const detailSubtitle = detail && chip ? toolbarSubtitle(detail, chip) : "";
  const revealLabel =
    flags.os === "macos"
      ? t("Reveal in Finder")
      : flags.os === "windows"
        ? t("Reveal in File Explorer")
        : t("Reveal in file manager");
  const filterLabel = TYPE_FILTERS.find((filter) => filter.value === type)?.label ?? type;
  const isInitialLoading = !error && items.length === 0 && (status === "idle" || status === "loading");
  const showResults = status !== "error" && items.length > 0;
  const showEmpty = status === "ready" && items.length === 0;
  const showSearchError = status === "error";
  const showLoadMoreError = status === "ready" && Boolean(error);
  const rescueSuggestions = showEmpty && hasStoreQuery ? buildRescueSuggestions(storeQuery) : [];
  const deleteMessage = detail
    ? detailIsConversation
      ? t("This moves “{0}” out of Conversations and into Recently Deleted.", detail.title)
      : t("This removes “{0}” from its source view and moves it to Recently Deleted.", detail.title)
    : "";

  let metaText: string;
  if (showSearchError) {
    metaText = "Search failed";
  } else if (status === "loading" || status === "idle") {
    metaText = hasStoreQuery ? t("Searching for “{0}”…", storeQuery) : t("Loading recent content…");
  } else if (hasStoreQuery) {
    metaText = t("{0} result{1} for “{2}”", total, total === 1 ? "" : "s", storeQuery);
  } else if (type !== "all") {
    metaText = t("Recent {0} · {1} item{2}", filterLabel, total, total === 1 ? "" : "s");
  } else {
    metaText = t("Recent & all content · {0} item{1}", total, total === 1 ? "" : "s");
  }

  let emptyTitle: string;
  let emptyDescription: string;
  if (hasStoreQuery) {
    emptyTitle = t("No matches for “{0}”", storeQuery);
    emptyDescription = "Try a shorter keyword, check the spelling, or browse a section instead.";
  } else if (type !== "all") {
    emptyTitle = t("No {0} yet", filterLabel.toLowerCase());
    emptyDescription = "Nothing in this view yet. Try another type filter or browse a section instead.";
  } else {
    emptyTitle = "No content yet";
    emptyDescription = "Your library is empty. Create a note or import files, then search across everything here.";
  }

  const emptyAction = hasStoreQuery ? (
    <div className="sp-empty-actions">
      <Button variant="soft" size="sm" onClick={handleClear}>
        {t("Clear query")}
      </Button>
      {type !== "all" ? (
        <Button variant="soft" size="sm" onClick={() => handleTypeChange("all")}>
          {t("Show all types")}
        </Button>
      ) : null}
      <Button variant="soft" size="sm" onClick={() => setPage("notes")}>
        {t("Notes")}
      </Button>
      <Button variant="soft" size="sm" onClick={() => setPage("clips")}>
        {t("Clips")}
      </Button>
      <Button variant="soft" size="sm" onClick={() => setPage("conversations")}>
        {t("Conversations")}
      </Button>
    </div>
  ) : type !== "all" ? (
    <div className="sp-empty-actions">
      <Button variant="soft" size="sm" onClick={() => handleTypeChange("all")}>
        {t("Show all types")}
      </Button>
    </div>
  ) : undefined;

  const { sentinelRef } = useAutoLoadMore({
    hasMore: status === "ready" && hasMore && !error,
    loading,
    loadingMore,
    onLoadMore: loadMore,
    rootMargin: "120px 0px",
  });

  const previousPathRef = useRef<string | null>(path);

  useEffect(() => {
    const saved = savedSessionRef.current;
    const nextQuery = saved?.query ?? "";
    const nextType = saved?.type ?? "all";
    lastRequestRef.current = `${nextQuery}\u0000${nextType}`;
    closeContent();
    void searchContent(nextQuery, nextType);
    if (saved?.selectedPath) void openContent(saved.selectedPath);
    inputRef.current?.focus();
    return () => {
      clearSearch();
      closeContent();
    };
  }, [searchContent, clearSearch, closeContent, openContent]);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        SEARCH_SESSION_KEY,
        JSON.stringify({ query: input.trim(), type, selectedPath: path ?? null }),
      );
    } catch {
      /* sessionStorage unavailable */
    }
  }, [input, type, path]);

  useEffect(() => {
    if (!pendingOpenPath) return;
    consumePendingOpenPath();
    void openContent(pendingOpenPath);
  }, [pendingOpenPath, consumePendingOpenPath, openContent]);

  useEffect(() => {
    const nextQuery = debouncedInput.trim();
    if (lastRequestRef.current === "\u0000all" && nextQuery === "") return;
    const key = `${nextQuery}\u0000${type}`;
    if (lastRequestRef.current === key) return;
    lastRequestRef.current = key;
    void searchContent(nextQuery, type);
  }, [debouncedInput, type, searchContent]);

  useEffect(() => {
    if (previousPathRef.current === path) return;
    previousPathRef.current = path;
    setEditing(false);
    setDraft("");
    setSaving(false);
    setSplit(false);
    setMenuOpen(false);
    setDeleteOpen(false);
    clearCopied();
  }, [path, clearCopied]);

  useEffect(() => {
    if (editing) editRef.current?.focus();
  }, [editing]);

  function runSearchNow(rawQuery: string, nextType: SearchTypeFilter) {
    const nextQuery = rawQuery.trim();
    lastRequestRef.current = `${nextQuery}\u0000${nextType}`;
    void searchContent(nextQuery, nextType);
  }

  function handleSelectResult(item: SearchItem) {
    if (editing) discardEditing(false);
    setMenuOpen(false);
    void openContent(item.path);
  }

  function handleTypeChange(nextType: SearchTypeFilter) {
    if (nextType === type) return;
    runSearchNow(debouncedInput, nextType);
  }

  function handleSuggestion(suggestion: string) {
    setInput(suggestion);
    runSearchNow(suggestion, type);
    inputRef.current?.focus();
  }

  function discardEditing(notify: boolean) {
    if (!editing) {
      setDraft("");
      setSplit(false);
      return;
    }
    setEditing(false);
    setDraft("");
    setSplit(false);
    if (notify) showToast(t("Editing cancelled · changes discarded"));
  }

  function handleClear() {
    setInput("");
    discardEditing(false);
    setMenuOpen(false);
    setDeleteOpen(false);
    closeContent();
    runSearchNow("", type);
    inputRef.current?.focus();
  }

  function beginEdit() {
    if (!detail || !canEdit || editing) return;
    setDraft(stripMarkdownFrontmatter(detail.content));
    setEditing(true);
    setMenuOpen(false);
  }

  function cancelEditing() {
    if (!editing) return;
    discardEditing(true);
  }

  async function handleSave() {
    if (!detail || !editing || saving) return;
    setSaving(true);
    try {
      const result = await saveContentDetail(replaceMarkdownBody(detail.content, draft));
      setEditing(false);
      setDraft("");
      setSplit(false);
      showToast(result.committed ? t("Saved · committed to Git") : t("Changes saved"), { tone: "success" });
    } catch (cause) {
      showToast(t("Couldn't save changes: {0}", errorMessage(cause)), { tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStar() {
    if (!detail || !detail.exists || starBusy) return;
    const next = !detail.starred;
    setStarBusy(true);
    try {
      await setContentFavorite(next);
      showToast(next ? t("Added to favorites") : t("Removed from favorites"), { tone: "success" });
    } catch (cause) {
      showToast(t("Couldn't update favorite: {0}", errorMessage(cause)), { tone: "error" });
    } finally {
      setStarBusy(false);
    }
  }

  async function handleCopyClip() {
    if (!detail || !canCopyClip) return;
    const ok = await copyText(stripMarkdownFrontmatter(detail.content), "clip");
    if (ok) showToast(t("Clip content copied"), { tone: "success" });
  }

  async function handleCopyPath() {
    if (!detail) return;
    setMenuOpen(false);
    const syncDir = overviewMeta?.syncDir?.trim() || "";
    const target = syncDir ? joinPath(syncDir, detail.path) : detail.path;
    const ok = await copyText(target, "path");
    if (ok) {
      showToast(syncDir ? t("Full path copied · {0}", target) : t("Path copied · {0}", detail.path), {
        tone: "success",
      });
    }
  }

  async function handleReveal() {
    if (!detail) return;
    setMenuOpen(false);
    try {
      await revealContent(detail.path);
    } catch (cause) {
      showToast(t("Couldn't reveal item: {0}", errorMessage(cause)), { tone: "error" });
    }
  }

  function handleExportPdf() {
    if (!detail || !canExportPdf) return;
    setMenuOpen(false);
    if (typeof window.print !== "function") {
      showToast(t("Printing isn't available in this environment"), { tone: "error" });
      return;
    }
    showToast(t("Opening system print dialog…"));
    window.setTimeout(() => {
      try {
        void printDocument();
      } catch (cause) {
        showToast(t("Couldn't open the print dialog: {0}", errorMessage(cause)), { tone: "error" });
      }
    }, 80);
  }

  async function handleRefreshIndex() {
    if (refreshingIndex) return;
    setRefreshingIndex(true);
    try {
      await refresh();
      showToast(t("Search index refreshed"), { tone: "success" });
    } finally {
      setRefreshingIndex(false);
    }
  }

  async function handleRefreshDetail() {
    if (!path || detailLoading) return;
    await Promise.all([refreshContent(), refresh()]);
    showToast(t("Search result refreshed from disk"), { tone: "success" });
  }

  function handleRefreshShortcut() {
    if (path) {
      void handleRefreshDetail();
    } else {
      void handleRefreshIndex();
    }
  }

  function handleRetrySearch() {
    runSearchNow(input, type);
  }

  function handleCloseDetail() {
    discardEditing(false);
    setMenuOpen(false);
    closeContent();
  }

  function requestDelete() {
    if (!detail || !canDelete) return;
    setMenuOpen(false);
    setDeleteOpen(true);
  }

  async function handleConfirmDelete() {
    if (!detail || deleting) return;
    const deletedPath = detail.path;
    const deletedLabel = chip?.label ?? t("Item");
    const currentIndex = items.findIndex((item) => item.path === deletedPath);
    const nextPath =
      (currentIndex >= 0
        ? items[currentIndex + 1]?.path ?? items[currentIndex - 1]?.path
        : items.find((item) => item.path !== deletedPath)?.path) ?? null;
    setDeleting(true);
    try {
      const result = await deleteCurrentContent();
      setDeleteOpen(false);
      setEditing(false);
      setDraft("");
      setSplit(false);
      setMenuOpen(false);
      if (result.canUndo) {
        showToast(t("{0} moved to Recently Deleted", deletedLabel), {
          duration: 7000,
          action: {
            label: t("Undo"),
            onClick: async () => {
              try {
                const undone = await undoDelete();
                await refreshRef.current();
                showToast(undone.message || t("Restored from Recently Deleted"), { tone: "success" });
              } catch (cause) {
                showToast(t("Couldn't undo delete: {0}", errorMessage(cause)), { tone: "error" });
              }
            },
          },
        });
      } else {
        showToast(result.message || t("{0} deleted", deletedLabel), { tone: "success" });
      }
      if (nextPath) await openContent(nextPath);
    } catch (cause) {
      setDeleteOpen(false);
      showToast(t("Couldn't delete: {0}", errorMessage(cause)), { tone: "error" });
    } finally {
      setDeleting(false);
    }
  }

  useKeyboardShortcuts([
    {
      shortcut: "CmdOrCtrl+S",
      handler: () => {
        void handleSave();
      },
      enabled: editing,
      allowInEditable: true,
    },
    {
      shortcut: shortcuts.toggleSplitPreview,
      handler: () => setSplit((value) => !value),
      enabled: editing,
      allowInEditable: true,
    },
    {
      shortcut: "Escape",
      handler: cancelEditing,
      enabled: editing,
      allowInEditable: true,
    },
    {
      shortcut: "Escape",
      handler: () => {
        if (deleteOpen) {
          setDeleteOpen(false);
          return;
        }
        if (menuOpen) {
          setMenuOpen(false);
          return;
        }
        if (path) closeContent();
      },
      enabled: !editing && (Boolean(path) || deleteOpen || menuOpen),
    },
    {
      shortcut: shortcuts.refreshSelected,
      handler: handleRefreshShortcut,
      enabled: !editing && !deleteOpen,
      allowInEditable: true,
    },
    {
      shortcut: shortcuts.favoriteSelected,
      handler: () => {
        void handleToggleStar();
      },
      enabled: Boolean(detail?.exists) && !deleteOpen,
      allowInEditable: false,
    },
    {
      shortcut: shortcuts.editSelected,
      handler: beginEdit,
      enabled: canEdit && !editing && !deleteOpen,
      allowInEditable: false,
    },
    {
      shortcut: shortcuts.copySelected,
      handler: () => {
        void handleCopyClip();
      },
      enabled: canCopyClip && !editing && !deleteOpen,
      allowInEditable: false,
    },
    {
      shortcut: shortcuts.deleteSelected,
      handler: requestDelete,
      enabled: canDelete && !editing && !deleteOpen,
      allowInEditable: false,
    },
    {
      shortcut: shortcuts.moreActions,
      handler: () => setMenuOpen((value) => !value),
      enabled: Boolean(detail) && !editing && !deleteOpen,
      allowInEditable: true,
    },
    {
      shortcut: "Escape",
      handler: handleCloseDetail,
      enabled: Boolean(detail) && !editing && !deleteOpen && !menuOpen,
      allowInEditable: false,
    },
  ]);

  const editingSubtitle = draft !== (detail?.content ?? "") ? "Editing · Unsaved changes" : t("Editing");

  return (
    <section className="page active sp-page">
      <div className="page-head">
        <div>
          <h1>{t("Search")}</h1>
          <div className="eyebrow">{t("SEARCH · FULL LIBRARY")}</div>
        </div>
        <div className="page-head-actions">
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={refreshingIndex}
            onClick={() => void handleRefreshIndex()}
          >
            {t("Refresh index")}
          </Button>
        </div>
      </div>

      <div className="search-page-layout">
        <div className="search-page-left">
          <div className="search-page-input">
            <SearchIcon className="ico" />
            <input
              ref={inputRef}
              id="sp-input"
              type="search"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  const pendingKey = `${input.trim()}\u0000${type}`;
                  if (items.length > 0 && lastRequestRef.current === pendingKey) {
                    handleSelectResult(items[0]);
                  } else {
                    runSearchNow(input, type);
                  }
                  return;
                }
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  if (items.length === 0) return;
                  event.preventDefault();
                  const delta = event.key === "ArrowDown" ? 1 : -1;
                  const current = items.findIndex((item) => item.path === path);
                  if (current === -1) {
                    handleSelectResult(items[delta > 0 ? 0 : items.length - 1]);
                    return;
                  }
                  const next = current + delta;
                  if (next < 0) {
                    handleSelectResult(items[0]);
                  } else if (next >= items.length) {
                    if (hasMore && !loadingMore) void loadMore();
                    handleSelectResult(items[items.length - 1]);
                  } else {
                    handleSelectResult(items[next]);
                  }
                }
              }}
              placeholder={t("Search everything… (⌘K opens quick search)")}
              autoComplete="off"
              spellCheck={false}
              aria-label={t("Search the whole library")}
            />
            <button
              className="icon-btn sp-clear-btn"
              type="button"
              title={t("Clear query")}
              aria-label={t("Clear query")}
              onClick={handleClear}
            >
              <XIcon className="ico" />
            </button>
          </div>

          <div className="sp-type-pills" role="group" aria-label={t("Filter search results by type")}>
            {TYPE_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                className={cx("filter-pill", type === filter.value && "active")}
                aria-pressed={type === filter.value}
                onClick={() => handleTypeChange(filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </div>

          {showEmpty ? (
            <div className="rescue-row" role="group" aria-label={t("Rescue suggestions")}>
              <span className="sp-rescue-label">{hasStoreQuery ? t("Try instead:") : t("Browse:")}</span>
              {hasStoreQuery
                ? rescueSuggestions.map((suggestion) => (
                    <button key={suggestion} type="button" onClick={() => handleSuggestion(suggestion)}>
                      {suggestion}
                    </button>
                  ))
                : BROWSE_SECTIONS.map((section) => (
                    <button key={section.page} type="button" onClick={() => setPage(section.page)}>
                      {section.label}
                    </button>
                  ))}
            </div>
          ) : null}

          <div
            className={cx("search-page-results", loading && items.length > 0 && "is-loading")}
            role={showResults ? "listbox" : undefined}
            aria-label={showResults ? t("Search results") : undefined}
            aria-busy={loading || undefined}
          >
            {isInitialLoading ? <SearchSkeleton /> : null}

            {showSearchError ? (
              <EmptyState
                className="sp-results-empty"
                icon={<SearchIcon className="ico" />}
                title={t("Search failed")}
                description={error ?? t("Something went wrong while searching the library.")}
                action={
                  <div className="sp-empty-actions">
                    <Button variant="soft" size="sm" onClick={handleRetrySearch}>
                      {t("Retry search")}
                    </Button>
                    {input ? (
                      <Button variant="soft" size="sm" onClick={handleClear}>
                        {t("Clear query")}
                      </Button>
                    ) : null}
                  </div>
                }
              />
            ) : null}

            {showResults ? (
              <>
                {items.map((item) => (
                  <ResultRow
                    key={item.path}
                    item={item}
                    active={path === item.path}
                    onSelect={handleSelectResult}
                  />
                ))}
                {loading ? (
                  <div className="sp-list-loading" role="status">
                    <Spinner /> {t("Searching…")}
                  </div>
                ) : null}
              </>
            ) : null}

            {showEmpty ? (
              <EmptyState
                compact
                className="sp-results-empty"
                icon={<SearchIcon className="ico" />}
                title={emptyTitle}
                description={emptyDescription}
                action={emptyAction}
              />
            ) : null}
          </div>

          <div className="sp-results-footer">
            {showLoadMoreError ? (
              <div className="sp-inline-error" role="alert">
                <span>{t("Couldn't load more results:")} {error}</span>
                <button type="button" onClick={() => void loadMore()}>
                  {t("Retry")}
                </button>
              </div>
            ) : null}
            <div className="sp-results-meta" id="sp-meta" aria-live="polite">
              {metaText}
            </div>
            {status === "ready" ? (
              <div className="sp-results-count">
                {t("Showing")} {items.length} of {total}
              </div>
            ) : null}
            {status === "ready" && hasMore && !error ? (
              <div className="sp-load-more" ref={sentinelRef}>
                <Button variant="ghost" size="sm" loading={loadingMore} onClick={() => void loadMore()}>
                  {t("Load more")}
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="search-page-detail">
          {detail ? (
            <>
              {editing ? (
                <div className="detail-toolbar sp-detail-toolbar" role="toolbar" aria-label={t("Search result toolbar")}>
                  <span className="dt-title">
                    {detail.title}
                    <small>{editingSubtitle}</small>
                  </span>
                  <div className="dt-spacer" />
                  <button
                    className={cx("dt-btn", detail.starred && "is-active")}
                    type="button"
                    title={detail.starred ? t("Unstar (⌘⇧S)") : t("Star (⌘⇧S)")}
                    aria-label={detail.starred ? t("Unstar") : t("Star")}
                    aria-pressed={detail.starred}
                    disabled={!detail.exists || starBusy || saving}
                    onClick={() => void handleToggleStar()}
                  >
                    <StarIcon className="ico" />
                  </button>
                  <button
                    className={cx("dt-btn", split && "accent")}
                    type="button"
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
                    className="dt-btn"
                    type="button"
                    title={t("Cancel (Esc)")}
                    aria-label={t("Cancel editing")}
                    disabled={saving}
                    onClick={cancelEditing}
                  >
                    <XIcon className="ico" />
                  </button>
                  <button
                    className="dt-btn save"
                    type="button"
                    title={t("Save (⌘S)")}
                    aria-label={t("Save changes")}
                    disabled={saving}
                    onClick={() => void handleSave()}
                  >
                    {saving ? <Spinner /> : <SaveIcon className="ico" />}
                  </button>
                </div>
              ) : (
                <div className="detail-toolbar sp-detail-toolbar" role="toolbar" aria-label={t("Search result toolbar")}>
                  <span className="dt-title">
                    {detail.title}
                    <small>{detailSubtitle}</small>
                  </span>
                  <div className="dt-spacer" />
                  <button
                    className={cx("dt-btn", detailLoading && "is-busy")}
                    type="button"
                    title={t("Refresh (⌘R)")}
                    aria-label={t("Refresh result")}
                    disabled={detailLoading}
                    onClick={() => void handleRefreshDetail()}
                  >
                    <RefreshIcon className="ico" />
                  </button>
                  <button
                    className={cx("dt-btn", detail.starred && "is-active")}
                    type="button"
                    title={detail.starred ? t("Unstar (⌘⇧S)") : t("Star (⌘⇧S)")}
                    aria-label={detail.starred ? t("Unstar") : t("Star")}
                    aria-pressed={detail.starred}
                    disabled={!detail.exists || starBusy}
                    onClick={() => void handleToggleStar()}
                  >
                    <StarIcon className="ico" />
                  </button>
                  {canEdit ? (
                    <button
                      className="dt-btn"
                      type="button"
                      title={t("Edit (⌘E)")}
                      aria-label={t("Edit")}
                      onClick={beginEdit}
                    >
                      <EditIcon className="ico" />
                    </button>
                  ) : null}
                  {canCopyClip ? (
                    <button
                      className={cx("dt-btn", copied === "clip" && "accent")}
                      type="button"
                      title={copied === "clip" ? t("Clip content copied") : t("Copy clip content (⌘⇧C)")}
                      aria-label={t("Copy clip content")}
                      onClick={() => void handleCopyClip()}
                    >
                      {copied === "clip" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
                    </button>
                  ) : null}
                  {canDelete ? (
                    <button
                      className="dt-btn danger"
                      type="button"
                      title={t("Delete (⌘Delete)")}
                      aria-label={t("Delete")}
                      onClick={requestDelete}
                    >
                      <TrashIcon className="ico" />
                    </button>
                  ) : null}
                  <span className="dt-sep" />
                  <div className="dt-menu-anchor" ref={menuAnchorRef}>
                    <button
                      className="dt-btn"
                      type="button"
                      title={t("More actions (⌘.)")}
                      aria-label={t("More actions")}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick={() => setMenuOpen((value) => !value)}
                    >
                      <MoreIcon className="ico" />
                    </button>
                    {menuOpen ? (
                      <div className="more-menu sp-more-menu" role="menu" aria-label={t("More actions")} tabIndex={-1} ref={menuRef}>
                        <button
                          className="more-item"
                          type="button"
                          role="menuitem"
                          title={revealLabel}
                          onClick={() => void handleReveal()}
                        >
                          <FolderIcon className="ico" />
                          {revealLabel}
                        </button>
                        <button
                          className="more-item"
                          type="button"
                          role="menuitem"
                          onClick={() => void handleCopyPath()}
                        >
                          {copied === "path" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
                          {copied === "path" ? t("Path copied") : t("Copy full path")}
                        </button>
                        {canExportPdf ? (
                          <button className="more-item" type="button" role="menuitem" onClick={handleExportPdf}>
                            <ExportIcon className="ico" />
                            {t("Export PDF")}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              )}

              <div className="sp-detail-meta-row">
                <div className="sp-detail-badges">
                  {detailBadges.map((badge) => (
                    <span
                      key={badge.text}
                      className={cx("chip", badge.primary && chip ? chip.className : "chip-muted")}
                    >
                      {badge.text}
                    </span>
                  ))}
                  {detail.unread ? (
                    <span className="sp-detail-unread">
                      <i />
                      {t("Unread")}
                    </span>
                  ) : null}
                </div>
                <div className="sp-detail-path-line">
                  <span className="search-detail-meta" title={detail.path}>
                    {detail.path}
                  </span>
                  {detailDateLabel ? <span className="sp-detail-date">{detailDateLabel}</span> : null}
                </div>
              </div>

              {detailError ? (
                <div className="sp-detail-error" role="alert">
                  <span>{t("Couldn't refresh this document:")} {detailError}</span>
                  <button type="button" onClick={() => void refreshContent()}>
                    {t("Retry")}
                  </button>
                </div>
              ) : null}

              {editing ? (
                <div className={split ? "split-view sp-edit-split" : "sp-edit-single"}>
                  <textarea
                    ref={editRef}
                    className="edit-area"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    spellCheck={false}
                    aria-label={t("Edit {0}", detail.title)}
                    placeholder={t("Write Markdown…")}
                  />
                  {split ? (
                    <Markdown
                      className="preview-pane"
                      content={draft.trim() ? draft : t("*Nothing to preview yet.*")}
                      filePath={detail.path}
                    />
                  ) : null}
                </div>
              ) : !detail.exists ? (
                <EmptyState
                  compact
                  className="sp-detail-body-empty"
                  icon={<FolderIcon className="ico" />}
                  title={t("Item not found")}
                  description={t("This result is indexed, but the file no longer exists on disk.")}
                  action={
                    <Button variant="soft" size="sm" onClick={() => void refreshContent()}>
                      {t("Retry")}
                    </Button>
                  }
                />
              ) : detail.isBinary ? (
                <EmptyState
                  compact
                  className="sp-detail-body-empty"
                  icon={<FolderIcon className="ico" />}
                  title={t("Preview unavailable")}
                  description={t("This file isn't a Markdown document, so it can't be shown here.")}
                />
              ) : detail.content.trim() ? (
                <Markdown className="search-detail-body" content={detail.content} filePath={detail.path} />
              ) : (
                <div className="sp-empty-doc">{t("This document is empty.")}</div>
              )}
            </>
          ) : path && detailLoading ? (
            <EmptyState
              className="sp-detail-empty"
              icon={<Spinner />}
              title={t("Loading document…")}
              description={<span className="sp-detail-path">{path}</span>}
            />
          ) : path && detailError ? (
            <EmptyState
              className="sp-detail-empty"
              icon={<XIcon className="ico" />}
              title={t("Couldn't open this result")}
              description={detailError}
              action={
                <div className="sp-empty-actions">
                  <Button variant="soft" size="sm" onClick={() => void refreshContent()}>
                    {t("Retry")}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleCloseDetail}>
                    {t("Close")}
                  </Button>
                </div>
              }
            />
          ) : (
            <EmptyState
              className="sp-detail-empty"
              icon={<SearchIcon className="ico" />}
              title={t("Nothing selected")}
              description={t("Choose a result on the left to preview its content and actions here.")}
            />
          )}
        </div>
      </div>

      <Dialog
        open={deleteOpen}
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        title={chip ? t("Delete {0}?", chip.label.toLowerCase()) : t("Delete item?")}
        size="sm"
        footer={
          <>
            <Button variant="soft" size="sm" disabled={deleting} onClick={() => setDeleteOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button variant="danger" size="sm" loading={deleting} onClick={() => void handleConfirmDelete()}>
              {t("Delete")}
            </Button>
          </>
        }
      >
        <p className="sp-confirm-copy">{deleteMessage}</p>
      </Dialog>

      {detail && canExportPdf && !editing
        ? createPortal(
            <div className="sp-print-doc" aria-hidden="true">
              <h1>{detail.title}</h1>
              <div className="sp-print-meta">
                {[chip?.label, detail.source, detail.path, detailDateLabel].filter(Boolean).join(" · ")}
              </div>
              <Markdown className="sp-print-body" content={detail.content} />
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
