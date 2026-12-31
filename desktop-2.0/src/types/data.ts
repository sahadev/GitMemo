export type DataStatus = "idle" | "loading" | "ready" | "error";

/** One page returned by a paged query loader. */
export interface PagedResult<T> {
  items: T[];
  hasMore: boolean;
  total?: number;
}

export type ActivityType = "note" | "plan" | "conversation" | "clip" | "import" | "config";
export type ActivityState = "new" | "draft" | "synced";

export interface NoteStats {
  total: number;
  manual: number;
  scratch: number;
  plan: number;
  daily: number;
}

export interface ConversationStats {
  total: number;
  claudeCode: number;
  codex: number;
  other: number;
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
  imports: number;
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

export interface OverviewMeta {
  syncDir: string;
  indexDb: string;
  indexedDocuments: number;
  computedAt: string;
}

export interface OverviewData {
  stats: OverviewStats;
  recentActivity: RecentActivityItem[];
  storage: StorageSummary;
  cli: CliInfo;
  meta: OverviewMeta;
}

export interface CommitResult {
  committed: boolean;
}

export type ChangeScope =
  | "notes"
  | "clips"
  | "conversations"
  | "plans"
  | "favorites"
  | "imports"
  | "config"
  | "library";

export interface LibraryChangeEvent {
  scope: ChangeScope;
  commitId: string | null;
  changedPaths: string[];
  at: string;
}
