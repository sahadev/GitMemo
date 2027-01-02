import { useEffect, useRef, useState } from "react";
import {
  parseShortcut,
  useContentDetail,
  useKeyboardShortcuts,
  usePage,
  useSettings,
  useToast,
  type PageId,
  usePendingOpenPath,
  usePendingExternalPath,
  useOverlayRequest,
  useImports,
  useNativeFileDrop,
  useRuntime,
  useExternalFiles,
} from "../../hooks";
import {
  focusMainWindow,
  listenGlobalShortcuts,
  listenQuickPasteNavigate,
  listenQuickPasteOpen,
} from "../../services/globalShortcuts";
import { appReady, listenSystemOpenFile } from "../../services";
import DropZoneOverlay from "./DropZoneOverlay";
import QuickPasteOverlay from "./QuickPasteOverlay";
import QuickSearchOverlay from "./QuickSearchOverlay";
import { pageForItem } from "./overlayUtils";
import "./overlays.css";
import { t } from "../../i18n";

type ActiveOverlay = "search" | "paste" | null;
type GlobalShortcutAction = "global_search" | "app_search" | "quick_note" | "quick_paste";

const GLOBAL_SHORTCUT_DEDUPE_MS = 250;
const PAGE_IDS: PageId[] = [
  "overview",
  "search",
  "notes",
  "conversations",
  "clips",
  "favorites",
  "imports",
  "config",
  "localfiles",
  "vault",
  "settings",
];

function isGlobalShortcutAction(value: string): value is GlobalShortcutAction {
  return (
    value === "global_search" ||
    value === "app_search" ||
    value === "quick_note" ||
    value === "quick_paste"
  );
}

function isPageId(value: unknown): value is PageId {
  return typeof value === "string" && (PAGE_IDS as string[]).includes(value);
}

interface DroppedBatch {
  id: number;
  files: File[];
}

const DEFAULT_GLOBAL_SHORTCUTS = {
  appSearch: "CmdOrCtrl+K",
  globalSearch: "CmdOrCtrl+Shift+G",
  quickNote: "CmdOrCtrl+N",
};

function effectiveShortcut(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  return parseShortcut(trimmed) ? trimmed : fallback;
}

const PAGE_SHORTCUTS: Array<{ shortcut: string; page: PageId }> = [
  { shortcut: "CmdOrCtrl+1", page: "overview" },
  { shortcut: "CmdOrCtrl+2", page: "notes" },
  { shortcut: "CmdOrCtrl+3", page: "conversations" },
  { shortcut: "CmdOrCtrl+4", page: "clips" },
  { shortcut: "CmdOrCtrl+5", page: "favorites" },
  { shortcut: "CmdOrCtrl+6", page: "imports" },
  { shortcut: "CmdOrCtrl+7", page: "config" },
  { shortcut: "CmdOrCtrl+8", page: "localfiles" },
  { shortcut: "CmdOrCtrl+9", page: "settings" },
];

/**
 * Mounted once by the app shell. Owns global keyboard shortcuts, the quick
 * search overlay, the Quick Paste overlay and the window file drop zone.
 * All fetched data comes from the shared hooks; only open/input state is local.
 */
export function GlobalOverlays() {
  const { setPage } = usePage();
  const { overlayRequest, consumeOverlayRequest } = useOverlayRequest();
  const { setPendingOpenPath } = usePendingOpenPath();
  const { setPendingExternalPath: setPendingExternal } = usePendingExternalPath();
  const { importPaths, importMarkdownPaths } = useImports();
  const { classifyExternalOpen } = useRuntime();
  const { addExternalFile } = useExternalFiles();
  const { showToast } = useToast();
  const { openContent } = useContentDetail();
  const { settings, status: settingsStatus, loadSettings } = useSettings();
  const [activeOverlay, setActiveOverlay] = useState<ActiveOverlay>(null);
  const [dropped, setDropped] = useState<DroppedBatch | null>(null);
  const dropSeqRef = useRef(0);
  const quickNoteTimerRef = useRef<number | null>(null);
  const lastActionAtRef = useRef<Record<string, number>>({});
  const triggerActionRef = useRef<(action: GlobalShortcutAction) => void>(() => {});

  useEffect(() => {
    if (settingsStatus === "idle") void loadSettings();
  }, [settingsStatus, loadSettings]);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const keep = (unlisten: () => void) => {
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    };
    const routeOpen = async (filePath: string) => {
      if (!filePath.trim()) return;
      try {
        const target = await classifyExternalOpen(filePath);
        if (target.kind === "sync" && target.relPath) {
          setPendingOpenPath(target.relPath);
          if (isPageId(target.page)) setPage(target.page);
        } else if (target.kind === "external-file") {
          const item = await addExternalFile(target.filePath);
          setPendingExternal(item.path);
          setPage("localfiles");
        } else {
          showToast(t("Unsupported file: {0}", target.filePath), { tone: "error" });
        }
      } catch (cause) {
        showToast(t("Open failed: {0}", cause instanceof Error ? cause.message : String(cause)), { tone: "error" });
      }
    };
    void listenSystemOpenFile((filePath) => {
      void routeOpen(filePath);
    })
      .then(keep)
      .catch(() => {});
    void appReady()
      .then((pending) => {
        for (const filePath of pending) void routeOpen(filePath);
      })
      .catch(() => {});
    return () => {
      disposed = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [addExternalFile, classifyExternalOpen, setPage, setPendingExternal, setPendingOpenPath, showToast]);

  useNativeFileDrop((paths) => {
    const isMarkdown = (path: string) => /\.(md|markdown|mdx|mdc)$/i.test(path);
    const markdown = paths.filter(isMarkdown);
    const other = paths.filter((path) => !isMarkdown(path));
    setActiveOverlay(null);
    setDropped(null);
    void (async () => {
      try {
        if (markdown.length > 0) {
          const result = await importMarkdownPaths(markdown);
          const message = result.message || t("Imported {0} Markdown file{1}", markdown.length, markdown.length === 1 ? "" : "s");
          showToast(message, { tone: "success" });
          if (other.length === 0) setPage("notes");
        }
        if (other.length > 0) {
          const result = await importPaths(other);
          const message = result.message || t("Imported {0} file{1}", other.length, other.length === 1 ? "" : "s");
          showToast(message, { tone: "success" });
          setPage("imports");
        }
      } catch (cause) {
        showToast(t("Import failed: {0}", cause instanceof Error ? cause.message : String(cause)), { tone: "error" });
      }
    })();
  });


  useEffect(() => {
    if (!overlayRequest) return;
    setActiveOverlay(overlayRequest);
    consumeOverlayRequest();
  }, [overlayRequest, consumeOverlayRequest]);

  useEffect(
    () => () => {
      if (quickNoteTimerRef.current !== null) window.clearTimeout(quickNoteTimerRef.current);
    },
    [],
  );

  /* Window-level file drag/drop: only prevent defaults when the drag carries files. */
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => {
      const types = event.dataTransfer?.types;
      return Boolean(types && Array.from(types).includes("Files"));
    };
    const handleDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
    };
    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const handleDragLeave = () => {
      depth = Math.max(0, depth - 1);
    };
    const handleDrop = (event: DragEvent) => {
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length === 0) {
        depth = 0;
        return;
      }
      event.preventDefault();
      depth = 0;
      dropSeqRef.current += 1;
      setActiveOverlay(null);
      setDropped({ id: dropSeqRef.current, files });
    };

    window.addEventListener("dragenter", handleDragEnter);
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("dragleave", handleDragLeave);
    window.addEventListener("drop", handleDrop);
    return () => {
      window.removeEventListener("dragenter", handleDragEnter);
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("dragleave", handleDragLeave);
      window.removeEventListener("drop", handleDrop);
    };
  }, []);

  const dropOpen = dropped !== null;
  const overlayOpen = activeOverlay !== null;
  const navigationEnabled = !dropOpen && !overlayOpen;

  function handleQuickNote() {
    setPage("overview");
    if (quickNoteTimerRef.current !== null) window.clearTimeout(quickNoteTimerRef.current);
    quickNoteTimerRef.current = window.setTimeout(() => {
      quickNoteTimerRef.current = null;
      const element = document.getElementById("quick-note-input");
      if (!(element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement)) return;
      if (element.disabled || element.hidden || element.offsetParent === null) return;
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: "nearest" });
    }, 80);
  }

  function performAction(action: GlobalShortcutAction) {
    switch (action) {
      case "app_search":
        if (dropOpen) return;
        setActiveOverlay((current) => (current === "search" ? null : "search"));
        return;
      case "global_search":
        if (dropOpen) return;
        setActiveOverlay("search");
        return;
      case "quick_paste":
        if (dropOpen) return;
        setActiveOverlay((current) => (current === "paste" ? null : "paste"));
        return;
      case "quick_note":
        if (dropOpen || activeOverlay !== null) return;
        handleQuickNote();
        return;
    }
  }

  /**
   * Shared entry point for in-app keyboard shortcuts and system-wide shortcut
   * events. Dedupes identical actions fired close together (e.g. a keydown and
   * a global-shortcut event for the same key press).
   */
  function triggerAction(action: GlobalShortcutAction) {
    const now = Date.now();
    const last = lastActionAtRef.current[action] ?? 0;
    if (now - last < GLOBAL_SHORTCUT_DEDUPE_MS) return;
    lastActionAtRef.current[action] = now;
    performAction(action);
  }
  triggerActionRef.current = triggerAction;

  /* System-wide shortcuts and standalone Quick Paste actions forwarded to main. */
  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const keep = (unlisten: () => void) => {
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    };

    void listenGlobalShortcuts((action) => {
      if (!isGlobalShortcutAction(action)) return;
      triggerActionRef.current(action);
    })
      .then(keep)
      .catch((cause: unknown) => {
        console.error("[gitmemo] failed to listen for global shortcuts", cause);
      });

    void listenQuickPasteOpen((payload) => {
      const page = isPageId(payload.page) ? payload.page : pageForItem({ path: payload.path });
      setActiveOverlay(null);
      setPendingOpenPath(payload.path);
      setPage(page);
      void openContent(payload.path);
      void focusMainWindow().catch(() => {});
    })
      .then(keep)
      .catch((cause: unknown) => {
        console.error("[gitmemo] failed to listen for quick paste results", cause);
      });

    void listenQuickPasteNavigate((payload) => {
      if (!isPageId(payload.page)) return;
      setActiveOverlay(null);
      setPage(payload.page);
      void focusMainWindow().catch(() => {});
    })
      .then(keep)
      .catch((cause: unknown) => {
        console.error("[gitmemo] failed to listen for quick paste navigation", cause);
      });

    return () => {
      disposed = true;
      unlisteners.splice(0).forEach((unlisten) => unlisten());
    };
  }, [openContent, setPage]);

  const appSearchShortcut = effectiveShortcut(
    settings?.shortcuts.appSearch,
    DEFAULT_GLOBAL_SHORTCUTS.appSearch,
  );
  const globalSearchShortcut = effectiveShortcut(
    settings?.shortcuts.globalSearch,
    DEFAULT_GLOBAL_SHORTCUTS.globalSearch,
  );
  const quickNoteShortcut = effectiveShortcut(
    settings?.shortcuts.quickNote,
    DEFAULT_GLOBAL_SHORTCUTS.quickNote,
  );

  useKeyboardShortcuts([
    {
      shortcut: appSearchShortcut,
      allowInEditable: true,
      enabled: !dropOpen,
      handler: () => triggerAction("app_search"),
    },
    {
      shortcut: globalSearchShortcut,
      allowInEditable: true,
      enabled: !dropOpen,
      handler: () => triggerAction("global_search"),
    },
    {
      shortcut: "CmdOrCtrl+Shift+P",
      allowInEditable: true,
      enabled: !dropOpen,
      handler: () => triggerAction("quick_paste"),
    },
    {
      shortcut: quickNoteShortcut,
      enabled: navigationEnabled,
      handler: () => triggerAction("quick_note"),
    },
    ...PAGE_SHORTCUTS.map(({ shortcut, page }) => ({
      shortcut,
      enabled: navigationEnabled,
      handler: () => setPage(page),
    })),
    {
      shortcut: "CmdOrCtrl+,",
      enabled: navigationEnabled,
      handler: () => setPage("settings"),
    },
  ]);

  return (
    <>
      {activeOverlay === "search" ? <QuickSearchOverlay onClose={() => setActiveOverlay(null)} /> : null}
      {activeOverlay === "paste" ? <QuickPasteOverlay onClose={() => setActiveOverlay(null)} /> : null}
      {dropped ? (
        <DropZoneOverlay
          key={dropped.id}
          files={dropped.files}
          onClose={() => setDropped(null)}
        />
      ) : null}
    </>
  );
}

export default GlobalOverlays;
