import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { onBackButtonPress } from "@tauri-apps/api/app";
import { exit } from "@tauri-apps/plugin-process";
import { notify } from "./utils/notify";
import Sidebar from "./components/Sidebar";
import BottomNav from "./components/BottomNav";
import DropZone from "./components/DropZone";
import NotesPage from "./pages/NotesPage";
import ClipboardPage from "./pages/ClipboardPage";
import VaultPage from "./pages/VaultPage";
import FavoritesPage from "./pages/FavoritesPage";
import SearchPage from "./pages/SearchPage";
import { ErrorBoundary } from "./components/ErrorBoundary";
import DashboardPage from "./pages/DashboardPage";
import SettingsPage from "./pages/SettingsPage";
import AiRecordsPage from "./pages/AiRecordsPage";
import ClaudeConfigPage from "./pages/ClaudeConfigPage";
import EditorHomePage from "./pages/EditorHomePage";
import ExternalFilesPage from "./pages/ExternalFilesPage";
import ImportsPage from "./pages/ImportsPage";
import { SetupWizard } from "./components/SetupWizard";
import { shouldShowMobileTabBar } from "./components/domain/app/appChromeLogic";
import { SyncFailureDialog } from "./components/domain/sync/SyncFailureDialog";
import { useSync } from "./hooks/useSync";
import { usePlatformFlags } from "./hooks/usePlatform";
import { useAppStore } from "./hooks/useAppStore";
import { useI18n } from "./hooks/useI18n";
import { shortcutMatches, withDefaultShortcuts } from "./utils/shortcuts";
import { applyMobileExtraTopSafeArea, loadMobileExtraTopSafeArea } from "./utils/mobileLayout";
import {
  consumeNotificationNavigateTarget,
  subscribeNotificationNavigate,
  type NotificationNavigateTarget,
} from "./utils/notificationNavigation";
import {
  getAppPageOrder,
  getMobileBackSwipeOffset,
  getNextMobilePageStack,
  resolveExternalSyncRoute,
  resolveMobileBackSwipeAxis,
  resolveMobileBackNavigation,
  resolveQuickPasteOpenPage,
  shouldInstallMobileHistoryGuard,
  shouldCompleteMobileBackSwipe,
  shouldPushMobilePageStack,
  shouldResetUnsupportedMobilePage,
  shouldStartMobileBackGesture,
  shouldTriggerSearchEntryOnNavigate,
  shouldUseMobileBackFeatures,
} from "./utils/appNavigationLogic";

declare global {
  interface Window {
    __gitmemoMobileBack?: () => boolean;
  }
}

export type Page = "dashboard" | "search" | "ai-records" | "notes" | "clipboard" | "vault" | "favorites" | "imports" | "claude-config" | "editor-home" | "external-files" | "settings";
export type { Theme } from "./hooks/useAppStore";

type EditorRoot = "claude" | "cursor" | "anonymous";

const MAX_MOUNTED_PAGES = 4;

interface ExternalOpenTarget {
  kind: string;
  page: string | null;
  root: EditorRoot | null;
  rel_path: string | null;
  file_path: string;
}

interface EditorOpenTarget {
  root: EditorRoot;
  relPath: string;
}

interface ExternalFileOpenTarget {
  filePath: string;
  requestId: number;
}

type MobileBackHandler = () => boolean;

interface ImportedFileResult {
  original_name: string;
  dest_path: string;
  category: string;
  size: number;
}

interface ImportResult {
  success: boolean;
  imported: ImportedFileResult[];
  errors: string[];
}

function App() {
  const { isMobile, isDesktop } = usePlatformFlags();
  const { t } = useI18n();
  const [currentPage, setCurrentPage] = useState<Page>("dashboard");
  const [mountedPages, setMountedPages] = useState<Page[]>(["dashboard"]);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [searchEntryTrigger, setSearchEntryTrigger] = useState(0);
  const [sidebarFocused, setSidebarFocused] = useState(false);
  const [enterContentTrigger, setEnterContentTrigger] = useState(0);
  const [openFilePath, setOpenFilePath] = useState<string | null>(null);
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [editorOpenTarget, setEditorOpenTarget] = useState<EditorOpenTarget | null>(null);
  const [externalFileOpenTarget, setExternalFileOpenTarget] = useState<ExternalFileOpenTarget | null>(null);
  const [deferredSystemFilePath, setDeferredSystemFilePath] = useState<string | null>(null);
  const sync = useSync();
  const { gitStatus } = sync;
  const {
    theme,
    toggleTheme,
    setPendingOpenPath,
    setAiRecordsTab,
    settings,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    mobileEditorActive,
    refreshCliStatus,
  } = useAppStore();
  const shortcuts = useMemo(() => withDefaultShortcuts(settings?.shortcuts), [settings?.shortcuts]);
  const pageOrder = getAppPageOrder(isDesktop);
  const mobilePageStackRef = useRef<Page[]>([]);
  const mobileBackHandlersRef = useRef<Partial<Record<Page, MobileBackHandler>>>({});
  const mobileHistoryGuardActiveRef = useRef(false);
  const performMobileBackRef = useRef<() => boolean>(() => false);
  const routeNotificationTargetRef = useRef<(target: NotificationNavigateTarget) => void>(() => {});
  const initializedRef = useRef<boolean | null>(initialized);
  const routeExternalFileRef = useRef<(filePath: string) => Promise<boolean>>(async () => false);
  const externalFileOpenRequestIdRef = useRef(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const mobileSwipeRef = useRef<{
    start: { x: number; y: number; time: number };
    axis: "pending" | "horizontal" | "vertical";
    last: { x: number; y: number; time: number };
    velocityX: number;
  } | null>(null);

  useEffect(() => {
    applyMobileExtraTopSafeArea({ isMobile, enabled: loadMobileExtraTopSafeArea() });
  }, [isMobile]);

  useEffect(() => {
    initializedRef.current = initialized;
  }, [initialized]);

  // 桌面端会把本机 CLI 注册成编辑器的 MCP server。低于过滤基线的版本在同步时会把
  // 所有截图一次性提交，所以启动就探测一次，而不是等用户自己进设置页。
  useEffect(() => {
    if (!isDesktop) return;
    void refreshCliStatus();
  }, [isDesktop, refreshCliStatus]);

  // Keep the current page plus a small LRU of recently used pages mounted.
  // This preserves quick back-and-forth state without keeping every heavy page
  // alive for the whole day.
  useEffect(() => {
    setMountedPages(prev => {
      const next = prev.includes(currentPage)
        ? [...prev.filter(page => page !== currentPage), currentPage]
        : [...prev, currentPage];
      const trimmed = next.length > MAX_MOUNTED_PAGES ? next.slice(next.length - MAX_MOUNTED_PAGES) : next;
      if (trimmed.length === prev.length && trimmed.every((page, index) => page === prev[index])) {
        return prev;
      }
      return trimmed;
    });
  }, [currentPage]);

  useEffect(() => {
    if (shouldResetUnsupportedMobilePage(isMobile, currentPage)) {
      setCurrentPage("dashboard");
      mobilePageStackRef.current = [];
    }
  }, [currentPage, isMobile]);

  const ensureMobileHistoryGuard = useCallback(() => {
    if (!shouldInstallMobileHistoryGuard(isMobile, initialized, mobileHistoryGuardActiveRef.current)) return;
    window.history.pushState({ gitmemoMobileGuard: true }, "");
    mobileHistoryGuardActiveRef.current = true;
  }, [initialized, isMobile]);

  const navigatePage = useCallback((page: Page, stack = true) => {
    if (shouldTriggerSearchEntryOnNavigate(isMobile, page)) {
      setSearchEntryTrigger((n) => n + 1);
    }
    if (page === currentPage) return;
    if (shouldPushMobilePageStack(isMobile, stack, page, currentPage)) {
      mobilePageStackRef.current = getNextMobilePageStack(mobilePageStackRef.current, currentPage);
      ensureMobileHistoryGuard();
    }
    setCurrentPage(page);
    setSidebarFocused(false);
  }, [currentPage, ensureMobileHistoryGuard, isMobile]);

  const registerMobileBackHandler = useCallback((page: Page, handler: MobileBackHandler | null) => {
    if (handler) mobileBackHandlersRef.current[page] = handler;
    else delete mobileBackHandlersRef.current[page];
  }, []);

  const performMobileBack = useCallback(() => {
    const pageHandler = mobileBackHandlersRef.current[currentPage];
    if (pageHandler?.()) return true;

    const backNavigation = resolveMobileBackNavigation(currentPage, mobilePageStackRef.current);
    if (!backNavigation.handled || !backNavigation.page) return false;
    mobilePageStackRef.current = backNavigation.stack;
    setCurrentPage(backNavigation.page);
    setSidebarFocused(false);
    return true;
  }, [currentPage]);

  useEffect(() => {
    performMobileBackRef.current = performMobileBack;
  }, [performMobileBack]);

  useEffect(() => {
    if (!isMobile) return;
    window.__gitmemoMobileBack = () => performMobileBackRef.current();
    return () => {
      delete window.__gitmemoMobileBack;
    };
  }, [isMobile]);

  useEffect(() => {
    if (!shouldUseMobileBackFeatures(isMobile, initialized)) return;
    window.history.replaceState({ gitmemoMobileRoot: true }, "");
    window.history.pushState({ gitmemoMobileGuard: true }, "");
    mobileHistoryGuardActiveRef.current = true;

    const handlePopState = () => {
      mobileHistoryGuardActiveRef.current = false;
      if (performMobileBackRef.current()) {
        window.history.pushState({ gitmemoMobileGuard: true }, "");
        mobileHistoryGuardActiveRef.current = true;
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [initialized, isMobile]);

  useEffect(() => {
    if (!shouldUseMobileBackFeatures(isMobile, initialized)) return;

    let cancelled = false;
    let listener: { unregister: () => Promise<void> } | null = null;

    void onBackButtonPress(() => {
      if (performMobileBackRef.current()) {
        ensureMobileHistoryGuard();
        return;
      }
      void exit(0);
    }).then((registered) => {
      if (cancelled) void registered.unregister();
      else listener = registered;
    }).catch(() => {});

    return () => {
      cancelled = true;
      if (listener) void listener.unregister();
    };
  }, [ensureMobileHistoryGuard, initialized, isMobile]);

  const resetMobileSwipeVisual = useCallback(() => {
    const shell = shellRef.current;
    if (!shell) return;
    delete shell.dataset.swiping;
    shell.style.setProperty("--gm-mobile-swipe-x", "0px");
  }, []);

  const handleMobileTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (!shouldStartMobileBackGesture(isMobile, initialized, e.touches.length)) {
      mobileSwipeRef.current = null;
      return;
    }
    const touch = e.touches[0];
    // Only an edge-originating drag can become a back gesture.
    if (touch.clientX > 36) {
      mobileSwipeRef.current = null;
      return;
    }
    const point = { x: touch.clientX, y: touch.clientY, time: Date.now() };
    mobileSwipeRef.current = { start: point, axis: "pending", last: point, velocityX: 0 };
  }, [initialized, isMobile]);

  const handleMobileTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const session = mobileSwipeRef.current;
    if (!session || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const point = { x: touch.clientX, y: touch.clientY, time: Date.now() };

    if (session.axis === "pending") {
      const axis = resolveMobileBackSwipeAxis(session.start, point);
      if (axis === "vertical") {
        mobileSwipeRef.current = null;
        resetMobileSwipeVisual();
        return;
      }
      session.axis = axis;
    }
    if (session.axis !== "horizontal") return;

    const elapsed = Math.max(1, point.time - session.last.time);
    session.velocityX = (point.x - session.last.x) / elapsed;
    session.last = point;
    const offset = getMobileBackSwipeOffset(session.start.x, point.x, window.innerWidth);
    const shell = shellRef.current;
    if (shell) {
      shell.dataset.swiping = "true";
      shell.style.setProperty("--gm-mobile-swipe-x", `${Math.round(offset)}px`);
    }
  }, [resetMobileSwipeVisual]);

  const handleMobileTouchEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const session = mobileSwipeRef.current;
    mobileSwipeRef.current = null;
    resetMobileSwipeVisual();
    if (!session || !shouldStartMobileBackGesture(isMobile, initialized, e.changedTouches.length)) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const end = { x: touch.clientX, y: touch.clientY, time: Date.now() };
    const axis = session.axis === "pending" ? resolveMobileBackSwipeAxis(session.start, end) : session.axis;
    if (axis !== "horizontal") return;
    const complete = shouldCompleteMobileBackSwipe({
      start: session.start,
      current: end,
      velocityX: session.velocityX,
      viewportWidth: window.innerWidth,
    });
    if (complete && performMobileBack()) ensureMobileHistoryGuard();
  }, [ensureMobileHistoryGuard, initialized, isMobile, performMobileBack, resetMobileSwipeVisual]);

  const handleMobileTouchCancel = useCallback(() => {
    mobileSwipeRef.current = null;
    resetMobileSwipeVisual();
  }, [resetMobileSwipeVisual]);

  const navigateAndFocus = useCallback((page: Page) => {
    setCurrentPage(page);
    setFocusTrigger((n) => n + 1);
  }, []);

  const routeNotificationTarget = useCallback((target: NotificationNavigateTarget) => {
    if (target.aiRecordsTab) setAiRecordsTab(target.aiRecordsTab);
    if (target.openPath) {
      setPendingOpenPath(target.openPath);
      setOpenFilePath(target.openPath);
    }
    setEditorOpenTarget(null);
    setExternalFileOpenTarget(null);
    if (target.focus) navigateAndFocus(target.page);
    else navigatePage(target.page);
  }, [navigateAndFocus, navigatePage, setAiRecordsTab, setPendingOpenPath]);

  useEffect(() => {
    routeNotificationTargetRef.current = routeNotificationTarget;
  }, [routeNotificationTarget]);

  useEffect(() => {
    const handleTarget = (target: NotificationNavigateTarget) => {
      routeNotificationTargetRef.current(target);
    };
    const pendingTarget = consumeNotificationNavigateTarget();
    if (pendingTarget) handleTarget(pendingTarget);
    return subscribeNotificationNavigate(handleTarget);
  }, []);

  const routeExternalFile = useCallback(async (filePath: string) => {
    if (!isDesktop) return false;

    try {
      const target = await invoke<ExternalOpenTarget>("classify_external_open_target", { filePath });
      const syncRoute = resolveExternalSyncRoute(target.page);
      if (target.kind === "sync" && syncRoute && target.rel_path) {
        if (syncRoute.aiRecordsTab) setAiRecordsTab(syncRoute.aiRecordsTab);
        setEditorOpenTarget(null);
        setExternalFileOpenTarget(null);
        setPendingOpenPath(target.rel_path);
        setOpenFilePath(target.rel_path);
        setCurrentPage(syncRoute.page);
        return true;
      }
      if (target.kind === "editor" && target.root && target.rel_path) {
        setOpenFilePath(null);
        setExternalFileOpenTarget(null);
        setEditorOpenTarget({ root: target.root, relPath: target.rel_path });
        setCurrentPage("editor-home");
        return true;
      }
      if (target.kind === "external-file") {
        setOpenFilePath(null);
        setEditorOpenTarget(null);
        setPendingOpenPath(null);
        externalFileOpenRequestIdRef.current += 1;
        setExternalFileOpenTarget({
          filePath: target.file_path,
          requestId: externalFileOpenRequestIdRef.current,
        });
        setCurrentPage("external-files");
        return true;
      }
      await notify("GitMemo", `Unsupported file: ${target.file_path}`);
    } catch (e) {
      await notify("GitMemo", `Open failed: ${String(e)}`);
    }
    return false;
  }, [isDesktop, setAiRecordsTab, setPendingOpenPath]);

  useEffect(() => {
    routeExternalFileRef.current = routeExternalFile;
  }, [routeExternalFile]);

  // Derive initialization state from global gitStatus
  useEffect(() => {
    if (gitStatus) {
      setInitialized(gitStatus.initialized);
    }
  }, [gitStatus]);

  useEffect(() => {
    if (initialized !== true || !deferredSystemFilePath) return;
    const path = deferredSystemFilePath;
    setDeferredSystemFilePath(null);
    void routeExternalFile(path);
  }, [initialized, deferredSystemFilePath, routeExternalFile]);

  const focusSidebar = useCallback(() => setSidebarFocused(true), []);

  useEffect(() => {
    if (!isDesktop) return;

    let cancelled = false;
    const handleOpenFile = ({ payload }: { payload: string | { filePath?: string } }) => {
      const filePath = typeof payload === "string" ? payload : payload?.filePath;
      if (!filePath) return;
      if (initializedRef.current === false) {
        setDeferredSystemFilePath(filePath);
        return;
      }
      void routeExternalFileRef.current(filePath);
    };

    const unlistenSystemOpen = listen<string>("system-open-file", handleOpenFile);
    const unlistenQuickPasteOpenFile = listen<{ filePath?: string }>(
      "quick-paste-open-file",
      handleOpenFile,
    );

    unlistenSystemOpen
      .then(async () => {
        if (cancelled) return;
        const pending = await invoke<string[]>("app_ready").catch(() => []);
        if (cancelled) return;
        for (const filePath of pending) {
          handleOpenFile({ payload: filePath });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlistenSystemOpen.then((fn) => fn());
      unlistenQuickPasteOpenFile.then((fn) => fn());
    };
  }, [isDesktop]);

  // Intercept link clicks to open in external browser
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest("a");
      if (!target) return;
      const href = target.getAttribute("href");
      if (href && (href.startsWith("http://") || href.startsWith("https://"))) {
        e.preventDefault();
        void openUrl(href);
      }
    };
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, []);

  useEffect(() => {
    // Desktop-only event listeners
    if (!isDesktop) return;

    const handleOpenPage = ({ payload }: { payload: { page?: string } }) => {
      const page = resolveQuickPasteOpenPage(payload?.page);
      if (!page) return;
      navigateAndFocus(page);
    };

    const unlistenSearch = listen("global-shortcut-search", () => navigateAndFocus("search"));
    const unlistenClip = listen("tray-toggle-clipboard", () => setCurrentPage("clipboard"));
    const unlistenQuickPasteOpenPage = listen<{ page?: string }>("quick-paste-open-page", handleOpenPage);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;

      if (sidebarFocused && e.key === "ArrowRight") {
        e.preventDefault();
        setSidebarFocused(false);
        setEnterContentTrigger((n) => n + 1);
        return;
      }

      if (shortcutMatches(e, shortcuts.quick_note)) {
        e.preventDefault();
        navigateAndFocus("notes");
        setSidebarFocused(false);
        return;
      }

      if (shortcutMatches(e, shortcuts.app_search)) {
        e.preventDefault();
        navigateAndFocus("search");
        setSidebarFocused(false);
        return;
      }

      if (e.metaKey || e.ctrlKey) {
        switch (e.key) {
          case "1": e.preventDefault(); setCurrentPage("dashboard"); setSidebarFocused(false); break;
          case "2": e.preventDefault(); navigateAndFocus("search"); setSidebarFocused(false); break;
          case "3": e.preventDefault(); setCurrentPage("ai-records"); setSidebarFocused(false); break;
          case "4": e.preventDefault(); setCurrentPage("notes"); setSidebarFocused(false); break;
          case "5": e.preventDefault(); setCurrentPage("clipboard"); setSidebarFocused(false); break;
          case "6": e.preventDefault(); setCurrentPage("favorites"); setSidebarFocused(false); break;
          case "7": e.preventDefault(); setCurrentPage("claude-config"); setSidebarFocused(false); break;
          case "8": e.preventDefault(); setCurrentPage("external-files"); setSidebarFocused(false); break;
          case "9": e.preventDefault(); setCurrentPage("settings"); setSidebarFocused(false); break;
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      unlistenSearch.then((fn) => fn());
      unlistenClip.then((fn) => fn());
      unlistenQuickPasteOpenPage.then((fn) => fn());
    };
  }, [isDesktop, navigateAndFocus, sidebarFocused, shortcuts]);

  const handleExternalFileTargetConsumed = useCallback(() => {
    setExternalFileOpenTarget(null);
  }, []);

  const handleExternalImportResult = useCallback((result: ImportResult) => {
    const first = result.imported[0];
    if (!first) return;

    setEditorOpenTarget(null);
    setExternalFileOpenTarget(null);
    setOpenFilePath(null);
    setPendingOpenPath(first.dest_path);
    setCurrentPage("imports");
  }, [setPendingOpenPath]);

  const handleSetupComplete = useCallback((needsRemoteSync?: boolean) => {
    setInitialized(true);
    setCurrentPage("dashboard");
    mobilePageStackRef.current = [];
    if (needsRemoteSync) {
      void invoke("sync_remote_init").catch(() => {});
    }
  }, []);

  const handleOpenDroppedFiles = useCallback(async (paths: string[]) => {
    if (paths.length !== 1) {
      await notify("GitMemo", t("dropzone.openSingleOnly"));
      return false;
    }
    return routeExternalFile(paths[0]);
  }, [routeExternalFile, t]);

  const handleDropImportNavigate = useCallback((result: ImportResult) => {
    const first = result.imported[0];
    if (first) {
      setPendingOpenPath(first.dest_path);
    }
    setCurrentPage("imports");
  }, [setPendingOpenPath]);

  const dropZone = useMemo(
    () => (isDesktop ? <DropZone onOpenDroppedFiles={handleOpenDroppedFiles} onNavigateAfterImport={handleDropImportNavigate} /> : null),
    [isDesktop, handleOpenDroppedFiles, handleDropImportNavigate],
  );
  const showMobileTabBar = shouldShowMobileTabBar({ isMobile, mobileEditorChromeActive: mobileEditorActive });

  const pageContent = initialized === false && currentPage !== "settings" ? (
    <SetupWizard onComplete={handleSetupComplete} />
  ) : (
    <>
      {mountedPages.includes("dashboard") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "dashboard" ? "true" : "false"}><ErrorBoundary compact scope="仪表盘" resetKey={currentPage}><DashboardPage onNavigate={navigatePage} active={currentPage === "dashboard"} /></ErrorBoundary></div>}
      {mountedPages.includes("ai-records") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "ai-records" ? "true" : "false"}><ErrorBoundary compact scope="AI 记录" resetKey={currentPage}><AiRecordsPage active={currentPage === "ai-records"} onFocusSidebar={focusSidebar} enterTrigger={enterContentTrigger} registerMobileBackHandler={(handler) => registerMobileBackHandler("ai-records", handler)} /></ErrorBoundary></div>}
      {mountedPages.includes("notes") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "notes" ? "true" : "false"}><ErrorBoundary compact scope="笔记" resetKey={currentPage}><NotesPage active={currentPage === "notes"} focusTrigger={focusTrigger} onFocusSidebar={focusSidebar} enterTrigger={enterContentTrigger} registerMobileBackHandler={(handler) => registerMobileBackHandler("notes", handler)} /></ErrorBoundary></div>}
      {mountedPages.includes("clipboard") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "clipboard" ? "true" : "false"}><ErrorBoundary compact scope="剪贴板" resetKey={currentPage}><ClipboardPage active={currentPage === "clipboard"} onNavigate={navigatePage} onFocusSidebar={focusSidebar} enterTrigger={enterContentTrigger} registerMobileBackHandler={(handler) => registerMobileBackHandler("clipboard", handler)} /></ErrorBoundary></div>}
      {isDesktop && mountedPages.includes("vault") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "vault" ? "true" : "false"}><ErrorBoundary compact scope="保险箱" resetKey={currentPage}><VaultPage active={currentPage === "vault"} /></ErrorBoundary></div>}
      {mountedPages.includes("favorites") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "favorites" ? "true" : "false"}><ErrorBoundary compact scope="收藏" resetKey={currentPage}><FavoritesPage active={currentPage === "favorites"} registerMobileBackHandler={(handler) => registerMobileBackHandler("favorites", handler)} /></ErrorBoundary></div>}
      {isDesktop && mountedPages.includes("claude-config") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "claude-config" ? "true" : "false"}><ErrorBoundary compact scope="AI 配置" resetKey={currentPage}><ClaudeConfigPage active={currentPage === "claude-config"} onFocusSidebar={focusSidebar} enterTrigger={enterContentTrigger} /></ErrorBoundary></div>}
      {mountedPages.includes("imports") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "imports" ? "true" : "false"}><ErrorBoundary compact scope="导入" resetKey={currentPage}><ImportsPage onFocusSidebar={focusSidebar} enterTrigger={enterContentTrigger} active={currentPage === "imports"} registerMobileBackHandler={(handler) => registerMobileBackHandler("imports", handler)} /></ErrorBoundary></div>}
      {isDesktop && mountedPages.includes("editor-home") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "editor-home" ? "true" : "false"}><ErrorBoundary compact scope="本机目录" resetKey={currentPage}><EditorHomePage active={currentPage === "editor-home"} openTarget={editorOpenTarget} onOpenTargetConsumed={() => setEditorOpenTarget(null)} /></ErrorBoundary></div>}
      {isDesktop && mountedPages.includes("external-files") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "external-files" ? "true" : "false"}><ErrorBoundary compact scope="外部文件" resetKey={currentPage}><ExternalFilesPage active={currentPage === "external-files"} openTarget={externalFileOpenTarget} onOpenTargetConsumed={handleExternalFileTargetConsumed} onImportResult={handleExternalImportResult} /></ErrorBoundary></div>}
      {mountedPages.includes("search") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "search" ? "true" : "false"}><ErrorBoundary compact scope="搜索" resetKey={currentPage}><SearchPage active={currentPage === "search"} focusTrigger={focusTrigger} entryTrigger={searchEntryTrigger} openFilePath={openFilePath} onFileOpened={() => setOpenFilePath(null)} onNavigate={navigatePage} registerMobileBackHandler={(handler) => registerMobileBackHandler("search", handler)} /></ErrorBoundary></div>}
      {mountedPages.includes("settings") && <div className="gm-app-page-mount" data-markdown-visibility-mount="true" data-active={currentPage === "settings" ? "true" : "false"}><ErrorBoundary compact scope="设置" resetKey={currentPage}><SettingsPage onNavigate={navigatePage} active={currentPage === "settings"} registerMobileBackHandler={(handler) => registerMobileBackHandler("settings", handler)} /></ErrorBoundary></div>}
    </>
  );

  return (
    <div
      ref={shellRef}
      className="gm-app-shell"
      data-mobile={isMobile ? "true" : "false"}
      data-mobile-editor-chrome={mobileEditorActive ? "true" : "false"}
      onTouchStart={handleMobileTouchStart}
      onTouchMove={handleMobileTouchMove}
      onTouchEnd={handleMobileTouchEnd}
      onTouchCancel={handleMobileTouchCancel}
    >
      {isDesktop && initialized !== false && (
        <div className="gm-app-sidebar-shell" data-collapsed={sidebarCollapsed ? "true" : "false"}>
          {!sidebarCollapsed && (
            <Sidebar
              currentPage={currentPage}
              onNavigate={(p) => { setCurrentPage(p); setSidebarFocused(false); }}
              focused={sidebarFocused}
              syncing={sync.isSyncing}
              syncMsg={sync.message}
              syncFailed={sync.isFailed}
              hasSyncFailure={Boolean(sync.failure)}
              onShowSyncFailure={sync.openFailure}
              onSync={sync.triggerSync}
            />
          )}
          <button
            type="button"
            className="gm-layout-boundary-toggle gm-sidebar-boundary-toggle"
            onClick={toggleSidebarCollapsed}
            title={sidebarCollapsed ? "展开导航" : "收起导航"}
            aria-label={sidebarCollapsed ? "展开导航" : "收起导航"}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
          </button>
        </div>
      )}
      <main
        className="gm-app-main"
        data-sidebar-collapsed={isDesktop && sidebarCollapsed ? "true" : "false"}
        onClick={() => setSidebarFocused(false)}
      >
        {pageContent}
      </main>
      {showMobileTabBar && initialized !== false && (
        <BottomNav currentPage={currentPage} onNavigate={navigatePage} />
      )}
      {dropZone}
      <SyncFailureDialog
        open={sync.failureOpen}
        message={sync.failure}
        syncing={sync.isSyncing}
        onClose={sync.closeFailure}
        onRetry={sync.triggerSync}
      />
    </div>
  );
}

export default App;
