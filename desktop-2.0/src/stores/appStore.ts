import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type AppView = "onboarding" | "library";
export type PageId =
  | "overview"
  | "search"
  | "notes"
  | "conversations"
  | "clips"
  | "favorites"
  | "imports"
  | "config"
  | "localfiles"
  | "vault"
  | "settings";
export type Theme = "light" | "dark" | "system";
export type SettingsSection = "general" | "clipboard" | "sync" | "integrations" | "shortcuts" | "about";
export type OverlayRequest = "search" | "paste";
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
  /** Active library page inside the desktop shell. */
  page: PageId;
  setPage: (page: PageId) => void;
  /** Deep-link target requested by another surface (Quick Search/Paste, Overview activity). */
  pendingOpenPath: string | null;
  setPendingOpenPath: (path: string | null) => void;
  consumePendingOpenPath: () => void;
  /** External file path requested by OS file association / Open With. */
  pendingExternalPath: string | null;
  setPendingExternalPath: (path: string | null) => void;
  consumePendingExternalPath: () => void;
  /** Settings tab requested by another page (View sync details, update, etc.). */
  settingsSection: SettingsSection | null;
  openSettingsSection: (section: SettingsSection) => void;
  consumeSettingsSection: () => void;
  /** Request to open a global overlay (topbar search field, etc.). */
  overlayRequest: OverlayRequest | null;
  requestOverlay: (overlay: OverlayRequest) => void;
  consumeOverlayRequest: () => void;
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
  theme: "system",
  locale: "en",
  sidebarCollapsed: false,
};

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

function initialPage(): PageId {
  try {
    const stored = sessionStorage.getItem("gitmemo-2.0-page");
    if (stored && (PAGE_IDS as string[]).includes(stored)) return stored as PageId;
  } catch {
    /* sessionStorage unavailable */
  }
  return "overview";
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      view: START_VIEW,
      page: initialPage(),
      pendingOpenPath: null,
      pendingExternalPath: null,
      settingsSection: null,
      overlayRequest: null,
      ...DEFAULT_PREFERENCES,
      setView: (view) => set({ view }),
      setPage: (page) => {
        try {
          sessionStorage.setItem("gitmemo-2.0-page", page);
        } catch {
          /* sessionStorage unavailable */
        }
        set({ page });
      },
      setPendingOpenPath: (pendingOpenPath) => set({ pendingOpenPath }),
      consumePendingOpenPath: () => set({ pendingOpenPath: null }),
      setPendingExternalPath: (pendingExternalPath) => set({ pendingExternalPath }),
      consumePendingExternalPath: () => set({ pendingExternalPath: null }),
      openSettingsSection: (settingsSection) => {
        try {
          sessionStorage.setItem("gitmemo-2.0-page", "settings");
        } catch {
          /* sessionStorage unavailable */
        }
        set({ settingsSection, page: "settings" });
      },
      consumeSettingsSection: () => set({ settingsSection: null }),
      requestOverlay: (overlayRequest) => set({ overlayRequest }),
      consumeOverlayRequest: () => set({ overlayRequest: null }),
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
