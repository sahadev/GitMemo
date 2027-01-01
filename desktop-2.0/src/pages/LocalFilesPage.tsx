import { useEffect, useMemo, useRef, useState } from "react";
import ContentModal from "../components/content/ContentModal";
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
} from "../hooks";
import "./localfiles.css";

const ROOT_ORDER = ["anonymous", "claude", "cursor", "codex"];
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp", "ico", "avif"]);

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error.trim();
  return "Something went wrong";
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
  if (!ext) return { label: "FILE", className: "" };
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
    return `Today ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  }
  if (dayDiff === 1) return "Yesterday";
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function formatLongDate(value?: string | null): string {
  const date = parseDate(value);
  if (!date) return "—";
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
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

function absoluteDisplayPath(rootPath: string | undefined, rel: string): string {
  if (!rootPath) return rel;
  const sep = rootPath.includes("\\") && !rootPath.includes("/") ? "\\" : "/";
  const base = rootPath.replace(/[\\/]+$/, "");
  const child = rel ? rel.replace(/\\/g, "/").split("/").join(sep) : "";
  if (!child) return base || rootPath;
  return base ? `${base}${sep}${child}` : `${sep}${child}`;
}

function validateRelativeInput(value: string): string | null {
  const trimmed = value.trim().replace(/\\/g, "/");
  if (!trimmed) return null;
  if (trimmed.startsWith("/") || /^[A-Za-z]:/.test(trimmed)) {
    return "Use a path relative to the current folder, not an absolute path.";
  }
  const parts = trimmed.split("/");
  if (parts.some((part) => part === "." || part === "..")) {
    return "A path can't contain . or .. segments.";
  }
  if (parts.some((part) => !part.trim())) {
    return "A path can't contain empty segments.";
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
      title: "File is too large to preview",
      message:
        "Files larger than 8 MB open in an external editor. Use Reveal to open the file outside GitMemo.",
    };
  }
  if (/not found|no such file|os error 2/i.test(msg)) {
    return {
      title: "File not found",
      message:
        kind === "external"
          ? "GitMemo can't find this file on disk. It may have been moved or deleted — GitMemo never deletes files on disk."
          : "This file no longer exists on disk. Refresh the folder to see its current contents.",
    };
  }
  if (/unsupported file type/i.test(msg)) {
    return {
      title: "Unsupported file type",
      message:
        "Only Markdown and plain text files (.md, .markdown, .mdx, .mdc, .txt) can be opened as external files.",
    };
  }
  return {
    title: "Couldn't open this file",
    message:
      kind === "external"
        ? "The file could not be read from disk. Check that it still exists, then reload from disk."
        : "The file could not be read from the editor workspace. Refresh the folder and try again.",
  };
}

export default function LocalFilesPage() {
  const printDocument = useDocumentPrint();
  const shortcuts = useShortcutSettings();
  const external = useExternalFiles();
  const editor = useEditorWorkspace();
  const { importPaths, importMarkdownPaths, importing } = useImports();
  const { showToast } = useToast();
  const platform = usePlatformFlags();
  const { copied, copyText } = useTimedCopy<"external-path" | "editor-path">({ resetDelay: 1500 });

  const revealLabel =
    platform.os === "windows"
      ? "Reveal in File Explorer"
      : platform.os === "macos"
        ? "Reveal in Finder"
        : "Reveal in file manager";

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
    setExtMoreOpen(false);
  }, [external.path]);

  useEffect(() => {
    setEdEditing(false);
    setEdSplit(false);
    setEdDraft("");
    setEdSaveError(null);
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
  const extName = basename(extPath) || extItem?.name || "External file";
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
  const rootLabel = currentRoot?.label ?? editor.root ?? "Workspace";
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
  const sfRootLabel = sfRoot?.label ?? (sf.root ?? editor.root ?? "Workspace");
  const sfAbsPath = sf.absPath ?? (sfRoot ? absoluteDisplayPath(sfRoot.path, sfRel) : sfRel);
  const sfName = basename(sfRel) || "Editor file";
  const sfIsMarkdown = isMarkdownPath(sfRel);
  const sfEntry = editor.entries.find((entry) => !entry.isDir && entry.path === sfRel) ?? null;
  const editorCanEdit = sf.status === "ready" && !sf.binary && Boolean(sfRel);
  const sfErrorCopy = fileErrorCopy(sf.error, "editor");
  const canExportEditorPdf = sf.status === "ready" && !sf.binary;
  const canAutoAllocateFile = editor.root === "anonymous" && editor.rel === "";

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

  async function handleAddExternalSubmit() {
    if (adding) return;
    const trimmed = addPath.trim();
    if (!trimmed) {
      setAddError("Enter the absolute path to a Markdown or text file.");
      return;
    }
    if (!/^(\/|[A-Za-z]:[\\/])/.test(trimmed)) {
      setAddError("Use an absolute path (starting with / or a drive letter).");
      return;
    }
    setAdding(true);
    setAddError(null);
    try {
      const item = await external.addExternalFile(trimmed);
      setAddOpen(false);
      setAddPath("");
      setAddError(null);
      showToast(`Added ${item.name}`, { tone: "success" });
      void external.openExternalFile(item.path);
    } catch (error) {
      const message = errorMessage(error);
      setAddError(message);
      showToast(`Could not open file: ${message}`, { tone: "error" });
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
      showToast(`Cleared ${removed} missing ${removed === 1 ? "file" : "files"} from the list`, {
        tone: "success",
      });
    } catch (error) {
      showToast(`Could not clear missing files: ${errorMessage(error)}`, { tone: "error" });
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
      showToast("External files list cleared · disk files untouched", { tone: "success" });
    } catch (error) {
      showToast(`Could not clear the list: ${errorMessage(error)}`, { tone: "error" });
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
      showToast("Removed from list · file on disk untouched", { tone: "success" });
    } catch (error) {
      showToast(`Could not remove file: ${errorMessage(error)}`, { tone: "error" });
    } finally {
      setExternalBusy(null);
    }
  }

  async function handleRevealExternal(path: string) {
    if (!path) return;
    try {
      await external.revealPath(path);
    } catch (error) {
      showToast(`Could not reveal file: ${errorMessage(error)}`, { tone: "error" });
    }
  }

  async function handleCopyExternalPath(path: string) {
    if (!path) return;
    const ok = await copyText(path, "external-path");
    if (ok) showToast("Path copied", { tone: "success" });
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
    showToast("Back to preview · changes discarded");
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
      showToast("File saved", { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setExtSaveError(message);
      showToast(`Save failed: ${message}`, { tone: "error" });
    } finally {
      setExtSaving(false);
    }
  }

  function handleExternalModalClose() {
    if (extMoreOpen) {
      setExtMoreOpen(false);
      return;
    }
    if (extSaving) return;
    if (extEditing) {
      cancelExternalEdit();
      return;
    }
    setExtEditing(false);
    setExtSplit(false);
    setExtDraft("");
    setExtSaveError(null);
    setExtMoreOpen(false);
    external.closeExternalFile();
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
          showToast(`Imported ${names} · ${rejectedCount} rejected: ${reasons}`, {
            duration: 5200,
          });
        } else {
          showToast(`Imported to GitMemo · ${names}`, { tone: "success", duration: 3200 });
        }
      } else if (rejectedCount > 0) {
        const reasons = result.rejected
          .map((entry) => `${entry.fileName || entry.path}: ${entry.reason}`)
          .join("; ");
        showToast(`Import rejected: ${reasons}`, { tone: "error", duration: 5200 });
      } else {
        showToast(result.message || "Nothing imported");
      }
    } catch (error) {
      showToast(`Import failed: ${errorMessage(error)}`, { tone: "error", duration: 4800 });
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
        void printDocument();
      } catch (error) {
        showToast(`Could not open print dialog: ${errorMessage(error)}`, { tone: "error" });
      }
    }, 60);
  }

  /* --------------------------- Editor workspace -------------------------- */
  async function handleSelectEditorRoot(rootId: string) {
    try {
      await editor.selectEditorRoot(rootId);
    } catch (error) {
      showToast(`Could not switch root: ${errorMessage(error)}`, { tone: "error" });
    }
  }

  async function navigateEditorDir(rel: string) {
    if (!editor.root) return;
    try {
      await editor.openEditorDirectory(rel);
    } catch (error) {
      showToast(`Could not open folder: ${errorMessage(error)}`, { tone: "error" });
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
      showToast(`Could not refresh folder: ${errorMessage(error)}`, { tone: "error" });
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
      showToast(`Could not reveal file: ${errorMessage(error)}`, { tone: "error" });
    }
  }

  async function handleCopyEditorPath(rel: string, absFallback?: string) {
    if (!rel && !absFallback) return;
    let abs = absFallback?.trim() ?? "";
    if (!abs) {
      try {
        abs = await editor.resolveEditorFileAbs(rel);
      } catch (error) {
        showToast(`Could not resolve path: ${errorMessage(error)}`, { tone: "error" });
        return;
      }
    }
    const ok = await copyText(abs, "editor-path");
    if (ok) showToast("Absolute path copied", { tone: "success" });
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
      setFolderError("Enter a folder name.");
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
      showToast(`Created folder ${result.rel}`, { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setFolderError(message);
      showToast(`Could not create folder: ${message}`, { tone: "error" });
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
        setFileError("Enter a file name.");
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
      showToast(`Created ${result.rel}`, { tone: "success" });
      void editor.openEditorFile(result.rel);
    } catch (error) {
      const message = errorMessage(error);
      setFileError(message);
      showToast(`Could not create file: ${message}`, { tone: "error" });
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
      showToast(`Deleted ${target.name}`, { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setDeleteError(message);
      showToast(`Delete failed: ${message}`, { tone: "error" });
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
    showToast("Back to preview · changes discarded");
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
      showToast("File saved", { tone: "success" });
    } catch (error) {
      const message = errorMessage(error);
      setEdSaveError(message);
      showToast(`Save failed: ${message}`, { tone: "error" });
    } finally {
      setEdSaving(false);
    }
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
      cancelEditorEdit();
      return;
    }
    setEdEditing(false);
    setEdSplit(false);
    setEdDraft("");
    setEdSaveError(null);
    setEdMoreOpen(false);
    editor.closeEditorFile();
  }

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
      <div className="detail-toolbar in-modal localfiles-toolbar" role="toolbar" aria-label="External file toolbar">
        <span className="dt-title">
          {extName}
          <small>External file · Not in Git</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className="dt-btn"
          title="Reload from disk (⌘R)"
          aria-label="Reload from disk"
          disabled={external.detailLoading}
          onClick={handleReloadExternal}
        >
          <RefreshIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn"
          title="Copy path"
          aria-label="Copy path"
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
          title={importing ? "Importing…" : "Import to GitMemo"}
          aria-label="Import to GitMemo"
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
            title="Edit (⌘E)"
            aria-label="Edit"
            onClick={startExternalEdit}
          >
            <EditIcon className="ico" />
          </button>
        ) : null}
        <button
          type="button"
          className="dt-btn danger"
          title="Remove from list (file on disk is kept)"
          aria-label="Remove from list"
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
            title="More actions"
            aria-label="More actions"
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
                Copy full path on this device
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
                Export PDF
              </button>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="dt-btn"
          title="Close (Esc)"
          aria-label="Close"
          onClick={handleExternalModalClose}
        >
          <XIcon className="ico" />
        </button>
      </div>
    );
  }

  function renderExternalEditToolbar() {
    return (
      <div className="detail-toolbar in-modal localfiles-toolbar" role="toolbar" aria-label="External file editor toolbar">
        <span className="dt-title">
          {extName}
          <small>Editing external file · writes to the original file</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className={`dt-btn${extSplit ? " accent" : ""}`}
          title="Toggle split preview"
          aria-label="Toggle split preview"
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
          title="Cancel editing · Preview (Esc)"
          aria-label="Cancel editing"
          disabled={extSaving}
          onClick={cancelExternalEdit}
        >
          <EyeIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn save"
          title="Save (⌘S)"
          aria-label="Save"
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
      <div className="detail-toolbar in-modal localfiles-toolbar" role="toolbar" aria-label="Editor file toolbar">
        <span className="dt-title">
          {sfName}
          <small>Editor workspace · {sfRootLabel}</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className="dt-btn"
          title="Refresh (⌘R)"
          aria-label="Refresh file"
          disabled={!sfRel || sf.status === "loading"}
          onClick={handleReloadEditorFile}
        >
          <RefreshIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn"
          title="Copy path"
          aria-label="Copy path"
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
            title="Edit (⌘E)"
            aria-label="Edit"
            onClick={startEditorEdit}
          >
            <EditIcon className="ico" />
          </button>
        ) : null}
        <button
          type="button"
          className="dt-btn danger"
          title="Delete file from disk"
          aria-label="Delete file"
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
            title="More actions"
            aria-label="More actions"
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
                Copy full path on this device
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
                Export PDF
              </button>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="dt-btn"
          title="Close (Esc)"
          aria-label="Close"
          onClick={handleEditorModalClose}
        >
          <XIcon className="ico" />
        </button>
      </div>
    );
  }

  function renderEditorEditToolbar() {
    return (
      <div className="detail-toolbar in-modal localfiles-toolbar" role="toolbar" aria-label="Editor file editor toolbar">
        <span className="dt-title">
          {sfName}
          <small>Editing editor workspace file · writes directly to disk</small>
        </span>
        <div className="dt-spacer" />
        <button
          type="button"
          className={`dt-btn${edSplit ? " accent" : ""}`}
          title="Toggle split preview"
          aria-label="Toggle split preview"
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
          title="Cancel editing · Preview (Esc)"
          aria-label="Cancel editing"
          disabled={edSaving}
          onClick={cancelEditorEdit}
        >
          <EyeIcon className="ico" />
        </button>
        <button
          type="button"
          className="dt-btn save"
          title="Save (⌘S)"
          aria-label="Save"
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
          <h1>Local files</h1>
          <div className="eyebrow">LOCAL FILES · EXTERNAL FILES &amp; EDITOR WORKSPACE</div>
        </div>
        <div className="page-head-actions">
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={refreshingAll}
            onClick={() => void handleRefreshAll()}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="localfiles-stack">
        {/* ---------------------------- External files --------------------------- */}
        <div className="file-table localfiles-panel" id="external-table" aria-label="External files">
          <div className="file-table-head">
            <div className="localfiles-head-copy">
              <h3>External files</h3>
              <span>
                {externalInitialLoading
                  ? "Loading…"
                  : `${external.total} ${external.total === 1 ? "entry" : "entries"}${
                      missingCount > 0 ? ` · ${missingCount} missing` : ""
                    } · local only, never synced`}
              </span>
            </div>
            <div className="head-tools">
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<FilesIcon className="ico" />}
                onClick={openAddExternalDialog}
              >
                Open Markdown
              </Button>
              <Button
                variant="soft"
                size="sm"
                disabled={missingCount === 0 || external.loading || Boolean(externalBusy)}
                loading={externalBusy === "clear-missing"}
                title="Remove missing entries from the list (files on disk are never deleted)"
                onClick={() => void handleClearMissing()}
              >
                Clear missing
              </Button>
              <Button
                variant="soft"
                size="sm"
                disabled={external.total === 0 || external.loading || Boolean(externalBusy)}
                title="Remove every entry from the list (files on disk are never deleted)"
                onClick={() => setClearAllOpen(true)}
              >
                Clear all
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={external.loading}
                onClick={() => void handleRefreshExternal()}
              >
                Refresh
              </Button>
            </div>
          </div>

          {external.status === "error" && external.items.length > 0 ? (
            <div className="localfiles-error-banner" role="alert">
              <span>Could not refresh external files: {external.error ?? "Unknown error"}</span>
              <button type="button" className="link-btn" onClick={() => void handleRefreshExternal()}>
                Retry
              </button>
            </div>
          ) : null}

          {externalInitialLoading ? (
            <div className="localfiles-state" role="status">
              <Spinner />
              <span>Loading external files…</span>
            </div>
          ) : external.status === "error" && external.items.length === 0 ? (
            <EmptyState
              className="empty-state compact"
              icon={<FilesIcon className="ico" />}
              title="Couldn't load external files"
              description={external.error ?? "External files could not be loaded right now."}
              action={
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<RefreshIcon className="ico" />}
                  onClick={() => void handleRefreshExternal()}
                >
                  Try again
                </Button>
              }
            />
          ) : external.items.length === 0 ? (
            <EmptyState
              className="empty-state compact"
              icon={<FilesIcon className="ico" />}
              title="No external files"
              description="Open a Markdown or text file by its absolute path to reference it here. External files stay local-only and are never synced to Git."
              action={
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<FilesIcon className="ico" />}
                  onClick={openAddExternalDialog}
                >
                  Open Markdown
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
                    aria-label={`Open ${item.name}`}
                    onClick={() => handleOpenExternal(item)}
                  >
                    <span className={`file-badge${badge.className ? ` ${badge.className}` : ""}`}>
                      {badge.label}
                    </span>
                    <span className="file-copy">
                      <strong>{item.name}</strong>
                      <span title={item.path}>{item.parent || item.path}</span>
                    </span>
                    {item.starred ? (
                      <StarIcon className="ico localfiles-star" role="img" aria-label="Starred" />
                    ) : null}
                  </button>
                  <div className="localfiles-meta">
                    <span className="file-time">{formatShortDate(item.modifiedAt)}</span>
                    <span className="localfiles-size">{formatFileSize(item.sizeBytes)}</span>
                  </div>
                  <div className="localfiles-row-actions">
                    <button
                      type="button"
                      className="localfiles-action"
                      title={`Open ${item.path}`}
                      onClick={() => handleOpenExternal(item)}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="localfiles-action"
                      title={item.exists ? `Reveal ${item.name}` : "File is missing on disk"}
                      disabled={!item.exists}
                      onClick={() => void handleRevealExternal(item.path)}
                    >
                      Reveal
                    </button>
                    <button
                      type="button"
                      className="localfiles-action danger"
                      title="Remove from list (file on disk is kept)"
                      disabled={Boolean(externalBusy)}
                      onClick={() => void handleRemoveExternal(item.path)}
                    >
                      {removing ? "Removing…" : "Remove"}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* --------------------------- Editor workspace -------------------------- */}
        <div className="file-table localfiles-panel" id="editor-table" aria-label="Editor workspace">
          <div className="file-table-head">
            <div className="localfiles-head-copy">
              <h3>Editor workspace</h3>
              <span>
                {rootsInitialLoading
                  ? "Loading…"
                  : editor.root
                    ? `${editor.entries.length} ${editor.entries.length === 1 ? "item" : "items"}${
                        editor.rel ? ` in ${editor.rel}` : ""
                      } · edits write directly to disk`
                    : "Local dirs · edits write directly to disk"}
              </span>
            </div>
            <span className="chip chip-muted">Desktop only</span>
          </div>

          {editor.rootsStatus === "error" && editor.roots.length === 0 ? (
            <EmptyState
              className="empty-state compact"
              icon={<FolderIcon className="ico" />}
              title="Couldn't load editor roots"
              description={editor.rootsError ?? "Editor workspace roots could not be loaded right now."}
              action={
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<RefreshIcon className="ico" />}
                  onClick={() => void editor.loadEditorRoots()}
                >
                  Try again
                </Button>
              }
            />
          ) : rootsInitialLoading ? (
            <div className="localfiles-state" role="status">
              <Spinner />
              <span>Loading editor roots…</span>
            </div>
          ) : editor.roots.length === 0 ? (
            <EmptyState
              className="empty-state compact"
              icon={<FolderIcon className="ico" />}
              title="No editor roots found"
              description="GitMemo couldn't find a local editor workspace root. Refresh roots to try again."
              action={
                <Button
                  variant="soft"
                  size="sm"
                  leadingIcon={<RefreshIcon className="ico" />}
                  loading={editor.rootsLoading}
                  onClick={() => void editor.loadEditorRoots()}
                >
                  Refresh roots
                </Button>
              }
            />
          ) : (
            <>
              <div className="root-tabs" role="tablist" aria-label="Editor root">
                {orderedRoots.map((rootInfo) => (
                  <button
                    key={rootInfo.id}
                    type="button"
                    role="tab"
                    aria-selected={editor.root === rootInfo.id}
                    className={editor.root === rootInfo.id ? "active" : undefined}
                    data-exists={rootInfo.exists ? "true" : "false"}
                    disabled={editor.rootsLoading}
                    title={rootInfo.exists ? rootInfo.path : `${rootInfo.path} · not found`}
                    onClick={() => void handleSelectEditorRoot(rootInfo.id)}
                  >
                    {rootInfo.label}
                    <span
                      className="localfiles-root-dot"
                      data-exists={rootInfo.exists ? "true" : "false"}
                      aria-hidden="true"
                    />
                    {!rootInfo.exists ? <span className="localfiles-root-missing">Missing</span> : null}
                  </button>
                ))}
              </div>

              <div className="root-bar localfiles-root-bar">
                <nav className="localfiles-breadcrumb" aria-label="Current folder">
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
                    title={editor.rel ? "Go to parent folder" : "Already at the workspace root"}
                    disabled={!editor.rel || editor.listLoading}
                    onClick={() => void handleEditorUp()}
                  >
                    ↑ Up
                  </button>
                  <button
                    type="button"
                    className="localfiles-dir-btn"
                    title="Refresh folder"
                    disabled={!editor.root || editor.listLoading}
                    onClick={() => void handleRefreshDirectory()}
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="localfiles-dir-btn"
                    title={canCreateInRoot ? "Create a folder in this directory" : "Root folder is not available"}
                    disabled={!canCreateInRoot || editor.listLoading}
                    onClick={openNewFolderDialog}
                  >
                    New Folder
                  </button>
                  <button
                    type="button"
                    className="localfiles-dir-btn"
                    title={canCreateInRoot ? "Create a file in this directory" : "Root folder is not available"}
                    disabled={!canCreateInRoot || editor.listLoading}
                    onClick={openNewFileDialog}
                  >
                    New File
                  </button>
                </div>
              </div>

              <div className="localfiles-disk-note">
                <span className="localfiles-disk-warning">
                  Edits here write directly to local disk and are not tracked in Git.
                </span>
                {currentDirAbs ? (
                  <code className="localfiles-dir-path" title={currentDirAbs}>
                    {currentDirAbs}
                  </code>
                ) : null}
              </div>

              {editor.listError && editor.entries.length > 0 && !rootUnavailable ? (
                <div className="localfiles-error-banner" role="alert">
                  <span>Could not refresh this folder: {editor.listError}</span>
                  <button type="button" className="link-btn" onClick={() => void handleRefreshDirectory()}>
                    Retry
                  </button>
                </div>
              ) : null}

              {!editor.root ? (
                <EmptyState
                  className="empty-state compact"
                  icon={<FolderIcon className="ico" />}
                  title="No editor root selected"
                  description="Choose a root tab above or refresh roots to load the editor workspace."
                  action={
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={<RefreshIcon className="ico" />}
                      loading={editor.rootsLoading}
                      onClick={() => void editor.loadEditorRoots()}
                    >
                      Refresh roots
                    </Button>
                  }
                />
              ) : rootUnavailable ? (
                <div className="localfiles-inline-state" role="alert">
                  <div className="localfiles-modal-icon">
                    <FolderIcon className="ico" />
                  </div>
                  <strong>{currentRoot?.label ?? "Root"} folder not found</strong>
                  <p>
                    {currentRoot?.label ?? "This root"} isn't available at{" "}
                    <code>{currentRoot?.path}</code>. Create the folder on disk or choose another root
                    tab above.
                  </p>
                  <div className="localfiles-modal-state-actions">
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={<RefreshIcon className="ico" />}
                      loading={editor.rootsLoading}
                      onClick={() => void editor.loadEditorRoots()}
                    >
                      Refresh roots
                    </Button>
                  </div>
                </div>
              ) : (editor.listLoading || editor.listStatus === "idle") && editor.entries.length === 0 ? (
                <div className="localfiles-state" role="status">
                  <Spinner />
                  <span>Loading folder…</span>
                </div>
              ) : editor.listError && editor.entries.length === 0 ? (
                <div className="localfiles-inline-state" role="alert">
                  <div className="localfiles-modal-icon">
                    <FolderIcon className="ico" />
                  </div>
                  <strong>Couldn't load this folder</strong>
                  <p>{editor.listError}</p>
                  <div className="localfiles-modal-state-actions">
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={<RefreshIcon className="ico" />}
                      loading={editor.listLoading}
                      onClick={() => void handleRefreshDirectory()}
                    >
                      Retry
                    </Button>
                  </div>
                </div>
              ) : editor.entries.length === 0 ? (
                <EmptyState
                  className="empty-state compact"
                  icon={<EditIcon className="ico" />}
                  title="This folder is empty"
                  description="Create a new file or folder here, or switch to another editor root."
                  action={
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={<PlusIcon className="ico" />}
                      disabled={!canCreateInRoot}
                      onClick={openNewFileDialog}
                    >
                      New File
                    </Button>
                  }
                />
              ) : (
                editor.entries.map((entry) => {
                  const badge = fileBadge(entry.path);
                  const fullPath = absoluteDisplayPath(currentRoot?.path, entry.path);
                  return (
                    <div className="file-row localfiles-row" key={entry.path}>
                      <button
                        type="button"
                        className="localfiles-row-main"
                        aria-label={entry.isDir ? `Open folder ${entry.name}` : `Open file ${entry.name}`}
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
                          <span className="localfiles-size">Folder</span>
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
                            title="Folder deletion isn't supported here — remove folders in your file manager"
                          >
                            <button type="button" className="localfiles-action" disabled>
                              Delete
                            </button>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="localfiles-action"
                              title={`Reveal ${entry.name}`}
                              onClick={() => void handleRevealEditor(entry.path)}
                            >
                              Reveal
                            </button>
                            <button
                              type="button"
                              className="localfiles-action"
                              title="Resolve absolute path and copy"
                              onClick={() => void handleCopyEditorPath(entry.path)}
                            >
                              Copy path
                            </button>
                            <button
                              type="button"
                              className="localfiles-action danger"
                              title={`Delete ${entry.name} from disk`}
                              onClick={() => openDeleteDialogForEntry(entry)}
                            >
                              Delete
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
        External files over 8 MB open in an external editor · Markdown renders as a formatted preview,
        other text as a monospace block · Remove from list never deletes files on disk · Editor
        workspace edits write directly to local disk.
      </p>

      {/* -------------------------- External file modal ------------------------- */}
      <ContentModal
        open={extModalOpen}
        detail
        hideHead
        title={extName}
        onClose={handleExternalModalClose}
      >
        {extEditing && extDetail ? renderExternalEditToolbar() : renderExternalReadToolbar()}

        {extEditing && extDetail ? (
          <>
            {extSaveError ? (
              <div className="localfiles-save-error" role="alert">
                Save failed: {extSaveError}. Your changes are kept in the editor.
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
                  aria-label="Edit external file"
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
                aria-label="Edit external file"
                disabled={extSaving}
                autoFocus
              />
            )}
          </>
        ) : external.detailLoading ? (
          <div className="localfiles-modal-state" role="status">
            <Spinner />
            <span>Loading file…</span>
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
                Reload from Disk
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<FolderIcon className="ico" />}
                onClick={() => void handleRevealExternal(extPath)}
              >
                Reveal
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<TrashIcon className="ico" />}
                loading={extRemoving}
                disabled={!extPath || (Boolean(externalBusy) && !extRemoving)}
                onClick={() => void handleRemoveExternal(extPath)}
              >
                Remove from list
              </Button>
            </div>
          </div>
        ) : (
          <>
            {extDiskChanged ? (
              <div className="localfiles-banner" role="status">
                <span>File changed on disk since it was last read.</span>
                <button type="button" className="link-btn" onClick={handleReloadExternal}>
                  Reload from Disk
                </button>
              </div>
            ) : null}
            <div className="detail-meta localfiles-detail-meta">
              <Badge tone="local">External file</Badge>
              <span>Not in Git</span>
              <span className="dot" />
              <code title={extPath}>{extPath}</code>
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
                This file is empty. Choose Edit (⌘E) to add content.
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
        {edEditing && editorCanEdit ? renderEditorEditToolbar() : renderEditorReadToolbar()}

        {edEditing && editorCanEdit ? (
          <>
            {edSaveError ? (
              <div className="localfiles-save-error" role="alert">
                Save failed: {edSaveError}. Your changes are kept in the editor.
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
                  aria-label="Edit editor workspace file"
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
                aria-label="Edit editor workspace file"
                disabled={edSaving}
                autoFocus
              />
            )}
          </>
        ) : sf.status === "loading" ? (
          <div className="localfiles-modal-state" role="status">
            <Spinner />
            <span>Loading file…</span>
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
                Retry
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<FolderIcon className="ico" />}
                onClick={() => void handleRevealEditor(sfRel)}
              >
                Reveal
              </Button>
              <Button variant="soft" size="sm" onClick={handleEditorModalClose}>
                Close
              </Button>
            </div>
          </div>
        ) : sf.binary ? (
          <div className="localfiles-modal-state">
            <div className="localfiles-modal-icon">
              <FilesIcon className="ico" />
            </div>
            <strong>Binary file</strong>
            <p>
              This file appears to be binary and can't be previewed or edited as text. Reveal it in
              your file manager to open it with another app.
            </p>
            <code className="localfiles-modal-path">{sfAbsPath}</code>
            <div className="localfiles-modal-state-actions">
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<FolderIcon className="ico" />}
                onClick={() => void handleRevealEditor(sfRel)}
              >
                Reveal
              </Button>
              <Button variant="soft" size="sm" onClick={handleEditorModalClose}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="detail-meta localfiles-detail-meta">
              <Badge tone="local">{sfRootLabel}</Badge>
              <span>{sfRel}</span>
              <span className="dot" />
              <code title={sfAbsPath}>{sfAbsPath}</code>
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
                This file is empty. Choose Edit (⌘E) to add content.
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
        title="Open Markdown file"
        footer={
          <>
            <Button variant="soft" size="sm" onClick={closeAddExternalDialog} disabled={adding}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={adding}
              onClick={() => void handleAddExternalSubmit()}
            >
              Open file
            </Button>
          </>
        }
      >
        <div className="localfiles-dialog-stack">
          <p>
            Enter the absolute path of a Markdown or plain text file on this device (.md,
            .markdown, .mdx, .mdc, .txt).
          </p>
          <Input
            label="File path"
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
            GitMemo indexes the path only — the file stays where it is, is never copied, and is
            never synced to Git. Files over 8 MB open only in an external editor.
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
        title="Clear all external files?"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={clearingAll}
              onClick={() => setClearAllOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={clearingAll}
              onClick={() => void handleClearAllConfirm()}
            >
              Clear all
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          This removes every external file record from the list. Files on disk are not touched.
        </p>
      </Dialog>

      {/* --------------------------- New folder dialog -------------------------- */}
      <Dialog
        open={folderDialogOpen}
        onClose={closeNewFolderDialog}
        size="sm"
        title="New folder"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={creatingFolder}
              onClick={closeNewFolderDialog}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={creatingFolder}
              onClick={() => void handleCreateFolder()}
            >
              Create folder
            </Button>
          </>
        }
      >
        <div className="localfiles-dialog-stack">
          <p>
            Creates a folder inside <code>{currentDirAbs || rootLabel}</code>.
          </p>
          <Input
            label="Folder name"
            value={folderName}
            error={folderError ?? undefined}
            placeholder="e.g. references"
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
            Nested paths like <code>docs/references</code> are allowed. Folders are created
            relative to the current directory.
          </p>
        </div>
      </Dialog>

      {/* ---------------------------- New file dialog --------------------------- */}
      <Dialog
        open={fileDialogOpen}
        onClose={closeNewFileDialog}
        size="md"
        title="New file"
        footer={
          <>
            <Button variant="soft" size="sm" disabled={creatingFile} onClick={closeNewFileDialog}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={creatingFile}
              onClick={() => void handleCreateFile()}
            >
              Create file
            </Button>
          </>
        }
      >
        <div className="localfiles-dialog-stack">
          <p>
            Creates a file in <code>{currentDirAbs || rootLabel}</code>
            {canAutoAllocateFile ? " — leave the name empty to auto-allocate untitled.md." : "."}
          </p>
          <Input
            label="File name"
            value={fileName}
            error={fileError ?? undefined}
            placeholder={
              canAutoAllocateFile
                ? "Leave empty for untitled.md, or enter notes.md"
                : "e.g. notes.md"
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
            label="Initial content (optional)"
            mono
            rows={8}
            value={fileContent}
            placeholder="# Notes"
            disabled={creatingFile}
            onChange={(event) => setFileContent(event.target.value)}
          />
          <p className="localfiles-dialog-note">
            Nested paths like <code>docs/notes.md</code> are allowed. The new file opens right after
            it is created.
          </p>
        </div>
      </Dialog>

      {/* --------------------------- Delete file dialog ------------------------- */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={closeDeleteDialog}
        size="sm"
        title="Delete file from disk?"
        footer={
          <>
            <Button variant="soft" size="sm" disabled={deleting} onClick={closeDeleteDialog}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              Delete file
            </Button>
          </>
        }
      >
        <p className="confirm-msg">
          This permanently deletes <code>{deleteTarget?.display}</code> from disk. This cannot be
          undone.
        </p>
        {deleteError ? (
          <div className="localfiles-save-error localfiles-dialog-error" role="alert">
            Delete failed: {deleteError}
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}

