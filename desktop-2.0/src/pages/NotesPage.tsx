import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import ContentModal from "../components/content/ContentModal";
import Markdown from "../components/content/Markdown";
import {
  BackIcon,
  Button,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  EditIcon,
  EmptyState,
  ExpandIcon,
  ExportIcon,
  FolderIcon,
  MoreIcon,
  NoteIcon,
  PageTopCollapseButton,
  PageTopRestore,
  usePageTopCollapse,
  PlusIcon,
  RefreshIcon,
  SaveIcon,
  SearchIcon,
  SplitIcon,
  StarIcon,
  TrashIcon,
  XIcon,
} from "../components/ui";
import {
  isEditableElement,
  useAutoLoadMore,
  useClickOutside,
  useContentDetail,
  useListKeyboardNavigation,
  useListNavigation,
  useMenuKeyboardNav,
  useNotes,
  useOverview,
  usePlatformFlags,
  useResizablePanel,
  useToast,
  useUnread,
  type ContentDetail,
  type ContentItem,
  type ContentSort,
  type NotesFilter,
  type NotesKindFilter,
  usePageActive,
  useShortcutSettings,
  shortcutMatches,
  useAttachmentUploader,
  usePendingOpenPath,
  useDocumentPrint,
} from "../hooks";
import "./notes.css";
import { t } from "../i18n";
import { formatMonthDay } from "../utils/datetime";

const LIST_COLLAPSED_KEY = "gitmemo-note-list-collapsed";

const KIND_FILTERS: Array<{ value: NotesKindFilter; label: string }> = [
  { value: "all", label: t("All") },
  { value: "manual", label: t("Manual") },
  { value: "scratch", label: t("Scratch") },
  { value: "plan", label: t("Plan") },
  { value: "import", label: t("Imported") },
];

const SORT_OPTIONS: Array<{ value: ContentSort; label: string }> = [
  { value: "updated", label: t("Updated") },
  { value: "created", label: t("Created") },
  { value: "title", label: t("Title") },
];

const KIND_META: Record<string, { label: string; chipClass: string }> = {
  manual: { label: t("Manual"), chipClass: "chip-note" },
  scratch: { label: t("Scratch"), chipClass: "chip-scratch" },
  plan: { label: t("Plan"), chipClass: "chip-plan" },
  import: { label: t("Imported"), chipClass: "chip-import" },
  daily: { label: t("Daily"), chipClass: "chip-muted" },
  note: { label: t("Note"), chipClass: "chip-note" },
};


interface FrontmatterEntry {
  key: string;
  value: string;
}

interface ParsedMarkdown {
  body: string;
  entries: FrontmatterEntry[];
}

interface SaveOutcome {
  ok: boolean;
  message?: string;
}

interface DraftMatch {
  start: number;
  end: number;
}

type FormatAction =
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

function kindMeta(kind: string): { label: string; chipClass: string } {
  const known = KIND_META[kind?.toLowerCase() ?? ""];
  if (known) return known;
  const label = kind ? kind.charAt(0).toUpperCase() + kind.slice(1) : t("Note");
  return { label, chipClass: "chip-muted" };
}

function formatUpdated(modifiedTs: number, fallback?: string): string {
  const ms = modifiedTs > 0 ? (modifiedTs < 1_000_000_000_000 ? modifiedTs * 1000 : modifiedTs) : Number.NaN;
  const date = new Date(ms);
  if (!Number.isFinite(ms) || Number.isNaN(date.getTime())) {
    return fallback?.trim() || t("Unknown");
  }
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  if (sameDay(date, now)) return t("Today {0}", time);
  if (sameDay(date, yesterday)) return t("Yesterday {0}", time);
  if (date.getFullYear() === now.getFullYear()) return `${formatMonthDay(date)} ${time}`;
  return formatMonthDay(date, { year: true });
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error.trim();
  return t("Something went wrong");
}

const UNREAD_FOLDERS = ["notes", "conversations", "plans"];

function isUnreadTrackedPath(path: string | null | undefined): path is string {
  if (!path) return false;
  const folder = path.split("/")[0] ?? "";
  return UNREAD_FOLDERS.includes(folder);
}

function parseFrontmatter(raw: string): ParsedMarkdown {
  const text = raw.replace(/^\uFEFF/, "");
  if (!text.startsWith("---")) return { body: raw, entries: [] };
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { body: raw, entries: [] };
  let end = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === "---") {
      end = index;
      break;
    }
  }
  if (end === -1) return { body: raw, entries: [] };
  const entries: FrontmatterEntry[] = [];
  for (let index = 1; index < end; index += 1) {
    const line = lines[index];
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!value) continue;
    entries.push({ key: match[1], value });
  }
  if (entries.length === 0) return { body: raw, entries: [] };
  const body = lines.slice(end + 1).join("\n").replace(/^\s*\n/, "");
  return { body, entries };
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to execCommand */
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

function joinPath(directory: string, relativePath: string): string {
  const separator = directory.includes("\\") && !directory.includes("/") ? "\\" : "/";
  const base = directory.endsWith("/") || directory.endsWith("\\") ? directory.slice(0, -1) : directory;
  return `${base}${separator}${relativePath.replace(/^[\\/]+/, "")}`;
}

function findDraftMatches(value: string, query: string): DraftMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const haystack = value.toLowerCase();
  const matches: DraftMatch[] = [];
  let from = 0;
  while (from <= haystack.length) {
    const index = haystack.indexOf(needle, from);
    if (index === -1) break;
    matches.push({ start: index, end: index + needle.length });
    from = index + Math.max(needle.length, 1);
  }
  return matches;
}

function resolveTextPoint(
  nodes: Array<{ node: Text; start: number }>,
  offset: number,
): { node: Text; offset: number } | null {
  for (let index = 0; index < nodes.length; index += 1) {
    const entry = nodes[index];
    const length = entry.node.nodeValue?.length ?? 0;
    const end = entry.start + length;
    if (offset >= entry.start && offset <= end) {
      if (offset === end && index < nodes.length - 1 && nodes[index + 1].start === end) continue;
      return { node: entry.node, offset: Math.max(0, Math.min(length, offset - entry.start)) };
    }
    if (offset < entry.start) return { node: entry.node, offset: 0 };
  }
  const last = nodes[nodes.length - 1];
  return last ? { node: last.node, offset: last.node.nodeValue?.length ?? 0 } : null;
}

function collectReadMatches(container: HTMLElement, query: string): Range[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Array<{ node: Text; start: number }> = [];
  let text = "";
  let current: Node | null;
  while ((current = walker.nextNode())) {
    const node = current as Text;
    const value = node.nodeValue ?? "";
    if (!value) continue;
    nodes.push({ node, start: text.length });
    text += value;
  }
  if (!nodes.length) return [];
  const lower = text.toLowerCase();
  const ranges: Range[] = [];
  let from = 0;
  while (from <= lower.length) {
    const index = lower.indexOf(needle, from);
    if (index === -1) break;
    const startPoint = resolveTextPoint(nodes, index);
    const endPoint = resolveTextPoint(nodes, index + needle.length);
    if (startPoint && endPoint) {
      try {
        const range = document.createRange();
        range.setStart(startPoint.node, startPoint.offset);
        range.setEnd(endPoint.node, endPoint.offset);
        ranges.push(range);
      } catch {
        /* ignore invalid ranges across nodes */
      }
    }
    from = index + Math.max(needle.length, 1);
  }
  return ranges;
}

function applyReadHighlights(ranges: Range[], currentIndex: number): void {
  const css = (globalThis as unknown as {
    CSS?: { highlights?: { set(name: string, value: unknown): void; delete(name: string): void } };
  }).CSS;
  const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!css?.highlights || !HighlightCtor) return;
  try {
    css.highlights.set("note-find", new HighlightCtor(...ranges));
    const active = ranges[currentIndex];
    if (active) css.highlights.set("note-find-current", new HighlightCtor(active));
    else css.highlights.delete("note-find-current");
  } catch {
    /* CSS Custom Highlight API is optional */
  }
}

function clearReadHighlights(): void {
  const css = (globalThis as unknown as {
    CSS?: { highlights?: { delete(name: string): void } };
  }).CSS;
  if (!css?.highlights) return;
  try {
    css.highlights.delete("note-find");
    css.highlights.delete("note-find-current");
  } catch {
    /* ignore */
  }
}

function DetailHeader({
  detail,
  canEdit,
  kindInfo,
  updatedLabel,
  frontmatter,
}: {
  detail: ContentDetail;
  canEdit: boolean;
  kindInfo: { label: string; chipClass: string };
  updatedLabel: string;
  frontmatter: FrontmatterEntry[];
}) {
  const rawSource = detail.source?.trim();
  const source = rawSource ? t(rawSource) : kindInfo.label;
  const extraEntries = frontmatter.length > 8 ? frontmatter.length - 8 : 0;
  return (
    <>
      <h2 className="detail-title">{detail.title?.trim() || t("Untitled Note")}</h2>
      <div className="detail-meta">
        <span>{t("Updated")} {updatedLabel}</span>
        <span className="dot" />
        <span>{source}</span>
        <span className="dot" />
        <span>{t("Plain Markdown")}</span>
      </div>
      <div className="detail-provenance">
        <NoteIcon className="ico" aria-hidden="true" />
        <code title={detail.path}>{detail.path}</code>
      </div>
      {frontmatter.length > 0 ? (
        <div className="detail-frontmatter" aria-label={t("Frontmatter metadata")}>
          {frontmatter.slice(0, 8).map((entry) => (
            <span className="detail-fm-item" key={entry.key} title={`${entry.key}: ${entry.value}`}>
              <b>{entry.key}</b>
              <span>{entry.value}</span>
            </span>
          ))}
          {extraEntries > 0 ? <span className="detail-fm-more">{t("+{0} more", extraEntries)}</span> : null}
        </div>
      ) : null}
      <div className="detail-rule" />
    </>
  );
}

interface NoteSurfaceProps {
  surface: "pane" | "modal";
  detail: ContentDetail;
  canEdit: boolean;
  canDelete: boolean;
  initialEditing?: boolean;
  initialDraft?: string;
  initialSplit?: boolean;
  shortcutsEnabled?: boolean;
  cancelSignal?: number;
  revealLabel: string;
  readError?: string | null;
  onEditingChange?: (editing: boolean) => void;
  onDraftChange?: (draft: string) => void;
  onSplitChange?: (split: boolean) => void;
  onRefresh: () => Promise<void>;
  onToggleStar: () => Promise<void>;
  onDelete: () => Promise<void>;
  onSave: (content: string) => Promise<SaveOutcome>;
  onCopyPath: (mode: "path" | "full") => void;
  onReveal: () => void;
  onExportPdf: () => void;
  onExpand?: () => void;
  onClose?: () => void;
}

function NoteSurface({
  surface,
  detail,
  canEdit,
  canDelete,
  initialEditing = false,
  initialDraft,
  initialSplit = false,
  shortcutsEnabled = true,
  cancelSignal = 0,
  revealLabel,
  readError = null,
  onEditingChange,
  onDraftChange,
  onSplitChange,
  onRefresh,
  onToggleStar,
  onDelete,
  onSave,
  onCopyPath,
  onReveal,
  onExportPdf,
  onExpand,
  onClose,
}: NoteSurfaceProps) {
  const pageActive = usePageActive();
  const shortcuts = useShortcutSettings();
  const uploadAttachment = useAttachmentUploader();
  const handleEditorPaste = async (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    const pasted = files.length > 0 ? files : Array.from(event.clipboardData.files);
    if (pasted.length === 0) return;
    event.preventDefault();
    try {
      const parts: string[] = [];
      for (const file of pasted) {
        const saved = await uploadAttachment(file);
        parts.push(saved.markdown);
      }
      const insertion = parts.join("\n");
      const area = event.currentTarget;
      const start = area.selectionStart ?? draft.length;
      const end = area.selectionEnd ?? draft.length;
      handleDraftChange(`${draft.slice(0, start)}${insertion}${draft.slice(end)}`);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const { showToast } = useToast();
  const kindInfo = kindMeta(detail.kind);
  const updatedLabel = formatUpdated(detail.modifiedTs, detail.date);
  const title = detail.title?.trim() || t("Untitled Note");
  const parsedRead = useMemo(() => parseFrontmatter(detail.content), [detail.content]);

  const [editing, setEditing] = useState<boolean>(() => Boolean(initialEditing && canEdit));
  const [draft, setDraft] = useState<string>(() => initialDraft ?? detail.content);
  const [split, setSplit] = useState<boolean>(() => Boolean(initialEditing && initialSplit && canEdit));
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const [findCount, setFindCount] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  const toolbarRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const menuAnchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useMenuKeyboardNav(moreOpen, () => setMoreOpen(false));
  useClickOutside(menuAnchorRef, () => setMoreOpen(false), moreOpen);

  const undoStackRef = useRef<string[]>([]);
  const redoStackRef = useRef<string[]>([]);
  const lastTypingPushRef = useRef(0);
  const syncLockRef = useRef(false);
  const draftMatchesRef = useRef<DraftMatch[]>([]);
  const readRangesRef = useRef<Range[]>([]);
  const cancelSignalRef = useRef(cancelSignal);

  const editingRef = useRef(editing);
  editingRef.current = editing;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const saveActionRef = useRef<() => void>(() => {});
  const cancelActionRef = useRef<() => void>(() => {});
  const startEditRef = useRef<() => void>(() => {});
  const toggleSplitRef = useRef<() => void>(() => {});
  const openFindRef = useRef<() => void>(() => {});
  const starActionRef = useRef<() => void>(() => {});
  const refreshActionRef = useRef<() => void>(() => {});
  const deleteActionRef = useRef<() => void>(() => {});

  const previewBody = useMemo(() => parseFrontmatter(draft).body, [draft]);

  const reportEditing = (value: boolean) => {
    onEditingChange?.(value);
  };
  const reportDraft = (value: string) => {
    onDraftChange?.(value);
  };
  const reportSplit = (value: boolean) => {
    onSplitChange?.(value);
  };

  const getReadContainer = () => {
    const parent = toolbarRef.current?.parentElement;
    if (!parent) return null;
    return parent.querySelector<HTMLElement>(surface === "modal" ? ".modal-transcript" : ".detail-body");
  };

  const closeFind = () => {
    setFindOpen(false);
    setFindQuery("");
    setFindIndex(0);
    setFindCount(0);
    draftMatchesRef.current = [];
    readRangesRef.current = [];
    clearReadHighlights();
  };

  const openFind = () => {
    if (findOpen) {
      findInputRef.current?.focus();
      return;
    }
    setFindOpen(true);
    setFindQuery("");
    setFindIndex(0);
    setFindCount(0);
    draftMatchesRef.current = [];
    readRangesRef.current = [];
    clearReadHighlights();
  };

  const jumpToDraftMatch = (match: DraftMatch) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.focus();
    textarea.setSelectionRange(match.start, match.end);
    const before = draftRef.current.slice(0, match.start);
    const line = before.split("\n").length - 1;
    const style = window.getComputedStyle(textarea);
    const lineHeight = Number.parseFloat(style.lineHeight) || 22;
    textarea.scrollTop = Math.max(0, line * lineHeight - textarea.clientHeight / 2);
  };

  const jumpToReadMatch = (range: Range, index: number) => {
    applyReadHighlights(readRangesRef.current, index);
    const element = range.startContainer.parentElement;
    element?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const handleFindQueryChange = (value: string) => {
    setFindQuery(value);
    const query = value.trim();
    if (!query) {
      setFindCount(0);
      setFindIndex(0);
      draftMatchesRef.current = [];
      readRangesRef.current = [];
      clearReadHighlights();
      return;
    }
    if (editing) {
      const matches = findDraftMatches(draft, query);
      draftMatchesRef.current = matches;
      setFindCount(matches.length);
      setFindIndex(0);
      if (matches[0]) jumpToDraftMatch(matches[0]);
      return;
    }
    const container = getReadContainer();
    const ranges = container ? collectReadMatches(container, query) : [];
    readRangesRef.current = ranges;
    setFindCount(ranges.length);
    setFindIndex(0);
    if (ranges[0]) jumpToReadMatch(ranges[0], 0);
    else clearReadHighlights();
  };

  const handleFindStep = (direction: number) => {
    const query = findQuery.trim();
    if (!query) return;
    if (editing) {
      const matches = findDraftMatches(draft, query);
      draftMatchesRef.current = matches;
      if (matches.length === 0) {
        setFindCount(0);
        setFindIndex(0);
        showToast(t("No matches"));
        return;
      }
      const nextIndex = (findIndex + direction + matches.length) % matches.length;
      setFindCount(matches.length);
      setFindIndex(nextIndex);
      jumpToDraftMatch(matches[nextIndex]);
      return;
    }
    const container = getReadContainer();
    const ranges = container ? collectReadMatches(container, query) : [];
    readRangesRef.current = ranges;
    if (ranges.length === 0) {
      setFindCount(0);
      setFindIndex(0);
      clearReadHighlights();
      showToast(t("No matches"));
      return;
    }
    const nextIndex = (findIndex + direction + ranges.length) % ranges.length;
    setFindCount(ranges.length);
    setFindIndex(nextIndex);
    jumpToReadMatch(ranges[nextIndex], nextIndex);
  };

  const handleFindInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handleFindStep(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeFind();
    }
  };

  useEffect(() => {
    if (!findOpen) return;
    const frame = window.requestAnimationFrame(() => findInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [findOpen]);

  useEffect(() => {
    if (!findOpen) return;
    const query = findQuery.trim();
    if (!query) {
      setFindCount(0);
      draftMatchesRef.current = [];
      readRangesRef.current = [];
      clearReadHighlights();
      return;
    }
    if (editing) {
      const matches = findDraftMatches(draft, query);
      draftMatchesRef.current = matches;
      setFindCount(matches.length);
      setFindIndex((previous) => (matches.length ? Math.min(previous, matches.length - 1) : 0));
      return;
    }
    const container = getReadContainer();
    const ranges = container ? collectReadMatches(container, query) : [];
    readRangesRef.current = ranges;
    setFindCount(ranges.length);
    setFindIndex((previous) => (ranges.length ? Math.min(previous, ranges.length - 1) : 0));
    if (ranges.length) {
      const activeIndex = Math.min(findIndex, ranges.length - 1);
      applyReadHighlights(ranges, activeIndex);
    } else {
      clearReadHighlights();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findOpen, editing, draft, detail.content, findQuery]);

  useEffect(() => () => clearReadHighlights(), []);

  const focusAt = (position: number) => {
    window.requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(position, position);
    });
  };

  const pushUndo = (coalesce: boolean) => {
    const now = Date.now();
    if (coalesce && now - lastTypingPushRef.current < 800) {
      lastTypingPushRef.current = now;
      return;
    }
    const stack = undoStackRef.current;
    stack.push(draft);
    if (stack.length > 100) stack.shift();
    redoStackRef.current = [];
    lastTypingPushRef.current = coalesce ? now : 0;
  };

  const applyDraftEdit = (
    nextValue: string,
    selectionStart?: number,
    selectionEnd?: number,
    options?: { coalesce?: boolean; pushHistory?: boolean },
  ) => {
    if (options?.pushHistory !== false) pushUndo(Boolean(options?.coalesce));
    setDraft(nextValue);
    reportDraft(nextValue);
    setSaveError(null);
    if (selectionStart !== undefined) {
      window.requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        textarea.focus();
        textarea.setSelectionRange(selectionStart, selectionEnd ?? selectionStart);
      });
    }
  };

  const handleDraftChange = (nextValue: string) => {
    applyDraftEdit(nextValue, undefined, undefined, { coalesce: true, pushHistory: true });
  };

  const handleUndo = () => {
    const previous = undoStackRef.current.pop();
    if (previous === undefined) {
      showToast(t("Nothing to undo"));
      return;
    }
    redoStackRef.current.push(draft);
    lastTypingPushRef.current = 0;
    setDraft(previous);
    reportDraft(previous);
    setSaveError(null);
    focusAt(previous.length);
  };

  const handleRedo = () => {
    const next = redoStackRef.current.pop();
    if (next === undefined) {
      showToast(t("Nothing to redo"));
      return;
    }
    undoStackRef.current.push(draft);
    lastTypingPushRef.current = 0;
    setDraft(next);
    reportDraft(next);
    setSaveError(null);
    focusAt(next.length);
  };

  const applyFormat = (action: FormatAction) => {
    const textarea = textareaRef.current;
    if (!textarea || !editing) return;
    const value = draft;
    const start = textarea.selectionStart ?? 0;
    const end = textarea.selectionEnd ?? 0;
    const selected = value.slice(start, end);
    let nextValue = value;
    let nextStart = start;
    let nextEnd = end;

    if (action === "bold" || action === "italic" || action === "strike" || action === "code") {
      const inner = selected || "text";
      const mark = action === "bold" ? "**" : action === "italic" ? "*" : action === "strike" ? "~~" : "`";
      nextValue = `${value.slice(0, start)}${mark}${inner}${mark}${value.slice(end)}`;
      nextStart = start + mark.length;
      nextEnd = nextStart + inner.length;
    } else if (action === "link") {
      const inner = selected || "text";
      const replacement = `[${inner}](https://)`;
      nextValue = value.slice(0, start) + replacement + value.slice(end);
      nextStart = start + 1 + inner.length + 2;
      nextEnd = nextStart + "https://".length;
    } else if (action === "codeblock") {
      const inner = selected || "code";
      const replacement = `\`\`\`\n${inner}\n\`\`\``;
      nextValue = value.slice(0, start) + replacement + value.slice(end);
      nextStart = start + 4;
      nextEnd = nextStart + inner.length;
    } else {
      const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
      const selectionEndForLine = end > start && value[end - 1] === "\n" ? end - 1 : end;
      let lineEnd = value.indexOf("\n", selectionEndForLine);
      if (lineEnd === -1) lineEnd = value.length;
      const block = value.slice(lineStart, lineEnd);
      const lines = block.split("\n");
      const transform = (line: string, index: number) => {
        if (action === "heading") return line.startsWith("#") ? line : `## ${line}`;
        if (action === "quote") return `> ${line}`;
        if (action === "bullet") return `- ${line}`;
        if (action === "ordered") return `${index + 1}. ${line}`;
        return line;
      };
      const nextBlock = lines.map(transform).join("\n");
      nextValue = value.slice(0, lineStart) + nextBlock + value.slice(lineEnd);
      nextStart = lineStart;
      nextEnd = lineStart + nextBlock.length;
    }

    applyDraftEdit(nextValue, nextStart, nextEnd, { coalesce: false, pushHistory: true });
  };

  const handleEditorKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === "b") {
      event.preventDefault();
      applyFormat("bold");
    } else if (key === "i") {
      event.preventDefault();
      applyFormat("italic");
    }
  };

  const handleEditorScroll = () => {
    if (!split) return;
    const textarea = textareaRef.current;
    const preview = toolbarRef.current?.parentElement?.querySelector<HTMLElement>(".preview-pane");
    if (!textarea || !preview || syncLockRef.current) return;
    syncLockRef.current = true;
    const maxA = textarea.scrollHeight - textarea.clientHeight;
    const maxB = preview.scrollHeight - preview.clientHeight;
    if (maxA > 0 && maxB > 0) preview.scrollTop = (textarea.scrollTop / maxA) * maxB;
    window.requestAnimationFrame(() => {
      syncLockRef.current = false;
    });
  };

  const startEdit = () => {
    if (!canEdit) return;
    setDraft(detail.content);
    reportDraft(detail.content);
    setSplit(false);
    reportSplit(false);
    setEditing(true);
    reportEditing(true);
    setSaveError(null);
    closeFind();
    undoStackRef.current = [];
    redoStackRef.current = [];
    lastTypingPushRef.current = 0;
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const cancelEdit = () => {
    if (!editing) return;
    setEditing(false);
    setSplit(false);
    setDraft(detail.content);
    setSaveError(null);
    closeFind();
    undoStackRef.current = [];
    redoStackRef.current = [];
    lastTypingPushRef.current = 0;
    reportEditing(false);
    reportSplit(false);
    reportDraft(detail.content);
    showToast(t("Editing cancelled · changes discarded"));
  };

  const toggleSplit = () => {
    setSplit((previous) => {
      const next = !previous;
      reportSplit(next);
      return next;
    });
  };

  const handleSave = async () => {
    if (!editing || saving || !canEdit) return;
    setSaving(true);
    setSaveError(null);
    try {
      const outcome = await onSave(draftRef.current);
      if (!outcome.ok) {
        setSaveError(outcome.message || t("Couldn't save the note"));
        return;
      }
      setEditing(false);
      setSplit(false);
      reportEditing(false);
      reportSplit(false);
      reportDraft(draftRef.current);
      closeFind();
      undoStackRef.current = [];
      redoStackRef.current = [];
      lastTypingPushRef.current = 0;
    } catch (error) {
      setSaveError(errorMessage(error));
      showToast(t("Save failed · {0}", errorMessage(error)), { tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshClick = async () => {
    if (busyAction) return;
    setBusyAction("refresh");
    try {
      await onRefresh();
    } finally {
      setBusyAction(null);
    }
  };

  const handleStarClick = async () => {
    if (busyAction) return;
    setBusyAction("star");
    try {
      await onToggleStar();
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteClick = async () => {
    if (busyAction || !canDelete) return;
    setBusyAction("delete");
    try {
      await onDelete();
    } finally {
      setBusyAction(null);
    }
  };

  saveActionRef.current = () => {
    void handleSave();
  };
  cancelActionRef.current = cancelEdit;
  startEditRef.current = startEdit;
  toggleSplitRef.current = toggleSplit;
  openFindRef.current = openFind;
  starActionRef.current = () => {
    void handleStarClick();
  };
  refreshActionRef.current = () => {
    void handleRefreshClick();
  };
  deleteActionRef.current = () => {
    void handleDeleteClick();
  };

  useEffect(() => {
    if (!editing) return;
    const frame = window.requestAnimationFrame(() => textareaRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const previous = cancelSignalRef.current;
    cancelSignalRef.current = cancelSignal;
    if (cancelSignal !== previous && editingRef.current) {
      cancelActionRef.current();
    }
  }, [cancelSignal]);

  useEffect(() => {
    if (!editing || !split) return;
    const preview = toolbarRef.current?.parentElement?.querySelector<HTMLElement>(".preview-pane");
    const textarea = textareaRef.current;
    if (!preview || !textarea) return;
    const handlePreviewScroll = () => {
      if (syncLockRef.current) return;
      syncLockRef.current = true;
      const maxA = textarea.scrollHeight - textarea.clientHeight;
      const maxB = preview.scrollHeight - preview.clientHeight;
      if (maxA > 0 && maxB > 0) textarea.scrollTop = (preview.scrollTop / maxB) * maxA;
      window.requestAnimationFrame(() => {
        syncLockRef.current = false;
      });
    };
    preview.addEventListener("scroll", handlePreviewScroll);
    return () => preview.removeEventListener("scroll", handlePreviewScroll);
  }, [editing, split]);

  useEffect(() => {
    if (!shortcutsEnabled || !pageActive) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const modifier = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const targetEditable = isEditableElement(event.target);

      if (modifier && !event.altKey && !event.shiftKey && key === "s" && editingRef.current) {
        event.preventDefault();
        saveActionRef.current();
        return;
      }
      if (event.key === "Escape" && editingRef.current) {
        event.preventDefault();
        cancelActionRef.current();
        return;
      }
      if (shortcutMatches(event, shortcuts.toggleSplitPreview) && editingRef.current) {
        event.preventDefault();
        toggleSplitRef.current();
        return;
      }
      if (shortcutMatches(event, shortcuts.favoriteSelected) && (editingRef.current || !targetEditable)) {
        event.preventDefault();
        starActionRef.current();
        return;
      }
      if (shortcutMatches(event, shortcuts.findInDocument) && (editingRef.current || !targetEditable)) {
        event.preventDefault();
        openFindRef.current();
        return;
      }
      if (targetEditable) return;
      if (shortcutMatches(event, shortcuts.editSelected) && canEdit && !editingRef.current) {
        event.preventDefault();
        startEditRef.current();
        return;
      }
      if (shortcutMatches(event, shortcuts.moreActions) && !editingRef.current) {
        event.preventDefault();
        setMoreOpen((open) => !open);
        return;
      }
      if (shortcutMatches(event, shortcuts.refreshSelected) && !editingRef.current) {
        event.preventDefault();
        refreshActionRef.current();
        return;
      }
      if (shortcutMatches(event, shortcuts.deleteSelected) && !editingRef.current && canDelete) {
        event.preventDefault();
        deleteActionRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [shortcutsEnabled, pageActive, canEdit, canDelete, shortcuts]);

  const subtitleParts = [kindInfo.label];
  if (detail.starred) subtitleParts.push(t("Starred"));
  if (!canEdit) subtitleParts.push(t("Read-only"));
  if (surface === "modal" && updatedLabel) subtitleParts.push(updatedLabel);
  const subtitle = editing ? t("Editing · {0}", kindInfo.label) : subtitleParts.join(" · ");

  const readBody = parsedRead.body;
  const modelessBusy = busyAction !== null || saving;

  const findBar: ReactNode = findOpen ? (
    <div className="find-bar" role="search">
      <input
        ref={findInputRef}
        value={findQuery}
        onChange={(event) => handleFindQueryChange(event.target.value)}
        onKeyDown={handleFindInputKeyDown}
        placeholder={t("Find in document")}
        aria-label={t("Find in document")}
        autoComplete="off"
      />
      <span className="find-count" aria-live="polite">
        {findQuery.trim() ? (findCount > 0 ? t("{0} of {1}", findIndex + 1, findCount) : t("No matches")) : ""}
      </span>
      <button type="button" title={t("Previous match")} aria-label={t("Previous match")} onClick={() => handleFindStep(-1)}>
        ↑
      </button>
      <button type="button" title={t("Next match")} aria-label={t("Next match")} onClick={() => handleFindStep(1)}>
        ↓
      </button>
      <button type="button" title={t("Close find")} aria-label={t("Close find")} onClick={closeFind}>
        ✕
      </button>
    </div>
  ) : null;

  const editorToolbar: ReactNode = editing ? (
    <div className="editor-toolbar" role="toolbar" aria-label={t("Markdown formatting")}>
      <button className="dt-btn" type="button" title={t("Heading")} aria-label={t("Heading")} onClick={() => applyFormat("heading")}>
        H2
      </button>
      <button className="dt-btn" type="button" title={t("Bold (⌘B)")} aria-label={t("Bold")} onClick={() => applyFormat("bold")}>
        <b>B</b>
      </button>
      <button className="dt-btn" type="button" title={t("Italic (⌘I)")} aria-label={t("Italic")} onClick={() => applyFormat("italic")}>
        <i>I</i>
      </button>
      <button
        className="dt-btn"
        type="button"
        title={t("Strikethrough")}
        aria-label={t("Strikethrough")}
        onClick={() => applyFormat("strike")}
      >
        <s>S</s>
      </button>
      <button
        className="dt-btn"
        type="button"
        title={t("Inline code")}
        aria-label={t("Inline code")}
        onClick={() => applyFormat("code")}
      >
        {"</>"}
      </button>
      <button className="dt-btn" type="button" title={t("Link")} aria-label={t("Link")} onClick={() => applyFormat("link")}>
        ↗
      </button>
      <button className="dt-btn" type="button" title={t("Quote")} aria-label={t("Quote")} onClick={() => applyFormat("quote")}>
        ”
      </button>
      <span className="dt-sep" />
      <button
        className="dt-btn"
        type="button"
        title={t("Bullet list")}
        aria-label={t("Bullet list")}
        onClick={() => applyFormat("bullet")}
      >
        •
      </button>
      <button
        className="dt-btn"
        type="button"
        title={t("Numbered list")}
        aria-label={t("Numbered list")}
        onClick={() => applyFormat("ordered")}
      >
        1.
      </button>
      <button
        className="dt-btn"
        type="button"
        title={t("Code block")}
        aria-label={t("Code block")}
        onClick={() => applyFormat("codeblock")}
      >
        {"{ }"}
      </button>
      <span className="dt-spacer" />
      <button
        className={`dt-btn${findOpen ? " accent" : ""}`}
        type="button"
        title={t("Find in document (⌘F)")}
        aria-label={t("Find in document")}
        aria-pressed={findOpen}
        onClick={openFind}
      >
        <SearchIcon className="ico" />
      </button>
      <button className="dt-btn" type="button" title={t("Undo")} aria-label={t("Undo")} onClick={handleUndo}>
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
      <button className="dt-btn" type="button" title={t("Redo")} aria-label={t("Redo")} onClick={handleRedo}>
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
  ) : null;

  const toolbar = editing ? (
    <div
      ref={toolbarRef}
      className={`detail-toolbar${surface === "pane" ? " sticky" : " in-modal"}`}
      role="toolbar"
      aria-label={t("Note toolbar")}
    >
      <span className="dt-title" title={title}>
        {title}
        <small>{subtitle}</small>
      </span>
      <div className="dt-spacer" />
      <button
        className={`dt-btn${detail.starred ? " is-active" : ""}`}
        type="button"
        title={detail.starred ? t("Remove favorite (⌘⇧S)") : t("Add favorite (⌘⇧S)")}
        aria-label={detail.starred ? t("Remove favorite") : t("Add favorite")}
        aria-pressed={detail.starred}
        disabled={modelessBusy}
        onClick={() => void handleStarClick()}
      >
        <StarIcon className="ico" />
      </button>
      <button
        className={`dt-btn${split ? " accent" : ""}`}
        type="button"
        title={t("Toggle split preview (⌘\\)")}
        aria-label={t("Toggle split preview")}
        aria-pressed={split}
        onClick={toggleSplit}
      >
        <SplitIcon className="ico" />
      </button>
      {surface === "pane" ? (
        <button
          className="dt-btn"
          type="button"
          title={t("Open in large editor (90%)")}
          aria-label={t("Open in large editor")}
          onClick={onExpand}
        >
          <ExpandIcon className="ico" />
        </button>
      ) : null}
      <span className="dt-sep" />
      <button className="dt-btn" type="button" title={t("Cancel (Esc)")} aria-label={t("Cancel editing")} onClick={cancelEdit}>
        {surface === "pane" ? <XIcon className="ico" /> : <BackIcon className="ico" />}
      </button>
      <button
        className="dt-btn save"
        type="button"
        title={t("Save (⌘S)")}
        aria-label={t("Save note")}
        disabled={saving}
        onClick={() => void handleSave()}
      >
        {saving ? <span className="ui-spinner" aria-hidden="true" /> : <SaveIcon className="ico" />}
      </button>
      {surface === "modal" && onClose ? (
        <button className="dt-btn" type="button" title={t("Close editor")} aria-label={t("Close editor")} onClick={onClose}>
          <XIcon className="ico" />
        </button>
      ) : null}
    </div>
  ) : (
    <div
      ref={toolbarRef}
      className={`detail-toolbar${surface === "pane" ? " sticky" : " in-modal"}`}
      role="toolbar"
      aria-label={t("Note toolbar")}
    >
      <span className="dt-title" title={title}>
        {title}
        <small>{subtitle}</small>
      </span>
      <div className="dt-spacer" />
      {surface === "pane" ? (
        <button
          className="dt-btn"
          type="button"
          title={t("Open in large editor (90%)")}
          aria-label={t("Open in large editor")}
          onClick={onExpand}
        >
          <ExpandIcon className="ico" />
        </button>
      ) : null}
      <button
        className={`dt-btn${findOpen ? " accent" : ""}`}
        type="button"
        title={t("Find in document (⌘F)")}
        aria-label={t("Find in document")}
        aria-pressed={findOpen}
        onClick={openFind}
      >
        <SearchIcon className="ico" />
      </button>
      <button
        className={`dt-btn${busyAction === "refresh" ? " is-spinning" : ""}`}
        type="button"
        title={t("Refresh (⌘R)")}
        aria-label={t("Refresh note")}
        disabled={modelessBusy}
        onClick={() => void handleRefreshClick()}
      >
        <RefreshIcon className="ico" />
      </button>
      <button
        className={`dt-btn${detail.starred ? " is-active" : ""}`}
        type="button"
        title={detail.starred ? t("Remove favorite (⌘⇧S)") : t("Add favorite (⌘⇧S)")}
        aria-label={detail.starred ? t("Remove favorite") : t("Add favorite")}
        aria-pressed={detail.starred}
        disabled={modelessBusy}
        onClick={() => void handleStarClick()}
      >
        <StarIcon className="ico" />
      </button>
      {canEdit ? (
        <button className="dt-btn" type="button" title={t("Edit (⌘E)")} aria-label={t("Edit note")} onClick={startEdit}>
          <EditIcon className="ico" />
        </button>
      ) : null}
      <button
        className="dt-btn"
        type="button"
        title={t("Copy path")}
        aria-label={t("Copy path")}
        onClick={() => onCopyPath("path")}
      >
        <CopyIcon className="ico" />
      </button>
      {canDelete ? (
        <button
          className="dt-btn danger"
          type="button"
          title={t("Delete (⌘Delete)")}
          aria-label={t("Delete note")}
          disabled={modelessBusy}
          onClick={() => void handleDeleteClick()}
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
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((open) => !open)}
        >
          <MoreIcon className="ico" />
        </button>
        {moreOpen ? (
          <div className="more-menu" role="menu" aria-label={t("More actions")} ref={menuRef}>
            <button
              className="more-item"
              type="button"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                onReveal();
              }}
            >
              <FolderIcon className="ico" aria-hidden="true" />
              {revealLabel}
            </button>
            <button
              className="more-item"
              type="button"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                onCopyPath("full");
              }}
            >
              <CopyIcon className="ico" aria-hidden="true" />
              {t("Copy full path on this device")}
            </button>
            <button
              className="more-item"
              type="button"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                onExportPdf();
              }}
            >
              <ExportIcon className="ico" aria-hidden="true" />
              {t("Export PDF")}
            </button>
          </div>
        ) : null}
      </div>
      {surface === "modal" && onClose ? (
        <button className="dt-btn" type="button" title={t("Close (Esc)")} aria-label={t("Close note editor")} onClick={onClose}>
          <XIcon className="ico" />
        </button>
      ) : null}
    </div>
  );

  const textareaProps = {
    ref: textareaRef,
    className: "edit-area",
    value: draft,
    onChange: (event: ChangeEvent<HTMLTextAreaElement>) => handleDraftChange(event.target.value),
    onKeyDown: handleEditorKeyDown,
    onPaste: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void handleEditorPaste(event),
    spellCheck: false,
    "aria-label": t("Note content"),
  };

  return (
    <>
      {toolbar}
      {editorToolbar}
      {editing && saveError ? (
        <div className="note-error note-save-error" role="alert">
          <span>{t("Save failed ·")} {saveError}</span>
          <button type="button" onClick={() => setSaveError(null)}>
            {t("Dismiss")}
          </button>
        </div>
      ) : null}
      {!editing && readError ? (
        <div className="note-error note-read-error" role="alert">
          <span>{t("Couldn't refresh this note ·")} {readError}</span>
          <button type="button" onClick={() => void handleRefreshClick()}>
            {t("Retry")}
          </button>
        </div>
      ) : null}
      {!editing && !detail.exists ? (
        <div className="note-error note-warning" role="status">
          <span>{t("This file is missing on disk. It may have been moved or deleted.")}</span>
        </div>
      ) : null}
      {editing ? (
        <div className="detail-chips detail-edit-chips">
          <span className={`chip ${kindInfo.chipClass}`}>{kindInfo.label}</span>
          <span className="chip chip-muted">{t("Editing")}</span>
          <span className="detail-edit-path" title={detail.path}>
            {detail.path}
          </span>
        </div>
      ) : surface === "pane" ? (
        <DetailHeader
          detail={detail}
          canEdit={canEdit}
          kindInfo={kindInfo}
          updatedLabel={updatedLabel}
          frontmatter={parsedRead.entries}
        />
      ) : null}
      {findBar}
      {editing ? (
        split ? (
          <div className="split-view">
            <textarea {...textareaProps} onScroll={handleEditorScroll} />
            <Markdown content={previewBody.trim() ? previewBody : t("Nothing to preview yet.")} className="preview-pane" />
          </div>
        ) : (
          <textarea {...textareaProps} />
        )
      ) : readBody.trim() ? (
        <Markdown content={readBody} className={surface === "modal" ? "modal-transcript" : "detail-body"} />
      ) : (
        <div className={`${surface === "modal" ? "modal-transcript" : "detail-body"} detail-empty`}>
          {t("This note is empty.")}{canEdit ? " Click Edit to add content." : ""}
        </div>
      )}
    </>
  );
}

export default function NotesPage() {
  const printDocument = useDocumentPrint();
  const {
    items,
    total,
    hasMore,
    kind,
    query,
    sort,
    starredOnly,
    unreadOnly,
    status: notesStatus,
    loading: notesLoading,
    loadingMore,
    error: notesError,
    loadNotes,
    loadMore: loadMoreNotes,
    refresh: refreshNotes,
    createNote,
    undoDelete,
  } = useNotes();
  const {
    detail,
    status: detailStatus,
    loading: detailLoading,
    error: detailError,
    canEdit,
    canDelete,
    openContent,
    refreshContent,
    saveContentDetail,
    setContentFavorite,
    deleteCurrentContent,
    revealContent,
  } = useContentDetail();
  const { showToast } = useToast();
  const { meta: overviewMeta } = useOverview();
  const { markRead } = useUnread();
  const platformFlags = usePlatformFlags();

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

  const { pendingOpenPath, consumePendingOpenPath } = usePendingOpenPath();
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [listCollapsed, setListCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LIST_COLLAPSED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const resizable = useResizablePanel("note-list", 360, 260, 520);
  const pageTop = usePageTopCollapse("gitmemo-notes-page-top-collapsed");
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarHeight, setToolbarHeight] = useState(56);

  useEffect(() => {
    const el = toolbarRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => setToolbarHeight(Math.round(el.getBoundingClientRect().height));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageTop.collapsed]);

  const [composerTitle, setComposerTitle] = useState("");
  const [composerContent, setComposerContent] = useState("");
  const [creating, setCreating] = useState(false);
  const uploadAttachment = useAttachmentUploader();
  const handleComposerPaste = async (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    const pasted = files.length > 0 ? files : Array.from(event.clipboardData.files);
    if (pasted.length === 0) return;
    event.preventDefault();
    try {
      const parts: string[] = [];
      for (const file of pasted) {
        const saved = await uploadAttachment(file);
        parts.push(saved.markdown);
      }
      const insertion = parts.join("\n");
      setComposerContent((prev) => (prev.trim() ? `${prev}\n\n${insertion}` : insertion));
      showToast(parts.length === 1 ? t("Attachment saved") : t("{0} attachments saved", parts.length), { tone: "success" });
    } catch (cause) {
      showToast(t("Could not save attachment: {0}", cause instanceof Error ? cause.message : String(cause)), { tone: "error" });
    }
  };
  const composerRef = useRef<HTMLDivElement>(null);
  const composerTitleRef = useRef<HTMLInputElement>(null);
  const composerContentRef = useRef<HTMLTextAreaElement>(null);

  const [inlineEditing, setInlineEditing] = useState(false);
  const [inlineDraft, setInlineDraft] = useState("");
  const [inlineSplit, setInlineSplit] = useState(false);
  const [inlineResetKey, setInlineResetKey] = useState(0);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalInitialEditing, setModalInitialEditing] = useState(false);
  const [modalInitialDraft, setModalInitialDraft] = useState("");
  const [modalInitialSplit, setModalInitialSplit] = useState(false);
  const [modalCancelSignal, setModalCancelSignal] = useState(0);
  const [modalSessionKey, setModalSessionKey] = useState(0);
  const modalEditingRef = useRef(false);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  useEffect(() => {
    setInlineEditing(false);
    setInlineDraft("");
    setInlineSplit(false);
  }, [detail?.path]);

  const activeDetail =
    detail && selectedPath && (detail.path === selectedPath || detail.path === selectedPath.trim()) ? detail : null;

  useEffect(() => {
    if (activeDetail?.unread) markReadOnce(activeDetail.path);
  }, [activeDetail, markReadOnce]);

  useEffect(() => {
    if (!pendingOpenPath) return;
    if (
      pendingOpenPath.startsWith("notes/") ||
      pendingOpenPath.startsWith("plans/") ||
      pendingOpenPath.startsWith("imports/")
    ) {
      setSelectedPath(pendingOpenPath);
      void openContent(pendingOpenPath);
      consumePendingOpenPath();
    }
  }, [pendingOpenPath, consumePendingOpenPath, openContent]);

  const filtersActive = kind !== "all" || starredOnly || unreadOnly || Boolean(query.trim());
  const initialLoading = (notesStatus === "idle" || notesLoading) && items.length === 0;
  const filterKey = `${kind}\u0001${query}\u0001${sort}\u0001${starredOnly}\u0001${unreadOnly}`;
  const filterKeyRef = useRef(filterKey);
  const pendingCreatedPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (notesStatus !== "ready") return;
    if (creating || inlineEditing || modalOpen) return;
    const filterChanged = filterKeyRef.current !== filterKey;
    filterKeyRef.current = filterKey;
    if (items.length === 0) return;
    if (selectedPath && items.some((item) => item.path === selectedPath)) {
      pendingCreatedPathRef.current = null;
      return;
    }
    if (pendingCreatedPathRef.current && selectedPath === pendingCreatedPathRef.current) return;
    if (!filterChanged && selectedPath) return;
    const next = items[0];
    setSelectedPath(next.path);
    void openContent(next.path);
  }, [notesStatus, items, selectedPath, creating, inlineEditing, modalOpen, openContent, filterKey]);

  const { sentinelRef, loadMore: triggerLoadMore } = useAutoLoadMore({
    hasMore,
    loading: notesLoading,
    loadingMore,
    onLoadMore: loadMoreNotes,
  });

  const setCollapsed = (value: boolean) => {
    setListCollapsed(value);
    try {
      localStorage.setItem(LIST_COLLAPSED_KEY, String(value));
    } catch {
      /* ignore storage failures */
    }
  };

  const handleSelectItem = useCallback(
    (key: string, item: ContentItem) => {
      if (inlineEditing) {
        if (key !== selectedPath) showToast(t("Save or cancel the current edit first"), { tone: "error" });
        return;
      }
      pendingCreatedPathRef.current = null;
      if (item.unread) markReadOnce(item.path);
      if (selectedPath === item.path && detail && detail.path === item.path && detailStatus !== "error") return;
      setSelectedPath(item.path);
      void openContent(item.path);
    },
    [detail, detailStatus, inlineEditing, openContent, selectedPath, showToast, markReadOnce],
  );

  const { navPrev, navNext } = useListNavigation<ContentItem>({
    items,
    selectedKey: selectedPath,
    getKey: (item) => item.path,
    openItem: (key, item) => handleSelectItem(key, item),
    hasMore,
    loadingMore,
    loadMore: () => {
      loadMoreNotes();
    },
  });

  useListKeyboardNavigation({
    active: !modalOpen,
    disabled: notesLoading || inlineEditing || creating,
    navPrev,
    navNext,
  });

  const handleFilterChange = (patch: Partial<NotesFilter>) => {
    if (inlineEditing) {
      showToast(t("Save or cancel the current edit first"), { tone: "error" });
      return;
    }
    pendingCreatedPathRef.current = null;
    void loadNotes(patch);
  };

  const resetFilters = () => {
    if (inlineEditing) {
      showToast(t("Save or cancel the current edit first"), { tone: "error" });
      return;
    }
    pendingCreatedPathRef.current = null;
    void loadNotes({ kind: "all", query: "", starredOnly: false, unreadOnly: false });
  };

  const handleListRefresh = async () => {
    await refreshNotes();
    showToast(t("Notes refreshed"));
  };

  const focusComposer = () => {
    if (listCollapsed) setCollapsed(false);
    window.setTimeout(() => {
      composerRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      composerContentRef.current?.focus();
    }, 0);
  };

  const handleComposerSubmit = async () => {
    if (creating) return;
    if (inlineEditing) {
      showToast(t("Save or cancel the current edit first"), { tone: "error" });
      return;
    }
    const rawContent = composerContent;
    if (!rawContent.trim()) {
      showToast(t("Write something before saving the note"), { tone: "error" });
      composerContentRef.current?.focus();
      return;
    }
    setCreating(true);
    try {
      const result = await createNote({
        title: composerTitle.trim() || undefined,
        content: rawContent,
        kind: "scratch",
      });
      setComposerTitle("");
      setComposerContent("");
      const needsReset = (kind !== "all" && kind !== "scratch") || starredOnly || unreadOnly || Boolean(query.trim());
      if (needsReset) {
        await loadNotes({ kind: "all", query: "", starredOnly: false, unreadOnly: false });
      }
      pendingCreatedPathRef.current = result.path;
      setSelectedPath(result.path);
      void openContent(result.path);
      showToast(result.committed ? t("Quick note saved · committed to Git") : t("Quick note saved"), { tone: "success" });
    } catch (cause) {
      showToast(t("Couldn't save note · {0}", errorMessage(cause)), { tone: "error" });
    } finally {
      setCreating(false);
    }
  };

  const handleToggleStar = async () => {
    if (!detail) return;
    const next = !detail.starred;
    try {
      await setContentFavorite(next);
      showToast(next ? t("Added to favorites") : t("Removed from favorites"));
    } catch (cause) {
      showToast(t("Couldn't update favorite · {0}", errorMessage(cause)), { tone: "error" });
    }
  };

  const handleRefreshNote = async () => {
    await Promise.all([refreshNotes(), detail ? refreshContent() : Promise.resolve()]);
    showToast(t("Refreshed from disk"));
  };

  const handleSaveNote = async (contentText: string): Promise<SaveOutcome> => {
    try {
      const result = await saveContentDetail(contentText);
      showToast(result.committed ? t("Note saved · committed to Git") : t("Note saved"), { tone: "success" });
      return { ok: true };
    } catch (cause) {
      const message = errorMessage(cause);
      showToast(t("Save failed · {0}", message), { tone: "error" });
      return { ok: false, message };
    }
  };

  const handleSaveFromModal = async (contentText: string): Promise<SaveOutcome> => {
    const outcome = await handleSaveNote(contentText);
    if (outcome.ok) {
      setInlineEditing(false);
      setInlineDraft("");
      setInlineSplit(false);
      setInlineResetKey((key) => key + 1);
    }
    return outcome;
  };

  const closeModal = () => {
    setModalOpen(false);
    modalEditingRef.current = false;
  };

  const handleDeleteNote = async (fromModal: boolean) => {
    if (!detail || !canDelete) return;
    try {
      const result = await deleteCurrentContent();
      pendingCreatedPathRef.current = null;
      setSelectedPath(null);
      if (fromModal) closeModal();
      if (result.canUndo) {
        showToast(t("Note moved to Recently Deleted"), {
          duration: 6000,
          action: {
            label: t("Undo"),
            onClick: async () => {
              try {
                const undone = await undoDelete();
                const restored = undone.restoredPaths[0];
                if (restored) {
                  setSelectedPath(restored);
                  void openContent(restored);
                }
                showToast(t("Note restored"), { tone: "success" });
              } catch (cause) {
                showToast(t("Couldn't restore note · {0}", errorMessage(cause)), { tone: "error" });
              }
            },
          },
        });
      } else {
        showToast(result.message || t("Note deleted"));
      }
    } catch (cause) {
      showToast(t("Couldn't delete note · {0}", errorMessage(cause)), { tone: "error" });
    }
  };

  const handleModalRequestClose = () => {
    if (modalEditingRef.current) {
      setModalCancelSignal((value) => value + 1);
      return;
    }
    closeModal();
  };

  const openExpand = () => {
    if (!detail) return;
    const editing = inlineEditing && canEdit;
    setModalInitialEditing(editing);
    setModalInitialDraft(editing ? inlineDraft : detail.content);
    setModalInitialSplit(editing ? inlineSplit : false);
    modalEditingRef.current = editing;
    setModalCancelSignal(0);
    setModalSessionKey((key) => key + 1);
    setModalOpen(true);
  };

  const handleCopyPath = async (mode: "path" | "full") => {
    if (!detail) return;
    const syncDir = overviewMeta?.syncDir?.trim() || "";
    const target = mode === "full" && syncDir ? joinPath(syncDir, detail.path) : detail.path;
    const ok = await copyText(target);
    if (!ok) {
      showToast(t("Couldn't copy path to clipboard"), { tone: "error" });
      return;
    }
    if (mode === "full") {
      showToast(syncDir ? t("Full path copied · {0}", target) : t("Path copied · {0}", detail.path));
    } else {
      showToast(t("Path copied · {0}", detail.path));
    }
  };

  const revealLabel =
    platformFlags.os === "macos"
      ? t("Reveal in Finder")
      : platformFlags.os === "windows"
        ? t("Reveal in Explorer")
        : t("Reveal in File Manager");

  const handleReveal = async () => {
    if (!detail) return;
    try {
      await revealContent(detail.path);
    } catch (cause) {
      showToast(t("{0} failed · {1}", revealLabel, errorMessage(cause)), { tone: "error" });
    }
  };

  const handleExportPdf = () => {
    if (!detail) return;
    if (typeof window.print !== "function") {
      showToast(t("Printing isn't available in this environment"), { tone: "error" });
      return;
    }
    showToast(t("Opening print dialog…"));
    window.setTimeout(() => {
      try {
        void printDocument();
      } catch (cause) {
        showToast(t("Couldn't open the print dialog: {0}", errorMessage(cause)), { tone: "error" });
      }
    }, 80);
  };

  const handleComposerKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void handleComposerSubmit();
    }
  };

  const handleComposerTitleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      composerContentRef.current?.focus();
    }
  };

  const layoutStyle = { "--note-list-w": `${resizable.width}px` } as CSSProperties;

  const renderListEmpty = () => {
    if (initialLoading) {
      return (
        <div className="note-list-state">
          <span className="ui-spinner" aria-hidden="true" />
          <span>{t("Loading notes…")}</span>
        </div>
      );
    }
    if (notesError && items.length === 0) {
      return (
        <EmptyState
          compact
          icon={<NoteIcon className="ico" />}
          title={t("Couldn't load notes")}
          description={notesError}
          action={
            <Button variant="soft" size="sm" onClick={() => void refreshNotes()}>
              {t("Try again")}
            </Button>
          }
        />
      );
    }
    if (items.length === 0) {
      if (filtersActive) {
        return (
          <EmptyState
            compact
            icon={<NoteIcon className="ico" />}
            title={t("No notes match")}
            description={t("Try another kind filter or clear the Starred / Unread filters to see all notes.")}
            action={
              <Button variant="soft" size="sm" onClick={resetFilters}>
                {t("Show all notes")}
              </Button>
            }
          />
        );
      }
      return (
        <EmptyState
          compact
          icon={<NoteIcon className="ico" />}
          title={t("No notes yet")}
          description={t("Use the quick composer above or New Note to create your first note.")}
          action={
            <Button variant="primary" size="sm" leadingIcon={<PlusIcon className="ico" />} onClick={focusComposer}>
              {t("New Note")}
            </Button>
          }
        />
      );
    }
    return null;
  };

  const renderDetailPane = (): ReactNode => {
    if (initialLoading) {
      return (
        <div className="note-detail-state">
          <span className="ui-spinner" aria-hidden="true" />
          <span>{t("Loading notes…")}</span>
        </div>
      );
    }
    if (notesError && items.length === 0) {
      return (
        <EmptyState
          icon={<NoteIcon className="ico" />}
          title={t("Couldn't load notes")}
          description={notesError}
          action={
            <Button variant="soft" size="sm" onClick={() => void refreshNotes()}>
              {t("Try again")}
            </Button>
          }
        />
      );
    }
    if (items.length === 0) {
      if (filtersActive) {
        return (
          <EmptyState
            icon={<NoteIcon className="ico" />}
            title={t("No notes match this filter")}
            description={t("Nothing here matches the current kind, Starred or Unread filter. Clear the filters to browse all notes.")}
            action={
              <Button variant="soft" size="sm" onClick={resetFilters}>
                {t("Show all notes")}
              </Button>
            }
          />
        );
      }
      return (
        <EmptyState
          icon={<NoteIcon className="ico" />}
          title={t("No notes yet")}
          description={t("Create your first note with the quick composer or New Note.")}
          action={
            <Button variant="primary" size="sm" leadingIcon={<PlusIcon className="ico" />} onClick={focusComposer}>
              {t("New Note")}
            </Button>
          }
        />
      );
    }
    if (!selectedPath) {
      return (
        <EmptyState
          icon={<NoteIcon className="ico" />}
          title={t("Select a note")}
          description={t("Choose a note from the list to read it here, or start a new one.")}
          action={
            <Button variant="primary" size="sm" leadingIcon={<PlusIcon className="ico" />} onClick={focusComposer}>
              {t("New Note")}
            </Button>
          }
        />
      );
    }
    if (activeDetail) {
      return (
        <NoteSurface
          key={`pane:${activeDetail.path}:${inlineResetKey}`}
          surface="pane"
          detail={activeDetail}
          canEdit={canEdit}
          canDelete={canDelete}
          shortcutsEnabled={!modalOpen}
          revealLabel={revealLabel}
          readError={detailStatus === "error" ? detailError : null}
          onEditingChange={setInlineEditing}
          onDraftChange={setInlineDraft}
          onSplitChange={setInlineSplit}
          onRefresh={handleRefreshNote}
          onToggleStar={handleToggleStar}
          onDelete={() => handleDeleteNote(false)}
          onSave={handleSaveNote}
          onCopyPath={(mode) => void handleCopyPath(mode)}
          onReveal={handleReveal}
          onExportPdf={handleExportPdf}
          onExpand={openExpand}
        />
      );
    }
    if (detailStatus === "error" && detailError) {
      return (
        <EmptyState
          icon={<NoteIcon className="ico" />}
          title={t("Couldn't open this note")}
          description={detailError}
          action={
            <Button variant="soft" size="sm" onClick={() => void openContent(selectedPath)}>
              {t("Try again")}
            </Button>
          }
        />
      );
    }
    if (detailLoading || selectedPath) {
      return (
        <div className="note-detail-state">
          <span className="ui-spinner" aria-hidden="true" />
          <span>{t("Opening note…")}</span>
        </div>
      );
    }
    return (
      <EmptyState
        icon={<NoteIcon className="ico" />}
        title={t("Select a note")}
        description={t("Choose a note from the list to read it here, or start a new one.")}
        action={
          <Button variant="primary" size="sm" leadingIcon={<PlusIcon className="ico" />} onClick={focusComposer}>
            {t("New Note")}
          </Button>
        }
      />
    );
  };

  const listEmpty = items.length === 0 ? renderListEmpty() : null;

  return (
    <section
      className="page active notes-page"
      style={
        {
          "--notes-toolbar-h": `${toolbarHeight}px`,
          "--notes-detail-sticky-top": pageTop.collapsed
            ? "-16px"
            : `calc(${toolbarHeight}px + 14px - 30px)`,
        } as CSSProperties
      }
    >
      {pageTop.collapsed ? (
        <PageTopRestore title={t("Notes")} onExpand={pageTop.expand} />
      ) : (
        <>
      <div className="page-head">
        <div>
          <h1>{t("Notes")}</h1>
          <div className="eyebrow">{t("NOTES · ONE UNIFIED DOCUMENT")}</div>
        </div>
        <div className="page-head-actions">
          <PageTopCollapseButton title={t("Notes")} onClick={pageTop.collapse} />
          <Button variant="primary" size="sm" leadingIcon={<PlusIcon className="ico" />} onClick={focusComposer}>
            {t("New Note")}
          </Button>
        </div>
      </div>

      <div className="notes-toolbar" role="region" aria-label={t("Note filters")} ref={toolbarRef}>
        {KIND_FILTERS.map((filter) => (
          <button
            key={filter.value}
            className={`filter-pill${kind === filter.value ? " active" : ""}`}
            type="button"
            aria-pressed={kind === filter.value}
            onClick={() => handleFilterChange({ kind: filter.value })}
          >
            {filter.label}
          </button>
        ))}
        <button
          className={`filter-pill${starredOnly ? " active" : ""}`}
          type="button"
          aria-pressed={starredOnly}
          onClick={() => handleFilterChange({ starredOnly: !starredOnly })}
        >
          {t("★ Starred")}
        </button>
        <button
          className={`filter-pill${unreadOnly ? " active" : ""}`}
          type="button"
          aria-pressed={unreadOnly}
          onClick={() => handleFilterChange({ unreadOnly: !unreadOnly })}
        >
          {t("● Unread")}
        </button>
        <span className="filter-spacer" />
        <span className="toolbar-meta">
          {initialLoading ? t("Loading…") : t("{0} total", total)}
        </span>
        <span className="toolbar-sort-wrap">
          <select
            className="toolbar-sort"
            aria-label={t("Sort notes")}
            value={sort}
            onChange={(event) => handleFilterChange({ sort: event.target.value as ContentSort })}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDownIcon className="ico toolbar-sort-chev" aria-hidden="true" />
        </span>
        <button
          className={`toolbar-sort${notesLoading ? " is-spinning" : ""}`}
          type="button"
          title={t("Refresh notes")}
          aria-label={t("Refresh notes")}
          disabled={notesLoading}
          onClick={() => void handleListRefresh()}
        >
          <RefreshIcon className="ico" aria-hidden="true" />
          <span>{t("Refresh")}</span>
        </button>
      </div>
        </>
      )}

      <div
        className={`notes-layout${listCollapsed ? " list-collapsed" : ""}`}
        style={layoutStyle}
      >
        <div
          className={`note-list${notesLoading && items.length > 0 ? " is-loading" : ""}`}
          aria-busy={notesLoading || notesStatus === "idle"}
        >
          <div className="note-list-top">
            <span>{t("Notes")}</span>
            <button
              type="button"
              title={t("Collapse list")}
              aria-label={t("Collapse note list")}
              onClick={() => setCollapsed(true)}
            >
              <ChevronLeftIcon className="ico" />
            </button>
          </div>

          <div className="note-composer" ref={composerRef}>
            <input
              ref={composerTitleRef}
              value={composerTitle}
              onChange={(event) => setComposerTitle(event.target.value)}
              onKeyDown={handleComposerTitleKeyDown}
              placeholder={t("Optional title")}
              aria-label={t("Note title (optional)")}
              disabled={creating}
              autoComplete="off"
            />
            <textarea
              ref={composerContentRef}
              value={composerContent}
              onChange={(event) => setComposerContent(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              onPaste={(event) => void handleComposerPaste(event)}
              placeholder={t("Write a quick note…")}
              aria-label={t("Quick note content")}
              rows={2}
              disabled={creating}
              spellCheck={false}
            />
            <div className="note-composer-foot">
              <small>{t("Enter saves · Shift+Enter newline")}</small>
              <Button
                variant="primary"
                size="sm"
                className="note-composer-save"
                loading={creating}
                title={t("Save note (Enter)")}
                aria-label={t("Save note")}
                onClick={() => void handleComposerSubmit()}
              >
                {t("Save")}
              </Button>
            </div>
          </div>

          {listEmpty}

          {items.length > 0 ? (
            <>
              {notesError ? (
                <div className="notes-inline-error" role="alert">
                  <span>{notesError}</span>
                  <button type="button" onClick={() => void refreshNotes()}>
                    {t("Retry")}
                  </button>
                </div>
              ) : null}
              {items.map((item) => {
                const meta = kindMeta(item.kind);
                const active = selectedPath === item.path;
                const readOnly = item.kind === "plan";
                const updated = formatUpdated(item.modifiedTs, item.date);
                return (
                  <button
                    key={item.path}
                    type="button"
                    className={`note-row${active ? " active" : ""}`}
                    aria-current={active ? "true" : undefined}
                    onClick={() => handleSelectItem(item.path, item)}
                  >
                    <div className="note-row-main">
                      <div className="note-row-head">
                        {item.unread ? (
                          <span className="unread-dot" title={t("Unread")} aria-label={t("Unread")} role="img" />
                        ) : null}
                        <div className="note-row-title">{item.title?.trim() || t("Untitled Note")}</div>
                      </div>
                      {item.preview?.trim() ? <div className="note-row-excerpt">{item.preview}</div> : null}
                      <div className="note-row-meta">
                        <span className={`chip ${meta.chipClass}`}>{meta.label}</span>
                        <span>{updated}</span>
                        {readOnly ? <span className="chip chip-muted">{t("Read-only")}</span> : null}
                      </div>
                    </div>
                    {item.starred ? (
                      <span className="note-row-star" title={t("Starred")} aria-label={t("Starred")} role="img">
                        ★
                      </span>
                    ) : null}
                  </button>
                );
              })}
              {hasMore ? (
                <div className="list-pagination">
                  <span>
                    {t("Showing")} {items.length} of {total}
                  </span>
                  <Button
                    variant="soft"
                    size="sm"
                    loading={loadingMore}
                    leadingIcon={loadingMore ? undefined : <ChevronDownIcon className="ico" />}
                    onClick={() => triggerLoadMore()}
                  >
                    {loadingMore ? t("Loading…") : t("Load more ({0})", Math.max(total - items.length, 0))}
                  </Button>
                </div>
              ) : (
                <div className="list-pagination done">
                  <span>
                    {t("Showing")} {items.length} of {total} {t("· All notes loaded")}
                  </span>
                </div>
              )}
              <div ref={sentinelRef} className="note-load-sentinel" aria-hidden="true" />
            </>
          ) : null}
        </div>

        <div className="pane-collapsed-rail">
          <button
            type="button"
            title={t("Expand note list")}
            aria-label={t("Expand note list")}
            onClick={() => setCollapsed(false)}
          >
            <ChevronRightIcon className="ico" />
            <span className="pane-collapsed-label">{t("Notes")}</span>
          </button>
        </div>

        <div
          className={`pane-resizer${resizable.dragging ? " dragging" : ""}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("Resize list pane")}
          aria-valuemin={resizable.min}
          aria-valuemax={resizable.max}
          aria-valuenow={Math.round(resizable.width)}
          tabIndex={0}
          title={t("Drag to resize · ←/→ 16px · Shift 64px · Home/End · Double-click reset")}
          onPointerDown={resizable.onPointerDown}
          onKeyDown={resizable.onKeyDown}
          onDoubleClick={resizable.onDoubleClick}
        />

        <div className="note-detail">{renderDetailPane()}</div>
      </div>

      {modalOpen && activeDetail ? (
        <ContentModal
          open={modalOpen}
          title={activeDetail.title?.trim() || t("Untitled Note")}
          detail
          hideHead
          onClose={handleModalRequestClose}
        >
          <NoteSurface
            key={`modal:${activeDetail.path}:${modalSessionKey}`}
            surface="modal"
            detail={activeDetail}
            canEdit={canEdit}
            canDelete={canDelete}
            initialEditing={modalInitialEditing}
            initialDraft={modalInitialDraft}
            initialSplit={modalInitialSplit}
            shortcutsEnabled
            cancelSignal={modalCancelSignal}
            revealLabel={revealLabel}
            readError={detailStatus === "error" ? detailError : null}
            onEditingChange={(value) => {
              modalEditingRef.current = value;
            }}
            onRefresh={handleRefreshNote}
            onToggleStar={handleToggleStar}
            onDelete={() => handleDeleteNote(true)}
            onSave={handleSaveFromModal}
            onCopyPath={(mode) => void handleCopyPath(mode)}
            onReveal={handleReveal}
            onExportPdf={handleExportPdf}
            onClose={closeModal}
          />
        </ContentModal>
      ) : null}

      {detail && detail.exists && !detail.isBinary && !detail.path.startsWith("conversations/")
        ? createPortal(
            <div className="sp-print-doc" aria-hidden="true">
              <h1>{detail.title?.trim() || t("Untitled Note")}</h1>
              <div className="sp-print-meta">
                {[
                  kindMeta(detail.kind).label,
                  detail.source ? t(detail.source) : detail.source,
                  detail.path,
                  formatUpdated(detail.modifiedTs, detail.date),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
              <Markdown
                className="sp-print-body"
                content={parseFrontmatter(detail.content).body || detail.content}
              />
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
