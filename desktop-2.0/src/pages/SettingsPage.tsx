import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Button,
  CheckIcon,
  CopyIcon,
  Dialog,
  ExternalIcon,
  Input,
  RefreshIcon,
  SegmentedControl,
  Spinner,
  Switch,
  cx,
} from "../components/ui";
import {
  normalizeShortcutKey,
  parseShortcut,
  useAppMeta,
  useClipImages,
  useClipboard,
  useCli,
  useGitSync,
  useIntegrations,
  usePage,
  usePlatformFlags,
  useSettings,
  useTheme,
  useTimedCopy,
  useToast,
  type Theme,
  type ToastTone,
} from "../hooks";
import type {
  CliInfo,
  CliStatus,
  IntegrationStatus,
  KeyboardShortcuts,
  LogEntry,
  ProxyMode,
  SensitiveClipboardAction,
  SettingsUpdate,
} from "../types/data";
import "./settings.css";

/* -------------------------------------------------------------------------- */
/* Constants and helpers                                                      */
/* -------------------------------------------------------------------------- */

type SettingsTab = "general" | "clipboard" | "sync" | "integrations" | "shortcuts" | "about";
type ShortcutKey = keyof KeyboardShortcuts;

const REPO_URL = "https://github.com/sahadev/GitMemo";
const RELEASES_URL = `${REPO_URL}/releases`;
const FEEDBACK_URL = `${REPO_URL}/issues/new`;
const NEW_REPO_URL = "https://github.com/new";
const TOKEN_URL = "https://github.com/settings/tokens";
const CLI_INSTALL_COMMAND = "npm install -g gitmemo-cli@latest";
const IMPORT_LIMIT_MIN_KB = 500;
const IMPORT_LIMIT_MAX_KB = 20480;
const STATIC_RELEASE_LABEL = "28 Dec 2026 · 09:40";

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "clipboard", label: "Clipboard" },
  { id: "sync", label: "Sync" },
  { id: "integrations", label: "Integrations" },
  { id: "shortcuts", label: "Shortcuts" },
  { id: "about", label: "About" },
];

const SHORTCUT_DEFS: { key: ShortcutKey; label: string; desc: string; defaultKey: string }[] = [
  {
    key: "globalSearch",
    label: "Global search",
    desc: "System-wide shortcut that opens GitMemo search",
    defaultKey: "CmdOrCtrl+Shift+G",
  },
  {
    key: "appSearch",
    label: "App search",
    desc: "Focus the search field in the app",
    defaultKey: "CmdOrCtrl+K",
  },
  {
    key: "quickNote",
    label: "Quick note",
    desc: "Focus the Overview quick note",
    defaultKey: "CmdOrCtrl+N",
  },
  {
    key: "findInDocument",
    label: "Find in document",
    desc: "Open the in-document find bar",
    defaultKey: "CmdOrCtrl+F",
  },
  {
    key: "editSelected",
    label: "Edit selected",
    desc: "Edit the current object",
    defaultKey: "CmdOrCtrl+E",
  },
  {
    key: "deleteSelected",
    label: "Delete selected",
    desc: "Delete the current object",
    defaultKey: "CmdOrCtrl+Delete",
  },
  {
    key: "refreshSelected",
    label: "Refresh selected",
    desc: "Reload the current object from disk",
    defaultKey: "CmdOrCtrl+R",
  },
  {
    key: "favoriteSelected",
    label: "Favorite selected",
    desc: "Toggle favorite on the current object",
    defaultKey: "CmdOrCtrl+Shift+S",
  },
  {
    key: "toggleSplitPreview",
    label: "Toggle split preview",
    desc: "Toggle side-by-side Markdown preview",
    defaultKey: "CmdOrCtrl+\\",
  },
  {
    key: "copySelected",
    label: "Copy selected",
    desc: "Copy the current clip content",
    defaultKey: "CmdOrCtrl+Shift+C",
  },
  {
    key: "moreActions",
    label: "More actions",
    desc: "Open the detail More menu",
    defaultKey: "CmdOrCtrl+.",
  },
];

const DEFAULT_SHORTCUTS: KeyboardShortcuts = {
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
};

const RETENTION_OPTIONS: { value: number; label: string }[] = [
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: 0, label: "Never" },
];

const QUOTA_OPTIONS: { value: number; label: string }[] = [
  { value: 4, label: "4 GB" },
  { value: 8, label: "8 GB" },
  { value: 16, label: "16 GB" },
];

const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const LANGUAGE_OPTIONS: { value: string; label: string }[] = [
  { value: "en", label: "English" },
  { value: "zh", label: "中文" },
];

const PROXY_MODE_OPTIONS: { value: ProxyMode; label: string }[] = [
  { value: "system", label: "System" },
  { value: "none", label: "Direct" },
  { value: "custom", label: "Custom" },
];

const SENSITIVE_OPTIONS: { value: SensitiveClipboardAction; label: string }[] = [
  { value: "redact", label: "Redact" },
  { value: "plaintext", label: "Plaintext" },
];

const MODIFIER_KEYS = new Set(["Meta", "Control", "Alt", "Shift", "AltGraph", "CapsLock", "OS", "Fn"]);

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "string" && cause) return cause;
  return String(cause) || "Unknown error";
}

function formatVersion(value: string | null | undefined): string {
  if (!value || !value.trim()) return "v—";
  const trimmed = value.trim();
  return trimmed.startsWith("v") ? trimmed : `v${trimmed}`;
}

function formatLimitKb(kb: number): string {
  if (!Number.isFinite(kb)) return "—";
  if (kb >= 1024) return `${(kb / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
  return `${kb} KB`;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatLogHeading(entry: LogEntry): string {
  const time = formatDateTime(entry.modifiedAt);
  return time ? `${time} · ${entry.name}` : entry.name;
}

function countLabel(count: number, noun: string, pluralNoun?: string): string {
  return `${count} ${count === 1 ? noun : pluralNoun ?? `${noun}s`}`;
}

function platformLabel(platform: string | null | undefined): string {
  if (!platform) return "—";
  switch (platform.toLowerCase()) {
    case "macos":
      return "macOS";
    case "windows":
      return "Windows";
    case "linux":
      return "Linux";
    default:
      return platform;
  }
}

function validateProxyUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    if (!["http:", "https:", "socks4:", "socks5:", "socks5h:"].includes(parsed.protocol)) return false;
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function cliStatusMeta(status: CliStatus | undefined): { label: string; className: string } {
  switch (status) {
    case "ok":
      return { label: "Installed", className: "chip chip-local" };
    case "update-available":
      return { label: "Update available", className: "chip chip-plan" };
    case "outdated":
      return { label: "Too old", className: "chip chip-coral" };
    case "not-installed":
      return { label: "Not installed", className: "chip chip-coral" };
    default:
      return { label: "Unknown", className: "chip chip-muted" };
  }
}

function describeCli(cli: CliInfo): string {
  const min = cli.minRequiredVersion || "—";
  const latest = cli.latestVersion ? ` · latest ${cli.latestVersion}` : "";
  if (cli.status === "not-installed" || !cli.installedVersion) {
    return `Not installed · minimum ${min}${latest}`;
  }
  const installed = formatVersion(cli.installedVersion);
  if (cli.status === "outdated") return `${installed} · below minimum ${min}${latest}`;
  if (cli.status === "update-available") return `${installed} · update available${latest}`;
  if (cli.status === "unknown") return `${installed} · status unknown · minimum ${min}${latest}`;
  return `${installed} · minimum ${min}${latest}`;
}

function remoteToWebBase(remote: string): string | null {
  const value = remote.trim();
  if (!value) return null;
  const scpMatch = value.match(/^(?:ssh:\/\/)?git@([^:/]+)[:/](.+?)(?:\.git)?\/?$/i);
  if (scpMatch) {
    const host = scpMatch[1];
    const path = scpMatch[2].replace(/^\/+|\/+$/g, "");
    if (!path) return null;
    return `https://${host}/${path}`;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const path = parsed.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
    if (!path) return null;
    return `${parsed.protocol}//${parsed.host}/${path}`;
  } catch {
    return null;
  }
}

function commitWebUrl(remote: string, commitId: string): string | null {
  const id = commitId.trim();
  if (!id) return null;
  const base = remoteToWebBase(remote);
  if (!base) return null;
  let host = "";
  try {
    host = new URL(base).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host.includes("gitlab")) return `${base}/-/commit/${id}`;
  if (host.includes("github") || host.includes("gitee") || host.includes("bitbucket")) {
    return `${base}/commit/${id}`;
  }
  return null;
}

function isModifierKey(key: string): boolean {
  return MODIFIER_KEYS.has(key);
}

function shortcutFromEvent(event: KeyboardEvent): string | null {
  if (isModifierKey(event.key)) return null;
  const key = normalizeShortcutKey(event.key);
  if (!key) return null;
  const mods: string[] = [];
  if (event.metaKey || event.ctrlKey) mods.push("CmdOrCtrl");
  if (event.altKey) mods.push("Alt");
  if (event.shiftKey) mods.push("Shift");
  const isFunctionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(key);
  if (mods.length === 0 && !isFunctionKey) return null;
  return [...mods, key].join("+");
}

function canonicalShortcut(value: string): string {
  const parsed = parseShortcut(value);
  if (!parsed) return value.trim().toLowerCase();
  const mods: string[] = [];
  if (parsed.cmdOrCtrl) mods.push("cmdorctrl");
  if (parsed.cmd) mods.push("cmd");
  if (parsed.ctrl) mods.push("ctrl");
  if (parsed.alt) mods.push("alt");
  if (parsed.shift) mods.push("shift");
  return `${mods.sort().join("+")}+${parsed.key.toLowerCase()}`;
}

function sameShortcut(a: string, b: string): boolean {
  return canonicalShortcut(a) === canonicalShortcut(b);
}

function formatShortcutDisplay(value: string, isMac: boolean): string {
  if (!value) return "Unset";
  const parsed = parseShortcut(value);
  if (!parsed) return value;
  const parts: string[] = [];
  if (parsed.cmdOrCtrl) parts.push(isMac ? "⌘" : "Ctrl");
  if (parsed.cmd) parts.push("⌘");
  if (parsed.ctrl) parts.push("Ctrl");
  if (parsed.alt) parts.push(isMac ? "⌥" : "Alt");
  if (parsed.shift) parts.push("⇧");
  const keyMap: Record<string, string> = {
    Delete: isMac ? "⌫" : "Delete",
    Backspace: "⌫",
    Enter: "↵",
    Escape: "Esc",
    Space: "Space",
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
    Tab: "Tab",
  };
  const key = keyMap[parsed.key] ?? parsed.key;
  return isMac ? `${parts.join("")}${key}` : [...parts, key].join("+");
}

function shortcutPatch(key: ShortcutKey, value: string): Partial<KeyboardShortcuts> {
  const patch: Partial<KeyboardShortcuts> = {};
  patch[key] = value;
  return patch;
}

async function openExternal(url: string): Promise<void> {
  window.open(url, "_blank", "noopener,noreferrer");
}

/* -------------------------------------------------------------------------- */
/* Small presentational helpers                                               */
/* -------------------------------------------------------------------------- */

function ErrorBanner({
  message,
  onRetry,
  retryLabel = "Retry",
  disabled = false,
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  disabled?: boolean;
}) {
  return (
    <div className="settings-banner" role="alert">
      <span>{message}</span>
      {onRetry ? (
        <Button variant="soft" size="sm" onClick={onRetry} disabled={disabled}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}

function LoadingCard({ label }: { label: string }) {
  return (
    <div className="settings-state" role="status">
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  destructive = false,
  loading = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!loading) onClose();
      }}
      title={title}
      size="sm"
      closeOnOverlayClick={!loading}
      footer={
        <>
          <Button variant="soft" size="sm" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            size="sm"
            loading={loading}
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="confirm-msg">{message}</p>
    </Dialog>
  );
}

function LogEntriesList({
  entries,
  loading,
  error,
  onRetry,
  loadingLabel,
  emptyText,
  emptyHint,
}: {
  entries: LogEntry[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  loadingLabel: string;
  emptyText: string;
  emptyHint?: string;
}) {
  if (error && entries.length === 0) {
    return <ErrorBanner message={`Couldn't load logs: ${error}`} onRetry={onRetry} disabled={loading} />;
  }
  if (loading && entries.length === 0) {
    return (
      <div className="settings-state settings-state--inline" role="status">
        <Spinner />
        <span>{loadingLabel}</span>
      </div>
    );
  }
  if (entries.length === 0) {
    return (
      <div className="settings-logs-empty">
        {emptyText}
        {emptyHint ? (
          <>
            <br />
            {emptyHint}
          </>
        ) : null}
      </div>
    );
  }
  return (
    <>
      {error ? (
        <ErrorBanner message={`Couldn't refresh logs: ${error}`} onRetry={onRetry} disabled={loading} />
      ) : null}
      <div className="settings-log-list">
        {entries.map((entry, index) => (
          <div className="log-entry" key={`${entry.name}-${entry.modifiedAt}-${index}`}>
            <strong>{formatLogHeading(entry)}</strong>
            <pre>{entry.content}</pre>
          </div>
        ))}
      </div>
    </>
  );
}

function SyncLogsPanel({
  logs,
  loading,
  error,
  onRefresh,
  onCopyAll,
  copied,
  onClear,
  clearing,
}: {
  logs: LogEntry[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onCopyAll: () => void;
  copied: boolean;
  onClear: () => void;
  clearing: boolean;
}) {
  return (
    <>
      <LogEntriesList
        entries={logs}
        loading={loading}
        error={error}
        onRetry={onRefresh}
        loadingLabel="Loading sync logs…"
        emptyText="No sync logs yet."
      />
      <div className="settings-btn-row">
        <Button
          variant="soft"
          size="sm"
          leadingIcon={<RefreshIcon className="ico" />}
          loading={loading}
          onClick={onRefresh}
        >
          Refresh
        </Button>
        <Button
          variant="soft"
          size="sm"
          leadingIcon={copied ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
          disabled={logs.length === 0}
          onClick={onCopyAll}
        >
          {copied ? "Copied" : "Copy all"}
        </Button>
        <Button variant="soft" size="sm" disabled={logs.length === 0 || clearing} onClick={onClear}>
          Clear
        </Button>
      </div>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Settings page                                                              */
/* -------------------------------------------------------------------------- */

export default function SettingsPage() {
  const {
    settings,
    status: settingsStatus,
    loading: settingsLoading,
    saving: settingsSaving,
    error: settingsError,
    loadSettings,
    updateSettings,
  } = useSettings();
  const {
    gitStatus,
    loading: gitLoading,
    error: gitError,
    syncState,
    syncMessage,
    lastSyncResult,
    syncing,
    syncLogs,
    syncLogsLoading,
    syncLogsError,
    crashLogs,
    crashLogsLoading,
    crashLogsError,
    loadGitStatus,
    refreshGitStatus,
    syncNow,
    testRemote,
    loadSyncLogs,
    clearSyncLogs,
    loadCrashLogs,
    clearCrashLogs,
    sshPublicKey,
    sshPublicKeyStatus,
    sshPublicKeyLoading,
    sshPublicKeyError,
    loadSshPublicKey,
    setRemote,
    setBranch,
    updateCheck,
    updateCheckStatus,
    updateCheckLoading,
    updateCheckError,
    checkForUpdates,
  } = useGitSync();
  const {
    cli,
    loading: cliLoading,
    error: cliError,
    loadCli,
    refreshCli,
  } = useCli();
  const {
    items: integrations,
    loading: integrationsLoading,
    error: integrationsError,
    updatingEditor,
    loadIntegrations,
    refreshIntegrations,
    updateIntegration,
  } = useIntegrations();
  const {
    appMeta,
    loading: appMetaLoading,
    error: appMetaError,
    loadAppMeta,
  } = useAppMeta();
  const { pendingCount, loading: clipImagesLoading, load: loadClipImages, syncPendingClipImages } = useClipImages();
  const {
    status: clipboardStatus,
    statusState: clipboardStatusState,
    loading: clipboardLoading,
    error: clipboardError,
    actionError: clipboardActionError,
    loadClipboardStatus,
    startClipboardWatch,
    stopClipboardWatch,
  } = useClipboard();
  const { theme, setTheme } = useTheme();
  const { setPage } = usePage();
  const { os, capabilities } = usePlatformFlags();
  const { showToast } = useToast();
  const { copied, copyText } = useTimedCopy<string>({ resetDelay: 1600 });

  const isMac = os === "macos";
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [refreshing, setRefreshing] = useState(false);

  // General tab drafts / feedback.
  const [proxyDraft, setProxyDraft] = useState("");
  const [proxyStatus, setProxyStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [importDraft, setImportDraft] = useState("");
  const [importError, setImportError] = useState<string | null>(null);

  // Clipboard tab dialogs.
  const [autoCommitConfirmOpen, setAutoCommitConfirmOpen] = useState(false);
  const [autoCommitBusy, setAutoCommitBusy] = useState(false);
  const [vaultDisableOpen, setVaultDisableOpen] = useState(false);
  const [clipboardToggleBusy, setClipboardToggleBusy] = useState(false);

  // Sync tab transient UI.
  const [remoteEditOpen, setRemoteEditOpen] = useState(false);
  const [remoteDraft, setRemoteDraft] = useState("");
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [savingRemote, setSavingRemote] = useState(false);
  const [branchEditOpen, setBranchEditOpen] = useState(false);
  const [branchDraft, setBranchDraft] = useState("");
  const [branchError, setBranchError] = useState<string | null>(null);
  const [savingBranch, setSavingBranch] = useState(false);
  const [testingRemote, setTestingRemote] = useState(false);
  const [copyingSshKey, setCopyingSshKey] = useState(false);
  const [sshCopyRequested, setSshCopyRequested] = useState(false);
  const [syncLogsModalOpen, setSyncLogsModalOpen] = useState(false);
  const [clearSyncConfirmOpen, setClearSyncConfirmOpen] = useState(false);
  const [clearingSyncLogs, setClearingSyncLogs] = useState(false);

  // Shortcuts tab transient UI.
  const [recordingShortcut, setRecordingShortcut] = useState<ShortcutKey | null>(null);
  const [resettingAll, setResettingAll] = useState(false);

  // About tab transient UI.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [crashLogsModalOpen, setCrashLogsModalOpen] = useState(false);
  const [clearCrashConfirmOpen, setClearCrashConfirmOpen] = useState(false);
  const [clearingCrashLogs, setClearingCrashLogs] = useState(false);

  const bootstrappedRef = useRef(false);
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void loadSettings();
    void loadGitStatus();
    void loadSyncLogs();
    void loadCli();
    void loadIntegrations();
    void loadAppMeta();
    void loadClipImages();
    void loadClipboardStatus();
  }, [
    loadSettings,
    loadGitStatus,
    loadSyncLogs,
    loadCli,
    loadIntegrations,
    loadAppMeta,
    loadClipImages,
    loadClipboardStatus,
  ]);

  const savedProxyUrl = settings?.proxyUrl;
  useEffect(() => {
    if (savedProxyUrl !== undefined) setProxyDraft(savedProxyUrl);
  }, [savedProxyUrl]);

  const savedImportLimit = settings?.importFileSizeLimitKb;
  useEffect(() => {
    if (savedImportLimit !== undefined) setImportDraft(String(savedImportLimit));
  }, [savedImportLimit]);

  const settingsPending = settingsLoading || settingsStatus === "idle";
  const versionLabel = formatVersion(appMeta?.version);
  const cliDetails = cli
    ? `${cliStatusMeta(cli.status).label} · installed ${
        cli.installedVersion ? formatVersion(cli.installedVersion) : "none"
      } · minimum ${cli.minRequiredVersion || "—"}`
    : "Not loaded";

  const savePatch = useCallback(
    async (
      partial: SettingsUpdate,
      message?: string,
      tone: ToastTone = "success",
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        await updateSettings(partial);
        if (message) showToast(message, { tone, duration: tone === "error" ? 4800 : 2800 });
        return { ok: true };
      } catch (cause) {
        const text = errorMessage(cause);
        showToast(text, { tone: "error", duration: 4800 });
        return { ok: false, error: text };
      }
    },
    [showToast, updateSettings],
  );

  const handleRefresh = async () => {
    if (refreshing || settingsSaving) return;
    setRefreshing(true);
    try {
      await Promise.allSettled([
        loadSettings(),
        refreshGitStatus(),
        loadSyncLogs(),
        loadCli(),
        loadIntegrations(),
        loadAppMeta(),
        loadClipImages(),
        loadClipboardStatus(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleTabChange = (tab: SettingsTab) => {
    setActiveTab(tab);
    if (recordingShortcut) setRecordingShortcut(null);
    if (tab !== "sync") {
      setRemoteEditOpen(false);
      setRemoteError(null);
      setBranchEditOpen(false);
      setBranchError(null);
    }
    if (tab !== "general") setProxyStatus(null);
  };

  const openExternalWithToast = (url: string, label: string) => {
    void openExternal(url);
    showToast(`Opening ${label} in your browser`);
  };

  /* ------------------------------ General ------------------------------ */

  const handleThemeChange = (nextTheme: Theme) => {
    if (nextTheme === theme) return;
    setTheme(nextTheme);
    showToast(nextTheme === "dark" ? "Dark appearance selected" : "Light appearance selected");
  };

  const handleLanguageChange = (nextLanguage: string) => {
    if (!settings || settingsSaving || nextLanguage === settings.language) return;
    void savePatch(
      { language: nextLanguage },
      nextLanguage === "zh"
        ? "Language saved · 中文 (interface text stays English in this build)"
        : "Interface language set to English",
    );
  };

  const handleAutostartChange = (next: boolean) => {
    if (!settings || settingsSaving) return;
    void savePatch({ autostart: next }, next ? "Launch at login enabled" : "Launch at login disabled");
  };

  const handleControlCopyPasteChange = (next: boolean) => {
    if (!settings || settingsSaving) return;
    void savePatch(
      { controlCopyPaste: next },
      next ? "Control copy/paste bridge enabled" : "Control copy/paste bridge disabled",
    );
  };

  const handleProxyModeChange = (nextMode: ProxyMode) => {
    if (!settings || settingsSaving || nextMode === settings.proxyMode) return;
    setProxyStatus(null);
    if (nextMode !== "custom") setProxyDraft(settings.proxyUrl);
    void savePatch(
      { proxyMode: nextMode },
      nextMode === "system"
        ? "Proxy mode set to System"
        : nextMode === "none"
          ? "Proxy mode set to Direct"
          : "Custom proxy mode · enter a URL and validate",
    );
  };

  const handleProxyValidate = async () => {
    if (!settings || settingsSaving) return;
    const value = proxyDraft.trim();
    if (!validateProxyUrl(value)) {
      const text = "Invalid proxy URL · expected http(s):// or socks4/5:// with a host";
      setProxyStatus({ tone: "error", text });
      showToast("Invalid proxy URL", { tone: "error" });
      return;
    }
    setProxyStatus(null);
    const result = await savePatch({ proxyMode: "custom", proxyUrl: value });
    if (result.ok) {
      setProxyStatus({ tone: "success", text: "Valid · proxy saved" });
      showToast("Proxy URL validated & saved", { tone: "success" });
    } else {
      setProxyStatus({ tone: "error", text: result.error ?? "Could not save proxy URL" });
    }
  };

  const handleSaveImportLimit = async () => {
    if (!settings || settingsSaving) return;
    const raw = importDraft.trim();
    const parsed = Number(raw);
    if (!raw || !Number.isFinite(parsed)) {
      const text = `Enter a number between ${IMPORT_LIMIT_MIN_KB} and ${IMPORT_LIMIT_MAX_KB} KB`;
      setImportError(text);
      showToast(text, { tone: "error" });
      return;
    }
    const clamped = Math.min(IMPORT_LIMIT_MAX_KB, Math.max(IMPORT_LIMIT_MIN_KB, Math.round(parsed)));
    setImportError(null);
    const result = await savePatch({ importFileSizeLimitKb: clamped });
    if (result.ok) {
      setImportDraft(String(clamped));
      showToast(
        clamped !== parsed
          ? `Import file size limit clamped to ${clamped} KB and saved`
          : `Import file size limit saved · ${clamped} KB`,
        { tone: "success" },
      );
    } else {
      setImportError(result.error ?? "Could not save import file size limit");
    }
  };

  /* ----------------------------- Clipboard ----------------------------- */

  const handleClipboardAutostartChange = async (next: boolean) => {
    if (!settings || clipboardToggleBusy) return;
    setClipboardToggleBusy(true);
    try {
      if (next) {
        await startClipboardWatch();
        showToast("Clipboard capture started", { tone: "success" });
      } else {
        await stopClipboardWatch();
        showToast("Clipboard capture stopped", { tone: "success" });
      }
    } catch (cause) {
      showToast(
        `Could not ${next ? "start" : "stop"} clipboard capture: ${errorMessage(cause)}`,
        { tone: "error", duration: 4800 },
      );
    } finally {
      setClipboardToggleBusy(false);
    }
  };

  const handleClipboardAutoRefreshChange = (next: boolean) => {
    if (!settings || settingsSaving) return;
    void savePatch(
      { clipboardAutoRefresh: next },
      next ? "Clipboard auto-refresh enabled" : "Clipboard auto-refresh disabled",
    );
  };

  const handleRetentionChange = (raw: string) => {
    if (!settings || settingsSaving) return;
    const next = Number(raw);
    if (!Number.isFinite(next) || next === settings.textClipRetentionDays) return;
    const label = RETENTION_OPTIONS.find((option) => option.value === next)?.label ?? `${next} days`;
    void savePatch({ textClipRetentionDays: next }, `Text clip auto-expiry set to ${label}`);
  };

  const handleQuotaChange = (raw: string) => {
    if (!settings || settingsSaving) return;
    const next = Number(raw);
    if (!Number.isFinite(next) || next === settings.clipsQuotaGb) return;
    void savePatch({ clipsQuotaGb: next }, `Clips storage quota set to ${next} GB`);
  };

  const handleAutoCommitToggle = (next: boolean) => {
    if (!settings || settingsSaving || autoCommitBusy) return;
    if (next && pendingCount > 0) {
      setAutoCommitConfirmOpen(true);
      return;
    }
    void savePatch(
      { commitClipboardImages: next },
      next ? "Auto-commit clipboard images enabled · nothing pending" : "Auto-commit clipboard images disabled",
    );
  };

  const handleConfirmAutoCommit = async () => {
    if (autoCommitBusy || settingsSaving) return;
    setAutoCommitBusy(true);
    try {
      const result = await savePatch({ commitClipboardImages: true });
      if (!result.ok) return;
      const pending = pendingCount;
      try {
        const syncResult = await syncPendingClipImages();
        if (syncResult.ok) {
          showToast(
            pending > 0
              ? `Synced ${countLabel(pending, "image")} · ${syncResult.message || "committed to Git"}`
              : "Auto-commit clipboard images enabled",
            { tone: "success" },
          );
        } else {
          showToast(`Auto-commit enabled · pending image sync failed: ${syncResult.message}`, {
            tone: "error",
            duration: 4800,
          });
        }
      } catch (cause) {
        showToast(`Auto-commit enabled · could not sync pending images: ${errorMessage(cause)}`, {
          tone: "error",
          duration: 4800,
        });
      }
      setAutoCommitConfirmOpen(false);
    } finally {
      setAutoCommitBusy(false);
    }
  };

  const handleSensitiveChange = (next: SensitiveClipboardAction) => {
    if (!settings || settingsSaving || next === settings.sensitiveClipboardAction) return;
    void savePatch(
      { sensitiveClipboardAction: next },
      next === "redact"
        ? "Sensitive clipboard set to Redact by default"
        : "Sensitive clipboard set to Plaintext (raw content stored)",
    );
  };

  const handleVaultToggle = (next: boolean) => {
    if (!settings || settingsSaving) return;
    if (!next) {
      setVaultDisableOpen(true);
      return;
    }
    void savePatch({ vaultEnabled: true }, "Vault mode enabled · finish setup in Vault");
  };

  const handleConfirmVaultDisable = async () => {
    if (settingsSaving) return;
    const result = await savePatch({ vaultEnabled: false }, "Vault mode disabled");
    if (result.ok) setVaultDisableOpen(false);
  };

  /* -------------------------------- Sync ------------------------------- */

  const handleStartRemoteEdit = () => {
    if (!gitStatus || savingRemote) return;
    if (remoteEditOpen) {
      setRemoteEditOpen(false);
      setRemoteError(null);
      return;
    }
    setRemoteDraft(gitStatus.remote || "");
    setRemoteError(null);
    setRemoteEditOpen(true);
  };

  const handleRemoteSave = async () => {
    if (savingRemote) return;
    const value = remoteDraft.trim();
    setRemoteError(null);
    setSavingRemote(true);
    try {
      const result = await setRemote(value);
      const saved = result.remote ?? value;
      showToast(saved ? `Remote repository saved · ${saved}` : "Remote repository cleared", {
        tone: "success",
        duration: 3200,
      });
      setRemoteEditOpen(false);
    } catch (cause) {
      const text = errorMessage(cause);
      setRemoteError(text);
      showToast(`Could not save remote: ${text}`, { tone: "error", duration: 4800 });
    } finally {
      setSavingRemote(false);
    }
  };

  const handleStartBranchEdit = () => {
    if (!gitStatus || savingBranch) return;
    if (branchEditOpen) {
      setBranchEditOpen(false);
      setBranchError(null);
      return;
    }
    setBranchDraft(gitStatus.branch || "");
    setBranchError(null);
    setBranchEditOpen(true);
  };

  const handleBranchSave = async () => {
    if (savingBranch) return;
    const value = branchDraft.trim();
    if (!value) {
      const text = "Branch name is required";
      setBranchError(text);
      showToast(text, { tone: "error" });
      return;
    }
    setBranchError(null);
    setSavingBranch(true);
    try {
      const result = await setBranch(value);
      showToast(`Sync branch set to ${result.branch || value}`, { tone: "success" });
      setBranchEditOpen(false);
    } catch (cause) {
      const text = errorMessage(cause);
      setBranchError(text);
      showToast(`Could not change branch: ${text}`, { tone: "error", duration: 4800 });
    } finally {
      setSavingBranch(false);
    }
  };

  useEffect(() => {
    if (!sshCopyRequested) return;
    if (sshPublicKeyStatus === "loading" || sshPublicKeyLoading) return;
    setSshCopyRequested(false);
    if (sshPublicKey) {
      void copyText(sshPublicKey, "ssh").then((ok) => {
        if (ok) showToast("SSH public key copied", { tone: "success" });
        else showToast("Could not copy SSH public key to the clipboard", { tone: "error" });
        setCopyingSshKey(false);
      });
    } else {
      showToast(`SSH public key unavailable: ${sshPublicKeyError || "No SSH public key found"}`, {
        tone: "error",
        duration: 4800,
      });
      setCopyingSshKey(false);
    }
  }, [
    sshCopyRequested,
    sshPublicKeyStatus,
    sshPublicKeyLoading,
    sshPublicKey,
    sshPublicKeyError,
    copyText,
    showToast,
  ]);

  const handleCopySshKey = () => {
    if (copyingSshKey || sshPublicKeyLoading) return;
    if (sshPublicKey) {
      setCopyingSshKey(true);
      void copyText(sshPublicKey, "ssh").then((ok) => {
        if (ok) showToast("SSH public key copied", { tone: "success" });
        else showToast("Could not copy SSH public key to the clipboard", { tone: "error" });
        setCopyingSshKey(false);
      });
      return;
    }
    setCopyingSshKey(true);
    void loadSshPublicKey().then(() => setSshCopyRequested(true));
  };

  const handleTestRemote = async () => {
    if (testingRemote) return;
    setTestingRemote(true);
    try {
      const message = await testRemote();
      showToast(message || "Remote reachable", { tone: "success" });
    } catch (cause) {
      showToast(`Remote test failed: ${errorMessage(cause)}`, { tone: "error", duration: 4800 });
    } finally {
      setTestingRemote(false);
    }
  };

  const handleSyncNow = async () => {
    if (syncing) return;
    try {
      const result = await syncNow();
      showToast(result.message || (result.ok ? "Synced" : "Sync failed"), {
        tone: result.ok ? "success" : "error",
        duration: result.ok ? 3000 : 5000,
      });
    } catch (cause) {
      showToast(`Sync failed: ${errorMessage(cause)}`, { tone: "error", duration: 5000 });
    }
  };

  const handleCopySyncLogs = async () => {
    if (syncLogs.length === 0) return;
    const text = syncLogs
      .map((entry) => `=== ${entry.name} (${entry.modifiedAt}) ===\n${entry.content.trim()}`)
      .join("\n\n");
    const ok = await copyText(text, "logs");
    if (ok) showToast("Sync logs copied", { tone: "success" });
  };

  const handleConfirmClearSyncLogs = async () => {
    if (clearingSyncLogs) return;
    setClearingSyncLogs(true);
    try {
      await clearSyncLogs();
      showToast("Sync logs cleared", { tone: "success" });
      setClearSyncConfirmOpen(false);
    } catch (cause) {
      showToast(`Could not clear sync logs: ${errorMessage(cause)}`, { tone: "error", duration: 4800 });
    } finally {
      setClearingSyncLogs(false);
    }
  };

  const handleOpenCommit = async () => {
    if (!gitStatus || !gitStatus.lastCommitId) {
      showToast("No commit to open yet", { tone: "error" });
      return;
    }
    const url = commitWebUrl(gitStatus.remote, gitStatus.lastCommitId);
    if (url) {
      void openExternal(url);
      showToast("Opening commit in your browser");
      return;
    }
    const ok = await copyText(gitStatus.lastCommitId, "commit");
    if (ok) {
      showToast(`Commit ${gitStatus.lastCommitId} copied · no web URL for this remote`, { tone: "success" });
    }
  };

  /* --------------------------- Integrations ---------------------------- */

  const handleIntegrationUpdate = async (
    item: IntegrationStatus,
    action: "connect" | "disconnect",
    updateSkills = false,
  ) => {
    if (updatingEditor) return;
    try {
      const result = await updateIntegration(item.id, action);
      if (updateSkills) {
        showToast(
          result.connected ? `${item.label} skills updated` : `${item.label} update finished · not detected`,
          { tone: result.connected ? "success" : "default" },
        );
        return;
      }
      const stateLabel = result.connected ? "enabled" : "disabled";
      const extra =
        result.message && result.message !== "enabled" && result.message !== "disabled"
          ? ` · ${result.message}`
          : "";
      showToast(`${item.label} ${stateLabel}${extra}`, { tone: "success" });
    } catch (cause) {
      showToast(`Could not update ${item.label}: ${errorMessage(cause)}`, {
        tone: "error",
        duration: 4500,
      });
    }
  };

  const handleDetectIntegrations = async () => {
    if (integrationsLoading || updatingEditor) return;
    await refreshIntegrations();
    showToast("Integration detection finished");
  };

  /* ----------------------------- Shortcuts ----------------------------- */

  useEffect(() => {
    if (!recordingShortcut || activeTab !== "shortcuts" || !settings) return;
    const shortcutKey = recordingShortcut;
    const def = SHORTCUT_DEFS.find((entry) => entry.key === shortcutKey);
    if (!def) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (isModifierKey(event.key)) return;
      if (event.key === "Escape") {
        setRecordingShortcut(null);
        showToast("Recording cancelled");
        return;
      }
      if (event.key === "+") {
        showToast("The + key can't be recorded — use another key", { tone: "error" });
        return;
      }
      const normalized = shortcutFromEvent(event);
      if (!normalized) {
        showToast("Use a modifier (Cmd/Ctrl/Alt/Shift) or an F-key");
        return;
      }
      const conflict = SHORTCUT_DEFS.find(
        (entry) =>
          entry.key !== shortcutKey && sameShortcut(settings.shortcuts[entry.key], normalized),
      );
      if (conflict) {
        showToast(`Conflict with "${conflict.label}"`, { tone: "error" });
        return;
      }
      if (settingsSaving) {
        showToast("Settings are still saving — try again in a moment", { tone: "error" });
        return;
      }
      setRecordingShortcut(null);
      void savePatch(
        { shortcuts: shortcutPatch(shortcutKey, normalized) },
        `${def.label} set to ${normalized}`,
      );
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [recordingShortcut, activeTab, settings, settingsSaving, savePatch, showToast]);

  const handleStartShortcutRecording = (key: ShortcutKey) => {
    if (settingsSaving) return;
    if (recordingShortcut === key) {
      setRecordingShortcut(null);
      showToast("Recording cancelled");
      return;
    }
    setRecordingShortcut(key);
  };

  const handleResetShortcut = async (def: (typeof SHORTCUT_DEFS)[number]) => {
    if (!settings || settingsSaving) return;
    if (recordingShortcut) setRecordingShortcut(null);
    if (settings.shortcuts[def.key] === def.defaultKey) {
      showToast(`${def.label} is already at its default`);
      return;
    }
    await savePatch(
      { shortcuts: shortcutPatch(def.key, def.defaultKey) },
      `${def.label} reset to default`,
    );
  };

  const handleResetAllShortcuts = async () => {
    if (!settings || settingsSaving) return;
    if (recordingShortcut) setRecordingShortcut(null);
    setResettingAll(true);
    try {
      await savePatch({ shortcuts: DEFAULT_SHORTCUTS }, "All shortcuts reset to defaults");
    } finally {
      setResettingAll(false);
    }
  };

  /* -------------------------------- About ------------------------------ */

  const handleCheckUpdates = async () => {
    if (updateCheckLoading) return;
    try {
      const result = await checkForUpdates();
      showToast(
        result.message || (result.available ? "Update available" : "You're running the latest version"),
        { tone: result.available ? "default" : "success", duration: 3200 },
      );
    } catch (cause) {
      showToast(`Update check failed: ${errorMessage(cause)}`, { tone: "error", duration: 4800 });
    }
  };

  const handleOpenCrashLogs = () => {
    setCrashLogsModalOpen(true);
    void loadCrashLogs();
  };

  const handleConfirmClearCrashLogs = async () => {
    if (clearingCrashLogs) return;
    setClearingCrashLogs(true);
    try {
      await clearCrashLogs();
      showToast("Crash logs cleared", { tone: "success" });
      setClearCrashConfirmOpen(false);
    } catch (cause) {
      showToast(`Could not clear crash logs: ${errorMessage(cause)}`, { tone: "error", duration: 4800 });
    } finally {
      setClearingCrashLogs(false);
    }
  };

  /* ----------------------------- Renderers ----------------------------- */

  const renderSettingsGate = () => {
    if (settingsPending) return <LoadingCard label="Loading settings…" />;
    return (
      <ErrorBanner
        message={`Couldn't load settings: ${settingsError ?? "Unknown error"}`}
        onRetry={() => void loadSettings()}
      />
    );
  };

  const renderSyncLogsPanel = () => (
    <SyncLogsPanel
      logs={syncLogs}
      loading={syncLogsLoading}
      error={syncLogsError}
      onRefresh={() => void loadSyncLogs()}
      onCopyAll={() => void handleCopySyncLogs()}
      copied={copied === "logs"}
      onClear={() => setClearSyncConfirmOpen(true)}
      clearing={clearingSyncLogs}
    />
  );

  const renderGeneralTab = () => {
    if (!settings) {
      return (
        <div className="settings-group" data-settings-group="general">
          {renderSettingsGate()}
        </div>
      );
    }
    const proxyDescription =
      settings.proxyMode === "system"
        ? "Following the system proxy"
        : settings.proxyMode === "none"
          ? "Direct connection · no proxy"
          : "Custom proxy URL below";
    const proxyModeTitle = capabilities.supportsSystemProxy
      ? undefined
      : "The System option is only available on macOS; other platforms use Direct or Custom.";
    return (
      <div className="settings-group" data-settings-group="general">
        <div className="settings-cols">
          <div className="settings-card">
            <h3>General</h3>
            <p>Appearance, language, launch behavior, and the entry point to image cleanup.</p>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Appearance</strong>
                <span>
                  {theme === "dark"
                    ? "Dark theme selected · saved to this device"
                    : "Light theme · saved to this device"}
                </span>
              </div>
              <SegmentedControl
                ariaLabel="Appearance"
                options={THEME_OPTIONS}
                value={theme}
                onChange={handleThemeChange}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Language</strong>
                <span>Interface language · stored in the library config</span>
              </div>
              <SegmentedControl
                ariaLabel="Language"
                options={LANGUAGE_OPTIONS}
                value={settings.language === "zh" ? "zh" : "en"}
                onChange={handleLanguageChange}
                disabled={settingsSaving}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Launch at login</strong>
                <span>Restores clipboard and file watching on launch</span>
              </div>
              <Switch
                label="Launch at login"
                checked={settings.autostart}
                disabled={settingsSaving}
                onCheckedChange={handleAutostartChange}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Mobile extra top safe area</strong>
                <span>Mobile only · fixes abnormal top inset on Android devices · not applicable to desktop</span>
              </div>
              <Switch
                label="Mobile extra top safe area (mobile only)"
                checked={false}
                disabled
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Large file cleanup</strong>
                <span>Review and delete large clipboard images; deletions can be undone</span>
              </div>
              <Button
                variant="soft"
                size="sm"
                onClick={() => {
                  setPage("clips");
                  showToast("Opened Clips · use Image Cleanup in the page header");
                }}
              >
                Open cleanup
              </Button>
            </div>
          </div>

          <div className="settings-card">
            <h3>Network proxy</h3>
            <p>
              Applied to update checks and downloads. The System option is available on macOS; other platforms use
              Direct or Custom.
            </p>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Proxy mode</strong>
                <span title={proxyModeTitle}>{proxyDescription}</span>
              </div>
              <SegmentedControl
                ariaLabel="Proxy mode"
                options={PROXY_MODE_OPTIONS}
                value={settings.proxyMode}
                onChange={handleProxyModeChange}
                disabled={settingsSaving}
              />
            </div>
            {settings.proxyMode === "custom" ? (
              <div className="settings-edit-panel">
                <Input
                  value={proxyDraft}
                  onChange={(event) => {
                    setProxyDraft(event.target.value);
                    if (proxyStatus) setProxyStatus(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void handleProxyValidate();
                    }
                  }}
                  placeholder="http://127.0.0.1:7890"
                  aria-label="Custom proxy URL"
                  disabled={settingsSaving}
                />
                <div className="settings-inline" style={{ marginTop: 8 }}>
                  <Button
                    variant="soft"
                    size="sm"
                    disabled={settingsSaving}
                    onClick={() => void handleProxyValidate()}
                  >
                    Validate &amp; save
                  </Button>
                  <span
                    className={cx(
                      "settings-status-text",
                      proxyStatus?.tone === "success" && "is-success",
                      proxyStatus?.tone === "error" && "is-error",
                    )}
                    role={proxyStatus?.tone === "error" ? "alert" : "status"}
                  >
                    {proxyStatus?.text ?? ""}
                  </span>
                </div>
              </div>
            ) : null}
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Control copy/paste bridge</strong>
                <span>
                  macOS only · maps Ctrl+C / Ctrl+V to Cmd+C / Cmd+V inside the app
                  {!capabilities.supportsControlCopyPaste ? " · not available on this platform" : ""}
                </span>
              </div>
              <Switch
                label="Control copy/paste bridge"
                checked={settings.controlCopyPaste}
                disabled={settingsSaving || !capabilities.supportsControlCopyPaste}
                onCheckedChange={handleControlCopyPasteChange}
              />
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderClipboardTab = () => {
    if (!settings) {
      return (
        <div className="settings-group" data-settings-group="clipboard">
          {renderSettingsGate()}
        </div>
      );
    }
    const importLimitChip = formatLimitKb(settings.importFileSizeLimitKb);
    const pendingHint =
      !clipImagesLoading && pendingCount > 0
        ? ` · ${countLabel(pendingCount, "image")} waiting to sync`
        : "";
    const clipboardLoaded = clipboardStatusState === "ready" && clipboardStatus !== null;
    const clipboardChecked = clipboardLoaded
      ? clipboardStatus.watching
      : settings.clipboardAutostart;
    const clipboardErrorText = clipboardActionError || clipboardError;
    return (
      <div className="settings-group" data-settings-group="clipboard">
        <div className="settings-cols">
          <div className="settings-card">
            <h3>Clipboard capture</h3>
            <p>
              Capture starts watching automatically when enabled here or from the tray. Short text under 20
              characters is ignored; common keys and tokens are auto-filtered.
            </p>
            {clipboardErrorText ? (
              <ErrorBanner
                message={`Clipboard watcher error: ${clipboardErrorText}`}
                onRetry={() => void loadClipboardStatus()}
                disabled={clipboardLoading || clipboardToggleBusy}
              />
            ) : null}
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Clipboard auto-start</strong>
                <span>Start or stop clipboard capture now, and auto-start watching on launch when on</span>
              </div>
              <Switch
                label="Clipboard auto-start"
                checked={clipboardChecked}
                disabled={settingsSaving || clipboardToggleBusy}
                onCheckedChange={(next) => void handleClipboardAutostartChange(next)}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Clipboard auto-refresh</strong>
                <span>Off keeps saving records but the Clips list stops updating automatically</span>
              </div>
              <Switch
                label="Clipboard auto-refresh"
                checked={settings.clipboardAutoRefresh}
                disabled={settingsSaving}
                onCheckedChange={handleClipboardAutoRefreshChange}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Auto-commit clipboard images</strong>
                <span>
                  When on, unsynced images are committed and pushed immediately
                  {pendingHint}
                </span>
              </div>
              <Switch
                label="Auto-commit clipboard images"
                checked={settings.commitClipboardImages}
                disabled={settingsSaving || autoCommitBusy}
                onCheckedChange={handleAutoCommitToggle}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Import file size limit</strong>
                <span>Range 500 KB – 20 MB · larger single files are rejected</span>
                {importError ? (
                  <div className="settings-inline-error" role="alert">
                    {importError}
                  </div>
                ) : null}
              </div>
              <div className="settings-inline">
                <div className="settings-inline-field">
                  <Input
                    inputSize="sm"
                    inputMode="numeric"
                    value={importDraft}
                    onChange={(event) => {
                      setImportDraft(event.target.value);
                      if (importError) setImportError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void handleSaveImportLimit();
                      }
                    }}
                    aria-label="Import file size limit in KB"
                    disabled={settingsSaving}
                  />
                </div>
                <span className="settings-inline-unit">KB</span>
                <Button
                  variant="soft"
                  size="sm"
                  disabled={settingsSaving}
                  onClick={() => void handleSaveImportLimit()}
                >
                  Save
                </Button>
              </div>
            </div>
          </div>

          <div className="settings-card">
            <h3>Privacy &amp; retention</h3>
            <p>
              Sensitive content is redacted by default. Vault stays off until you enable it and is never indexed
              or synced.
            </p>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Sensitive clipboard</strong>
                <span>Redact replaces detected secrets with *** before saving</span>
              </div>
              <SegmentedControl
                ariaLabel="Sensitive clipboard action"
                options={SENSITIVE_OPTIONS}
                value={settings.sensitiveClipboardAction}
                onChange={handleSensitiveChange}
                disabled={settingsSaving}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Vault mode</strong>
                <span>Local encrypted store for raw sensitive items</span>
              </div>
              <div className="settings-row-actions">
                <Switch
                  label="Vault mode"
                  checked={settings.vaultEnabled}
                  disabled={settingsSaving}
                  onCheckedChange={handleVaultToggle}
                />
                <Button variant="soft" size="sm" onClick={() => setPage("vault")}>
                  Open Vault
                </Button>
              </div>
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Text clip auto-expiry</strong>
                <span>Unstarred text clips are removed after the selected period</span>
              </div>
              <div className="settings-policy">
                <select
                  className="setting-select"
                  value={String(settings.textClipRetentionDays)}
                  disabled={settingsSaving}
                  aria-label="Text clip auto-expiry"
                  onChange={(event) => handleRetentionChange(event.target.value)}
                >
                  {RETENTION_OPTIONS.map((option) => (
                    <option key={option.value} value={String(option.value)}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Clips storage quota</strong>
                <span>When full, the oldest automatic records are cleaned up first</span>
              </div>
              <div className="settings-policy">
                <select
                  className="setting-select"
                  value={String(settings.clipsQuotaGb)}
                  disabled={settingsSaving}
                  aria-label="Clips storage quota"
                  onChange={(event) => handleQuotaChange(event.target.value)}
                >
                  {QUOTA_OPTIONS.map((option) => (
                    <option key={option.value} value={String(option.value)}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>Import file size limit</strong>
                <span>Current value mirrors the capture card</span>
              </div>
              <span className="chip chip-muted" title={`${settings.importFileSizeLimitKb} KB`}>
                {importLimitChip}
              </span>
            </div>
            <p className="settings-note">
              Retention and storage quota changes are saved immediately and apply to the next cleanup run.
            </p>
          </div>
        </div>
      </div>
    );
  };

  const renderSyncTab = () => {
    const commitId = gitStatus?.lastCommitId ?? "";
    const commitMsg = gitStatus?.lastCommitMsg ?? "";
    const commitTime = gitStatus?.lastCommitTime ?? "";
    const commitSummary = gitStatus
      ? commitId
        ? `${commitId} · ${commitMsg || "No message"}${commitTime ? ` · ${formatDateTime(commitTime)}` : ""}`
        : "No commits yet"
      : gitLoading || !gitStatus
        ? "Loading commit…"
        : "Commit info unavailable";

    let unpushedSummary = "Sync status unavailable";
    if (gitStatus) {
      const parts = [
        countLabel(gitStatus.unpushed, "unpushed commit"),
        countLabel(gitStatus.dirtyFiles, "dirty file"),
      ];
      if (gitStatus.behind > 0) parts.push(`${gitStatus.behind} behind`);
      let lastSyncText = "Last sync: not run this session";
      if (syncing) lastSyncText = "Syncing now…";
      else if (syncState === "success") lastSyncText = `Last sync: ${lastSyncResult?.message || syncMessage || "succeeded"}`;
      else if (syncState === "failed") lastSyncText = "Last sync failed · see sync logs";
      else if (gitStatus.checkedAt) {
        lastSyncText = `Last sync: not run this session · status checked ${formatDateTime(gitStatus.checkedAt)}`;
      }
      unpushedSummary = `${parts.join(" · ")} · ${lastSyncText}`;
    }

    return (
      <div className="settings-group" data-settings-group="sync">
        <div className="settings-cols">
          <div className="settings-card">
            <h3>Git sync</h3>
            <p>
              Git only. Local-first: writes are committed and pushed automatically; the remote is pulled at
              launch. Keep-both conflict strategy — no overwrite, no force push.
            </p>
            {gitLoading && !gitStatus ? (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>Loading sync status…</span>
              </div>
            ) : gitError && !gitStatus ? (
              <ErrorBanner
                message={`Couldn't load sync status: ${gitError}`}
                onRetry={() => void refreshGitStatus()}
                disabled={gitLoading}
              />
            ) : gitStatus ? (
              <>
                {gitError ? (
                  <ErrorBanner
                    message={`Couldn't refresh sync status: ${gitError}`}
                    onRetry={() => void refreshGitStatus()}
                    disabled={gitLoading}
                  />
                ) : null}
                {!gitStatus.initialized ? (
                  <ErrorBanner message="Library folder not found — sync controls are unavailable until the library is initialized." />
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Remote repository</strong>
                    <span className="settings-mono" title={gitStatus.remote || undefined}>
                      {gitStatus.remote || "Not configured"}
                    </span>
                  </div>
                  <div className="settings-row-actions">
                    <Button
                      variant="soft"
                      size="sm"
                      disabled={savingRemote}
                      onClick={handleStartRemoteEdit}
                    >
                      {remoteEditOpen ? "Close" : "Edit"}
                    </Button>
                    <Button
                      variant="soft"
                      size="sm"
                      loading={testingRemote}
                      onClick={() => void handleTestRemote()}
                    >
                      Test Sync
                    </Button>
                  </div>
                </div>
                {remoteEditOpen ? (
                  <div className="settings-edit-panel">
                    <Input
                      value={remoteDraft}
                      onChange={(event) => {
                        setRemoteDraft(event.target.value);
                        if (remoteError) setRemoteError(null);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void handleRemoteSave();
                        }
                      }}
                      placeholder="HTTPS or SSH Git URL"
                      aria-label="Remote repository URL"
                      disabled={savingRemote}
                    />
                    {remoteError ? (
                      <div className="settings-inline-error" role="alert">
                        {remoteError}
                      </div>
                    ) : null}
                    <div className="settings-btn-row">
                      <Button
                        variant="forest"
                        size="sm"
                        loading={savingRemote}
                        disabled={savingRemote}
                        onClick={() => void handleRemoteSave()}
                      >
                        Save
                      </Button>
                      <Button
                        variant="soft"
                        size="sm"
                        disabled={savingRemote}
                        onClick={() => {
                          setRemoteEditOpen(false);
                          setRemoteError(null);
                        }}
                      >
                        Cancel
                      </Button>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => openExternalWithToast(NEW_REPO_URL, "GitHub new repository page")}
                      >
                        Create GitHub repo ↗
                      </button>
                      <button
                        type="button"
                        className="link-btn"
                        disabled={copyingSshKey || sshPublicKeyLoading}
                        onClick={handleCopySshKey}
                      >
                        {copyingSshKey || sshPublicKeyLoading ? "Loading SSH key…" : "Copy SSH key"}
                      </button>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => openExternalWithToast(TOKEN_URL, "GitHub token settings")}
                      >
                        Create access token ↗
                      </button>
                    </div>
                    <p className="settings-note settings-note--plain">
                      Mobile onboarding requires an HTTPS remote plus an access token. Desktop can use SSH keys or
                      OAuth. Leave the remote empty to disconnect sync, or enter a remote URL and save.
                    </p>
                  </div>
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Branch</strong>
                    <span>
                      {gitStatus.branch ? `Tracking origin/${gitStatus.branch}` : "No branch configured"}
                    </span>
                  </div>
                  <Button
                    variant="soft"
                    size="sm"
                    disabled={savingBranch}
                    onClick={handleStartBranchEdit}
                  >
                    {branchEditOpen ? "Close" : gitStatus.branch || "Not set"}
                  </Button>
                </div>
                {branchEditOpen ? (
                  <div className="settings-edit-panel">
                    <Input
                      value={branchDraft}
                      onChange={(event) => {
                        setBranchDraft(event.target.value);
                        if (branchError) setBranchError(null);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void handleBranchSave();
                        }
                      }}
                      placeholder="main"
                      aria-label="Sync branch name"
                      disabled={savingBranch}
                    />
                    {branchError ? (
                      <div className="settings-inline-error" role="alert">
                        {branchError}
                      </div>
                    ) : null}
                    <div className="settings-btn-row">
                      <Button
                        variant="forest"
                        size="sm"
                        loading={savingBranch}
                        disabled={savingBranch}
                        onClick={() => void handleBranchSave()}
                      >
                        Save
                      </Button>
                      <Button
                        variant="soft"
                        size="sm"
                        disabled={savingBranch}
                        onClick={() => {
                          setBranchEditOpen(false);
                          setBranchError(null);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Data directory</strong>
                    <span className="settings-mono" title={gitStatus.syncDir || undefined}>
                      {gitStatus.syncDir || "—"}
                    </span>
                  </div>
                  <Button
                    variant="soft"
                    size="sm"
                    disabled={!gitStatus.syncDir}
                    leadingIcon={copied === "dir" ? <CheckIcon className="ico" /> : undefined}
                    onClick={() => {
                      if (!gitStatus.syncDir) return;
                      void copyText(gitStatus.syncDir, "dir").then((ok) => {
                        if (ok) showToast("Data directory path copied", { tone: "success" });
                      });
                    }}
                  >
                    {copied === "dir" ? "Copied" : "Copy path"}
                  </Button>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Unpushed changes</strong>
                    <span title={syncState === "failed" && syncMessage ? syncMessage : undefined}>
                      {unpushedSummary}
                    </span>
                  </div>
                  <Button
                    variant="soft"
                    size="sm"
                    loading={syncing}
                    disabled={!gitStatus.initialized}
                    title={!gitStatus.initialized ? "Library folder not found" : "Commit and push library changes"}
                    onClick={() => void handleSyncNow()}
                  >
                    Sync now
                  </Button>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Sync logs</strong>
                    <span>Inspect the latest remote output, copy details, or clear logs</span>
                  </div>
                  <Button variant="soft" size="sm" onClick={() => setSyncLogsModalOpen(true)}>
                    Open sync logs
                  </Button>
                </div>
              </>
            ) : (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>Loading sync status…</span>
              </div>
            )}
          </div>

          <div className="settings-card">
            <h3>Sync logs</h3>
            <p>
              The most recent sync failure is kept in full. Logs are local-only and can be copied or cleared.
            </p>
            {renderSyncLogsPanel()}
            <div className="setting-row settings-recent-commit">
              <div className="setting-copy">
                <strong>Recent commit</strong>
                <span
                  className="settings-mono"
                  title={commitTime ? formatDateTime(commitTime) : undefined}
                >
                  {commitSummary}
                </span>
              </div>
              <button
                type="button"
                className="link-btn"
                disabled={!commitId}
                title={commitId ? "Open commit in browser or copy the commit id" : "No commit available"}
                onClick={() => void handleOpenCommit()}
              >
                {copied === "commit" ? "Commit copied" : "Open commit ↗"}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderIntegrationsTab = () => {
    const cliChip = cliStatusMeta(cli?.status);
    return (
      <div className="settings-group" data-settings-group="integrations">
        <div className="settings-cols">
          <div className="settings-card">
            <h3>GitMemo CLI</h3>
            <p>
              Required for /save and AI capture entry points. Minimum supported CLI version is{" "}
              {cli?.minRequiredVersion ?? "…"}.
            </p>
            {cliLoading && !cli ? (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>Loading CLI status…</span>
              </div>
            ) : cliError && !cli ? (
              <ErrorBanner
                message={`Couldn't load CLI status: ${cliError}`}
                onRetry={() => void loadCli()}
                disabled={cliLoading}
              />
            ) : cli ? (
              <>
                {cliError ? (
                  <ErrorBanner
                    message={`Couldn't refresh CLI status: ${cliError}`}
                    onRetry={() => void loadCli()}
                    disabled={cliLoading}
                  />
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Installed CLI</strong>
                    <span>{describeCli(cli)}</span>
                  </div>
                  <span className={cliChip.className}>{cliChip.label}</span>
                </div>
                <div className="setting-row setting-row--stack">
                  <div className="setting-copy">
                    <strong>Install command</strong>
                  </div>
                  <code className="settings-code">{CLI_INSTALL_COMMAND}</code>
                  <div className="settings-btn-row">
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={copied === "cli" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
                      onClick={() => {
                        void copyText(CLI_INSTALL_COMMAND, "cli").then((ok) => {
                          if (ok) showToast("Install command copied", { tone: "success" });
                        });
                      }}
                    >
                      {copied === "cli" ? "Copied" : "Copy install command"}
                    </Button>
                    <Button
                      variant="soft"
                      size="sm"
                      loading={cliLoading}
                      onClick={() => {
                        void refreshCli().then(() => showToast("CLI detection finished"));
                      }}
                    >
                      Detect CLI
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>Loading CLI status…</span>
              </div>
            )}
          </div>

          <div className="settings-card">
            <h3>Editor integrations</h3>
            <p>
              Injected rules, /save commands, and MCP registration; enable or refresh each editor integration.
            </p>
            {integrationsLoading && integrations.length === 0 ? (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>Loading integrations…</span>
              </div>
            ) : integrationsError && integrations.length === 0 ? (
              <ErrorBanner
                message={`Couldn't load integrations: ${integrationsError}`}
                onRetry={() => void refreshIntegrations()}
                disabled={integrationsLoading}
              />
            ) : (
              <>
                {integrationsError ? (
                  <ErrorBanner
                    message={`Couldn't refresh integrations: ${integrationsError}`}
                    onRetry={() => void refreshIntegrations()}
                    disabled={integrationsLoading}
                  />
                ) : null}
                {integrations.map((item) => {
                  const isCodex = item.id === "codex";
                  const isUpdating = updatingEditor === item.id;
                  const anyUpdating = updatingEditor !== null;
                  const rowDisabled = anyUpdating || integrationsLoading;
                  const supportsSkills = item.id === "claude" || item.id === "cursor";
                  return (
                    <div className="setting-row" key={item.id}>
                      <div className="setting-copy">
                        <strong>{item.label}</strong>
                        <span>{item.summary || (item.connected ? "Connected" : "Not connected")}</span>
                      </div>
                      <div className="settings-row-actions">
                        {supportsSkills ? (
                          <button
                            type="button"
                            className="link-btn"
                            disabled={rowDisabled}
                            onClick={() => void handleIntegrationUpdate(item, "connect", true)}
                          >
                            {isUpdating ? "Updating…" : "Update Skills"}
                          </button>
                        ) : null}
                        {isCodex ? <span className="chip chip-muted">Read-only</span> : null}
                        <button
                          type="button"
                          className="link-btn"
                          disabled={rowDisabled}
                          onClick={() => void handleDetectIntegrations()}
                        >
                          Detect
                        </button>
                        <Switch
                          label={
                            isCodex
                              ? "Codex capture is read-only (detected automatically)"
                              : `${item.connected ? "Disconnect" : "Connect"} ${item.label}`
                          }
                          checked={item.connected}
                          disabled={rowDisabled || isCodex}
                          onCheckedChange={(next) =>
                            void handleIntegrationUpdate(item, next ? "connect" : "disconnect")
                          }
                        />
                      </div>
                    </div>
                  );
                })}
                {!integrationsLoading && integrations.length === 0 ? (
                  <p className="settings-note settings-note--plain">No editor integrations reported.</p>
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Local dirs</strong>
                    <span>Browse Claude, Cursor, Codex and anonymous workspace files</span>
                  </div>
                  <Button variant="soft" size="sm" onClick={() => setPage("localfiles")}>
                    Open local files
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderShortcutsTab = () => {
    if (!settings) {
      return (
        <div className="settings-group" data-settings-group="shortcuts">
          {renderSettingsGate()}
        </div>
      );
    }
    return (
      <div className="settings-group" data-settings-group="shortcuts">
        <div className="settings-cols one">
          <div className="settings-card">
            <div className="settings-card-head">
              <h3>Keyboard shortcuts</h3>
              <Button
                variant="soft"
                size="sm"
                loading={resettingAll}
                disabled={settingsSaving}
                onClick={() => void handleResetAllShortcuts()}
              >
                Reset all
              </Button>
            </div>
            <p>
              Click a shortcut to record a new key combination. Esc cancels. Keys need a modifier
              (⌘/Ctrl/Alt/Shift) or an F-key; conflicts are rejected.
            </p>
            <div className="shortcut-list">
              {SHORTCUT_DEFS.map((def) => {
                const value = settings.shortcuts[def.key] || "";
                const recording = recordingShortcut === def.key;
                return (
                  <div className="shortcut-row" key={def.key} data-shortcut-row={def.key}>
                    <div className="sc-copy">
                      <strong>{def.label}</strong>
                      <span>{def.desc}</span>
                    </div>
                    <button
                      type="button"
                      className={cx("shortcut-key", recording && "recording")}
                      data-shortcut-key={def.key}
                      disabled={settingsSaving}
                      aria-label={`Record shortcut for ${def.label}`}
                      aria-pressed={recording}
                      title={
                        recording
                          ? "Press keys… (Esc cancels)"
                          : `${value || "Unset"} — click to record`
                      }
                      onClick={() => handleStartShortcutRecording(def.key)}
                    >
                      {recording ? "Press keys…" : formatShortcutDisplay(value, isMac)}
                    </button>
                    <button
                      type="button"
                      className="shortcut-reset"
                      data-shortcut-reset={def.key}
                      disabled={settingsSaving}
                      onClick={() => void handleResetShortcut(def)}
                    >
                      Reset
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="settings-note">
              Shortcut changes are saved immediately. Esc cancels recording, conflicts with another shortcut are
              rejected, and Reset restores the default key combination.
            </p>
          </div>
        </div>
      </div>
    );
  };

  const renderAboutTab = () => {
    const recommendedCli = cli?.latestVersion || cli?.minRequiredVersion || null;
    let updateHeading = "Check for updates";
    let updateBody = `Installed ${versionLabel}. Check for updates to compare with the current release.`;
    if (updateCheckLoading) {
      updateHeading = "Checking for updates…";
      updateBody = `Installed ${versionLabel}. Checking the current release metadata…`;
    } else if (updateCheckStatus === "error" && updateCheckError) {
      updateHeading = "Update check failed";
      updateBody = updateCheckError;
    } else if (updateCheck) {
      updateHeading = updateCheck.available
        ? "Update available"
        : updateCheck.message || "You're running the latest version";
      const checkedVersion = formatVersion(updateCheck.currentVersion || appMeta?.version);
      updateBody = updateCheck.available
        ? `${updateCheck.message || "A newer version is available."} · Current version ${checkedVersion}. Download it from GitHub releases.`
        : `Current version ${checkedVersion}.`;
    }
    return (
      <div className="settings-group" data-settings-group="about">
        <div className="settings-cols">
          <div className="settings-card">
            <h3>About GitMemo</h3>
            <p>
              GitMemo Desktop {versionLabel} · released 28 December 2026 · requires external CLI (optional)
              {recommendedCli ? ` · recommended CLI ${formatVersion(recommendedCli)}` : ""}.
            </p>
            {appMetaLoading && !appMeta ? (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>Loading application info…</span>
              </div>
            ) : appMetaError && !appMeta ? (
              <ErrorBanner
                message={`Couldn't load application info: ${appMetaError}`}
                onRetry={() => void loadAppMeta()}
                disabled={appMetaLoading}
              />
            ) : appMeta ? (
              <>
                {appMetaError ? (
                  <ErrorBanner
                    message={`Couldn't refresh application info: ${appMetaError}`}
                    onRetry={() => void loadAppMeta()}
                    disabled={appMetaLoading}
                  />
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Version</strong>
                    <span>
                      {versionLabel} ({platformLabel(appMeta.platform)})
                    </span>
                  </div>
                  <span className="chip chip-muted">Stable</span>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Release time</strong>
                    <span>{STATIC_RELEASE_LABEL} · static build metadata</span>
                  </div>
                  <span className="settings-inline-hint">Static</span>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Data directory</strong>
                    <span className="settings-mono" title={appMeta.dataDir || undefined}>
                      {appMeta.dataDir || "—"}
                    </span>
                  </div>
                  <Button
                    variant="soft"
                    size="sm"
                    disabled={!appMeta.dataDir}
                    leadingIcon={copied === "data" ? <CheckIcon className="ico" /> : undefined}
                    onClick={() => {
                      if (!appMeta.dataDir) return;
                      void copyText(appMeta.dataDir, "data").then((ok) => {
                        if (ok) showToast("Data directory copied", { tone: "success" });
                      });
                    }}
                  >
                    {copied === "data" ? "Copied" : "Copy path"}
                  </Button>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Library directory</strong>
                    <span className="settings-mono" title={appMeta.libraryDir || undefined}>
                      {appMeta.libraryDir || "—"}
                    </span>
                  </div>
                  <Button
                    variant="soft"
                    size="sm"
                    disabled={!appMeta.libraryDir}
                    leadingIcon={copied === "library" ? <CheckIcon className="ico" /> : undefined}
                    onClick={() => {
                      if (!appMeta.libraryDir) return;
                      void copyText(appMeta.libraryDir, "library").then((ok) => {
                        if (ok) showToast("Library directory copied", { tone: "success" });
                      });
                    }}
                  >
                    {copied === "library" ? "Copied" : "Copy path"}
                  </Button>
                </div>
                <div className="setting-row settings-actions-row">
                  <Button variant="soft" size="sm" onClick={() => setDetailsOpen(true)}>
                    View details
                  </Button>
                  <Button variant="soft" size="sm" onClick={() => setChangelogOpen(true)}>
                    Changelog
                  </Button>
                  <Button
                    variant="soft"
                    size="sm"
                    onClick={() => openExternalWithToast(FEEDBACK_URL, "GitHub issues")}
                  >
                    Send feedback
                  </Button>
                  <Button
                    variant="soft"
                    size="sm"
                    trailingIcon={<ExternalIcon className="ico" />}
                    onClick={() => openExternalWithToast(REPO_URL, "GitHub repository")}
                  >
                    GitHub repo
                  </Button>
                </div>
              </>
            ) : (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>Loading application info…</span>
              </div>
            )}
          </div>

          <div className="settings-card">
            <h3>Updates</h3>
            <p>
              Check the current version status; release notes and downloads are handled through GitHub releases.
            </p>
            <div className="update-box">
              <strong>{updateHeading}</strong>
              <p>{updateBody}</p>
              <div className="row">
                <Button
                  variant="primary"
                  size="sm"
                  loading={updateCheckLoading}
                  disabled={updateCheckLoading}
                  onClick={() => void handleCheckUpdates()}
                >
                  Check for updates
                </Button>
                <Button
                  variant="soft"
                  size="sm"
                  trailingIcon={<ExternalIcon className="ico" />}
                  onClick={() => openExternalWithToast(RELEASES_URL, "GitHub releases")}
                >
                  GitHub releases
                </Button>
              </div>
            </div>
            <div className="update-box">
              <strong>Diagnostics</strong>
              <p>Crash logs stay on this device. Sync logs are managed in the Sync section.</p>
              <div className="row">
                <Button variant="soft" size="sm" onClick={handleOpenCrashLogs}>
                  View crash logs
                </Button>
                <Button
                  variant="soft"
                  size="sm"
                  disabled={clearingCrashLogs}
                  onClick={() => setClearCrashConfirmOpen(true)}
                >
                  Clear crash logs
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderContent = () => {
    switch (activeTab) {
      case "general":
        return renderGeneralTab();
      case "clipboard":
        return renderClipboardTab();
      case "sync":
        return renderSyncTab();
      case "integrations":
        return renderIntegrationsTab();
      case "shortcuts":
        return renderShortcutsTab();
      case "about":
        return renderAboutTab();
      default:
        return null;
    }
  };

  const settingsTabs = SETTINGS_TABS.map((tab) => ({
    ...tab,
    count: tab.id === "shortcuts" ? SHORTCUT_DEFS.length : undefined,
  }));

  return (
    <section className="page active settings-page" aria-busy={refreshing || settingsSaving}>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <div className="eyebrow">SETTINGS · GENERAL, CAPTURE, SYNC &amp; RUNTIME</div>
        </div>
        <div className="page-head-actions">
          {settingsSaving ? (
            <span className="chip chip-muted" role="status">
              Saving…
            </span>
          ) : null}
          <span className="chip chip-muted" title="Application version">
            {versionLabel}
          </span>
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={refreshing}
            disabled={settingsSaving}
            onClick={() => void handleRefresh()}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="settings-shell">
        <nav className="settings-nav" aria-label="Settings sections">
          {settingsTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-settings-tab={tab.id}
              className={activeTab === tab.id ? "active" : undefined}
              aria-current={activeTab === tab.id ? "page" : undefined}
              onClick={() => handleTabChange(tab.id)}
            >
              {tab.label}
              {tab.count != null ? <small>{tab.count}</small> : null}
            </button>
          ))}
        </nav>

        <div className="settings-content">
          {settings && settingsError ? (
            <ErrorBanner
              message={`Last settings change failed: ${settingsError}`}
              onRetry={() => void loadSettings()}
              retryLabel="Reload settings"
              disabled={settingsSaving}
            />
          ) : null}
          {renderContent()}
        </div>
      </div>

      <ConfirmDialog
        open={autoCommitConfirmOpen}
        title="Sync pending clipboard images?"
        message={`${countLabel(pendingCount, "image")} ${
          pendingCount === 1 ? "is" : "are"
        } not synced yet. Commit and push ${pendingCount === 1 ? "it" : "them"} now?`}
        confirmLabel="Commit and push"
        loading={autoCommitBusy || settingsSaving}
        onConfirm={handleConfirmAutoCommit}
        onClose={() => {
          if (!autoCommitBusy) setAutoCommitConfirmOpen(false);
        }}
      />

      <ConfirmDialog
        open={vaultDisableOpen}
        title="Disable Vault mode?"
        message="Vault entries stay on disk, but the vault is hidden in the app until you enable it again."
        confirmLabel="Disable vault"
        destructive
        loading={settingsSaving}
        onConfirm={handleConfirmVaultDisable}
        onClose={() => {
          if (!settingsSaving) setVaultDisableOpen(false);
        }}
      />

      <ConfirmDialog
        open={clearSyncConfirmOpen}
        title="Clear sync logs?"
        message="Recorded sync failure reasons and remote output will be deleted. This cannot be undone."
        confirmLabel="Clear logs"
        destructive
        loading={clearingSyncLogs}
        onConfirm={handleConfirmClearSyncLogs}
        onClose={() => {
          if (!clearingSyncLogs) setClearSyncConfirmOpen(false);
        }}
      />

      <Dialog
        open={syncLogsModalOpen}
        onClose={() => setSyncLogsModalOpen(false)}
        title="Sync logs"
        size="md"
        footer={
          <Button variant="soft" size="sm" onClick={() => setSyncLogsModalOpen(false)}>
            Close
          </Button>
        }
      >
        <p className="settings-dialog-lead">
          The most recent sync failure is kept in full. Logs are local-only and can be copied or cleared.
        </p>
        {renderSyncLogsPanel()}
      </Dialog>

      <ConfirmDialog
        open={clearCrashConfirmOpen}
        title="Clear crash logs?"
        message="Local crash diagnostics will be removed. This cannot be undone."
        confirmLabel="Clear logs"
        destructive
        loading={clearingCrashLogs}
        onConfirm={handleConfirmClearCrashLogs}
        onClose={() => {
          if (!clearingCrashLogs) setClearCrashConfirmOpen(false);
        }}
      />

      <Dialog
        open={crashLogsModalOpen}
        onClose={() => setCrashLogsModalOpen(false)}
        title="Crash logs"
        size="md"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              leadingIcon={<RefreshIcon className="ico" />}
              loading={crashLogsLoading}
              onClick={() => void loadCrashLogs()}
            >
              Refresh
            </Button>
            <Button variant="soft" size="sm" onClick={() => setCrashLogsModalOpen(false)}>
              Close
            </Button>
          </>
        }
      >
        <p className="settings-dialog-lead">
          Crash logs stay on this device and are never synced.
          {crashLogs.length > 0 ? ` ${countLabel(crashLogs.length, "log")} available.` : ""}
        </p>
        <LogEntriesList
          entries={crashLogs}
          loading={crashLogsLoading}
          error={crashLogsError}
          onRetry={() => void loadCrashLogs()}
          loadingLabel="Loading crash logs…"
          emptyText="No crash logs"
          emptyHint="Crash diagnostics will appear here if the app encounters a problem."
        />
      </Dialog>

      <Dialog
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        title="Version details"
        size="sm"
        footer={
          <Button variant="soft" size="sm" onClick={() => setDetailsOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="settings-detail-list">
          <div className="settings-detail-row">
            <span>Application</span>
            <strong>{appMeta?.name || "GitMemo"}</strong>
          </div>
          <div className="settings-detail-row">
            <span>Version</span>
            <strong>{versionLabel}</strong>
          </div>
          <div className="settings-detail-row">
            <span>Platform</span>
            <strong>{platformLabel(appMeta?.platform)}</strong>
          </div>
          <div className="settings-detail-row">
            <span>Release date</span>
            <strong>{STATIC_RELEASE_LABEL} (static)</strong>
          </div>
          <div className="settings-detail-row">
            <span>Data directory</span>
            <code>{appMeta?.dataDir || "—"}</code>
          </div>
          <div className="settings-detail-row">
            <span>Library directory</span>
            <code>{appMeta?.libraryDir || "—"}</code>
          </div>
          <div className="settings-detail-row">
            <span>CLI</span>
            <strong>{cliDetails}</strong>
          </div>
        </div>
        <p className="settings-note">
          Use GitHub releases to review version history and release notes for each version.
        </p>
      </Dialog>

      <Dialog
        open={changelogOpen}
        onClose={() => setChangelogOpen(false)}
        title="Changelog"
        size="md"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              trailingIcon={<ExternalIcon className="ico" />}
              onClick={() => openExternalWithToast(RELEASES_URL, "GitHub releases")}
            >
              GitHub releases
            </Button>
            <Button variant="soft" size="sm" onClick={() => setChangelogOpen(false)}>
              Close
            </Button>
          </>
        }
      >
        <div className="log-entry">
          <strong>Release notes are published on GitHub</strong>
          <pre>
            Open GitHub releases to review version history and release notes for each GitMemo release.
          </pre>
        </div>
      </Dialog>
    </section>
  );
}
