import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { Trash2, Copy, Check } from "lucide-react";
import MarkdownView from "../components/MarkdownView";
import { FileDetailToolbar } from "../components/FileDetailToolbar";
import { FileMoreActionsMenu } from "../components/FileMoreActionsMenu";
import { FavoriteButton } from "../components/FavoriteButton";
import { AppIcon } from "../components/base/AppIcon";
import { shouldActivateMobileEditorChrome } from "../components/domain/app/appChromeLogic";
import { FileEditorSurface } from "../components/domain/files/FileEditorSurface";
import type { EditorHandle } from "../components/domain/editor/editorTypes";
import { FileWorkspace } from "../components/domain/files/FileWorkspace";
import { getDocumentTitle } from "../components/domain/files/fileWorkspaceLogic";
import { SearchInput } from "../components/domain/search/SearchInput";
import { SearchResults } from "../components/domain/search/SearchResults";
import { getSearchRescueSuggestions } from "../components/domain/search/searchRescueLogic";
import {
  canDeleteSearchSource,
  canEditSearchSource,
  canOpenSearchPath,
  filterSearchResultsForPlatform,
  getAdjacentSearchResultPath,
  getRetainedSearchResultPath,
  getSearchDeletedToastKey,
  getSearchDeleteConfirmKey,
  getSearchLayoutMode,
  getSearchResultLimit,
  getSearchSourceTypeFromPath,
  isClipSearchSource,
  isPlanSearchSource,
  shouldCopySelectedSearchClip,
  shouldWriteSearchEditAsMarkdownBody,
  type SearchResultItem,
} from "../components/domain/search/searchLogic";
import { PageFrame } from "../components/layout/PageFrame";
import { DetailPane, ListPane } from "../components/layout/Pane";
import { useI18n } from "../hooks/useI18n";
import { useToast } from "../hooks/useToast";
import { useAppStore } from "../hooks/useAppStore";
import { usePlatformFlags } from "../hooks/usePlatform";
import { useMobileDetailBackHandler } from "../hooks/useMobileDetailBackHandler";
import { useFileDetailState } from "../hooks/useFileDetailState";
import { useFileEditorState } from "../hooks/useFileEditorState";
import { useMobileEditorChrome } from "../hooks/useMobileEditorChrome";
import { useTimedCopy } from "../hooks/useTimedCopy";
import { useListKeyboardNavigation } from "../hooks/useListNavigation";
import {formatShortcut, withDefaultShortcuts} from "../utils/shortcuts";
import { writeTextWithClipboardWatchPaused } from "../utils/clipboard";
import { replaceMarkdownBody, stripMarkdownFrontmatter } from "../utils/markdown";

const SEARCH_STATE_KEY = "gitmemo-search-state";
const SEARCH_REVIEW_MIN_SINGLE_ROW_DETAIL_WIDTH = 360;

export default function SearchPage({
  active = true,
  focusTrigger,
  entryTrigger,
  openFilePath,
  onFileOpened,
  onNavigate,
  registerMobileBackHandler,
}: {
  active?: boolean;
  focusTrigger?: number;
  entryTrigger?: number;
  openFilePath?: string | null;
  onFileOpened?: () => void;
  onNavigate?: (page: "clipboard" | "notes" | "ai-records") => void;
  registerMobileBackHandler?: (handler: (() => boolean) | null) => void;
}) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const { isMobile, isDesktop } = usePlatformFlags();
  const settings = useAppStore((s) => s.settings);
  const clipboardWatching = useAppStore((s) => s.clipboardStatus?.watching ?? false);
  const refreshClipboardStatus = useAppStore((s) => s.refreshClipboardStatus);
  const shortcuts = useMemo(() => withDefaultShortcuts(settings?.shortcuts), [settings?.shortcuts]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<EditorHandle | null>(null);
  const resetEditorRef = useRef<(() => void) | null>(null);
  const imeComposingRef = useRef(false);
  const searchRequestRef = useRef(0);
  const selectedFileRef = useRef<string | null>(null);
  const navigationFileRef = useRef<string | null>(null);
  const { copied: copiedClip, markCopied: markCopiedClip, clearCopied: clearCopiedClip } = useTimedCopy<boolean>();
  const {
    selectedFile,
    rawFileContent,
    fileContent,
    setRawFileContent,
    setFileContent,
    openFile,
    clearDetail,
  } = useFileDetailState({
    canOpen: (path) => canOpenSearchPath(isDesktop, path),
    deriveContent: (content, path) => isClipSearchSource(getSearchSourceTypeFromPath(path)) ? stripMarkdownFrontmatter(content) : content,
    onOpened: ({ path }) => {
      navigationFileRef.current = path;
      resetEditorRef.current?.();
      clearCopiedClip();
    },
    onClosed: () => {
      navigationFileRef.current = null;
      resetEditorRef.current?.();
      clearCopiedClip();
    },
    onOpenError: (error) => {
      navigationFileRef.current = selectedFileRef.current;
      console.error(error);
    },
  });
  selectedFileRef.current = selectedFile;
  const {
    editing,
    editContent,
    splitPreview,
    setEditContent,
    startEdit,
    cancelEdit,
    resetEditor,
    toggleSplitPreview,
  } = useFileEditorState({
    sourceContent: fileContent,
    mobile: isMobile,
    focusRef: editRef,
    clearContentOnCancel: true,
  });
  useMobileEditorChrome({ active: shouldActivateMobileEditorChrome({ pageActive: active, editing }), id: "search" });
  resetEditorRef.current = resetEditor;

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SEARCH_STATE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        query?: string;
        results?: SearchResultItem[];
        searched?: boolean;
        selectedFile?: string | null;
      };
      const restoredResults = filterSearchResultsForPlatform(isDesktop, saved.results || []);
      const restoredSelection = getRetainedSearchResultPath(restoredResults, saved.selectedFile ?? null);
      setQuery(saved.query || "");
      setResults(restoredResults);
      setSearched(Boolean(saved.searched));
      if (isDesktop && restoredSelection) {
        void openFile(restoredSelection);
      }
    } catch {
      // Ignore invalid cached state.
    }
  }, [isDesktop]);

  useEffect(() => {
    if (focusTrigger && inputRef.current) inputRef.current.focus();
  }, [focusTrigger]);

  useEffect(() => {
    if (openFilePath && canOpenSearchPath(isDesktop, openFilePath)) {
      void openFile(openFilePath);
      onFileOpened?.();
    }
  }, [isDesktop, onFileOpened, openFile, openFilePath]);

  useEffect(() => {
    sessionStorage.setItem(SEARCH_STATE_KEY, JSON.stringify({
      query,
      results,
      searched,
      selectedFile: isDesktop ? selectedFile : null,
    }));
  }, [isDesktop, query, results, searched, selectedFile]);

  const closeDetail = useCallback(() => {
    clearDetail();
    if (!isMobile) {
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [clearDetail, isMobile]);

  const handleSearch = async (rawQuery?: string) => {
    const searchQuery = (rawQuery ?? query).trim();
    if (!searchQuery) return;
    const requestId = searchRequestRef.current + 1;
    searchRequestRef.current = requestId;
    setLoading(true);
    setSearched(true);
    try {
      const res = await invoke<SearchResultItem[]>("search_all", {
        query: searchQuery,
        typeFilter: null,
        limit: getSearchResultLimit(isMobile),
      });
      if (searchRequestRef.current !== requestId) return;
      const nextResults = filterSearchResultsForPlatform(isDesktop, res);
      setResults(nextResults);
      setSearchError(null);
      const currentReviewPath = navigationFileRef.current ?? selectedFileRef.current;
      if (currentReviewPath && !getRetainedSearchResultPath(nextResults, currentReviewPath)) {
        closeDetail();
      }
    } catch (e) {
      if (searchRequestRef.current !== requestId) return;
      console.error(e);
      // 搜索失败不替换结果区：保留关键词与搜索框，让用户能「改个词」或「再搜一次」。
      setResults([]);
      setSearchError(e instanceof Error ? e.message : String(e));
      closeDetail();
    } finally {
      if (searchRequestRef.current === requestId) setLoading(false);
    }
  };

  const clearSearch = useCallback(() => {
    setQuery("");
    setResults([]);
    setSearched(false);
    setSearchError(null);
    closeDetail();
    inputRef.current?.focus();
  }, [closeDetail]);

  const rescueSuggestions = useMemo(
    () => (searched && !loading && !searchError && results.length === 0 ? getSearchRescueSuggestions(query) : []),
    [loading, query, results.length, searchError, searched],
  );

  const openSearchResult = useCallback((path: string) => {
    navigationFileRef.current = path;
    void openFile(path);
  }, [openFile]);

  const navigateSearchResults = useCallback((direction: "previous" | "next") => {
    const nextPath = getAdjacentSearchResultPath(results, navigationFileRef.current, direction);
    if (nextPath) openSearchResult(nextPath);
  }, [openSearchResult, results]);
  const navPrev = useCallback(() => navigateSearchResults("previous"), [navigateSearchResults]);
  const navNext = useCallback(() => navigateSearchResults("next"), [navigateSearchResults]);

  useListKeyboardNavigation({
    active,
    disabled: isMobile || editing || loading,
    navPrev,
    navNext,
    allowFromEditable: (event) => (
      event.target === inputRef.current
      && !imeComposingRef.current
      && !event.metaKey
      && !event.ctrlKey
      && !event.altKey
      && !event.shiftKey
    ),
  });

  const handleSaveEdit = useCallback(async () => {
    if (!selectedFile) return;
    const selectedSourceType = getSearchSourceTypeFromPath(selectedFile);
    try {
      const nextContent = shouldWriteSearchEditAsMarkdownBody(selectedSourceType)
        ? replaceMarkdownBody(rawFileContent, editContent)
        : editContent;
      await invoke("update_note", { filePath: selectedFile, content: nextContent });
      setFileContent(editContent);
      setRawFileContent(nextContent);
      showToast(t("notes.save"));
    } catch (e) {
      showToast(`Error: ${e}`, true);
    }
  }, [rawFileContent, selectedFile, editContent, showToast, t]);

  const handleDelete = useCallback(async () => {
    if (!selectedFile) return;
    const sourceType = getSearchSourceTypeFromPath(selectedFile);
    const confirmKey = getSearchDeleteConfirmKey(sourceType);
    const confirmed = await ask(t(confirmKey), { title: t("common.confirm"), kind: "warning" });
    if (!confirmed) return;
    try {
      if (isClipSearchSource(sourceType)) {
        await invoke("delete_clip", { filePath: selectedFile });
      } else if (isPlanSearchSource(sourceType)) {
        const deleteSource = await ask(t("plans.deleteSourceConfirm"), {
          title: t("plans.deleteSource"),
          kind: "warning",
        });
        await invoke("delete_plan", { filePath: selectedFile, deleteSource });
      } else {
        await invoke("delete_note", { filePath: selectedFile });
      }
      setResults((prev) => prev.filter((r) => r.file_path !== selectedFile));
      clearDetail();
      showToast(t(getSearchDeletedToastKey(sourceType)));
    } catch (e) {
      showToast(`Error: ${e}`, true);
    }
  }, [clearDetail, selectedFile, showToast, t]);

  const selectedIsClip = shouldCopySelectedSearchClip(selectedFile);
  const selectedSourceType = selectedFile ? getSearchSourceTypeFromPath(selectedFile) : "unknown";
  const selectedCanEdit = selectedFile ? canEditSearchSource(isDesktop, selectedSourceType) : false;
  const selectedCanDelete = selectedFile ? canDeleteSearchSource(isDesktop, selectedSourceType) : false;
  const selectedSearchResult = results.find((result) => result.file_path === selectedFile) ?? null;
  const selectedFileTitle = getDocumentTitle(
    selectedSearchResult
      ? { title: selectedSearchResult.title, file_path: selectedSearchResult.file_path }
      : selectedFile,
  );

  const copySelectedClip = useCallback(async () => {
    if (!shouldCopySelectedSearchClip(selectedFile)) return;
    try {
      await writeTextWithClipboardWatchPaused(
        stripMarkdownFrontmatter(rawFileContent || fileContent),
        clipboardWatching,
        () => void refreshClipboardStatus(),
      );
      markCopiedClip(true);
    } catch (e) {
      showToast(`Copy failed: ${e}`, true);
    }
  }, [clipboardWatching, fileContent, markCopiedClip, rawFileContent, refreshClipboardStatus, selectedFile, showToast]);

  useEffect(() => {
    if (!isMobile || !entryTrigger) return;
    closeDetail();
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [closeDetail, entryTrigger, isMobile]);

  // Esc 的两级行为：有详情时先退回列表；没有详情时清空关键词。
  // 注册在捕获阶段，避免被正文区的 Esc 处理吃掉。
  useEffect(() => {
    if (!active || isMobile || editing) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (selectedFile) {
        event.preventDefault();
        closeDetail();
        return;
      }
      if (query !== "") {
        event.preventDefault();
        setQuery("");
        // Esc 的语义是「重新开始搜」，所以焦点要回到搜索框，否则下一次输入落到 body
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [active, closeDetail, editing, isMobile, query, selectedFile]);

  useMobileDetailBackHandler({
    isMobile,
    registerMobileBackHandler,
    hasDetail: !!selectedFile,
    closeDetail,
    editing,
    cancelEdit,
  });

  const layoutMode = getSearchLayoutMode(isMobile, results, selectedFile);
  const emptyDescription = isMobile
    ? t("search.mobileEmptyHint")
    : t("search.emptyHint", formatShortcut(shortcuts.global_search));
  const searchInput = (
    <SearchInput
      value={query}
      onChange={setQuery}
      inputRef={inputRef}
      mobile={isMobile}
      placeholder={isMobile ? t("search.mobilePlaceholder") : t("search.placeholder", formatShortcut(shortcuts.app_search))}
      onCompositionStart={() => { imeComposingRef.current = true; }}
      onCompositionEnd={() => { imeComposingRef.current = false; }}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        const nativeEvent = event.nativeEvent;
        if (imeComposingRef.current || nativeEvent.isComposing) return;
        if ("keyCode" in nativeEvent && (nativeEvent as KeyboardEvent).keyCode === 229) return;
        void handleSearch();
      }}
    />
  );
  const renderSearchResults = (compact: boolean) => (
    <SearchResults
      active={active}
      compact={compact}
      emptyDescription={emptyDescription}
      loading={loading}
      error={searchError}
      mobile={isMobile}
      query={query}
      results={results}
      searched={searched}
      selectedFile={selectedFile}
      onOpen={openSearchResult}
      onRetry={() => void handleSearch()}
      suggestions={rescueSuggestions}
      onSuggestion={(nextQuery) => {
        setQuery(nextQuery);
        void handleSearch(nextQuery);
      }}
      onClearQuery={clearSearch}
      onOpenSource={onNavigate}
    />
  );
  const detail = selectedFile ? (
    <DetailPane>
      <FileDetailToolbar
        title={selectedFileTitle}
        titleText={selectedFile}
        active={active}
        onBack={closeDetail}
        onRefresh={() => void openFile(selectedFile)}
        editing={editing}
        onEdit={selectedCanEdit ? startEdit : undefined}
        onSave={selectedCanEdit ? () => void handleSaveEdit() : undefined}
        onCancel={selectedCanEdit ? cancelEdit : undefined}
        editTitle={t("notes.edit")}
        saveTitle={t("notes.save")}
        density={layoutMode === "split" ? "compact" : "default"}
        splitPreview={splitPreview}
        onToggleSplitPreview={selectedCanEdit ? toggleSplitPreview : undefined}
        metadata={(
          <FavoriteButton
            relPath={selectedFile}
            active={active}
            title={selectedFileTitle}
            sourceType={getSearchSourceTypeFromPath(selectedFile)}
          />
        )}
        actionsAfterEdit={[
          {
            key: "delete",
            title: t("common.delete"),
            icon: <AppIcon icon={Trash2} size={isMobile ? "sm" : "xs"} />,
            onClick: () => void handleDelete(),
            tone: "danger",
            hidden: editing || !selectedCanDelete,
          },
          {
            key: "copy",
            title: t("clipboard.copy"),
            icon: copiedClip
              ? <AppIcon icon={Check} size={isMobile ? "sm" : "xs"} />
              : <AppIcon icon={Copy} size={isMobile ? "sm" : "xs"} />,
            onClick: () => void copySelectedClip(),
            tone: copiedClip ? "success" : "default",
            hidden: editing || !selectedIsClip,
          },
        ]}
        more={!editing ? (
          <FileMoreActionsMenu
            relPath={selectedFile}
            active={active}
            exportContent={fileContent}
            exportTitle={selectedFileTitle}
          />
        ) : null}
      />
      <FileEditorSurface
        ref={editRef}
        editing={editing}
        value={editContent}
        onChange={setEditContent}
        onSave={handleSaveEdit}
        onCancel={cancelEdit}
        filePath={selectedFile}
        mobile={isMobile}
        splitPreview={splitPreview}
        supportsSplitPreview={selectedCanEdit}
        mobileBottomPadding={isMobile}
        selectable
      >
        <MarkdownView content={fileContent} filePath={selectedFile} />
      </FileEditorSurface>
    </DetailPane>
  ) : null;

  if (layoutMode === "split") {
    return (
      <FileWorkspace
        panelKey="search"
        showList
        showDetail
        narrowDetailThreshold={SEARCH_REVIEW_MIN_SINGLE_ROW_DETAIL_WIDTH}
        left={(
          <ListPane className="gm-search-list-pane">
            {searchInput}
            {renderSearchResults(true)}
          </ListPane>
        )}
        right={detail}
      />
    );
  }

  if (layoutMode === "detail") {
    return <PageFrame column>{detail}</PageFrame>;
  }

  return (
    <PageFrame column>
      {searchInput}
      {renderSearchResults(false)}
    </PageFrame>
  );
}
