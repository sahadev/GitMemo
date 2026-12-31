import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type AppView = "onboarding" | "library";
export type Theme = "light" | "dark";
export type Locale = "en" | "zh";

interface AppPreferences {
  theme: Theme;
  locale: Locale;
  sidebarCollapsed: boolean;
}

interface AppState extends AppPreferences {
  /** Ephemeral top-level view; not persisted so a fresh launch starts from onboarding unless changed later. */
  view: AppView;
  setView: (view: AppView) => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  setLocale: (locale: Locale) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  resetPreferences: () => void;
}

/** Dev/verification override: `VITE_START_VIEW=library pnpm build` opens the library view directly. */
const START_VIEW: AppView = import.meta.env.VITE_START_VIEW === "library" ? "library" : "onboarding";

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: "light",
  locale: "en",
  sidebarCollapsed: false,
};

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      view: START_VIEW,
      ...DEFAULT_PREFERENCES,
      setView: (view) => set({ view }),
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set((state) => ({ theme: state.theme === "light" ? "dark" : "light" })),
      setLocale: (locale) => set({ locale }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      resetPreferences: () => set({ ...DEFAULT_PREFERENCES }),
    }),
    {
      name: "gitmemo-2.0-app",
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        theme: state.theme,
        locale: state.locale,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
    },
  ),
);
