import { useAppStore } from "../stores";
import type { AppView, Theme } from "../stores";

/** Read the current top-level view and navigate through the app shell. */
export function useAppView() {
  const view = useAppStore((state) => state.view);
  const setView = useAppStore((state) => state.setView);
  return { view, setView };
}

/** Read/set the persisted UI theme. */
export function useTheme() {
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  return { theme, setTheme, toggleTheme };
}

export type { AppView, Theme };
