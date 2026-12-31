import type { OverviewData } from "../types/data";
import { invokeCommand, isTauriRuntime } from "./invoke";

/**
 * Temporary browser/dev fixture. The desktop runtime reads the real overview through
 * the Tauri command `get_overview` (logic layer: stats + recent activity + storage + CLI).
 */
export const MOCK_OVERVIEW_DATA: OverviewData = {
  stats: {
    totalItems: 1920,
    notes: { total: 420, manual: 186, scratch: 198, plan: 36, daily: 0 },
    conversations: { total: 156, claudeCode: 104, codex: 52, other: 0 },
    clips: { total: 1280, text: 1012, images: 268 },
    imports: 64,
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
  meta: {
    syncDir: "~/.gitmemo (mock)",
    indexDb: "~/.gitmemo/.metadata/index.db (mock)",
    indexedDocuments: 1920,
    computedAt: "2026-12-30T14:20:00+08:00",
  },
};

/** Read the homepage overview. Browser dev uses the fixture; Tauri uses the logic layer. */
export async function fetchOverview(): Promise<OverviewData> {
  if (isTauriRuntime()) {
    return invokeCommand<OverviewData>("get_overview");
  }
  return MOCK_OVERVIEW_DATA;
}
