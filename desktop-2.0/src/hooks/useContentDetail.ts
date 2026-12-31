import { useDataStore } from "../stores";

function isEditablePath(path: string): boolean {
  if (
    path.startsWith("plans/") ||
    path.startsWith("notes/plan/") ||
    path.startsWith("claude-config/") ||
    path.startsWith("cursor-config/")
  ) {
    return false;
  }
  return (
    path.startsWith("notes/") ||
    path.startsWith("conversations/") ||
    path.startsWith("clips/") ||
    path.startsWith("imports/")
  );
}

function isDeletablePath(path: string): boolean {
  return (
    path.startsWith("notes/") ||
    path.startsWith("conversations/") ||
    path.startsWith("clips/") ||
    path.startsWith("plans/") ||
    path.startsWith("imports/")
  );
}

/**
 * Shared "current detail" slice used by every content detail modal (notes,
 * conversations, clips, favorites, imports, config, search). There is no
 * per-path cache: `openContent(path)` replaces the single open document.
 */
export function useContentDetail() {
  const slice = useDataStore((state) => state.contentDetail);
  const openContent = useDataStore((state) => state.openContent);
  const refreshContent = useDataStore((state) => state.refreshContent);
  const closeContent = useDataStore((state) => state.closeContent);
  const saveContentDetail = useDataStore((state) => state.saveContentDetail);
  const setContentFavorite = useDataStore((state) => state.setContentFavorite);
  const deleteCurrentContent = useDataStore((state) => state.deleteCurrentContent);
  const revealContent = useDataStore((state) => state.revealContent);
  const undoDelete = useDataStore((state) => state.undoDelete);

  const detail = slice.item;
  const canEdit = detail ? isEditablePath(detail.path) && !detail.isBinary && detail.exists : false;
  const canDelete = detail ? isDeletablePath(detail.path) && detail.exists : false;

  return {
    detail,
    item: detail,
    path: slice.path ?? detail?.path ?? null,
    status: slice.status,
    loading: slice.status === "loading",
    error: slice.error,
    loadedAt: slice.loadedAt,
    canEdit,
    canDelete,
    openContent,
    refreshContent,
    closeContent,
    saveContentDetail,
    setContentFavorite,
    deleteCurrentContent,
    revealContent,
    undoDelete,
  };
}
