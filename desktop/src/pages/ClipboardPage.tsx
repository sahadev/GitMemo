import { useState, useEffect, useCallback, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ask } from "@tauri-apps/plugin-dialog";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { Clipboard, Play, Square, Save, Copy, Check, Trash2, RefreshCw, ListChecks, X, FilePlus2, FileText, Image as ImageIcon, Layers, Eraser, CloudUpload, CloudCheck } from "lucide-react";
import MarkdownView from "../components/MarkdownView";
import { Loading } from "../components/Loading";
import { FileMoreActionsMenu } from "../components/FileMoreActionsMenu";
import { FileDetailToolbar } from "../components/FileDetailToolbar";
import { FavoriteButton } from "../components/FavoriteButton";
import { DetailIconButton } from "../components/DetailIconButton";
import { DesktopSplitPane } from "../components/DesktopSplitPane";
import { PaneHeader } from "../components/AppHeaders";
import { useRelativeTimeTick } from "../hooks/useRelativeTimeTick";
import { relativeTime } from "../utils/time";
import { useI18n } from "../hooks/useI18n";
import { useToast } from "../hooks/useToast";
import { usePlatform } from "../hooks/usePlatform";
import { useFileWatcher } from "../hooks/useFileWatcher";
import { ClipboardPrivacyDialog, useClipboardPrivacy } from "../components/ClipboardPrivacyDialog";
import { AppIcon } from "../components/base/AppIcon";
import { EmptyState } from "../components/base/EmptyState";
import { useAppStore, type ClipboardStatus } from "../hooks/useAppStore";
import { useFileDetailState } from "../hooks/useFileDetailState";
import { useFileEditorState } from "../hooks/useFileEditorState";
import { FILE_PAGE_SIZE, type FileEntry, type FilePage } from "../types/files";
import { type GitSyncEvent, type NoteResult } from "../types/notes";
import { useAutoLoadMore } from "../hooks/useAutoLoadMore";
import { useFileListNavigation } from "../hooks/useFileListNavigation";
import { useListKeyboardNavigation } from "../hooks/useListNavigation";
import { useMobileDetailBackHandler } from "../hooks/useMobileDetailBackHandler";
import { useMobileEditorChrome } from "../hooks/useMobileEditorChrome";
import { useTimedCopy } from "../hooks/useTimedCopy";
import {
  ClipboardClipActionButton,
  ClipboardClipContent,
  ClipboardClipItem,
  ClipboardClipMetaRow,
  ClipboardClipMetaSpacer,
  ClipboardClipMetaText,
  ClipboardClipPreviewWrap,
  ClipboardClipText,
  ClipboardDetailPane,
  ClipboardEmptyState,
  ClipboardFilterBar,
  ClipboardFilterButton,
  ClipboardBackToTopButton,
  ClipboardFooterTotal,
  ClipboardListBody,
  ClipboardListLoading,
  ClipboardListPane,
  ClipboardPageFrame,
  ClipboardSelectionAction,
  ClipboardSelectionBar,
  ClipboardSelectionCount,
  ClipboardSelectionToggle,
  ClipboardStatusBadge,
  ClipboardToolbarButton,
} from "../components/domain/clipboard/ClipboardComponents";
import { ClipboardToolbarMenu } from "../components/domain/clipboard/ClipboardToolbarMenu";
import { shouldActivateMobileEditorChrome } from "../components/domain/app/appChromeLogic";
import {
  areClipEntriesEquivalent,
  canStartClipboardWatch,
  getDisplayedClipTotal,
  getEmptyClipsMessageKey,
  getNewClipEntries,
  getSelectedClipDeletionPath,
  mergeRefreshedClipEntries,
  getVisibleClipEntries,
  isCurrentClipLoadScope,
  normalizeClipImageLinks,
  resolveAdjacentClipAfterDelete,
  shouldAutoRefreshClipboardList,
  shouldDisableClipboardSelectionActions,
  shouldIgnoreClipWatcherRefresh as shouldIgnoreClipWatcherRefreshUntil,
  shouldShowClipboardBackToTop,
  shouldShowClipboardPrivacyDialog,
  updateClipTotalAfterDelete,
  type ClipLoadScope,
  type ClipFilter,
} from "../components/domain/clipboard/clipboardLogic";
import { FileEditorSurface } from "../components/domain/files/FileEditorSurface";
import type { EditorHandle } from "../components/domain/editor/editorTypes";
import {
  getDocumentTitle,
  getDocumentTitleForPath,
  getFileWorkspacePaneState,
  isPendingPathForFolder,
} from "../components/domain/files/fileWorkspaceLogic";
import { LoadMoreRow } from "../components/domain/files/LoadMoreRow";
import { ClipImageThumb } from "../components/domain/files/ClipImageThumb";
import ClipCleaner from "../components/domain/clip-cleaner/ClipCleaner";
import { writeTextWithClipboardWatchPaused } from "../utils/clipboard";
import { invokeWithTimeout } from "../utils/invoke";
import { replaceMarkdownBody, stripMarkdownFrontmatter } from "../utils/markdown";
import type { Page } from "../App";

interface ClipboardEvent {
  saved: boolean;
  path: string;
  preview: string;
  timestamp: string;
  sensitive?: boolean;
  redacted?: boolean;
  vault_saved?: boolean;
}

const CLIP_WATCH_FOLDERS = ["clips"];
const CLIP_REFRESH_PAGE_SIZE = 100;
const CLIP_REFRESH_MAX_PRESERVED_ITEMS = 1000;
const CLIP_MAX_LOADED_ITEMS = 1000;

interface ScrollAnchor {
  path: string | null;
  offsetTop: number;
  scrollTop: number;
}

interface LoadSavedClipsOptions {
  reset?: boolean;
  preserveScroll?: boolean;
}

export default function ClipboardPage({
  active = true,
  onFocusSidebar: _onFocusSidebar,
  enterTrigger: _enterTrigger,
  onNavigate,
  registerMobileBackHandler,
}: {
  active?: boolean;
  onFocusSidebar?: () => void;
  enterTrigger?: number;
  onNavigate?: (page: Page) => void;
  registerMobileBackHandler?: (handler: (() => boolean) | null) => void;
} = {}) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const isMobile = usePlatform() === "mobile";
  const {
    clipboardStatus: status,
    settings,
    refreshClipboardStatus,
    pendingOpenPath,
    consumePendingOpenPath,
    setNotesTab,
    setPendingOpenPath,
    collapsedPanels,
    setPanelCollapsed,
  } = useAppStore();
  const [savedClips, setSavedClips] = useState<FileEntry[]>([]);
  const [clipsLoading, setClipsLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [clipTotal, setClipTotal] = useState<number | null>(null);
  const [clipFilter, setClipFilter] = useState<ClipFilter>("all");
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedClipPaths, setSelectedClipPaths] = useState<string[]>([]);
  const [creatingNote, setCreatingNote] = useState(false);
  const { copied: copiedId, markCopied: markCopiedId } = useTimedCopy<string>();
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [cleanerOpen, setCleanerOpen] = useState(false);
  const [syncingImage, setSyncingImage] = useState(false);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const editRef = useRef<EditorHandle | null>(null);
  const resetEditorRef = useRef<(() => void) | null>(null);
  const multiSelectModeRef = useRef(false);
  const detailOpenedFromCrossPageRef = useRef(false);
  const {
    selectedFile,
    rawFileContent,
    fileContent,
    setRawFileContent,
    setFileContent,
    openFile,
    clearDetail,
  } = useFileDetailState({
    canOpen: (_path, { force }) => !multiSelectModeRef.current || force,
    deriveContent: (content) => stripMarkdownFrontmatter(content),
    onOpened: ({ path, fromCrossPage }) => {
      resetEditorRef.current?.();
      detailOpenedFromCrossPageRef.current = isMobile && fromCrossPage;
      window.setTimeout(() => itemRefs.current.get(path)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50);
    },
    onClosed: () => {
      resetEditorRef.current?.();
      detailOpenedFromCrossPageRef.current = false;
    },
  });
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
    focusDelayMs: 50,
    clearContentOnCancel: true,
  });
  useMobileEditorChrome({ active: shouldActivateMobileEditorChrome({ pageActive: active, editing }), id: "clipboard" });
  resetEditorRef.current = resetEditor;
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const savedClipsRef = useRef<FileEntry[]>([]);
  const savedClipsLengthRef = useRef(0);
  const clipFilterRef = useRef<ClipFilter>(clipFilter);
  const loadGenerationRef = useRef(0);
  const loadRequestSequenceRef = useRef(0);
  const latestLoadRequestRef = useRef(0);
  const resetInFlightGenerationRef = useRef<number | null>(null);
  const loadMoreInFlightRequestRef = useRef<number | null>(null);
  const loadSavedClipsRef = useRef<(options?: LoadSavedClipsOptions) => Promise<void>>(async () => {});
  const refreshTimerRef = useRef<number | null>(null);
  const refreshInFlightRef = useRef(false);
  const refreshQueuedRef = useRef(false);
  const deletedClipPathsRef = useRef<Set<string>>(new Set());
  const suppressClipWatcherUntilRef = useRef(0);
  const wasActiveRef = useRef(active);
  const [showPrivacyDialog, setShowPrivacyDialog] = useState(false);
  const privacy = useClipboardPrivacy();

  useEffect(() => {
    const container = listScrollRef.current;
    if (!container) return;

    const updateBackToTopVisibility = () => {
      setShowBackToTop(shouldShowClipboardBackToTop(container.scrollTop, multiSelectModeRef.current));
    };

    updateBackToTopVisibility();
    container.addEventListener("scroll", updateBackToTopVisibility, { passive: true });
    return () => container.removeEventListener("scroll", updateBackToTopVisibility);
  }, []);

  useEffect(() => {
    multiSelectModeRef.current = multiSelectMode;
  }, [multiSelectMode]);

  useEffect(() => {
    savedClipsRef.current = savedClips;
    savedClipsLengthRef.current = savedClips.length;
  }, [savedClips]);

  const captureScrollAnchor = useCallback((): ScrollAnchor | null => {
    const container = listScrollRef.current;
    if (!container) return null;
    const containerTop = container.getBoundingClientRect().top;

    for (const file of savedClipsRef.current) {
      const item = itemRefs.current.get(file.path);
      if (!item) continue;
      const rect = item.getBoundingClientRect();
      if (rect.bottom > containerTop + 1) {
        return {
          path: file.path,
          offsetTop: rect.top - containerTop,
          scrollTop: container.scrollTop,
        };
      }
    }

    return { path: null, offsetTop: 0, scrollTop: container.scrollTop };
  }, []);

  const restoreScrollAnchor = useCallback((
    anchor: ScrollAnchor | null,
    shouldRestore: () => boolean = () => true,
  ) => {
    if (!anchor) return;
    requestAnimationFrame(() => {
      if (!shouldRestore()) return;
      requestAnimationFrame(() => {
        if (!shouldRestore()) return;
        const container = listScrollRef.current;
        if (!container) return;
        if (!anchor.path) {
          container.scrollTop = anchor.scrollTop;
          return;
        }
        const item = itemRefs.current.get(anchor.path);
        if (!item) {
          container.scrollTop = anchor.scrollTop;
          return;
        }
        const containerTop = container.getBoundingClientRect().top;
        const itemTop = item.getBoundingClientRect().top;
        container.scrollTop += itemTop - containerTop - anchor.offsetTop;
      });
    });
  }, []);

  const loadSavedClips = useCallback(async ({
    reset = true,
    preserveScroll = false,
  }: LoadSavedClipsOptions = {}) => {
    if (!reset && (resetInFlightGenerationRef.current !== null || loadMoreInFlightRequestRef.current !== null)) {
      return;
    }

    const generation = reset
      ? loadGenerationRef.current + 1
      : loadGenerationRef.current;
    if (reset) loadGenerationRef.current = generation;

    const requestId = loadRequestSequenceRef.current + 1;
    loadRequestSequenceRef.current = requestId;
    latestLoadRequestRef.current = requestId;
    const scope: ClipLoadScope = { generation, requestId, filter: clipFilter };
    const isCurrentRequest = () => isCurrentClipLoadScope(scope, {
      generation: loadGenerationRef.current,
      requestId: latestLoadRequestRef.current,
      filter: clipFilterRef.current,
    });

    if (reset) resetInFlightGenerationRef.current = generation;
    else loadMoreInFlightRequestRef.current = requestId;

    const anchor = preserveScroll ? captureScrollAnchor() : null;
    const showBlockingLoading = reset && (!preserveScroll || savedClipsLengthRef.current === 0);
    if (showBlockingLoading) setClipsLoading(true);
    if (reset) setLoadingMore(false);
    else setLoadingMore(true);
    try {
      if (reset && preserveScroll) {
        // Auto refresh must stay O(1) in the number of loaded rows: fetch the latest
        // window and merge it with what is already on screen instead of re-reading
        // every loaded page (and every server-side index sync) again.
        const page = await invokeWithTimeout<FilePage>("list_files_page", {
          folder: "clips",
          offset: 0,
          limit: CLIP_REFRESH_PAGE_SIZE,
          clipKind: clipFilter,
        });
        if (!isCurrentRequest()) return;
        const merged = mergeRefreshedClipEntries(
          savedClipsRef.current,
          page.entries,
          deletedClipPathsRef.current,
        );
        setSavedClips((prev) => areClipEntriesEquivalent(prev, merged) ? prev : merged);
        setClipTotal(page.total);
        setHasMore(merged.length < page.total);
        restoreScrollAnchor(anchor, isCurrentRequest);
      } else if (reset) {
        const initialTargetCount = Math.max(FILE_PAGE_SIZE, 0);
        const entries: FileEntry[] = [];
        let total = 0;

        while (entries.length < initialTargetCount) {
          if (entries.length >= CLIP_REFRESH_MAX_PRESERVED_ITEMS) break;
          const page = await invokeWithTimeout<FilePage>("list_files_page", {
            folder: "clips",
            offset: entries.length,
            limit: Math.min(
              CLIP_REFRESH_PAGE_SIZE,
              Math.max(FILE_PAGE_SIZE, initialTargetCount - entries.length),
            ),
            clipKind: clipFilter,
          });
          if (!isCurrentRequest()) return;
          total = page.total;
          entries.push(...page.entries);
          if (!page.has_more || page.entries.length === 0) break;
        }

        const visibleEntries = getVisibleClipEntries(entries, deletedClipPathsRef.current);
        setSavedClips((prev) => areClipEntriesEquivalent(prev, visibleEntries) ? prev : visibleEntries);
        setClipTotal(total);
        setHasMore(entries.length < total);
      } else {
        if (savedClipsLengthRef.current >= CLIP_MAX_LOADED_ITEMS) {
          setHasMore(false);
          return;
        }
        const page = await invokeWithTimeout<FilePage>("list_files_page", {
          folder: "clips",
          offset: savedClipsLengthRef.current,
          limit: FILE_PAGE_SIZE,
          clipKind: clipFilter,
        });
        if (!isCurrentRequest()) return;
        setClipTotal(page.total);
        setSavedClips((prev) => {
          return [...prev, ...getNewClipEntries(prev, page.entries, deletedClipPathsRef.current)];
        });
        setHasMore(page.has_more);
      }
    }
    catch (e) {
      if (isCurrentRequest()) console.error(e);
    }
    finally {
      if (isCurrentRequest()) {
        if (reset) {
          setClipsLoading(false);
          setLoadingMore(false);
        } else {
          setLoadingMore(false);
        }
      }
      if (resetInFlightGenerationRef.current === generation) {
        resetInFlightGenerationRef.current = null;
      }
      if (loadMoreInFlightRequestRef.current === requestId) {
        loadMoreInFlightRequestRef.current = null;
      }
    }
  }, [captureScrollAnchor, clipFilter, restoreScrollAnchor]);

  loadSavedClipsRef.current = loadSavedClips;

  useEffect(() => {
    void loadSavedClips();
  }, [loadSavedClips]);

  const runRefreshSavedClipsInPlace = useCallback(() => {
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return;
    }

    refreshInFlightRef.current = true;
    void loadSavedClipsRef.current({ preserveScroll: true }).finally(() => {
      refreshInFlightRef.current = false;
      if (!refreshQueuedRef.current) return;

      refreshQueuedRef.current = false;
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        runRefreshSavedClipsInPlace();
      }, 150);
    });
  }, []);

  const refreshSavedClipsInPlace = useCallback(() => {
    if (refreshTimerRef.current) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      runRefreshSavedClipsInPlace();
    }, 250);
  }, [runRefreshSavedClipsInPlace]);

  const suppressClipWatcherRefresh = useCallback((durationMs = 1500) => {
    suppressClipWatcherUntilRef.current = Math.max(
      suppressClipWatcherUntilRef.current,
      Date.now() + durationMs,
    );
  }, []);

  const shouldIgnoreClipWatcherRefresh = useCallback(() => {
    return shouldIgnoreClipWatcherRefreshUntil(suppressClipWatcherUntilRef.current);
  }, []);
  const autoRefreshClipboardList = shouldAutoRefreshClipboardList(settings?.clipboard_auto_refresh);

  useFileWatcher(CLIP_WATCH_FOLDERS, refreshSavedClipsInPlace, {
    active: active && autoRefreshClipboardList,
    shouldIgnore: shouldIgnoreClipWatcherRefresh,
  });

  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (active && !wasActiveRef.current) refreshSavedClipsInPlace();
    wasActiveRef.current = active;
  }, [active, refreshSavedClipsInPlace]);

  // Event sources that trigger refresh should not push the list back to page one.
  useEffect(() => {
    if (!active) return;
    const handleClipboardSaved = () => {
      suppressClipWatcherRefresh();
      if (autoRefreshClipboardList) refreshSavedClipsInPlace();
    };
    const unlisten = listen<ClipboardEvent>("clipboard-saved", handleClipboardSaved);
    window.addEventListener("focus", refreshSavedClipsInPlace);
    return () => {
      unlisten.then((fn) => fn());
      window.removeEventListener("focus", refreshSavedClipsInPlace);
    };
  }, [active, autoRefreshClipboardList, refreshSavedClipsInPlace, suppressClipWatcherRefresh]);

  const { sentinelRef, loadMore } = useAutoLoadMore({
    hasMore,
    loading: clipsLoading,
    loadingMore,
    onLoadMore: () => loadSavedClips({ reset: false }),
  });

  const doStartWatch = async () => {
    try {
      await invoke<string>("start_clipboard_watch");
      refreshClipboardStatus();
    } catch (e) { showToast(`Error: ${e}`); }
  };

  const toggleWatch = async () => {
    try {
      if (status?.watching) {
        await invoke<string>("stop_clipboard_watch");
        refreshClipboardStatus();
      } else {
        // Show privacy dialog on first enable
        if (shouldShowClipboardPrivacyDialog(status, privacy.isConfirmed)) {
          setShowPrivacyDialog(true);
          return;
        }
        if (canStartClipboardWatch(status, privacy.isConfirmed)) await doStartWatch();
      }
    } catch (e) { showToast(`Error: ${e}`); }
  };

  const saveNow = async () => {
    try {
      const text = await readText();
      if (!text || text.trim().length < 20) {
        showToast(t("clipboard.tooShort"));
        return;
      }
      suppressClipWatcherRefresh();
      await invoke<ClipboardEvent>("save_clipboard_now", { content: text });
      showToast(t("clipboard.saved"));
      loadSavedClips();
      refreshClipboardStatus();
    } catch (e) { showToast(`Error: ${e}`); }
  };

  const openAdjacentClipAfterDeletion = useCallback((deletedPaths: string[], deletedSelectedPath: string | null) => {
    const { nextClip, shouldClearDetail } = resolveAdjacentClipAfterDelete(
      savedClipsRef.current,
      deletedPaths,
      deletedSelectedPath,
    );
    if (shouldClearDetail) {
      clearDetail();
      return;
    }
    if (nextClip) void openFile(nextClip.path, false, true);
  }, [clearDetail, openFile]);

  useEffect(() => {
    if (!isPendingPathForFolder(pendingOpenPath, "clips/")) return;
    void openFile(pendingOpenPath, true);
    consumePendingOpenPath();
  }, [pendingOpenPath, openFile, consumePendingOpenPath]);

  const { navPrev, navNext, resetPendingNavigation } = useFileListNavigation({
    files: savedClips,
    selectedPath: selectedFile,
    openFile,
    hasMore,
    loadingMore,
    loadMore,
  });

  useListKeyboardNavigation({
    active,
    disabled: isMobile || multiSelectMode,
    navPrev,
    navNext,
  });

  useEffect(() => {
    if (!active || isMobile || !multiSelectMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key !== "Escape") return;

      e.preventDefault();
      // 退出多选后焦点回到最后点过的那一行，否则键盘导航要重新 Tab 回来
      const lastPath = selectedClipPaths[selectedClipPaths.length - 1];
      setMultiSelectMode(false);
      setSelectedClipPaths([]);
      if (lastPath) {
        window.setTimeout(() => itemRefs.current.get(lastPath)?.focus({ preventScroll: true }), 0);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active, isMobile, multiSelectMode, selectedClipPaths]);

  const copyContent = useCallback(async (content: string, copiedKey = "detail") => {
    try {
      await writeTextWithClipboardWatchPaused(content, status?.watching);
      markCopiedId(copiedKey);
    } catch (e) {
      showToast(`Copy failed: ${e}`);
    }
  }, [markCopiedId, showToast, status?.watching]);

  const copyClipContent = useCallback(async (path: string) => {
    const content = await invoke<string>("read_file", { filePath: path });
    await copyContent(stripMarkdownFrontmatter(content), path);
  }, [copyContent]);

  const toggleMultiSelectMode = useCallback(() => {
    setMultiSelectMode((enabled) => {
      if (enabled) setSelectedClipPaths([]);
      else {
        clearDetail();
      }
      return !enabled;
    });
  }, [clearDetail]);

  const toggleClipSelection = useCallback((path: string) => {
    setSelectedClipPaths((prev) => {
      if (prev.includes(path)) return prev.filter((p) => p !== path);
      return [...prev, path];
    });
  }, []);

  const changeClipFilter = useCallback((nextFilter: ClipFilter) => {
    if (nextFilter === clipFilter) return;
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
    refreshQueuedRef.current = false;
    clipFilterRef.current = nextFilter;
    loadGenerationRef.current += 1;
    loadRequestSequenceRef.current += 1;
    latestLoadRequestRef.current = loadRequestSequenceRef.current;
    resetInFlightGenerationRef.current = null;
    loadMoreInFlightRequestRef.current = null;
    savedClipsRef.current = [];
    savedClipsLengthRef.current = 0;
    setClipFilter(nextFilter);
    setSavedClips([]);
    setClipTotal(null);
    setHasMore(false);
    setClipsLoading(true);
    setLoadingMore(false);
    clearDetail();
    setMultiSelectMode(false);
    setSelectedClipPaths([]);
    resetPendingNavigation();
    listScrollRef.current?.scrollTo({ top: 0 });
  }, [clearDetail, clipFilter, resetPendingNavigation]);

  const createNoteFromSelectedClips = useCallback(async () => {
    if (selectedClipPaths.length === 0 || creatingNote || deletingSelected) return;
    setCreatingNote(true);
    try {
      const blocks: string[] = [];
      for (const path of selectedClipPaths) {
        const content = await invoke<string>("read_file", { filePath: path });
        const body = normalizeClipImageLinks(stripMarkdownFrontmatter(content), path);
        if (body.trim()) blocks.push(body.trim());
      }
      if (blocks.length === 0) {
        showToast(t("clipboard.noSelectedContent"), true);
        return;
      }
      const result = await invoke<NoteResult>("create_note", { content: blocks.join("\n\n") });
      showToast(result.message);
      setMultiSelectMode(false);
      setSelectedClipPaths([]);
      setNotesTab("scratch");
      setPendingOpenPath(result.path);
      onNavigate?.("notes");
    } catch (e) {
      showToast(`Error: ${e}`, true);
    } finally {
      setCreatingNote(false);
    }
  }, [creatingNote, deletingSelected, onNavigate, selectedClipPaths, setNotesTab, setPendingOpenPath, showToast, t]);

  const confirmDeleteSelectedClips = useCallback(async () => {
    if (selectedClipPaths.length === 0 || creatingNote || deletingSelected) return;
    const paths = [...selectedClipPaths];
    const ok = await ask(t("clipboard.deleteSelectedConfirm", paths.length), { title: t("common.confirm"), kind: "warning" });
    if (!ok) return;
    setDeletingSelected(true);
    suppressClipWatcherRefresh(2500);
    try {
      await invoke<NoteResult>("delete_clips", { filePaths: paths });
      showToast(t("clipboard.selectedDeleted", paths.length));
      paths.forEach((path) => deletedClipPathsRef.current.add(path));
      const deletedSelectedPath = getSelectedClipDeletionPath(selectedFile, paths);
      setSavedClips((prev) => prev.filter((clip) => !paths.includes(clip.path)));
      setClipTotal((prev) => updateClipTotalAfterDelete(prev, paths.length));
      openAdjacentClipAfterDeletion(paths, deletedSelectedPath);
      setMultiSelectMode(false);
      setSelectedClipPaths([]);
      void refreshClipboardStatus();
    } catch (e) {
      showToast(String(e), true);
    } finally {
      setDeletingSelected(false);
    }
  }, [creatingNote, deletingSelected, openAdjacentClipAfterDeletion, refreshClipboardStatus, selectedClipPaths, selectedFile, showToast, suppressClipWatcherRefresh, t]);

  const confirmDeleteClip = async (path: string) => {
    suppressClipWatcherRefresh(2500);
    try {
      await invoke<NoteResult>("delete_clip_undoable", { filePath: path });
      setSavedClips((prev) => prev.filter((clip) => clip.path !== path));
      setClipTotal((prev) => updateClipTotalAfterDelete(prev, 1));
      setSelectedClipPaths((prev) => prev.filter((p) => p !== path));
      openAdjacentClipAfterDeletion([path], selectedFile === path ? path : null);
      void refreshClipboardStatus();
      // Undo rests in the toast; no confirmation dialog interrupts a recoverable delete.
      showToast(t("clipboard.clipDeleted"), false, {
        autoClose: 6000,
        action: {
          label: t("common.undo"),
          onClick: async () => {
            try {
              await invoke<NoteResult>("undo_last_delete");
              deletedClipPathsRef.current.delete(path);
              suppressClipWatcherRefresh(2500);
              await loadSavedClips({ preserveScroll: true });
              void refreshClipboardStatus();
              showToast(t("common.undoRestored"));
            } catch (e) {
              showToast(String(e), true);
            }
          },
        },
      });
      deletedClipPathsRef.current.add(path);
    } catch (e) {
      showToast(String(e), true);
    }
  };

  const { showList, showDetail } = getFileWorkspacePaneState(isMobile, selectedFile);
  const selectedFileEntry = savedClips.find((file) => file.path === selectedFile) ?? null;
  const selectedFileTitle = getDocumentTitleForPath(selectedFile, selectedFileEntry);
  const selectedImagePath = selectedFileEntry?.preview_image ?? null;
  const selectedImageSynced = selectedFileEntry?.synced;

  const syncSelectedImage = async () => {
    if (!selectedImagePath || syncingImage) return;
    setSyncingImage(true);
    try {
      const result = await invoke<GitSyncEvent>("sync_clip_image", { imagePath: selectedImagePath });
      // The backend drops the image from the pending registry as soon as the
      // commit ran, so the entry counts as synced even when the push failed.
      setSavedClips((prev) => prev.map((clip) => (
        clip.path === selectedFile ? { ...clip, synced: true } : clip
      )));
      showToast(result.ok ? t("clipboard.imageSynced") : result.message, !result.ok);
    } catch (e) {
      showToast(String(e), true);
    } finally {
      setSyncingImage(false);
    }
  };
  const closeDetail = useCallback(() => {
    clearDetail();
  }, [clearDetail]);

  const handleSaveEdit = useCallback(async () => {
    if (!selectedFile) return;
    try {
      const nextContent = replaceMarkdownBody(rawFileContent, editContent);
      suppressClipWatcherRefresh();
      await invoke<NoteResult>("update_note", { filePath: selectedFile, content: nextContent });
      setRawFileContent(nextContent);
      setFileContent(editContent);
      showToast(t("clipboard.saved"));
      refreshSavedClipsInPlace();
      void invoke<FileEntry>("describe_file", { filePath: selectedFile })
        .then((entry) => {
          setSavedClips((prev) => prev.map((clip) => (clip.path === selectedFile ? entry : clip)));
        })
        .catch(() => {});
    } catch (e) {
      showToast(`Error: ${e}`, true);
    }
  }, [editContent, rawFileContent, refreshSavedClipsInPlace, selectedFile, showToast, t]);

  const handleMultiSelectBack = useCallback(() => {
    if (!multiSelectMode) return false;
    setMultiSelectMode(false);
    setSelectedClipPaths([]);
    return true;
  }, [multiSelectMode]);
  useMobileDetailBackHandler({
    isMobile,
    registerMobileBackHandler,
    hasDetail: !!selectedFile,
    closeDetail,
    openedFromCrossPageRef: detailOpenedFromCrossPageRef,
    editing,
    cancelEdit,
    beforeDetailBack: handleMultiSelectBack,
  });

  const clipFilterOptions = [
    { id: "all" as ClipFilter, label: t("clipboard.filterAll"), Icon: Layers },
    { id: "text" as ClipFilter, label: t("clipboard.filterText"), Icon: FileText },
    { id: "image" as ClipFilter, label: t("clipboard.filterImage"), Icon: ImageIcon },
  ];
  const emptyClipsMessage = t(getEmptyClipsMessageKey(clipFilter));
  const displayedClipTotal = getDisplayedClipTotal(clipTotal, status);
  const selectionActionsDisabled = shouldDisableClipboardSelectionActions(selectedClipPaths, creatingNote, deletingSelected);
  const clipboardPanelCollapsed = collapsedPanels.clipboard ?? false;

  if (cleanerOpen) {
    return <ClipCleaner onClose={() => setCleanerOpen(false)} />;
  }

  return (
    <ClipboardPageFrame>
      {showPrivacyDialog && (
        <ClipboardPrivacyDialog
          onConfirm={() => {
            privacy.confirm();
            setShowPrivacyDialog(false);
            void doStartWatch();
          }}
          onCancel={() => setShowPrivacyDialog(false)}
        />
      )}

      <DesktopSplitPane
        panelKey="clipboard"
        collapsed={clipboardPanelCollapsed}
        onCollapsedChange={(collapsed) => setPanelCollapsed("clipboard", collapsed)}
        left={showList && (
          <ClipboardListPane>
            <PaneHeader
              icon={Clipboard}
              title={t("clipboard.title")}
              afterTitle={!isMobile && status ? (
                <ClipboardStatusBadge watching={status.watching}>
                  {status.watching ? t("clipboard.watching") : t("clipboard.stopped")}
                </ClipboardStatusBadge>
              ) : null}
              actions={(
                <>
                  <ClipboardToolbarButton
                    mobile={isMobile}
                    icon={multiSelectMode ? X : ListChecks}
                    active={multiSelectMode}
                    onClick={toggleMultiSelectMode}
                    title={multiSelectMode ? t("common.cancel") : t("clipboard.selectMode")}
                  />
                  <ClipboardToolbarButton
                    mobile={isMobile}
                    icon={RefreshCw}
                    onClick={() => {
                      void loadSavedClips();
                      void refreshClipboardStatus();
                      if (selectedFile) void openFile(selectedFile);
                    }}
                    title={t("common.refresh")}
                  />
                  {!isMobile && (
                    <ClipboardToolbarMenu
                      mobile={isMobile}
                      title={t("common.more")}
                      items={[
                        {
                          key: "cleanup",
                          icon: Eraser,
                          label: t("clipCleaner.title"),
                          onClick: () => setCleanerOpen(true),
                        },
                        {
                          key: "save",
                          icon: Save,
                          label: t("clipboard.saveCurrentClipboard"),
                          onClick: saveNow,
                        },
                        {
                          key: "watch",
                          icon: status?.watching ? Square : Play,
                          label: status?.watching ? t("common.stop") : t("common.start"),
                          onClick: toggleWatch,
                          tone: status?.watching ? "danger" : "success",
                        },
                      ]}
                    />
                  )}
                </>
              )}
            />

            <ClipboardFilterBar mobile={isMobile} label={t("clipboard.filterLabel")}>
              {clipFilterOptions.map(({ id, label, Icon }) => (
                <ClipboardFilterButton
                  key={id}
                  icon={Icon}
                  label={label}
                  active={clipFilter === id}
                  mobile={isMobile}
                  onClick={() => changeClipFilter(id)}
                  title={label}
                />
              ))}
            </ClipboardFilterBar>

            <ClipboardListBody refNode={listScrollRef} mobile={isMobile} selecting={multiSelectMode}>
              {clipsLoading ? (
                <ClipboardListLoading>
                  <Loading compact text={t("clipboard.loading")} />
                </ClipboardListLoading>
              ) : savedClips.length === 0 ? (
                <ClipboardEmptyState
                  icon={Clipboard}
                  title={emptyClipsMessage}
                  description={!isMobile && clipFilter === "all" ? t("clipboard.autoCapture") : undefined}
                />
              ) : (
                <>
                  {savedClips.map((file) => {
                    const selected = selectedFile === file.path;
                    const selectionOrder = selectedClipPaths.indexOf(file.path);
                    const clipSelected = selectionOrder >= 0;
                    const active = multiSelectMode ? clipSelected : selected;
                    const copied = copiedId === file.path;
                    return (
                      <ClipboardClipItem
                        key={file.path}
                        active={active}
                        selecting={multiSelectMode}
                        interactive
                        refNode={(el) => { if (el) itemRefs.current.set(file.path, el); else itemRefs.current.delete(file.path); }}
                        onClick={() => {
                          if (multiSelectMode) {
                            toggleClipSelection(file.path);
                            return;
                          }
                          void openFile(file.path);
                        }}
                        onContextMenu={(e) => {
                          if (!isMobile || multiSelectMode) return;
                          e.preventDefault();
                          clearDetail();
                          setMultiSelectMode(true);
                          toggleClipSelection(file.path);
                        }}
                        onDoubleClick={(e) => {
                          if (multiSelectMode) return;
                          e.preventDefault();
                          void copyClipContent(file.path);
                        }}
                      >
                        {multiSelectMode && (
                          <ClipboardSelectionToggle
                            selected={clipSelected}
                            order={selectionOrder}
                            mobile={isMobile}
                            aria-label={clipSelected ? t("common.cancel") : t("clipboard.selectMode")}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              toggleClipSelection(file.path);
                            }}
                          />
                        )}
                        <ClipboardClipContent
                          mobile={isMobile}
                        >
                          <ClipboardClipPreviewWrap>
                            {file.preview_image ? (
                              <ClipImageThumb relPath={file.preview_image} selected={active} wide />
                            ) : (
                              <ClipboardClipText>{file.preview || file.name}</ClipboardClipText>
                            )}
                          </ClipboardClipPreviewWrap>
                        </ClipboardClipContent>
                        <ClipboardClipMetaRow mobile={isMobile}>
                          <ClipboardClipMetaText>{relativeTime(file.modified, t)}</ClipboardClipMetaText>
                          {file.preview_image ? <ClipboardClipMetaText muted>{getDocumentTitle(file)}</ClipboardClipMetaText> : null}
                          <ClipboardClipMetaSpacer />
                          <ClipboardClipActionButton
                            mobile={isMobile}
                            icon={copied ? Check : Copy}
                            tone={copied ? "success" : "default"}
                            hidden={multiSelectMode}
                            title={t("clipboard.copy")}
                            aria-hidden={multiSelectMode}
                            tabIndex={multiSelectMode ? -1 : undefined}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (multiSelectMode) return;
                              void copyClipContent(file.path);
                            }}
                          />
                          <ClipboardClipActionButton
                            mobile={isMobile}
                            icon={Trash2}
                            tone={active ? "danger" : "default"}
                            hidden={multiSelectMode}
                            title={t("clipboard.deleteClip")}
                            aria-hidden={multiSelectMode}
                            tabIndex={multiSelectMode ? -1 : undefined}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (multiSelectMode) return;
                              void confirmDeleteClip(file.path);
                            }}
                          />
                        </ClipboardClipMetaRow>
                      </ClipboardClipItem>
                    );
                  })}
                  {hasMore && (
                    <div ref={sentinelRef}>
                      <LoadMoreRow
                        loading={loadingMore}
                        loadingLabel={t("common.loading")}
                        label={t("common.loadMore")}
                        onClick={() => void loadMore()}
                      />
                    </div>
                  )}
                </>
              )}
            </ClipboardListBody>

            <ClipboardBackToTopButton
              mobile={isMobile}
              visible={showBackToTop}
              onClick={() => listScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
              label={t("clipboard.backToTop")}
            />

            {multiSelectMode ? (
              <ClipboardSelectionBar mobile={isMobile}>
                <ClipboardSelectionCount>
                  {t("clipboard.selectedCount", selectedClipPaths.length)}
                </ClipboardSelectionCount>
                <ClipboardSelectionAction
                  mobile={isMobile}
                  icon={Trash2}
                  tone="danger"
                  hideLabelOnMobile
                  disabled={selectionActionsDisabled}
                  onClick={() => void confirmDeleteSelectedClips()}
                  title={t("clipboard.deleteSelected")}
                  aria-label={t("clipboard.deleteSelected")}
                >
                  {deletingSelected ? t("clipboard.deletingSelected") : t("clipboard.deleteSelected")}
                </ClipboardSelectionAction>
                <ClipboardSelectionAction
                  mobile={isMobile}
                  icon={FilePlus2}
                  disabled={selectionActionsDisabled}
                  onClick={() => void createNoteFromSelectedClips()}
                >
                  {creatingNote ? t("clipboard.creatingNote") : t("clipboard.saveSelectedToNote")}
                </ClipboardSelectionAction>
              </ClipboardSelectionBar>
            ) : (
              !isMobile && <ClipboardFooterTotal>{t("clipboard.clipsTotal", String(displayedClipTotal))}</ClipboardFooterTotal>
            )}
          </ClipboardListPane>
        )}
        right={showDetail && (
          <ClipboardDetailPane>
            {!selectedFile ? (
              <EmptyState icon={Clipboard} title={t("clipboard.selectToView")} full className="gm-clipboard-empty-detail" />
            ) : (
              <>
                <FileDetailToolbar
                  title={selectedFileTitle}
                  titleText={selectedFile}
                  active={active}
                  onBack={closeDetail}
                  onRefresh={() => {
                    void loadSavedClips();
                    void refreshClipboardStatus();
                    if (selectedFile) void openFile(selectedFile);
                  }}
                  editing={editing}
                  onEdit={startEdit}
                  onSave={() => void handleSaveEdit()}
                  onCancel={cancelEdit}
                  editTitle={t("notes.edit")}
                  saveTitle={t("notes.save")}
                  splitPreview={splitPreview}
                  onToggleSplitPreview={toggleSplitPreview}
                  metadata={selectedFile ? (
                    <>
                      {selectedImagePath ? (
                        selectedImageSynced ? (
                          <DetailIconButton type="button" disabled title={t("clipboard.imageSynced")} tone="success">
                            <AppIcon icon={CloudCheck} size={isMobile ? "sm" : "xs"} />
                          </DetailIconButton>
                        ) : (
                          <DetailIconButton
                            type="button"
                            onClick={() => void syncSelectedImage()}
                            disabled={syncingImage}
                            title={t("clipboard.syncImage")}
                          >
                            <AppIcon icon={CloudUpload} size={isMobile ? "sm" : "xs"} spin={syncingImage} />
                          </DetailIconButton>
                        )
                      ) : null}
                      <FavoriteButton
                        relPath={selectedFile}
                        active={active}
                        title={selectedFileTitle}
                        sourceType="clip"
                      />
                    </>
                  ) : null}
                  actionsAfterEdit={[
                    {
                      key: "delete",
                      title: t("clipboard.deleteClip"),
                      icon: <AppIcon icon={Trash2} size={isMobile ? "sm" : "xs"} />,
                      onClick: () => { if (selectedFile) void confirmDeleteClip(selectedFile); },
                      tone: "danger",
                      hidden: editing,
                    },
                    {
                      key: "copy",
                      title: t("clipboard.copy"),
                      icon: copiedId === "detail"
                        ? <AppIcon icon={Check} size={isMobile ? "sm" : "xs"} />
                        : <AppIcon icon={Copy} size={isMobile ? "sm" : "xs"} />,
                      onClick: () => copyContent(fileContent),
                      tone: copiedId === "detail" ? "success" : "default",
                      hidden: editing,
                    },
                  ]}
                  more={!editing && selectedFile ? (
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
                  filePath={selectedFile ?? undefined}
                  mobile={isMobile}
                  splitPreview={splitPreview}
                  supportsSplitPreview
                  mobileBottomPadding={isMobile}
                >
                    <MarkdownView content={fileContent} filePath={selectedFile ?? undefined} />
                </FileEditorSurface>
              </>
            )}
          </ClipboardDetailPane>
        )}
      />
    </ClipboardPageFrame>
  );
}
