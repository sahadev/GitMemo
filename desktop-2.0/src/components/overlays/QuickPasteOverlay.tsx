import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Kbd, Spinner, cx } from "../ui";
import {
  useContentDetail,
  useDebouncedValue,
  useGitSync,
  useModalA11y,
  usePage,
  usePlatformFlags,
  useToast,
  type PageId,
  type SearchItem,
  useClipboard,
  usePendingOpenPath,
} from "../../hooks";
import {
  chipFor,
  errorMessage,
  formatDateLabel,
  itemTitle,
  pageForItem,
} from "./overlayUtils";
import { useOverlaySearch } from "./useOverlaySearch";
import { t } from "../../i18n";

type PasteMode = "search" | "command" | "file";

type CommandId = "sync" | "search" | "clipboard" | "settings";

interface CommandDef {
  id: CommandId;
  title: string;
  subtitle: string;
  page?: PageId;
  pageLabel?: string;
}

const COMMANDS: CommandDef[] = [
  { id: "sync", title: "sync", subtitle: t("Sync GitMemo to Git") },
  { id: "search", title: "search", subtitle: t("Open main search page"), page: "search", pageLabel: t("Search") },
  { id: "clipboard", title: "clipboard", subtitle: t("Open clips page"), page: "clips", pageLabel: t("Clips") },
  { id: "settings", title: "settings", subtitle: t("Open settings page"), page: "settings", pageLabel: t("Settings") },
];

interface CommandRow {
  key: string;
  kind: "command";
  command: CommandDef;
}

interface ResultRow {
  key: string;
  kind: "result";
  item: SearchItem;
  resultMode: "search" | "file";
}

type PasteRow = CommandRow | ResultRow;

const SEARCH_RESULT_LIMIT = 10;
const FILE_RESULT_LIMIT = 10;

function modeOf(raw: string): PasteMode {
  if (raw.startsWith(">")) return "command";
  if (raw.startsWith("@")) return "file";
  return "search";
}

function valueOf(raw: string, mode: PasteMode): string {
  return mode === "search" ? raw.trim() : raw.slice(1).trim();
}

function placeholderFor(mode: PasteMode): string {
  if (mode === "command") return t("Type a command: sync, search, clipboard, settings");
  if (mode === "file") return t("Jump to a file by name or path…");
  return t("Search…  type > for commands, @ for files");
}

function buildPasteRescues(rawInput: string, mode: PasteMode): string[] {
  const value = valueOf(rawInput, mode);
  if (!value) return [];
  const cleaned = value
    .replace(/["'“”‘’「」『』【】《》()（）\[\]{}<>，,。.、；;：:！!？?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const prefix = mode === "command" ? ">" : mode === "file" ? "@" : "";
  const out: string[] = [];
  if (cleaned && cleaned !== value) out.push(cleaned);
  const tokens = cleaned.split(" ").filter(Boolean);
  if (tokens.length > 1) {
    const longest = [...tokens].sort((a, b) => b.length - a.length)[0];
    if (longest && longest !== value) out.push(longest);
  }
  if (value.length > 4) out.push(value.slice(0, Math.max(2, Math.ceil(value.length / 2))));
  return [...new Set(out)].filter(Boolean).slice(0, 3).map((entry) => prefix + entry);
}

export interface QuickPasteOverlayProps {
  onClose: () => void;
  /** Render the panel directly instead of as a modal overlay portal (standalone window). */
  standalone?: boolean;
  /** Override result handling (standalone window forwards the choice to the main window). */
  onOpenResult?: (item: SearchItem) => void;
  /** Override command navigation (standalone window forwards the page to the main window). */
  onNavigatePage?: (page: PageId) => void;
}

export default function QuickPasteOverlay({
  onClose,
  standalone = false,
  onOpenResult,
  onNavigatePage,
}: QuickPasteOverlayProps) {
  const [raw, setRaw] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const activeOptionRef = useRef<HTMLButtonElement | null>(null);

  const { setPage } = usePage();
  const { setPendingOpenPath } = usePendingOpenPath();
  const { openContent } = useContentDetail();
  const { showToast } = useToast();
  const { copyContentToClipboard } = useClipboard();
  const { syncNow, syncing } = useGitSync();
  const platform = usePlatformFlags();

  const mode = modeOf(raw);
  const value = valueOf(raw, mode);
  const debouncedValue = useDebouncedValue(mode === "command" ? "" : value, 180);

  const requestQuery: string | null =
    mode === "command" ? null : debouncedValue;

  const { items, pending, error, retry, restorePrevious } = useOverlaySearch(requestQuery, "all");

  const close = () => {
    restorePrevious();
    onClose();
  };

  useModalA11y(cardRef, close);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const lowerValue = value.toLowerCase();
  const isDebouncing = mode === "search" && debouncedValue !== value;
  const showPending = mode !== "command" && (pending || isDebouncing);

  let rows: PasteRow[];
  if (mode === "command") {
    rows = COMMANDS.filter(
      (command) => !lowerValue || `${command.title} ${command.subtitle}`.toLowerCase().includes(lowerValue),
    ).map((command) => ({ key: `command:${command.id}`, kind: "command", command }));
  } else if (mode === "file") {
    rows = items.slice(0, FILE_RESULT_LIMIT).map((item) => ({
      key: `file:${item.path}`,
      kind: "result",
      item,
      resultMode: "file",
    }));
  } else {
    rows = items.slice(0, SEARCH_RESULT_LIMIT).map((item) => ({
      key: `search:${item.path}`,
      kind: "result",
      item,
      resultMode: "search",
    }));
  }

  useEffect(() => {
    setSelectedIndex((index) => (rows.length === 0 ? 0 : Math.min(index, rows.length - 1)));
  }, [rows.length]);

  useEffect(() => {
    activeOptionRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  function openResult(item: SearchItem, resultMode: "search" | "file") {
    restorePrevious();
    if (resultMode === "search") {
      void copyContentToClipboard(item.path)
        .then(() => {
          showToast(t("Copied to clipboard"), { tone: "success" });
          onClose();
        })
        .catch((cause: unknown) => {
          showToast(t("Copy failed: {0}", cause instanceof Error ? cause.message : String(cause)), { tone: "error" });
        });
      return;
    }
    if (onOpenResult) {
      onOpenResult(item);
      return;
    }
    onClose();
    setPendingOpenPath(item.path);
    setPage(pageForItem(item));
    void openContent(item.path);
  }

  function runCommand(command: CommandDef) {
    restorePrevious();
    if (command.id === "sync") {
      onClose();
      if (syncing) {
        showToast(t("Sync already in progress"), { tone: "error" });
        return;
      }
      showToast(t("Syncing to Git…"));
      void syncNow()
        .then((result) => {
          if (result.ok) {
            showToast(result.message || t("Sync complete"), { tone: "success" });
          } else {
            showToast(`Sync failed${result.message ? `: ${result.message}` : ""}`, { tone: "error" });
          }
        })
        .catch((cause: unknown) => {
          showToast(t("Sync failed: {0}", errorMessage(cause)), { tone: "error" });
        });
      return;
    }
    if (command.page) {
      if (onNavigatePage) {
        onNavigatePage(command.page);
        return;
      }
      onClose();
      setPage(command.page);
      showToast(t("Opened {0} page", command.pageLabel ?? command.title));
      return;
    }
    onClose();
  }

  function executeRow(row: PasteRow | undefined) {
    if (!row) return;
    if (row.kind === "command") runCommand(row.command);
    else openResult(row.item, row.resultMode);
  }

  function applyRescue(rescue: string) {
    setRaw(rescue);
    setSelectedIndex(0);
    inputRef.current?.focus();
  }

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (showPending || error) {
      if (event.key === "Enter") event.preventDefault();
      return;
    }
    if (event.key === "ArrowDown") {
      if (rows.length === 0) return;
      event.preventDefault();
      setSelectedIndex((index) => (index + 1) % rows.length);
    } else if (event.key === "ArrowUp") {
      if (rows.length === 0) return;
      event.preventDefault();
      setSelectedIndex((index) => (index - 1 + rows.length) % rows.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      executeRow(rows[selectedIndex]);
    }
  }

  const rescues = buildPasteRescues(raw, mode);

  let listBody: ReactNode;
  if (mode === "command") {
    if (rows.length > 0) {
      listBody = rows.map((row, index) => {
        if (row.kind !== "command") return null;
        const active = index === selectedIndex;
        return (
          <button
            key={row.key}
            ref={active ? activeOptionRef : undefined}
            type="button"
            role="option"
            aria-selected={active}
            className={cx("qp-item", active && "active")}
            onMouseEnter={() => setSelectedIndex(index)}
            onClick={() => executeRow(row)}
          >
            <span className="chip chip-muted">{t("CMD")}</span>
            <span className="qp-item-copy">
              <strong>&gt;{row.command.title}</strong>
              <span>{row.command.subtitle}</span>
            </span>
            {active ? <Kbd>↵</Kbd> : null}
          </button>
        );
      });
    } else {
      listBody = (
        <div className="qp-empty">
          <div>
            {t("No commands for")} <strong>{raw}</strong>
          </div>
          {rescues.length > 0 ? (
            <div className="qp-rescue">
              {t("Try one of these:")}
              {rescues.map((rescue) => (
                <button key={rescue} type="button" onClick={() => applyRescue(rescue)}>
                  {rescue}
                </button>
              ))}
            </div>
          ) : (
            <div>{t("Try sync, search, clipboard, or settings.")}</div>
          )}
        </div>
      );
    }
  } else if (showPending) {
    listBody = (
      <div className="qp-empty" role="status" aria-live="polite">
        <Spinner />
        <span>{mode === "file" ? t("Loading files…") : t("Searching…")}</span>
      </div>
    );
  } else if (error) {
    listBody = (
      <div className="qp-empty">
        <div className="qp-error">{error}</div>
        <div>
          <Button variant="soft" size="sm" onClick={retry}>
            {t("Retry")}
          </Button>
        </div>
      </div>
    );
  } else if (rows.length === 0) {
    const noValue = value.length === 0;
    listBody = (
      <div className="qp-empty">
        {noValue ? (
          <div>
            {mode === "file"
              ? t("No files to jump to yet. Your library is empty.")
              : t("No content yet. Create a note or import files, then search across everything here.")}
          </div>
        ) : (
          <>
            <div>
              {t(mode === "file" ? "No files for" : "No results for")} <strong>{raw}</strong>
            </div>
            {rescues.length > 0 ? (
              <div className="qp-rescue">
                {t("Try one of these:")}
                {rescues.map((rescue) => (
                  <button key={rescue} type="button" onClick={() => applyRescue(rescue)}>
                    {rescue}
                  </button>
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
    );
  } else {
    listBody = rows.map((row, index) => {
      if (row.kind !== "result") return null;
      const active = index === selectedIndex;
      const item = row.item;
      const title = itemTitle(item);
      const chip = chipFor(item);
      const snippet = item.snippet.replace(/\s+/g, " ").trim();
      const dateLabel = formatDateLabel(item.modifiedAt || item.date, item.modifiedTs);
      const chipLabel = row.resultMode === "file" ? t("FILE") : chip.label;
      const chipClass = row.resultMode === "file" ? "chip-muted" : chip.className;
      const subtitle =
        row.resultMode === "file"
          ? item.path
          : snippet || item.source || chip.label;
      const meta =
        row.resultMode === "file"
          ? `${chip.label}${dateLabel ? ` · ${dateLabel}` : ""}`
          : `${!item.exists ? t("Missing · ") : ""}${item.path}${dateLabel ? ` · ${dateLabel}` : ""}`;
      return (
        <button
          key={row.key}
          ref={active ? activeOptionRef : undefined}
          type="button"
          role="option"
          aria-selected={active}
          className={cx("qp-item", active && "active", !item.exists && "is-missing")}
          onMouseEnter={() => setSelectedIndex(index)}
          onClick={() => executeRow(row)}
          title={title}
        >
          <span className={cx("chip", chipClass)}>{chipLabel}</span>
          <span className="qp-item-copy">
            <strong>{title}</strong>
            <span>{subtitle}</span>
            <span className="qp-item-meta">{meta}</span>
          </span>
          {active ? <Kbd>↵</Kbd> : null}
        </button>
      );
    });
  }

  const footAction = mode === "command" ? t("run command") : mode === "file" ? t("open file") : t("copy content");
  const shortcutLabel = platform.os === "macos" ? "⌘⇧P" : "Ctrl+Shift+P";

  const card = (
    <div
      ref={cardRef}
      className={cx("qp-card", standalone && "qp-card--standalone")}
      role="dialog"
      aria-modal={standalone ? undefined : "true"}
      aria-label={t("Quick Paste")}
      tabIndex={-1}
    >
      <div className="qp-input-row">
        <span className="qp-mode-badge">{mode.toUpperCase()}</span>
        <input
          ref={inputRef}
          className="qp-input"
          type="text"
          value={raw}
          placeholder={placeholderFor(mode)}
          autoComplete="off"
          spellCheck={false}
          aria-label={t("Quick Paste")}
          onChange={(event) => {
            setRaw(event.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={handleInputKeyDown}
        />
        <Kbd>{t("ESC")}</Kbd>
      </div>
      <div className="qp-list" role="listbox" aria-label={t("Quick Paste results")} aria-busy={showPending}>
        {listBody}
      </div>
      <div className="qp-foot">
        <span>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> {t("navigate")}
        </span>
        <span>
          <Kbd>↵</Kbd> {footAction}
        </span>
        <span className="spacer" />
        <span>{t("Quick Paste ·")} {shortcutLabel}</span>
      </div>
    </div>
  );

  if (standalone) {
    return (
      <div id="quick-paste-overlay" className="qp-standalone">
        {card}
      </div>
    );
  }

  return createPortal(
    <div
      id="quick-paste-overlay"
      className="qp-overlay gm-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      {card}
    </div>,
    document.body,
  );
}
