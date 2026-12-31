import { useEffect, useRef, useState } from "react";
import { useKeyboardShortcuts, usePage, type PageId } from "../../hooks";
import DropZoneOverlay from "./DropZoneOverlay";
import QuickPasteOverlay from "./QuickPasteOverlay";
import QuickSearchOverlay from "./QuickSearchOverlay";
import "./overlays.css";

type ActiveOverlay = "search" | "paste" | null;

interface DroppedBatch {
  id: number;
  files: File[];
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
  const [activeOverlay, setActiveOverlay] = useState<ActiveOverlay>(null);
  const [dropped, setDropped] = useState<DroppedBatch | null>(null);
  const dropSeqRef = useRef(0);
  const quickNoteTimerRef = useRef<number | null>(null);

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

  useKeyboardShortcuts([
    {
      shortcut: "CmdOrCtrl+K",
      allowInEditable: true,
      enabled: !dropOpen,
      handler: () => setActiveOverlay((current) => (current === "search" ? null : "search")),
    },
    {
      shortcut: "CmdOrCtrl+Shift+G",
      allowInEditable: true,
      enabled: !dropOpen,
      handler: () => setActiveOverlay("search"),
    },
    {
      shortcut: "CmdOrCtrl+Shift+P",
      allowInEditable: true,
      enabled: !dropOpen,
      handler: () => setActiveOverlay((current) => (current === "paste" ? null : "paste")),
    },
    {
      shortcut: "CmdOrCtrl+N",
      enabled: navigationEnabled,
      handler: handleQuickNote,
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
