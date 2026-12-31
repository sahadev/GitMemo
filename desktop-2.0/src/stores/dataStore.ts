import { create } from "zustand";

export type ActivityType = "note" | "plan" | "conversation" | "clip" | "import" | "config";
export type ActivityState = "new" | "draft" | "synced";
export type DataStatus = "idle" | "loading" | "ready" | "error";

export interface NoteStats {
  total: number;
  manual: number;
  scratch: number;
  plan: number;
}

export interface ConversationStats {
  total: number;
  claudeCode: number;
  codex: number;
}

export interface ClipStats {
  total: number;
  text: number;
  images: number;
}

export interface OverviewStats {
  totalItems: number;
  notes: NoteStats;
  conversations: ConversationStats;
  clips: ClipStats;
  favorites: number;
  repositorySizeMb: number;
  unpushedItems: number;
}

export interface RecentActivityItem {
  id: string;
  title: string;
  type: ActivityType;
  path: string;
  state: ActivityState;
  source: string;
  /** Pre-formatted display time, e.g. "Today 14:20". */
  timeLabel: string;
  /** ISO timestamp for sorting/relative formatting later. */
  timestamp: string;
}

export interface StorageSummary {
  clipsUsedGb: number;
  clipsQuotaGb: number;
  textClips: number;
  images: number;
}

export type CliStatus = "ok" | "update-available" | "outdated" | "not-installed" | "unknown";

export interface CliInfo {
  status: CliStatus;
  installedVersion: string | null;
  minRequiredVersion: string;
  latestVersion: string | null;
}

export interface OverviewData {
  stats: OverviewStats;
  recentActivity: RecentActivityItem[];
  storage: StorageSummary;
  cli: CliInfo;
}

interface DataState {
  overview: OverviewData;
  overviewStatus: DataStatus;
  overviewError: string | null;
  overviewLoadedAt: string | null;

  setOverviewStats: (stats: OverviewStats) => void;
  setRecentActivity: (items: RecentActivityItem[]) => void;
  setStorageSummary: (storage: StorageSummary) => void;
  setCliInfo: (cli: CliInfo) => void;
  setOverviewStatus: (status: DataStatus) => void;
  setOverviewError: (error: string | null) => void;
  /** Placeholder loading flow until the logic-layer overview query is wired. */
  refreshOverview: () => Promise<void>;
}

const MOCK_OVERVIEW_DATA: OverviewData = {
  stats: {
    totalItems: 1920,
    notes: { total: 420, manual: 186, scratch: 198, plan: 36 },
    conversations: { total: 156, claudeCode: 104, codex: 52 },
    clips: { total: 1280, text: 1012, images: 268 },
    favorites: 38,
    repositorySizeMb: 184,
    unpushedItems: 1,
  },
  recentActivity: [
    {
      id: "act-1",
      title: "GitMemo 2.0 rewrite plan",
      type: "note",
      path: "notes/manual/gitmemo-2.0-rewrite-plan.md",
      state: "synced",
      source: "Manual",
      timeLabel: "Today 14:20",
      timestamp: "2026-12-30T14:20:00+08:00",
    },
    {
      id: "act-2",
      title: "Authorization: Bearer ***",
      type: "clip",
      path: "clips/2026-12-30/14-06-clip.md",
      state: "new",
      source: "Clipboard",
      timeLabel: "Today 14:06",
      timestamp: "2026-12-30T14:06:00+08:00",
    },
    {
      id: "act-3",
      title: "Refactoring the OAuth login flow",
      type: "conversation",
      path: "conversations/claude-code/2026-12-30-oauth-flow.md",
      state: "synced",
      source: "Claude Code",
      timeLabel: "Today 11:48",
      timestamp: "2026-12-30T11:48:00+08:00",
    },
    {
      id: "act-4",
      title: "Clarity — brand exploration.pdf",
      type: "import",
      path: "imports/2026-12-29-clarity-brand-exploration.md",
      state: "draft",
      source: "Imported",
      timeLabel: "Yesterday 17:31",
      timestamp: "2026-12-29T17:31:00+08:00",
    },
    {
      id: "act-5",
      title: "Conflict copy policy",
      type: "plan",
      path: "notes/plan/sync-conflict-policy.md",
      state: "synced",
      source: "Claude Plan",
      timeLabel: "Yesterday 22:10",
      timestamp: "2026-12-29T22:10:00+08:00",
    },
    {
      id: "act-6",
      title: "Wednesday fragments",
      type: "note",
      path: "notes/scratch/2026-12-29-ideas.md",
      state: "synced",
      source: "Scratch",
      timeLabel: "29 Dec 18:42",
      timestamp: "2026-12-29T18:42:00+08:00",
    },
    {
      id: "act-7",
      title: "Claude Code snapshot",
      type: "config",
      path: "claude-config/CLAUDE.md",
      state: "synced",
      source: "Claude Code",
      timeLabel: "29 Dec 15:02",
      timestamp: "2026-12-29T15:02:00+08:00",
    },
  ],
  storage: {
    clipsUsedGb: 1.2,
    clipsQuotaGb: 4,
    textClips: 1012,
    images: 268,
  },
  cli: {
    status: "outdated",
    installedVersion: "1.0.9",
    minRequiredVersion: "1.1.0",
    latestVersion: "1.2.0",
  },
};

export const useDataStore = create<DataState>()((set) => ({
  overview: MOCK_OVERVIEW_DATA,
  overviewStatus: "ready",
  overviewError: null,
  overviewLoadedAt: "2026-12-30T14:20:00+08:00",

  setOverviewStats: (stats) =>
    set((state) => ({ overview: { ...state.overview, stats } })),
  setRecentActivity: (recentActivity) =>
    set((state) => ({ overview: { ...state.overview, recentActivity } })),
  setStorageSummary: (storage) =>
    set((state) => ({ overview: { ...state.overview, storage } })),
  setCliInfo: (cli) =>
    set((state) => ({ overview: { ...state.overview, cli } })),
  setOverviewStatus: (overviewStatus) => set({ overviewStatus }),
  setOverviewError: (overviewError) => set({ overviewError }),

  refreshOverview: async () => {
    set({ overviewStatus: "loading", overviewError: null });
    await new Promise((resolve) => setTimeout(resolve, 200));
    set({ overviewStatus: "ready", overviewLoadedAt: new Date().toISOString() });
  },
}));
