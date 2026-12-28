import { useEffect, useRef } from "react";
import { Clipboard, FileText, FolderInput, MessageSquare, Search, Settings, StickyNote } from "lucide-react";
import { relativeTime } from "../../../utils/time";
import { useI18n } from "../../../hooks/useI18n";
import { EmptyState } from "../../base/EmptyState";
import type { AppIconTone } from "../../base/AppIcon";
import { ListPaneBody } from "../../layout/Pane";
import { getDocumentTitle } from "../files/fileWorkspaceLogic";
import { SearchResultCard } from "./SearchResultCard";
import type { SearchResultItem } from "./searchLogic";

function sourceVisual(sourceType: string): { icon: typeof MessageSquare; tone: AppIconTone } {
  switch (sourceType) {
    case "conversation":
      return { icon: MessageSquare, tone: "accent" };
    case "clip":
      return { icon: Clipboard, tone: "success" };
    case "plan":
      return { icon: FileText, tone: "warning" };
    case "config":
      return { icon: Settings, tone: "secondary" };
    case "import":
      return { icon: FolderInput, tone: "teal" };
    default:
      return { icon: StickyNote, tone: "success" };
  }
}

interface SearchResultsProps {
  active: boolean;
  compact?: boolean;
  emptyDescription: string;
  loading: boolean;
  error?: string | null;
  mobile: boolean;
  query: string;
  results: SearchResultItem[];
  searched: boolean;
  selectedFile: string | null;
  onOpen: (path: string) => void;
  onRetry?: () => void;
  suggestions?: string[];
  onSuggestion?: (query: string) => void;
  onClearQuery?: () => void;
  onOpenSource?: (page: "clipboard" | "notes" | "ai-records") => void;
}

export function SearchResults({
  active,
  compact = false,
  emptyDescription,
  loading,
  mobile,
  query,
  results,
  searched,
  selectedFile,
  onOpen,
  error,
  onRetry,
  suggestions = [],
  onSuggestion,
  onClearQuery,
  onOpenSource,
}: SearchResultsProps) {
  const { t } = useI18n();
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  useEffect(() => {
    if (!active || !compact || !selectedFile) return;
    const frame = window.requestAnimationFrame(() => {
      const item = itemRefs.current.get(selectedFile);
      const activeElement = document.activeElement;
      const shouldMoveFocus = activeElement === document.body
        || (activeElement instanceof HTMLElement && activeElement.classList.contains("gm-search-result-card"));
      if (shouldMoveFocus) item?.focus({ preventScroll: true });
      item?.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active, compact, selectedFile]);

  const errorBanner = error ? (
    <div className="gm-inst-list-error" role="alert">
      <span className="gm-inst-list-error-text">{t("search.searchFailed", error)}</span>
      {onRetry ? (
        <button type="button" className="gm-toolbar-button" onClick={onRetry}>
          {t("common.retry")}
        </button>
      ) : null}
    </div>
  ) : null;

  const content = loading ? (
    <div aria-hidden="true" aria-label={t("search.searching")}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="gm-search-result-card" data-skeleton="true" />
      ))}
    </div>
  ) : !searched ? (
    <EmptyState
      icon={Search}
      iconSize="empty-lg"
      title={mobile ? t("search.mobileEmptyTitle") : t("search.emptyTitle")}
      description={emptyDescription}
    />
  ) : error ? (
    null
  ) : results.length === 0 ? (
    <EmptyState
      icon={Search}
      iconSize="empty-lg"
      title={t("search.noResults", query)}
      description={t("search.noResultsHint")}
    >
      <div className="gm-search-rescue">
        {suggestions.length > 0 && onSuggestion ? (
          <div className="gm-search-rescue-group">
            <span className="gm-search-rescue-label">{t("search.tryInstead")}</span>
            <div className="gm-search-rescue-chips">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="gm-search-rescue-chip"
                  onClick={() => onSuggestion(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="gm-search-rescue-actions">
          {onClearQuery ? (
            <button type="button" className="gm-toolbar-button" onClick={onClearQuery}>
              {t("search.clearQuery")}
            </button>
          ) : null}
          {onOpenSource ? (
            <>
              <span className="gm-search-rescue-label">{t("search.searchIn")}</span>
              <button type="button" className="gm-toolbar-button" onClick={() => onOpenSource("notes")}>{t("nav.notes")}</button>
              <button type="button" className="gm-toolbar-button" onClick={() => onOpenSource("clipboard")}>{t("nav.clipboard")}</button>
              <button type="button" className="gm-toolbar-button" onClick={() => onOpenSource("ai-records")}>{t("nav.aiRecords")}</button>
            </>
          ) : null}
        </div>
      </div>
    </EmptyState>
  ) : (
    <>
      <p className="gm-search-result-count">{t("search.results", String(results.length))}</p>
      <div className="gm-search-result-stack">
        {results.map((result) => {
          const visual = sourceVisual(result.source_type);
          return (
            <SearchResultCard
              key={result.file_path}
              ref={(element) => {
                if (element) itemRefs.current.set(result.file_path, element);
                else itemRefs.current.delete(result.file_path);
              }}
              icon={visual.icon}
              iconTone={visual.tone}
              title={getDocumentTitle({ title: result.title, file_path: result.file_path })}
              time={relativeTime(result.date, t)}
              snippet={result.snippet}
              active={selectedFile === result.file_path}
              onClick={() => onOpen(result.file_path)}
            />
          );
        })}
      </div>
    </>
  );

  if (compact) {
    return (
      <ListPaneBody className="gm-search-review-results">
        {errorBanner}
        {content}
      </ListPaneBody>
    );
  }

  return (
    <div className="gm-page-scroll gm-search-results" data-mobile={mobile ? "true" : "false"}>
      {errorBanner}
      {content}
    </div>
  );
}
