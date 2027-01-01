import { useAppStore } from "../stores";
import type { AppView, PageId, Theme } from "../stores";

/** Read the current top-level view and navigate through the app shell. */
export function useAppView() {
  const view = useAppStore((state) => state.view);
  const setView = useAppStore((state) => state.setView);
  return { view, setView };
}

/** Read/set the active library page (Overview, Notes, Clips, ...). */
export function usePage() {
  const page = useAppStore((state) => state.page);
  const setPage = useAppStore((state) => state.setPage);
  return { page, setPage };
}

/** Sidebar collapsed state and toggle. */
export function useSidebar() {
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);
  const setSidebarCollapsed = useAppStore((state) => state.setSidebarCollapsed);
  return { sidebarCollapsed, toggleSidebar, setSidebarCollapsed };
}

/** Read/set the persisted UI theme. */
export function useTheme() {
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  return { theme, setTheme, toggleTheme };
}

export type { AppView, PageId, Theme };


/** Deep-link path requested by Quick Search/Paste or Overview activity rows. */
export function usePendingOpenPath() {
  const pendingOpenPath = useAppStore((state) => state.pendingOpenPath);
  const setPendingOpenPath = useAppStore((state) => state.setPendingOpenPath);
  const consumePendingOpenPath = useAppStore((state) => state.consumePendingOpenPath);
  return { pendingOpenPath, setPendingOpenPath, consumePendingOpenPath };
}
