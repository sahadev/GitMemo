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

/* -------------------------------------------------------------------------- */
/* Content DTOs (mirror gitmemo_core::services::{content, favorites})          */
/* -------------------------------------------------------------------------- */

export type ContentFolder =
  | "notes"
  | "conversations"
  | "clips"
  | "plans"
  | "imports"
  | "claude-config"
  | "cursor-config";

export type ContentSort = "updated" | "created" | "title";

export type NotesKindFilter = "all" | "manual" | "scratch" | "plan" | "import";
export type ConversationSourceFilter = "all" | "claude-code" | "codex" | "other";
export type PlanSourceFilter = "all" | "claude" | "cursor" | "other";
export type ClipKindFilter = "all" | "text" | "image";
export type SearchTypeFilter =
  | "all"
  | "conversation"
  | "note"
  | "clip"
  | "plan"
  | "config"
  | "import";
export type EditorConfigFolder = "claude-config" | "cursor-config";
export type CreateNoteKind = "manual" | "scratch";

export interface ListContentParams {
  folder: ContentFolder;
  kind?: string;
  source?: string;
  query?: string;
  starredOnly?: boolean;
  unreadOnly?: boolean;
  sort?: ContentSort;
  offset?: number;
  limit?: number;
}

export interface ContentItem {
  path: string;
  title: string;
  preview: string;
  kind: string;
  sourceType: string;
  source: string;
  tool?: string;
  date: string;
  modifiedAt: string;
  modifiedTs: number;
  sizeBytes: number;
  starred: boolean;
  unread: boolean;
  exists: boolean;
  screenshot: boolean;
  imagePath?: string;
  synced?: boolean;
  messages?: number;
  model?: string;
  project?: string;
  sessionId?: string;
}

export interface ContentListPage {
  items: ContentItem[];
  total: number;
  hasMore: boolean;
}

export interface ClipImageData {
  base64: string;
  mime: string;
  sizeBytes: number;
}

export interface ContentDetail {
  path: string;
  title: string;
  content: string;
  kind: string;
  sourceType: string;
  source: string;
  tool?: string;
  date: string;
  modifiedAt: string;
  modifiedTs: number;
  sizeBytes: number;
  starred: boolean;
  unread: boolean;
  exists: boolean;
  isBinary: boolean;
  screenshot: boolean;
  imagePath?: string;
  imageBase64?: string;
  imageMime?: string;
  synced?: boolean;
  messages?: number;
  model?: string;
  project?: string;
  sessionId?: string;
}

export interface SaveContentResult {
  path: string;
  modifiedAt: string;
  committed: boolean;
}

export interface CreateNoteInput {
  title?: string;
  content: string;
  kind: CreateNoteKind;
}

/** `create_note` flattens the created detail and adds `committed`. */
export interface CreateNoteResult extends ContentDetail {
  committed: boolean;
}

export interface DeleteContentResult {
  path: string;
  deletedPaths: string[];
  message: string;
  canUndo: boolean;
}

export interface BatchDeleteFailure {
  path: string;
  error: string;
}

export interface BatchDeleteResult {
  deletedPaths: string[];
  failed: BatchDeleteFailure[];
  message: string;
  canUndo: boolean;
}

export interface SavedLocalImage {
  path: string;
  message: string;
}

export interface ImageActionInput {
  dataUrl?: string | null;
  filePath?: string | null;
  fileName?: string | null;
}

export interface UndoDeleteResult {
  restoredPaths: string[];
  message: string;
  committed: boolean;
}

export interface SearchContentParams {
  query: string;
  type?: SearchTypeFilter;
  offset?: number;
  limit?: number;
}

export interface SearchItem {
  title: string;
  path: string;
  /** Backend field is `type` (Rust `item_type` renamed via serde). */
  type: string;
  sourceType: string;
  kind: string;
  source: string;
  snippet: string;
  date: string;
  modifiedAt: string;
  modifiedTs: number;
  starred: boolean;
  unread: boolean;
  exists: boolean;
}

export interface SearchPage {
  items: SearchItem[];
  total: number;
  hasMore: boolean;
}

export interface SaveClipsAsNoteResult {
  path: string;
  title: string;
  committed: boolean;
}

export interface CaptureNowResult {
  newCount: number;
  updatedCount: number;
  skippedCount: number;
  message: string;
}

export interface ClipImageEntry {
  path: string;
  name: string;
  sizeBytes: number;
  pairedMd?: string;
  synced: boolean;
}

export interface SyncImagesResult {
  ok: boolean;
  message: string;
  committed: boolean;
}

export interface FavoriteEntry {
  targetId: string;
  relPath?: string;
  absolutePath?: string;
  sourceType: string;
  source: string;
  title: string;
  preview: string;
  exists: boolean;
  isExternal: boolean;
  favoritedAt: string;
  modifiedAt: string;
  modifiedTs: number;
}

export interface SetFavoriteResult {
  path: string;
  favorite: boolean;
  committed: boolean;
}

/* -------------------------------------------------------------------------- */
/* Domain filter state shapes (global store filters, no per-key cache)         */
/* -------------------------------------------------------------------------- */

export interface NotesFilter {
  kind: NotesKindFilter;
  query: string;
  sort: ContentSort;
  starredOnly: boolean;
  unreadOnly: boolean;
}

export interface PlansFilter {
  source: PlanSourceFilter;
  query: string;
  sort: ContentSort;
  starredOnly: boolean;
  unreadOnly: boolean;
}

export interface ImportsFilter {
  query: string;
  sort: ContentSort;
  starredOnly: boolean;
  unreadOnly: boolean;
}

export interface ConversationsFilter {
  source: ConversationSourceFilter;
  query: string;
  sort: ContentSort;
  starredOnly: boolean;
  unreadOnly: boolean;
}

export interface ClipsFilter {
  kind: ClipKindFilter;
  query: string;
  sort: ContentSort;
  starredOnly: boolean;
  unreadOnly: boolean;
}

export interface EditorConfigFilter {
  folder: EditorConfigFolder;
  query: string;
  sort: ContentSort;
  starredOnly: boolean;
}

/* -------------------------------------------------------------------------- */
/* App-level DTOs (settings, sync, cli, integrations, unread, external files,  */
/* editor workspace, vault, app meta)                                         */
/* -------------------------------------------------------------------------- */

export type ProxyMode = "system" | "none" | "custom";
export type SensitiveClipboardAction = "redact" | "plaintext";

export interface KeyboardShortcuts {
  globalSearch: string;
  appSearch: string;
  quickNote: string;
  findInDocument: string;
  editSelected: string;
  deleteSelected: string;
  /**
   * Additional backend shortcut fields (all strings):
   * refreshSelected, favoriteSelected, toggleSplitPreview, copySelected, moreActions.
   * Indexed so legacy callers declaring only the original six keys stay assignable
   * while every backend shortcut key remains readable/writable.
   */
  [key: string]: string;
}

export interface Settings {
  autostart: boolean;
  clipboardAutostart: boolean;
  clipboardAutoRefresh: boolean;
  commitClipboardImages: boolean;
  controlCopyPaste: boolean;
  sensitiveClipboardAction: SensitiveClipboardAction;
  vaultEnabled: boolean;
  proxyMode: ProxyMode;
  proxyUrl: string;
  shortcuts: KeyboardShortcuts;
  importFileSizeLimitKb: number;
  textClipRetentionDays: number;
  clipsQuotaGb: number;
  language: string;
}

export type SettingsUpdate = Partial<Omit<Settings, "shortcuts">> & {
  shortcuts?: Partial<KeyboardShortcuts>;
};

export interface GitStatus {
  initialized: boolean;
  syncDir: string;
  remote: string;
  branch: string;
  unpushed: number;
  dirtyFiles: number;
  behind: number;
  lastCommitId: string;
  lastCommitMsg: string;
  lastCommitTime: string;
  checkedAt: string;
}

export interface SyncNowResult {
  ok: boolean;
  message: string;
  committed: boolean;
  pushed: boolean;
}

export type SyncState = "idle" | "syncing" | "success" | "failed";

export interface LogEntry {
  name: string;
  modifiedAt: string;
  content: string;
}

export type IntegrationAction = "connect" | "disconnect";

export interface IntegrationStatus {
  id: string;
  label: string;
  connected: boolean;
  summary: string;
}

export interface UpdateIntegrationResult {
  editor: string;
  connected: boolean;
  message: string;
}

export interface UnreadSnapshot {
  counts: Record<string, number>;
  unreadPaths: string[];
}

export interface UnreadCounts {
  counts: Record<string, number>;
  total: number;
}

export interface ExternalFileItem {
  path: string;
  name: string;
  parent: string;
  sizeBytes: number | null;
  modifiedAt: string | null;
  exists: boolean;
  starred?: boolean;
}

export interface ExternalFileContent {
  path: string;
  content: string;
  modifiedAt: string;
  sizeBytes: number;
}

export interface EditorRootInfo {
  id: string;
  label: string;
  path: string;
  exists: boolean;
}

export interface EditorDirEntry {
  name: string;
  path: string;
  isDir: boolean;
  sizeBytes?: number;
  modifiedAt?: string;
}

export interface EditorFileContent {
  root: string;
  rel: string;
  absPath: string;
  content: string;
  binary?: boolean;
}

export interface EditorWriteResult {
  success: boolean;
  root: string;
  rel: string;
  absPath: string;
  message: string;
}

export type VaultEntryKind =
  | "password"
  | "api_key"
  | "token"
  | "jwt"
  | "private_key"
  | "keystore_password"
  | "secret";

export interface VaultStatus {
  enabled: boolean;
  initialized: boolean;
  locked: boolean;
  entryCount: number;
}

export interface VaultEntryMeta {
  id: string;
  title: string;
  kind: VaultEntryKind;
  source: string;
  tags: string[];
  fingerprint: string;
  createdAt: string;
  updatedAt: string;
}

export interface VaultEntryDetail extends VaultEntryMeta {
  secret: string;
  note: string;
}

export interface AppMeta {
  version: string;
  name: string;
  platform: string;
  dataDir: string;
  libraryDir: string;
}

/* -------------------------------------------------------------------------- */
/* Clipboard, imports and runtime DTOs                                        */
/* -------------------------------------------------------------------------- */

export interface ClipboardStatus {
  watching: boolean;
  clipsCount: number;
  pendingImages: number;
}

export interface ClipSaveOutcome {
  saved: boolean;
  path?: string;
  redacted: boolean;
  vaultSaved: boolean;
  message: string;
}

export interface ClipCleanupResult {
  removedCount: number;
  freedBytes: number;
  message: string;
  ranAt: string;
}

export interface ImportedFile {
  originalName: string;
  destPath: string;
  category: string;
  size: number;
}

export interface ImportRejection {
  path: string;
  fileName: string;
  size: number | null;
  reason: string;
}

export interface ImportResult {
  imported: ImportedFile[];
  rejected: ImportRejection[];
  message: string;
}

export interface ImportCheckResult {
  accepted: string[];
  rejected: ImportRejection[];
  maxSize: number;
  total: number;
  acceptedCount: number;
  rejectedCount: number;
}

export type ImportMode = "files" | "markdown";

export interface RemoteResult {
  remote: string;
}

export interface BranchResult {
  branch: string;
}

export interface UpdateCheckResult {
  available: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  publishedAt?: string;
  notes?: string;
  message: string;
}

/* -------------------------------------------------------------------------- */
/* Bootstrap / onboarding / OAuth DTOs                                        */
/* -------------------------------------------------------------------------- */

export interface BootstrapState {
  initialized: boolean;
  syncDir: string;
  remote: string;
  branch: string;
  libraryReady: boolean;
  hasConfig: boolean;
}

export interface InitRequest {
  /** Empty string means local-only mode. */
  gitUrl: string;
  branch?: string;
  sshKeyPath?: string;
  lang?: string;
  editors?: string[];
}

export interface InitStep {
  id: string;
  title: string;
  ok: boolean;
  message: string;
}

export interface InitResult {
  ok: boolean;
  syncDir: string;
  steps: InitStep[];
  sshPublicKey?: string;
  deployKeysUrl?: string;
  remote: string;
  branch: string;
}

export interface FinalizeOnboardingResult {
  ok: boolean;
  syncDir: string;
  steps: InitStep[];
}

export interface GitRemoteTestResult {
  ok: boolean;
  message: string;
}

export interface SshKeyCandidate {
  path: string;
  publicKey: string;
  source: string;
  recommended: boolean;
  reason: string | null;
  encrypted: boolean;
}

export interface SshKeyScanResult {
  candidates: SshKeyCandidate[];
  recommendedKeyPath: string | null;
  deployKeysUrl: string | null;
}

export type OAuthProvider = "github" | "gitee";

export interface OAuthClientStatus {
  githubClientId: string;
  githubConfigured: boolean;
  giteeClientId: string;
  giteeConfigured: boolean;
  giteeCallback: string;
}

export interface OAuthDeviceInfo {
  userCode: string;
  verificationUri: string;
  interval: number;
  expiresIn: number;
}

export type OAuthPollStatus = "pending" | "authorized" | "error";

export interface OAuthPollResult {
  status: OAuthPollStatus;
  waitSeconds?: number;
  error?: string;
  provider?: string;
  userLogin?: string;
  repoFullName?: string;
  repoHtmlUrl?: string;
  repoCloneUrl?: string;
  repoCreated?: boolean;
}

export interface OAuthLoginOptions {
  repo?: string;
  createRepo?: boolean;
  lang?: string;
}

export interface GitSyncEvent {
  ok: boolean;
  message: string;
}

export interface SavedAttachment {
  path: string;
  markdown: string;
  message: string;
}

export interface ExternalOpenTarget {
  kind: "sync" | "external-file" | "unsupported" | string;
  filePath: string;
  relPath?: string | null;
  page?: string | null;
}

export interface ExternalFileChangedEvent {
  filePath: string;
  exists: boolean;
  lastModifiedAt?: string | null;
}

export interface UpdaterProgress {
  downloaded: number;
  total?: number | null;
  percent?: number | null;
}
