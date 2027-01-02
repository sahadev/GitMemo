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


/** External file path requested via OS file associations. */
export function usePendingExternalPath() {
  const pendingExternalPath = useAppStore((state) => state.pendingExternalPath);
  const setPendingExternalPath = useAppStore((state) => state.setPendingExternalPath);
  const consumePendingExternalPath = useAppStore((state) => state.consumePendingExternalPath);
  return { pendingExternalPath, setPendingExternalPath, consumePendingExternalPath };
}

/** Cross-page request to open a specific Settings section. */
export function useSettingsSection() {
  const settingsSection = useAppStore((state) => state.settingsSection);
  const openSettingsSection = useAppStore((state) => state.openSettingsSection);
  const consumeSettingsSection = useAppStore((state) => state.consumeSettingsSection);
  return { settingsSection, openSettingsSection, consumeSettingsSection };
}


/** Request a global overlay (Quick Search / Quick Paste) from UI chrome like the topbar field. */
export function useOverlayRequest() {
  const overlayRequest = useAppStore((state) => state.overlayRequest);
  const requestOverlay = useAppStore((state) => state.requestOverlay);
  const consumeOverlayRequest = useAppStore((state) => state.consumeOverlayRequest);
  return { overlayRequest, requestOverlay, consumeOverlayRequest };
}
