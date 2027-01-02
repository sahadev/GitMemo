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
  useRuntime,
  useSettings,
  useTheme,
  useSettingsSection,
  useClipboardPrivacy,
  useLocale,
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
import ClipboardPrivacyDialog from "../components/ClipboardPrivacyDialog";
import "./settings.css";
import { t } from "../i18n";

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
const STATIC_RELEASE_LABEL = t("28 Dec 2026 · 09:40");

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: t("General") },
  { id: "clipboard", label: t("Clipboard") },
  { id: "sync", label: t("Sync") },
  { id: "integrations", label: t("Integrations") },
  { id: "shortcuts", label: t("Shortcuts") },
  { id: "about", label: t("About") },
];

const SHORTCUT_DEFS: { key: ShortcutKey; label: string; desc: string; defaultKey: string }[] = [
  {
    key: "globalSearch",
    label: t("Global search"),
    desc: t("System-wide shortcut that opens GitMemo search"),
    defaultKey: "CmdOrCtrl+Shift+G",
  },
  {
    key: "appSearch",
    label: t("App search"),
    desc: t("Focus the search field in the app"),
    defaultKey: "CmdOrCtrl+K",
  },
  {
    key: "quickNote",
    label: t("Quick note"),
    desc: t("Focus the Overview quick note"),
    defaultKey: "CmdOrCtrl+N",
  },
  {
    key: "findInDocument",
    label: t("Find in document"),
    desc: t("Open the in-document find bar"),
    defaultKey: "CmdOrCtrl+F",
  },
  {
    key: "editSelected",
    label: t("Edit selected"),
    desc: t("Edit the current object"),
    defaultKey: "CmdOrCtrl+E",
  },
  {
    key: "deleteSelected",
    label: t("Delete selected"),
    desc: t("Delete the current object"),
    defaultKey: "CmdOrCtrl+Delete",
  },
  {
    key: "refreshSelected",
    label: t("Refresh selected"),
    desc: t("Reload the current object from disk"),
    defaultKey: "CmdOrCtrl+R",
  },
  {
    key: "favoriteSelected",
    label: t("Favorite selected"),
    desc: t("Toggle favorite on the current object"),
    defaultKey: "CmdOrCtrl+Shift+S",
  },
  {
    key: "toggleSplitPreview",
    label: t("Toggle split preview"),
    desc: t("Toggle side-by-side Markdown preview"),
    defaultKey: "CmdOrCtrl+\\",
  },
  {
    key: "copySelected",
    label: t("Copy selected"),
    desc: t("Copy the current clip content"),
    defaultKey: "CmdOrCtrl+Shift+C",
  },
  {
    key: "moreActions",
    label: t("More actions"),
    desc: t("Open the detail More menu"),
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
  { value: 30, label: t("30 days") },
  { value: 90, label: t("90 days") },
  { value: 0, label: t("Never") },
];

const QUOTA_OPTIONS: { value: number; label: string }[] = [
  { value: 4, label: t("4 GB") },
  { value: 8, label: t("8 GB") },
  { value: 16, label: t("16 GB") },
];

const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: "system", label: t("System") },
  { value: "light", label: t("Light") },
  { value: "dark", label: t("Dark") },
];

const PROXY_MODE_OPTIONS: { value: ProxyMode; label: string }[] = [
  { value: "system", label: t("System") },
  { value: "none", label: t("Direct") },
  { value: "custom", label: t("Custom") },
];

const SENSITIVE_OPTIONS: { value: SensitiveClipboardAction; label: string }[] = [
  { value: "redact", label: t("Redact") },
  { value: "plaintext", label: t("Plaintext") },
];

const MODIFIER_KEYS = new Set(["Meta", "Control", "Alt", "Shift", "AltGraph", "CapsLock", "OS", "Fn"]);

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "string" && cause) return cause;
  return String(cause) || t("Unknown error");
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
  return t(count === 1 ? `{0} ${noun}` : `{0} ${pluralNoun ?? `${noun}s`}`, count);
}

function platformLabel(platform: string | null | undefined): string {
  if (!platform) return "—";
  switch (platform.toLowerCase()) {
    case "macos":
      return "macOS";
    case "windows":
      return t("Windows");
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
      return { label: t("Installed"), className: "chip chip-local" };
    case "update-available":
      return { label: t("Update available"), className: "chip chip-plan" };
    case "outdated":
      return { label: t("Too old"), className: "chip chip-coral" };
    case "not-installed":
      return { label: t("Not installed"), className: "chip chip-coral" };
    default:
      return { label: t("Unknown"), className: "chip chip-muted" };
  }
}

function describeCli(cli: CliInfo): string {
  const min = cli.minRequiredVersion || "—";
  const latest = cli.latestVersion ? t(" · latest {0}", cli.latestVersion) : "";
  if (cli.status === "not-installed" || !cli.installedVersion) {
    return t("Not installed · minimum {0}{1}", min, latest);
  }
  const installed = formatVersion(cli.installedVersion);
  if (cli.status === "outdated") return t("{0} · below minimum {1}{2}", installed, min, latest);
  if (cli.status === "update-available") return t("{0} · update available{1}", installed, latest);
  if (cli.status === "unknown") return t("{0} · status unknown · minimum {1}{2}", installed, min, latest);
  return t("{0} · minimum {1}{2}", installed, min, latest);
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
  if (!value) return t("Unset");
  const parsed = parseShortcut(value);
  if (!parsed) return value;
  const parts: string[] = [];
  if (parsed.cmdOrCtrl) parts.push(isMac ? "⌘" : "Ctrl");
  if (parsed.cmd) parts.push("⌘");
  if (parsed.ctrl) parts.push("Ctrl");
  if (parsed.alt) parts.push(isMac ? "⌥" : "Alt");
  if (parsed.shift) parts.push("⇧");
  const keyMap: Record<string, string> = {
    Delete: isMac ? "⌫" : t("Delete"),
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

/* -------------------------------------------------------------------------- */
/* Small presentational helpers                                               */
/* -------------------------------------------------------------------------- */

function ErrorBanner({
  message,
  onRetry,
  retryLabel = t("Retry"),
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
            {t("Cancel")}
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
    return <ErrorBanner message={t("Couldn't load logs: {0}", error)} onRetry={onRetry} disabled={loading} />;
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
        <ErrorBanner message={t("Couldn't refresh logs: {0}", error)} onRetry={onRetry} disabled={loading} />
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
        loadingLabel={t("Loading sync logs…")}
        emptyText={t("No sync logs yet.")}
      />
      <div className="settings-btn-row">
        <Button
          variant="soft"
          size="sm"
          leadingIcon={<RefreshIcon className="ico" />}
          loading={loading}
          onClick={onRefresh}
        >
          {t("Refresh")}
        </Button>
        <Button
          variant="soft"
          size="sm"
          leadingIcon={copied ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
          disabled={logs.length === 0}
          onClick={onCopyAll}
        >
          {copied ? t("Copied") : t("Copy all")}
        </Button>
        <Button variant="soft" size="sm" disabled={logs.length === 0 || clearing} onClick={onClear}>
          {t("Clear")}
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
    updateInstallStatus,
    updateInstallProgress,
    updateInstallError,
    installAppUpdate,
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
  const { locale, setLocale } = useLocale();
  const { setPage } = usePage();
  const { os, capabilities } = usePlatformFlags();
  const { showToast } = useToast();
  const { copied, copyText } = useTimedCopy<string>({ resetDelay: 1600 });

  const isMac = os === "macos";
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const { settingsSection, consumeSettingsSection } = useSettingsSection();
  const clipboardPrivacy = useClipboardPrivacy();
  const [clipboardPrivacyOpen, setClipboardPrivacyOpen] = useState(false);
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
    ? t("{0} · installed {1} · minimum {2}", cliStatusMeta(cli.status).label, cli.installedVersion ? formatVersion(cli.installedVersion) : t("none"), cli.minRequiredVersion || "—")
    : t("Not loaded");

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

  useEffect(() => {
    if (!settingsSection) return;
    setActiveTab(settingsSection);
    consumeSettingsSection();
  }, [settingsSection, consumeSettingsSection]);

  const { openExternalUrl } = useRuntime();

  const openExternalWithToast = (url: string, label: string) => {
    void openExternalUrl(url)
      .then(() => showToast(t("Opened {0} in your browser", label)))
      .catch((cause) => showToast(t("Could not open {0}: {1}", label, String(cause)), { tone: "error" }));
  };

  /* ------------------------------ General ------------------------------ */

  const handleThemeChange = (nextTheme: Theme) => {
    if (nextTheme === theme) return;
    setTheme(nextTheme);
    showToast(
      nextTheme === "dark"
        ? t("Dark appearance selected")
        : nextTheme === "light"
          ? t("Light appearance selected")
          : t("System theme selected · saved to this device"),
    );
  };

  const handleAutostartChange = (next: boolean) => {
    if (!settings || settingsSaving) return;
    void savePatch({ autostart: next }, next ? t("Launch at login enabled") : t("Launch at login disabled"));
  };

  const handleControlCopyPasteChange = (next: boolean) => {
    if (!settings || settingsSaving) return;
    void savePatch(
      { controlCopyPaste: next },
      next ? t("Control copy/paste bridge enabled") : t("Control copy/paste bridge disabled"),
    );
  };

  const handleProxyModeChange = (nextMode: ProxyMode) => {
    if (!settings || settingsSaving || nextMode === settings.proxyMode) return;
    setProxyStatus(null);
    if (nextMode !== "custom") setProxyDraft(settings.proxyUrl);
    void savePatch(
      { proxyMode: nextMode },
      nextMode === "system"
        ? t("Proxy mode set to System")
        : nextMode === "none"
          ? t("Proxy mode set to Direct")
          : t("Custom proxy mode · enter a URL and validate"),
    );
  };

  const handleProxyValidate = async () => {
    if (!settings || settingsSaving) return;
    const value = proxyDraft.trim();
    if (!validateProxyUrl(value)) {
      const text = t("Invalid proxy URL · expected http(s):// or socks4/5:// with a host");
      setProxyStatus({ tone: "error", text });
      showToast(t("Invalid proxy URL"), { tone: "error" });
      return;
    }
    setProxyStatus(null);
    const result = await savePatch({ proxyMode: "custom", proxyUrl: value });
    if (result.ok) {
      setProxyStatus({ tone: "success", text: t("Valid · proxy saved") });
      showToast(t("Proxy URL validated & saved"), { tone: "success" });
    } else {
      setProxyStatus({ tone: "error", text: result.error ?? t("Could not save proxy URL") });
    }
  };

  const handleSaveImportLimit = async () => {
    if (!settings || settingsSaving) return;
    const raw = importDraft.trim();
    const parsed = Number(raw);
    if (!raw || !Number.isFinite(parsed)) {
      const text = t("Enter a number between {0} and {1} KB", IMPORT_LIMIT_MIN_KB, IMPORT_LIMIT_MAX_KB);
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
          ? t("Import file size limit clamped to {0} KB and saved", clamped)
          : t("Import file size limit saved · {0} KB", clamped),
        { tone: "success" },
      );
    } else {
      setImportError(result.error ?? t("Could not save import file size limit"));
    }
  };

  /* ----------------------------- Clipboard ----------------------------- */

  const handleClipboardAutostartChange = async (next: boolean, skipConsent = false) => {
    if (!settings || clipboardToggleBusy) return;
    if (next && !skipConsent && !clipboardPrivacy.isConfirmed) {
      setClipboardPrivacyOpen(true);
      return;
    }
    setClipboardToggleBusy(true);
    try {
      if (next) {
        await startClipboardWatch();
        showToast(t("Clipboard capture started"), { tone: "success" });
      } else {
        await stopClipboardWatch();
        showToast(t("Clipboard capture stopped"), { tone: "success" });
      }
    } catch (cause) {
      showToast(
        t("Could not {0} clipboard capture: {1}", next ? "start" : "stop", errorMessage(cause)),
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
      next ? t("Clipboard auto-refresh enabled") : t("Clipboard auto-refresh disabled"),
    );
  };

  const handleRetentionChange = (raw: string) => {
    if (!settings || settingsSaving) return;
    const next = Number(raw);
    if (!Number.isFinite(next) || next === settings.textClipRetentionDays) return;
    const label = RETENTION_OPTIONS.find((option) => option.value === next)?.label ?? t("{0} days", next);
    void savePatch({ textClipRetentionDays: next }, t("Text clip auto-expiry set to {0}", label));
  };

  const handleQuotaChange = (raw: string) => {
    if (!settings || settingsSaving) return;
    const next = Number(raw);
    if (!Number.isFinite(next) || next === settings.clipsQuotaGb) return;
    void savePatch({ clipsQuotaGb: next }, t("Clips storage quota set to {0} GB", next));
  };

  const handleAutoCommitToggle = (next: boolean) => {
    if (!settings || settingsSaving || autoCommitBusy) return;
    if (next && pendingCount > 0) {
      setAutoCommitConfirmOpen(true);
      return;
    }
    void savePatch(
      { commitClipboardImages: next },
      next ? t("Auto-commit clipboard images enabled · nothing pending") : t("Auto-commit clipboard images disabled"),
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
              ? t("Synced {0} · {1}", countLabel(pending, "image"), syncResult.message || t("committed to Git"))
              : t("Auto-commit clipboard images enabled"),
            { tone: "success" },
          );
        } else {
          showToast(t("Auto-commit enabled · pending image sync failed: {0}", syncResult.message), {
            tone: "error",
            duration: 4800,
          });
        }
      } catch (cause) {
        showToast(t("Auto-commit enabled · could not sync pending images: {0}", errorMessage(cause)), {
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
        ? t("Sensitive clipboard set to Redact by default")
        : "Sensitive clipboard set to Plaintext (raw content stored)",
    );
  };

  const handleVaultToggle = (next: boolean) => {
    if (!settings || settingsSaving) return;
    if (!next) {
      setVaultDisableOpen(true);
      return;
    }
    void savePatch({ vaultEnabled: true }, t("Vault mode enabled · finish setup in Vault"));
  };

  const handleConfirmVaultDisable = async () => {
    if (settingsSaving) return;
    const result = await savePatch({ vaultEnabled: false }, t("Vault mode disabled"));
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
      showToast(saved ? t("Remote repository saved · {0}", saved) : t("Remote repository cleared"), {
        tone: "success",
        duration: 3200,
      });
      setRemoteEditOpen(false);
    } catch (cause) {
      const text = errorMessage(cause);
      setRemoteError(text);
      showToast(t("Could not save remote: {0}", text), { tone: "error", duration: 4800 });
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
      const text = t("Branch name is required");
      setBranchError(text);
      showToast(text, { tone: "error" });
      return;
    }
    setBranchError(null);
    setSavingBranch(true);
    try {
      const result = await setBranch(value);
      showToast(t("Sync branch set to {0}", result.branch || value), { tone: "success" });
      setBranchEditOpen(false);
    } catch (cause) {
      const text = errorMessage(cause);
      setBranchError(text);
      showToast(t("Could not change branch: {0}", text), { tone: "error", duration: 4800 });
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
        if (ok) showToast(t("SSH public key copied"), { tone: "success" });
        else showToast(t("Could not copy SSH public key to the clipboard"), { tone: "error" });
        setCopyingSshKey(false);
      });
    } else {
      showToast(t("SSH public key unavailable: {0}", sshPublicKeyError || t("No SSH public key found")), {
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
        if (ok) showToast(t("SSH public key copied"), { tone: "success" });
        else showToast(t("Could not copy SSH public key to the clipboard"), { tone: "error" });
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
      showToast(message || t("Remote reachable"), { tone: "success" });
    } catch (cause) {
      showToast(t("Remote test failed: {0}", errorMessage(cause)), { tone: "error", duration: 4800 });
    } finally {
      setTestingRemote(false);
    }
  };

  const handleSyncNow = async () => {
    if (syncing) return;
    try {
      const result = await syncNow();
      showToast(result.message || (result.ok ? t("Synced") : t("Sync failed")), {
        tone: result.ok ? "success" : "error",
        duration: result.ok ? 3000 : 5000,
      });
    } catch (cause) {
      showToast(t("Sync failed: {0}", errorMessage(cause)), { tone: "error", duration: 5000 });
    }
  };

  const handleCopySyncLogs = async () => {
    if (syncLogs.length === 0) return;
    const text = syncLogs
      .map((entry) => `=== ${entry.name} (${entry.modifiedAt}) ===\n${entry.content.trim()}`)
      .join("\n\n");
    const ok = await copyText(text, "logs");
    if (ok) showToast(t("Sync logs copied"), { tone: "success" });
  };

  const handleConfirmClearSyncLogs = async () => {
    if (clearingSyncLogs) return;
    setClearingSyncLogs(true);
    try {
      await clearSyncLogs();
      showToast(t("Sync logs cleared"), { tone: "success" });
      setClearSyncConfirmOpen(false);
    } catch (cause) {
      showToast(t("Could not clear sync logs: {0}", errorMessage(cause)), { tone: "error", duration: 4800 });
    } finally {
      setClearingSyncLogs(false);
    }
  };

  const handleOpenCommit = async () => {
    if (!gitStatus || !gitStatus.lastCommitId) {
      showToast(t("No commit to open yet"), { tone: "error" });
      return;
    }
    const url = commitWebUrl(gitStatus.remote, gitStatus.lastCommitId);
    if (url) {
      void openExternalUrl(url)
        .then(() => showToast(t("Opened commit in your browser")))
        .catch((cause) => showToast(t("Could not open commit: {0}", String(cause)), { tone: "error" }));
      return;
    }
    const ok = await copyText(gitStatus.lastCommitId, "commit");
    if (ok) {
      showToast(t("Commit {0} copied · no web URL for this remote", gitStatus.lastCommitId), { tone: "success" });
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
          result.connected ? t("{0} skills updated", item.label) : t("{0} update finished · not detected", item.label),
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
      showToast(t("Could not update {0}: {1}", item.label, errorMessage(cause)), {
        tone: "error",
        duration: 4500,
      });
    }
  };

  const handleDetectIntegrations = async () => {
    if (integrationsLoading || updatingEditor) return;
    await refreshIntegrations();
    showToast(t("Integration detection finished"));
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
        showToast(t("Recording cancelled"));
        return;
      }
      if (event.key === "+") {
        showToast(t("The + key can't be recorded — use another key"), { tone: "error" });
        return;
      }
      const normalized = shortcutFromEvent(event);
      if (!normalized) {
        showToast(t("Use a modifier (Cmd/Ctrl/Alt/Shift) or an F-key"));
        return;
      }
      const conflict = SHORTCUT_DEFS.find(
        (entry) =>
          entry.key !== shortcutKey && sameShortcut(settings.shortcuts[entry.key], normalized),
      );
      if (conflict) {
        showToast(t("Conflict with \"{0}\"", conflict.label), { tone: "error" });
        return;
      }
      if (settingsSaving) {
        showToast(t("Settings are still saving — try again in a moment"), { tone: "error" });
        return;
      }
      setRecordingShortcut(null);
      void savePatch(
        { shortcuts: shortcutPatch(shortcutKey, normalized) },
        t("{0} set to {1}", def.label, normalized),
      );
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [recordingShortcut, activeTab, settings, settingsSaving, savePatch, showToast]);

  const handleStartShortcutRecording = (key: ShortcutKey) => {
    if (settingsSaving) return;
    if (recordingShortcut === key) {
      setRecordingShortcut(null);
      showToast(t("Recording cancelled"));
      return;
    }
    setRecordingShortcut(key);
  };

  const handleResetShortcut = async (def: (typeof SHORTCUT_DEFS)[number]) => {
    if (!settings || settingsSaving) return;
    if (recordingShortcut) setRecordingShortcut(null);
    if (settings.shortcuts[def.key] === def.defaultKey) {
      showToast(t("{0} is already at its default", def.label));
      return;
    }
    await savePatch(
      { shortcuts: shortcutPatch(def.key, def.defaultKey) },
      t("{0} reset to default", def.label),
    );
  };

  const handleResetAllShortcuts = async () => {
    if (!settings || settingsSaving) return;
    if (recordingShortcut) setRecordingShortcut(null);
    setResettingAll(true);
    try {
      await savePatch({ shortcuts: DEFAULT_SHORTCUTS }, t("All shortcuts reset to defaults"));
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
        result.message || (result.available ? t("Update available") : t("You're running the latest version")),
        { tone: result.available ? "default" : "success", duration: 3200 },
      );
    } catch (cause) {
      showToast(t("Update check failed: {0}", errorMessage(cause)), { tone: "error", duration: 4800 });
    }
  };

  const handleInstallUpdate = async () => {
    if (updateInstallStatus === "installing") return;
    try {
      await installAppUpdate();
    } catch (cause) {
      showToast(t("Could not install update: {0}", errorMessage(cause)), { tone: "error", duration: 5200 });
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
      showToast(t("Crash logs cleared"), { tone: "success" });
      setClearCrashConfirmOpen(false);
    } catch (cause) {
      showToast(t("Could not clear crash logs: {0}", errorMessage(cause)), { tone: "error", duration: 4800 });
    } finally {
      setClearingCrashLogs(false);
    }
  };

  /* ----------------------------- Renderers ----------------------------- */

  const renderSettingsGate = () => {
    if (settingsPending) return <LoadingCard label={t("Loading settings…")} />;
    return (
      <ErrorBanner
        message={t("Couldn't load settings: {0}", settingsError ?? t("Unknown error"))}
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
        ? t("Following the system proxy")
        : settings.proxyMode === "none"
          ? t("Direct connection · no proxy")
          : t("Custom proxy URL below");
    const proxyModeTitle = capabilities.supportsSystemProxy
      ? undefined
      : "The System option is only available on macOS; other platforms use Direct or Custom.";
    return (
      <div className="settings-group" data-settings-group="general">
        <div className="settings-cols">
          <div className="settings-card">
            <h3>{t("General")}</h3>
            <p>{t("Appearance, language, launch behavior, and the entry point to image cleanup.")}</p>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Appearance")}</strong>
                <span>
                  {theme === "dark"
                    ? t("Dark theme selected · saved to this device")
                    : theme === "light"
                      ? t("Light theme · saved to this device")
                      : t("Follows macOS / Windows appearance automatically")}
                </span>
              </div>
              <SegmentedControl
                ariaLabel={t("Appearance")}
                options={THEME_OPTIONS}
                value={theme}
                onChange={handleThemeChange}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Language")}</strong>
                <span>{t("Desktop interface language · English / 简体中文")}</span>
              </div>
              <SegmentedControl
                ariaLabel={t("Language")}
                options={[
                  { value: "en", label: "English" },
                  { value: "zh", label: "中文" },
                ]}
                value={locale}
                onChange={(next) => {
                  const nextLocale = next === "zh" ? "zh" : "en";
                  if (nextLocale === locale) return;
                  setLocale(nextLocale);
                  window.location.reload();
                }}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Launch at login")}</strong>
                <span>{t("Restores clipboard and file watching on launch")}</span>
              </div>
              <Switch
                label={t("Launch at login")}
                checked={settings.autostart}
                disabled={settingsSaving}
                onCheckedChange={handleAutostartChange}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Mobile extra top safe area")}</strong>
                <span>{t("Mobile only · fixes abnormal top inset on Android devices · not applicable to desktop")}</span>
              </div>
              <Switch
                label={t("Mobile extra top safe area (mobile only)")}
                checked={false}
                disabled
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Large file cleanup")}</strong>
                <span>{t("Review and delete large clipboard images; deletions can be undone")}</span>
              </div>
              <Button
                variant="soft"
                size="sm"
                onClick={() => {
                  setPage("clips");
                  showToast(t("Opened Clips · use Image Cleanup in the page header"));
                }}
              >
                {t("Open cleanup")}
              </Button>
            </div>
          </div>

          <div className="settings-card">
            <h3>{t("Network proxy")}</h3>
            <p>
              {t("Applied to update checks and downloads. The System option is available on macOS; other platforms use Direct or Custom.")}
            </p>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Proxy mode")}</strong>
                <span title={proxyModeTitle}>{proxyDescription}</span>
              </div>
              <SegmentedControl
                ariaLabel={t("Proxy mode")}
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
                  aria-label={t("Custom proxy URL")}
                  disabled={settingsSaving}
                />
                <div className="settings-inline" style={{ marginTop: 8 }}>
                  <Button
                    variant="soft"
                    size="sm"
                    disabled={settingsSaving}
                    onClick={() => void handleProxyValidate()}
                  >
                    {t("Validate &amp; save")}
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
                <strong>{t("Control copy/paste bridge")}</strong>
                <span>
                  {t("macOS only · maps Ctrl+C / Ctrl+V to Cmd+C / Cmd+V inside the app")}
                  {!capabilities.supportsControlCopyPaste ? t("· not available on this platform") : ""}
                </span>
              </div>
              <Switch
                label={t("Control copy/paste bridge")}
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
        ? t(" · {0} waiting to sync", countLabel(pendingCount, "image"))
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
            <h3>{t("Clipboard capture")}</h3>
            <p>
              {t("Capture starts watching automatically when enabled here or from the tray. Short text under 20 characters is ignored; common keys and tokens are auto-filtered.")}
            </p>
            {clipboardErrorText ? (
              <ErrorBanner
                message={t("Clipboard watcher error: {0}", clipboardErrorText)}
                onRetry={() => void loadClipboardStatus()}
                disabled={clipboardLoading || clipboardToggleBusy}
              />
            ) : null}
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Clipboard auto-start")}</strong>
                <span>{t("Start or stop clipboard capture now, and auto-start watching on launch when on")}</span>
              </div>
              <Switch
                label={t("Clipboard auto-start")}
                checked={clipboardChecked}
                disabled={settingsSaving || clipboardToggleBusy}
                onCheckedChange={(next) => void handleClipboardAutostartChange(next)}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Clipboard auto-refresh")}</strong>
                <span>{t("Off keeps saving records but the Clips list stops updating automatically")}</span>
              </div>
              <Switch
                label={t("Clipboard auto-refresh")}
                checked={settings.clipboardAutoRefresh}
                disabled={settingsSaving}
                onCheckedChange={handleClipboardAutoRefreshChange}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Auto-commit clipboard images")}</strong>
                <span>
                  {t("When on, unsynced images are committed and pushed immediately")}
                  {pendingHint}
                </span>
              </div>
              <Switch
                label={t("Auto-commit clipboard images")}
                checked={settings.commitClipboardImages}
                disabled={settingsSaving || autoCommitBusy}
                onCheckedChange={handleAutoCommitToggle}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Import file size limit")}</strong>
                <span>{t("Range 500 KB – 20 MB · larger single files are rejected")}</span>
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
                    aria-label={t("Import file size limit in KB")}
                    disabled={settingsSaving}
                  />
                </div>
                <span className="settings-inline-unit">{t("KB")}</span>
                <Button
                  variant="soft"
                  size="sm"
                  disabled={settingsSaving}
                  onClick={() => void handleSaveImportLimit()}
                >
                  {t("Save")}
                </Button>
              </div>
            </div>
          </div>

          <div className="settings-card">
            <h3>{t("Privacy &amp; retention")}</h3>
            <p>
              {t("Sensitive content is redacted by default. Vault stays off until you enable it and is never indexed or synced.")}
            </p>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Sensitive clipboard")}</strong>
                <span>{t("Redact replaces detected secrets with *** before saving")}</span>
              </div>
              <SegmentedControl
                ariaLabel={t("Sensitive clipboard action")}
                options={SENSITIVE_OPTIONS}
                value={settings.sensitiveClipboardAction}
                onChange={handleSensitiveChange}
                disabled={settingsSaving}
              />
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Vault mode")}</strong>
                <span>{t("Local encrypted store for raw sensitive items")}</span>
              </div>
              <div className="settings-row-actions">
                <Switch
                  label={t("Vault mode")}
                  checked={settings.vaultEnabled}
                  disabled={settingsSaving}
                  onCheckedChange={handleVaultToggle}
                />
                <Button variant="soft" size="sm" onClick={() => setPage("vault")}>
                  {t("Open Vault")}
                </Button>
              </div>
            </div>
            <div className="setting-row">
              <div className="setting-copy">
                <strong>{t("Text clip auto-expiry")}</strong>
                <span>{t("Unstarred text clips are removed after the selected period")}</span>
              </div>
              <div className="settings-policy">
                <select
                  className="setting-select"
                  value={String(settings.textClipRetentionDays)}
                  disabled={settingsSaving}
                  aria-label={t("Text clip auto-expiry")}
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
                <strong>{t("Clips storage quota")}</strong>
                <span>{t("When full, the oldest automatic records are cleaned up first")}</span>
              </div>
              <div className="settings-policy">
                <select
                  className="setting-select"
                  value={String(settings.clipsQuotaGb)}
                  disabled={settingsSaving}
                  aria-label={t("Clips storage quota")}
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
                <strong>{t("Import file size limit")}</strong>
                <span>{t("Current value mirrors the capture card")}</span>
              </div>
              <span className="chip chip-muted" title={`${settings.importFileSizeLimitKb} KB`}>
                {importLimitChip}
              </span>
            </div>
            <p className="settings-note">
              {t("Retention and storage quota changes are saved immediately and apply to the next cleanup run.")}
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
        ? `${commitId} · ${commitMsg || t("No message")}${commitTime ? ` · ${formatDateTime(commitTime)}` : ""}`
        : t("No commits yet")
      : gitLoading || !gitStatus
        ? t("Loading commit…")
        : t("Commit info unavailable");

    let unpushedSummary = t("Sync status unavailable");
    if (gitStatus) {
      const parts = [
        countLabel(gitStatus.unpushed, t("unpushed commit")),
        countLabel(gitStatus.dirtyFiles, t("dirty file")),
      ];
      if (gitStatus.behind > 0) parts.push(t("{0} behind", gitStatus.behind));
      let lastSyncText = t("Last sync: not run this session");
      if (syncing) lastSyncText = "Syncing now…";
      else if (syncState === "success") lastSyncText = t("Last sync: {0}", lastSyncResult?.message || syncMessage || "succeeded");
      else if (syncState === "failed") lastSyncText = "Last sync failed · see sync logs";
      else if (gitStatus.checkedAt) {
        lastSyncText = t("Last sync: not run this session · status checked {0}", formatDateTime(gitStatus.checkedAt));
      }
      unpushedSummary = `${parts.join(" · ")} · ${lastSyncText}`;
    }

    return (
      <div className="settings-group" data-settings-group="sync">
        <div className="settings-cols">
          <div className="settings-card">
            <h3>{t("Git sync")}</h3>
            <p>
              {t("Git only. Local-first: writes are committed and pushed automatically; the remote is pulled at launch. Keep-both conflict strategy — no overwrite, no force push.")}
            </p>
            {gitLoading && !gitStatus ? (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>{t("Loading sync status…")}</span>
              </div>
            ) : gitError && !gitStatus ? (
              <ErrorBanner
                message={t("Couldn't load sync status: {0}", gitError)}
                onRetry={() => void refreshGitStatus()}
                disabled={gitLoading}
              />
            ) : gitStatus ? (
              <>
                {gitError ? (
                  <ErrorBanner
                    message={t("Couldn't refresh sync status: {0}", gitError)}
                    onRetry={() => void refreshGitStatus()}
                    disabled={gitLoading}
                  />
                ) : null}
                {!gitStatus.initialized ? (
                  <ErrorBanner message={t("Library folder not found — sync controls are unavailable until the library is initialized.")} />
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Remote repository")}</strong>
                    <span className="settings-mono" title={gitStatus.remote || undefined}>
                      {gitStatus.remote || t("Not configured")}
                    </span>
                  </div>
                  <div className="settings-row-actions">
                    <Button
                      variant="soft"
                      size="sm"
                      disabled={savingRemote}
                      onClick={handleStartRemoteEdit}
                    >
                      {remoteEditOpen ? t("Close") : t("Edit")}
                    </Button>
                    <Button
                      variant="soft"
                      size="sm"
                      loading={testingRemote}
                      onClick={() => void handleTestRemote()}
                    >
                      {t("Test Sync")}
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
                      placeholder={t("HTTPS or SSH Git URL")}
                      aria-label={t("Remote repository URL")}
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
                        {t("Save")}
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
                        {t("Cancel")}
                      </Button>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => openExternalWithToast(NEW_REPO_URL, t("GitHub new repository page"))}
                      >
                        {t("Create GitHub repo ↗")}
                      </button>
                      <button
                        type="button"
                        className="link-btn"
                        disabled={copyingSshKey || sshPublicKeyLoading}
                        onClick={handleCopySshKey}
                      >
                        {copyingSshKey || sshPublicKeyLoading ? t("Loading SSH key…") : t("Copy SSH key")}
                      </button>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => openExternalWithToast(TOKEN_URL, t("GitHub token settings"))}
                      >
                        {t("Create access token ↗")}
                      </button>
                    </div>
                    <p className="settings-note settings-note--plain">
                      {t("Mobile onboarding requires an HTTPS remote plus an access token. Desktop can use SSH keys or OAuth. Leave the remote empty to disconnect sync, or enter a remote URL and save.")}
                    </p>
                  </div>
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Branch")}</strong>
                    <span>
                      {gitStatus.branch ? t("Tracking origin/{0}", gitStatus.branch) : t("No branch configured")}
                    </span>
                  </div>
                  <Button
                    variant="soft"
                    size="sm"
                    disabled={savingBranch}
                    onClick={handleStartBranchEdit}
                  >
                    {branchEditOpen ? t("Close") : gitStatus.branch || t("Not set")}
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
                      aria-label={t("Sync branch name")}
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
                        {t("Save")}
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
                        {t("Cancel")}
                      </Button>
                    </div>
                  </div>
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Data directory")}</strong>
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
                        if (ok) showToast(t("Data directory path copied"), { tone: "success" });
                      });
                    }}
                  >
                    {copied === "dir" ? t("Copied") : t("Copy path")}
                  </Button>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Unpushed changes")}</strong>
                    <span title={syncState === "failed" && syncMessage ? syncMessage : undefined}>
                      {unpushedSummary}
                    </span>
                  </div>
                  <Button
                    variant="soft"
                    size="sm"
                    loading={syncing}
                    disabled={!gitStatus.initialized}
                    title={!gitStatus.initialized ? t("Library folder not found") : t("Commit and push library changes")}
                    onClick={() => void handleSyncNow()}
                  >
                    {t("Sync now")}
                  </Button>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Sync logs")}</strong>
                    <span>{t("Inspect the latest remote output, copy details, or clear logs")}</span>
                  </div>
                  <Button variant="soft" size="sm" onClick={() => setSyncLogsModalOpen(true)}>
                    {t("Open sync logs")}
                  </Button>
                </div>
              </>
            ) : (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>{t("Loading sync status…")}</span>
              </div>
            )}
          </div>

          <div className="settings-card">
            <h3>{t("Sync logs")}</h3>
            <p>
              {t("The most recent sync failure is kept in full. Logs are local-only and can be copied or cleared.")}
            </p>
            {renderSyncLogsPanel()}
            <div className="setting-row settings-recent-commit">
              <div className="setting-copy">
                <strong>{t("Recent commit")}</strong>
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
                title={commitId ? t("Open commit in browser or copy the commit id") : t("No commit available")}
                onClick={() => void handleOpenCommit()}
              >
                {copied === "commit" ? t("Commit copied") : t("Open commit ↗")}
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
              {t("Required for /save and AI capture entry points. Minimum supported CLI version is")}{" "}
              {cli?.minRequiredVersion ?? "…"}.
            </p>
            {cliLoading && !cli ? (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>{t("Loading CLI status…")}</span>
              </div>
            ) : cliError && !cli ? (
              <ErrorBanner
                message={t("Couldn't load CLI status: {0}", cliError)}
                onRetry={() => void loadCli()}
                disabled={cliLoading}
              />
            ) : cli ? (
              <>
                {cliError ? (
                  <ErrorBanner
                    message={t("Couldn't refresh CLI status: {0}", cliError)}
                    onRetry={() => void loadCli()}
                    disabled={cliLoading}
                  />
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Installed CLI")}</strong>
                    <span>{describeCli(cli)}</span>
                  </div>
                  <span className={cliChip.className}>{cliChip.label}</span>
                </div>
                <div className="setting-row setting-row--stack">
                  <div className="setting-copy">
                    <strong>{t("Install command")}</strong>
                  </div>
                  <code className="settings-code">{CLI_INSTALL_COMMAND}</code>
                  <div className="settings-btn-row">
                    <Button
                      variant="soft"
                      size="sm"
                      leadingIcon={copied === "cli" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
                      onClick={() => {
                        void copyText(CLI_INSTALL_COMMAND, "cli").then((ok) => {
                          if (ok) showToast(t("Install command copied"), { tone: "success" });
                        });
                      }}
                    >
                      {copied === "cli" ? t("Copied") : t("Copy install command")}
                    </Button>
                    <Button
                      variant="soft"
                      size="sm"
                      loading={cliLoading}
                      onClick={() => {
                        void refreshCli().then(() => showToast(t("CLI detection finished")));
                      }}
                    >
                      {t("Detect CLI")}
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>{t("Loading CLI status…")}</span>
              </div>
            )}
          </div>

          <div className="settings-card">
            <h3>{t("Editor integrations")}</h3>
            <p>
              {t("Injected rules, /save commands, and MCP registration; enable or refresh each editor integration.")}
            </p>
            {integrationsLoading && integrations.length === 0 ? (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>{t("Loading integrations…")}</span>
              </div>
            ) : integrationsError && integrations.length === 0 ? (
              <ErrorBanner
                message={t("Couldn't load integrations: {0}", integrationsError)}
                onRetry={() => void refreshIntegrations()}
                disabled={integrationsLoading}
              />
            ) : (
              <>
                {integrationsError ? (
                  <ErrorBanner
                    message={t("Couldn't refresh integrations: {0}", integrationsError)}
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
                        <span>{item.summary ? t(item.summary) : item.connected ? t("Connected") : t("Not connected")}</span>
                      </div>
                      <div className="settings-row-actions">
                        {supportsSkills ? (
                          <button
                            type="button"
                            className="link-btn"
                            disabled={rowDisabled}
                            onClick={() => void handleIntegrationUpdate(item, "connect", true)}
                          >
                            {isUpdating ? t("Updating…") : t("Update Skills")}
                          </button>
                        ) : null}
                        {isCodex ? <span className="chip chip-muted">{t("Read-only")}</span> : null}
                        <button
                          type="button"
                          className="link-btn"
                          disabled={rowDisabled}
                          onClick={() => void handleDetectIntegrations()}
                        >
                          {t("Detect")}
                        </button>
                        <Switch
                          label={
                            isCodex
                              ? t("Codex capture is read-only (detected automatically)")
                              : `${item.connected ? t("Disconnect") : t("Connect")} ${item.label}`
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
                  <p className="settings-note settings-note--plain">{t("No editor integrations reported.")}</p>
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Local dirs")}</strong>
                    <span>{t("Browse Claude, Cursor, Codex and anonymous workspace files")}</span>
                  </div>
                  <Button variant="soft" size="sm" onClick={() => setPage("localfiles")}>
                    {t("Open local files")}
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
              <h3>{t("Keyboard shortcuts")}</h3>
              <Button
                variant="soft"
                size="sm"
                loading={resettingAll}
                disabled={settingsSaving}
                onClick={() => void handleResetAllShortcuts()}
              >
                {t("Reset all")}
              </Button>
            </div>
            <p>
              {t("Click a shortcut to record a new key combination. Esc cancels. Keys need a modifier (⌘/Ctrl/Alt/Shift) or an F-key; conflicts are rejected.")}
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
                      aria-label={t("Record shortcut for {0}", def.label)}
                      aria-pressed={recording}
                      title={
                        recording
                          ? t("Press keys… (Esc cancels)")
                          : t("{0} — click to record", value || t("Unset"))
                      }
                      onClick={() => handleStartShortcutRecording(def.key)}
                    >
                      {recording ? t("Press keys…") : formatShortcutDisplay(value, isMac)}
                    </button>
                    <button
                      type="button"
                      className="shortcut-reset"
                      data-shortcut-reset={def.key}
                      disabled={settingsSaving}
                      onClick={() => void handleResetShortcut(def)}
                    >
                      {t("Reset")}
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="settings-note">
              {t("Shortcut changes are saved immediately. Esc cancels recording, conflicts with another shortcut are rejected, and Reset restores the default key combination.")}
            </p>
          </div>
        </div>
      </div>
    );
  };

  const renderAboutTab = () => {
    const recommendedCli = cli?.latestVersion || cli?.minRequiredVersion || null;
    let updateHeading = t("Check for updates");
    let updateBody = t("Installed {0}. Check for updates to compare with the current release.", versionLabel);
    if (updateCheckLoading) {
      updateHeading = "Checking for updates…";
      updateBody = t("Installed {0}. Checking the current release metadata…", versionLabel);
    } else if (updateCheckStatus === "error" && updateCheckError) {
      updateHeading = "Update check failed";
      updateBody = updateCheckError;
    } else if (updateCheck) {
      updateHeading = updateCheck.available
        ? t("Update available")
        : updateCheck.message || t("You're running the latest version");
      const checkedVersion = formatVersion(updateCheck.currentVersion || appMeta?.version);
      updateBody = updateCheck.available
        ? t("{0} · Current version {1}. Download it from GitHub releases.", updateCheck.message || t("A newer version is available."), checkedVersion)
        : t("Current version {0}.", checkedVersion);
    }
    return (
      <div className="settings-group" data-settings-group="about">
        <div className="settings-cols">
          <div className="settings-card">
            <h3>{t("About GitMemo")}</h3>
            <p>
              GitMemo Desktop {versionLabel} {t("· released 28 December 2026 · requires external CLI (optional)")}
              {recommendedCli ? t(" · recommended CLI {0}", formatVersion(recommendedCli)) : ""}.
            </p>
            {appMetaLoading && !appMeta ? (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>{t("Loading application info…")}</span>
              </div>
            ) : appMetaError && !appMeta ? (
              <ErrorBanner
                message={t("Couldn't load application info: {0}", appMetaError)}
                onRetry={() => void loadAppMeta()}
                disabled={appMetaLoading}
              />
            ) : appMeta ? (
              <>
                {appMetaError ? (
                  <ErrorBanner
                    message={t("Couldn't refresh application info: {0}", appMetaError)}
                    onRetry={() => void loadAppMeta()}
                    disabled={appMetaLoading}
                  />
                ) : null}
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Version")}</strong>
                    <span>
                      {versionLabel} ({platformLabel(appMeta.platform)})
                    </span>
                  </div>
                  <span className="chip chip-muted">{t("Stable")}</span>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Release time")}</strong>
                    <span>{STATIC_RELEASE_LABEL} {t("· static build metadata")}</span>
                  </div>
                  <span className="settings-inline-hint">{t("Static")}</span>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Data directory")}</strong>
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
                        if (ok) showToast(t("Data directory copied"), { tone: "success" });
                      });
                    }}
                  >
                    {copied === "data" ? t("Copied") : t("Copy path")}
                  </Button>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>{t("Library directory")}</strong>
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
                        if (ok) showToast(t("Library directory copied"), { tone: "success" });
                      });
                    }}
                  >
                    {copied === "library" ? t("Copied") : t("Copy path")}
                  </Button>
                </div>
                <div className="setting-row settings-actions-row">
                  <Button variant="soft" size="sm" onClick={() => setDetailsOpen(true)}>
                    {t("View details")}
                  </Button>
                  <Button variant="soft" size="sm" onClick={() => setChangelogOpen(true)}>
                    {t("Changelog")}
                  </Button>
                  <Button
                    variant="soft"
                    size="sm"
                    onClick={() => openExternalWithToast(FEEDBACK_URL, t("GitHub issues"))}
                  >
                    {t("Send feedback")}
                  </Button>
                  <Button
                    variant="soft"
                    size="sm"
                    trailingIcon={<ExternalIcon className="ico" />}
                    onClick={() => openExternalWithToast(REPO_URL, t("GitHub repository"))}
                  >
                    {t("GitHub repo")}
                  </Button>
                </div>
              </>
            ) : (
              <div className="settings-state settings-state--inline" role="status">
                <Spinner />
                <span>{t("Loading application info…")}</span>
              </div>
            )}
          </div>

          <div className="settings-card">
            <h3>{t("Updates")}</h3>
            <p>
              {t("Check the current version status; release notes and downloads are handled through GitHub releases.")}
            </p>
            <div className="update-box">
              <strong>{updateHeading}</strong>
              <p>{updateBody}</p>
              {updateInstallStatus === "error" && updateInstallError ? (
                <p className="settings-note" role="alert">
                  {t("Update install failed: {0}", updateInstallError)}
                </p>
              ) : null}
              <div className="row">
                <Button
                  variant="primary"
                  size="sm"
                  loading={updateCheckLoading}
                  disabled={updateCheckLoading || updateInstallStatus === "installing"}
                  onClick={() => void handleCheckUpdates()}
                >
                  {t("Check for updates")}
                </Button>
                {updateCheck?.available ? (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={updateInstallStatus === "installing"}
                    disabled={updateInstallStatus === "installing"}
                    onClick={() => void handleInstallUpdate()}
                  >
                    {updateInstallStatus === "installing"
                      ? t("Downloading update… {0}%", updateInstallProgress ?? 0)
                      : t("Download and install update")}
                  </Button>
                ) : null}
                <Button
                  variant="soft"
                  size="sm"
                  trailingIcon={<ExternalIcon className="ico" />}
                  onClick={() => openExternalWithToast(RELEASES_URL, t("GitHub releases"))}
                >
                  {t("GitHub releases")}
                </Button>
              </div>
            </div>
            <div className="update-box">
              <strong>{t("Diagnostics")}</strong>
              <p>{t("Crash logs stay on this device. Sync logs are managed in the Sync section.")}</p>
              <div className="row">
                <Button variant="soft" size="sm" onClick={handleOpenCrashLogs}>
                  {t("View crash logs")}
                </Button>
                <Button
                  variant="soft"
                  size="sm"
                  disabled={clearingCrashLogs}
                  onClick={() => setClearCrashConfirmOpen(true)}
                >
                  {t("Clear crash logs")}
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
          <h1>{t("Settings")}</h1>
          <div className="eyebrow">{t("SETTINGS · GENERAL, CAPTURE, SYNC &amp; RUNTIME")}</div>
        </div>
        <div className="page-head-actions">
          {settingsSaving ? (
            <span className="chip chip-muted" role="status">
              {t("Saving…")}
            </span>
          ) : null}
          <span className="chip chip-muted" title={t("Application version")}>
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
            {t("Refresh")}
          </Button>
        </div>
      </div>

      <div className="settings-shell">
        <nav className="settings-nav" aria-label={t("Settings sections")}>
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
              message={t("Last settings change failed: {0}", settingsError)}
              onRetry={() => void loadSettings()}
              retryLabel={t("Reload settings")}
              disabled={settingsSaving}
            />
          ) : null}
          {renderContent()}
        </div>
      </div>

      <ConfirmDialog
        open={autoCommitConfirmOpen}
        title={t("Sync pending clipboard images?")}
        message={t("{0} not synced yet. Commit and push {1} now?", countLabel(pendingCount, "image"), pendingCount)}
        confirmLabel={t("Commit and push")}
        loading={autoCommitBusy || settingsSaving}
        onConfirm={handleConfirmAutoCommit}
        onClose={() => {
          if (!autoCommitBusy) setAutoCommitConfirmOpen(false);
        }}
      />

      <ConfirmDialog
        open={vaultDisableOpen}
        title={t("Disable Vault mode?")}
        message={t("Vault entries stay on disk, but the vault is hidden in the app until you enable it again.")}
        confirmLabel={t("Disable vault")}
        destructive
        loading={settingsSaving}
        onConfirm={handleConfirmVaultDisable}
        onClose={() => {
          if (!settingsSaving) setVaultDisableOpen(false);
        }}
      />

      <ConfirmDialog
        open={clearSyncConfirmOpen}
        title={t("Clear sync logs?")}
        message={t("Recorded sync failure reasons and remote output will be deleted. This cannot be undone.")}
        confirmLabel={t("Clear logs")}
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
        title={t("Sync logs")}
        size="md"
        footer={
          <Button variant="soft" size="sm" onClick={() => setSyncLogsModalOpen(false)}>
            {t("Close")}
          </Button>
        }
      >
        <p className="settings-dialog-lead">
          {t("The most recent sync failure is kept in full. Logs are local-only and can be copied or cleared.")}
        </p>
        {renderSyncLogsPanel()}
      </Dialog>

      <ConfirmDialog
        open={clearCrashConfirmOpen}
        title={t("Clear crash logs?")}
        message={t("Local crash diagnostics will be removed. This cannot be undone.")}
        confirmLabel={t("Clear logs")}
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
        title={t("Crash logs")}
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
              {t("Refresh")}
            </Button>
            <Button variant="soft" size="sm" onClick={() => setCrashLogsModalOpen(false)}>
              {t("Close")}
            </Button>
          </>
        }
      >
        <p className="settings-dialog-lead">
          {t("Crash logs stay on this device and are never synced.")}
          {crashLogs.length > 0 ? t(" {0} available.", countLabel(crashLogs.length, "log")) : ""}
        </p>
        <LogEntriesList
          entries={crashLogs}
          loading={crashLogsLoading}
          error={crashLogsError}
          onRetry={() => void loadCrashLogs()}
          loadingLabel={t("Loading crash logs…")}
          emptyText={t("No crash logs")}
          emptyHint={t("Crash diagnostics will appear here if the app encounters a problem.")}
        />
      </Dialog>

      <Dialog
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        title={t("Version details")}
        size="sm"
        footer={
          <Button variant="soft" size="sm" onClick={() => setDetailsOpen(false)}>
            {t("Close")}
          </Button>
        }
      >
        <div className="settings-detail-list">
          <div className="settings-detail-row">
            <span>{t("Application")}</span>
            <strong>{appMeta?.name || t("GitMemo")}</strong>
          </div>
          <div className="settings-detail-row">
            <span>{t("Version")}</span>
            <strong>{versionLabel}</strong>
          </div>
          <div className="settings-detail-row">
            <span>{t("Platform")}</span>
            <strong>{platformLabel(appMeta?.platform)}</strong>
          </div>
          <div className="settings-detail-row">
            <span>{t("Release date")}</span>
            <strong>{STATIC_RELEASE_LABEL} {t("(static)")}</strong>
          </div>
          <div className="settings-detail-row">
            <span>{t("Data directory")}</span>
            <code>{appMeta?.dataDir || "—"}</code>
          </div>
          <div className="settings-detail-row">
            <span>{t("Library directory")}</span>
            <code>{appMeta?.libraryDir || "—"}</code>
          </div>
          <div className="settings-detail-row">
            <span>{t("CLI")}</span>
            <strong>{cliDetails}</strong>
          </div>
        </div>
        <p className="settings-note">
          {t("Use GitHub releases to review version history and release notes for each version.")}
        </p>
      </Dialog>

      <Dialog
        open={changelogOpen}
        onClose={() => setChangelogOpen(false)}
        title={t("Changelog")}
        size="md"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              trailingIcon={<ExternalIcon className="ico" />}
              onClick={() => openExternalWithToast(RELEASES_URL, t("GitHub releases"))}
            >
              {t("GitHub releases")}
            </Button>
            <Button variant="soft" size="sm" onClick={() => setChangelogOpen(false)}>
              {t("Close")}
            </Button>
          </>
        }
      >
        <div className="log-entry">
          <strong>{t("Release notes are published on GitHub")}</strong>
          <pre>
            {t("Open GitHub releases to review version history and release notes for each GitMemo release.")}
          </pre>
        </div>
      </Dialog>
      <ClipboardPrivacyDialog
        open={clipboardPrivacyOpen}
        onCancel={() => setClipboardPrivacyOpen(false)}
        onConfirm={() => {
          clipboardPrivacy.confirm();
          setClipboardPrivacyOpen(false);
          void handleClipboardAutostartChange(true, true);
        }}
      />

    </section>
  );
}
