import { useEffect, useMemo, useRef, useState } from "react";
import ContentModal from "../components/content/ContentModal";
import PrintDocument from "../components/content/PrintDocument";
import Markdown from "../components/content/Markdown";
import {
  Badge,
  Button,
  CheckIcon,
  CopyIcon,
  Dialog,
  EditIcon,
  EmptyState,
  ExportIcon,
  EyeIcon,
  FilesIcon,
  FolderIcon,
  ImportIcon,
  Input,
  MoreIcon,
  NoteIcon,
  PlusIcon,
  RefreshIcon,
  SaveIcon,
  Spinner,
  SplitIcon,
  StarIcon,
  Textarea,
  TrashIcon,
  XIcon,
} from "../components/ui";
import {
  useClickOutside,
  useEditorWorkspace,
  useExternalFiles,
  useImports,
  useKeyboardShortcuts,
  useMenuKeyboardNav,
  usePlatformFlags,
  useTimedCopy,
  useToast,
  type EditorDirEntry,
  type ExternalFileItem,
  useShortcutSettings,
  useDocumentPrint,
  usePendingExternalPath,
  useExternalFileWatcher,
} from "../hooks";
import "./localfiles.css";
import { t } from "../i18n";
import { formatMonthDay } from "../utils/datetime";

const ROOT_ORDER = ["anonymous", "claude", "cursor", "codex"];
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "avif"]);

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error.trim();
  return t("Something went wrong");
}

function fileExtension(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

function isMarkdownPath(path: string): boolean {
  return ["md", "markdown", "mdx", "mdc"].includes(fileExtension(path));
}

function fileBadge(path: string): { label: string; className: string } {
  const ext = fileExtension(path);
  if (!ext) return { label: t("FILE"), className: "" };
  if (ext === "md" || ext === "markdown") return { label: "MD", className: "code" };
  if (ext === "mdx") return { label: "MDX", className: "code" };
  if (ext === "mdc") return { label: "MDC", className: "code" };
  if (ext === "txt") return { label: "TXT", className: "doc" };
  if (ext === "pdf") return { label: "PDF", className: "pdf" };
  if (IMAGE_EXTENSIONS.has(ext)) return { label: ext.toUpperCase().slice(0, 4), className: "img" };
  return { label: ext.toUpperCase().slice(0, 4), className: "code" };
}

function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  if (!trimmed) return path;
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}

function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatShortDate(value?: string | null): string {
  const date = parseDate(value);
  if (!date) return "—";
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((todayStart - dateStart) / 86400000);
  if (dayDiff === 0) {
    return t("Today {0}", date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
  }
  if (dayDiff === 1) return t("Yesterday");
  const sameYear = date.getFullYear() === now.getFullYear();
  return formatMonthDay(date, { year: !sameYear });
}

function formatLongDate(value?: string | null): string {
  const date = parseDate(value);
  if (!date) return "—";
  return formatMonthDay(date, { year: true, time: true });
}

function formatFileSize(bytes?: number | null): string {
  if (bytes == null || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function joinRel(dir: string, child: string): string {
  const base = dir.trim().replace(/^\/+|\/+$/g, "");
  const next = child.trim().replace(/^\/+|\/+$/g, "");
  if (!base) return next;
  if (!next) return base;
  return `${base}/${next}`;
}

function parentRel(rel: string): string {
  const parts = rel.split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
}

function stripWindowsExtendedPath(path: string): string {
  if (!path) return path;
  if (path.startsWith("\\\\?\\UNC\\")) return `\\${path.slice(8)}`;
  if (path.startsWith("\\\\?\\")) return path.slice(4);
  return path;
}

function absoluteDisplayPath(rootPath: string | undefined, rel: string): string {
  if (!rootPath) return rel;
  const cleanRoot = stripWindowsExtendedPath(rootPath);
  const sep = cleanRoot.includes("\\") && !cleanRoot.includes("/") ? "\\" : "/";
  const base = cleanRoot.replace(/[\\/]+$/, "");
  const child = rel ? rel.replace(/\\/g, "/").split("/").join(sep) : "";
  if (!child) return base || cleanRoot;
  return base ? `${base}${sep}${child}` : `${sep}${child}`;
}

function validateRelativeInput(value: string): string | null {
  const trimmed = value.trim().replace(/\\/g, "/");
  if (!trimmed) return null;
  if (trimmed.startsWith("/") || /^[A-Za-z]:/.test(trimmed)) {
    return t("Use a path relative to the current folder, not an absolute path.");
  }
  const parts = trimmed.split("/");
  if (parts.some((part) => part === "." || part === "..")) {
    return t("A path can't contain . or .. segments.");
  }
  if (parts.some((part) => !part.trim())) {
    return t("A path can't contain empty segments.");
  }
  return null;
}

function fileErrorCopy(
  error: string | null,
  kind: "external" | "editor",
): { title: string; message: string } {
  const msg = error ?? "";
  if (/too large|max 8\s*MB/i.test(msg)) {
    return {
      title: t("File is too large to preview"),
      message:
        t("Files larger than 8 MB open in an external editor. Use Reveal to open the file outside GitMemo."),
    };
  }
  if (/not found|no such file|os error 2/i.test(msg)) {
    return {
      title: t("File not found"),
      message:
        kind === "external"
          ? t("GitMemo can't find this file on disk. It may have been moved or deleted — GitMemo never deletes files on disk.")
          : t("This file no longer exists on disk. Refresh the folder to see its current contents."),
    };
  }
  if (/unsupported file type/i.test(msg)) {
    return {
      title: t("Unsupported file type"),
      message:
        t("Only Markdown and plain text files (.md, .markdown, .mdx, .mdc, .txt) can be opened as external files."),
    };
  }
  return {
    title: t("Couldn't open this file"),
    message:
      kind === "external"
        ? t("The file could not be read from disk. Check that it still exists, then reload from disk.")
        : t("The file could not be read from the editor workspace. Refresh the folder and try again."),
  };
}

function localizedRootLabel(root: { id: string; label: string }): string {
  if (root.id === "anonymous") return t("Anonymous");
  return root.label;
}

export default function LocalFilesPage() {
  const printDocument = useDocumentPrint();
  const shortcuts = useShortcutSettings();
  const external = useExternalFiles();
  const editor = useEditorWorkspace();
  const { importPaths, importMarkdownPaths, importing } = useImports();
  const { showToast } = useToast();
  const { pendingExternalPath, consumePendingExternalPath } = usePendingExternalPath();
  const platform = usePlatformFlags();
  const { copied, copyText } = useTimedCopy<"external-path" | "editor-path">({ resetDelay: 1500 });

  const revealLabel =
    platform.os === "windows"
      ? t("Reveal in File Explorer")
      : platform.os === "macos"
        ? t("Reveal in Finder")
        : t("Reveal in file manager");

  /* Page-level chrome */
  const [refreshingAll, setRefreshingAll] = useState(false);

  /* External files: add dialog, bulk actions, detail editor */
  const [addOpen, setAddOpen] = useState(false);
  const [addPath, setAddPath] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [externalBusy, setExternalBusy] = useState<string | null>(null);
  const [extEditing, setExtEditing] = useState(false);
  const [extSplit, setExtSplit] = useState(false);
  const [extDraft, setExtDraft] = useState("");
  const [extSaving, setExtSaving] = useState(false);
  const [extSaveError, setExtSaveError] = useState<string | null>(null);
  const [extWatcherChanged, setExtWatcherChanged] = useState(false);
  const [edWatcherChanged, setEdWatcherChanged] = useState(false);
  const [discardConfirm, setDiscardConfirm] = useState<null | { kind: "external" | "editor"; action: () => void }>(null);
  const [extMoreOpen, setExtMoreOpen] = useState(false);
  const extMenuAnchorRef = useRef<HTMLDivElement | null>(null);
  const extMenuRef = useMenuKeyboardNav(extMoreOpen, () => setExtMoreOpen(false));
  useClickOutside(extMenuAnchorRef, () => setExtMoreOpen(false), extMoreOpen);

  /* Editor workspace: create dialogs, delete confirm, file editor */
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderError, setFolderError] = useState<string | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [fileDialogOpen, setFileDialogOpen] = useState(false);
  const [fileName, setFileName] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [creatingFile, setCreatingFile] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ path: string; display: string; name: string } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [edEditing, setEdEditing] = useState(false);
  const [edSplit, setEdSplit] = useState(false);
  const [edDraft, setEdDraft] = useState("");
  const [edSaving, setEdSaving] = useState(false);
  const [edSaveError, setEdSaveError] = useState<string | null>(null);
  const [edMoreOpen, setEdMoreOpen] = useState(false);
  const edMenuAnchorRef = useRef<HTMLDivElement | null>(null);
  const edMenuRef = useMenuKeyboardNav(edMoreOpen, () => setEdMoreOpen(false));
  useClickOutside(edMenuAnchorRef, () => setEdMoreOpen(false), edMoreOpen);

  /* Page bootstrap: load both domains once; everything else is manual refresh. */
  useEffect(() => {
    void external.load();
  }, [external.load]);

  useEffect(() => {
    void editor.loadEditorRoots();
  }, [editor.loadEditorRoots]);

  const addExternalFileAction = external.addExternalFile;
  const openExternalFileAction = external.openExternalFile;
  useEffect(() => {
    if (!pendingExternalPath) return;
    const target = pendingExternalPath;
    consumePendingExternalPath();
    void (async () => {
      try {
        const item = await addExternalFileAction(target);
        void openExternalFileAction(item.path);
      } catch (error) {
        showToast(t("Could not open file: {0}", errorMessage(error)), { tone: "error" });
      }
    })();
  }, [pendingExternalPath, consumePendingExternalPath, addExternalFileAction, openExternalFileAction, showToast]);

  useEffect(
    () => () => {
      external.closeExternalFile();
      editor.closeEditorFile();
    },
    [external.closeExternalFile, editor.closeEditorFile],
  );

  useEffect(() => {
    setExtEditing(false);
    setExtSplit(false);
    setExtDraft("");
    setExtSaveError(null);
    setExtWatcherChanged(false);
    setExtMoreOpen(false);
  }, [external.path]);

  useEffect(() => {
    setEdEditing(false);
    setEdSplit(false);
    setEdDraft("");
    setEdSaveError(null);
    setEdWatcherChanged(false);
    setEdMoreOpen(false);
  }, [editor.selectedFile.root, editor.selectedFile.rel]);

  /* Derived external file detail state (no fetched data copied into local state). */
  const missingCount = useMemo(
    () => external.items.filter((item) => !item.exists).length,
    [external.items],
  );
  const externalInitialLoading =
    (external.loading || external.status === "idle") && external.items.length === 0;
  const extModalOpen = Boolean(external.path);
  const extPath = external.path ?? "";
  const extDetail = external.detail;
  const extItem = extPath ? external.items.find((item) => item.path === extPath) ?? null : null;
  const extName = basename(extPath) || extItem?.name || t("External file");
  const extIsMarkdown = isMarkdownPath(extPath || extItem?.name || "");
  const extCanEdit = Boolean(extDetail) && !external.detailLoading;
  const extDiskChanged = Boolean(
    extDetail &&
      extItem &&
      extItem.exists &&
      extItem.modifiedAt &&
      extDetail.modifiedAt &&
      extItem.modifiedAt !== extDetail.modifiedAt,
  );
  const extDiskStale = extDiskChanged || extWatcherChanged;
  const extErrorCopy = fileErrorCopy(external.detailError, "external");
  const extRemoving = Boolean(extPath) && externalBusy === `remove:${extPath}`;
  const canExportExternalPdf = Boolean(extDetail);

  /* Derived editor workspace state. */
  const orderedRoots = useMemo(() => {
    const rank = (id: string) => {
      const index = ROOT_ORDER.indexOf(id);
      return index === -1 ? ROOT_ORDER.length : index;
    };
    return [...editor.roots].sort((a, b) => rank(a.id) - rank(b.id));
  }, [editor.roots]);

  const rootsInitialLoading =
    (editor.rootsLoading || editor.rootsStatus === "idle") && editor.roots.length === 0;
  const currentRoot = editor.roots.find((root) => root.id === editor.root) ?? null;
  const rootUnavailable = Boolean(currentRoot && !currentRoot.exists);
  const canCreateInRoot = Boolean(currentRoot?.exists);
  const rootSegments = editor.rel ? editor.rel.split("/").filter(Boolean) : [];
  const rootLabel = currentRoot ? localizedRootLabel(currentRoot) : editor.root ?? t("Workspace");
  const crumbs: Array<{ label: string; rel: string; title: string }> = [
    { label: rootLabel, rel: "", title: currentRoot?.path ?? rootLabel },
    ...rootSegments.map((segment, index) => {
      const rel = rootSegments.slice(0, index + 1).join("/");
      return { label: segment, rel, title: rel };
    }),
  ];
  const currentDirAbs = currentRoot ? absoluteDisplayPath(currentRoot.path, editor.rel) : "";

  const sf = editor.selectedFile;
  const sfRel = sf.rel ?? "";
  const editorModalOpen = Boolean(sf.rel) && sf.status !== "idle";
  const sfRoot = editor.roots.find((root) => root.id === sf.root) ?? (sf.root ? null : currentRoot);
  const sfRootLabel = sfRoot ? localizedRootLabel(sfRoot) : sf.root ?? editor.root ?? t("Workspace");
  const sfAbsPath = sf.absPath ?? (sfRoot ? absoluteDisplayPath(sfRoot.path, sfRel) : sfRel);
  const sfName = basename(sfRel) || t("Editor file");
  const sfIsMarkdown = isMarkdownPath(sfRel);
  const sfEntry = editor.entries.find((entry) => !entry.isDir && entry.path === sfRel) ?? null;
  const editorCanEdit = sf.status === "ready" && !sf.binary && Boolean(sfRel);
  const sfErrorCopy = fileErrorCopy(sf.error, "editor");
  const canExportEditorPdf = sf.status === "ready" && !sf.binary;
  const canAutoAllocateFile = editor.root === "anonymous" && editor.rel === "";

  useExternalFileWatcher(extModalOpen ? extPath : null, extModalOpen, (event) => {
    if (event.filePath !== extPath) return;
    setExtWatcherChanged(true);
    if (!extEditing) void external.refresh();
  });

  useExternalFileWatcher(
    editorModalOpen && sf.status === "ready" ? sfAbsPath : null,
    editorModalOpen && sf.status === "ready",
    (event) => {
      if (event.filePath === sfAbsPath) setEdWatcherChanged(true);
    },
  );

  /* ---------------------------- Header refresh --------------------------- */
  async function handleRefreshAll() {
    if (refreshingAll) return;
    setRefreshingAll(true);
    try {
      await Promise.all([external.refresh(), editor.loadEditorRoots()]);
    } finally {
      setRefreshingAll(false);
    }
  }

  /* ---------------------------- External files --------------------------- */
  async function handleRefreshExternal() {
    await external.refresh();
  }

  function openAddExternalDialog() {
    setAddPath("");
    setAddError(null);
    setAddOpen(true);
  }

  function closeAddExternalDialog() {
    if (adding) return;
    setAddOpen(false);
    setAddError(null);
  }

  async function handlePickExternalFile() {
    if (adding) return;
    try {
      const picked = await external.pickExternalFile();
      if (picked) {
        setAddPath(picked);
        setAddError(null);
      }
    } catch (error) {
      setAddError(errorMessage(error));
    }
  }

  async function handleToggleExternalStar(item: ExternalFileItem) {
    try {
      const next = !item.starred;
      await external.setExternalStarred(item.path, next);
      showToast(next ? t("Added to favorites") : t("Removed from favorites"));
    } catch (error) {
      showToast(t("Could not update favorite: {0}", errorMessage(error)), { tone: "error" });
    }
  }

  async function handleAddExternalSubmit() {
    if (adding) return;
    const trimmed = addPath.trim();
    if (!trimmed) {
      setAddError(t("Enter the absolute path to a Markdown or text file."));
      return;
    }
    if (!/^(\/|[A-Za-z]:[\\/])/.test(trimmed)) {
      setAddError(t("Use an absolute path (starting with / or a drive letter)."));
      return;
    }
    setAdding(true);
    setAddError(null);
    try {
      const item = await external.addExternalFile(trimmed);
      setAddOpen(false);
      setAddPath("");
      setAddError(null);
      showToast(t("Added {0}", item.name), { tone: "success" });
      void external.openExternalFile(item.path);
    } catch (error) {
      const message = errorMessage(error);
      setAddError(message);
      showToast(t("Could not open file: {0}", message), { tone: "error" });
    } finally {
      setAdding(false);
    }
  }

  async function handleClearMissing() {
    if (missingCount === 0 || externalBusy) return;
    const removed = missingCount;
    setExternalBusy("clear-missing");
    try {
      await external.clearMissingExternalFiles();
      showToast(t("Cleared {0} missing {1} from the list", removed, removed === 1 ? "file" : "files"), {
        tone: "success",
      });
    } catch (error) {
      showToast(t("Could not clear missing files: {0}", errorMessage(error)), { tone: "error" });
    } finally {
      setExternalBusy(null);
    }
  }

  async function handleClearAllConfirm() {
    if (clearingAll) return;
    setClearingAll(true);
    try {
      await external.clearExternalFiles();
      setClearAllOpen(false);
      showToast(t("External files list cleared · disk files untouched"), { tone: "success" });
    } catch (error) {
      showToast(t("Could not clear the list: {0}", errorMessage(error)), { tone: "error" });
    } finally {
      setClearingAll(false);
    }
  }

  function handleOpenExternal(item: ExternalFileItem) {
    setExtMoreOpen(false);
    void external.openExternalFile(item.path);
  }

  async function handleRemoveExternal(path: string) {
    if (!path || externalBusy) return;
    setExternalBusy(`remove:${path}`);
    try {
      await external.removeExternalFile(path);
      showToast(t("Removed from list · file on disk untouched"), { tone: "success" });
    } catch (error) {
      showToast(t("Could not remove file: {0}", errorMessage(error)), { tone: "error" });
    } finally {
      setExternalBusy(null);
    }
  }

  async function handleRevealExternal(path: string) {
    if (!path) return;
    try {
      await external.revealPath(path);
    } catch (error) {
      showToast(t("Could not reveal file: {0}", errorMessage(error)), { tone: "error" });
    }
  }

  async function handleCopyExternalPath(path: string) {
    if (!path) return;
    const ok = await copyText(path, "external-path");
    if (ok) showToast(t("Path copied"), { tone: "success" });
  }

  function handleReloadExternal() {
    if (!extPath || external.detailLoading) return;
    void external.openExternalFile(extPath);
  }

  function startExternalEdit() {
    if (!external.detail || !extCanEdit) return;
    setExtDraft(external.detail.content);
    setExtEditing(true);
    setExtSplit(false);
    setExtSaveError(null);
    setExtMoreOpen(false);
  }

  function cancelExternalEdit() {
    if (!extEditing) return;
    setExtEditing(false);
    setExtSplit(false);
    setExtDraft("");
    setExtSaveError(null);
    showToast(t("Back to preview · changes discarded"));
  }

  async function saveExternalEdit() {
    if (!extEditing || extSaving) return;
    setExtSaving(true);
    setExtSaveError(null);
    try {
      await external.saveExternalFileDetail(extDraft);
      setExtEditing(false);
      setExtSplit(false);
      setExtDraft("");
      setExtSaveError(null);
      showToast(t("File saved"), { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setExtSaveError(message);
      showToast(t("Save failed: {0}", message), { tone: "error" });
    } finally {
      setExtSaving(false);
    }
  }

  function finishExternalClose() {
    setExtEditing(false);
    setExtSplit(false);
    setExtDraft("");
    setExtSaveError(null);
    setExtMoreOpen(false);
    external.closeExternalFile();
  }

  function handleExternalModalClose() {
    if (extMoreOpen) {
      setExtMoreOpen(false);
      return;
    }
    if (extSaving) return;
    if (extEditing) {
      if (extDetail && extDraft !== extDetail.content) {
        setDiscardConfirm({ kind: "external", action: finishExternalClose });
        return;
      }
      cancelExternalEdit();
      return;
    }
    finishExternalClose();
  }

  async function handleImportExternal() {
    if (importing) return;
    const path = extDetail?.path ?? extPath;
    if (!path) return;
    const asMarkdown = /\.(md|markdown)$/i.test(path);
    try {
      const result = asMarkdown ? await importMarkdownPaths([path]) : await importPaths([path]);
      const importedCount = result.imported.length;
      const rejectedCount = result.rejected.length;
      if (importedCount > 0) {
        await external.refresh();
        const names = result.imported.map((file) => file.originalName || file.destPath).join(", ");
        if (rejectedCount > 0) {
          const reasons = result.rejected
            .map((entry) => `${entry.fileName || entry.path}: ${entry.reason}`)
            .join("; ");
          showToast(t("Imported {0} · {1} rejected: {2}", names, rejectedCount, reasons), {
            duration: 5200,
          });
        } else {
          showToast(t("Imported to GitMemo · {0}", names), { tone: "success", duration: 3200 });
        }
      } else if (rejectedCount > 0) {
        const reasons = result.rejected
          .map((entry) => `${entry.fileName || entry.path}: ${entry.reason}`)
          .join("; ");
        showToast(t("Import rejected: {0}", reasons), { tone: "error", duration: 5200 });
      } else {
        showToast(result.message || t("Nothing imported"));
      }
    } catch (error) {
      showToast(t("Import failed: {0}", errorMessage(error)), { tone: "error", duration: 4800 });
    }
  }

  function handleExportPdf() {
    if (typeof window.print !== "function") {
      showToast(t("Printing is not available in this environment"), { tone: "error" });
      return;
    }
    showToast(t("Opening print dialog · choose Save as PDF"));
    window.setTimeout(() => {
      try {
        void printDocument();
      } catch (error) {
        showToast(t("Could not open print dialog: {0}", errorMessage(error)), { tone: "error" });
      }
    }, 60);
  }

  /* --------------------------- Editor workspace -------------------------- */
  async function handleSelectEditorRoot(rootId: string) {
    try {
      await editor.selectEditorRoot(rootId);
    } catch (error) {
      showToast(t("Could not switch root: {0}", errorMessage(error)), { tone: "error" });
    }
  }

  async function navigateEditorDir(rel: string) {
    if (!editor.root) return;
    try {
      await editor.openEditorDirectory(rel);
    } catch (error) {
      showToast(t("Could not open folder: {0}", errorMessage(error)), { tone: "error" });
    }
  }

  async function handleEditorUp() {
    if (!editor.rel) return;
    await navigateEditorDir(parentRel(editor.rel));
  }

  async function handleRefreshDirectory() {
    try {
      await editor.refreshEditorDirectory();
    } catch (error) {
      showToast(t("Could not refresh folder: {0}", errorMessage(error)), { tone: "error" });
    }
  }

  function handleOpenEditorEntry(entry: EditorDirEntry) {
    if (entry.isDir) {
      void navigateEditorDir(entry.path);
      return;
    }
    void editor.openEditorFile(entry.path);
  }

  async function handleRevealEditor(rel: string) {
    if (!rel) return;
    try {
      await editor.revealEditorFile(rel);
    } catch (error) {
      showToast(t("Could not reveal file: {0}", errorMessage(error)), { tone: "error" });
    }
  }

  async function handleCopyEditorPath(rel: string, absFallback?: string) {
    if (!rel && !absFallback) return;
    let abs = absFallback?.trim() ?? "";
    if (!abs) {
      try {
        abs = await editor.resolveEditorFileAbs(rel);
      } catch (error) {
        showToast(t("Could not resolve path: {0}", errorMessage(error)), { tone: "error" });
        return;
      }
    }
    const ok = await copyText(abs, "editor-path");
    if (ok) showToast(t("Absolute path copied"), { tone: "success" });
  }

  function openNewFolderDialog() {
    setFolderName("");
    setFolderError(null);
    setFolderDialogOpen(true);
  }

  function closeNewFolderDialog() {
    if (creatingFolder) return;
    setFolderDialogOpen(false);
    setFolderError(null);
  }

  async function handleCreateFolder() {
    if (creatingFolder) return;
    const raw = folderName.trim();
    if (!raw) {
      setFolderError(t("Enter a folder name."));
      return;
    }
    const validation = validateRelativeInput(raw);
    if (validation) {
      setFolderError(validation);
      return;
    }
    const target = joinRel(editor.rel, raw);
    setCreatingFolder(true);
    setFolderError(null);
    try {
      const result = await editor.createEditorDirectory(target);
      setFolderDialogOpen(false);
      setFolderName("");
      setFolderError(null);
      showToast(t("Created folder {0}", result.rel), { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setFolderError(message);
      showToast(t("Could not create folder: {0}", message), { tone: "error" });
    } finally {
      setCreatingFolder(false);
    }
  }

  function openNewFileDialog() {
    setFileName("");
    setFileContent("");
    setFileError(null);
    setFileDialogOpen(true);
  }

  function closeNewFileDialog() {
    if (creatingFile) return;
    setFileDialogOpen(false);
    setFileError(null);
  }

  async function handleCreateFile() {
    if (creatingFile) return;
    const raw = fileName.trim();
    let target = "";
    if (!raw) {
      if (!canAutoAllocateFile) {
        setFileError(t("Enter a file name."));
        return;
      }
      target = "";
    } else {
      const validation = validateRelativeInput(raw);
      if (validation) {
        setFileError(validation);
        return;
      }
      target = joinRel(editor.rel, raw);
    }
    setCreatingFile(true);
    setFileError(null);
    try {
      const result = await editor.createEditorFile(
        target,
        fileContent.length > 0 ? fileContent : undefined,
      );
      setFileDialogOpen(false);
      setFileName("");
      setFileContent("");
      setFileError(null);
      showToast(t("Created {0}", result.rel), { tone: "success" });
      void editor.openEditorFile(result.rel);
    } catch (error) {
      const message = errorMessage(error);
      setFileError(message);
      showToast(t("Could not create file: {0}", message), { tone: "error" });
    } finally {
      setCreatingFile(false);
    }
  }

  function openDeleteDialogForEntry(entry: EditorDirEntry) {
    if (entry.isDir) return;
    setDeleteError(null);
    setDeleteTarget({
      path: entry.path,
      display: absoluteDisplayPath(currentRoot?.path, entry.path),
      name: entry.name,
    });
  }

  function openDeleteDialogForSelectedFile() {
    if (!sfRel) return;
    setDeleteError(null);
    setDeleteTarget({ path: sfRel, display: sfAbsPath, name: sfName });
  }

  function closeDeleteDialog() {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteError(null);
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    setDeleting(true);
    setDeleteError(null);
    try {
      await editor.deleteEditorFile(target.path);
      setDeleteTarget(null);
      setDeleteError(null);
      showToast(t("Deleted {0}", target.name), { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setDeleteError(message);
      showToast(t("Delete failed: {0}", message), { tone: "error" });
    } finally {
      setDeleting(false);
    }
  }

  function handleReloadEditorFile() {
    if (!sfRel) return;
    void editor.openEditorFile(sfRel);
  }

  function startEditorEdit() {
    if (!editorCanEdit) return;
    setEdDraft(sf.content);
    setEdEditing(true);
    setEdSplit(false);
    setEdSaveError(null);
    setEdMoreOpen(false);
  }

  function cancelEditorEdit() {
    if (!edEditing) return;
    setEdEditing(false);
    setEdSplit(false);
    setEdDraft("");
    setEdSaveError(null);
    showToast(t("Back to preview · changes discarded"));
  }

  async function saveEditorEdit() {
    if (!edEditing || edSaving) return;
    setEdSaving(true);
    setEdSaveError(null);
    try {
      await editor.saveEditorFileDetail(edDraft);
      setEdEditing(false);
      setEdSplit(false);
      setEdDraft("");
      setEdSaveError(null);
      showToast(t("File saved"), { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setEdSaveError(message);
      showToast(t("Save failed: {0}", message), { tone: "error" });
    } finally {
      setEdSaving(false);
    }
  }

  function finishEditorClose() {
    setEdEditing(false);
    setEdSplit(false);
    setEdDraft("");
    setEdSaveError(null);
    setEdMoreOpen(false);
    editor.closeEditorFile();
  }

  function handleEditorModalClose() {
    if (deleteTarget) {
      closeDeleteDialog();
      return;
    }
    if (edMoreOpen) {
      setEdMoreOpen(false);
      return;
    }
    if (edSaving) return;
    if (edEditing) {
      if (edDraft !== sf.content) {
        setDiscardConfirm({ kind: "editor", action: finishEditorClose });
        return;
      }
      cancelEditorEdit();
      return;
    }
    finishEditorClose();
  }

  function moveLocalRowFocus(delta: number) {
    const rows = Array.from(
      document.querySelectorAll<HTMLElement>('.page-keepalive[aria-hidden="false"] .localfiles-row-main'),
    );
    if (rows.length === 0) return;
    const current = rows.indexOf(document.activeElement as HTMLElement);
    const next =
      current === -1
        ? delta > 0
          ? 0
          : rows.length - 1
        : Math.min(rows.length - 1, Math.max(0, current + delta));
    rows[next]?.focus({ preventScroll: true });
    rows[next]?.scrollIntoView({ block: "nearest" });
  }

  useKeyboardShortcuts(
    [
      {
        shortcut: "ArrowDown",
        handler: () => moveLocalRowFocus(1),
      },
      {
        shortcut: "ArrowUp",
        handler: () => moveLocalRowFocus(-1),
      },
    ],
    {
      enabled:
        !extModalOpen &&
        !editorModalOpen &&
        !addOpen &&
        !clearAllOpen &&
        !folderDialogOpen &&
        !fileDialogOpen &&
        !deleteTarget,
    },
  );

  useKeyboardShortcuts(
    [
      {
        shortcut: "CmdOrCtrl+S",
        handler: () => {
          void saveExternalEdit();
        },
        enabled: extModalOpen && extEditing,
        allowInEditable: true,
      },
      {
        shortcut: shortcuts.editSelected,
        handler: () => {
          startExternalEdit();
        },
        enabled: extModalOpen && !extEditing && extCanEdit && !extMoreOpen,
      },
      {
        shortcut: shortcuts.refreshSelected,
        handler: () => {
          handleReloadExternal();
        },
        enabled: extModalOpen && !extEditing && !extMoreOpen && !external.detailLoading,
      },
    ],
    { enabled: extModalOpen },
  );

  useKeyboardShortcuts(
    [
      {
        shortcut: "CmdOrCtrl+S",
        handler: () => {
          void saveEditorEdit();
        },
        enabled: editorModalOpen && edEditing,
        allowInEditable: true,
      },
      {
        shortcut: shortcuts.editSelected,
        handler: () => {
          startEditorEdit();
        },
        enabled: editorModalOpen && !edEditing && editorCanEdit && !edMoreOpen && !deleteTarget,
      },
      {
        shortcut: shortcuts.refreshSelected,
        handler: () => {
          handleReloadEditorFile();
        },
        enabled:
          editorModalOpen &&
          !edEditing &&
          !edMoreOpen &&
          !deleteTarget &&
          sf.status !== "loading" &&
          Boolean(sfRel),
      },
    ],
    { enabled: editorModalOpen },
  );

  /* --------------------------- Detail toolbars --------------------------- */
  function renderExternalReadToolbar() {
    return (
      <div className="detail-toolbar in-modal localfiles-toolbar" role="toolbar" aria-label={t("External file toolbar")}>
        <span className="dt-title">
          {extName}
          <small>{t("External file · Not in Git")}</small>
        </span>
        <div className="dt-spacer" />
        {extItem ? (
          <button
            type="button"
            className={`dt-btn${extItem.starred ? " is-active" : ""}`}
            title={extItem.starred ? t("Unstar") : t("Star")}
            aria-label={extItem.starred ? t("Unstar") : t("Star")}
            aria-pressed={Boolean(extItem.starred)}
            onClick={() => void handleToggleExternalStar(extItem)}
          >
            <StarIcon className="ico" />
          </button>
        ) : null}
        <button
          type="button"
          className="dt-btn"
          title={t("Reload from disk (⌘R)")}
          aria-label={t("Reload from disk")}
          disabled={external.detailLoading}
          onClick={handleReloadExternal}
        >
          <RefreshIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn"
          title={t("Copy path")}
          aria-label={t("Copy path")}
          disabled={!extPath}
          onClick={() => void handleCopyExternalPath(extPath)}
        >
          {copied === "external-path" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
        </button>
        <button
          type="button"
          className="dt-btn"
          title={revealLabel}
          aria-label={revealLabel}
          disabled={!extPath}
          onClick={() => void handleRevealExternal(extPath)}
        >
          <FolderIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn"
          title={importing ? t("Importing…") : t("Import to GitMemo")}
          aria-label={t("Import to GitMemo")}
          aria-busy={importing || undefined}
          disabled={!extPath || importing}
          onClick={() => void handleImportExternal()}
        >
          {importing ? <Spinner /> : <ImportIcon className="ico" />}
        </button>
        {extCanEdit ? (
          <button
            type="button"
            className="dt-btn"
            title={t("Edit (⌘E)")}
            aria-label={t("Edit")}
            onClick={startExternalEdit}
          >
            <EditIcon className="ico" />
          </button>
        ) : null}
        <button
          type="button"
          className="dt-btn danger"
          title={t("Remove from list (file on disk is kept)")}
          aria-label={t("Remove from list")}
          disabled={!extPath || extRemoving}
          onClick={() => void handleRemoveExternal(extPath)}
        >
          {extRemoving ? <Spinner /> : <TrashIcon className="ico" />}
        </button>
        <span className="dt-sep" />
        <div className="dt-menu-anchor" ref={extMenuAnchorRef}>
          <button
            type="button"
            className={`dt-btn${extMoreOpen ? " accent" : ""}`}
            title={t("More actions")}
            aria-label={t("More actions")}
            aria-haspopup="menu"
            aria-expanded={extMoreOpen}
            onClick={() => setExtMoreOpen((open) => !open)}
          >
            <MoreIcon className="ico" />
          </button>
          {extMoreOpen ? (
            <div className="more-menu localfiles-more-menu" role="menu" ref={extMenuRef} tabIndex={-1}>
              <button
                type="button"
                className="more-item"
                role="menuitem"
                onClick={() => {
                  setExtMoreOpen(false);
                  void handleRevealExternal(extPath);
                }}
              >
                <FolderIcon className="ico" />
                {revealLabel}
              </button>
              <button
                type="button"
                className="more-item"
                role="menuitem"
                onClick={() => {
                  setExtMoreOpen(false);
                  void handleCopyExternalPath(extPath);
                }}
              >
                <CopyIcon className="ico" />
                {t("Copy full path on this device")}
              </button>
              <button
                type="button"
                className="more-item"
                role="menuitem"
                disabled={!canExportExternalPdf}
                onClick={() => {
                  setExtMoreOpen(false);
                  handleExportPdf();
                }}
              >
                <ExportIcon className="ico" />
                {t("Export PDF")}
              </button>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="dt-btn"
          title={t("Close (Esc)")}
          aria-label={t("Close")}
          onClick={handleExternalModalClose}
        >
          <XIcon className="ico" />
        </button>
      </div>
    );
  }

  function renderExternalEditToolbar() {
    return (
      <div className="detail-toolbar in-modal localfiles-toolbar" role="toolbar" aria-label={t("External file editor toolbar")}>
        <span className="dt-title">
          {extName}
          <small>{t("Editing external file · writes to the original file")}</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className={`dt-btn${extSplit ? " accent" : ""}`}
          title={t("Toggle split preview")}
          aria-label={t("Toggle split preview")}
          aria-pressed={extSplit}
          disabled={extSaving}
          onClick={() => setExtSplit((value) => !value)}
        >
          <SplitIcon className="ico" />
        </button>
        <span className="dt-sep" />
        <button
          type="button"
          className="dt-btn"
          title={t("Cancel editing · Preview (Esc)")}
          aria-label={t("Cancel editing")}
          disabled={extSaving}
          onClick={cancelExternalEdit}
        >
          <EyeIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn save"
          title={t("Save (⌘S)")}
          aria-label={t("Save")}
          disabled={extSaving}
          onClick={() => void saveExternalEdit()}
        >
          {extSaving ? <Spinner /> : <SaveIcon className="ico" />}
        </button>
      </div>
    );
  }

  function renderEditorReadToolbar() {
    return (
      <div className="detail-toolbar in-modal localfiles-toolbar" role="toolbar" aria-label={t("Editor file toolbar")}>
        <span className="dt-title">
          {sfName}
          <small>{t("Editor workspace ·")} {sfRootLabel}</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className="dt-btn"
          title={t("Refresh (⌘R)")}
          aria-label={t("Refresh file")}
          disabled={!sfRel || sf.status === "loading"}
          onClick={handleReloadEditorFile}
        >
          <RefreshIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn"
          title={t("Copy path")}
          aria-label={t("Copy path")}
          disabled={!sfRel}
          onClick={() => void handleCopyEditorPath(sfRel, sfAbsPath)}
        >
          {copied === "editor-path" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
        </button>
        <button
          type="button"
          className="dt-btn"
          title={revealLabel}
          aria-label={revealLabel}
          disabled={!sfRel}
          onClick={() => void handleRevealEditor(sfRel)}
        >
          <FolderIcon className="ico" />
        </button>
        {editorCanEdit ? (
          <button
            type="button"
            className="dt-btn"
            title={t("Edit (⌘E)")}
            aria-label={t("Edit")}
            onClick={startEditorEdit}
          >
            <EditIcon className="ico" />
          </button>
        ) : null}
        <button
          type="button"
          className="dt-btn danger"
          title={t("Delete file from disk")}
          aria-label={t("Delete file")}
          disabled={!sfRel}
          onClick={openDeleteDialogForSelectedFile}
        >
          <TrashIcon className="ico" />
        </button>
        <span className="dt-sep" />
        <div className="dt-menu-anchor" ref={edMenuAnchorRef}>
          <button
            type="button"
            className={`dt-btn${edMoreOpen ? " accent" : ""}`}
            title={t("More actions")}
            aria-label={t("More actions")}
            aria-haspopup="menu"
            aria-expanded={edMoreOpen}
            onClick={() => setEdMoreOpen((open) => !open)}
          >
            <MoreIcon className="ico" />
          </button>
          {edMoreOpen ? (
            <div className="more-menu localfiles-more-menu" role="menu" ref={edMenuRef} tabIndex={-1}>
              <button
                type="button"
                className="more-item"
                role="menuitem"
                onClick={() => {
                  setEdMoreOpen(false);
                  void handleRevealEditor(sfRel);
                }}
              >
                <FolderIcon className="ico" />
                {revealLabel}
              </button>
              <button
                type="button"
                className="more-item"
                role="menuitem"
                onClick={() => {
                  setEdMoreOpen(false);
                  void handleCopyEditorPath(sfRel, sfAbsPath);
                }}
              >
                <CopyIcon className="ico" />
                {t("Copy full path on this device")}
              </button>
              <button
                type="button"
                className="more-item"
                role="menuitem"
                disabled={!canExportEditorPdf}
                onClick={() => {
                  setEdMoreOpen(false);
                  handleExportPdf();
                }}
              >
                <ExportIcon className="ico" />
                {t("Export PDF")}
              </button>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="dt-btn"
          title={t("Close (Esc)")}
          aria-label={t("Close")}
          onClick={handleEditorModalClose}
        >
          <XIcon className="ico" />
        </button>
      </div>
    );
  }

  function renderEditorEditToolbar() {
    return (
      <div className="detail-toolbar in-modal localfiles-toolbar" role="toolbar" aria-label={t("Editor file editor toolbar")}>
        <span className="dt-title">
          {sfName}
          <small>{t("Editing editor workspace file · writes directly to disk")}</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className={`dt-btn${edSplit ? " accent" : ""}`}
          title={t("Toggle split preview")}
          aria-label={t("Toggle split preview")}
          aria-pressed={edSplit}
          disabled={edSaving}
          onClick={() => setEdSplit((value) => !value)}
        >
          <SplitIcon className="ico" />
        </button>
        <span className="dt-sep" />
        <button
          type="button"
          className="dt-btn"
          title={t("Cancel editing · Preview (Esc)")}
          aria-label={t("Cancel editing")}
          disabled={edSaving}
          onClick={cancelEditorEdit}
        >
          <EyeIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn save"
          title={t("Save (⌘S)")}
          aria-label={t("Save")}
          disabled={edSaving}
          onClick={() => void saveEditorEdit()}
        >
          {edSaving ? <Spinner /> : <SaveIcon className="ico" />}
        </button>
      </div>
    );
  }

  return (
    <section className="page active localfiles-page">
      <div className="page-head">
        <div>
          <h1>{t("Local files")}</h1>
          <div className="eyebrow">{t("LOCAL FILES · EXTERNAL FILES &amp; EDITOR WORKSPACE")}</div>
        </div>
        <div className="page-head-actions">
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={refreshingAll}
            onClick={() => void handleRefreshAll()}
          >
            {t("Refresh")}
          </Button>
        </div>
      </div>

      <div className="localfiles-stack">
        {/* ---------------------------- External files --------------------------- */}
        <div className="file-table localfiles-panel" id="external-table" aria-label={t("External files")}>
          <div className="file-table-head">
            <div className="localfiles-head-copy">
              <h3>{t("External files")}</h3>
              <span>
                {externalInitialLoading
                  ? t("Loading…")
                  : t("{0} {1}{2} · local only, never synced", external.total, external.total === 1 ? "entry" : "entries", missingCount > 0 ? t(" · {0} missing", missingCount) : "")}
              </span>
            </div>
            <div className="head-tools">
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<FilesIcon className="ico" />}
                onClick={openAddExternalDialog}
              >
                {t("Open Markdown")}
              </Button>
              <Button
                variant="soft"
                size="sm"
                disabled={missingCount === 0 || external.loading || Boolean(externalBusy)}
                loading={externalBusy === "clear-missing"}
                title={t("Remove missing entries from the list (files on disk are never deleted)")}
                onClick={() => void handleClearMissing()}
              >
                {t("Clear missing")}
              </Button>
              <Button
                variant="soft"
                size="sm"
                disabled={external.total === 0 || external.loading || Boolean(externalBusy)}
                title={t("Remove every entry from the list (files on disk are never deleted)")}
                onClick={() => setClearAllOpen(true)}
              >
                {t("Clear all")}
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={external.loading}
                onClick={() => void handleRefreshExternal()}
              >
                {t("Refresh")}
              </Button>
            </div>
          </div>

          {external.status === "error" && external.items.length > 0 ? (
            <div className="localfiles-error-banner" role="alert">
              <span>{t("Could not refresh external files:")} {external.error ?? t("Unknown error")}</span>
              <button type="button" className="link-btn" onClick={() => void handleRefreshExternal()}>
                {t("Retry")}
              </button>
            </div>
          ) : null}

          {externalInitialLoading ? (
            <div className="localfiles-state" role="status">
              <Spinner />
              <span>{t("Loading external files…")}</span>
            </div>
          ) : external.status === "error" && external.items.length === 0 ? (
            <EmptyState
              className="empty-state compact"
              icon={<FilesIcon className="ico" />}
              title={t("Couldn't load external files")}
              description={external.error ?? t("External files could not be loaded right now.")}
              action={
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<RefreshIcon className="ico" />}
                  onClick={() => void handleRefreshExternal()}
                >
                  {t("Try again")}
                </Button>
              }
            />
          ) : external.items.length === 0 ? (
            <EmptyState
              className="empty-state compact"
              icon={<FilesIcon className="ico" />}
              title={t("No external files")}
              description={t("Open a Markdown or text file by its absolute path to reference it here. External files stay local-only and are never synced to Git.")}
              action={
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<FilesIcon className="ico" />}
                  onClick={openAddExternalDialog}
                >
                  {t("Open Markdown")}
                </Button>
              }
            />
          ) : (
            external.items.map((item) => {
              const badge = fileBadge(item.path);
              const removing = externalBusy === `remove:${item.path}`;
              return (
                <div
                  className="file-row localfiles-row"
                  key={item.path}
                  data-missing={item.exists ? undefined : "true"}
                >
                  <button
                    type="button"
                    className="localfiles-row-main"
                    aria-label={t("Open {0}", item.name)}
                    onClick={() => handleOpenExternal(item)}
                  >
                    <span className={`file-badge${badge.className ? ` ${badge.className}` : ""}`}>
                      {badge.label}
                    </span>
                    <span className="file-copy">
                      <strong>{item.name}</strong>
                      <span title={stripWindowsExtendedPath(item.path)}>{stripWindowsExtendedPath(item.parent || item.path)}</span>
                    </span>
                  </button>
                  <div className="localfiles-meta">
                    <span className="file-time">{formatShortDate(item.modifiedAt)}</span>
                    <span className="localfiles-size">{formatFileSize(item.sizeBytes)}</span>
                  </div>
                  <div className="localfiles-row-actions">
                    <button
                      type="button"
                      className={`localfiles-action${item.starred ? " is-active" : ""}`}
                      title={item.starred ? t("Unstar") : t("Star")}
                      aria-label={item.starred ? t("Unstar") : t("Star")}
                      aria-pressed={Boolean(item.starred)}
                      onClick={() => void handleToggleExternalStar(item)}
                    >
                      <StarIcon className="ico" />
                    </button>
                    <button
                      type="button"
                      className="localfiles-action"
                      title={t("Open {0}", item.path)}
                      onClick={() => handleOpenExternal(item)}
                    >
                      {t("Open")}
                    </button>
                    <button
                      type="button"
                      className="localfiles-action"
                      title={item.exists ? t("Reveal {0}", item.name) : t("File is missing on disk")}
                      disabled={!item.exists}
                      onClick={() => void handleRevealExternal(item.path)}
                    >
                      {t("Reveal")}
                    </button>
                    <button
                      type="button"
                      className="localfiles-action danger"
                      title={t("Remove from list (file on disk is kept)")}
                      disabled={Boolean(externalBusy)}
                      onClick={() => void handleRemoveExternal(item.path)}
                    >
                      {removing ? t("Removing…") : t("Remove")}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* --------------------------- Editor workspace -------------------------- */}
        <div className="file-table localfiles-panel" id="editor-table" aria-label={t("Editor workspace")}>
          <div className="file-table-head">
            <div className="localfiles-head-copy">
              <h3>{t("Editor workspace")}</h3>
              <span>
                {rootsInitialLoading
                  ? t("Loading…")
                  : editor.root
                    ? t("{0} {1}{2} · edits write directly to disk", editor.entries.length, editor.entries.length === 1 ? "item" : "items", editor.rel ? t(" in {0}", editor.rel) : "")
                    : t("Local dirs · edits write directly to disk")}
              </span>
            </div>
            <span className="chip chip-muted">{t("Desktop only")}</span>
          </div>

          {editor.rootsStatus === "error" && editor.roots.length === 0 ? (
            <EmptyState
              className="empty-state compact"
              icon={<FolderIcon className="ico" />}
              title={t("Couldn't load editor roots")}
              description={editor.rootsError ?? t("Editor workspace roots could not be loaded right now.")}
              action={
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<RefreshIcon className="ico" />}
                  onClick={() => void editor.loadEditorRoots()}
                >
                  {t("Try again")}
                </Button>
              }
            />
          ) : rootsInitialLoading ? (
            <div className="localfiles-state" role="status">
              <Spinner />
              <span>{t("Loading editor roots…")}</span>
            </div>
          ) : editor.roots.length === 0 ? (
            <EmptyState
              className="empty-state compact"
              icon={<FolderIcon className="ico" />}
              title={t("No editor roots found")}
              description={t("GitMemo couldn't find a local editor workspace root. Refresh roots to try again.")}
              action={
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<RefreshIcon className="ico" />}
                  loading={editor.rootsLoading}
                  onClick={() => void editor.loadEditorRoots()}
                >
                  {t("Refresh roots")}
                </Button>
              }
            />
          ) : (
            <>
              <div className="root-tabs" role="tablist" aria-label={t("Editor root")}>
                {orderedRoots.map((rootInfo) => (
                  <button
                    key={rootInfo.id}
                    type="button"
                    role="tab"
                    aria-selected={editor.root === rootInfo.id}
                    className={editor.root === rootInfo.id ? "active" : undefined}
                    data-exists={rootInfo.exists ? "true" : "false"}
                    disabled={editor.rootsLoading}
                    title={rootInfo.exists ? rootInfo.path : t("{0} · not found", rootInfo.path)}
                    onClick={() => void handleSelectEditorRoot(rootInfo.id)}
                  >
                    {localizedRootLabel(rootInfo)}
                    <span
                      className="localfiles-root-dot"
                      data-exists={rootInfo.exists ? "true" : "false"}
                      aria-hidden="true"
                    />
                    {!rootInfo.exists ? <span className="localfiles-root-missing">{t("Missing")}</span> : null}
                  </button>
                ))}
              </div>

              <div className="root-bar localfiles-root-bar">
                <nav className="localfiles-breadcrumb" aria-label={t("Current folder")}>
                  {crumbs.map((crumb, index) => (
                    <span className="localfiles-crumb-item" key={crumb.rel || "root"}>
                      {index > 0 ? (
                        <span className="localfiles-crumb-sep" aria-hidden="true">
                          /
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className={`localfiles-crumb${index === crumbs.length - 1 ? " is-current" : ""}`}
                        title={crumb.title}
                        disabled={index === crumbs.length - 1 || editor.listLoading}
                        onClick={() => void navigateEditorDir(crumb.rel)}
                      >
                        {crumb.label}
                      </button>
                    </span>
                  ))}
                </nav>
                <span className="spacer" />
                <div className="localfiles-dir-actions">
                  <button
                    type="button"
                    className="localfiles-dir-btn"
                    title={editor.rel ? t("Go to parent folder") : t("Already at the workspace root")}
                    disabled={!editor.rel || editor.listLoading}
                    onClick={() => void handleEditorUp()}
                  >
                    {t("↑ Up")}
                  </button>
                  <button
                    type="button"
                    className="localfiles-dir-btn"
                    title={t("Refresh folder")}
                    disabled={!editor.root || editor.listLoading}
                    onClick={() => void handleRefreshDirectory()}
                  >
                    {t("Refresh")}
                  </button>
                  <button
                    type="button"
                    className="localfiles-dir-btn"
                    title={canCreateInRoot ? t("Create a folder in this directory") : t("Root folder is not available")}
                    disabled={!canCreateInRoot || editor.listLoading}
                    onClick={openNewFolderDialog}
                  >
                    {t("New Folder")}
                  </button>
                  <button
                    type="button"
                    className="localfiles-dir-btn"
                    title={canCreateInRoot ? t("Create a file in this directory") : t("Root folder is not available")}
                    disabled={!canCreateInRoot || editor.listLoading}
                    onClick={openNewFileDialog}
                  >
                    {t("New File")}
                  </button>
                </div>
              </div>

              <div className="localfiles-disk-note">
                <span className="localfiles-disk-warning">
                  {t("Edits here write directly to local disk and are not tracked in Git.")}
                </span>
                {currentDirAbs ? (
                  <code className="localfiles-dir-path" title={currentDirAbs}>
                    {currentDirAbs}
                  </code>
                ) : null}
              </div>

              {editor.listError && editor.entries.length > 0 && !rootUnavailable ? (
                <div className="localfiles-error-banner" role="alert">
                  <span>{t("Could not refresh this folder:")} {editor.listError}</span>
                  <button type="button" className="link-btn" onClick={() => void handleRefreshDirectory()}>
                    {t("Retry")}
                  </button>
                </div>
              ) : null}

              {!editor.root ? (
                <EmptyState
                  className="empty-state compact"
                  icon={<FolderIcon className="ico" />}
                  title={t("No editor root selected")}
                  description={t("Choose a root tab above or refresh roots to load the editor workspace.")}
                  action={
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={<RefreshIcon className="ico" />}
                      loading={editor.rootsLoading}
                      onClick={() => void editor.loadEditorRoots()}
                    >
                      {t("Refresh roots")}
                    </Button>
                  }
                />
              ) : rootUnavailable ? (
                <div className="localfiles-inline-state" role="alert">
                  <div className="localfiles-modal-icon">
                    <FolderIcon className="ico" />
                  </div>
                  <strong>{currentRoot?.label ?? t("Root")} {t("folder not found")}</strong>
                  <p>
                    {currentRoot?.label ?? t("This root")} {t("isn't available at")}{" "}
                    <code>{currentRoot?.path}</code>{t(". Create the folder on disk or choose another root tab above.")}
                  </p>
                  <div className="localfiles-modal-state-actions">
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={<RefreshIcon className="ico" />}
                      loading={editor.rootsLoading}
                      onClick={() => void editor.loadEditorRoots()}
                    >
                      {t("Refresh roots")}
                    </Button>
                  </div>
                </div>
              ) : (editor.listLoading || editor.listStatus === "idle") && editor.entries.length === 0 ? (
                <div className="localfiles-state" role="status">
                  <Spinner />
                  <span>{t("Loading folder…")}</span>
                </div>
              ) : editor.listError && editor.entries.length === 0 ? (
                <div className="localfiles-inline-state" role="alert">
                  <div className="localfiles-modal-icon">
                    <FolderIcon className="ico" />
                  </div>
                  <strong>{t("Couldn't load this folder")}</strong>
                  <p>{editor.listError}</p>
                  <div className="localfiles-modal-state-actions">
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={<RefreshIcon className="ico" />}
                      loading={editor.listLoading}
                      onClick={() => void handleRefreshDirectory()}
                    >
                      {t("Retry")}
                    </Button>
                  </div>
                </div>
              ) : editor.entries.length === 0 ? (
                <EmptyState
                  className="empty-state compact"
                  icon={<EditIcon className="ico" />}
                  title={t("This folder is empty")}
                  description={t("Create a new file or folder here, or switch to another editor root.")}
                  action={
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={<PlusIcon className="ico" />}
                      disabled={!canCreateInRoot}
                      onClick={openNewFileDialog}
                    >
                      {t("New File")}
                    </Button>
                  }
                />
              ) : (
                editor.entries.map((entry) => {
                  const badge = fileBadge(entry.path);
                  const fullPath = stripWindowsExtendedPath(absoluteDisplayPath(currentRoot?.path, entry.path));
                  return (
                    <div className="file-row localfiles-row" key={entry.path}>
                      <button
                        type="button"
                        className="localfiles-row-main"
                        aria-label={entry.isDir ? t("Open folder {0}", entry.name) : t("Open file {0}", entry.name)}
                        onClick={() => handleOpenEditorEntry(entry)}
                      >
                        <span
                          className={`file-badge${
                            entry.isDir
                              ? " localfiles-badge-folder"
                              : ` localfiles-badge-editor${badge.className ? ` ${badge.className}` : ""}`
                          }`}
                        >
                          {entry.isDir ? <FolderIcon className="ico" /> : badge.label}
                        </span>
                        <span className="file-copy">
                          <strong>{entry.name}</strong>
                          <span title={fullPath}>{fullPath}</span>
                        </span>
                      </button>
                      <div className="localfiles-meta">
                        {entry.isDir ? (
                          <span className="localfiles-size">{t("Folder")}</span>
                        ) : (
                          <>
                            <span className="file-time">{formatShortDate(entry.modifiedAt)}</span>
                            <span className="localfiles-size">{formatFileSize(entry.sizeBytes)}</span>
                          </>
                        )}
                      </div>
                      <div className="localfiles-row-actions">
                        {entry.isDir ? (
                          <span
                            className="localfiles-action-wrap"
                            title={t("Folder deletion isn't supported here — remove folders in your file manager")}
                          >
                            <button type="button" className="localfiles-action" disabled>
                              {t("Delete")}
                            </button>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="localfiles-action"
                              title={t("Reveal {0}", entry.name)}
                              onClick={() => void handleRevealEditor(entry.path)}
                            >
                              {t("Reveal")}
                            </button>
                            <button
                              type="button"
                              className="localfiles-action"
                              title={t("Resolve absolute path and copy")}
                              onClick={() => void handleCopyEditorPath(entry.path)}
                            >
                              {t("Copy path")}
                            </button>
                            <button
                              type="button"
                              className="localfiles-action danger"
                              title={t("Delete {0} from disk", entry.name)}
                              onClick={() => openDeleteDialogForEntry(entry)}
                            >
                              {t("Delete")}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>
      </div>

      <p className="localfiles-foot">
        {t("External files over 8 MB open in an external editor · Markdown renders as a formatted preview, other text as a monospace block · Remove from list never deletes files on disk · Editor workspace edits write directly to local disk.")}
      </p>

      {/* -------------------------- External file modal ------------------------- */}
      <ContentModal
        open={extModalOpen}
        detail
        hideHead
        title={extName}
        onClose={handleExternalModalClose}
      >
        {extDetail && !extEditing ? (
          <PrintDocument
            title={extName}
            meta={extPath}
            {...(extIsMarkdown
              ? { markdown: extDetail.content, filePath: extPath }
              : { pre: extDetail.content })}
          />
        ) : null}
        {extEditing && extDetail ? renderExternalEditToolbar() : renderExternalReadToolbar()}

        {extEditing && extDetail ? (
          <>
            {extDiskStale ? (
              <div className="localfiles-banner" role="status">
                <span>{t("File changed on disk since it was last read.")}</span>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    cancelExternalEdit();
                    handleReloadExternal();
                  }}
                >
                  {t("Reload from Disk")}
                </button>
              </div>
            ) : null}
            {extSaveError ? (
              <div className="localfiles-save-error" role="alert">
                {t("Save failed:")} {extSaveError}{t(". Your changes are kept in the editor.")}
              </div>
            ) : null}
            {extSplit ? (
              <div className="split-view">
                <textarea
                  className="edit-area"
                  value={extDraft}
                  onChange={(event) => {
                    setExtDraft(event.target.value);
                    if (extSaveError) setExtSaveError(null);
                  }}
                  spellCheck={false}
                  aria-label={t("Edit external file")}
                  disabled={extSaving}
                  autoFocus
                />
                {extIsMarkdown ? (
                  <Markdown className="preview-pane" content={extDraft} />
                ) : (
                  <pre className="preview-pane localfiles-mono-block">{extDraft || " "}</pre>
                )}
              </div>
            ) : (
              <textarea
                className="edit-area"
                value={extDraft}
                onChange={(event) => {
                  setExtDraft(event.target.value);
                  if (extSaveError) setExtSaveError(null);
                }}
                spellCheck={false}
                aria-label={t("Edit external file")}
                disabled={extSaving}
                autoFocus
              />
            )}
          </>
        ) : external.detailLoading ? (
          <div className="localfiles-modal-state" role="status">
            <Spinner />
            <span>{t("Loading file…")}</span>
          </div>
        ) : !extDetail ? (
          <div className="localfiles-modal-state" role="alert">
            <div className="localfiles-modal-icon">
              <FilesIcon className="ico" />
            </div>
            <strong>{extErrorCopy.title}</strong>
            <p>{extErrorCopy.message}</p>
            {external.detailError ? (
              <p className="localfiles-error-detail">{external.detailError}</p>
            ) : null}
            <code className="localfiles-modal-path">{extPath}</code>
            <div className="localfiles-modal-state-actions">
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                disabled={external.detailLoading}
                onClick={handleReloadExternal}
              >
                {t("Reload from Disk")}
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<FolderIcon className="ico" />}
                onClick={() => void handleRevealExternal(extPath)}
              >
                {t("Reveal")}
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<TrashIcon className="ico" />}
                loading={extRemoving}
                disabled={!extPath || (Boolean(externalBusy) && !extRemoving)}
                onClick={() => void handleRemoveExternal(extPath)}
              >
                {t("Remove from list")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            {extDiskStale ? (
              <div className="localfiles-banner" role="status">
                <span>{t("File changed on disk since it was last read.")}</span>
                <button type="button" className="link-btn" onClick={handleReloadExternal}>
                  {t("Reload from Disk")}
                </button>
              </div>
            ) : null}
            <div className="detail-meta localfiles-detail-meta">
              <Badge tone="local">{t("External file")}</Badge>
              <span>{t("Not in Git")}</span>
              <span className="dot" />
              <code title={extPath}>{stripWindowsExtendedPath(extPath)}</code>
              <span className="dot" />
              <span>{formatFileSize(extDetail.sizeBytes)}</span>
              {extDetail.modifiedAt ? (
                <>
                  <span className="dot" />
                  <span>{formatLongDate(extDetail.modifiedAt)}</span>
                </>
              ) : null}
            </div>
            {extDetail.content.length > 0 ? (
              extIsMarkdown ? (
                <Markdown className="modal-transcript" content={extDetail.content} />
              ) : (
                <pre className="modal-transcript localfiles-mono-block">{extDetail.content}</pre>
              )
            ) : (
              <div className="modal-transcript localfiles-empty-file">
                {t("This file is empty. Choose Edit (⌘E) to add content.")}
              </div>
            )}
          </>
        )}
      </ContentModal>

      {/* --------------------------- Editor file modal -------------------------- */}
      <ContentModal
        open={editorModalOpen}
        detail
        hideHead
        title={sfName}
        onClose={handleEditorModalClose}
      >
        {sf.status === "ready" && !sf.binary && !edEditing ? (
          <PrintDocument
            title={sfName}
            meta={sfAbsPath}
            {...(sfIsMarkdown
              ? { markdown: sf.content, filePath: sfAbsPath }
              : { pre: sf.content })}
          />
        ) : null}
        {edEditing && editorCanEdit ? renderEditorEditToolbar() : renderEditorReadToolbar()}

        {edEditing && editorCanEdit ? (
          <>
            {edWatcherChanged ? (
              <div className="localfiles-banner" role="status">
                <span>{t("File changed on disk since it was last read.")}</span>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    cancelEditorEdit();
                    handleReloadEditorFile();
                  }}
                >
                  {t("Reload from Disk")}
                </button>
              </div>
            ) : null}
            {edSaveError ? (
              <div className="localfiles-save-error" role="alert">
                {t("Save failed:")} {edSaveError}{t(". Your changes are kept in the editor.")}
              </div>
            ) : null}
            {edSplit ? (
              <div className="split-view">
                <textarea
                  className="edit-area"
                  value={edDraft}
                  onChange={(event) => {
                    setEdDraft(event.target.value);
                    if (edSaveError) setEdSaveError(null);
                  }}
                  spellCheck={false}
                  aria-label={t("Edit editor workspace file")}
                  disabled={edSaving}
                  autoFocus
                />
                {sfIsMarkdown ? (
                  <Markdown className="preview-pane" content={edDraft} />
                ) : (
                  <pre className="preview-pane localfiles-mono-block">{edDraft || " "}</pre>
                )}
              </div>
            ) : (
              <textarea
                className="edit-area"
                value={edDraft}
                onChange={(event) => {
                  setEdDraft(event.target.value);
                  if (edSaveError) setEdSaveError(null);
                }}
                spellCheck={false}
                aria-label={t("Edit editor workspace file")}
                disabled={edSaving}
                autoFocus
              />
            )}
          </>
        ) : sf.status === "loading" ? (
          <div className="localfiles-modal-state" role="status">
            <Spinner />
            <span>{t("Loading file…")}</span>
          </div>
        ) : sf.status === "error" ? (
          <div className="localfiles-modal-state" role="alert">
            <div className="localfiles-modal-icon">
              <NoteIcon className="ico" />
            </div>
            <strong>{sfErrorCopy.title}</strong>
            <p>{sfErrorCopy.message}</p>
            {sf.error ? <p className="localfiles-error-detail">{sf.error}</p> : null}
            <code className="localfiles-modal-path">{sfAbsPath}</code>
            <div className="localfiles-modal-state-actions">
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                onClick={handleReloadEditorFile}
              >
                {t("Retry")}
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<FolderIcon className="ico" />}
                onClick={() => void handleRevealEditor(sfRel)}
              >
                {t("Reveal")}
              </Button>
              <Button variant="soft" size="sm" onClick={handleEditorModalClose}>
                {t("Close")}
              </Button>
            </div>
          </div>
        ) : sf.binary ? (
          <div className="localfiles-modal-state">
            <div className="localfiles-modal-icon">
              <FilesIcon className="ico" />
            </div>
            <strong>{t("Binary file")}</strong>
            <p>
              {t("This file appears to be binary and can't be previewed or edited as text. Reveal it in your file manager to open it with another app.")}
            </p>
            <code className="localfiles-modal-path">{sfAbsPath}</code>
            <div className="localfiles-modal-state-actions">
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<FolderIcon className="ico" />}
                onClick={() => void handleRevealEditor(sfRel)}
              >
                {t("Reveal")}
              </Button>
              <Button variant="soft" size="sm" onClick={handleEditorModalClose}>
                {t("Close")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            {edWatcherChanged ? (
              <div className="localfiles-banner" role="status">
                <span>{t("File changed on disk since it was last read.")}</span>
                <button type="button" className="link-btn" onClick={handleReloadEditorFile}>
                  {t("Reload from Disk")}
                </button>
              </div>
            ) : null}
            <div className="detail-meta localfiles-detail-meta">
              <Badge tone="local">{sfRootLabel}</Badge>
              <span>{sfRel}</span>
              <span className="dot" />
              <code title={sfAbsPath}>{stripWindowsExtendedPath(sfAbsPath)}</code>
              {sfEntry ? (
                <>
                  <span className="dot" />
                  <span>{formatFileSize(sfEntry.sizeBytes)}</span>
                </>
              ) : null}
              {sfEntry?.modifiedAt ? (
                <>
                  <span className="dot" />
                  <span>{formatLongDate(sfEntry.modifiedAt)}</span>
                </>
              ) : null}
            </div>
            {sf.content.length > 0 ? (
              sfIsMarkdown ? (
                <Markdown className="modal-transcript" content={sf.content} />
              ) : (
                <pre className="modal-transcript localfiles-mono-block">{sf.content}</pre>
              )
            ) : (
              <div className="modal-transcript localfiles-empty-file">
                {t("This file is empty. Choose Edit (⌘E) to add content.")}
              </div>
            )}
          </>
        )}
      </ContentModal>

      {/* -------------------------- External add dialog ------------------------- */}
      <Dialog
        open={addOpen}
        onClose={closeAddExternalDialog}
        size="sm"
        title={t("Open Markdown file")}
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              onClick={() => void handlePickExternalFile()}
              disabled={adding}
            >
              {t("Choose file…")}
            </Button>
            <Button variant="soft" size="sm" onClick={closeAddExternalDialog} disabled={adding}>
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={adding}
              onClick={() => void handleAddExternalSubmit()}
            >
              {t("Open file")}
            </Button>
          </>
        }
      >
        <div className="localfiles-dialog-stack">
          <p>
            {t("Enter the absolute path of a Markdown or plain text file on this device (.md, .markdown, .mdx, .mdc, .txt).")}
          </p>
          <Input
            label={t("File path")}
            mono
            value={addPath}
            error={addError ?? undefined}
            placeholder="/Users/you/notes.md"
            data-autofocus
            autoFocus
            disabled={adding}
            onChange={(event) => {
              setAddPath(event.target.value);
              if (addError) setAddError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void handleAddExternalSubmit();
              }
            }}
          />
          <p className="localfiles-dialog-note">
            {t("GitMemo indexes the path only — the file stays where it is, is never copied, and is never synced to Git. Files over 8 MB open only in an external editor.")}
          </p>
        </div>
      </Dialog>

      {/* --------------------------- Clear all dialog --------------------------- */}
      <Dialog
        open={clearAllOpen}
        onClose={() => {
          if (!clearingAll) setClearAllOpen(false);
        }}
        size="sm"
        title={t("Clear all external files?")}
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={clearingAll}
              onClick={() => setClearAllOpen(false)}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={clearingAll}
              onClick={() => void handleClearAllConfirm()}
            >
              {t("Clear all")}
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          {t("This removes every external file record from the list. Files on disk are not touched.")}
        </p>
      </Dialog>

      {/* --------------------------- New folder dialog -------------------------- */}
      <Dialog
        open={folderDialogOpen}
        onClose={closeNewFolderDialog}
        size="sm"
        title={t("New folder")}
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={creatingFolder}
              onClick={closeNewFolderDialog}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={creatingFolder}
              onClick={() => void handleCreateFolder()}
            >
              {t("Create folder")}
            </Button>
          </>
        }
      >
        <div className="localfiles-dialog-stack">
          <p>
            {t("Creates a folder inside")} <code>{currentDirAbs || rootLabel}</code>.
          </p>
          <Input
            label={t("Folder name")}
            value={folderName}
            error={folderError ?? undefined}
            placeholder={t("e.g. references")}
            data-autofocus
            autoFocus
            disabled={creatingFolder}
            onChange={(event) => {
              setFolderName(event.target.value);
              if (folderError) setFolderError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void handleCreateFolder();
              }
            }}
          />
          <p className="localfiles-dialog-note">
            {t("Nested paths like")} <code>docs/references</code> {t("are allowed. Folders are created relative to the current directory.")}
          </p>
        </div>
      </Dialog>

      {/* ---------------------------- New file dialog --------------------------- */}
      <Dialog
        open={fileDialogOpen}
        onClose={closeNewFileDialog}
        size="md"
        title={t("New file")}
        footer={
          <>
            <Button variant="soft" size="sm" disabled={creatingFile} onClick={closeNewFileDialog}>
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={creatingFile}
              onClick={() => void handleCreateFile()}
            >
              {t("Create file")}
            </Button>
          </>
        }
      >
        <div className="localfiles-dialog-stack">
          <p>
            {t("Creates a file in")} <code>{currentDirAbs || rootLabel}</code>
            {canAutoAllocateFile ? " — leave the name empty to auto-allocate untitled.md." : "."}
          </p>
          <Input
            label={t("File name")}
            value={fileName}
            error={fileError ?? undefined}
            placeholder={
              canAutoAllocateFile
                ? t("Leave empty for untitled.md, or enter notes.md")
                : t("e.g. notes.md")
            }
            data-autofocus
            autoFocus
            disabled={creatingFile}
            onChange={(event) => {
              setFileName(event.target.value);
              if (fileError) setFileError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void handleCreateFile();
              }
            }}
          />
          <Textarea
            label={t("Initial content (optional)")}
            mono
            rows={8}
            value={fileContent}
            placeholder="# Notes"
            disabled={creatingFile}
            onChange={(event) => setFileContent(event.target.value)}
          />
          <p className="localfiles-dialog-note">
            {t("Nested paths like")} <code>docs/notes.md</code> {t("are allowed. The new file opens right after it is created.")}
          </p>
        </div>
      </Dialog>

      {/* --------------------------- Delete file dialog ------------------------- */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={closeDeleteDialog}
        size="sm"
        title={t("Delete file from disk?")}
        footer={
          <>
            <Button variant="soft" size="sm" disabled={deleting} onClick={closeDeleteDialog}>
              {t("Cancel")}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t("Delete file")}
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          {t("This permanently deletes")} <code>{deleteTarget?.display}</code> {t("from disk. This cannot be undone.")}
        </p>
        {deleteError ? (
          <div className="localfiles-save-error localfiles-dialog-error" role="alert">
            {t("Delete failed:")} {deleteError}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={discardConfirm !== null}
        onClose={() => setDiscardConfirm(null)}
        size="sm"
        title={t("Discard unsaved changes?")}
        footer={
          <>
            <Button variant="soft" size="sm" onClick={() => setDiscardConfirm(null)}>
              {t("Keep editing")}
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                const pending = discardConfirm;
                setDiscardConfirm(null);
                pending?.action();
              }}
            >
              {t("Discard changes")}
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          {t("Your edits have not been saved and will be lost.")}
        </p>
      </Dialog>
    </section>
  );
}

