import { useDataStore } from "../stores";

/**
 * Local editor workspace slice: roots, current root + directory listing, and
 * the selected file. `loadEditorRoots()` selects an existing root on first load
 * and loads its root directory; file/dir mutations refresh the directory listing.
 */
export function useEditorWorkspace() {
  const workspace = useDataStore((state) => state.editorWorkspace);
  const loadEditorRoots = useDataStore((state) => state.loadEditorRoots);
  const selectEditorRoot = useDataStore((state) => state.selectEditorRoot);
  const openEditorDirectory = useDataStore((state) => state.openEditorDirectory);
  const refreshEditorDirectory = useDataStore((state) => state.refreshEditorDirectory);
  const openEditorFile = useDataStore((state) => state.openEditorFile);
  const closeEditorFile = useDataStore((state) => state.closeEditorFile);
  const saveEditorFileDetail = useDataStore((state) => state.saveEditorFileDetail);
  const createEditorFile = useDataStore((state) => state.createEditorFile);
  const createEditorDirectory = useDataStore((state) => state.createEditorDirectory);
  const deleteEditorFile = useDataStore((state) => state.deleteEditorFile);
  const resolveEditorFileAbs = useDataStore((state) => state.resolveEditorFileAbs);
  const revealEditorFile = useDataStore((state) => state.revealEditorFile);

  return {
    roots: workspace.roots,
    rootsStatus: workspace.rootsStatus,
    rootsLoading: workspace.rootsStatus === "loading",
    rootsError: workspace.rootsError,
    rootsLoadedAt: workspace.rootsLoadedAt,
    root: workspace.root,
    rel: workspace.rel,
    entries: workspace.entries,
    listStatus: workspace.listStatus,
    listLoading: workspace.listStatus === "loading",
    listError: workspace.listError,
    loadedAt: workspace.loadedAt,
    selectedFile: workspace.selectedFile,
    selectedFileStatus: workspace.selectedFile.status,
    selectedFileLoading: workspace.selectedFile.status === "loading",
    loadEditorRoots,
    selectEditorRoot,
    openEditorDirectory,
    refreshEditorDirectory,
    refresh: refreshEditorDirectory,
    openEditorFile,
    closeEditorFile,
    saveEditorFileDetail,
    createEditorFile,
    createEditorDirectory,
    deleteEditorFile,
    resolveEditorFileAbs,
    revealEditorFile,
  };
}
