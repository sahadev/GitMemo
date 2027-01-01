import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Button,
  ChevronRightIcon,
  IconButton,
  Kbd,
  SearchIcon,
  Spinner,
  XIcon,
  cx,
} from "../ui";
import {
  useContentDetail,
  useDebouncedValue,
  useModalA11y,
  usePage,
  type SearchItem,
  usePendingOpenPath,
} from "../../hooks";
import {
  buildRescueSuggestions,
  chipFor,
  formatDateLabel,
  itemTitle,
  pageForItem,
} from "./overlayUtils";
import { useOverlaySearch } from "./useOverlaySearch";
import { t } from "../../i18n";

function renderSnippet(text: string): ReactNode {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map((part, index) => {
    if (!part) return null;
    const bold = /^\*\*([^*\n]+)\*\*$/.exec(part);
    if (bold) return <mark key={index}>{bold[1]}</mark>;
    return <span key={index}>{part}</span>;
  });
}

export default function QuickSearchOverlay({ onClose }: { onClose: () => void }) {
  const [input, setInput] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const activeOptionRef = useRef<HTMLButtonElement | null>(null);

  const trimmed = input.trim();
  const debounced = useDebouncedValue(trimmed, 180);
  const { items, total, pending, error, retry, restorePrevious } = useOverlaySearch(debounced, "all");
  const { openContent } = useContentDetail();
  const { setPage } = usePage();
  const { setPendingOpenPath } = usePendingOpenPath();

  const close = () => {
    restorePrevious();
    onClose();
  };

  useModalA11y(cardRef, close);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmed]);

  useEffect(() => {
    setActiveIndex((index) => (items.length === 0 ? 0 : Math.min(index, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    activeOptionRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function selectItem(item: SearchItem) {
    restorePrevious();
    onClose();
    setPendingOpenPath(item.path);
    setPage(pageForItem(item));
    void openContent(item.path);
  }

  function goToPage(page: Parameters<typeof setPage>[0]) {
    restorePrevious();
    onClose();
    setPage(page);
  }

  const showPending = pending || (debounced !== trimmed && items.length === 0 && !error);
  const rescues = trimmed ? buildRescueSuggestions(trimmed) : [];

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (showPending || error || debounced !== trimmed) {
      if (event.key === "Enter") event.preventDefault();
      return;
    }
    if (event.key === "ArrowDown") {
      if (items.length === 0) return;
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      if (items.length === 0) return;
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[activeIndex];
      if (item) selectItem(item);
    }
  }

  function applySuggestion(value: string) {
    setInput(value);
    inputRef.current?.focus();
  }

  let body: ReactNode;
  if (showPending) {
    body = (
      <div className="search-overlay-status" role="status" aria-live="polite">
        <Spinner />
        <span>{t("Searching the library…")}</span>
      </div>
    );
  } else if (error) {
    body = (
      <div className="ui-empty ui-empty--compact">
        <div className="ui-empty__icon">
          <SearchIcon className="ico" />
        </div>
        <h3 className="ui-empty__title">{t("Search failed")}</h3>
        <p className="ui-empty__desc">{error}</p>
        <div className="ui-empty__action">
          <Button variant="soft" size="sm" onClick={retry}>
            {t("Retry")}
          </Button>
        </div>
      </div>
    );
  } else if (items.length === 0) {
    if (!trimmed) {
      body = (
        <div className="ui-empty ui-empty--compact">
          <div className="ui-empty__icon">
            <SearchIcon className="ico" />
          </div>
          <h3 className="ui-empty__title">{t("Search the whole library")}</h3>
          <p className="ui-empty__desc">
            {t("No content yet. Create a note or import files, then search across everything here.")}
          </p>
          <div className="ui-empty__action search-overlay-empty-actions">
            <Button variant="soft" size="sm" onClick={() => goToPage("notes")}>
              {t("Notes")}
            </Button>
            <Button variant="soft" size="sm" onClick={() => goToPage("imports")}>
              {t("Imports")}
            </Button>
          </div>
        </div>
      );
    } else {
      body = (
        <div className="ui-empty ui-empty--compact">
          <div className="ui-empty__icon">
            <SearchIcon className="ico" />
          </div>
          <h3 className="ui-empty__title">{t("Nothing matches “")}{trimmed}”</h3>
          <p className="ui-empty__desc">
            {t("Try a different keyword or one of these rescue terms, or open the full Search page.")}
          </p>
          {rescues.length > 0 ? (
            <div className="rescue-row search-rescue-row">
              <span>{t("Try:")}</span>
              {rescues.map((rescue) => (
                <button key={rescue} type="button" onClick={() => applySuggestion(rescue)}>
                  {rescue}
                </button>
              ))}
            </div>
          ) : null}
          <div className="ui-empty__action">
            <Button variant="soft" size="sm" onClick={() => goToPage("search")}>
              {t("Open full Search")}
            </Button>
          </div>
        </div>
      );
    }
  } else {
    body = (
      <>
        <div className="search-group-label">
          {trimmed
            ? t("Results · {0}", typeof total === "number" && total > items.length ? t("{0} of {1}", items.length, total) : items.length)
            : t("Recent & all content")}
        </div>
        {items.map((item, index) => {
          const chip = chipFor(item);
          const title = itemTitle(item);
          const snippet = item.snippet.replace(/\s+/g, " ").trim();
          const dateLabel = formatDateLabel(item.modifiedAt || item.date, item.modifiedTs);
          return (
            <button
              key={item.path}
              ref={index === activeIndex ? activeOptionRef : undefined}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              className={cx("search-result", index === activeIndex && "active", !item.exists && "is-missing")}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => selectItem(item)}
              title={title}
            >
              <span className={cx("chip", chip.className)}>{chip.label}</span>
              <span className="search-result-copy">
                <strong>{title}</strong>
                <span className="search-result-snippet">
                  {snippet ? renderSnippet(snippet) : item.source || chip.label}
                </span>
                <span className="search-result-meta">
                  {!item.exists ? t("Missing · ") : ""}
                  {item.path}
                  {dateLabel ? ` · ${dateLabel}` : ""}
                </span>
              </span>
              <ChevronRightIcon className="ico" />
            </button>
          );
        })}
      </>
    );
  }

  return createPortal(
    <div
      id="search-overlay"
      className="search-overlay gm-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        ref={cardRef}
        className="search-card"
        role="dialog"
        aria-modal="true"
        aria-label={t("Quick search")}
        tabIndex={-1}
      >
        <div className="search-input-row">
          <SearchIcon className="ico" />
          <input
            ref={inputRef}
            type="text"
            value={input}
            placeholder={t("Search the whole library…")}
            autoComplete="off"
            spellCheck={false}
            aria-label={t("Search the whole library")}
            onChange={(event) => {
              setInput(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
          />
          <Kbd>{t("ESC")}</Kbd>
          <IconButton
            label={t("Close search")}
            size="sm"
            className="search-overlay-close"
            onClick={close}
          >
            <XIcon className="ico" />
          </IconButton>
        </div>
        <div
          className="search-results"
          role="listbox"
          aria-label={t("Search results")}
          aria-busy={showPending}
        >
          {!showPending && items.length > 0 && debounced !== trimmed ? (
            <div className="search-overlay-status search-overlay-status--inline" role="status">
              <Spinner />
              <span>{t("Searching…")}</span>
            </div>
          ) : null}
          {body}
        </div>
      </div>
    </div>,
    document.body,
  );
}
