import { create } from "zustand";
import {
  addExternalFile as addExternalFileService,
  captureConversationsNow as captureConversationsNowService,
  checkForUpdates as checkForUpdatesService,
  openExternalUrl as openExternalUrlService,
  printCurrentWindow as printCurrentWindowService,
  sendDesktopNotification as sendDesktopNotificationService,
  installAppUpdate as installAppUpdateService,
  checkImportFiles as checkImportFilesService,
  cleanupClips as cleanupClipsService,
  clearCrashLogs as clearCrashLogsService,
  clearExternalFiles as clearExternalFilesService,
  clearMissingExternalFiles as clearMissingExternalFilesService,
  clearSyncLogs as clearSyncLogsService,
  commitLibraryChanges,
  createEditorDirectory as createEditorDirectoryService,
  createEditorFile as createEditorFileService,
  createNote as createNoteService,
  deleteClipImage as deleteClipImageService,
  deleteClips as deleteClipsService,
  setExternalFileStarred as setExternalFileStarredService,
  classifyExternalOpenTarget as classifyExternalOpenTargetService,
  pickSingleFile as pickSingleFileService,
  readClipboardTextRaw as readClipboardTextRawService,
  deleteContent as deleteContentService,
  saveImageToLocal as saveImageToLocalService,
  copyImageToClipboard as copyImageToClipboardService,
  deleteEditorFile as deleteEditorFileService,
  deleteVaultEntry as deleteVaultEntryService,
  detectCli as detectCliService,
  fetchOverview,
  getAppMeta as getAppMetaService,
  getBootstrapState as getBootstrapStateService,
  getCleanupState as getCleanupStateService,
  getCliStatus as getCliStatusService,
  getClipboardStatus as getClipboardStatusService,
  writeClipboardText as writeClipboardTextService,
  clearClipboardIfUnchanged as clearClipboardIfUnchangedService,
  getCrashLogs as getCrashLogsService,
  getEditorRoots as getEditorRootsService,
  getGitStatus as getGitStatusService,
  getIntegrationsStatus as getIntegrationsStatusService,
  getSettings as getSettingsService,
  getSshPublicKey as getSshPublicKeyService,
  getSyncLogs as getSyncLogsService,
  getUnreadCounts as getUnreadCountsService,
  getUnreadState as getUnreadStateService,
  getVaultStatus as getVaultStatusService,
  importFiles as importFilesService,
  importMarkdownDocuments as importMarkdownDocumentsService,
  initGitmemo as initGitmemoService,
  finalizeOnboarding as finalizeOnboardingService,
  initVault as initVaultService,
  listClipImages as listClipImagesService,
  readClipImage as readClipImageService,
  readImageThumbnail as readImageThumbnailService,
  listContent as listContentService,
  listEditorDirectory as listEditorDirectoryService,
  listExternalFiles as listExternalFilesService,
  listFavorites as listFavoritesService,
  listVaultEntries as listVaultEntriesService,
  listenClipboardStatusChanged,
  listenGitSyncFinished,
  listenGitSyncStarted,
  listenLibraryChanges,
  listenSetupInitProgress,
  listenUpdaterProgress,
  listenTraySyncFinished,
  lockVault as lockVaultService,
  markFolderRead as markFolderReadService,
  markRead as markReadService,
  oauthGetClientStatus as oauthGetClientStatusService,
  oauthGiteeLogin as oauthGiteeLoginService,
  oauthGithubCancel as oauthGithubCancelService,
  oauthGithubPoll as oauthGithubPollService,
  oauthGithubStart as oauthGithubStartService,
  oauthSaveClient as oauthSaveClientService,
  pendingClipImageCount as pendingClipImageCountService,
  pickImportFiles as pickImportFilesService,
  readClipboardNow as readClipboardNowService,
  readContent as readContentService,

  readEditorFile as readEditorFileService,
  readExternalFile as readExternalFileService,
  removeExternalFile as removeExternalFileService,
  watchExternalFile as watchExternalFileService,
  stopExternalFileWatch as stopExternalFileWatchService,
  listenExternalFileChanged,
  resolveEditorFileAbs as resolveEditorFileAbsService,
  revealContent as revealContentService,
  revealEditorFile as revealEditorFileService,
  revealPath as revealPathService,
  revealVaultEntry as revealVaultEntryService,
  saveClipsAsNote as saveClipsAsNoteService,
  saveClipboardText as saveClipboardTextService,
  saveContent as saveContentService,
  saveEditorFile as saveEditorFileService,
  saveExternalFile as saveExternalFileService,
  saveSettings as saveSettingsService,
  scanSshKeys as scanSshKeysService,
  searchContent as searchContentService,
  savePastedAttachment as savePastedAttachmentService,
  syncConfigSnapshots as syncConfigSnapshotsService,
  setBranch as setBranchService,
  setFavorite as setFavoriteService,
  setRemote as setRemoteService,
  startClipboardWatch as startClipboardWatchService,
  stopClipboardWatch as stopClipboardWatchService,
  syncClipImage as syncClipImageService,
  syncNow as syncNowService,
  syncPendingClipImages as syncPendingClipImagesService,
  testGitRemote as testGitRemoteService,
  testRemote as testRemoteService,
  generateSshKey as generateSshKeyService,
  undoDelete as undoDeleteService,
  undoDeleteImage as undoDeleteImageService,
  unlockVault as unlockVaultService,
  updateIntegration as updateIntegrationService,
} from "../services";
import type {
  AppMeta,
  BootstrapState,
  BranchResult,
  BatchDeleteResult,
  CaptureNowResult,
  CliInfo,
  ClipCleanupResult,
  ClipImageEntry,
  ClipSaveOutcome,
  ClipboardStatus,
  ClipsFilter,
  CommitResult,
  ContentDetail,
  ContentFolder,
  ContentItem,
  ContentListPage,
  ContentSort,
  ConversationsFilter,
  CreateNoteInput,
  CreateNoteResult,
  DataStatus,
  DeleteContentResult,
  EditorConfigFilter,
  EditorConfigFolder,
  EditorDirEntry,
  EditorFileContent,
  EditorRootInfo,
  EditorWriteResult,
  ExternalFileContent,
  ExternalFileChangedEvent,
  ExternalFileItem,
  ExternalOpenTarget,
  FavoriteEntry,
  GitRemoteTestResult,
  GitStatus,
  ImageActionInput,
  ImportCheckResult,
  ImportMode,
  ImportResult,
  ImportsFilter,
  InitRequest,
  InitResult,
  InitStep,
  IntegrationAction,
  IntegrationStatus,
  KeyboardShortcuts,
  LibraryChangeEvent,
  ListContentParams,
  LogEntry,
  NotesFilter,
  NotesKindFilter,
  OAuthClientStatus,
  OAuthDeviceInfo,
  OAuthLoginOptions,
  OAuthPollResult,
  OAuthProvider,
  OverviewData,
  PlansFilter,
  RemoteResult,
  SaveClipsAsNoteResult,
  SaveContentResult,
  SearchItem,
  SavedAttachment,
  SavedLocalImage,
  SearchTypeFilter,
  SetFavoriteResult,
  Settings,
  SettingsUpdate,
  SshKeyCandidate,
  SshKeyScanResult,
  SyncImagesResult,
  SyncNowResult,
  SyncState,
  UndoDeleteResult,
  UpdateCheckResult,
  UpdateIntegrationResult,
  VaultEntryDetail,
  VaultEntryMeta,
  VaultStatus,
} from "../types/data";
import { stripMarkdownFrontmatter } from "../utils/markdown";
import { t } from "../i18n";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGED_ITEMS = 1000;

export interface PagedSliceState<TItem, TFilter> {
  filter: TFilter;
  items: TItem[];
  total: number;
  hasMore: boolean;
  status: DataStatus;
  loadingMore: boolean;
  error: string | null;
  loadedAt: string | null;
}

export interface ClipImagesSliceState {
  items: ClipImageEntry[];
  pendingCount: number;
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface ClipPreviewEntry {
  status: "loading" | "ready" | "error";
  dataUrl?: string;
  error?: string;
}

export interface ClipPreviewsSliceState {
  entries: Record<string, ClipPreviewEntry>;
}

export interface ContentDetailSliceState {
  path: string | null;
  item: ContentDetail | null;
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface FavoritesSliceState {
  items: FavoriteEntry[];
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface SearchSliceState {
  query: string;
  type: SearchTypeFilter;
  items: SearchItem[];
  total: number;
  hasMore: boolean;
  status: DataStatus;
  loadingMore: boolean;
  error: string | null;
  loadedAt: string | null;
}

export interface SettingsSliceState {
  data: Settings | null;
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
  saving: boolean;
}

export interface GitStatusSliceState {
  data: GitStatus | null;
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface SyncSliceState {
  state: SyncState;
  message: string | null;
  lastResult: SyncNowResult | null;
}

export interface LogsSliceState {
  items: LogEntry[];
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface CliSliceState {
  data: CliInfo | null;
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface IntegrationsSliceState {
  items: IntegrationStatus[];
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
  updating: string | null;
}

export interface UnreadSliceState {
  counts: Record<string, number>;
  unreadPaths: string[];
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface ExternalFilesSliceState {
  items: ExternalFileItem[];
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface ExternalFileDetailSliceState {
  path: string | null;
  data: ExternalFileContent | null;
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface EditorSelectedFileState {
  root: string | null;
  rel: string | null;
  absPath: string | null;
  content: string;
  binary?: boolean;
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
  dirty: boolean;
}

export interface EditorWorkspaceSliceState {
  roots: EditorRootInfo[];
  rootsStatus: DataStatus;
  rootsError: string | null;
  rootsLoadedAt: string | null;
  root: string | null;
  rel: string;
  entries: EditorDirEntry[];
  listStatus: DataStatus;
  listError: string | null;
  loadedAt: string | null;
  selectedFile: EditorSelectedFileState;
}

export interface VaultSliceState {
  status: VaultStatus | null;
  entries: VaultEntryMeta[];
  revealed: VaultEntryDetail | null;
  statusState: DataStatus;
  loading: boolean;
  error: string | null;
  actionError: string | null;
  loadedAt: string | null;
  entriesLoadedAt: string | null;
}

export interface AppMetaSliceState {
  data: AppMeta | null;
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface ClipboardSliceState {
  status: ClipboardStatus | null;
  cleanup: ClipCleanupResult | null;
  statusState: DataStatus;
  loading: boolean;
  error: string | null;
  actionError: string | null;
  loadedAt: string | null;
  cleanupLoadedAt: string | null;
}

export interface ImportActionsSliceState {
  importing: boolean;
  mode: ImportMode | null;
  lastResult: ImportResult | null;
  error: string | null;
  lastCheck: ImportCheckResult | null;
  checkedAt: string | null;
}

export interface RuntimeSliceState {
  sshPublicKey: string | null;
  sshPublicKeyStatus: DataStatus;
  sshPublicKeyError: string | null;
  sshPublicKeyLoadedAt: string | null;
  updateCheck: UpdateCheckResult | null;
  updateCheckStatus: DataStatus;
  updateCheckError: string | null;
  updateCheckLoadedAt: string | null;
  updateInstallStatus: "idle" | "installing" | "error";
  updateInstallProgress: number | null;
  updateInstallError: string | null;
}

export interface BootstrapSliceState {
  state: BootstrapState | null;
  status: DataStatus;
  error: string | null;
  loadedAt: string | null;
}

export interface OnboardingSliceState {
  oauthClientStatus: OAuthClientStatus | null;
  oauthClientStatusState: DataStatus;
  oauthClientError: string | null;
  githubDevice: OAuthDeviceInfo | null;
  githubPollResult: OAuthPollResult | null;
  githubPolling: boolean;
  githubError: string | null;
  giteeResult: OAuthPollResult | null;
  giteeLoading: boolean;
  giteeError: string | null;
  initResult: InitResult | null;
  initProgressSteps: InitStep[];
  initializing: boolean;
  initError: string | null;
  remoteTestResult: GitRemoteTestResult | null;
  remoteTestLoading: boolean;
  remoteTestError: string | null;
  sshKeyScan: SshKeyScanResult | null;
  sshKeyScanLoading: boolean;
  sshKeyError: string | null;
  generatedSshKey: SshKeyCandidate | null;
  generatingSshKey: boolean;
  actionError: string | null;
  updatedAt: string | null;
}

function initialOnboardingState(): OnboardingSliceState {
  return {
    oauthClientStatus: null,
    oauthClientStatusState: "idle",
    oauthClientError: null,
    githubDevice: null,
    githubPollResult: null,
    githubPolling: false,
    githubError: null,
    giteeResult: null,
    giteeLoading: false,
    giteeError: null,
    initResult: null,
    initProgressSteps: [],
    initializing: false,
    initError: null,
    remoteTestResult: null,
    remoteTestLoading: false,
    remoteTestError: null,
    sshKeyScan: null,
    sshKeyScanLoading: false,
    sshKeyError: null,
    generatedSshKey: null,
    generatingSshKey: false,
    actionError: null,
    updatedAt: null,
  };
}

export const DEFAULT_SETTINGS: Settings = {
  autostart: false,
  clipboardAutostart: true,
  clipboardAutoRefresh: true,
  commitClipboardImages: false,
  controlCopyPaste: false,
  sensitiveClipboardAction: "redact",
  vaultEnabled: false,
  proxyMode: "system",
  proxyUrl: "",
  shortcuts: {
    globalSearch: "CmdOrCtrl+Shift+G",
    appSearch: "CmdOrCtrl+K",
    quickNote: "CmdOrCtrl+N",
    findInDocument: "CmdOrCtrl+F",
    editSelected: "CmdOrCtrl+E",
    deleteSelected: "CmdOrCtrl+Delete",
    refreshSelected: "CmdOrCtrl+R",
    favoriteSelected: "CmdOrCtrl+Shift+S",
    toggleSplitPreview: "CmdOrCtrl+\\",
    copySelected: "CmdOrCtrl+Shift+C",
    moreActions: "CmdOrCtrl+.",
  },
  importFileSizeLimitKb: 2048,
  textClipRetentionDays: 30,
  clipsQuotaGb: 4,
  language: "en",
};

const DEFAULT_NOTES_FILTER: NotesFilter = {
  kind: "all",
  query: "",
  sort: "updated",
  starredOnly: false,
  unreadOnly: false,
};

const DEFAULT_PLANS_FILTER: PlansFilter = {
  source: "all",
  query: "",
  sort: "updated",
  starredOnly: false,
  unreadOnly: false,
};

const DEFAULT_IMPORTS_FILTER: ImportsFilter = {
  query: "",
  sort: "updated",
  starredOnly: false,
  unreadOnly: false,
};

const DEFAULT_CONVERSATIONS_FILTER: ConversationsFilter = {
  source: "all",
  query: "",
  sort: "updated",
  starredOnly: false,
  unreadOnly: false,
};

const DEFAULT_CLIPS_FILTER: ClipsFilter = {
  kind: "all",
  query: "",
  sort: "updated",
  starredOnly: false,
  unreadOnly: false,
};

const DEFAULT_EDITOR_CONFIG_FILTER: EditorConfigFilter = {
  folder: "claude-config",
  query: "",
  sort: "updated",
  starredOnly: false,
};

function initialPagedState<TItem, TFilter>(filter: TFilter): PagedSliceState<TItem, TFilter> {
  return {
    filter,
    items: [],
    total: 0,
    hasMore: false,
    status: "idle",
    loadingMore: false,
    error: null,
    loadedAt: null,
  };
}

function initialSearchState(): SearchSliceState {
  return {
    query: "",
    type: "all",
    items: [],
    total: 0,
    hasMore: false,
    status: "idle",
    loadingMore: false,
    error: null,
    loadedAt: null,
  };
}

function initialContentDetailState(): ContentDetailSliceState {
  return { path: null, item: null, status: "idle", error: null, loadedAt: null };
}

function initialSelectedEditorFile(): EditorSelectedFileState {
  return {
    root: null,
    rel: null,
    absPath: null,
    content: "",
    status: "idle",
    error: null,
    loadedAt: null,
    dirty: false,
  };
}

function initialEditorWorkspaceState(): EditorWorkspaceSliceState {
  return {
    roots: [],
    rootsStatus: "idle",
    rootsError: null,
    rootsLoadedAt: null,
    root: null,
    rel: "",
    entries: [],
    listStatus: "idle",
    listError: null,
    loadedAt: null,
    selectedFile: initialSelectedEditorFile(),
  };
}

function initialExternalFileDetailState(): ExternalFileDetailSliceState {
  return { path: null, data: null, status: "idle", error: null, loadedAt: null };
}

function initialVaultState(): VaultSliceState {
  return {
    status: null,
    entries: [],
    revealed: null,
    statusState: "idle",
    loading: false,
    error: null,
    actionError: null,
    loadedAt: null,
    entriesLoadedAt: null,
  };
}

function normalizeEditorRel(rel: string): string {
  const cleaned = rel.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return cleaned === "." ? "" : cleaned;
}

function definedPatch<T extends object>(patch?: Partial<T>): Partial<T> {
  if (!patch) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) out[key] = value;
  }
  return out as Partial<T>;
}

function mergeSettingsUpdate(base: Settings, partial: SettingsUpdate): Settings {
  const { shortcuts, ...rest } = partial;
  const nextShortcuts: KeyboardShortcuts = { ...base.shortcuts };
  if (shortcuts) {
    for (const [key, value] of Object.entries(shortcuts)) {
      if (value !== undefined) nextShortcuts[key] = value;
    }
  }
  return {
    ...base,
    ...definedPatch(rest),
    shortcuts: nextShortcuts,
  };
}

type UnreadContentPatches = Pick<
  DataState,
  | "notes"
  | "plans"
  | "imports"
  | "conversations"
  | "clips"
  | "editorConfig"
  | "search"
  | "contentDetail"
>;

function patchUnreadMatches(state: DataState, matches: (path: string) => boolean): UnreadContentPatches {
  const patchItems = (items: ContentItem[]): ContentItem[] =>
    items.map((item) => (item.unread && matches(item.path) ? { ...item, unread: false } : item));
  const detail = state.contentDetail;
  const nextDetail =
    detail.item && detail.item.unread && matches(detail.item.path)
      ? { ...detail, item: { ...detail.item, unread: false } }
      : detail;
  return {
    notes: { ...state.notes, items: patchItems(state.notes.items) },
    plans: { ...state.plans, items: patchItems(state.plans.items) },
    imports: { ...state.imports, items: patchItems(state.imports.items) },
    conversations: { ...state.conversations, items: patchItems(state.conversations.items) },
    clips: { ...state.clips, items: patchItems(state.clips.items) },
    editorConfig: { ...state.editorConfig, items: patchItems(state.editorConfig.items) },
    search: {
      ...state.search,
      items: state.search.items.map((item) =>
        item.unread && matches(item.path) ? { ...item, unread: false } : item,
      ),
    },
    contentDetail: nextDetail,
  };
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function mergeFilter<T extends object>(current: T, patch?: Partial<T>): T {
  if (!patch) return current;
  const defined: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) defined[key] = value;
  }
  return { ...current, ...defined } as T;
}

function isImportsPath(path: string): boolean {
  return (
    path.startsWith("imports/") ||
    path.startsWith("notes/imports/") ||
    path.startsWith("notes/import/")
  );
}

function notesFilterMatchesPath(kind: NotesKindFilter, path: string): boolean {
  switch (kind) {
    case "manual":
      return path.startsWith("notes/manual/");
    case "scratch":
      return path.startsWith("notes/scratch/");
    case "plan":
      return path.startsWith("plans/") || path.startsWith("notes/plan/");
    case "import":
      return isImportsPath(path);
    default:
      return path.startsWith("notes/") || path.startsWith("plans/") || path.startsWith("imports/");
  }
}

interface ContentListFilter {
  kind?: string;
  source?: string;
  query?: string;
  starredOnly?: boolean;
  unreadOnly?: boolean;
  sort?: ContentSort;
}

function fetchContentPage(
  folder: ContentFolder,
  filter: ContentListFilter,
  offset: number,
  limit: number,
): Promise<ContentListPage> {
  const query = filter.query?.trim() ? filter.query : undefined;
  const params: ListContentParams = {
    folder,
    kind: filter.kind === "all" ? undefined : filter.kind,
    source: filter.source === "all" ? undefined : filter.source,
    query,
    starredOnly: filter.starredOnly ?? false,
    unreadOnly: filter.unreadOnly ?? false,
    sort: filter.sort,
    offset,
    limit,
  };
  return listContentService(params);
}

type PagedSeqKey =
  | "notes"
  | "plans"
  | "imports"
  | "conversations"
  | "clips"
  | "editorConfig";

/** Request sequence numbers guard against stale responses overwriting newer state. */
const seqCounters = {
  notes: 0,
  plans: 0,
  imports: 0,
  conversations: 0,
  clips: 0,
  editorConfig: 0,
  clipImages: 0,
  detail: 0,
  favorites: 0,
  search: 0,
  settings: 0,
  gitStatus: 0,
  syncLogs: 0,
  crashLogs: 0,
  cli: 0,
  integrations: 0,
  unread: 0,
  externalFiles: 0,
  externalFileDetail: 0,
  editorRoots: 0,
  editorDirectory: 0,
  editorFile: 0,
  vaultStatus: 0,
  vaultEntries: 0,
  appMeta: 0,
  clipboardStatus: 0,
  clipboardCleanup: 0,
  runtimeSsh: 0,
  runtimeUpdate: 0,
  bootstrap: 0,
  oauthClient: 0,
  onboardingGithubPoll: 0,
  onboardingGitee: 0,
};

interface DataState {
  overview: OverviewData | null;
  overviewStatus: DataStatus;
  overviewError: string | null;
  overviewLoadedAt: string | null;

  notes: PagedSliceState<ContentItem, NotesFilter>;
  plans: PagedSliceState<ContentItem, PlansFilter>;
  imports: PagedSliceState<ContentItem, ImportsFilter>;
  conversations: PagedSliceState<ContentItem, ConversationsFilter>;
  clips: PagedSliceState<ContentItem, ClipsFilter>;
  editorConfig: PagedSliceState<ContentItem, EditorConfigFilter>;
  clipImages: ClipImagesSliceState;
  clipPreviews: ClipPreviewsSliceState;
  contentDetail: ContentDetailSliceState;
  favorites: FavoritesSliceState;
  search: SearchSliceState;
  settings: SettingsSliceState;
  gitStatus: GitStatusSliceState;
  sync: SyncSliceState;
  syncLogs: LogsSliceState;
  crashLogs: LogsSliceState;
  cli: CliSliceState;
  integrations: IntegrationsSliceState;
  unread: UnreadSliceState;
  externalFiles: ExternalFilesSliceState;
  externalFileDetail: ExternalFileDetailSliceState;
  editorWorkspace: EditorWorkspaceSliceState;
  vault: VaultSliceState;
  appMeta: AppMetaSliceState;
  clipboard: ClipboardSliceState;
  importActions: ImportActionsSliceState;
  runtime: RuntimeSliceState;
  bootstrap: BootstrapSliceState;
  onboarding: OnboardingSliceState;

  /** The only entry point for loading/refreshing the overview domain. */
  loadOverview: () => Promise<void>;

  /**
   * Commit local changes, then synchronously reload the overview in the same flow.
   * There is no watcher/event listener for commit changes: the caller that commits
   * awaits this action and the refreshed state is written before it resolves.
   */
  commitAndRefreshOverview: (message: string) => Promise<CommitResult>;

  /**
   * Bridge core "library-changed" events (forwarded by Tauri) into this store.
   * Returns an unsubscribe function. Mounted once by the app shell hook.
   */
  startLibraryChangeBridge: () => () => void;

  /* Notes */
  loadNotes: (params?: Partial<NotesFilter>) => Promise<void>;
  loadMoreNotes: () => Promise<void>;
  refreshNotes: () => Promise<void>;

  /* Plans */
  loadPlans: (params?: Partial<PlansFilter>) => Promise<void>;
  loadMorePlans: () => Promise<void>;
  refreshPlans: () => Promise<void>;

  /* Imports */
  loadImports: (params?: Partial<ImportsFilter>) => Promise<void>;
  loadMoreImports: () => Promise<void>;
  refreshImports: () => Promise<void>;

  /* Conversations */
  loadConversations: (params?: Partial<ConversationsFilter>) => Promise<void>;
  loadMoreConversations: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  captureConversationsNow: () => Promise<CaptureNowResult>;

  /* Clips */
  loadClips: (params?: Partial<ClipsFilter>) => Promise<void>;
  loadMoreClips: () => Promise<void>;
  refreshClips: () => Promise<void>;
  saveClipsAsNote: (paths: string[]) => Promise<SaveClipsAsNoteResult>;
  savePastedAttachment: (base64Data: string, mimeType: string, fileName?: string | null) => Promise<SavedAttachment>;

  /* Editor config */
  loadEditorConfig: (params?: Partial<EditorConfigFilter>) => Promise<void>;
  loadMoreEditorConfig: () => Promise<void>;
  refreshEditorConfig: () => Promise<void>;
  setEditorConfigFolder: (folder: EditorConfigFolder) => Promise<void>;
  syncEditorConfigSnapshots: () => Promise<number>;

  /* Clip images */
  loadClipImages: () => Promise<void>;
  loadClipPreview: (imagePath: string) => Promise<void>;
  deleteClipImage: (imagePath: string) => Promise<DeleteContentResult>;
  undoDeleteImage: () => Promise<UndoDeleteResult>;
  syncClipImage: (imagePath: string) => Promise<SyncImagesResult>;
  syncPendingClipImages: () => Promise<SyncImagesResult>;

  /* Content detail */
  openContent: (path: string) => Promise<void>;
  refreshContent: () => Promise<void>;
  closeContent: () => void;
  saveContentDetail: (content: string) => Promise<SaveContentResult>;
  setContentFavorite: (favorite: boolean) => Promise<SetFavoriteResult>;
  deleteCurrentContent: () => Promise<DeleteContentResult>;

  /* Favorites */
  loadFavorites: () => Promise<void>;

  /* Search */
  searchContent: (query: string, type?: SearchTypeFilter) => Promise<void>;
  loadMoreSearch: () => Promise<void>;
  clearSearch: () => void;

  /* Cross-domain mutations */
  createNote: (input: CreateNoteInput) => Promise<CreateNoteResult>;
  saveContent: (path: string, content: string) => Promise<SaveContentResult>;
  deleteContent: (path: string) => Promise<DeleteContentResult>;
  deleteClips: (paths: string[]) => Promise<BatchDeleteResult>;
  undoDelete: () => Promise<UndoDeleteResult>;
  setFavorite: (path: string, favorite: boolean) => Promise<SetFavoriteResult>;

  /* Settings */
  loadSettings: () => Promise<void>;
  saveSettings: (settings: Settings) => Promise<Settings>;
  updateSettings: (partial: SettingsUpdate) => Promise<Settings>;

  /* Git status / sync / logs */
  loadGitStatus: () => Promise<void>;
  syncNow: () => Promise<SyncNowResult>;
  testRemote: () => Promise<string>;
  loadSyncLogs: () => Promise<void>;
  clearSyncLogs: () => Promise<void>;
  loadCrashLogs: () => Promise<void>;
  clearCrashLogs: () => Promise<void>;

  /* CLI */
  loadCli: () => Promise<void>;
  refreshCli: () => Promise<void>;

  /* Integrations */
  loadIntegrations: () => Promise<void>;
  refreshIntegrations: () => Promise<void>;
  updateIntegration: (
    editor: string,
    action: IntegrationAction | string,
  ) => Promise<UpdateIntegrationResult>;

  /* Unread */
  loadUnread: () => Promise<void>;
  markRead: (path: string) => Promise<void>;
  markFolderRead: (folder: string) => Promise<void>;

  /* External files */
  loadExternalFiles: () => Promise<void>;
  refreshExternalFiles: () => Promise<void>;
  addExternalFile: (path: string) => Promise<ExternalFileItem>;
  openExternalFile: (path: string) => Promise<void>;
  closeExternalFile: () => void;
  saveExternalFileDetail: (content: string) => Promise<ExternalFileItem>;
  removeExternalFile: (path: string) => Promise<ExternalFileItem[]>;
  setExternalStarred: (path: string, starred: boolean) => Promise<ExternalFileItem>;
  classifyExternalOpen: (filePath: string) => Promise<ExternalOpenTarget>;
  watchExternalFileChanges: (
    filePath: string,
    onChange: (event: ExternalFileChangedEvent) => void,
  ) => Promise<() => void>;
  pickExternalFile: () => Promise<string | null>;
  clearExternalFiles: () => Promise<ExternalFileItem[]>;
  clearMissingExternalFiles: () => Promise<ExternalFileItem[]>;
  revealPath: (path: string) => Promise<void>;

  /* Editor workspace */
  loadEditorRoots: () => Promise<void>;
  selectEditorRoot: (root: string) => Promise<void>;
  openEditorDirectory: (rel: string) => Promise<void>;
  refreshEditorDirectory: () => Promise<void>;
  openEditorFile: (rel: string) => Promise<void>;
  closeEditorFile: () => void;
  saveEditorFileDetail: (content: string) => Promise<EditorWriteResult>;
  createEditorFile: (rel: string, content?: string) => Promise<EditorWriteResult>;
  createEditorDirectory: (rel: string) => Promise<EditorWriteResult>;
  deleteEditorFile: (rel: string) => Promise<EditorWriteResult>;
  resolveEditorFileAbs: (rel: string) => Promise<string>;
  revealEditorFile: (rel: string) => Promise<void>;

  /* Vault */
  loadVaultStatus: () => Promise<void>;
  initVault: (password: string) => Promise<VaultStatus>;
  unlockVault: (password: string) => Promise<VaultStatus>;
  lockVault: () => Promise<VaultStatus>;
  loadVaultEntries: () => Promise<void>;
  revealVaultEntry: (id: string) => Promise<VaultEntryDetail>;
  clearRevealed: () => void;
  deleteVaultEntry: (id: string) => Promise<void>;

  /* App meta */
  loadAppMeta: () => Promise<void>;

  /* Clipboard */
  loadClipboardStatus: () => Promise<void>;
  loadCleanupState: () => Promise<void>;
  startClipboardWatch: () => Promise<ClipboardStatus>;
  stopClipboardWatch: () => Promise<ClipboardStatus>;
  toggleClipboardWatch: () => Promise<ClipboardStatus>;
  readClipboardNow: () => Promise<ClipSaveOutcome>;
  saveClipboardText: (content: string) => Promise<ClipSaveOutcome>;
  cleanupClips: () => Promise<ClipCleanupResult>;
  writeClipboardText: (text: string, suppressMs?: number) => Promise<void>;
  clearClipboardIfUnchanged: (secret: string) => Promise<boolean>;
  readClipboardTextRaw: () => Promise<string>;
  copyContentToClipboard: (path: string) => Promise<string>;

  /* Import actions */
  checkImportPaths: (paths: string[]) => Promise<ImportCheckResult>;
  importPaths: (paths: string[]) => Promise<ImportResult>;
  importMarkdownPaths: (paths: string[]) => Promise<ImportResult>;
  pickAndImportFiles: (mode: ImportMode) => Promise<ImportResult | null>;

  /* Runtime */
  loadSshPublicKey: () => Promise<void>;
  setRemote: (url: string) => Promise<RemoteResult>;
  setBranch: (name: string) => Promise<BranchResult>;
  revealContent: (path: string) => Promise<void>;
  saveImageToLocal: (input: ImageActionInput) => Promise<SavedLocalImage>;
  copyImageToClipboard: (input: ImageActionInput) => Promise<void>;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  installAppUpdate: () => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  printCurrentWindow: () => Promise<void>;

  /* Bootstrap */
  loadBootstrapState: () => Promise<void>;

  /* Onboarding */
  loadOauthClientStatus: () => Promise<void>;
  saveOauthClient: (
    provider: OAuthProvider,
    clientId: string,
    clientSecret?: string,
  ) => Promise<OAuthClientStatus>;
  startGithubOAuth: (options?: OAuthLoginOptions) => Promise<OAuthDeviceInfo>;
  pollGithubOAuth: () => Promise<OAuthPollResult>;
  cancelGithubOAuth: () => Promise<void>;
  giteeLogin: (options?: OAuthLoginOptions) => Promise<OAuthPollResult>;
  runInit: (request: InitRequest) => Promise<InitResult>;
  finalizeOnboarding: (editors: string[]) => Promise<InitResult>;
  testGitRemote: (url: string) => Promise<GitRemoteTestResult>;
  scanSshKeys: (gitUrl?: string) => Promise<SshKeyScanResult>;
  generateSshKey: (gitUrl?: string) => Promise<SshKeyCandidate>;
  resetOnboarding: () => void;
}

/**
 * Single source of truth for backend data. Each domain has exactly one state slice
 * and explicit loading actions; fetching is triggered by a single owner (page bootstrap,
 * refresh control, successful mutation, or the library-change bridge) and hooks only
 * select state and expose actions.
 */
export const useDataStore = create<DataState>()((set, get) => {
  const isActive = (status: DataStatus) => status !== "idle";

  const loadPaged = async <TItem, TFilter>(
    seqKey: PagedSeqKey,
    read: () => PagedSliceState<TItem, TFilter>,
    write: (patch: Partial<PagedSliceState<TItem, TFilter>>) => void,
    filter: TFilter,
    append: boolean,
    fetchPage: (
      filter: TFilter,
      offset: number,
      limit: number,
    ) => Promise<{ items: TItem[]; total: number; hasMore: boolean }>,
  ): Promise<void> => {
    const slice = read();
    if (append) {
      if (slice.loadingMore || slice.status === "loading" || !slice.hasMore) return;
      if (slice.items.length >= MAX_PAGED_ITEMS) {
        write({ hasMore: false });
        return;
      }
    }
    const seq = ++seqCounters[seqKey];
    const offset = append ? slice.items.length : 0;
    if (append) {
      write({ loadingMore: true, error: null });
    } else {
      write({ filter, status: "loading", loadingMore: false, error: null });
    }
    try {
      const page = await fetchPage(filter, offset, DEFAULT_PAGE_SIZE);
      if (seqCounters[seqKey] !== seq) return;
      const nextItems = (append ? [...read().items, ...page.items] : page.items).slice(
        0,
        MAX_PAGED_ITEMS,
      );
      write({
        items: nextItems,
        total: page.total,
        hasMore: page.hasMore && nextItems.length < MAX_PAGED_ITEMS,
        status: "ready",
        loadingMore: false,
        error: null,
        loadedAt: new Date().toISOString(),
      });
    } catch (cause) {
      if (seqCounters[seqKey] !== seq) return;
      const message = errorMessage(cause);
      if (append) write({ loadingMore: false, error: message });
      else write({ status: "error", loadingMore: false, error: message });
    }
  };

  const loadNotesPage = async (filter: NotesFilter, append: boolean): Promise<void> => {
    await loadPaged(
      "notes",
      () => get().notes,
      (patch) => set((state) => ({ notes: { ...state.notes, ...patch } })),
      filter,
      append,
      (current, offset, limit) => fetchContentPage("notes", current, offset, limit),
    );
  };

  const loadPlansPage = async (filter: PlansFilter, append: boolean): Promise<void> => {
    await loadPaged(
      "plans",
      () => get().plans,
      (patch) => set((state) => ({ plans: { ...state.plans, ...patch } })),
      filter,
      append,
      (current, offset, limit) => fetchContentPage("plans", current, offset, limit),
    );
  };

  const loadImportsPage = async (filter: ImportsFilter, append: boolean): Promise<void> => {
    await loadPaged(
      "imports",
      () => get().imports,
      (patch) => set((state) => ({ imports: { ...state.imports, ...patch } })),
      filter,
      append,
      (current, offset, limit) => fetchContentPage("imports", current, offset, limit),
    );
  };

  const loadConversationsPage = async (
    filter: ConversationsFilter,
    append: boolean,
  ): Promise<void> => {
    await loadPaged(
      "conversations",
      () => get().conversations,
      (patch) => set((state) => ({ conversations: { ...state.conversations, ...patch } })),
      filter,
      append,
      (current, offset, limit) => fetchContentPage("conversations", current, offset, limit),
    );
  };

  const loadClipsPage = async (filter: ClipsFilter, append: boolean): Promise<void> => {
    await loadPaged(
      "clips",
      () => get().clips,
      (patch) => set((state) => ({ clips: { ...state.clips, ...patch } })),
      filter,
      append,
      (current, offset, limit) => fetchContentPage("clips", current, offset, limit),
    );
  };

  const loadEditorConfigPage = async (
    filter: EditorConfigFilter,
    append: boolean,
  ): Promise<void> => {
    await loadPaged(
      "editorConfig",
      () => get().editorConfig,
      (patch) => set((state) => ({ editorConfig: { ...state.editorConfig, ...patch } })),
      filter,
      append,
      (current, offset, limit) =>
        fetchContentPage(current.folder, current, offset, limit),
    );
  };

  const loadSearchPage = async (
    query: string,
    type: SearchTypeFilter,
    append: boolean,
  ): Promise<void> => {
    const current = get().search;
    if (append) {
      if (current.loadingMore || current.status !== "ready" || !current.hasMore) return;
    }
    const seq = ++seqCounters.search;
    const offset = append ? current.items.length : 0;
    if (append) {
      set((state) => ({ search: { ...state.search, loadingMore: true, error: null } }));
    } else {
      set((state) => ({
        search: {
          ...state.search,
          query,
          type,
          status: "loading",
          loadingMore: false,
          error: null,
        },
      }));
    }
    try {
      const page = await searchContentService({
        query,
        type,
        offset,
        limit: DEFAULT_PAGE_SIZE,
      });
      if (seqCounters.search !== seq) return;
      set((state) => ({
        search: {
          ...state.search,
          query,
          type,
          items: append ? [...state.search.items, ...page.items] : page.items,
          total: page.total,
          hasMore: page.hasMore,
          status: "ready",
          loadingMore: false,
          error: null,
          loadedAt: new Date().toISOString(),
        },
      }));
    } catch (cause) {
      if (seqCounters.search !== seq) return;
      const message = errorMessage(cause);
      if (append) {
        set((state) => ({
          search: { ...state.search, loadingMore: false, error: message },
        }));
      } else {
        set((state) => ({
          search: { ...state.search, status: "error", loadingMore: false, error: message },
        }));
      }
    }
  };

  const loadDetail = async (path: string, keepItem: boolean): Promise<void> => {
    const seq = ++seqCounters.detail;
    const current = get().contentDetail;
    set({
      contentDetail: {
        path,
        item: keepItem ? current.item : null,
        status: "loading",
        error: null,
        loadedAt: current.loadedAt,
      },
    });
    try {
      const item = await readContentService(path);
      if (seqCounters.detail !== seq) return;
      set({
        contentDetail: {
          path: item.path || path,
          item,
          status: "ready",
          error: null,
          loadedAt: new Date().toISOString(),
        },
      });
    } catch (cause) {
      if (seqCounters.detail !== seq) return;
      set((state) => ({
        contentDetail: {
          ...state.contentDetail,
          path,
          status: "error",
          error: errorMessage(cause),
        },
      }));
    }
  };

  const refreshDetailSilentlyAfterSave = async (path: string): Promise<void> => {
    const current = get().contentDetail;
    if (current.path !== path && current.item?.path !== path) return;
    const seq = ++seqCounters.detail;
    try {
      const item = await readContentService(path);
      if (seqCounters.detail !== seq) return;
      const latest = get().contentDetail;
      if (latest.path !== path && latest.item?.path !== path) return;
      set({
        contentDetail: {
          path: item.path || path,
          item,
          status: "ready",
          error: null,
          loadedAt: new Date().toISOString(),
        },
      });
    } catch {
      // Keep the optimistic detail update already applied from save_content.
    }
  };

  const reloadOverviewIfActive = async (): Promise<void> => {
    if (get().overviewStatus !== "idle") await get().loadOverview();
  };

  const reloadFavoritesForPaths = async (paths: string[]): Promise<void> => {
    if (paths.length === 0) return;
    const favorites = get().favorites;
    if (!isActive(favorites.status)) return;
    const targets = new Set(paths);
    const affected = favorites.items.some(
      (entry) =>
        (entry.relPath ? targets.has(entry.relPath) : false) ||
        (entry.absolutePath ? targets.has(entry.absolutePath) : false),
    );
    if (affected) await get().loadFavorites();
  };

  const reloadClipImagesIfActive = async (): Promise<void> => {
    if (isActive(get().clipImages.status)) await get().loadClipImages();
  };

  function prunePagedSlice<TFilter>(
    slice: PagedSliceState<ContentItem, TFilter>,
    deleted: Set<string>,
  ): PagedSliceState<ContentItem, TFilter> | null {
    const items = slice.items.filter((item) => !deleted.has(item.path));
    if (items.length === slice.items.length) return null;
    const removed = slice.items.length - items.length;
    return {
      ...slice,
      items,
      total: Math.max(items.length, slice.total - removed),
    };
  }

  /** Patch every loaded slice immediately after a delete so the UI never
   * waits for full directory scans (e.g. 5k clip images / overview rebuild). */
  const applyLocalDeletions = (paths: string[]): void => {
    if (paths.length === 0) return;
    const deleted = new Set(paths);
    set((state) => {
      const patch: Partial<DataState> = {};
      const clips = prunePagedSlice(state.clips, deleted);
      if (clips) patch.clips = clips;
      const notes = prunePagedSlice(state.notes, deleted);
      if (notes) patch.notes = notes;
      const plans = prunePagedSlice(state.plans, deleted);
      if (plans) patch.plans = plans;
      const imports = prunePagedSlice(state.imports, deleted);
      if (imports) patch.imports = imports;
      const conversations = prunePagedSlice(state.conversations, deleted);
      if (conversations) patch.conversations = conversations;
      const editorConfig = prunePagedSlice(state.editorConfig, deleted);
      if (editorConfig) patch.editorConfig = editorConfig;

      const favoritesItems = state.favorites.items.filter(
        (entry) =>
          !(entry.relPath && deleted.has(entry.relPath)) &&
          !(entry.absolutePath && deleted.has(entry.absolutePath)),
      );
      if (favoritesItems.length !== state.favorites.items.length) {
        patch.favorites = { ...state.favorites, items: favoritesItems };
      }

      const searchItems = state.search.items.filter((item) => !deleted.has(item.path));
      if (searchItems.length !== state.search.items.length) {
        patch.search = { ...state.search, items: searchItems };
      }

      const remainingImages = state.clipImages.items.filter(
        (item) =>
          !deleted.has(item.path) && !(item.pairedMd && deleted.has(item.pairedMd)),
      );
      if (remainingImages.length !== state.clipImages.items.length) {
        patch.clipImages = {
          ...state.clipImages,
          items: remainingImages,
          pendingCount: remainingImages.filter((item) => !item.synced).length,
        };
      }

      const previewEntries = { ...state.clipPreviews.entries };
      let previewsChanged = false;
      const removedPreviewKeys = new Set(paths);
      for (const item of state.clipImages.items) {
        if (!deleted.has(item.path) && !(item.pairedMd && deleted.has(item.pairedMd))) {
          continue;
        }
        removedPreviewKeys.add(item.path);
      }
      for (const key of removedPreviewKeys) {
        if (key in previewEntries) {
          delete previewEntries[key];
          previewsChanged = true;
        }
      }
      if (previewsChanged) {
        patch.clipPreviews = { entries: previewEntries };
      }
      return patch;
    });
  };

  const refreshAfterDelete = (paths: string[]): void => {
    void Promise.all([
      reloadDomainsForPaths(paths),
      reloadFavoritesForPaths(paths),
      reloadOverviewIfActive(),
    ]).catch(() => {
      /* Local slices are already patched; background reconciliation is best-effort. */
    });
  };

  const getPagedStatus = (key: PagedSeqKey): DataStatus => {
    switch (key) {
      case "notes":
        return get().notes.status;
      case "plans":
        return get().plans.status;
      case "imports":
        return get().imports.status;
      case "conversations":
        return get().conversations.status;
      case "clips":
        return get().clips.status;
      case "editorConfig":
        return get().editorConfig.status;
    }
  };

  const reloadPagedByKey = (key: PagedSeqKey): Promise<void> => {
    switch (key) {
      case "notes":
        return get().loadNotes();
      case "plans":
        return get().loadPlans();
      case "imports":
        return get().loadImports();
      case "conversations":
        return get().loadConversations();
      case "clips":
        return get().loadClips();
      case "editorConfig":
        return get().loadEditorConfig();
      default:
        return Promise.resolve();
    }
  };

  const reloadDomainsForPaths = async (paths: string[]): Promise<void> => {
    if (paths.length === 0) return;
    const state = get();
    const tasks: Promise<void>[] = [];
    if (
      isActive(state.notes.status) &&
      paths.some((path) => notesFilterMatchesPath(state.notes.filter.kind, path))
    ) {
      tasks.push(get().loadNotes());
    }
    if (isActive(state.plans.status) && paths.some((path) => path.startsWith("plans/"))) {
      tasks.push(get().loadPlans());
    }
    if (isActive(state.imports.status) && paths.some(isImportsPath)) {
      tasks.push(get().loadImports());
    }
    if (
      isActive(state.conversations.status) &&
      paths.some((path) => path.startsWith("conversations/"))
    ) {
      tasks.push(get().loadConversations());
    }
    if (isActive(state.clips.status) && paths.some((path) => path.startsWith("clips/"))) {
      tasks.push(get().loadClips());
    }
    const configPrefix = `${state.editorConfig.filter.folder}/`;
    if (
      isActive(state.editorConfig.status) &&
      paths.some((path) => path.startsWith(configPrefix))
    ) {
      tasks.push(get().loadEditorConfig());
    }
    const search = state.search;
    if (isActive(search.status) && search.items.some((item) => paths.includes(item.path))) {
      tasks.push(get().searchContent(search.query, search.type));
    }
    await Promise.all(tasks);
  };

  const mergeClipsFirstPage = async (): Promise<void> => {
    const filter = get().clips.filter;
    const seq = ++seqCounters.clips;
    try {
      const page = await fetchContentPage("clips", filter, 0, DEFAULT_PAGE_SIZE);
      if (seqCounters.clips !== seq) return;
      set((state) => {
        const prev = state.clips;
        if (prev.status === "idle") return {};
        const freshPaths = new Set(page.items.map((item) => item.path));
        const merged = [
          ...page.items,
          ...prev.items.filter((item) => !freshPaths.has(item.path)),
        ].slice(0, MAX_PAGED_ITEMS);
        return {
          clips: {
            ...prev,
            items: merged,
            total: Math.max(page.total, merged.length),
            hasMore: page.total > merged.length && merged.length < MAX_PAGED_ITEMS,
            status: "ready",
            loadingMore: false,
            error: null,
            loadedAt: new Date().toISOString(),
          },
        };
      });
    } catch {
      // Keep the current in-memory list when a background refresh fails.
    }
  };

  const reloadForLibraryChanges = async (events: LibraryChangeEvent[]): Promise<void> => {
    if (events.length === 0) return;
    const state = get();
    const keys = new Set<PagedSeqKey>();
    let reloadFavorites = false;
    let reloadClipImages = false;
    let reloadClipboardStatus = false;
    let reloadGitStatus = false;
    let reloadUnread = false;
    let refreshClips = false;

    for (const event of events) {
      switch (event.scope) {
        case "notes":
          keys.add("notes");
          reloadUnread = true;
          break;
        case "plans":
          keys.add("plans");
          if (state.notes.filter.kind === "all" || state.notes.filter.kind === "plan") {
            keys.add("notes");
          }
          reloadUnread = true;
          break;
        case "imports":
          keys.add("imports");
          if (state.notes.filter.kind === "all" || state.notes.filter.kind === "import") {
            keys.add("notes");
          }
          break;
        case "conversations":
          keys.add("conversations");
          reloadUnread = true;
          break;
        case "clips":
          refreshClips = true;
          reloadClipImages = true;
          reloadClipboardStatus = true;
          reloadUnread = true;
          break;
        case "favorites":
          reloadFavorites = true;
          if (state.notes.filter.starredOnly) keys.add("notes");
          if (state.plans.filter.starredOnly) keys.add("plans");
          if (state.imports.filter.starredOnly) keys.add("imports");
          if (state.conversations.filter.starredOnly) keys.add("conversations");
          if (state.clips.filter.starredOnly) refreshClips = true;
          if (state.editorConfig.filter.starredOnly) keys.add("editorConfig");
          break;
        case "config": {
          const prefix = `${state.editorConfig.filter.folder}/`;
          if (
            event.changedPaths.length === 0 ||
            event.changedPaths.some((path) => path.startsWith(prefix))
          ) {
            keys.add("editorConfig");
          }
          break;
        }
        case "library":
          keys.add("notes");
          keys.add("plans");
          keys.add("imports");
          keys.add("conversations");
          keys.add("editorConfig");
          refreshClips = true;
          reloadClipImages = true;
          reloadFavorites = true;
          reloadClipboardStatus = true;
          reloadGitStatus = true;
          reloadUnread = true;
          break;
      }
    }

    const tasks: Promise<void>[] = [];
    const autoRefreshClips = state.settings.data?.clipboardAutoRefresh !== false;
    if (refreshClips && autoRefreshClips && isActive(get().clips.status)) {
      tasks.push(mergeClipsFirstPage());
    }
    if (refreshClips && !autoRefreshClips) {
      keys.delete("clips");
    }
    for (const key of keys) {
      if (isActive(getPagedStatus(key))) tasks.push(reloadPagedByKey(key));
    }
    if (reloadClipImages && isActive(get().clipImages.status)) {
      tasks.push(get().loadClipImages());
    }
    if (
      reloadClipboardStatus &&
      (get().clipboard.statusState !== "idle" || get().clipboard.status !== null)
    ) {
      tasks.push(get().loadClipboardStatus());
    }
    if (reloadFavorites && isActive(get().favorites.status)) {
      tasks.push(get().loadFavorites());
    }
    if (reloadGitStatus && isActive(get().gitStatus.status)) {
      tasks.push(get().loadGitStatus());
    }
    if (reloadUnread && isActive(get().unread.status)) {
      tasks.push(get().loadUnread());
    }
    if (get().overviewStatus !== "idle") tasks.push(get().loadOverview());
    await Promise.all(tasks);
  };

  const loadEditorDirectoryInternal = async (
    root: string,
    rel: string,
    clearEntries: boolean,
  ): Promise<void> => {
    const seq = ++seqCounters.editorDirectory;
    set((state) => ({
      editorWorkspace: {
        ...state.editorWorkspace,
        root,
        rel,
        entries: clearEntries ? [] : state.editorWorkspace.entries,
        listStatus: "loading",
        listError: null,
      },
    }));
    try {
      const entries = await listEditorDirectoryService(root, rel);
      if (seqCounters.editorDirectory !== seq) return;
      set((state) => ({
        editorWorkspace: {
          ...state.editorWorkspace,
          entries,
          listStatus: "ready",
          listError: null,
          loadedAt: new Date().toISOString(),
        },
      }));
    } catch (cause) {
      if (seqCounters.editorDirectory !== seq) return;
      set((state) => ({
        editorWorkspace: {
          ...state.editorWorkspace,
          entries: clearEntries ? [] : state.editorWorkspace.entries,
          listStatus: "error",
          listError: errorMessage(cause),
        },
      }));
    }
  };

  const refreshEditorDirectoryIfActive = async (): Promise<void> => {
    const workspace = get().editorWorkspace;
    if (!workspace.root) return;
    if (!isActive(workspace.listStatus)) return;
    await loadEditorDirectoryInternal(workspace.root, workspace.rel, false);
  };

  let vaultPending = 0;
  const beginVaultPending = () => {
    vaultPending += 1;
    set((state) => ({ vault: { ...state.vault, loading: true } }));
  };
  const endVaultPending = () => {
    vaultPending = Math.max(0, vaultPending - 1);
    const loading = vaultPending > 0;
    set((state) => ({ vault: { ...state.vault, loading } }));
  };

  const refreshUnreadAfterMark = async (wasIdle: boolean): Promise<void> => {
    try {
      if (wasIdle) {
        const snapshot = await getUnreadStateService();
        set({
          unread: {
            counts: snapshot.counts,
            unreadPaths: snapshot.unreadPaths,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        });
      } else {
        const result = await getUnreadCountsService();
        set((state) => ({
          unread: { ...state.unread, counts: result.counts, loadedAt: new Date().toISOString() },
        }));
      }
    } catch {
      // Keep the optimistic unread state when the counts refresh fails.
    }
  };

  let githubPollPromise: Promise<OAuthPollResult> | null = null;
  let clipboardPending = 0;
  const beginClipboardPending = () => {
    clipboardPending += 1;
    set((state) => ({ clipboard: { ...state.clipboard, loading: true } }));
  };
  const endClipboardPending = () => {
    clipboardPending = Math.max(0, clipboardPending - 1);
    const loading = clipboardPending > 0;
    set((state) => ({ clipboard: { ...state.clipboard, loading } }));
  };

  const refreshClipboardStatusAfterAction = async (): Promise<void> => {
    const seq = ++seqCounters.clipboardStatus;
    try {
      const status = await getClipboardStatusService();
      if (seqCounters.clipboardStatus !== seq) return;
      set((state) => ({
        clipboard: {
          ...state.clipboard,
          status,
          statusState: "ready",
          error: null,
          loadedAt: new Date().toISOString(),
        },
      }));
    } catch {
      // Keep the previous clipboard status; the action result still stands.
    }
  };

  const patchSettingsClipboardAutostart = (autostart: boolean) => {
    set((state) => ({
      settings: state.settings.data
        ? {
            ...state.settings,
            data: { ...state.settings.data, clipboardAutostart: autostart },
          }
        : state.settings,
    }));
  };

  const refreshVaultAfterClipboardSave = async (): Promise<void> => {
    const vault = get().vault;
    if (vault.statusState === "idle" && vault.status === null) return;
    const tasks: Promise<void>[] = [get().loadVaultStatus()];
    if (vault.entriesLoadedAt !== null || vault.entries.length > 0) {
      tasks.push(get().loadVaultEntries());
    }
    await Promise.all(tasks);
  };

  const reloadAfterImport = async (): Promise<void> => {
    const tasks: Promise<void>[] = [];
    if (isActive(get().imports.status)) tasks.push(get().loadImports());
    if (isActive(get().notes.status)) tasks.push(get().loadNotes());
    if (get().overviewStatus !== "idle") tasks.push(get().loadOverview());
    await Promise.all(tasks);
  };

  const runImport = async (
    mode: ImportMode,
    paths: string[],
    importer: (paths: string[]) => Promise<ImportResult>,
  ): Promise<ImportResult> => {
    set((state) => ({
      importActions: {
        ...state.importActions,
        importing: true,
        mode,
        error: null,
        lastResult: null,
      },
    }));
    try {
      const result = await importer(paths);
      if (result.imported.length > 0) await reloadAfterImport();
      set((state) => ({
        importActions: {
          ...state.importActions,
          importing: false,
          mode,
          lastResult: result,
          error: null,
        },
      }));
      return result;
    } catch (cause) {
      const message = errorMessage(cause);
      set((state) => ({
        importActions: { ...state.importActions, importing: false, mode, error: message },
      }));
      throw cause instanceof Error ? cause : new Error(message);
    }
  };

  return {
    overview: null,
    overviewStatus: "idle",
    overviewError: null,
    overviewLoadedAt: null,

    notes: initialPagedState(DEFAULT_NOTES_FILTER),
    plans: initialPagedState(DEFAULT_PLANS_FILTER),
    imports: initialPagedState(DEFAULT_IMPORTS_FILTER),
    conversations: initialPagedState(DEFAULT_CONVERSATIONS_FILTER),
    clips: initialPagedState(DEFAULT_CLIPS_FILTER),
    editorConfig: initialPagedState(DEFAULT_EDITOR_CONFIG_FILTER),
    clipImages: { items: [], pendingCount: 0, status: "idle", error: null, loadedAt: null },
    clipPreviews: { entries: {} },
    contentDetail: initialContentDetailState(),
    favorites: { items: [], status: "idle", error: null, loadedAt: null },
    search: initialSearchState(),
    settings: { data: null, status: "idle", error: null, loadedAt: null, saving: false },
    gitStatus: { data: null, status: "idle", error: null, loadedAt: null },
    sync: { state: "idle", message: null, lastResult: null },
    syncLogs: { items: [], status: "idle", error: null, loadedAt: null },
    crashLogs: { items: [], status: "idle", error: null, loadedAt: null },
    cli: { data: null, status: "idle", error: null, loadedAt: null },
    integrations: { items: [], status: "idle", error: null, loadedAt: null, updating: null },
    unread: { counts: {}, unreadPaths: [], status: "idle", error: null, loadedAt: null },
    externalFiles: { items: [], status: "idle", error: null, loadedAt: null },
    externalFileDetail: initialExternalFileDetailState(),
    editorWorkspace: initialEditorWorkspaceState(),
    vault: initialVaultState(),
    appMeta: { data: null, status: "idle", error: null, loadedAt: null },
    clipboard: {
      status: null,
      cleanup: null,
      statusState: "idle",
      loading: false,
      error: null,
      actionError: null,
      loadedAt: null,
      cleanupLoadedAt: null,
    },
    importActions: {
      importing: false,
      mode: null,
      lastResult: null,
      error: null,
      lastCheck: null,
      checkedAt: null,
    },
    runtime: {
      sshPublicKey: null,
      sshPublicKeyStatus: "idle",
      sshPublicKeyError: null,
      sshPublicKeyLoadedAt: null,
      updateCheck: null,
      updateCheckStatus: "idle",
      updateCheckError: null,
      updateCheckLoadedAt: null,
      updateInstallStatus: "idle",
      updateInstallProgress: null,
      updateInstallError: null,
    },
    bootstrap: { state: null, status: "idle", error: null, loadedAt: null },
    onboarding: initialOnboardingState(),

    loadOverview: async () => {
      set({ overviewStatus: "loading", overviewError: null });
      try {
        const overview = await fetchOverview();
        set({
          overview,
          overviewStatus: "ready",
          overviewError: null,
          overviewLoadedAt: new Date().toISOString(),
        });
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        set({ overviewStatus: "error", overviewError: message });
      }
    },

    commitAndRefreshOverview: async (message: string) => {
      const result = await commitLibraryChanges(message);
      await get().loadOverview();
      return result;
    },

    startLibraryChangeBridge: () => {
      let disposed = false;
      const unlisteners: Array<() => void> = [];
      let pendingChanges: LibraryChangeEvent[] = [];
      let changeTimer: ReturnType<typeof setTimeout> | null = null;
      const register = (promise: Promise<() => void>) => {
        void promise.then((stop) => {
          if (disposed) stop();
          else unlisteners.push(stop);
        });
      };
      register(
        listenLibraryChanges((event) => {
          if (disposed) return;
          pendingChanges.push(event);
          if (changeTimer) clearTimeout(changeTimer);
          changeTimer = setTimeout(() => {
            changeTimer = null;
            const batch = pendingChanges;
            pendingChanges = [];
            if (!disposed) void reloadForLibraryChanges(batch).catch(() => {});
          }, 180);
        }),
      );
      register(
        listenUpdaterProgress((progress) => {
          if (disposed) return;
          set((state) => ({
            runtime: {
              ...state.runtime,
              updateInstallProgress: progress.percent ?? state.runtime.updateInstallProgress,
            },
          }));
        }),
      );
      register(
        listenSetupInitProgress((step) => {
          if (disposed) return;
          set((state) => {
            if (!state.onboarding.initializing) return {};
            const existing = state.onboarding.initProgressSteps;
            const index = existing.findIndex((entry) => entry.id === step.id);
            const next =
              index >= 0
                ? existing.map((entry, idx) => (idx === index ? step : entry))
                : [...existing, step];
            return { onboarding: { ...state.onboarding, initProgressSteps: next } };
          });
        }),
      );
      register(
        listenGitSyncStarted(() => {
          if (disposed) return;
          set((state) => ({
            sync: { ...state.sync, state: "syncing", message: t("Syncing…") },
          }));
        }),
      );
      register(
        listenGitSyncFinished((event) => {
          if (disposed) return;
          set((state) => ({
            sync: {
              state: event.ok ? "success" : "failed",
              message: event.message || null,
              lastResult: {
                ok: event.ok,
                message: event.message,
                committed: event.ok,
                pushed: event.ok,
              },
            },
          }));
          const state = get();
          if (isActive(state.gitStatus.status)) void state.loadGitStatus();
          if (state.overviewStatus !== "idle") void state.loadOverview();
          if (isActive(state.syncLogs.status)) void state.loadSyncLogs();
          if (!event.ok && typeof document !== "undefined" && document.hidden) {
            void sendDesktopNotificationService(
              t("GitMemo sync failed"),
              event.message || t("Background push failed. Open GitMemo to review sync logs."),
            ).catch(() => {});
          }
        }),
      );
      register(
        listenClipboardStatusChanged((watching) => {
          if (disposed) return;
          const state = get();
          if (state.clipboard.status) {
            set({
              clipboard: {
                ...state.clipboard,
                status: { ...state.clipboard.status, watching },
              },
            });
          }
          if (state.settings.data) {
            set({
              settings: {
                ...state.settings,
                data: { ...state.settings.data, clipboardAutostart: watching },
              },
            });
          }
        }),
      );
      register(
        listenTraySyncFinished((result) => {
          if (disposed) return;
          set({
            sync: {
              state: result.ok ? "success" : "failed",
              message: result.message || null,
              lastResult: result,
            },
          });
          const state = get();
          if (isActive(state.gitStatus.status)) void state.loadGitStatus();
        }),
      );
      return () => {
        disposed = true;
        if (changeTimer) clearTimeout(changeTimer);
        pendingChanges = [];
        while (unlisteners.length > 0) {
          const stop = unlisteners.pop();
          try {
            stop?.();
          } catch {
            // ignore unlisten errors during teardown
          }
        }
      };
    },

    /* ------------------------------- Notes ------------------------------- */

    loadNotes: async (params) => {
      const filter = mergeFilter(get().notes.filter, params);
      await loadNotesPage(filter, false);
    },

    loadMoreNotes: async () => {
      await loadNotesPage(get().notes.filter, true);
    },

    refreshNotes: async () => {
      await loadNotesPage(get().notes.filter, false);
    },

    /* ------------------------------- Plans ------------------------------- */

    loadPlans: async (params) => {
      const filter = mergeFilter(get().plans.filter, params);
      await loadPlansPage(filter, false);
    },

    loadMorePlans: async () => {
      await loadPlansPage(get().plans.filter, true);
    },

    refreshPlans: async () => {
      await loadPlansPage(get().plans.filter, false);
    },

    /* ------------------------------ Imports ------------------------------ */

    loadImports: async (params) => {
      const filter = mergeFilter(get().imports.filter, params);
      await loadImportsPage(filter, false);
    },

    loadMoreImports: async () => {
      await loadImportsPage(get().imports.filter, true);
    },

    refreshImports: async () => {
      await loadImportsPage(get().imports.filter, false);
    },

    /* --------------------------- Conversations --------------------------- */

    loadConversations: async (params) => {
      const filter = mergeFilter(get().conversations.filter, params);
      await loadConversationsPage(filter, false);
    },

    loadMoreConversations: async () => {
      await loadConversationsPage(get().conversations.filter, true);
    },

    refreshConversations: async () => {
      await loadConversationsPage(get().conversations.filter, false);
    },

    captureConversationsNow: async () => {
      const result = await captureConversationsNowService();
      const tasks: Promise<void>[] = [];
      if (isActive(get().conversations.status)) tasks.push(get().loadConversations());
      tasks.push(reloadOverviewIfActive());
      await Promise.all(tasks);
      return result;
    },

    /* ------------------------------- Clips ------------------------------- */

    loadClips: async (params) => {
      const filter = mergeFilter(get().clips.filter, params);
      await loadClipsPage(filter, false);
    },

    loadMoreClips: async () => {
      await loadClipsPage(get().clips.filter, true);
    },

    refreshClips: async () => {
      await loadClipsPage(get().clips.filter, false);
    },

    saveClipsAsNote: async (paths) => {
      const result = await saveClipsAsNoteService(paths);
      const tasks: Promise<void>[] = [];
      if (isActive(get().notes.status)) tasks.push(get().loadNotes());
      tasks.push(reloadFavoritesForPaths([result.path]), reloadOverviewIfActive());
      await Promise.all(tasks);
      return result;
    },

    savePastedAttachment: async (base64Data, mimeType, fileName) => {
      const result = await savePastedAttachmentService(base64Data, mimeType, fileName);
      refreshAfterDelete([result.path]);
      return result;
    },

    /* ---------------------------- Editor config --------------------------- */

    loadEditorConfig: async (params) => {
      const filter = mergeFilter(get().editorConfig.filter, params);
      await loadEditorConfigPage(filter, false);
    },

    loadMoreEditorConfig: async () => {
      await loadEditorConfigPage(get().editorConfig.filter, true);
    },

    refreshEditorConfig: async () => {
      await loadEditorConfigPage(get().editorConfig.filter, false);
    },

    setEditorConfigFolder: async (folder) => {
      const current = get().editorConfig;
      if (current.filter.folder === folder) return;
      const filter: EditorConfigFilter = { ...current.filter, folder };
      if (!isActive(current.status)) {
        set((state) => ({ editorConfig: { ...state.editorConfig, filter } }));
        return;
      }
      await loadEditorConfigPage(filter, false);
    },

    syncEditorConfigSnapshots: async () => {
      const count = await syncConfigSnapshotsService();
      await get().loadEditorConfig();
      return count;
    },

    /* ----------------------------- Clip images ---------------------------- */

    loadClipImages: async () => {
      const seq = ++seqCounters.clipImages;
      set((state) => ({ clipImages: { ...state.clipImages, status: "loading", error: null } }));
      try {
        const [items, pendingCount] = await Promise.all([
          listClipImagesService(),
          pendingClipImageCountService(),
        ]);
        if (seqCounters.clipImages !== seq) return;
        set({
          clipImages: {
            items,
            pendingCount,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        });
      } catch (cause) {
        if (seqCounters.clipImages !== seq) return;
        set((state) => ({
          clipImages: { ...state.clipImages, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    loadClipPreview: async (imagePath) => {
      if (!imagePath) return;
      const existing = get().clipPreviews.entries[imagePath];
      if (existing) return;
      set((state) => ({
        clipPreviews: {
          entries: {
            ...state.clipPreviews.entries,
            [imagePath]: { status: "loading" },
          },
        },
      }));
      const putEntry = (entry: ClipPreviewEntry) => {
        set((state) => {
          const entries: Record<string, ClipPreviewEntry> = {
            ...state.clipPreviews.entries,
            [imagePath]: entry,
          };
          // Bounded cache: 160 entries / 32MB of data URLs (FIFO).
          const maxEntries = 160;
          const maxChars = 32 * 1024 * 1024;
          let entriesCount = 0;
          let chars = 0;
          for (const value of Object.values(entries)) {
            entriesCount += 1;
            chars += value.dataUrl?.length ?? 0;
          }
          if (entriesCount > maxEntries || chars > maxChars) {
            for (const key of Object.keys(entries)) {
              if (key === imagePath) continue;
              if (entriesCount <= maxEntries && chars <= maxChars) break;
              const value = entries[key];
              chars -= value?.dataUrl?.length ?? 0;
              entriesCount -= 1;
              delete entries[key];
            }
          }
          return { clipPreviews: { entries } };
        });
      };
      try {
        let dataUrl: string;
        try {
          const thumb = await readImageThumbnailService(imagePath, 480);
          if (!thumb) throw new Error("Empty thumbnail");
          dataUrl = `data:image/png;base64,${thumb}`;
        } catch {
          const data = await readClipImageService(imagePath);
          dataUrl = `data:${data.mime};base64,${data.base64}`;
        }
        putEntry({ status: "ready", dataUrl });
      } catch (cause) {
        putEntry({ status: "error", error: errorMessage(cause) });
      }
    },

    deleteClipImage: async (imagePath) => {
      const result = await deleteClipImageService(imagePath);
      const deleted = result.deletedPaths.length > 0 ? result.deletedPaths : [result.path];
      const detail = get().contentDetail;
      const openPaths = [detail.path, detail.item?.path].filter(
        (value): value is string => Boolean(value),
      );
      if (openPaths.some((openPath) => deleted.includes(openPath))) {
        get().closeContent();
      }
      applyLocalDeletions(deleted);
      refreshAfterDelete(deleted);
      return result;
    },

    undoDeleteImage: async () => {
      const result = await undoDeleteImageService();
      const restored = result.restoredPaths;
      void Promise.all([
        reloadDomainsForPaths(restored),
        reloadClipImagesIfActive(),
        reloadFavoritesForPaths(restored),
        reloadOverviewIfActive(),
      ]).catch(() => {});
      return result;
    },

    syncClipImage: async (imagePath) => {
      const result = await syncClipImageService(imagePath);
      const tasks: Promise<void>[] = [
        reloadClipImagesIfActive(),
        reloadOverviewIfActive(),
      ];
      if (isActive(get().clips.status)) tasks.push(get().loadClips());
      await Promise.all(tasks);
      return result;
    },

    syncPendingClipImages: async () => {
      const result = await syncPendingClipImagesService();
      const tasks: Promise<void>[] = [
        reloadClipImagesIfActive(),
        reloadOverviewIfActive(),
      ];
      if (isActive(get().clips.status)) tasks.push(get().loadClips());
      await Promise.all(tasks);
      return result;
    },

    /* --------------------------- Content detail --------------------------- */

    openContent: async (path) => {
      const target = path.trim();
      if (!target) return;
      const current = get().contentDetail;
      const samePath = current.path === target;
      await loadDetail(target, samePath && current.item !== null);
    },

    refreshContent: async () => {
      const current = get().contentDetail;
      const path = current.path ?? current.item?.path;
      if (!path) return;
      await loadDetail(path, current.item !== null);
    },

    closeContent: () => {
      seqCounters.detail += 1;
      set({ contentDetail: initialContentDetailState() });
    },

    saveContentDetail: async (content) => {
      const current = get().contentDetail;
      const path = current.path ?? current.item?.path;
      if (!path) throw new Error("No content is open");
      return get().saveContent(path, content);
    },

    setContentFavorite: async (favorite) => {
      const current = get().contentDetail;
      const path = current.path ?? current.item?.path;
      if (!path) throw new Error("No content is open");
      return get().setFavorite(path, favorite);
    },

    deleteCurrentContent: async () => {
      const current = get().contentDetail;
      const path = current.path ?? current.item?.path;
      if (!path) throw new Error("No content is open");
      return get().deleteContent(path);
    },

    /* ----------------------------- Favorites ------------------------------ */

    loadFavorites: async () => {
      const seq = ++seqCounters.favorites;
      set((state) => ({ favorites: { ...state.favorites, status: "loading", error: null } }));
      try {
        const items = await listFavoritesService();
        if (seqCounters.favorites !== seq) return;
        set({
          favorites: {
            items,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        });
      } catch (cause) {
        if (seqCounters.favorites !== seq) return;
        set((state) => ({
          favorites: { ...state.favorites, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    /* ------------------------------- Search ------------------------------- */

    searchContent: async (query, typeArg) => {
      const type = typeArg ?? get().search.type;
      await loadSearchPage(query, type, false);
    },

    loadMoreSearch: async () => {
      const current = get().search;
      await loadSearchPage(current.query, current.type, true);
    },

    clearSearch: () => {
      seqCounters.search += 1;
      set({ search: initialSearchState() });
    },

    /* ------------------------- Cross-domain mutations --------------------- */

    createNote: async (input) => {
      const result = await createNoteService(input);
      const tasks: Promise<void>[] = [];
      if (isActive(get().notes.status)) tasks.push(get().loadNotes());
      tasks.push(reloadFavoritesForPaths([result.path]), reloadOverviewIfActive());
      await Promise.all(tasks);
      return result;
    },

    saveContent: async (path, content) => {
      const result = await saveContentService(path, content);
      const detail = get().contentDetail;
      const detailMatches =
        detail.path === result.path ||
        detail.path === path ||
        detail.item?.path === result.path ||
        detail.item?.path === path;
      if (detailMatches && detail.item) {
        set((state) => {
          const current = state.contentDetail;
          if (!current.item) return {};
          return {
            contentDetail: {
              ...current,
              path: result.path,
              item: { ...current.item, content, modifiedAt: result.modifiedAt },
              status: "ready",
              error: null,
            },
          };
        });
        await refreshDetailSilentlyAfterSave(result.path);
      }
      await Promise.all([
        reloadDomainsForPaths([result.path]),
        reloadFavoritesForPaths([result.path]),
        reloadOverviewIfActive(),
      ]);
      return result;
    },

    deleteContent: async (path) => {
      const result = await deleteContentService(path);
      const deleted = result.deletedPaths.length > 0 ? result.deletedPaths : [result.path];
      const detail = get().contentDetail;
      const openPaths = [detail.path, detail.item?.path].filter(
        (value): value is string => Boolean(value),
      );
      if (openPaths.some((openPath) => deleted.includes(openPath))) {
        get().closeContent();
      }
      applyLocalDeletions(deleted);
      refreshAfterDelete(deleted);
      return result;
    },

    deleteClips: async (paths) => {
      const result = await deleteClipsService(paths);
      const deleted = result.deletedPaths;
      if (deleted.length > 0) {
        const detail = get().contentDetail;
        const openPaths = [detail.path, detail.item?.path].filter(
          (value): value is string => Boolean(value),
        );
        if (openPaths.some((openPath) => deleted.includes(openPath))) {
          get().closeContent();
        }
        applyLocalDeletions(deleted);
        refreshAfterDelete(deleted);
      }
      return result;
    },

    undoDelete: async () => {
      const result = await undoDeleteService();
      const restored = result.restoredPaths;
      const tasks: Promise<void>[] = [
        reloadDomainsForPaths(restored),
        reloadFavoritesForPaths(restored),
        reloadOverviewIfActive(),
      ];
      if (restored.some((itemPath) => itemPath.startsWith("clips/"))) {
        tasks.push(reloadClipImagesIfActive());
      }
      void Promise.all(tasks).catch(() => {});
      return result;
    },

    setFavorite: async (path, favorite) => {
      const result = await setFavoriteService(path, favorite);
      const targets = new Set([path, result.path]);
      const patchContentItems = (items: ContentItem[]): ContentItem[] =>
        items.map((item) =>
          targets.has(item.path) && item.starred !== favorite
            ? { ...item, starred: favorite }
            : item,
        );

      set((state) => {
        const detail = state.contentDetail;
        const nextDetail =
          detail.item && targets.has(detail.item.path)
            ? { ...detail, item: { ...detail.item, starred: favorite } }
            : detail;
        return {
          notes: { ...state.notes, items: patchContentItems(state.notes.items) },
          plans: { ...state.plans, items: patchContentItems(state.plans.items) },
          imports: { ...state.imports, items: patchContentItems(state.imports.items) },
          conversations: {
            ...state.conversations,
            items: patchContentItems(state.conversations.items),
          },
          clips: { ...state.clips, items: patchContentItems(state.clips.items) },
          editorConfig: {
            ...state.editorConfig,
            items: patchContentItems(state.editorConfig.items),
          },
          search: {
            ...state.search,
            items: state.search.items.map((item) =>
              targets.has(item.path) && item.starred !== favorite
                ? { ...item, starred: favorite }
                : item,
            ),
          },
          contentDetail: nextDetail,
        };
      });

      const tasks: Promise<void>[] = [];
      const starredOnlyKeys: PagedSeqKey[] = [];
      if (get().notes.filter.starredOnly) starredOnlyKeys.push("notes");
      if (get().plans.filter.starredOnly) starredOnlyKeys.push("plans");
      if (get().imports.filter.starredOnly) starredOnlyKeys.push("imports");
      if (get().conversations.filter.starredOnly) starredOnlyKeys.push("conversations");
      if (get().clips.filter.starredOnly) starredOnlyKeys.push("clips");
      if (get().editorConfig.filter.starredOnly) starredOnlyKeys.push("editorConfig");
      for (const key of starredOnlyKeys) {
        if (isActive(getPagedStatus(key))) tasks.push(reloadPagedByKey(key));
      }
      if (isActive(get().favorites.status)) tasks.push(get().loadFavorites());
      tasks.push(reloadOverviewIfActive());
      await Promise.all(tasks);
      return result;
    },

    /* ------------------------------ Settings ------------------------------ */

    loadSettings: async () => {
      const seq = ++seqCounters.settings;
      set((state) => ({ settings: { ...state.settings, status: "loading", error: null } }));
      try {
        const data = await getSettingsService();
        if (seqCounters.settings !== seq) return;
        set({
          settings: {
            data,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
            saving: false,
          },
        });
      } catch (cause) {
        if (seqCounters.settings !== seq) return;
        set((state) => ({
          settings: { ...state.settings, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    saveSettings: async (settings) => {
      seqCounters.settings += 1;
      set((state) => ({ settings: { ...state.settings, saving: true, error: null } }));
      try {
        const saved = await saveSettingsService(settings);
        set({
          settings: {
            data: saved,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
            saving: false,
          },
        });
        set((state) => ({
          vault: state.vault.status
            ? { ...state.vault, status: { ...state.vault.status, enabled: saved.vaultEnabled } }
            : state.vault,
        }));
        return saved;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ settings: { ...state.settings, saving: false, error: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    updateSettings: async (partial) => {
      const current = get().settings.data ?? DEFAULT_SETTINGS;
      const next = mergeSettingsUpdate(current, partial);
      return get().saveSettings(next);
    },

    /* -------------------------- Git status / sync ------------------------- */

    loadGitStatus: async () => {
      const seq = ++seqCounters.gitStatus;
      set((state) => ({ gitStatus: { ...state.gitStatus, status: "loading", error: null } }));
      try {
        const data = await getGitStatusService();
        if (seqCounters.gitStatus !== seq) return;
        set({
          gitStatus: { data, status: "ready", error: null, loadedAt: new Date().toISOString() },
        });
      } catch (cause) {
        if (seqCounters.gitStatus !== seq) return;
        set((state) => ({
          gitStatus: { ...state.gitStatus, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    syncNow: async () => {
      if (get().sync.state === "syncing") {
        throw new Error(t("Sync already in progress"));
      }
      set((state) => ({ sync: { ...state.sync, state: "syncing", message: null } }));
      const refreshAfterSync = async (): Promise<void> => {
        const tasks: Promise<void>[] = [get().loadGitStatus()];
        if (isActive(get().syncLogs.status)) tasks.push(get().loadSyncLogs());
        if (isActive(get().overviewStatus)) tasks.push(get().loadOverview());
        await Promise.all(tasks);
      };
      try {
        const result = await syncNowService();
        set((state) => ({
          sync: {
            ...state.sync,
            state: result.ok ? "success" : "failed",
            message: result.message,
            lastResult: result,
          },
        }));
        await refreshAfterSync();
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          sync: { ...state.sync, state: "failed", message, lastResult: null },
        }));
        await refreshAfterSync();
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    testRemote: async () => {
      try {
        return await testRemoteService();
      } catch (cause) {
        const message = errorMessage(cause);
        if (isActive(get().syncLogs.status)) await get().loadSyncLogs();
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    loadSyncLogs: async () => {
      const seq = ++seqCounters.syncLogs;
      set((state) => ({ syncLogs: { ...state.syncLogs, status: "loading", error: null } }));
      try {
        const items = await getSyncLogsService();
        if (seqCounters.syncLogs !== seq) return;
        set({
          syncLogs: { items, status: "ready", error: null, loadedAt: new Date().toISOString() },
        });
      } catch (cause) {
        if (seqCounters.syncLogs !== seq) return;
        set((state) => ({
          syncLogs: { ...state.syncLogs, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    clearSyncLogs: async () => {
      try {
        await clearSyncLogsService();
        seqCounters.syncLogs += 1;
        set({
          syncLogs: { items: [], status: "ready", error: null, loadedAt: new Date().toISOString() },
        });
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          syncLogs: { ...state.syncLogs, status: "error", error: message },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    loadCrashLogs: async () => {
      const seq = ++seqCounters.crashLogs;
      set((state) => ({ crashLogs: { ...state.crashLogs, status: "loading", error: null } }));
      try {
        const items = await getCrashLogsService();
        if (seqCounters.crashLogs !== seq) return;
        set({
          crashLogs: { items, status: "ready", error: null, loadedAt: new Date().toISOString() },
        });
      } catch (cause) {
        if (seqCounters.crashLogs !== seq) return;
        set((state) => ({
          crashLogs: { ...state.crashLogs, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    clearCrashLogs: async () => {
      try {
        await clearCrashLogsService();
        seqCounters.crashLogs += 1;
        set({
          crashLogs: { items: [], status: "ready", error: null, loadedAt: new Date().toISOString() },
        });
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          crashLogs: { ...state.crashLogs, status: "error", error: message },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    /* -------------------------------- CLI --------------------------------- */

    loadCli: async () => {
      const seq = ++seqCounters.cli;
      set((state) => ({ cli: { ...state.cli, status: "loading", error: null } }));
      try {
        const data = await getCliStatusService();
        if (seqCounters.cli !== seq) return;
        set({ cli: { data, status: "ready", error: null, loadedAt: new Date().toISOString() } });
      } catch (cause) {
        if (seqCounters.cli !== seq) return;
        set((state) => ({ cli: { ...state.cli, status: "error", error: errorMessage(cause) } }));
      }
    },

    refreshCli: async () => {
      const seq = ++seqCounters.cli;
      set((state) => ({ cli: { ...state.cli, status: "loading", error: null } }));
      try {
        const data = await detectCliService();
        if (seqCounters.cli !== seq) return;
        set({ cli: { data, status: "ready", error: null, loadedAt: new Date().toISOString() } });
      } catch (cause) {
        if (seqCounters.cli !== seq) return;
        set((state) => ({ cli: { ...state.cli, status: "error", error: errorMessage(cause) } }));
      }
    },

    /* ---------------------------- Integrations ---------------------------- */

    loadIntegrations: async () => {
      const seq = ++seqCounters.integrations;
      set((state) => ({ integrations: { ...state.integrations, status: "loading", error: null } }));
      try {
        const items = await getIntegrationsStatusService();
        if (seqCounters.integrations !== seq) return;
        set((state) => ({
          integrations: {
            ...state.integrations,
            items,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        }));
      } catch (cause) {
        if (seqCounters.integrations !== seq) return;
        set((state) => ({
          integrations: { ...state.integrations, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    refreshIntegrations: async () => {
      await get().loadIntegrations();
    },

    updateIntegration: async (editor, action) => {
      if (get().integrations.updating) {
        throw new Error("An integration update is already in progress");
      }
      set((state) => ({
        integrations: { ...state.integrations, updating: editor, error: null },
      }));
      try {
        const result = await updateIntegrationService(editor, action);
        await get().loadIntegrations();
        set((state) => ({
          integrations: { ...state.integrations, updating: null },
        }));
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          integrations: { ...state.integrations, updating: null, error: message },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    /* ------------------------------- Unread ------------------------------- */

    loadUnread: async () => {
      const seq = ++seqCounters.unread;
      set((state) => ({ unread: { ...state.unread, status: "loading", error: null } }));
      try {
        const snapshot = await getUnreadStateService();
        if (seqCounters.unread !== seq) return;
        set({
          unread: {
            counts: snapshot.counts,
            unreadPaths: snapshot.unreadPaths,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        });
      } catch (cause) {
        if (seqCounters.unread !== seq) return;
        set((state) => ({
          unread: { ...state.unread, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    markRead: async (path) => {
      const trimmed = path.trim();
      try {
        await markReadService(trimmed);
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ unread: { ...state.unread, error: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      }
      const folder = trimmed.split("/")[0] ?? "";
      const wasIdle = get().unread.status === "idle";
      set((state) => {
        const counts = { ...state.unread.counts };
        if (folder && typeof counts[folder] === "number") {
          counts[folder] = Math.max(0, counts[folder] - 1);
        }
        return {
          ...patchUnreadMatches(state, (candidate) => candidate === trimmed),
          unread: {
            ...state.unread,
            counts,
            unreadPaths: state.unread.unreadPaths.filter((candidate) => candidate !== trimmed),
            ...(wasIdle
              ? {}
              : { status: "ready" as DataStatus, error: null, loadedAt: new Date().toISOString() }),
          },
        };
      });
      await refreshUnreadAfterMark(wasIdle);
    },

    markFolderRead: async (folder) => {
      const target = folder.trim();
      const prefix = target ? `${target}/` : "";
      try {
        await markFolderReadService(target);
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ unread: { ...state.unread, error: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      }
      const wasIdle = get().unread.status === "idle";
      set((state) => {
        const counts = { ...state.unread.counts };
        if (target === "notes" || target === "conversations" || target === "plans") {
          counts[target] = 0;
        }
        return {
          ...patchUnreadMatches(state, (candidate) => prefix !== "" && candidate.startsWith(prefix)),
          unread: {
            ...state.unread,
            counts,
            unreadPaths: state.unread.unreadPaths.filter(
              (candidate) => !prefix || !candidate.startsWith(prefix),
            ),
            ...(wasIdle
              ? {}
              : { status: "ready" as DataStatus, error: null, loadedAt: new Date().toISOString() }),
          },
        };
      });
      await refreshUnreadAfterMark(wasIdle);
    },

    /* ---------------------------- External files -------------------------- */

    loadExternalFiles: async () => {
      const seq = ++seqCounters.externalFiles;
      set((state) => ({
        externalFiles: { ...state.externalFiles, status: "loading", error: null },
      }));
      try {
        const items = await listExternalFilesService();
        if (seqCounters.externalFiles !== seq) return;
        set({
          externalFiles: {
            items,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        });
      } catch (cause) {
        if (seqCounters.externalFiles !== seq) return;
        set((state) => ({
          externalFiles: { ...state.externalFiles, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    refreshExternalFiles: async () => {
      await get().loadExternalFiles();
    },

    addExternalFile: async (path) => {
      const item = await addExternalFileService(path);
      if (isActive(get().externalFiles.status)) await get().loadExternalFiles();
      return item;
    },

    openExternalFile: async (path) => {
      const target = path.trim();
      if (!target) return;
      const seq = ++seqCounters.externalFileDetail;
      set({
        externalFileDetail: {
          path: target,
          data: null,
          status: "loading",
          error: null,
          loadedAt: null,
        },
      });
      try {
        const data = await readExternalFileService(target);
        if (seqCounters.externalFileDetail !== seq) return;
        set({
          externalFileDetail: {
            path: data.path,
            data,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        });
        if (isActive(get().externalFiles.status)) await get().loadExternalFiles();
      } catch (cause) {
        if (seqCounters.externalFileDetail !== seq) return;
        set((state) => ({
          externalFileDetail: {
            ...state.externalFileDetail,
            path: target,
            data: null,
            status: "error",
            error: errorMessage(cause),
          },
        }));
      }
    },

    closeExternalFile: () => {
      seqCounters.externalFileDetail += 1;
      set({ externalFileDetail: initialExternalFileDetailState() });
    },

    saveExternalFileDetail: async (content) => {
      const current = get().externalFileDetail;
      const path = current.path ?? current.data?.path;
      if (!path) throw new Error("No external file is open");
      try {
        const item = await saveExternalFileService(path, content);
        set((state) => {
          const detail = state.externalFileDetail;
          if (!detail.data) return {};
          const matchesPath =
            detail.path === path || detail.data.path === path || detail.data.path === item.path;
          if (!matchesPath) return {};
          return {
            externalFileDetail: {
              ...detail,
              path: item.path,
              data: {
                path: item.path,
                content,
                modifiedAt: item.modifiedAt ?? detail.data.modifiedAt,
                sizeBytes: item.sizeBytes ?? detail.data.sizeBytes,
              },
              status: "ready",
              error: null,
              loadedAt: new Date().toISOString(),
            },
          };
        });
        if (isActive(get().externalFiles.status)) await get().loadExternalFiles();
        return item;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          externalFileDetail: { ...state.externalFileDetail, error: message },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    setExternalStarred: async (path, starred) => {
      const item = await setExternalFileStarredService(path, starred);
      set((state) => ({
        externalFiles: {
          ...state.externalFiles,
          items: state.externalFiles.items.map((entry) =>
            entry.path === item.path ? { ...entry, ...item } : entry,
          ),
        },
      }));
      return item;
    },

    pickExternalFile: async () => {
      return pickSingleFileService();
    },

    classifyExternalOpen: async (filePath) => {
      return classifyExternalOpenTargetService(filePath);
    },

    watchExternalFileChanges: async (filePath, onChange) => {
      await watchExternalFileService(filePath);
      const unlisten = await listenExternalFileChanged(onChange);
      return () => {
        void unlisten();
        void stopExternalFileWatchService();
      };
    },

    removeExternalFile: async (path) => {
      const items = await removeExternalFileService(path);
      const detail = get().externalFileDetail;
      if (detail.path === path || detail.data?.path === path) {
        get().closeExternalFile();
      }
      set({
        externalFiles: {
          items,
          status: "ready",
          error: null,
          loadedAt: new Date().toISOString(),
        },
      });
      return items;
    },

    clearExternalFiles: async () => {
      const items = await clearExternalFilesService();
      get().closeExternalFile();
      set({
        externalFiles: {
          items,
          status: "ready",
          error: null,
          loadedAt: new Date().toISOString(),
        },
      });
      return items;
    },

    clearMissingExternalFiles: async () => {
      const items = await clearMissingExternalFilesService();
      const detail = get().externalFileDetail;
      const detailPath = detail.path ?? detail.data?.path ?? null;
      if (detailPath && !items.some((item) => item.path === detailPath)) {
        get().closeExternalFile();
      }
      set({
        externalFiles: {
          items,
          status: "ready",
          error: null,
          loadedAt: new Date().toISOString(),
        },
      });
      return items;
    },

    revealPath: async (path) => {
      await revealPathService(path);
    },

    /* --------------------------- Editor workspace ------------------------- */

    loadEditorRoots: async () => {
      const seq = ++seqCounters.editorRoots;
      set((state) => ({
        editorWorkspace: { ...state.editorWorkspace, rootsStatus: "loading", rootsError: null },
      }));
      try {
        const roots = await getEditorRootsService();
        if (seqCounters.editorRoots !== seq) return;
        const current = get().editorWorkspace;
        const currentRoot = current.root
          ? roots.find((root) => root.id === current.root)
          : undefined;
        const selectedRoot =
          currentRoot && currentRoot.exists
            ? currentRoot
            : roots.find((root) => root.exists) ?? roots[0] ?? null;
        const nextRoot = selectedRoot?.id ?? null;
        const rootChanged = nextRoot !== current.root;
        if (rootChanged) seqCounters.editorFile += 1;
        set((state) => ({
          editorWorkspace: {
            ...state.editorWorkspace,
            roots,
            rootsStatus: "ready",
            rootsError: null,
            rootsLoadedAt: new Date().toISOString(),
            root: nextRoot,
            rel: rootChanged ? "" : state.editorWorkspace.rel,
            entries: rootChanged ? [] : state.editorWorkspace.entries,
            listStatus: rootChanged ? "idle" : state.editorWorkspace.listStatus,
            listError: rootChanged ? null : state.editorWorkspace.listError,
            selectedFile: rootChanged
              ? initialSelectedEditorFile()
              : state.editorWorkspace.selectedFile,
          },
        }));
        if (nextRoot) {
          await loadEditorDirectoryInternal(
            nextRoot,
            rootChanged ? "" : get().editorWorkspace.rel,
            rootChanged,
          );
        }
      } catch (cause) {
        if (seqCounters.editorRoots !== seq) return;
        set((state) => ({
          editorWorkspace: {
            ...state.editorWorkspace,
            rootsStatus: "error",
            rootsError: errorMessage(cause),
          },
        }));
      }
    },

    selectEditorRoot: async (root) => {
      const target = root.trim();
      if (!target) throw new Error("Editor root is required");
      seqCounters.editorFile += 1;
      set((state) => ({
        editorWorkspace: {
          ...state.editorWorkspace,
          root: target,
          rel: "",
          entries: [],
          listStatus: "loading",
          listError: null,
          selectedFile: initialSelectedEditorFile(),
        },
      }));
      await loadEditorDirectoryInternal(target, "", true);
    },

    openEditorDirectory: async (rel) => {
      const workspace = get().editorWorkspace;
      if (!workspace.root) throw new Error(t("No editor root selected"));
      await loadEditorDirectoryInternal(workspace.root, normalizeEditorRel(rel), true);
    },

    refreshEditorDirectory: async () => {
      const workspace = get().editorWorkspace;
      if (!workspace.root) return;
      await loadEditorDirectoryInternal(
        workspace.root,
        workspace.rel,
        !isActive(workspace.listStatus),
      );
    },

    openEditorFile: async (rel) => {
      const workspace = get().editorWorkspace;
      const root = workspace.root;
      if (!root) throw new Error(t("No editor root selected"));
      const targetRel = normalizeEditorRel(rel);
      if (!targetRel) throw new Error("File path is required");
      const seq = ++seqCounters.editorFile;
      set((state) => ({
        editorWorkspace: {
          ...state.editorWorkspace,
          selectedFile: {
            root,
            rel: targetRel,
            absPath: null,
            content: "",
            status: "loading",
            error: null,
            loadedAt: null,
            dirty: false,
          },
        },
      }));
      try {
        const file = await readEditorFileService(root, targetRel);
        if (seqCounters.editorFile !== seq) return;
        set((state) => ({
          editorWorkspace: {
            ...state.editorWorkspace,
            selectedFile: {
              root: file.root,
              rel: file.rel,
              absPath: file.absPath,
              content: file.content,
              binary: file.binary,
              status: "ready",
              error: null,
              loadedAt: new Date().toISOString(),
              dirty: false,
            },
          },
        }));
      } catch (cause) {
        if (seqCounters.editorFile !== seq) return;
        set((state) => ({
          editorWorkspace: {
            ...state.editorWorkspace,
            selectedFile: {
              ...state.editorWorkspace.selectedFile,
              status: "error",
              error: errorMessage(cause),
            },
          },
        }));
      }
    },

    closeEditorFile: () => {
      seqCounters.editorFile += 1;
      set((state) => ({
        editorWorkspace: { ...state.editorWorkspace, selectedFile: initialSelectedEditorFile() },
      }));
    },

    saveEditorFileDetail: async (content) => {
      const workspace = get().editorWorkspace;
      const selected = workspace.selectedFile;
      const root = selected.root ?? workspace.root;
      const rel = selected.rel;
      if (!root || !rel) throw new Error("No editor file is open");
      try {
        const result = await saveEditorFileService(root, rel, content);
        set((state) => {
          const file = state.editorWorkspace.selectedFile;
          if (file.root !== root || file.rel !== rel) return {};
          return {
            editorWorkspace: {
              ...state.editorWorkspace,
              selectedFile: {
                ...file,
                root: result.root,
                rel: result.rel,
                absPath: result.absPath,
                content,
                status: "ready",
                error: null,
                dirty: false,
                loadedAt: file.loadedAt ?? new Date().toISOString(),
              },
            },
          };
        });
        await refreshEditorDirectoryIfActive();
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => {
          const file = state.editorWorkspace.selectedFile;
          if (file.root !== root || file.rel !== rel) return {};
          return {
            editorWorkspace: {
              ...state.editorWorkspace,
              selectedFile: { ...file, error: message },
            },
          };
        });
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    createEditorFile: async (rel, content) => {
      const root = get().editorWorkspace.root;
      if (!root) throw new Error(t("No editor root selected"));
      const result = await createEditorFileService(root, normalizeEditorRel(rel), content);
      await refreshEditorDirectoryIfActive();
      return result;
    },

    createEditorDirectory: async (rel) => {
      const root = get().editorWorkspace.root;
      if (!root) throw new Error(t("No editor root selected"));
      const result = await createEditorDirectoryService(root, normalizeEditorRel(rel));
      await refreshEditorDirectoryIfActive();
      return result;
    },

    deleteEditorFile: async (rel) => {
      const root = get().editorWorkspace.root;
      if (!root) throw new Error(t("No editor root selected"));
      const normalizedRel = normalizeEditorRel(rel);
      const result = await deleteEditorFileService(root, normalizedRel);
      const selected = get().editorWorkspace.selectedFile;
      if (selected.root === root && (selected.rel === result.rel || selected.rel === normalizedRel)) {
        get().closeEditorFile();
      }
      await refreshEditorDirectoryIfActive();
      return result;
    },

    resolveEditorFileAbs: async (rel) => {
      const root = get().editorWorkspace.root;
      if (!root) throw new Error(t("No editor root selected"));
      return resolveEditorFileAbsService(root, normalizeEditorRel(rel));
    },

    revealEditorFile: async (rel) => {
      const root = get().editorWorkspace.root;
      if (!root) throw new Error(t("No editor root selected"));
      await revealEditorFileService(root, normalizeEditorRel(rel));
    },

    /* ------------------------------- Vault -------------------------------- */

    loadVaultStatus: async () => {
      const seq = ++seqCounters.vaultStatus;
      beginVaultPending();
      set((state) => ({ vault: { ...state.vault, statusState: "loading", error: null } }));
      try {
        const status = await getVaultStatusService();
        if (seqCounters.vaultStatus !== seq) return;
        set((state) => ({
          vault: {
            ...state.vault,
            status,
            statusState: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
            revealed: status.locked ? null : state.vault.revealed,
          },
        }));
      } catch (cause) {
        if (seqCounters.vaultStatus !== seq) return;
        set((state) => ({
          vault: { ...state.vault, statusState: "error", error: errorMessage(cause) },
        }));
      } finally {
        endVaultPending();
      }
    },

    initVault: async (password) => {
      beginVaultPending();
      set((state) => ({ vault: { ...state.vault, actionError: null } }));
      try {
        const status = await initVaultService(password);
        const now = new Date().toISOString();
        set((state) => ({
          vault: {
            ...state.vault,
            status,
            entries: [],
            revealed: null,
            statusState: "ready",
            error: null,
            actionError: null,
            loadedAt: now,
            entriesLoadedAt: now,
          },
        }));
        return status;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ vault: { ...state.vault, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endVaultPending();
      }
    },

    unlockVault: async (password) => {
      beginVaultPending();
      set((state) => ({ vault: { ...state.vault, actionError: null } }));
      try {
        const status = await unlockVaultService(password);
        set((state) => ({
          vault: {
            ...state.vault,
            status,
            statusState: "ready",
            error: null,
            actionError: null,
            loadedAt: new Date().toISOString(),
          },
        }));
        return status;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ vault: { ...state.vault, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endVaultPending();
      }
    },

    lockVault: async () => {
      beginVaultPending();
      set((state) => ({ vault: { ...state.vault, actionError: null } }));
      try {
        const status = await lockVaultService();
        set((state) => ({
          vault: {
            ...state.vault,
            status,
            entries: [],
            revealed: null,
            statusState: "ready",
            error: null,
            actionError: null,
            loadedAt: new Date().toISOString(),
            entriesLoadedAt: null,
          },
        }));
        return status;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ vault: { ...state.vault, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endVaultPending();
      }
    },

    loadVaultEntries: async () => {
      const seq = ++seqCounters.vaultEntries;
      beginVaultPending();
      set((state) => ({ vault: { ...state.vault, error: null, actionError: null } }));
      try {
        const entries = await listVaultEntriesService();
        if (seqCounters.vaultEntries !== seq) return;
        set((state) => ({
          vault: {
            ...state.vault,
            entries,
            entriesLoadedAt: new Date().toISOString(),
            error: null,
          },
        }));
      } catch (cause) {
        if (seqCounters.vaultEntries !== seq) return;
        set((state) => ({ vault: { ...state.vault, error: errorMessage(cause) } }));
      } finally {
        endVaultPending();
      }
    },

    revealVaultEntry: async (id) => {
      beginVaultPending();
      set((state) => ({ vault: { ...state.vault, revealed: null, actionError: null } }));
      try {
        const detail = await revealVaultEntryService(id);
        set((state) => ({ vault: { ...state.vault, revealed: detail, actionError: null } }));
        return detail;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ vault: { ...state.vault, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endVaultPending();
      }
    },

    clearRevealed: () => {
      set((state) => ({ vault: { ...state.vault, revealed: null } }));
    },

    deleteVaultEntry: async (id) => {
      beginVaultPending();
      set((state) => ({ vault: { ...state.vault, actionError: null } }));
      try {
        await deleteVaultEntryService(id);
        const before = get().vault;
        let entries = before.entries;
        let status = before.status;
        let entriesLoadedAt = before.entriesLoadedAt;
        let loadedAt = before.loadedAt;
        try {
          const [nextEntries, nextStatus] = await Promise.all([
            listVaultEntriesService(),
            getVaultStatusService(),
          ]);
          entries = nextEntries;
          status = nextStatus;
          const now = new Date().toISOString();
          entriesLoadedAt = now;
          loadedAt = now;
        } catch {
          const hadEntry = before.entries.some((entry) => entry.id === id);
          entries = before.entries.filter((entry) => entry.id !== id);
          if (status && hadEntry) {
            status = { ...status, entryCount: Math.max(0, status.entryCount - 1) };
          }
        }
        set((state) => ({
          vault: {
            ...state.vault,
            status,
            entries,
            revealed: state.vault.revealed?.id === id ? null : state.vault.revealed,
            statusState: status ? "ready" : state.vault.statusState,
            error: null,
            actionError: null,
            entriesLoadedAt,
            loadedAt,
          },
        }));
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ vault: { ...state.vault, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endVaultPending();
      }
    },

    /* ------------------------------ App meta ------------------------------ */

    loadAppMeta: async () => {
      const seq = ++seqCounters.appMeta;
      set((state) => ({ appMeta: { ...state.appMeta, status: "loading", error: null } }));
      try {
        const data = await getAppMetaService();
        if (seqCounters.appMeta !== seq) return;
        set({
          appMeta: { data, status: "ready", error: null, loadedAt: new Date().toISOString() },
        });
      } catch (cause) {
        if (seqCounters.appMeta !== seq) return;
        set((state) => ({
          appMeta: { ...state.appMeta, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    /* ----------------------------- Clipboard ------------------------------ */

    loadClipboardStatus: async () => {
      const seq = ++seqCounters.clipboardStatus;
      beginClipboardPending();
      set((state) => ({
        clipboard: { ...state.clipboard, statusState: "loading", error: null },
      }));
      try {
        const status = await getClipboardStatusService();
        if (seqCounters.clipboardStatus !== seq) return;
        set((state) => ({
          clipboard: {
            ...state.clipboard,
            status,
            statusState: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        }));
      } catch (cause) {
        if (seqCounters.clipboardStatus !== seq) return;
        set((state) => ({
          clipboard: {
            ...state.clipboard,
            statusState: "error",
            error: errorMessage(cause),
          },
        }));
      } finally {
        endClipboardPending();
      }
    },

    loadCleanupState: async () => {
      const seq = ++seqCounters.clipboardCleanup;
      beginClipboardPending();
      set((state) => ({ clipboard: { ...state.clipboard, error: null } }));
      try {
        const cleanup = await getCleanupStateService();
        if (seqCounters.clipboardCleanup !== seq) return;
        set((state) => ({
          clipboard: {
            ...state.clipboard,
            cleanup,
            cleanupLoadedAt: new Date().toISOString(),
            error: null,
          },
        }));
      } catch (cause) {
        if (seqCounters.clipboardCleanup !== seq) return;
        set((state) => ({
          clipboard: { ...state.clipboard, error: errorMessage(cause) },
        }));
      } finally {
        endClipboardPending();
      }
    },

    startClipboardWatch: async () => {
      beginClipboardPending();
      set((state) => ({ clipboard: { ...state.clipboard, actionError: null } }));
      try {
        const status = await startClipboardWatchService();
        seqCounters.clipboardStatus += 1;
        set((state) => ({
          clipboard: {
            ...state.clipboard,
            status,
            statusState: "ready",
            error: null,
            actionError: null,
            loadedAt: new Date().toISOString(),
          },
        }));
        patchSettingsClipboardAutostart(true);
        return status;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ clipboard: { ...state.clipboard, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endClipboardPending();
      }
    },

    stopClipboardWatch: async () => {
      beginClipboardPending();
      set((state) => ({ clipboard: { ...state.clipboard, actionError: null } }));
      try {
        const status = await stopClipboardWatchService();
        seqCounters.clipboardStatus += 1;
        set((state) => ({
          clipboard: {
            ...state.clipboard,
            status,
            statusState: "ready",
            error: null,
            actionError: null,
            loadedAt: new Date().toISOString(),
          },
        }));
        patchSettingsClipboardAutostart(false);
        return status;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ clipboard: { ...state.clipboard, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endClipboardPending();
      }
    },

    toggleClipboardWatch: async () => {
      beginClipboardPending();
      set((state) => ({ clipboard: { ...state.clipboard, actionError: null } }));
      try {
        const current = await getClipboardStatusService();
        seqCounters.clipboardStatus += 1;
        set((state) => ({
          clipboard: {
            ...state.clipboard,
            status: current,
            statusState: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        }));
        return current.watching
          ? await get().stopClipboardWatch()
          : await get().startClipboardWatch();
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ clipboard: { ...state.clipboard, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endClipboardPending();
      }
    },

    readClipboardNow: async () => {
      beginClipboardPending();
      set((state) => ({ clipboard: { ...state.clipboard, actionError: null } }));
      try {
        const outcome = await readClipboardNowService();
        await refreshClipboardStatusAfterAction();
        if (outcome.vaultSaved) await refreshVaultAfterClipboardSave();
        return outcome;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ clipboard: { ...state.clipboard, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endClipboardPending();
      }
    },

    saveClipboardText: async (content) => {
      beginClipboardPending();
      set((state) => ({ clipboard: { ...state.clipboard, actionError: null } }));
      try {
        const outcome = await saveClipboardTextService(content);
        await refreshClipboardStatusAfterAction();
        if (outcome.vaultSaved) await refreshVaultAfterClipboardSave();
        return outcome;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ clipboard: { ...state.clipboard, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endClipboardPending();
      }
    },

    copyContentToClipboard: async (path) => {
      const detail = await readContentService(path);
      const text = stripMarkdownFrontmatter(detail.content).trim() || detail.title || "";
      if (!text) throw new Error(t("Nothing to copy"));
      await writeClipboardTextService(text, 1500);
      return text;
    },

    writeClipboardText: async (text, suppressMs) => {
      await writeClipboardTextService(text, suppressMs);
    },

    readClipboardTextRaw: async () => {
      return readClipboardTextRawService();
    },

    clearClipboardIfUnchanged: async (secret) => {
      return clearClipboardIfUnchangedService(secret);
    },

    cleanupClips: async () => {
      beginClipboardPending();
      set((state) => ({ clipboard: { ...state.clipboard, actionError: null } }));
      try {
        const result = await cleanupClipsService();
        set((state) => ({
          clipboard: {
            ...state.clipboard,
            cleanup: result,
            cleanupLoadedAt: new Date().toISOString(),
            actionError: null,
            error: null,
          },
        }));
        await refreshClipboardStatusAfterAction();
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ clipboard: { ...state.clipboard, actionError: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      } finally {
        endClipboardPending();
      }
    },

    /* --------------------------- Import actions --------------------------- */

    checkImportPaths: async (paths) => {
      set((state) => ({ importActions: { ...state.importActions, error: null } }));
      try {
        const result = await checkImportFilesService(paths);
        set((state) => ({
          importActions: {
            ...state.importActions,
            lastCheck: result,
            checkedAt: new Date().toISOString(),
            error: null,
          },
        }));
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ importActions: { ...state.importActions, error: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    importPaths: async (paths) => runImport("files", paths, importFilesService),

    importMarkdownPaths: async (paths) =>
      runImport("markdown", paths, importMarkdownDocumentsService),

    pickAndImportFiles: async (mode) => {
      set((state) => ({ importActions: { ...state.importActions, error: null } }));
      let paths: string[] | null;
      try {
        paths = await pickImportFilesService(
          mode === "markdown"
            ? { filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdx"] }] }
            : undefined,
        );
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({ importActions: { ...state.importActions, error: message } }));
        throw cause instanceof Error ? cause : new Error(message);
      }
      if (!paths || paths.length === 0) return null;
      return mode === "markdown" ? get().importMarkdownPaths(paths) : get().importPaths(paths);
    },

    /* ------------------------------ Runtime ------------------------------- */

    loadSshPublicKey: async () => {
      const seq = ++seqCounters.runtimeSsh;
      set((state) => ({
        runtime: { ...state.runtime, sshPublicKeyStatus: "loading", sshPublicKeyError: null },
      }));
      try {
        const key = await getSshPublicKeyService();
        if (seqCounters.runtimeSsh !== seq) return;
        set((state) => ({
          runtime: {
            ...state.runtime,
            sshPublicKey: key,
            sshPublicKeyStatus: "ready",
            sshPublicKeyError: null,
            sshPublicKeyLoadedAt: new Date().toISOString(),
          },
        }));
      } catch (cause) {
        if (seqCounters.runtimeSsh !== seq) return;
        set((state) => ({
          runtime: {
            ...state.runtime,
            sshPublicKey: null,
            sshPublicKeyStatus: "error",
            sshPublicKeyError: errorMessage(cause),
          },
        }));
      }
    },

    setRemote: async (url) => {
      try {
        const result = await setRemoteService(url);
        const tasks: Promise<void>[] = [get().loadGitStatus()];
        if (isActive(get().overviewStatus)) tasks.push(get().loadOverview());
        await Promise.all(tasks);
        return result;
      } catch (cause) {
        throw cause instanceof Error ? cause : new Error(errorMessage(cause));
      }
    },

    setBranch: async (name) => {
      try {
        const result = await setBranchService(name);
        const tasks: Promise<void>[] = [get().loadGitStatus()];
        if (isActive(get().overviewStatus)) tasks.push(get().loadOverview());
        await Promise.all(tasks);
        return result;
      } catch (cause) {
        throw cause instanceof Error ? cause : new Error(errorMessage(cause));
      }
    },

    openExternalUrl: async (url) => {
      await openExternalUrlService(url);
    },
    printCurrentWindow: async () => {
      await printCurrentWindowService();
    },


    revealContent: async (path) => {
      await revealContentService(path);
    },

    installAppUpdate: async () => {
      if (get().runtime.updateInstallStatus === "installing") return;
      set((state) => ({
        runtime: {
          ...state.runtime,
          updateInstallStatus: "installing",
          updateInstallProgress: 0,
          updateInstallError: null,
        },
      }));
      try {
        await installAppUpdateService();
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          runtime: {
            ...state.runtime,
            updateInstallStatus: "error",
            updateInstallError: message,
          },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    saveImageToLocal: async (input) => {
      return saveImageToLocalService(input);
    },

    copyImageToClipboard: async (input) => {
      await copyImageToClipboardService(input);
    },

    checkForUpdates: async () => {
      const seq = ++seqCounters.runtimeUpdate;
      set((state) => ({
        runtime: { ...state.runtime, updateCheckStatus: "loading", updateCheckError: null },
      }));
      try {
        const result = await checkForUpdatesService();
        if (seqCounters.runtimeUpdate !== seq) return result;
        set((state) => ({
          runtime: {
            ...state.runtime,
            updateCheck: result,
            updateCheckStatus: "ready",
            updateCheckError: null,
            updateCheckLoadedAt: new Date().toISOString(),
          },
        }));
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        if (seqCounters.runtimeUpdate === seq) {
          set((state) => ({
            runtime: {
              ...state.runtime,
              updateCheckStatus: "error",
              updateCheckError: message,
            },
          }));
        }
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    /* ------------------------------ Bootstrap ----------------------------- */

    loadBootstrapState: async () => {
      const seq = ++seqCounters.bootstrap;
      set((state) => ({ bootstrap: { ...state.bootstrap, status: "loading", error: null } }));
      try {
        const data = await getBootstrapStateService();
        if (seqCounters.bootstrap !== seq) return;
        set({
          bootstrap: {
            state: data,
            status: "ready",
            error: null,
            loadedAt: new Date().toISOString(),
          },
        });
      } catch (cause) {
        if (seqCounters.bootstrap !== seq) return;
        set((state) => ({
          bootstrap: { ...state.bootstrap, status: "error", error: errorMessage(cause) },
        }));
      }
    },

    /* ----------------------------- Onboarding ----------------------------- */

    loadOauthClientStatus: async () => {
      const seq = ++seqCounters.oauthClient;
      set((state) => ({
        onboarding: {
          ...state.onboarding,
          oauthClientStatusState: "loading",
          oauthClientError: null,
        },
      }));
      try {
        const status = await oauthGetClientStatusService();
        if (seqCounters.oauthClient !== seq) return;
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            oauthClientStatus: status,
            oauthClientStatusState: "ready",
            oauthClientError: null,
            updatedAt: new Date().toISOString(),
          },
        }));
      } catch (cause) {
        if (seqCounters.oauthClient !== seq) return;
        const message = errorMessage(cause);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            oauthClientStatusState: "error",
            oauthClientError: message,
            actionError: message,
          },
        }));
      }
    },

    saveOauthClient: async (provider, clientId, clientSecret) => {
      const seq = ++seqCounters.oauthClient;
      set((state) => ({
        onboarding: {
          ...state.onboarding,
          oauthClientStatusState: "loading",
          oauthClientError: null,
          actionError: null,
        },
      }));
      try {
        const status = await oauthSaveClientService(provider, clientId, clientSecret);
        if (seqCounters.oauthClient === seq) {
          set((state) => ({
            onboarding: {
              ...state.onboarding,
              oauthClientStatus: status,
              oauthClientStatusState: "ready",
              oauthClientError: null,
              actionError: null,
              updatedAt: new Date().toISOString(),
            },
          }));
        }
        return status;
      } catch (cause) {
        const message = errorMessage(cause);
        if (seqCounters.oauthClient === seq) {
          set((state) => ({
            onboarding: {
              ...state.onboarding,
              oauthClientStatusState: "error",
              oauthClientError: message,
              actionError: message,
            },
          }));
        }
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    startGithubOAuth: async (options) => {
      seqCounters.onboardingGithubPoll += 1;
      githubPollPromise = null;
      set((state) => ({
        onboarding: {
          ...state.onboarding,
          githubDevice: null,
          githubPollResult: null,
          githubPolling: false,
          githubError: null,
          actionError: null,
        },
      }));
      try {
        const device = await oauthGithubStartService(options);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            githubDevice: device,
            githubError: null,
            actionError: null,
            updatedAt: new Date().toISOString(),
          },
        }));
        return device;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            githubDevice: null,
            githubError: message,
            actionError: message,
          },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    pollGithubOAuth: () => {
      if (githubPollPromise) return githubPollPromise;
      const promise = (async (): Promise<OAuthPollResult> => {
        const seq = ++seqCounters.onboardingGithubPoll;
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            githubPolling: true,
            githubError: null,
            actionError: null,
          },
        }));
        try {
          const result = await oauthGithubPollService();
          const current = seqCounters.onboardingGithubPoll === seq;
          if (current) {
            const errorMessageValue = result.status === "error" ? result.error ?? "GitHub authorization failed" : null;
            set((state) => ({
              onboarding: {
                ...state.onboarding,
                githubPollResult: result,
                githubPolling: false,
                githubDevice:
                  result.status === "pending" ? state.onboarding.githubDevice : null,
                githubError: errorMessageValue,
                actionError: errorMessageValue ?? state.onboarding.actionError,
                updatedAt: new Date().toISOString(),
              },
            }));
          }
          if (current && result.status === "authorized") {
            await get().loadBootstrapState();
          }
          return result;
        } catch (cause) {
          const message = errorMessage(cause);
          if (seqCounters.onboardingGithubPoll === seq) {
            set((state) => ({
              onboarding: {
                ...state.onboarding,
                githubPolling: false,
                githubError: message,
                actionError: message,
              },
            }));
          }
          throw cause instanceof Error ? cause : new Error(message);
        }
      })();
      githubPollPromise = promise;
      void promise.then(
        () => {
          if (githubPollPromise === promise) githubPollPromise = null;
        },
        () => {
          if (githubPollPromise === promise) githubPollPromise = null;
        },
      );
      return promise;
    },

    cancelGithubOAuth: async () => {
      seqCounters.onboardingGithubPoll += 1;
      githubPollPromise = null;
      try {
        await oauthGithubCancelService();
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            githubDevice: null,
            githubPollResult: null,
            githubPolling: false,
            githubError: null,
            actionError: null,
            updatedAt: new Date().toISOString(),
          },
        }));
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            githubDevice: null,
            githubPolling: false,
            githubError: message,
            actionError: message,
          },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    giteeLogin: async (options) => {
      if (get().onboarding.giteeLoading) {
        throw new Error("Gitee authorization is already in progress");
      }
      const seq = ++seqCounters.onboardingGitee;
      set((state) => ({
        onboarding: {
          ...state.onboarding,
          giteeLoading: true,
          giteeResult: null,
          giteeError: null,
          actionError: null,
        },
      }));
      try {
        const result = await oauthGiteeLoginService(options);
        const current = seqCounters.onboardingGitee === seq;
        if (current) {
          const errorMessageValue =
            result.status === "error" ? result.error ?? "Gitee authorization failed" : null;
          set((state) => ({
            onboarding: {
              ...state.onboarding,
              giteeResult: result,
              giteeLoading: false,
              giteeError: errorMessageValue,
              actionError: errorMessageValue ?? state.onboarding.actionError,
              updatedAt: new Date().toISOString(),
            },
          }));
        }
        if (current && result.status === "authorized") {
          await get().loadBootstrapState();
        }
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        if (seqCounters.onboardingGitee === seq) {
          set((state) => ({
            onboarding: {
              ...state.onboarding,
              giteeLoading: false,
              giteeError: message,
              actionError: message,
            },
          }));
        }
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    runInit: async (request) => {
      if (get().onboarding.initializing) {
        throw new Error("Initialization is already in progress");
      }
      set((state) => ({
        onboarding: {
          ...state.onboarding,
          initializing: true,
          initResult: null,
          initProgressSteps: [],
          initError: null,
          actionError: null,
        },
      }));
      try {
        const result = await initGitmemoService(request);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            initResult: result,
            initializing: false,
            initError: null,
            updatedAt: new Date().toISOString(),
          },
        }));
        if (result.ok) await get().loadBootstrapState();
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            initializing: false,
            initError: message,
            actionError: message,
          },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    finalizeOnboarding: async (editors) => {
      if (get().onboarding.initializing) {
        throw new Error("Initialization is already in progress");
      }
      set((state) => ({
        onboarding: {
          ...state.onboarding,
          initializing: true,
          initResult: null,
          initError: null,
          actionError: null,
        },
      }));
      try {
        const result = await finalizeOnboardingService(editors);
        const bootstrap = get().bootstrap.state;
        const mapped: InitResult = {
          ok: result.ok,
          syncDir: result.syncDir,
          steps: result.steps,
          remote: bootstrap?.remote ?? "",
          branch: bootstrap?.branch ?? "main",
        };
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            initResult: mapped,
            initializing: false,
            initError: null,
            updatedAt: new Date().toISOString(),
          },
        }));
        if (result.ok) await get().loadBootstrapState();
        return mapped;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            initializing: false,
            initError: message,
            actionError: message,
          },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    testGitRemote: async (url) => {
      set((state) => ({
        onboarding: {
          ...state.onboarding,
          remoteTestLoading: true,
          remoteTestResult: null,
          remoteTestError: null,
          actionError: null,
        },
      }));
      try {
        const result = await testGitRemoteService(url);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            remoteTestResult: result,
            remoteTestLoading: false,
            remoteTestError: null,
            updatedAt: new Date().toISOString(),
          },
        }));
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            remoteTestLoading: false,
            remoteTestError: message,
            actionError: message,
          },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    scanSshKeys: async (gitUrl) => {
      set((state) => ({
        onboarding: {
          ...state.onboarding,
          sshKeyScanLoading: true,
          sshKeyError: null,
          actionError: null,
        },
      }));
      try {
        const result = await scanSshKeysService(gitUrl);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            sshKeyScan: result,
            sshKeyScanLoading: false,
            sshKeyError: null,
            updatedAt: new Date().toISOString(),
          },
        }));
        return result;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            sshKeyScanLoading: false,
            sshKeyError: message,
            actionError: message,
          },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    generateSshKey: async (gitUrl) => {
      if (get().onboarding.generatingSshKey) {
        throw new Error("SSH key generation is already in progress");
      }
      set((state) => ({
        onboarding: {
          ...state.onboarding,
          generatingSshKey: true,
          sshKeyError: null,
          actionError: null,
        },
      }));
      try {
        const candidate = await generateSshKeyService(gitUrl);
        set((state) => {
          const existing = state.onboarding.sshKeyScan;
          const others = existing
            ? existing.candidates
                .filter((item) => item.path !== candidate.path)
                .map((item) => (item.recommended ? { ...item, recommended: false } : item))
            : [];
          const nextScan: SshKeyScanResult = {
            candidates: [candidate, ...others],
            recommendedKeyPath: candidate.path,
            deployKeysUrl: existing?.deployKeysUrl ?? null,
          };
          return {
            onboarding: {
              ...state.onboarding,
              sshKeyScan: nextScan,
              generatedSshKey: candidate,
              generatingSshKey: false,
              sshKeyError: null,
              updatedAt: new Date().toISOString(),
            },
          };
        });
        return candidate;
      } catch (cause) {
        const message = errorMessage(cause);
        set((state) => ({
          onboarding: {
            ...state.onboarding,
            generatingSshKey: false,
            sshKeyError: message,
            actionError: message,
          },
        }));
        throw cause instanceof Error ? cause : new Error(message);
      }
    },

    resetOnboarding: () => {
      seqCounters.onboardingGithubPoll += 1;
      seqCounters.onboardingGitee += 1;
      seqCounters.oauthClient += 1;
      githubPollPromise = null;
      set({ onboarding: initialOnboardingState() });
    },
  };
});
