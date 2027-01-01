import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import ContentModal from "../components/content/ContentModal";
import Markdown from "../components/content/Markdown";
import {
  Button,
  ChatIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  Dialog,
  EditIcon,
  EmptyState,
  ExpandIcon,
  FolderIcon,
  Input,
  MoreIcon,
  PageTopCollapseButton,
  PageTopRestore,
  usePageTopCollapse,
  RefreshIcon,
  SaveIcon,
  SearchIcon,
  SplitIcon,
  Spinner,
  StarIcon,
  TrashIcon,
  XIcon,
} from "../components/ui";
import {
  useAutoLoadMore,
  useClickOutside,
  useContentDetail,
  usePendingOpenPath,
  useConversations,
  useDebouncedValue,
  useKeyboardShortcuts,
  useListKeyboardNavigation,
  useListNavigation,
  useMenuKeyboardNav,
  useOverview,
  usePlatformFlags,
  useRelativeTimeTick,
  useResizablePanel,
  useTimedCopy,
  useToast,
  useUnread,
  type ContentDetail,
  type ContentItem,
  type ConversationsFilter,
  useShortcutSettings,
} from "../hooks";
import "./conversations.css";
import { t } from "../i18n";
import { formatMonthDay } from "../utils/datetime";

type ConversationSource = ConversationsFilter["source"];
type ConversationSort = ConversationsFilter["sort"];
type EditFormat =
  | "heading"
  | "bold"
  | "italic"
  | "strike"
  | "code"
  | "link"
  | "quote"
  | "bullet"
  | "ordered"
  | "codeblock";

interface WindowWithFind extends Window {
  find?: (
    text: string,
    caseSensitive?: boolean,
    backwards?: boolean,
    wrapAround?: boolean,
    wholeWord?: boolean,
    searchInFrames?: boolean,
    showDialog?: boolean,
  ) => boolean;
}

const SOURCE_OPTIONS: Array<{ value: ConversationSource; label: string }> = [
  { value: "all", label: t("All") },
  { value: "claude-code", label: t("Claude Code") },
  { value: "codex", label: t("Codex") },
  { value: "other", label: t("Other") },
];

const SORT_OPTIONS: Array<{ value: ConversationSort; label: string }> = [
  { value: "updated", label: t("Recently updated") },
  { value: "created", label: t("Recently created") },
  { value: "title", label: t("Title A–Z") },
];

const FORMAT_BUTTONS: Array<{ action: EditFormat; label: ReactNode; title: string }> = [
  { action: "heading", label: "H2", title: t("Heading") },
  { action: "bold", label: <b>B</b>, title: t("Bold (⌘B)") },
  { action: "italic", label: <i>I</i>, title: t("Italic (⌘I)") },
  { action: "strike", label: <s>S</s>, title: t("Strikethrough") },
  { action: "code", label: "</>", title: t("Inline code") },
  { action: "link", label: "↗", title: t("Link") },
  { action: "quote", label: "”", title: t("Quote") },
];

const LIST_FORMAT_BUTTONS: Array<{ action: EditFormat; label: ReactNode; title: string }> = [
  { action: "bullet", label: "•", title: t("Bullet list") },
  { action: "ordered", label: "1.", title: t("Numbered list") },
  { action: "codeblock", label: "{ }", title: t("Code block") },
];

const INT_FORMAT = new Intl.NumberFormat("en-US");

function formatInt(value: number): string {
  return INT_FORMAT.format(value);
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function formatClock(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatListDate(date: Date | null, fallback: string, now: Date): string {
  if (!date) return fallback || "—";
  const dayDiff = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (dayDiff === 0) return t("Today {0}", formatClock(date));
  if (dayDiff === 1) return t("Yesterday {0}", formatClock(date));
  if (date.getFullYear() === now.getFullYear()) return formatMonthDay(date);
  return formatMonthDay(date, { year: true });
}

function formatDetailDate(date: Date | null, fallback: string): string {
  if (!date) return fallback || "—";
  return formatMonthDay(date, { year: true, time: true });
}

function timestampFallback(ts: number): Date | null {
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const date = new Date(ts);
  return Number.isNaN(date.getTime()) ? null : date;
}

function itemListDate(item: ContentItem): Date | null {
  return parseDate(item.modifiedAt) ?? parseDate(item.date) ?? timestampFallback(item.modifiedTs);
}

function itemCapturedDate(
  item: Pick<ContentItem | ContentDetail, "date" | "modifiedAt" | "modifiedTs">,
): Date | null {
  return parseDate(item.date) ?? parseDate(item.modifiedAt) ?? timestampFallback(item.modifiedTs);
}

function itemUpdatedDate(
  item: Pick<ContentItem | ContentDetail, "date" | "modifiedAt" | "modifiedTs">,
): Date | null {
  return parseDate(item.modifiedAt) ?? parseDate(item.date) ?? timestampFallback(item.modifiedTs);
}

function singleLine(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function toolKey(item: { tool?: string; source?: string }): Exclude<ConversationSource, "all"> {
  if (item.tool === "claude-code" || item.tool === "codex" || item.tool === "other") {
    return item.tool;
  }
  const source = (item.source ?? "").toLowerCase();
  if (source.includes("claude")) return "claude-code";
  if (source.includes("codex")) return "codex";
  return "other";
}

function sourceLabel(item: { tool?: string; source?: string }): string {
  const tool = toolKey(item);
  if (tool === "claude-code") return t("Claude Code");
  if (tool === "codex") return t("Codex");
  return item.source && item.source !== "Conversation" ? item.source : t("Other");
}

function sourceChipClass(item: { tool?: string; source?: string }): string {
  const tool = toolKey(item);
  const tone = tool === "claude-code" ? "claude" : tool === "codex" ? "codex" : "other";
  return `chip chip-conv conv-chip conv-chip-${tone}`;
}

function fallbackTitle(path: string): string {
  const name = path.split("/").pop()?.replace(/\.(md|markdown)$/i, "") ?? "";
  return name || path || t("Untitled conversation");
}

function isConversationPath(path: string | null | undefined): path is string {
  return Boolean(path && path.startsWith("conversations/"));
}

function countMatches(text: string, query: string): number {
  if (!query) return 0;
  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();
  let count = 0;
  let index = 0;
  while (index <= haystack.length) {
    const found = haystack.indexOf(needle, index);
    if (found === -1) break;
    count += 1;
    index = found + needle.length;
  }
  return count;
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

const UNREAD_FOLDERS = ["notes", "conversations", "plans"];

function isUnreadTrackedPath(path: string | null | undefined): path is string {
  if (!path) return false;
  return UNREAD_FOLDERS.includes(path.split("/")[0] ?? "");
}

function joinPath(directory: string, relativePath: string): string {
  const separator = directory.includes("\\") && !directory.includes("/") ? "\\" : "/";
  const base = directory.endsWith("/") || directory.endsWith("\\") ? directory.slice(0, -1) : directory;
  return `${base}${separator}${relativePath.replace(/^[\\/]+/, "")}`;
}

/** Hide leading YAML frontmatter from rendered Markdown; metadata is shown in the header. */
function stripFrontmatter(raw: string): string {
  const text = raw.replace(/^\uFEFF/, "");
  if (!text.startsWith("---")) return raw;
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return raw;
  let end = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === "---") {
      end = index;
      break;
    }
  }
  if (end === -1) return raw;
  let hasEntry = false;
  for (let index = 1; index < end; index += 1) {
    if (/^[A-Za-z0-9_-]+\s*:/.test(lines[index])) {
      hasEntry = true;
      break;
    }
  }
  if (!hasEntry) return raw;
  return lines.slice(end + 1).join("\n").replace(/^\s*\n/, "");
}

export default function ConversationsPage() {
  const conv = useConversations();
  const detailView = useContentDetail();
  const { pendingOpenPath, consumePendingOpenPath } = usePendingOpenPath();
  const { showToast } = useToast();
  const shortcuts = useShortcutSettings();
  const { meta: overviewMeta } = useOverview();
  const pageTop = usePageTopCollapse("gitmemo-conversations-page-top-collapsed");
  const { markRead } = useUnread();
  const { copyText, copied } = useTimedCopy<string>({ resetDelay: 1600, errorPrefix: t("Copy failed") });
  const platform = usePlatformFlags();
  const panel = useResizablePanel("conversations-list", 360, 280, 520);
  useRelativeTimeTick(60_000);

  const markedReadRef = useRef<Set<string>>(new Set());
  const markReadOnce = useCallback(
    (path: string | null | undefined) => {
      if (!isUnreadTrackedPath(path)) return;
      if (markedReadRef.current.has(path)) return;
      markedReadRef.current.add(path);
      void markRead(path).catch(() => {
        markedReadRef.current.delete(path);
      });
    },
    [markRead],
  );

  const [searchInput, setSearchInput] = useState(conv.query);
  const debouncedSearch = useDebouncedValue(searchInput, 250);
  const [sortOpen, setSortOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [listCollapsed, setListCollapsed] = useState(() => {
    try {
      return localStorage.getItem("gitmemo-conversations-list-collapsed") === "true";
    } catch {
      return false;
    }
  });
  const [capturing, setCapturing] = useState(false);
  const [starBusy, setStarBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!pendingOpenPath) return;
    if (!pendingOpenPath.startsWith("conversations/")) return;
    consumePendingOpenPath();
    if (editing) return;
    markReadOnce(pendingOpenPath);
    void detailView.openContent(pendingOpenPath);
  }, [pendingOpenPath, consumePendingOpenPath, detailView.openContent, editing, markReadOnce]);


  const [draft, setDraft] = useState("");
  const [splitPreview, setSplitPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [history, setHistory] = useState<{ entries: string[]; index: number }>({ entries: [], index: 0 });
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const didInitRef = useRef(false);
  const searchReadyRef = useRef(false);
  const savingRef = useRef(false);
  const sortAnchorRef = useRef<HTMLDivElement>(null);
  const moreAnchorRef = useRef<HTMLDivElement>(null);

  const sortMenuRef = useMenuKeyboardNav(sortOpen, () => setSortOpen(false));
  useClickOutside(sortAnchorRef, () => setSortOpen(false), sortOpen);
  const moreMenuRef = useMenuKeyboardNav(moreOpen, () => setMoreOpen(false));
  useClickOutside(moreAnchorRef, () => setMoreOpen(false), moreOpen);

  const activeDetailPath = isConversationPath(detailView.path) ? detailView.path : null;
  const detail =
    activeDetailPath &&
    detailView.item &&
    (detailView.item.path === activeDetailPath || detailView.status === "ready")
      ? detailView.item
      : null;
  const detailLoading = activeDetailPath !== null && detailView.loading;
  const detailError = activeDetailPath !== null ? detailView.error : null;
  const detailStatus = activeDetailPath !== null ? detailView.status : "idle";
  const canEdit = detail ? detailView.canEdit : false;
  const canDelete = detail ? detailView.canDelete : false;

  useEffect(() => {
    if (detail?.unread) markReadOnce(detail.path);
  }, [detail, markReadOnce]);

  const listLoading = conv.loading || conv.status === "idle";
  const activeFilters =
    conv.source !== "all" ||
    conv.starredOnly ||
    conv.unreadOnly ||
    conv.query.trim() !== "" ||
    searchInput.trim() !== "";
  const now = new Date();
  const sortLabel = SORT_OPTIONS.find((option) => option.value === conv.sort)?.label ?? t("Recently updated");
  const revealLabel =
    platform.os === "windows"
      ? t("Reveal in File Explorer")
      : platform.os === "linux"
        ? t("Reveal in File Manager")
        : t("Reveal in Finder");

  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    void conv.load();
  }, []);

  useEffect(() => {
    if (!searchReadyRef.current) {
      searchReadyRef.current = true;
      return;
    }
    if (editing || saving) return;
    const nextQuery = debouncedSearch.trim();
    if (nextQuery === conv.query.trim()) return;
    clearConversationSelection();
    void conv.load({ query: nextQuery });
  }, [debouncedSearch, editing, saving]);

  useEffect(() => {
    resetEditingFields();
    setSaving(false);
    setStarBusy(false);
    setMoreOpen(false);
    if (!activeDetailPath) {
      setExpanded(false);
      setDeleteOpen(false);
      setDeleteError(null);
    }
  }, [activeDetailPath]);

  useEffect(() => {
    if (!editing) return;
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [editing]);

  useEffect(() => {
    if (!editing) return;
    const pending = pendingSelectionRef.current;
    if (!pending) return;
    pendingSelectionRef.current = null;
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.focus();
    textarea.setSelectionRange(pending.start, pending.end);
  }, [draft, editing]);

  useEffect(() => {
    if (!activeDetailPath) return;
    const activeRow = listRef.current?.querySelector<HTMLElement>(".conv-row.active");
    activeRow?.scrollIntoView({ block: "nearest" });
  }, [activeDetailPath]);

  const { navPrev, navNext } = useListNavigation({
    items: conv.items,
    selectedKey: activeDetailPath,
    getKey: (item) => item.path,
    openItem: (_key, item) => handleSelect(item),
    hasMore: conv.hasMore,
    loadingMore: conv.loadingMore,
    loadMore: () => {
      void conv.loadMore();
    },
  });

  useListKeyboardNavigation({
    active: !deleteOpen && !expanded,
    disabled: editing || saving,
    navPrev,
    navNext,
  });

  const { sentinelRef } = useAutoLoadMore({
    hasMore: conv.hasMore,
    loading: conv.loading,
    loadingMore: conv.loadingMore,
    onLoadMore: conv.loadMore,
  });

  useKeyboardShortcuts(
    [
      {
        shortcut: "CmdOrCtrl+S",
        enabled: editing && !saving,
        allowInEditable: true,
        handler: () => {
          void handleSave();
        },
      },
      {
        shortcut: "Escape",
        enabled: editing && !saving,
        allowInEditable: true,
        handler: () => {
          if (findOpen) {
            closeFindBar();
            return;
          }
          handleCancelEdit();
        },
      },
      {
        shortcut: shortcuts.toggleSplitPreview,
        enabled: editing && !saving,
        allowInEditable: true,
        handler: () => toggleSplitPreview(),
      },
      {
        shortcut: shortcuts.refreshSelected,
        enabled: Boolean(detail) && !editing,
        handler: () => {
          void handleRefreshDetail();
        },
      },
      {
        shortcut: shortcuts.favoriteSelected,
        enabled: Boolean(detail),
        allowInEditable: editing,
        handler: () => {
          void handleToggleStar();
        },
      },
      {
        shortcut: shortcuts.editSelected,
        enabled: Boolean(detail) && canEdit && !editing,
        handler: () => startEdit(),
      },
      {
        shortcut: shortcuts.deleteSelected,
        enabled: Boolean(detail) && canDelete && !editing,
        handler: () => openDeleteDialog(),
      },
      {
        shortcut: shortcuts.moreActions,
        enabled: Boolean(detail) && !editing,
        handler: () => setMoreOpen((open) => !open),
      },
    ],
    { enabled: !deleteOpen },
  );

  function guardEditing(): boolean {
    if (!editing) return true;
    showToast(t("Save or cancel the current edit first"));
    return false;
  }

  function resetEditingFields() {
    setEditing(false);
    setSplitPreview(false);
    setSaveError(null);
    setFindOpen(false);
    setFindQuery("");
    setDraft("");
    setHistory({ entries: [], index: 0 });
    pendingSelectionRef.current = null;
  }

  function clearConversationSelection() {
    if (activeDetailPath) detailView.closeContent();
    setExpanded(false);
    setMoreOpen(false);
    setSortOpen(false);
    setStarBusy(false);
    resetEditingFields();
  }

  async function handleSelect(item: ContentItem) {
    if (editing) {
      showToast(t("Save or cancel the current edit first"));
      return;
    }
    setSortOpen(false);
    if (item.unread) markReadOnce(item.path);
    if (activeDetailPath === item.path && detailView.status === "ready" && detail) return;
    setMoreOpen(false);
    setExpanded(false);
    resetEditingFields();
    await detailView.openContent(item.path);
  }

  async function applyFilterChange(patch: Partial<ConversationsFilter>) {
    if (!guardEditing()) return;
    clearConversationSelection();
    await conv.load(patch);
  }

  function handleSourceFilter(source: ConversationSource) {
    if (source === conv.source) return;
    void applyFilterChange({ source });
  }

  function handleToggleStarredFilter() {
    void applyFilterChange({ starredOnly: !conv.starredOnly });
  }

  function handleToggleUnreadFilter() {
    void applyFilterChange({ unreadOnly: !conv.unreadOnly });
  }

  function handleSortButtonClick() {
    if (editing) {
      showToast(t("Save or cancel the current edit first"));
      return;
    }
    setSortOpen((open) => !open);
  }

  function handleSortSelect(sort: ConversationSort) {
    setSortOpen(false);
    if (sort === conv.sort) return;
    void applyFilterChange({ sort });
  }

  function handleResetFilters() {
    if (!guardEditing()) return;
    setSearchInput("");
    clearConversationSelection();
    void conv.load({ source: "all", query: "", starredOnly: false, unreadOnly: false });
  }

  function handleClearSearch() {
    if (!guardEditing()) return;
    setSearchInput("");
    if (conv.query.trim() !== "") {
      clearConversationSelection();
      void conv.load({ query: "" });
    }
  }

  async function handleRefreshList() {
    if (!guardEditing()) return;
    const tasks: Array<Promise<void>> = [conv.refresh()];
    if (activeDetailPath) tasks.push(detailView.refreshContent());
    await Promise.all(tasks);
  }

  async function handleRefreshDetail() {
    if (editing || saving || !detail) return;
    await Promise.all([detailView.refreshContent(), conv.refresh()]);
  }

  async function handleCapture() {
    if (capturing) return;
    setCapturing(true);
    try {
      const result = await conv.captureConversationsNow();
      const counts = t("{0} new · {1} updated · {2} skipped", formatInt(result.newCount), formatInt(result.updatedCount), formatInt(result.skippedCount));
      showToast(`${result.message || t("Capture complete")} — ${counts}`, {
        tone: result.newCount > 0 || result.updatedCount > 0 ? "success" : "default",
        duration: 4200,
      });
      if (activeDetailPath && !editing) void detailView.refreshContent();
    } catch (cause) {
      showToast(t("Capture failed: {0}", errorText(cause)), { tone: "error" });
    } finally {
      setCapturing(false);
    }
  }

  async function handleCopy(text: string, marker: string, message: string) {
    const ok = await copyText(text, marker);
    if (ok) showToast(message, { tone: "success" });
  }

  function handleCopyPath(path: string) {
    void handleCopy(path, "path", t("Relative path copied"));
  }

  function handleCopyTitle(title: string) {
    void handleCopy(title, "title", t("Title copied"));
  }

  function handleCopyFullPath() {
    if (!detail) return;
    setMoreOpen(false);
    const syncDir = overviewMeta?.syncDir?.trim() || "";
    const target = syncDir ? joinPath(syncDir, detail.path) : detail.path;
    void handleCopy(
      target,
      "full-path",
      syncDir ? t("Full path copied · {0}", target) : t("Path copied · {0}", detail.path),
    );
  }

  async function handleReveal() {
    if (!detail) return;
    setMoreOpen(false);
    try {
      await detailView.revealContent(detail.path);
    } catch (cause) {
      showToast(t("Couldn't reveal conversation: {0}", errorText(cause)), { tone: "error" });
    }
  }

  async function handleToggleStar() {
    if (!detail || starBusy) return;
    const next = !detail.starred;
    setStarBusy(true);
    try {
      await detailView.setContentFavorite(next);
      showToast(next ? t("Added to favorites") : t("Removed from favorites"), { tone: "success" });
    } catch (cause) {
      showToast(t("Couldn't update favorite: {0}", errorText(cause)), { tone: "error" });
    } finally {
      setStarBusy(false);
    }
  }

  function startEdit() {
    if (!detail || !canEdit || editing) return;
    setMoreOpen(false);
    setDraft(detail.content);
    setHistory({ entries: [detail.content], index: 0 });
    pendingSelectionRef.current = null;
    setSplitPreview(false);
    setSaveError(null);
    setFindOpen(false);
    setFindQuery("");
    setEditing(true);
  }

  function handleDraftChange(next: string) {
    setDraft(next);
    setHistory((prev) => {
      if (prev.entries[prev.index] === next) return prev;
      const entries = prev.entries.slice(0, prev.index + 1);
      entries.push(next);
      if (entries.length > 200) entries.shift();
      return { entries, index: entries.length - 1 };
    });
  }

  function handleUndo() {
    if (history.index <= 0) return;
    const index = history.index - 1;
    const value = history.entries[index] ?? "";
    setHistory({ entries: history.entries, index });
    setDraft(value);
    pendingSelectionRef.current = { start: value.length, end: value.length };
  }

  function handleRedo() {
    if (history.index >= history.entries.length - 1) return;
    const index = history.index + 1;
    const value = history.entries[index] ?? "";
    setHistory({ entries: history.entries, index });
    setDraft(value);
    pendingSelectionRef.current = { start: value.length, end: value.length };
  }

  function applyFormat(action: EditFormat) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const value = textarea.value;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = value.slice(start, end);
    const fallback =
      action === "heading"
        ? t("Heading")
        : action === "quote"
          ? t("Quote")
          : action === "bullet" || action === "ordered"
            ? t("Item")
            : action === "codeblock"
              ? "code"
              : "text";
    const content = selected || fallback;
    let insert = content;
    switch (action) {
      case "heading":
        insert = `## ${content}`;
        break;
      case "bold":
        insert = `**${content}**`;
        break;
      case "italic":
        insert = `*${content}*`;
        break;
      case "strike":
        insert = `~~${content}~~`;
        break;
      case "code":
        insert = `\`${content}\``;
        break;
      case "link":
        insert = `[${content}](https://)`;
        break;
      case "quote":
        insert = `> ${content}`;
        break;
      case "bullet":
        insert = `- ${content}`;
        break;
      case "ordered":
        insert = `1. ${content}`;
        break;
      case "codeblock":
        insert = `\`\`\`\n${content}\n\`\`\``;
        break;
    }
    const next = value.slice(0, start) + insert + value.slice(end);
    handleDraftChange(next);
    pendingSelectionRef.current = { start: start + insert.length, end: start + insert.length };
  }

  function handleTextareaKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "b") {
      event.preventDefault();
      applyFormat("bold");
    } else if (key === "i") {
      event.preventDefault();
      applyFormat("italic");
    } else if (key === "f") {
      event.preventDefault();
      handleFindClick();
    }
  }

  function closeFindBar() {
    setFindOpen(false);
    setFindQuery("");
    window.setTimeout(() => textareaRef.current?.focus(), 20);
  }

  function handleFindClick() {
    if (!editing || saving) return;
    if (findOpen) {
      closeFindBar();
      return;
    }
    if (!splitPreview) setSplitPreview(true);
    setFindOpen(true);
  }

  function runFind(backwards: boolean) {
    const query = findQuery.trim();
    if (!query) return;
    const finder = window as WindowWithFind;
    if (typeof finder.find === "function") {
      const found = finder.find(query, false, backwards, true, false, true, false);
      if (!found) showToast(t("No more matches"));
    }
  }

  function toggleSplitPreview() {
    if (!editing || saving) return;
    const next = !splitPreview;
    setSplitPreview(next);
    if (!next) {
      setFindOpen(false);
      setFindQuery("");
    }
    window.setTimeout(() => textareaRef.current?.focus(), 20);
  }

  function handleCancelEdit() {
    if (saving) return;
    resetEditingFields();
    showToast(t("Editing cancelled · changes discarded"));
  }

  async function handleSave() {
    if (!editing || savingRef.current) return;
    const content = textareaRef.current ? textareaRef.current.value : draft;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await detailView.saveContentDetail(content);
      resetEditingFields();
      showToast(result.committed ? t("Conversation saved · committed to Git") : t("Conversation saved"), {
        tone: "success",
      });
    } catch (cause) {
      const message = errorText(cause);
      setSaveError(message);
      showToast(t("Couldn't save conversation: {0}", message), { tone: "error" });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function handleCloseExpanded() {
    if (editing) {
      if (!saving) handleCancelEdit();
      return;
    }
    setExpanded(false);
  }

  function openDeleteDialog() {
    if (!detail || !canDelete || editing) return;
    setMoreOpen(false);
    setDeleteError(null);
    setDeleteOpen(true);
  }

  function closeDeleteDialog() {
    if (deleting) return;
    setDeleteOpen(false);
    setDeleteError(null);
  }

  async function handleConfirmDelete() {
    if (!detail || deleting) return;
    const deletedPath = detail.path;
    const index = conv.items.findIndex((item) => item.path === deletedPath);
    const nextSelection =
      index >= 0
        ? conv.items[index + 1] ?? conv.items[index - 1] ?? null
        : conv.items.find((item) => item.path !== deletedPath) ?? null;
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await detailView.deleteCurrentContent();
      setDeleteOpen(false);
      setExpanded(false);
      setMoreOpen(false);
      setDeleting(false);
      showToast(result.message || t("Conversation moved to Recently Deleted"), {
        duration: 7000,
        action: result.canUndo
          ? {
              label: t("Undo"),
              onClick: async () => {
                try {
                  const undone = await conv.undoDelete();
                  showToast(undone.message || t("Conversation restored"), { tone: "success" });
                } catch (cause) {
                  showToast(t("Couldn't undo delete: {0}", errorText(cause)), { tone: "error" });
                }
              },
            }
          : undefined,
      });
      if (nextSelection) {
        void detailView.openContent(nextSelection.path);
      }
    } catch (cause) {
      const message = errorText(cause);
      setDeleteError(message);
      showToast(t("Couldn't delete conversation: {0}", message), { tone: "error" });
    } finally {
      setDeleting(false);
    }
  }

  function setListCollapsedState(next: boolean) {
    setListCollapsed(next);
    try {
      localStorage.setItem("gitmemo-conversations-list-collapsed", String(next));
    } catch {
      /* ignore persistence failures */
    }
  }

  const findCount = countMatches(stripFrontmatter(draft), findQuery.trim());
  const findLabel = findQuery.trim()
    ? findCount > 0
      ? t("{0} match{1}", findCount, findCount === 1 ? "" : "es")
      : t("No matches")
    : "";
  const canUndo = history.index > 0;
  const canRedo = history.index < history.entries.length - 1;

  const formatButton = (button: { action: EditFormat; label: ReactNode; title: string }) => (
    <button
      key={button.action}
      className="dt-btn"
      type="button"
      title={button.title}
      aria-label={button.title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => applyFormat(button.action)}
    >
      {button.label}
    </button>
  );

  const detailToolbar = detail ? (
    editing ? (
      <div
        className={expanded ? "detail-toolbar in-modal" : "detail-toolbar sticky"}
        role="toolbar"
        aria-label={t("Conversation toolbar")}
      >
        <span className="dt-title">
          {detail.title || fallbackTitle(detail.path)}
          <small>{t("Editing")}{detail.model ? ` · ${detail.model}` : ""}</small>
        </span>
        <div className="dt-spacer" />
        <button
          className={`dt-btn${detail.starred ? " is-active" : ""}`}
          type="button"
          title={`${detail.starred ? t("Remove favorite") : t("Add favorite")} (⌘⇧S)`}
          aria-label={detail.starred ? t("Remove favorite") : t("Add favorite")}
          aria-pressed={detail.starred}
          onClick={() => void handleToggleStar()}
          disabled={starBusy}
        >
          <StarIcon className="ico" />
        </button>
        <button
          className={`dt-btn${splitPreview ? " accent" : ""}`}
          type="button"
          title={t("Toggle split preview (⌘\\\\)")}
          aria-label={t("Toggle split preview")}
          aria-pressed={splitPreview}
          onClick={toggleSplitPreview}
          disabled={saving}
        >
          <SplitIcon className="ico" />
        </button>
        <span className="dt-sep" />
        <button
          className="dt-btn"
          type="button"
          title={t("Cancel (Esc)")}
          aria-label={t("Cancel editing")}
          onClick={handleCancelEdit}
          disabled={saving}
        >
          <XIcon className="ico" />
        </button>
        <button
          className="dt-btn save"
          type="button"
          title={t("Save (⌘S)")}
          aria-label={t("Save conversation")}
          onClick={() => void handleSave()}
          disabled={saving}
        >
          {saving ? <Spinner /> : <SaveIcon className="ico" />}
        </button>
      </div>
    ) : (
      <div
        className={expanded ? "detail-toolbar in-modal" : "detail-toolbar sticky"}
        role="toolbar"
        aria-label={t("Conversation toolbar")}
      >
        <button
          className="dt-title conv-title-copy"
          type="button"
          title={t("Click to copy title")}
          onClick={() => handleCopyTitle(detail.title || fallbackTitle(detail.path))}
        >
          {detail.title || fallbackTitle(detail.path)}
          <small>
            {sourceLabel(detail)}
            {detail.messages != null ? t(" · {0} messages", formatInt(detail.messages)) : ""}
            {detail.model ? ` · ${detail.model}` : ""}
          </small>
        </button>
        <div className="dt-spacer" />
        <button
          className="dt-btn"
          type="button"
          title={t("Refresh (⌘R)")}
          aria-label={t("Refresh conversation")}
          onClick={() => void handleRefreshDetail()}
          disabled={detailLoading}
        >
          <RefreshIcon className={detailLoading ? "ico conv-spin" : "ico"} />
        </button>
        <button
          className={`dt-btn${detail.starred ? " is-active" : ""}`}
          type="button"
          title={`${detail.starred ? t("Remove favorite") : t("Add favorite")} (⌘⇧S)`}
          aria-label={detail.starred ? t("Remove favorite") : t("Add favorite")}
          aria-pressed={detail.starred}
          onClick={() => void handleToggleStar()}
          disabled={starBusy}
        >
          <StarIcon className="ico" />
        </button>
        {!expanded ? (
          <button
            className="dt-btn"
            type="button"
            title={t("Open in large view")}
            aria-label={t("Open in large view")}
            onClick={() => setExpanded(true)}
          >
            <ExpandIcon className="ico" />
          </button>
        ) : null}
        <button
          className="dt-btn"
          type="button"
          title={canEdit ? t("Edit (⌘E)") : t("Read-only conversation")}
          aria-label={canEdit ? t("Edit conversation") : t("Read-only conversation")}
          onClick={startEdit}
          disabled={!canEdit}
        >
          <EditIcon className="ico" />
        </button>
        <button
          className="dt-btn"
          type="button"
          title={t("Copy path")}
          aria-label={t("Copy path")}
          onClick={() => handleCopyPath(detail.path)}
        >
          {copied === "path" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
        </button>
        {canDelete ? (
          <button
            className="dt-btn danger"
            type="button"
            title={t("Delete (⌘Delete)")}
            aria-label={t("Delete conversation")}
            onClick={openDeleteDialog}
          >
            <TrashIcon className="ico" />
          </button>
        ) : null}
        <span className="dt-sep" />
        <div className="dt-menu-anchor" ref={moreAnchorRef}>
          <button
            className="dt-btn"
            type="button"
            title={t("More actions (⌘.)")}
            aria-label={t("More actions")}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((open) => !open)}
          >
            <MoreIcon className="ico" />
          </button>
          {moreOpen ? (
            <div className="more-menu" role="menu" ref={moreMenuRef} tabIndex={-1}>
              <button
                className="more-item"
                type="button"
                role="menuitem"
                onClick={() => {
                  void handleReveal();
                }}
              >
                <FolderIcon className="ico" />
                {revealLabel}
              </button>
              <button
                className="more-item"
                type="button"
                role="menuitem"
                onClick={() => {
                  handleCopyFullPath();
                }}
              >
                <CopyIcon className="ico" />
                {t("Copy full path on this device")}
              </button>
            </div>
          ) : null}
        </div>
        {expanded ? (
          <>
            <span className="dt-sep" />
            <button
              className="dt-btn"
              type="button"
              title={t("Close (Esc)")}
              aria-label={t("Close large view")}
              onClick={() => setExpanded(false)}
            >
              <XIcon className="ico" />
            </button>
          </>
        ) : null}
      </div>
    )
  ) : null;

  const readContent = detail ? (
    <div className="conv-detail-scroll">
      {detailStatus === "error" && detailError ? (
        <div className="conv-detail-error" role="alert">
          <span>{t("Couldn't refresh this conversation:")} {detailError}</span>
          <button type="button" onClick={() => void detailView.refreshContent()}>
            {t("Retry")}
          </button>
        </div>
      ) : null}
      {!detail.exists ? (
        <div className="conv-detail-error" role="status">
          <span>{t("This conversation file is missing on disk. Restore it or choose another conversation.")}</span>
        </div>
      ) : null}
      <div className="detail-top">
        <div className="detail-chips">
          <span className={sourceChipClass(detail)}>{sourceLabel(detail)}</span>
          {detail.starred ? <span className="chip chip-fav">{t("★ Starred")}</span> : null}
          {detail.exists ? (
            !canEdit ? (
              <span className="chip chip-muted">{t("Read-only")}</span>
            ) : null
          ) : (
            <span className="chip chip-coral">{t("Missing on disk")}</span>
          )}
        </div>
      </div>
      <h2 className="detail-title conv-detail-title">{detail.title || fallbackTitle(detail.path)}</h2>
      <div className="conv-meta-grid">
        <div>
          <span>{t("Source")}</span>
          <strong>{sourceLabel(detail)}</strong>
        </div>
        <div>
          <span>{t("Captured")}</span>
          <strong>{formatDetailDate(itemCapturedDate(detail), detail.date)}</strong>
        </div>
        <div>
          <span>{t("Updated")}</span>
          <strong>{formatDetailDate(itemUpdatedDate(detail), detail.modifiedAt || detail.date)}</strong>
        </div>
        <div>
          <span>{t("Messages")}</span>
          <strong>{detail.messages != null ? formatInt(detail.messages) : "—"}</strong>
        </div>
        <div>
          <span>{t("Model")}</span>
          <strong title={detail.model ?? undefined}>{detail.model || "—"}</strong>
        </div>
        <div>
          <span>{t("Project")}</span>
          <strong title={detail.project ?? undefined}>{detail.project || "—"}</strong>
        </div>
        <div className="conv-meta-wide">
          <span>{t("Session ID")}</span>
          <strong className="ui-mono" title={detail.sessionId ?? undefined}>
            {detail.sessionId || "—"}
          </strong>
        </div>
        <div className="conv-meta-wide">
          <span>{t("Path")}</span>
          <code title={detail.path}>{detail.path}</code>
        </div>
      </div>
      <div className="detail-rule" />
      {stripFrontmatter(detail.content).trim() ? (
        <Markdown className="modal-transcript" content={stripFrontmatter(detail.content)} filePath={detail.path} />
      ) : (
        <div className="conv-empty-body">{t("No transcript content is stored in this conversation file yet.")}</div>
      )}
    </div>
  ) : null;

  const editBody = editing ? (
    <>
      {saveError ? (
        <div className="conv-save-error" role="alert">
          <span>
            <strong>{t("Couldn't save this conversation.")}</strong> {saveError} {t("Your draft is still here — try saving again or cancel.")}
          </span>
        </div>
      ) : null}
      <div className="editor-toolbar" role="toolbar" aria-label={t("Markdown formatting")}>
        {FORMAT_BUTTONS.map(formatButton)}
        <span className="dt-sep" />
        {LIST_FORMAT_BUTTONS.map(formatButton)}
        <span className="dt-spacer" />
        <button
          className="dt-btn"
          type="button"
          title={t("Find (⌘F)")}
          aria-label={t("Find in document")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={handleFindClick}
        >
          <SearchIcon className="ico" />
        </button>
        <button
          className="dt-btn"
          type="button"
          title={t("Undo")}
          aria-label={t("Undo")}
          disabled={!canUndo}
          onMouseDown={(event) => event.preventDefault()}
          onClick={handleUndo}
        >
          <svg
            className="ico"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 7 4 12l5 5" />
            <path d="M20 17a7 7 0 0 0-7-7H4" />
          </svg>
        </button>
        <button
          className="dt-btn"
          type="button"
          title={t("Redo")}
          aria-label={t("Redo")}
          disabled={!canRedo}
          onMouseDown={(event) => event.preventDefault()}
          onClick={handleRedo}
        >
          <svg
            className="ico"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m15 7 5 5-5 5" />
            <path d="M4 17a7 7 0 0 1 7-7h9" />
          </svg>
        </button>
      </div>
      {findOpen && splitPreview ? (
        <div className="find-bar conv-find-bar">
          <input
            autoFocus
            value={findQuery}
            onChange={(event) => setFindQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                runFind(event.shiftKey);
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeFindBar();
              }
            }}
            placeholder={t("Find in preview")}
            aria-label={t("Find in preview")}
          />
          <span className="find-count">{findLabel}</span>
          <button type="button" title={t("Previous")} aria-label={t("Previous match")} onClick={() => runFind(true)}>
            ↑
          </button>
          <button type="button" title={t("Next")} aria-label={t("Next match")} onClick={() => runFind(false)}>
            ↓
          </button>
          <button type="button" title={t("Close find")} aria-label={t("Close find")} onClick={closeFindBar}>
            ✕
          </button>
        </div>
      ) : null}
      {splitPreview ? (
        <div className="split-view">
          <textarea
            ref={textareaRef}
            className="edit-area"
            spellCheck={false}
            aria-label={t("Conversation Markdown")}
            value={draft}
            onChange={(event) => handleDraftChange(event.target.value)}
            onKeyDown={handleTextareaKeyDown}
          />
          <Markdown className="preview-pane" content={stripFrontmatter(draft)} />
        </div>
      ) : (
        <textarea
          ref={textareaRef}
          className="edit-area"
          spellCheck={false}
          aria-label={t("Conversation Markdown")}
          value={draft}
          onChange={(event) => handleDraftChange(event.target.value)}
          onKeyDown={handleTextareaKeyDown}
        />
      )}
    </>
  ) : null;

  const detailContent = detail ? (
    <>
      {detailToolbar}
      {editing ? editBody : readContent}
    </>
  ) : null;

  const header = (
    <div className="page-head">
      <div>
        <h1>{t("Conversations")}</h1>
        <div className="eyebrow">{t("CONVERSATIONS · KEPT AS INDEPENDENT TYPE")}</div>
      </div>
      <div className="page-head-actions">
        <PageTopCollapseButton title={t("Conversations")} onClick={pageTop.collapse} />
        <Button
          variant="primary"
          size="sm"
          leadingIcon={<ChatIcon className="ico" />}
          loading={capturing}
          onClick={() => void handleCapture()}
        >
          {t("Capture now")}
        </Button>
      </div>
    </div>
  );

  const toolbar = (
    <div className="notes-toolbar conv-toolbar" role="toolbar" aria-label={t("Conversation filters")}>
      {SOURCE_OPTIONS.map((option) => {
        const active = conv.source === option.value;
        return (
          <button
            key={option.value}
            type="button"
            className={`filter-pill${active ? " active" : ""}`}
            aria-pressed={active}
            onClick={() => handleSourceFilter(option.value)}
          >
            {option.label}
          </button>
        );
      })}
      <button
        type="button"
        className={`filter-pill${conv.starredOnly ? " active" : ""}`}
        aria-pressed={conv.starredOnly}
        onClick={handleToggleStarredFilter}
      >
        {t("★ Starred")}
      </button>
      <button
        type="button"
        className={`filter-pill${conv.unreadOnly ? " active" : ""}`}
        aria-pressed={conv.unreadOnly}
        onClick={handleToggleUnreadFilter}
      >
        <span className="conv-pill-dot" aria-hidden="true" />
        {t("Unread")}
      </button>
      <span className="filter-spacer" />
      <div className="conv-search">
        <Input
          inputSize="sm"
          leading={<SearchIcon className="ico" />}
          placeholder={t("Search conversations…")}
          aria-label={t("Search conversations")}
          value={searchInput}
          readOnly={editing}
          onChange={(event) => setSearchInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && searchInput) {
              event.preventDefault();
              event.stopPropagation();
              handleClearSearch();
            }
          }}
          trailing={
            searchInput ? (
              <button
                className="conv-input-clear"
                type="button"
                aria-label={t("Clear search")}
                title={t("Clear search")}
                onClick={handleClearSearch}
              >
                <XIcon className="ico" />
              </button>
            ) : undefined
          }
        />
      </div>
      <span className="toolbar-meta" aria-live="polite">
        {listLoading && !conv.loadedAt ? t("Loading…") : t("{0} total", formatInt(conv.total))}
      </span>
      <div className="dt-menu-anchor" ref={sortAnchorRef}>
        <button
          type="button"
          className="toolbar-sort"
          aria-haspopup="menu"
          aria-expanded={sortOpen}
          onClick={handleSortButtonClick}
        >
          {sortLabel}
          <ChevronDownIcon className="ico" />
        </button>
        {sortOpen ? (
          <div className="more-menu conv-sort-menu" role="menu" ref={sortMenuRef} tabIndex={-1}>
            {SORT_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="menuitem"
                className="more-item"
                onClick={() => handleSortSelect(option.value)}
              >
                {option.label}
                {conv.sort === option.value ? <CheckIcon className="ico conv-sort-check" /> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="toolbar-btn"
        onClick={() => void handleRefreshList()}
        disabled={conv.loading}
        title={t("Refresh conversations")}
      >
        <RefreshIcon className={conv.loading ? "ico conv-spin" : "ico"} />
        {t("Refresh")}
      </button>
    </div>
  );

  const loadingState = (
    <div className="conv-loading-state" role="status" aria-live="polite">
      <div className="conv-loading-caption">
        <Spinner />
        <span>{t("Loading conversations…")}</span>
      </div>
      <div className="conv-skeleton" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((index) => (
          <div className="conv-skeleton-row" key={index}>
            <div className="conv-skeleton-line title" />
            <div className="conv-skeleton-line excerpt" />
            <div className="conv-skeleton-line meta" />
          </div>
        ))}
      </div>
    </div>
  );

  const listEmptyState = activeFilters ? (
    <EmptyState
      compact
      icon={<ChatIcon className="ico" />}
      title={t("No conversations match")}
      description={t("Try another source or clear the Starred, Unread, or search filters. Captured sessions appear here automatically.")}
      action={
        <Button variant="soft" size="sm" onClick={handleResetFilters}>
          {t("Show all conversations")}
        </Button>
      }
    />
  ) : (
    <EmptyState
      compact
      icon={<ChatIcon className="ico" />}
      title={t("No conversations yet")}
      description={t("Captured sessions from Claude Code, Codex, and other editors appear here automatically. Use Capture now to scan for new sessions.")}
    />
  );

  const listErrorState = (
    <EmptyState
      compact
      icon={<ChatIcon className="ico" />}
      title={t("Couldn't load conversations")}
      description={conv.error ?? t("Something went wrong while reading your local library.")}
      action={
        <div className="conv-empty-actions">
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            onClick={() => void conv.refresh()}
          >
            {t("Retry")}
          </Button>
          {activeFilters ? (
            <Button variant="ghost" size="sm" onClick={handleResetFilters}>
              {t("Show all conversations")}
            </Button>
          ) : null}
        </div>
      }
    />
  );

  const listBody = listLoading ? (
    loadingState
  ) : conv.status === "error" ? (
    listErrorState
  ) : conv.items.length === 0 ? (
    listEmptyState
  ) : (
    <>
      {conv.items.map((item) => {
        const active = item.path === activeDetailPath;
        const listDate = formatListDate(itemListDate(item), item.date, now);
        const preview = singleLine(item.preview);
        return (
          <button
            key={item.path}
            type="button"
            className={`note-row conv-row${active ? " active" : ""}`}
            aria-current={active ? "true" : undefined}
            onClick={() => void handleSelect(item)}
            title={item.title || fallbackTitle(item.path)}
          >
            <div className="note-row-main">
              <div className="note-row-head">
                {item.unread ? <span className="unread-dot" title={t("Unread")} aria-label={t("Unread")} /> : null}
                <div className="note-row-title">{item.title || fallbackTitle(item.path)}</div>
              </div>
              <div className="note-row-excerpt">{preview || t("No preview available.")}</div>
              <div className="note-row-meta">
                <span className={sourceChipClass(item)}>{sourceLabel(item)}</span>
                <span>{listDate}</span>
              </div>
              {item.messages != null || item.model || !item.exists ? (
                <div className="conv-row-badges">
                  {item.messages != null ? (
                    <span className="conv-badge">{t("{0} messages", formatInt(item.messages))}</span>
                  ) : null}
                  {item.model ? (
                    <span className="conv-badge conv-badge-mono" title={item.model}>
                      {item.model}
                    </span>
                  ) : null}
                  {!item.exists ? <span className="conv-badge conv-badge-missing">{t("Missing")}</span> : null}
                </div>
              ) : null}
            </div>
            {item.starred ? (
              <span className="note-row-star" title={t("Starred")} aria-label={t("Starred")}>
                <StarIcon className="ico" />
              </span>
            ) : null}
          </button>
        );
      })}
      {conv.status === "ready" && conv.error ? (
        <div className="conv-inline-error" role="alert">
          <span>{t("Couldn't load more:")} {conv.error}</span>
          <button type="button" onClick={() => void conv.loadMore()}>
            {t("Retry")}
          </button>
        </div>
      ) : null}
      {conv.hasMore ? (
        <div className="list-pagination">
          <span>
            {t("Showing")} {formatInt(conv.items.length)} of {formatInt(conv.total)}
          </span>
          <Button
            variant="soft"
            size="sm"
            loading={conv.loadingMore}
            leadingIcon={<ChevronDownIcon className="ico" />}
            onClick={() => void conv.loadMore()}
          >
            {conv.loadingMore ? t("Loading…") : t("Load more")}
          </Button>
        </div>
      ) : (
        <div className="list-pagination done">
          <span>
            {t("Showing all")} {formatInt(conv.items.length)} of {formatInt(conv.total)}
          </span>
        </div>
      )}
      {conv.hasMore ? <div ref={sentinelRef} className="conv-sentinel" aria-hidden="true" /> : null}
    </>
  );

  const detailPaneContent =
    expanded && detail ? (
      <EmptyState
        icon={<ExpandIcon className="ico" />}
        title={t("Opened in large view")}
        description={t("Close the large view to return to the split layout.")}
      />
    ) : !activeDetailPath ? (
      <EmptyState
        icon={<ChatIcon className="ico" />}
        title={t("Select a conversation")}
        description={t("Choose a conversation from the list to read its transcript. Use ↑ and ↓ to move between conversations.")}
      />
    ) : detailLoading && !detail ? (
      <EmptyState
        icon={<Spinner />}
        title={t("Loading conversation…")}
        description={t("Reading the transcript from your local library.")}
      />
    ) : detailError && !detail ? (
      <EmptyState
        icon={<ChatIcon className="ico" />}
        title={t("Couldn't read this conversation")}
        description={detailError}
        action={
          <div className="conv-empty-actions">
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              onClick={() => void detailView.refreshContent()}
            >
              {t("Retry")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => detailView.closeContent()}>
              {t("Close")}
            </Button>
          </div>
        }
      />
    ) : detailContent ? (
      detailContent
    ) : (
      <EmptyState
        icon={<ChatIcon className="ico" />}
        title={t("Select a conversation")}
        description={t("Choose a conversation from the list to read its transcript.")}
      />
    );

  return (
    <section
      className="page active conv-page"
      aria-label={t("Conversations")}
      style={
        {
          "--notes-toolbar-h": "56px",
          "--notes-detail-sticky-top": pageTop.collapsed
            ? "-16px"
            : "calc(56px + 14px - 30px)",
        } as CSSProperties
      }
    >
      {pageTop.collapsed ? (
        <PageTopRestore title={t("Conversations")} onExpand={pageTop.expand} />
      ) : (
        <>
          {header}
          {toolbar}
        </>
      )}
      <div
        className={`notes-layout${listCollapsed ? " list-collapsed" : ""}`}
        style={{ "--note-list-w": `${Math.round(panel.width)}px` } as CSSProperties}
      >
        <div ref={listRef} className="note-list conv-list" aria-label={t("Conversation list")} aria-busy={listLoading}>
          <div className="note-list-top">
            <span>{t("Conversations")}</span>
            <button
              type="button"
              title={t("Collapse list")}
              aria-label={t("Collapse list")}
              onClick={() => setListCollapsedState(true)}
            >
              <ChevronLeftIcon className="ico" />
            </button>
          </div>
          {listBody}
        </div>
        <div className="pane-collapsed-rail">
          <button
            type="button"
            title={t("Expand conversation list")}
            aria-label={t("Expand conversation list")}
            onClick={() => setListCollapsedState(false)}
          >
            <ChevronRightIcon className="ico" />
            <span className="pane-collapsed-label">{t("Conversations")}</span>
          </button>
        </div>
        <div
          className={`pane-resizer${panel.dragging ? " dragging" : ""}`}
          tabIndex={0}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("Resize list pane")}
          aria-valuemin={280}
          aria-valuemax={520}
          aria-valuenow={Math.round(panel.width)}
          title={t("Drag to resize · ←/→ 16px · Shift 64px · Home/End · Double-click reset")}
          onPointerDown={panel.onPointerDown}
          onKeyDown={panel.onKeyDown}
          onDoubleClick={panel.onDoubleClick}
        />
        <div className="note-detail conv-detail">{detailPaneContent}</div>
      </div>

      {expanded && detail ? (
        <ContentModal
          open
          detail
          hideHead
          title={detail.title || fallbackTitle(detail.path)}
          onClose={handleCloseExpanded}
        >
          {detailContent}
        </ContentModal>
      ) : null}

      <Dialog
        open={deleteOpen}
        onClose={closeDeleteDialog}
        title={t("Delete conversation?")}
        size="sm"
        footer={
          <>
            <Button variant="soft" size="sm" onClick={closeDeleteDialog} disabled={deleting}>
              {t("Cancel")}
            </Button>
            <Button variant="danger" size="sm" loading={deleting} onClick={() => void handleConfirmDelete()}>
              {t("Delete conversation")}
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          {t("This archived conversation will be moved to Recently Deleted. You can undo right after.")}
        </p>
        {deleteError ? (
          <p className="confirm-error" role="alert">
            {deleteError}
          </p>
        ) : null}
      </Dialog>
    </section>
  );
}
