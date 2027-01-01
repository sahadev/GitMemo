import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import ContentModal from "../components/content/ContentModal";
import Markdown from "../components/content/Markdown";
import {
  BackIcon,
  Button,
  CheckIcon,
  ChevronRightIcon,
  ClipIcon,
  ClockIcon,
  CopyIcon,
  Dialog,
  EditIcon,
  ExportIcon,
  EyeIcon,
  FolderIcon,
  IconButton,
  Input,
  MoreIcon,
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
  TrinketIcon,
  XIcon,
  cx,
} from "../components/ui";
import {
  useAsyncAction,
  useAutoLoadMore,
  useClickOutside,
  useClipboard,
  useClipImages,
  useClips,
  useContentDetail,
  useDebouncedValue,
  useKeyboardShortcuts,
  useMenuKeyboardNav,
  useModalA11y,
  useOverview,
  usePage,
  usePlatformFlags,
  useSelection,
  useSettings,
  useToast,
} from "../hooks";
import type { ClipKindFilter, ContentItem, ContentSort } from "../types/data";
import "./clips.css";

const INTEGER_FORMAT = new Intl.NumberFormat("en-US");
const DECIMAL_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const MAX_ZOOM = 8;
const MIN_ZOOM = 0.5;

const SORT_OPTIONS = [
  { value: "updated", label: "Recently updated" },
  { value: "created", label: "Newest first" },
  { value: "title", label: "Title A–Z" },
];

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function formatInt(value: number): string {
  return INTEGER_FORMAT.format(value);
}

function formatGb(value: number): string {
  return DECIMAL_FORMAT.format(value);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

function formatClipTime(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const timestamp = date.getTime();
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (timestamp >= startOfToday) return `Today ${time}`;
  if (timestamp >= startOfToday - 86_400_000) return `Yesterday ${time}`;
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function errorMessage(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === "string") return cause;
  return String(cause);
}

function isImageClip(item: Pick<ContentItem, "screenshot" | "imagePath" | "kind">): boolean {
  return Boolean(item.screenshot || item.imagePath || item.kind === "image");
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function looksLikeCode(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  if (/^(?:git|npm|pnpm|yarn|npx|curl|wget|docker|kubectl|ssh|sudo|cd|ls|cat|echo|export|brew|python|node|go|cargo|make)\b/m.test(value)) return true;
  if (/^(?:GET|POST|PUT|PATCH|DELETE)\s+\S+/m.test(value)) return true;
  if (/^(?:Authorization|Content-Type|Accept):/mi.test(value)) return true;
  if (/^(?:function|const|let|var|class|import|export|def|return|SELECT|INSERT|UPDATE|CREATE|ALTER)\b/m.test(value)) return true;
  if (/(?:=>|===|!==|<\/?[A-Za-z][\w-]*[^>]*>|\{\s*"[\w-]+"\s*:)/.test(value)) return true;
  if (value.split("\n").some((line) => /[{};]$/.test(line.trim()))) return true;
  return false;
}

function extractTags(text: string): string[] {
  const matches = text.match(/(?:^|\s)#([\p{L}\p{N}_-]{2,24})/gu) ?? [];
  return Array.from(
    new Set(
      matches
        .map((match) => match.trim().slice(1))
        .filter((tag) => !/^\d+$/.test(tag)),
    ),
  ).slice(0, 3);
}

/** Split YAML frontmatter from the clip body so the UI edits prose without losing capture metadata. */
function splitClipFrontmatter(raw: string): { frontmatter: string; body: string } {
  if (!raw.startsWith("---")) return { frontmatter: "", body: raw };
  const firstLineEnd = raw.indexOf("\n");
  if (firstLineEnd < 0 || raw.slice(0, firstLineEnd).replace(/\r$/, "") !== "---") {
    return { frontmatter: "", body: raw };
  }
  const closeMatch = /\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw.slice(firstLineEnd));
  if (!closeMatch) return { frontmatter: "", body: raw };
  const closeEnd = firstLineEnd + closeMatch.index + closeMatch[0].length;
  return { frontmatter: raw.slice(0, closeEnd), body: raw.slice(closeEnd) };
}

function joinClipFrontmatter(frontmatter: string, body: string): string {
  if (!frontmatter) return body;
  const separator = frontmatter.endsWith("\n") ? "" : "\n";
  return `${frontmatter}${separator}${body}`;
}

function normalizeClipBody(body: string): string {
  return body.replace(/^(?:\r?\n)+/, "");
}

function stripMarkdownImages(body: string): string {
  return body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function frontmatterNumber(frontmatter: string, key: string): number | null {
  if (!frontmatter) return null;
  const match = new RegExp(`^${key}:\\s*(\\d+)\\s*$`, "m").exec(frontmatter);
  return match ? Number(match[1]) : null;
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path below.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function clampZoom(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, rounded));
}

/* -------------------------------------------------------------------------- */
/* More menu                                                                  */
/* -------------------------------------------------------------------------- */

interface ClipMoreMenuItem {
  key: string;
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
}

function ClipMoreMenu({
  items,
  triggerClassName = "dt-btn",
  triggerTitle = "More actions",
  triggerLabel = "More actions",
}: {
  items: ClipMoreMenuItem[];
  triggerClassName?: string;
  triggerTitle?: string;
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useMenuKeyboardNav(open, () => setOpen(false));
  useClickOutside(anchorRef, () => setOpen(false), open);

  return (
    <div className="dt-menu-anchor" ref={anchorRef}>
      <button
        type="button"
        className={triggerClassName}
        title={triggerTitle}
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <MoreIcon className="ico" />
      </button>
      {open ? (
        <div className="more-menu clips-more-menu" role="menu" ref={menuRef} tabIndex={-1}>
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              className="more-item"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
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

const MARKDOWN_TOOLS: Array<{ action: FormatAction; title: string; content: ReactNode }> = [
  { action: "heading", title: "Heading", content: "H2" },
  { action: "bold", title: "Bold", content: <b>B</b> },
  { action: "italic", title: "Italic", content: <i>I</i> },
  { action: "strike", title: "Strikethrough", content: <s>S</s> },
  { action: "code", title: "Inline code", content: "</>" },
  { action: "link", title: "Link", content: "↗" },
  { action: "quote", title: "Quote", content: "”" },
  { action: "bullet", title: "Bullet list", content: "•" },
  { action: "ordered", title: "Ordered list", content: "1." },
  { action: "codeblock", title: "Code block", content: "{ }" },
];

/* -------------------------------------------------------------------------- */
/* Clip detail modal                                                          */
/* -------------------------------------------------------------------------- */

function ClipDetailModal({ path, onClose }: { path: string; onClose: () => void }) {
  const {
    detail,
    status,
    error,
    canEdit,
    canDelete,
    openContent,
    refreshContent,
    closeContent,
    saveContentDetail,
    setContentFavorite,
    revealContent,
  } = useContentDetail();
  const { refresh: refreshClips, deleteContent, undoDelete } = useClips();
  const { syncClipImage } = useClipImages();
  const { meta: overviewMeta } = useOverview();
  const { os } = usePlatformFlags();
  const { showToast } = useToast();

  const [editing, setEditing] = useState(false);
  const [split, setSplit] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    void openContent(path);
  }, [path, openContent]);

  useEffect(() => {
    return () => {
      closeContent();
    };
  }, [closeContent]);

  useEffect(() => {
    if (!editing) return;
    const area = textareaRef.current;
    if (!area) return;
    area.focus();
    const end = area.value.length;
    area.setSelectionRange(end, end);
  }, [editing, split]);

  const clip = detail && detail.path === path ? detail : null;
  const isImage = clip ? isImageClip(clip) : false;
  const splitContent = splitClipFrontmatter(clip?.content ?? "");
  const editBase = normalizeClipBody(splitContent.body);
  const displayBody = isImage ? stripMarkdownImages(splitContent.body) : editBase;
  const imageSrc =
    isImage && clip?.imageBase64 && clip.imageMime
      ? `data:${clip.imageMime};base64,${clip.imageBase64}`
      : null;
  const title = clip?.title?.trim() || (isImage ? "Screenshot" : "Clip");
  const subtitle = clip
    ? `${isImage ? "Image" : "Text"} clip · ${clip.source || "Clipboard"} · ${formatClipTime(clip.date || clip.modifiedAt)} · ${clip.path}`
    : status === "error"
      ? "Clip unavailable"
      : "Loading clip…";
  const revealLabel =
    os === "windows" ? "Reveal in File Explorer" : os === "linux" ? "Reveal in File Manager" : "Reveal in Finder";

  function startEdit() {
    if (!clip || !canEdit) return;
    setDraft(editBase);
    setEditing(true);
    setSplit(false);
    setSaveError(null);
  }

  function cancelEdit() {
    if (!editing || saving) return;
    const discarded = draft !== editBase;
    setEditing(false);
    setSplit(false);
    setSaveError(null);
    if (discarded) showToast("Editing cancelled · changes discarded");
  }

  async function handleSave() {
    if (!editing || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const nextContent = joinClipFrontmatter(splitContent.frontmatter, draft);
      const result = await saveContentDetail(nextContent);
      setSaving(false);
      setEditing(false);
      setSplit(false);
      showToast(result.committed ? "Clip saved · committed to Git" : "Clip saved");
    } catch (cause) {
      setSaving(false);
      const message = errorMessage(cause);
      setSaveError(message);
      showToast(`Could not save clip: ${message}`, { tone: "error", duration: 4000 });
    }
  }

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([refreshContent(), refreshClips()]);
    } finally {
      setRefreshing(false);
    }
  }

  async function handleToggleFavorite() {
    if (!clip || favoriteBusy) return;
    const next = !clip.starred;
    setFavoriteBusy(true);
    try {
      await setContentFavorite(next);
      showToast(next ? "Starred clip · excluded from auto cleanup" : "Removed from favorites");
    } catch (cause) {
      showToast(`Could not update favorite: ${errorMessage(cause)}`, { tone: "error" });
    } finally {
      setFavoriteBusy(false);
    }
  }

  async function handleSyncImage() {
    if (!clip || !isImage || syncing || clip.synced === true) return;
    setSyncing(true);
    try {
      const result = await syncClipImage(clip.imagePath ?? clip.path);
      await refreshContent();
      showToast(
        result.committed
          ? "Screenshot synced · committed to Git"
          : result.message === "No changes" || !result.message
            ? "Screenshot already synced"
            : result.message,
      );
    } catch (cause) {
      showToast(`Could not sync screenshot: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    } finally {
      setSyncing(false);
    }
  }

  async function handleCopy() {
    if (!clip) return;
    const body = normalizeClipBody(splitClipFrontmatter(clip.content).body).trim();
    const text = body || clip.imagePath || clip.path;
    const ok = await writeClipboard(text);
    showToast(ok ? "Clip content copied" : "Could not copy clip content", ok ? undefined : { tone: "error" });
  }

  async function handleCopyFullPath() {
    if (!clip) return;
    const syncDir = overviewMeta?.syncDir;
    const separator = os === "windows" ? "\\" : "/";
    const fullPath = syncDir
      ? `${syncDir.replace(/[\\/]+$/, "")}${separator}${clip.path.replace(/^[\\/]+/, "")}`
      : clip.path;
    const ok = await writeClipboard(fullPath);
    if (!ok) {
      showToast("Could not copy path", { tone: "error" });
      return;
    }
    showToast(syncDir ? `Full path copied · ${fullPath}` : `Path copied · ${fullPath}`);
  }

  async function handleReveal() {
    if (!clip) return;
    try {
      await revealContent(clip.path);
    } catch (cause) {
      showToast(`Could not reveal clip: ${errorMessage(cause)}`, { tone: "error" });
    }
  }

  function handleExportPdf() {
    if (typeof window.print !== "function") {
      showToast("Printing is not available in this environment", { tone: "error" });
      return;
    }
    showToast("Opening print dialog · choose Save as PDF");
    window.setTimeout(() => {
      try {
        window.print();
      } catch (cause) {
        showToast(`Could not open print dialog: ${errorMessage(cause)}`, { tone: "error" });
      }
    }, 60);
  }

  async function handleDelete() {
    if (!clip || deleting || !canDelete) return;
    const target = clip;
    const targetIsImage = isImage;
    setDeleting(true);
    try {
      await deleteContent(target.path);
      setDeleting(false);
      onClose();
      showToast(targetIsImage ? "Screenshot moved to Recently Deleted" : "Clip moved to Recently Deleted", {
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              const result = await undoDelete();
              showToast(result.restoredPaths.length > 0 ? "Clip restored" : result.message || "Clip restored");
            } catch (cause) {
              showToast(`Could not undo delete: ${errorMessage(cause)}`, { tone: "error" });
            }
          },
        },
        duration: 6000,
      });
    } catch (cause) {
      setDeleting(false);
      showToast(`Could not delete clip: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    }
  }

  function handleClose() {
    if (saving) return;
    onClose();
  }

  function handleRequestClose() {
    if (saving) return;
    if (editing) {
      cancelEdit();
      return;
    }
    handleClose();
  }

  function applyFormat(action: FormatAction) {
    const area = textareaRef.current;
    if (!area) return;
    const start = area.selectionStart;
    const end = area.selectionEnd;
    const selected = draft.slice(start, end) || "text";
    let insert = selected;
    let selectStart = 0;
    let selectEnd = insert.length;
    switch (action) {
      case "heading":
        insert = `## ${selected}`;
        selectStart = 3;
        selectEnd = selectStart + selected.length;
        break;
      case "bold":
        insert = `**${selected}**`;
        selectStart = 2;
        selectEnd = selectStart + selected.length;
        break;
      case "italic":
        insert = `*${selected}*`;
        selectStart = 1;
        selectEnd = selectStart + selected.length;
        break;
      case "strike":
        insert = `~~${selected}~~`;
        selectStart = 2;
        selectEnd = selectStart + selected.length;
        break;
      case "code":
        insert = `\`${selected}\``;
        selectStart = 1;
        selectEnd = selectStart + selected.length;
        break;
      case "link":
        insert = `[${selected}](https://)`;
        selectStart = 1;
        selectEnd = selectStart + selected.length;
        break;
      case "quote":
        insert = `> ${selected}`;
        selectStart = 2;
        selectEnd = selectStart + selected.length;
        break;
      case "bullet":
        insert = `- ${selected}`;
        selectStart = 2;
        selectEnd = selectStart + selected.length;
        break;
      case "ordered":
        insert = `1. ${selected}`;
        selectStart = 3;
        selectEnd = selectStart + selected.length;
        break;
      case "codeblock":
        insert = `\`\`\`\n${selected}\n\`\`\``;
        selectStart = 4;
        selectEnd = selectStart + selected.length;
        break;
    }
    const next = draft.slice(0, start) + insert + draft.slice(end);
    setDraft(next);
    window.requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(start + selectStart, start + selectEnd);
    });
  }

  useKeyboardShortcuts([
    { shortcut: "CmdOrCtrl+R", handler: () => { void handleRefresh(); } },
    { shortcut: "CmdOrCtrl+Shift+S", handler: () => { void handleToggleFavorite(); } },
    { shortcut: "CmdOrCtrl+E", handler: () => { if (clip && canEdit && !editing) startEdit(); } },
    { shortcut: "CmdOrCtrl+\\", handler: () => { if (editing) setSplit((value) => !value); }, allowInEditable: true },
    { shortcut: "CmdOrCtrl+Shift+C", handler: () => { if (clip && !editing) void handleCopy(); } },
    { shortcut: "CmdOrCtrl+Delete", handler: () => { if (clip && canDelete && !editing) void handleDelete(); } },
    { shortcut: "CmdOrCtrl+S", handler: () => { if (editing) void handleSave(); }, allowInEditable: true },
  ]);

  function renderToolButton(tool: (typeof MARKDOWN_TOOLS)[number]) {
    return (
      <button
        key={tool.action}
        className="dt-btn"
        type="button"
        title={tool.title}
        aria-label={tool.title}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => applyFormat(tool.action)}
      >
        {tool.content}
      </button>
    );
  }

  const moreItems: ClipMoreMenuItem[] = [
    { key: "reveal", label: revealLabel, icon: <FolderIcon />, onSelect: () => { void handleReveal(); }, disabled: !clip },
    { key: "copy-path", label: "Copy full path on this device", icon: <CopyIcon />, onSelect: () => { void handleCopyFullPath(); }, disabled: !clip },
    { key: "export-pdf", label: "Export PDF", icon: <ExportIcon />, onSelect: handleExportPdf, disabled: !clip },
  ];

  const starButton = (
    <button
      className={cx("dt-btn", clip?.starred && "is-active")}
      type="button"
      title={clip?.starred ? "Remove favorite (⌘⇧S)" : "Add favorite (⌘⇧S)"}
      aria-label={clip?.starred ? "Unstar clip" : "Star clip"}
      aria-pressed={Boolean(clip?.starred)}
      disabled={!clip || favoriteBusy}
      onClick={() => void handleToggleFavorite()}
    >
      <StarIcon className="ico" />
    </button>
  );

  return (
    <ContentModal open title={title} onClose={handleRequestClose} detail hideHead>
      {editing ? (
        <>
          <div className="detail-toolbar in-modal clips-detail-toolbar" role="toolbar" aria-label="Clip editor toolbar">
            <span className="dt-title" title={clip?.path ?? title}>
              {title}
              <small>Editing</small>
            </span>
            {starButton}
            <button
              className={cx("dt-btn", split && "accent")}
              type="button"
              title="Toggle split preview (⌘\\)"
              aria-label="Toggle split preview"
              aria-pressed={split}
              onClick={() => setSplit((value) => !value)}
            >
              <SplitIcon className="ico" />
            </button>
            <span className="dt-sep" />
            <button
              className="dt-btn"
              type="button"
              title="Cancel (Esc)"
              aria-label="Cancel editing"
              disabled={saving}
              onClick={cancelEdit}
            >
              <BackIcon className="ico" />
            </button>
            <button
              className="dt-btn save"
              type="button"
              title="Save (⌘S)"
              aria-label="Save clip"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? <Spinner /> : <SaveIcon className="ico" />}
            </button>
            <button
              className="dt-btn"
              type="button"
              title="Close"
              aria-label="Close clip details"
              disabled={saving}
              onClick={handleClose}
            >
              <XIcon className="ico" />
            </button>
          </div>
          <div className="editor-toolbar" role="toolbar" aria-label="Markdown formatting">
            {MARKDOWN_TOOLS.slice(0, 7).map(renderToolButton)}
            <span className="dt-sep" />
            {MARKDOWN_TOOLS.slice(7).map(renderToolButton)}
          </div>
          {saveError ? (
            <div className="clips-detail-error" role="alert">
              <span>Could not save clip: {saveError}</span>
            </div>
          ) : null}
          {split ? (
            <div className="split-view">
              <textarea
                ref={textareaRef}
                className="edit-area"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                spellCheck={false}
                aria-label="Clip content"
              />
              <Markdown className="preview-pane" content={draft} />
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              className="edit-area"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              aria-label="Clip content"
            />
          )}
        </>
      ) : (
        <>
          <div className="detail-toolbar in-modal clips-detail-toolbar" role="toolbar" aria-label="Clip toolbar">
            <span className="dt-title" title={clip?.path ?? title}>
              {title}
              <small>{subtitle}</small>
            </span>
            <button
              className="dt-btn"
              type="button"
              title="Refresh (⌘R)"
              aria-label="Refresh clip"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
            >
              {refreshing ? <Spinner /> : <RefreshIcon className="ico" />}
            </button>
            {starButton}
            {isImage && clip ? (
              clip.synced === true ? (
                <button className="dt-btn accent" type="button" disabled title="Synced to Git" aria-label="Screenshot synced to Git">
                  <CheckIcon className="ico" />
                </button>
              ) : (
                <button
                  className="dt-btn"
                  type="button"
                  title="Sync screenshot to Git"
                  aria-label="Sync screenshot to Git"
                  disabled={syncing}
                  onClick={() => void handleSyncImage()}
                >
                  {syncing ? <Spinner /> : <RefreshIcon className="ico" />}
                </button>
              )
            ) : null}
            <button
              className="dt-btn"
              type="button"
              title="Copy content (⌘⇧C)"
              aria-label="Copy clip content"
              disabled={!clip}
              onClick={() => void handleCopy()}
            >
              <CopyIcon className="ico" />
            </button>
            {canEdit && clip ? (
              <button className="dt-btn" type="button" title="Edit (⌘E)" aria-label="Edit clip" onClick={startEdit}>
                <EditIcon className="ico" />
              </button>
            ) : null}
            {canDelete && clip ? (
              <button
                className="dt-btn danger"
                type="button"
                title="Delete (⌘Delete)"
                aria-label="Delete clip"
                disabled={deleting}
                onClick={() => void handleDelete()}
              >
                {deleting ? <Spinner /> : <TrashIcon className="ico" />}
              </button>
            ) : null}
            <span className="dt-sep" />
            <ClipMoreMenu
              items={moreItems}
              triggerClassName="dt-btn"
              triggerTitle="More actions (⌘.)"
              triggerLabel="More clip actions"
            />
            <button
              className="dt-btn"
              type="button"
              title="Close (Esc)"
              aria-label="Close clip details"
              onClick={handleClose}
            >
              <XIcon className="ico" />
            </button>
          </div>
          {!clip ? (
            status === "error" ? (
              <div className="clips-detail-state" role="alert">
                <div className="clips-detail-state-icon">
                  <ClipIcon className="ico" />
                </div>
                <h3>Could not load clip</h3>
                <p>{error || "The clip could not be read from the local library."}</p>
                <Button variant="soft" size="sm" leadingIcon={<RefreshIcon />} onClick={() => void refreshContent()}>
                  Try again
                </Button>
              </div>
            ) : (
              <div className="clips-detail-state" role="status">
                <Spinner />
                <span>Loading clip…</span>
              </div>
            )
          ) : (
            <>
              {error ? (
                <div className="clips-detail-error" role="alert">
                  <span>Could not refresh clip: {error}</span>
                  <button type="button" onClick={() => void refreshContent()}>Retry</button>
                </div>
              ) : null}
              {isImage ? (
                <>
                  {imageSrc ? (
                    <div className="clips-detail-image">
                      <img src={imageSrc} alt={clip.title || "Clipboard screenshot"} />
                    </div>
                  ) : (
                    <div className="clips-detail-image clips-detail-image--placeholder">
                      <div className="shot-mock">
                        <div className="shot-bar" />
                        <div className="shot-line w85" />
                        <div className="shot-line w70" />
                        <div className="shot-line w55" />
                        <div className="shot-chip" />
                      </div>
                      <div className="clips-detail-image-meta">
                        <strong>{basename(clip.imagePath || clip.path)}</strong>
                        <span>
                          {clip.imageMime || "image"} · {formatBytes(clip.sizeBytes)} · preview not embedded
                        </span>
                      </div>
                    </div>
                  )}
                  {displayBody ? (
                    <Markdown className="modal-transcript clips-detail-plain" content={displayBody} />
                  ) : (
                    <div className="modal-transcript clips-detail-empty-caption">
                      <p>No caption or notes were saved with this screenshot.</p>
                    </div>
                  )}
                </>
              ) : (
                <Markdown
                  className="modal-transcript clips-detail-plain"
                  content={displayBody || clip.title || "Empty clip"}
                />
              )}
            </>
          )}
        </>
      )}
    </ContentModal>
  );
}

/* -------------------------------------------------------------------------- */
/* Image Cleanup overlay (Clip Cleaner)                                       */
/* -------------------------------------------------------------------------- */

function ClipCleanerOverlay({ onClose }: { onClose: () => void }) {
  const {
    items,
    pendingCount,
    status,
    loading,
    error,
    refresh,
    deleteClipImage,
    undoDeleteImage,
    syncClipImage,
  } = useClipImages();
  const {
    detail,
    path: contentPath,
    loading: detailLoading,
    error: detailError,
    openContent,
    refreshContent,
    closeContent,
  } = useContentDetail();
  const { showToast } = useToast();

  const shellRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const panStateRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});

  const [view, setView] = useState<"list" | "preview">("list");
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [syncingPath, setSyncingPath] = useState<string | null>(null);

  useModalA11y(shellRef, onClose, { active: true });

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    return () => {
      closeContent();
    };
  }, [closeContent]);

  const safeIndex = items.length === 0 ? 0 : Math.min(index, items.length - 1);
  const selectedItem = view === "preview" && items.length > 0 ? items[safeIndex] ?? null : null;
  const effectiveView: "list" | "preview" = selectedItem ? "preview" : "list";
  const selectedTarget = selectedItem ? selectedItem.pairedMd ?? selectedItem.path : null;
  const previewDetail = detail && selectedTarget && detail.path === selectedTarget ? detail : null;
  const previewError =
    !previewDetail && !detailLoading && detailError && contentPath === selectedTarget ? detailError : null;
  const previewPending = !previewDetail && !previewError;
  const imageSrc =
    previewDetail?.imageBase64 && previewDetail.imageMime
      ? `data:${previewDetail.imageMime};base64,${previewDetail.imageBase64}`
      : null;
  const totalBytes = items.reduce((sum, item) => sum + item.sizeBytes, 0);
  const previewFrontmatter = previewDetail ? splitClipFrontmatter(previewDetail.content).frontmatter : "";
  const previewWidth = frontmatterNumber(previewFrontmatter, "width");
  const previewHeight = frontmatterNumber(previewFrontmatter, "height");
  const previewDims = previewWidth && previewHeight ? `${previewWidth} × ${previewHeight}` : null;

  useEffect(() => {
    if (!selectedTarget) return;
    void openContent(selectedTarget);
  }, [selectedTarget, openContent]);

  useEffect(() => {
    if (effectiveView !== "preview") return;
    const stage = stageRef.current;
    if (!stage) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.12 : 0.9;
      setZoom((value) => clampZoom(value * factor));
    };
    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => stage.removeEventListener("wheel", handleWheel);
  }, [effectiveView, selectedTarget]);

  function openPreview(nextIndex: number) {
    setIndex(nextIndex);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setView("preview");
  }

  function goToList() {
    setView("list");
    setZoom(1);
    setPan({ x: 0, y: 0 });
    closeContent();
  }

  function goRelative(delta: number) {
    if (deleting || items.length === 0) return;
    const next = (safeIndex + delta + items.length) % items.length;
    openPreview(next);
  }

  function zoomIn() {
    setZoom((value) => clampZoom(value * 1.25));
  }

  function zoomOut() {
    setZoom((value) => clampZoom(value / 1.25));
  }

  function resetZoom() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  async function handleSync() {
    const item = selectedItem;
    if (!item || syncingPath || item.synced) return;
    setSyncingPath(item.path);
    try {
      const result = await syncClipImage(item.path);
      showToast(
        result.committed
          ? "Screenshot synced · committed to Git"
          : result.message === "No changes" || !result.message
            ? "Screenshot already synced"
            : result.message,
      );
    } catch (cause) {
      showToast(`Could not sync screenshot: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    } finally {
      setSyncingPath(null);
    }
  }

  async function handleDelete() {
    const item = selectedItem;
    if (!item || deleting) return;
    const previousLength = items.length;
    const previousIndex = safeIndex;
    setDeleting(true);
    try {
      await deleteClipImage(item.path);
      setDeleting(false);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      if (previousLength <= 1) {
        setView("list");
        setIndex(0);
        closeContent();
      } else {
        setIndex(Math.min(previousIndex, previousLength - 2));
      }
      showToast(`Deleted ${item.name} (${formatBytes(item.sizeBytes)})`, {
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              const result = await undoDeleteImage();
              showToast(result.restoredPaths.length > 0 ? "Image restored" : result.message || "Image restored");
            } catch (cause) {
              showToast(`Could not undo delete: ${errorMessage(cause)}`, { tone: "error" });
            }
          },
        },
        duration: 6000,
      });
    } catch (cause) {
      setDeleting(false);
      showToast(`Could not delete image: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    }
  }

  function handleStagePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    panStateRef.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is best-effort; panning still works while the pointer stays over the stage.
    }
  }

  function handleStagePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const state = panStateRef.current;
    if (!state) return;
    setPan({ x: state.panX + (event.clientX - state.x), y: state.panY + (event.clientY - state.y) });
  }

  function endStagePan() {
    if (!panStateRef.current) return;
    panStateRef.current = null;
    setDragging(false);
  }

  keyHandlerRef.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (effectiveView !== "preview" || !selectedItem) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      goRelative(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      goRelative(1);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      void handleDelete();
    }
  };

  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandlerRef.current(event);
    document.addEventListener("keydown", listener, true);
    return () => document.removeEventListener("keydown", listener, true);
  }, []);

  const headMeta =
    items.length > 0
      ? `${items.length} image${items.length === 1 ? "" : "s"} · ${formatBytes(totalBytes)} total${pendingCount > 0 ? ` · ${pendingCount} pending sync` : ""}`
      : loading || status === "idle"
        ? "Loading images…"
        : error
          ? "Images unavailable"
          : "No images";

  const listBody =
    items.length === 0 ? (
      loading || status === "idle" ? (
        <div className="empty-state" role="status">
          <div className="es-icon"><Spinner /></div>
          <h3>Loading images…</h3>
          <p>Collecting screenshots from the clips folder.</p>
        </div>
      ) : error ? (
        <div className="empty-state" role="alert">
          <div className="es-icon"><TrinketIcon paint="clip" /></div>
          <h3>Could not load images</h3>
          <p>{error}</p>
          <Button variant="soft" size="sm" leadingIcon={<RefreshIcon />} onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="empty-state">
          <div className="es-icon"><TrinketIcon paint="clip" /></div>
          <h3>No images left to clean up</h3>
          <p>Clipboard screenshots you capture will appear here, sorted by size. New captures show up automatically.</p>
        </div>
      )
    ) : (
      <>
        {error ? (
          <div className="clips-inline-error" role="alert">
            <span>Could not refresh images: {error}</span>
            <Button variant="soft" size="sm" onClick={() => void refresh()}>Retry</Button>
          </div>
        ) : null}
        <div className="cleaner-list">
          {items.map((item, itemIndex) => (
            <button key={item.path} type="button" className="cleaner-row" onClick={() => openPreview(itemIndex)}>
              <span className="cleaner-thumb">
                <span className="shot-mock">
                  <span className="shot-bar" />
                  <span className="shot-line w85" />
                  <span className="shot-line w70" />
                  <span className="shot-line w55" />
                  <span className="shot-chip" />
                </span>
              </span>
              <span className="cleaner-row-copy">
                <strong>{item.name}</strong>
                <span>
                  {formatBytes(item.sizeBytes)} · {item.pairedMd ? "Paired Markdown" : "Image only"}
                </span>
              </span>
              <span className={item.synced ? "chip chip-local" : "chip chip-coral"}>
                {item.synced ? "Synced" : "Pending sync"}
              </span>
              <ChevronRightIcon className="ico" />
            </button>
          ))}
        </div>
      </>
    );

  const previewBody = selectedItem ? (
    <div className="cleaner-preview">
      <div className="cleaner-preview-bar clips-cleaner-bar">
        <Button variant="soft" size="sm" onClick={goToList}>← All images</Button>
        <strong title={selectedItem.name}>{selectedItem.name}</strong>
        <span>
          {formatBytes(selectedItem.sizeBytes)}
          {previewDims ? ` · ${previewDims}` : ""} · {safeIndex + 1} / {items.length}
        </span>
        <span className={selectedItem.synced ? "chip chip-local" : "chip chip-coral"}>
          {selectedItem.synced ? "Synced" : "Pending sync"}
        </span>
        <span className="spacer" />
        <Button variant="soft" size="sm" title="Zoom out" aria-label="Zoom out" onClick={zoomOut}>−</Button>
        <span className="clips-cleaner-zoom" aria-live="polite">{Math.round(zoom * 100)}%</span>
        <Button variant="soft" size="sm" title="Zoom in" aria-label="Zoom in" onClick={zoomIn}>＋</Button>
        <Button variant="soft" size="sm" title="Reset zoom" onClick={resetZoom}>1:1</Button>
        <Button variant="soft" size="sm" onClick={() => goRelative(-1)} disabled={items.length < 2 || deleting}>Prev</Button>
        <Button variant="soft" size="sm" onClick={() => goRelative(1)} disabled={items.length < 2 || deleting}>Next</Button>
        {selectedItem.synced ? (
          <Button variant="soft" size="sm" leadingIcon={<CheckIcon />} disabled>Synced</Button>
        ) : (
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon />}
            loading={syncingPath === selectedItem.path}
            onClick={() => void handleSync()}
          >
            Sync
          </Button>
        )}
        <Button variant="danger" size="sm" leadingIcon={<TrashIcon />} loading={deleting} onClick={() => void handleDelete()}>
          Delete
        </Button>
      </div>
      <div
        ref={stageRef}
        className={cx("cleaner-stage", "clips-cleaner-stage", dragging && "dragging")}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={endStagePan}
        onPointerCancel={endStagePan}
      >
        {imageSrc ? (
          <img
            className="clips-cleaner-real-img"
            src={imageSrc}
            alt={selectedItem.name}
            draggable={false}
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          />
        ) : (
          <div
            className="cleaner-img"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          >
            <div className="shot-bar" />
            <div className="shot-line w85" />
            <div className="shot-line w70" />
            <div className="shot-line w55" />
            <div className="shot-chip" />
          </div>
        )}
        {!imageSrc ? (
          <div className="clips-cleaner-note">
            {previewPending ? (
              <>
                <Spinner />
                <span>Loading preview…</span>
              </>
            ) : previewError ? (
              <>
                <span>Preview unavailable · {previewError}</span>
                <button
                  type="button"
                  className="clips-cleaner-retry"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    void refreshContent();
                  }}
                >
                  Retry
                </button>
              </>
            ) : (
              <span>
                No embedded preview data · {previewDetail?.imageMime || "image"} · {formatBytes(selectedItem.sizeBytes)}
              </span>
            )}
          </div>
        ) : null}
        {imageSrc && detailLoading ? (
          <div className="clips-cleaner-note">
            <Spinner />
            <span>Refreshing preview…</span>
          </div>
        ) : null}
      </div>
      <div className="cleaner-preview-foot">
        Scroll to zoom (0.5×–8×) · drag to pan · ← → navigate · Delete to remove · Esc close
      </div>
    </div>
  ) : null;

  return createPortal(
    <div
      id="clip-cleaner-overlay"
      className="full-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={shellRef}
        className="cleaner-shell"
        role="dialog"
        aria-modal="true"
        aria-label="Image Cleanup"
        tabIndex={-1}
      >
        <div className="cleaner-head">
          <div>
            <h2>Image Cleanup</h2>
            <div className="cleaner-meta">{headMeta}</div>
          </div>
          <span className="spacer" />
          <IconButton label="Close Image Cleanup" onClick={onClose}>
            <XIcon />
          </IconButton>
        </div>
        <div className="cleaner-body">{effectiveView === "preview" ? previewBody : listBody}</div>
      </div>
    </div>,
    document.body,
  );
}

/* -------------------------------------------------------------------------- */
/* Clips page                                                                 */
/* -------------------------------------------------------------------------- */

export default function ClipsPage() {
  const pageTop = usePageTopCollapse("gitmemo-clips-page-top-collapsed");
  const {
    items,
    total,
    hasMore,
    kind,
    query,
    sort,
    starredOnly,
    loading,
    loadingMore,
    error,
    status,
    loadClips,
    loadMore: loadMoreClips,
    refresh: refreshClips,
    saveClipsAsNote,
    deleteContent,
    undoDelete,
    setFavorite,
  } = useClips();
  const {
    pendingCount,
    status: clipImagesStatus,
    loadedAt: clipImagesLoadedAt,
    loadClipImages,
    refresh: refreshClipImages,
    syncClipImage,
    syncPendingClipImages,
  } = useClipImages();
  const {
    detail: contentDetail,
    path: contentDetailPath,
    status: contentDetailStatus,
    openContent,
  } = useContentDetail();
  const {
    storage,
    status: overviewStatus,
    loadOverview,
    refresh: refreshOverview,
  } = useOverview();
  const {
    watching,
    cleanup,
    loading: clipboardBusy,
    loadClipboardStatus,
    loadCleanupState,
    toggleClipboardWatch,
    readClipboardNow,
    cleanupClips,
  } = useClipboard();
  const { settings, loadSettings } = useSettings();
  const { setPage } = usePage();
  const { showToast } = useToast();

  const [searchInput, setSearchInput] = useState(query);
  const [selecting, setSelecting] = useState(false);
  const [cleanerOpen, setCleanerOpen] = useState(false);
  const [openDetailPath, setOpenDetailPath] = useState<string | null>(null);
  const [pendingCopyPath, setPendingCopyPath] = useState<string | null>(null);
  const [deletingPaths, setDeletingPaths] = useState<Set<string>>(() => new Set());
  const [syncingPaths, setSyncingPaths] = useState<Set<string>>(() => new Set());
  const [syncingPending, setSyncingPending] = useState(false);
  const [batchBusy, setBatchBusy] = useState<"note" | "sync" | "delete" | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [cleanupConfirmOpen, setCleanupConfirmOpen] = useState(false);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [readingClipboard, setReadingClipboard] = useState(false);
  const pageRef = useRef<HTMLElement | null>(null);
  const lastAppliedSearchRef = useRef(query);

  const {
    selectedIds,
    isSelected,
    toggle: toggleSelection,
    deselect,
    clear: clearSelection,
  } = useSelection<string>();

  const refreshAction = useAsyncAction(async () => {
    await Promise.all([refreshClips(), refreshClipImages(), refreshOverview(), loadClipboardStatus(), loadCleanupState()]);
  });

  useEffect(() => {
    void loadClips();
    void loadClipImages();
    void loadOverview();
    void loadClipboardStatus();
    void loadCleanupState();
    void loadSettings();
  }, [loadClips, loadClipImages, loadOverview, loadClipboardStatus, loadCleanupState, loadSettings]);

  const debouncedSearch = useDebouncedValue(searchInput, 250);
  useEffect(() => {
    if (debouncedSearch === lastAppliedSearchRef.current) return;
    lastAppliedSearchRef.current = debouncedSearch;
    clearSelection();
    void loadClips({ query: debouncedSearch });
  }, [debouncedSearch, loadClips, clearSelection]);

  const { sentinelRef } = useAutoLoadMore({
    hasMore: hasMore && !error,
    loading,
    loadingMore,
    onLoadMore: loadMoreClips,
  });

  // Card copy reads the clip body through the shared detail slice without opening the modal.
  useEffect(() => {
    if (!pendingCopyPath) return;
    if (contentDetailStatus === "error" && contentDetailPath === pendingCopyPath) {
      setPendingCopyPath(null);
      showToast("Could not read clip content", { tone: "error" });
      return;
    }
    if (contentDetailStatus !== "ready" || !contentDetail) return;
    if (contentDetail.path !== pendingCopyPath) return;
    const body = normalizeClipBody(splitClipFrontmatter(contentDetail.content).body).trim();
    const text = body || contentDetail.imagePath || contentDetail.path;
    setPendingCopyPath(null);
    void (async () => {
      const ok = await writeClipboard(text);
      showToast(ok ? "Clip content copied" : "Could not copy clip content", ok ? undefined : { tone: "error" });
    })();
  }, [pendingCopyPath, contentDetailStatus, contentDetail, contentDetailPath, showToast]);

  const selectedItems = items.filter((item) => selectedIds.has(item.path));
  const selectedImageItems = selectedItems.filter((item) => isImageClip(item));
  const selectedPendingImages = selectedImageItems.filter((item) => item.synced !== true);

  const retentionDays = settings?.textClipRetentionDays;
  const effectiveQuotaGb = storage?.clipsQuotaGb ?? settings?.clipsQuotaGb ?? 0;
  const quotaPercent =
    storage && effectiveQuotaGb > 0
      ? Math.min(100, Math.max(0, (storage.clipsUsedGb / effectiveQuotaGb) * 100))
      : 0;
  const storageLabel = storage
    ? `${formatGb(storage.clipsUsedGb)} / ${formatGb(effectiveQuotaGb)} GB`
    : overviewStatus === "error"
      ? "Storage unavailable"
      : "Storage —";
  const retentionTitle =
    retentionDays === undefined
      ? "Auto cleanup rules"
      : retentionDays === 0
        ? "Auto cleanup is off"
        : "Auto cleanup is on";
  const retentionLine =
    retentionDays === undefined
      ? "Loading cleanup rules from Settings…"
      : retentionDays === 0
        ? "Unstarred text clips are kept until you delete them · Favorites and Notes are never cleaned up"
        : `Unstarred text clips are cleaned up after ${retentionDays} day${retentionDays === 1 ? "" : "s"} · Favorites and Notes are never cleaned up`;
  const cleanupSummary = cleanup
    ? `Last cleanup: removed ${formatInt(cleanup.removedCount)} file${cleanup.removedCount === 1 ? "" : "s"} · freed ${formatBytes(cleanup.freedBytes)}${cleanup.ranAt ? ` · ${formatClipTime(cleanup.ranAt)}` : ""}`
    : null;
  const pendingLabel =
    clipImagesStatus === "error"
      ? "Sync unavailable"
      : clipImagesLoadedAt == null
        ? "Sync status —"
        : pendingCount > 0
          ? `${pendingCount} pending sync`
          : "All screenshots synced";
  const allCount = storage ? storage.textClips + storage.images : null;
  const textCount = storage ? storage.textClips : null;
  const imageCount = storage ? storage.images : null;

  const activeQuery = query.trim() || searchInput.trim();
  const hasFilters = kind !== "all" || starredOnly || Boolean(activeQuery);
  let emptyTitle = "No clips yet";
  let emptyDescription = "Copy text or take a screenshot and it will appear here automatically.";
  if (hasFilters) {
    if (starredOnly && kind !== "all") {
      emptyTitle = "No starred clips in this view";
      emptyDescription = "Nothing matches the current filter combination. Clear the filters to see all clips.";
    } else if (starredOnly) {
      emptyTitle = "No starred clips";
      emptyDescription = "Star a clip to keep it out of auto cleanup and find it here.";
    } else if (activeQuery) {
      emptyTitle = `No clips match “${activeQuery.length > 28 ? `${activeQuery.slice(0, 28)}…` : activeQuery}”`;
      emptyDescription = "Try another search or clear the filter to see all clips.";
    } else if (kind === "text") {
      emptyTitle = "No text clips";
      emptyDescription = "Text you copy is captured here automatically. Clear the filter to see all clips.";
    } else if (kind === "image") {
      emptyTitle = "No screenshots yet";
      emptyDescription = "Screenshots you capture are saved here. Clear the filter to see all clips.";
    } else {
      emptyTitle = "No clips match";
      emptyDescription = "Nothing in this view yet. Clear the filter to see all clips.";
    }
  }

  const showInitialLoading = items.length === 0 && (loading || status === "idle");
  const showErrorState = items.length === 0 && status === "error";
  const showEmptyState = items.length === 0 && !showInitialLoading && !showErrorState;
  const isReloading = loading && items.length > 0;

  function countSpan(value: number | null) {
    return value === null ? null : <span className="count">{formatInt(value)}</span>;
  }

  async function handleToggleWatch() {
    if (clipboardBusy) return;
    try {
      const next = await toggleClipboardWatch();
      showToast(next.watching ? "Clipboard capture started" : "Clipboard capture paused");
    } catch (cause) {
      showToast(`Could not update clipboard capture: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    }
  }

  async function handleReadClipboardNow() {
    if (clipboardBusy || readingClipboard) return;
    setReadingClipboard(true);
    try {
      const outcome = await readClipboardNow();
      if (!outcome.saved) {
        showToast(outcome.message || "Nothing was saved from the clipboard");
        return;
      }
      const extras: string[] = [];
      if (outcome.redacted) extras.push("secrets redacted");
      if (outcome.vaultSaved) extras.push("secret saved to Vault");
      const base = outcome.message || "Saved clip";
      showToast(extras.length > 0 ? `${base} · ${extras.join(" · ")}` : base, { tone: "success" });
    } catch (cause) {
      showToast(`Could not read clipboard: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    } finally {
      setReadingClipboard(false);
    }
  }

  function handleOpenCleaner() {
    setPendingCopyPath(null);
    setOpenDetailPath(null);
    setCleanerOpen(true);
  }

  function handleCleanupNow() {
    if (cleaningUp) return;
    setCleanupConfirmOpen(false);
    setCleaningUp(true);
    void (async () => {
      try {
        const result = await cleanupClips();
        const summary =
          result.removedCount === 0
            ? "No clips needed cleanup"
            : `Removed ${formatInt(result.removedCount)} file${result.removedCount === 1 ? "" : "s"} · freed ${formatBytes(result.freedBytes)}`;
        showToast(result.message || summary, { tone: "success", duration: 4000 });
      } catch (cause) {
        showToast(`Could not clean up clips: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
      } finally {
        setCleaningUp(false);
      }
    })();
  }

  function handleRefresh() {
    if (refreshAction.loading) return;
    clearSelection();
    void refreshAction.run();
  }

  function applyKind(next: ClipKindFilter) {
    if (next === kind) return;
    clearSelection();
    void loadClips({ kind: next });
  }

  function toggleStarredFilter() {
    clearSelection();
    void loadClips({ starredOnly: !starredOnly });
  }

  function handleSortChange(next: ContentSort) {
    if (next === sort) return;
    clearSelection();
    void loadClips({ sort: next });
  }

  function handleSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    lastAppliedSearchRef.current = searchInput;
    clearSelection();
    void loadClips({ query: searchInput });
  }

  function clearSearch() {
    setSearchInput("");
    lastAppliedSearchRef.current = "";
    clearSelection();
    void loadClips({ query: "" });
  }

  function resetFilters() {
    setSearchInput("");
    lastAppliedSearchRef.current = "";
    clearSelection();
    setSelecting(false);
    void loadClips({ kind: "all", starredOnly: false, unreadOnly: false, query: "" });
  }

  function toggleSelectionMode() {
    if (selecting) {
      clearSelection();
      setSelecting(false);
      return;
    }
    setSelecting(true);
  }

  function cancelSelecting() {
    clearSelection();
    setSelecting(false);
  }

  function handleCardActivate(item: ContentItem) {
    if (selecting) {
      toggleSelection(item.path);
      return;
    }
    setPendingCopyPath(null);
    setOpenDetailPath(item.path);
  }

  function handleOpenDetail(item: ContentItem) {
    if (selecting) {
      toggleSelection(item.path);
      return;
    }
    setPendingCopyPath(null);
    setOpenDetailPath(item.path);
  }

  function handleToggleStar(item: ContentItem) {
    const next = !item.starred;
    void (async () => {
      try {
        await setFavorite(item.path, next);
        showToast(next ? "Starred clip · excluded from auto cleanup" : "Removed from favorites");
      } catch (cause) {
        showToast(`Could not update favorite: ${errorMessage(cause)}`, { tone: "error" });
      }
    })();
  }

  function handleCopyClip(item: ContentItem) {
    if (pendingCopyPath) return;
    setPendingCopyPath(item.path);
    void openContent(item.path);
  }

  async function handleSyncImageClip(item: ContentItem) {
    if (syncingPaths.has(item.path)) return;
    setSyncingPaths((prev) => {
      const next = new Set(prev);
      next.add(item.path);
      return next;
    });
    try {
      const result = await syncClipImage(item.imagePath ?? item.path);
      showToast(
        result.committed
          ? "Screenshot synced · committed to Git"
          : result.message === "No changes" || !result.message
            ? "Screenshot already synced"
            : result.message,
      );
    } catch (cause) {
      showToast(`Could not sync screenshot: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    } finally {
      setSyncingPaths((prev) => {
        const next = new Set(prev);
        next.delete(item.path);
        return next;
      });
    }
  }

  async function handleDeleteClip(item: ContentItem) {
    if (deletingPaths.has(item.path)) return;
    setDeletingPaths((prev) => {
      const next = new Set(prev);
      next.add(item.path);
      return next;
    });
    try {
      await deleteContent(item.path);
      deselect(item.path);
      if (openDetailPath === item.path) setOpenDetailPath(null);
      showToast(isImageClip(item) ? "Screenshot moved to Recently Deleted" : "Clip moved to Recently Deleted", {
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              const result = await undoDelete();
              showToast(result.restoredPaths.length > 0 ? "Clip restored" : result.message || "Clip restored");
            } catch (cause) {
              showToast(`Could not undo delete: ${errorMessage(cause)}`, { tone: "error" });
            }
          },
        },
        duration: 6000,
      });
    } catch (cause) {
      showToast(`Could not delete clip: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    } finally {
      setDeletingPaths((prev) => {
        const next = new Set(prev);
        next.delete(item.path);
        return next;
      });
    }
  }

  async function handleSyncPending() {
    if (syncingPending || pendingCount <= 0) return;
    setSyncingPending(true);
    try {
      const result = await syncPendingClipImages();
      showToast(
        result.committed
          ? "Pending screenshots synced · committed to Git"
          : result.message === "No changes" || !result.message
            ? "All screenshots are already synced"
            : result.message,
      );
    } catch (cause) {
      showToast(`Could not sync pending screenshots: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    } finally {
      setSyncingPending(false);
    }
  }

  async function handleSaveSelectionAsNote() {
    if (batchBusy) return;
    const paths = selectedItems.map((item) => item.path);
    if (paths.length === 0) {
      showToast("Select clips first");
      return;
    }
    setBatchBusy("note");
    try {
      await saveClipsAsNote(paths);
      clearSelection();
      setSelecting(false);
      showToast(`Saved ${paths.length} clip${paths.length === 1 ? "" : "s"} as a new note`);
      setPage("notes");
    } catch (cause) {
      showToast(`Could not save clips as a note: ${errorMessage(cause)}`, { tone: "error", duration: 4000 });
    } finally {
      setBatchBusy(null);
    }
  }

  async function handleSyncSelected() {
    if (batchBusy) return;
    const targets = selectedPendingImages;
    if (targets.length === 0) {
      showToast("No pending screenshots in selection");
      return;
    }
    setBatchBusy("sync");
    let synced = 0;
    let failed = 0;
    for (const item of targets) {
      try {
        await syncClipImage(item.imagePath ?? item.path);
        synced += 1;
      } catch {
        failed += 1;
      }
    }
    setBatchBusy(null);
    if (failed === 0) {
      showToast(`Synced ${synced} screenshot${synced === 1 ? "" : "s"} · committed to Git`);
    } else if (synced > 0) {
      showToast(`Synced ${synced} screenshot${synced === 1 ? "" : "s"} · ${failed} failed`, { tone: "error", duration: 4000 });
    } else {
      showToast("Could not sync selected screenshots", { tone: "error", duration: 4000 });
    }
  }

  async function handleBatchDelete() {
    if (batchBusy) return;
    const targets = selectedItems.slice();
    if (targets.length === 0) {
      setBatchDeleteOpen(false);
      showToast("Select clips first");
      return;
    }
    setBatchDeleteOpen(false);
    setBatchBusy("delete");
    let deleted = 0;
    let failed = 0;
    let lastError = "";
    for (const item of targets) {
      try {
        await deleteContent(item.path);
        deleted += 1;
      } catch (cause) {
        failed += 1;
        lastError = errorMessage(cause);
      }
    }
    clearSelection();
    setSelecting(false);
    if (openDetailPath && targets.some((item) => item.path === openDetailPath)) setOpenDetailPath(null);
    setBatchBusy(null);
    if (failed === 0) {
      showToast(`Deleted ${deleted} clip${deleted === 1 ? "" : "s"}`);
    } else if (deleted > 0) {
      showToast(`Deleted ${deleted} clip${deleted === 1 ? "" : "s"} · ${failed} failed: ${lastError}`, { tone: "error", duration: 4500 });
    } else {
      showToast(`Could not delete selected clips: ${lastError}`, { tone: "error", duration: 4500 });
    }
  }

  function handleBackToTop() {
    const host = pageRef.current?.closest<HTMLElement>(".pages");
    host?.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <section ref={pageRef} className="page active clips-page" aria-busy={loading || loadingMore}>
      {pageTop.collapsed ? (
        <PageTopRestore title="Clips" onExpand={pageTop.expand} />
      ) : (
        <>
      <div className="page-head">
        <div>
          <h1>Clips</h1>
          <div className="eyebrow">CLIPS · AUTOMATIC RECORD</div>
        </div>
        <div className="page-head-actions">
          <PageTopCollapseButton title="Clips" onClick={pageTop.collapse} />
          <button
            id="clip-watch-chip"
            type="button"
            className={watching ? "capture-pill" : "chip chip-muted clips-watch-chip"}
            aria-pressed={watching}
            aria-busy={clipboardBusy || undefined}
            disabled={clipboardBusy}
            title={watching ? "Clipboard capture is active — click to pause" : "Clipboard capture is paused — click to start"}
            onClick={() => void handleToggleWatch()}
          >
            {watching ? <i aria-hidden="true" /> : null}
            {watching ? "Clipboard capture" : "Capture paused"}
          </button>
          <Button variant="soft" size="sm" leadingIcon={<TrashIcon />} onClick={handleOpenCleaner}>
            Image Cleanup
          </Button>
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon />}
            loading={refreshAction.loading}
            onClick={handleRefresh}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="retention-banner clips-retention">
        <div className="ret-icon">
          <ClockIcon className="ico" />
        </div>
        <div className="ret-copy">
          <strong>{retentionTitle}</strong>
          <div className="clips-ret-line">{retentionLine}</div>
          <div className="clips-ret-storage">
            <div className="clips-quota-bar" aria-hidden="true">
              <i style={{ width: `${quotaPercent}%` }} />
            </div>
            <div>{storage ? `${storageLabel} used` : storageLabel}</div>
            {storage ? (
              <div>
                · {formatInt(storage.textClips)} text · {formatInt(storage.images)} images
              </div>
            ) : null}
            {cleanupSummary ? <div className="clips-ret-last">{cleanupSummary}</div> : null}
          </div>
        </div>
        <Button
          variant="soft"
          size="sm"
          loading={cleaningUp}
          disabled={clipboardBusy && !cleaningUp}
          onClick={() => setCleanupConfirmOpen(true)}
          title="Run clip cleanup now using the retention and quota rules from Settings"
        >
          Clean up now
        </Button>
        <Button variant="soft" size="sm" onClick={() => setPage("settings")}>
          Adjust rules
        </Button>
      </div>

      <div className="filter-row clips-toolbar" id="clip-filters">
        <button type="button" className={cx("filter-pill", kind === "all" && "active")} onClick={() => applyKind("all")}>
          All {countSpan(allCount)}
        </button>
        <button type="button" className={cx("filter-pill", kind === "text" && "active")} onClick={() => applyKind("text")}>
          Text {countSpan(textCount)}
        </button>
        <button type="button" className={cx("filter-pill", kind === "image" && "active")} onClick={() => applyKind("image")}>
          Images {countSpan(imageCount)}
        </button>
        <button
          type="button"
          className={cx("filter-pill", starredOnly && "active")}
          onClick={toggleStarredFilter}
          aria-pressed={starredOnly}
        >
          ★ Starred
        </button>
        <span className="clips-search">
          <Input
            inputSize="sm"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search clips…"
            aria-label="Search clips"
            leading={<SearchIcon />}
            trailing={
              searchInput ? (
                <button type="button" className="clips-search-clear" aria-label="Clear search" onClick={clearSearch}>
                  <XIcon />
                </button>
              ) : undefined
            }
          />
        </span>
        <span className="clips-sort">
          <Select
            selectSize="sm"
            aria-label="Sort clips"
            value={sort}
            onChange={(event) => handleSortChange(event.target.value as ContentSort)}
            options={SORT_OPTIONS}
          />
        </span>
        <span className="filter-spacer" />
        <div
          className="clips-toolbar-meta"
          title="Clips storage usage from Overview and screenshots waiting to be committed"
        >
          <span>{storageLabel}</span>
          <span className="clips-dot" aria-hidden="true">·</span>
          <span>{pendingLabel}</span>
        </div>
      </div>

      <div className="clips-toolbar clips-toolbar-actions-row">
        <button
          type="button"
          className="toolbar-btn"
          onClick={() => void handleSyncPending()}
          disabled={pendingCount <= 0 || syncingPending || clipImagesStatus === "loading"}
          title={pendingCount <= 0 ? "No screenshots waiting to sync" : "Commit pending screenshots to Git"}
        >
          {syncingPending ? <Spinner /> : <RefreshIcon className="ico" />}
          Sync pending ({pendingCount})
        </button>
        <button
          type="button"
          className={cx("toolbar-btn", selecting && "primary")}
          onClick={toggleSelectionMode}
          aria-pressed={selecting}
        >
          <CheckIcon className="ico" />
          {selecting ? "Done" : "Select"}
        </button>
        <Button
          variant="primary"
          size="sm"
          leadingIcon={<ClipIcon />}
          loading={readingClipboard}
          disabled={clipboardBusy || readingClipboard}
          onClick={() => void handleReadClipboardNow()}
          title="Save the current clipboard content as a clip"
        >
          Read clipboard now
        </Button>
        <ClipMoreMenu
          items={[
            { key: "cleanup", label: "Image Cleanup", icon: <TrashIcon />, onSelect: handleOpenCleaner },
            {
              key: "save-now",
              label: "Save current clipboard",
              icon: <SaveIcon />,
              onSelect: () => { void handleReadClipboardNow(); },
              disabled: clipboardBusy,
            },
            {
              key: "watch",
              label: watching ? "Stop watching" : "Start watching",
              icon: <ClockIcon />,
              onSelect: () => { void handleToggleWatch(); },
              disabled: clipboardBusy,
            },
          ]}
          triggerClassName="toolbar-btn"
          triggerTitle="More clip actions"
          triggerLabel="More clip tools"
        />
      </div>
        </>
      )}

      {selecting ? (
        <div className="clip-batch-bar" role="region" aria-label="Selected clips actions">
          <span>{selectedItems.length} selected</span>
          <span className="batch-spacer" />
          <button
            type="button"
            onClick={() => void handleSaveSelectionAsNote()}
            disabled={selectedItems.length === 0 || batchBusy !== null}
          >
            {batchBusy === "note" ? "Saving…" : "Save as note"}
          </button>
          <button
            type="button"
            onClick={() => void handleSyncSelected()}
            disabled={selectedPendingImages.length === 0 || batchBusy !== null}
            title={
              selectedPendingImages.length === 0
                ? "Select pending screenshots to sync"
                : "Sync pending screenshots in the selection"
            }
          >
            {batchBusy === "sync"
              ? "Syncing…"
              : `Sync selected screenshots${selectedPendingImages.length > 0 ? ` (${selectedPendingImages.length})` : ""}`}
          </button>
          <button
            type="button"
            className="batch-danger"
            onClick={() => setBatchDeleteOpen(true)}
            disabled={selectedItems.length === 0 || batchBusy !== null}
          >
            {batchBusy === "delete" ? "Deleting…" : "Delete selected"}
          </button>
          <button type="button" onClick={cancelSelecting} disabled={batchBusy !== null}>
            Cancel
          </button>
        </div>
      ) : null}

      {showInitialLoading ? (
        <div className="empty-state paper" role="status">
          <div className="es-icon">
            <Spinner />
          </div>
          <h3>Loading clips…</h3>
          <p>Reading your clipboard history from the local library.</p>
        </div>
      ) : showErrorState ? (
        <div className="empty-state paper" role="alert">
          <div className="es-icon">
            <TrinketIcon paint="clip" />
          </div>
          <h3>Could not load clips</h3>
          <p>{error || "The clips list could not be loaded from the local library."}</p>
          <Button variant="soft" size="sm" leadingIcon={<RefreshIcon />} onClick={() => void loadClips()}>
            Try again
          </Button>
        </div>
      ) : showEmptyState ? (
        <div className="empty-state paper">
          <div className="es-icon">
            <TrinketIcon paint="clip" />
          </div>
          <h3>{emptyTitle}</h3>
          <p>{emptyDescription}</p>
          {hasFilters ? (
            <Button variant="soft" size="sm" onClick={resetFilters}>
              Show all clips
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          {error ? (
            <div className="clips-inline-error" role="alert">
              <span>Could not load clips: {error}</span>
              <Button
                variant="soft"
                size="sm"
                onClick={() => {
                  if (status === "error") void loadClips();
                  else void loadMoreClips();
                }}
              >
                Retry
              </Button>
            </div>
          ) : null}

          <div
            className={cx("clip-grid", isReloading && "is-loading")}
            id="clip-grid"
            data-selecting={selecting ? "true" : "false"}
          >
            {items.map((item) => {
              const image = isImageClip(item);
              const imageSynced = item.synced === true;
              const selected = isSelected(item.path);
              const deleting = deletingPaths.has(item.path);
              const syncing = syncingPaths.has(item.path);
              const previewText = item.preview?.trim() ?? "";
              const titleText = item.title?.trim() ?? "";
              const bodyText = previewText || titleText || (image ? "" : "Empty clip");
              const showTitle =
                !image &&
                Boolean(titleText) &&
                Boolean(previewText) &&
                !previewText.startsWith(titleText.slice(0, Math.min(24, titleText.length)));
              const tags = image ? [] : extractTags(previewText);
              const codeLike = !image && looksLikeCode(previewText);
              const displayTime = formatClipTime(item.date || item.modifiedAt);
              const fileName = basename(item.imagePath || item.path);

              return (
                <article
                  key={item.path}
                  className="clip-card"
                  data-clip-kind={image ? "image" : "text"}
                  data-favorite={item.starred ? "true" : "false"}
                  data-selected={selected ? "true" : "false"}
                  tabIndex={0}
                  title={item.title || undefined}
                  onClick={() => handleCardActivate(item)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      handleCardActivate(item);
                    }
                  }}
                >
                  <button
                    className="clip-select"
                    type="button"
                    aria-label={selected ? "Deselect clip" : "Select clip"}
                    aria-pressed={selected}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleSelection(item.path);
                    }}
                  />

                  {image ? (
                    <div className="clip-image">
                      <div className="shot-mock">
                        <div className="shot-bar" />
                        <div className="shot-line w85" />
                        <div className="shot-line w70" />
                        <div className="shot-line w55" />
                        <div className="shot-chip" />
                        <div className="clips-shot-name">{fileName}</div>
                      </div>
                      <div className="clip-overlay-top">
                        <span className="clip-kind">SCREENSHOT</span>
                        <span className="clips-overlay-chips">
                          {item.starred ? <span className="chip chip-fav">★ Starred</span> : null}
                          <span className={imageSynced ? "chip chip-local" : "chip chip-coral"}>
                            {imageSynced ? "Synced" : "Pending sync"}
                          </span>
                        </span>
                      </div>
                      <div className="clip-overlay-bottom">
                        <span>{displayTime}</span>
                        <span>{imageSynced ? "Committed to Git" : "Local only"}</span>
                      </div>
                      <div className="clip-hover-actions">
                        <button
                          type="button"
                          className={cx("card-action", item.starred && "is-active")}
                          title={item.starred ? "Unstar clip" : "Star clip"}
                          aria-pressed={item.starred}
                          onClick={(event) => {
                            event.stopPropagation();
                            handleToggleStar(item);
                          }}
                        >
                          <StarIcon className="ico" />
                          {item.starred ? "Starred" : "Star"}
                        </button>
                        {imageSynced ? (
                          <button type="button" className="card-action" disabled title="Synced to Git">
                            <CheckIcon className="ico" />
                            Synced
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="card-action"
                            title="Sync screenshot to Git"
                            disabled={syncing}
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleSyncImageClip(item);
                            }}
                          >
                            {syncing ? <Spinner /> : <RefreshIcon className="ico" />}
                            {syncing ? "Syncing…" : "Sync"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="card-action"
                          title="Copy clip content"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleCopyClip(item);
                          }}
                        >
                          <CopyIcon className="ico" />
                          Copy
                        </button>
                        <button
                          type="button"
                          className="card-action"
                          title="Open clip details"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleOpenDetail(item);
                          }}
                        >
                          <EyeIcon className="ico" />
                          Open
                        </button>
                        <button
                          type="button"
                          className="card-action danger"
                          title="Delete clip"
                          disabled={deleting}
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleDeleteClip(item);
                          }}
                        >
                          {deleting ? <Spinner /> : <TrashIcon className="ico" />}
                          {deleting ? "Deleting…" : "Delete"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="clip-body">
                      <div className="clip-top">
                        <span className="clip-kind">TEXT · {(item.source || "Clipboard").toUpperCase()}</span>
                        <span className="clips-card-chips">
                          {item.unread && !item.starred ? <span className="chip chip-coral">Unread</span> : null}
                          {item.starred ? <span className="chip chip-fav">★ Starred</span> : null}
                        </span>
                      </div>
                      {showTitle ? <div className="clip-title">{item.title}</div> : null}
                      <div className={cx("clip-text", "clip-text--clamped", codeLike && "mono")}>{bodyText}</div>
                      <div className="clip-foot">
                        <span>{displayTime}</span>
                        <span className="clip-tags">
                          {tags.map((tag) => (
                            <span key={tag} className="chip chip-muted">#{tag}</span>
                          ))}
                          {tags.length === 0 && item.starred ? <span>Starred · kept forever</span> : null}
                        </span>
                      </div>
                      <div className="card-actions">
                        <button
                          type="button"
                          className={cx("card-action", item.starred && "is-active")}
                          title={item.starred ? "Unstar clip" : "Star clip"}
                          aria-pressed={item.starred}
                          onClick={(event) => {
                            event.stopPropagation();
                            handleToggleStar(item);
                          }}
                        >
                          <StarIcon className="ico" />
                          {item.starred ? "Starred" : "Star"}
                        </button>
                        <button
                          type="button"
                          className="card-action"
                          title="Copy clip content"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleCopyClip(item);
                          }}
                        >
                          <CopyIcon className="ico" />
                          Copy
                        </button>
                        <button
                          type="button"
                          className="card-action"
                          title="Open clip details"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleOpenDetail(item);
                          }}
                        >
                          <EyeIcon className="ico" />
                          Open
                        </button>
                        <button
                          type="button"
                          className="card-action danger push"
                          title="Delete clip"
                          disabled={deleting}
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleDeleteClip(item);
                          }}
                        >
                          {deleting ? <Spinner /> : <TrashIcon className="ico" />}
                          {deleting ? "Deleting…" : "Delete"}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {items.length > 0 ? (
            <>
              <div className={cx("pagination-bar", !hasMore && !loadingMore && "done")}>
                <span>
                  {hasMore
                    ? `Showing ${formatInt(items.length)} of ${formatInt(total)} clip${total === 1 ? "" : "s"}`
                    : `All ${formatInt(total)} clip${total === 1 ? "" : "s"} loaded`}
                </span>
                {hasMore ? (
                  <Button
                    variant="soft"
                    size="sm"
                    leadingIcon={<ChevronRightIcon />}
                    loading={loadingMore}
                    disabled={loading || status === "error"}
                    onClick={() => void loadMoreClips()}
                  >
                    {loadingMore ? "Loading…" : "Load more"}
                  </Button>
                ) : null}
              </div>
              <div ref={sentinelRef} className="clips-sentinel" aria-hidden="true" />
              <div className="clips-footer">
                <span>
                  {formatInt(total)} clip{total === 1 ? "" : "s"} total
                </span>
                <button type="button" className="link-btn" onClick={handleBackToTop}>
                  Back to top ↑
                </button>
              </div>
            </>
          ) : null}
        </>
      )}

      <Dialog
        open={batchDeleteOpen}
        onClose={() => {
          if (batchBusy !== "delete") setBatchDeleteOpen(false);
        }}
        title={`Delete ${selectedItems.length} selected clip${selectedItems.length === 1 ? "" : "s"}?`}
        size="sm"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={batchBusy === "delete"}
              onClick={() => setBatchDeleteOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="danger" size="sm" onClick={() => void handleBatchDelete()}>
              Delete {selectedItems.length}
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          Batch deletion removes the selected clips immediately. Unlike single-clip delete, batch delete has no undo.
        </p>
      </Dialog>

      <Dialog
        open={cleanupConfirmOpen}
        onClose={() => {
          if (!cleaningUp) setCleanupConfirmOpen(false);
        }}
        title="Clean up clips now?"
        size="sm"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={cleaningUp}
              onClick={() => setCleanupConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" loading={cleaningUp} onClick={handleCleanupNow}>
              Clean up now
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          Cleanup applies the retention and quota rules from Settings. Unstarred text clips past
          retention and older clips over quota are moved to the trash; Favorites and Notes are kept.
        </p>
      </Dialog>

      {cleanerOpen ? <ClipCleanerOverlay onClose={() => setCleanerOpen(false)} /> : null}
      {openDetailPath && !cleanerOpen ? (
        <ClipDetailModal
          key={openDetailPath}
          path={openDetailPath}
          onClose={() => setOpenDetailPath(null)}
        />
      ) : null}
    </section>
  );
}
