import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import ContentModal from "../components/content/ContentModal";
import {
  Button,
  CopyIcon,
  Dialog,
  EmptyState,
  EyeIcon,
  Input,
  LockIcon,
  RefreshIcon,
  Spinner,
  TrashIcon,
} from "../components/ui";
import {
  useSettings,
  useToast,
  useVault,
  type VaultEntryKind,
} from "../hooks";
import "./vault.css";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MIN_PASSWORD_LENGTH = 8;
const CLIPBOARD_CLEAR_MS = 30_000;

interface KindMeta {
  label: string;
  short: string;
  chipClass: string;
  badgeColor: string;
}

const KIND_META: Record<string, KindMeta> = {
  password: { label: "Password", short: "PWD", chipClass: "chip-coral", badgeColor: "var(--coral)" },
  api_key: { label: "API key", short: "KEY", chipClass: "chip-import", badgeColor: "var(--coral)" },
  token: { label: "Token", short: "TOK", chipClass: "chip-clip", badgeColor: "var(--forest)" },
  jwt: { label: "JWT", short: "JWT", chipClass: "chip-conv", badgeColor: "#5A4B7C" },
  private_key: { label: "Private key", short: "KEY", chipClass: "chip-config", badgeColor: "#4A5F7C" },
  keystore_password: { label: "Keystore password", short: "KSP", chipClass: "chip-plan", badgeColor: "#7E5B1C" },
  secret: { label: "Secret", short: "SEC", chipClass: "chip-muted", badgeColor: "var(--forest-2)" },
};

function kindMeta(kind: VaultEntryKind | string): KindMeta {
  const known = KIND_META[kind];
  if (known) return known;
  const words = String(kind || "secret").replace(/[_-]+/g, " ").trim();
  const label = words ? words.charAt(0).toUpperCase() + words.slice(1) : "Secret";
  return {
    label,
    short: label.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "SEC",
    chipClass: "chip-muted",
    badgeColor: "var(--forest-2)",
  };
}

function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "string" && cause.trim()) return cause.trim();
  return "Something went wrong";
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatShortDate(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return "—";
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((todayStart - dateStart) / 86_400_000);
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  if (dayDiff === 0) return `Today ${time}`;
  if (dayDiff === 1) return `Yesterday ${time}`;
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getDate()} ${MONTHS[date.getMonth()]} ${time}`;
  }
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function formatLongDate(value: string | null | undefined): string {
  const date = parseDate(value);
  if (!date) return "—";
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function shortFingerprint(value: string): string {
  if (!value) return "—";
  const cleaned = value.replace(/^entry:/, "");
  return cleaned.length > 10 ? cleaned.slice(0, 10) : cleaned;
}

async function writeClipboardText(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Fall through to the legacy textarea path when the async clipboard API is unavailable.
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  textarea.remove();
  if (!ok) throw new Error("Clipboard is unavailable");
}

async function clearClipboardIfUnchanged(secret: string): Promise<void> {
  try {
    if (!navigator.clipboard?.readText || !navigator.clipboard?.writeText) return;
    const current = await navigator.clipboard.readText();
    if (current === secret) {
      await navigator.clipboard.writeText("");
    }
  } catch {
    // If the clipboard can no longer be read, leave it untouched rather than clearing unknown data.
  }
}

export default function VaultPage() {
  const vault = useVault();
  const settings = useSettings();
  const { showToast } = useToast();

  const {
    status,
    enabled,
    initialized,
    locked,
    entryCount,
    entries,
    revealed,
    statusState,
    loading,
    error,
    actionError,
    loadVaultStatus,
    initVault,
    unlockVault,
    lockVault,
    loadVaultEntries,
    revealVaultEntry,
    clearRevealed,
    deleteVaultEntry,
  } = vault;

  const settingsData = settings.settings;
  const settingsStatus = settings.status;
  const settingsSaving = settings.saving;
  const settingsLoading = settings.loading;
  const settingsError = settings.error;
  const updateSettings = settings.updateSettings;
  const loadSettings = settings.loadSettings;

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [createValidationError, setCreateValidationError] = useState<string | null>(null);
  const [unlockPassword, setUnlockPassword] = useState("");

  const [refreshing, setRefreshing] = useState(false);
  const [refreshingEntries, setRefreshingEntries] = useState(false);
  const [locking, setLocking] = useState(false);
  const [revealingId, setRevealingId] = useState<string | null>(null);

  const [secretVisible, setSecretVisible] = useState(true);

  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [enableConfirmOpen, setEnableConfirmOpen] = useState(false);
  const [enableError, setEnableError] = useState<string | null>(null);
  const [disableConfirmOpen, setDisableConfirmOpen] = useState(false);
  const [disableError, setDisableError] = useState<string | null>(null);
  const [settingsBusy, setSettingsBusy] = useState(false);

  const bootstrappedRef = useRef(false);
  const wasUnlockedRef = useRef(false);
  const clipboardTimerRef = useRef<number | null>(null);
  const pendingClipboardSecretRef = useRef<string | null>(null);

  const unlocked = enabled && initialized && !locked;
  const statusLoaded = status !== null;

  const stateLabel = !enabled
    ? "Off"
    : !initialized
      ? "Not initialized"
      : locked
        ? "Locked"
        : "Unlocked";
  const stateChipClass = !enabled
    ? "chip chip-muted"
    : !initialized || locked
      ? "chip chip-coral"
      : "chip chip-local";
  const countLabel = `${entryCount} ${entryCount === 1 ? "entry" : "entries"}`;

  const deleteTarget = useMemo(
    () => (deleteTargetId ? entries.find((entry) => entry.id === deleteTargetId) ?? null : null),
    [deleteTargetId, entries],
  );

  /* Page bootstrap: load vault status and settings once when the page mounts. */
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void loadVaultStatus();
    void loadSettings();
  }, [loadVaultStatus, loadSettings]);

  /*
   * Load entry metadata once each time the vault becomes available/unlocked.
   * The effect is keyed on the boolean transition so refreshes or loading flags
   * cannot re-trigger a fetch loop.
   */
  useEffect(() => {
    if (!unlocked) {
      wasUnlockedRef.current = false;
      return;
    }
    if (wasUnlockedRef.current) return;
    wasUnlockedRef.current = true;
    void loadVaultEntries();
  }, [unlocked, loadVaultEntries]);

  /* Reset secret visibility whenever a different entry is revealed or the modal closes. */
  useEffect(() => {
    setSecretVisible(true);
  }, [revealed?.id]);

  const cancelClipboardTimer = useCallback(() => {
    if (clipboardTimerRef.current !== null) {
      window.clearTimeout(clipboardTimerRef.current);
      clipboardTimerRef.current = null;
    }
    pendingClipboardSecretRef.current = null;
  }, []);

  useEffect(
    () => () => {
      if (clipboardTimerRef.current !== null) {
        window.clearTimeout(clipboardTimerRef.current);
        clipboardTimerRef.current = null;
      }
      const pendingSecret = pendingClipboardSecretRef.current;
      pendingClipboardSecretRef.current = null;
      if (pendingSecret) {
        void clearClipboardIfUnchanged(pendingSecret);
      }
    },
    [],
  );

  const scheduleClipboardClear = useCallback(
    (secret: string) => {
      cancelClipboardTimer();
      pendingClipboardSecretRef.current = secret;
      const timer = window.setTimeout(() => {
        clipboardTimerRef.current = null;
        pendingClipboardSecretRef.current = null;
        void clearClipboardIfUnchanged(secret);
      }, CLIPBOARD_CLEAR_MS);
      clipboardTimerRef.current = timer;
    },
    [cancelClipboardTimer],
  );

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      if (unlocked) {
        await Promise.all([loadVaultStatus(), loadVaultEntries()]);
      } else {
        await loadVaultStatus();
      }
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, unlocked, loadVaultStatus, loadVaultEntries]);

  const handleRefreshEntries = useCallback(async () => {
    if (refreshingEntries) return;
    setRefreshingEntries(true);
    try {
      await loadVaultEntries();
    } finally {
      setRefreshingEntries(false);
    }
  }, [refreshingEntries, loadVaultEntries]);

  const handleEnableVault = useCallback(async () => {
    if (settingsBusy || !settingsData) return;
    setEnableError(null);
    setSettingsBusy(true);
    try {
      await updateSettings({ vaultEnabled: true });
      await loadVaultStatus();
      setEnableConfirmOpen(false);
      showToast("Vault enabled", { tone: "success" });
    } catch (cause) {
      setEnableError(errorMessage(cause));
    } finally {
      setSettingsBusy(false);
    }
  }, [settingsBusy, settingsData, updateSettings, loadVaultStatus, showToast]);

  const handleDisableVault = useCallback(async () => {
    if (settingsBusy || !settingsData) return;
    setDisableError(null);
    setSettingsBusy(true);
    try {
      if (unlocked) {
        await lockVault();
      }
      await updateSettings({ vaultEnabled: false });
      await loadVaultStatus();
      setUnlockPassword("");
      setDisableConfirmOpen(false);
      showToast("Vault disabled");
    } catch (cause) {
      setDisableError(errorMessage(cause));
    } finally {
      setSettingsBusy(false);
    }
  }, [settingsBusy, settingsData, unlocked, lockVault, updateSettings, loadVaultStatus, showToast]);

  const handleCreateVault = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (loading) return;
      setCreateValidationError(null);
      if (Array.from(newPassword).length < MIN_PASSWORD_LENGTH) {
        setCreateValidationError("Password must be at least 8 characters.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setCreateValidationError("Passwords do not match.");
        return;
      }
      try {
        await initVault(newPassword);
        setNewPassword("");
        setConfirmPassword("");
        setCreateValidationError(null);
        showToast("Vault created and unlocked", { tone: "success" });
      } catch {
        // The hook exposes the backend error through `actionError`.
      }
    },
    [loading, newPassword, confirmPassword, initVault, showToast],
  );

  const handleUnlockVault = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (loading || unlockPassword.length === 0) return;
      try {
        await unlockVault(unlockPassword);
        setUnlockPassword("");
        showToast("Vault unlocked", { tone: "success" });
      } catch {
        // The hook exposes the wrong-password error through `actionError`.
      }
    },
    [loading, unlockPassword, unlockVault, showToast],
  );

  const handleLockVault = useCallback(async () => {
    if (locking || loading) return;
    setLocking(true);
    try {
      await lockVault();
      setUnlockPassword("");
      setDeleteTargetId(null);
      showToast("Vault locked");
    } catch (cause) {
      showToast(`Could not lock vault: ${errorMessage(cause)}`, { tone: "error" });
    } finally {
      setLocking(false);
    }
  }, [locking, loading, lockVault, showToast]);

  const handleRevealEntry = useCallback(
    async (id: string) => {
      if (loading || revealingId) return;
      setRevealingId(id);
      try {
        await revealVaultEntry(id);
      } catch (cause) {
        showToast(`Could not reveal entry: ${errorMessage(cause)}`, { tone: "error" });
      } finally {
        setRevealingId(null);
      }
    },
    [loading, revealingId, revealVaultEntry, showToast],
  );

  const handleCloseRevealed = useCallback(() => {
    clearRevealed();
  }, [clearRevealed]);

  const handleCopySecret = useCallback(
    async (secret: string) => {
      if (!secret) {
        showToast("There is no secret to copy");
        return;
      }
      try {
        await writeClipboardText(secret);
        scheduleClipboardClear(secret);
        showToast("Secret copied — clipboard clears after 30 seconds if unchanged", { tone: "success" });
      } catch (cause) {
        showToast(`Could not copy secret: ${errorMessage(cause)}`, { tone: "error" });
      }
    },
    [scheduleClipboardClear, showToast],
  );

  const requestDeleteEntry = useCallback((id: string) => {
    setDeleteError(null);
    setDeleteTargetId(id);
  }, []);

  const closeDeleteDialog = useCallback(() => {
    if (deleting) return;
    setDeleteTargetId(null);
    setDeleteError(null);
  }, [deleting]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTargetId || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    const id = deleteTargetId;
    try {
      await deleteVaultEntry(id);
      if (revealed?.id === id) {
        clearRevealed();
      }
      setDeleteTargetId(null);
      showToast("Vault entry deleted");
    } catch (cause) {
      setDeleteError(errorMessage(cause));
    } finally {
      setDeleting(false);
    }
  }, [deleteTargetId, deleting, deleteVaultEntry, revealed, clearRevealed, showToast]);

  const showEntriesLoading =
    unlocked &&
    entries.length === 0 &&
    !error &&
    (loading || vault.entriesLoadedAt === null);

  const statusErrorMessage =
    statusLoaded && statusState === "error" ? error || "Could not load vault status." : statusLoaded ? error : null;
  const settingsLoadErrorMessage =
    settingsStatus === "error" ? settingsError || "Could not load settings." : null;

  return (
    <section className="page active vault-page">
      <div className="page-head">
        <div>
          <h1>Vault</h1>
          <div className="eyebrow">VAULT · LOCAL ENCRYPTED STORE</div>
        </div>
        <div className="page-head-actions">
          {statusLoaded ? (
            <>
              <span className="chip chip-muted vault-count-chip">{countLabel}</span>
              <span className={stateChipClass}>{stateLabel}</span>
            </>
          ) : null}
          {enabled ? (
            <Button
              variant="soft"
              size="sm"
              onClick={() => {
                setDisableError(null);
                setDisableConfirmOpen(true);
              }}
              disabled={!settingsData || settingsBusy || settingsSaving || loading}
              title={
                !settingsData
                  ? settingsLoadErrorMessage
                    ? "Settings unavailable"
                    : "Settings are still loading"
                  : "Turn off local Vault capture"
              }
            >
              Disable vault
            </Button>
          ) : null}
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={refreshing || (statusState === "loading" && !statusLoaded)}
            disabled={statusState === "loading" && !statusLoaded}
            onClick={() => void handleRefresh()}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="vault-wrap" aria-busy={loading && !statusLoaded}>
        {!statusLoaded && statusState === "error" ? (
          <div className="vault-card vault-state-card">
            <div className="vault-lock vault-lock--error">
              <LockIcon className="ico" />
            </div>
            <h2>Could not load vault</h2>
            <p>{error || "The local vault status is unavailable."}</p>
            <div className="vault-state-actions">
              <Button
                variant="forest"
                leadingIcon={<RefreshIcon className="ico" />}
                loading={refreshing}
                onClick={() => void handleRefresh()}
              >
                Try again
              </Button>
            </div>
          </div>
        ) : !statusLoaded ? (
          <div className="vault-card vault-state-card" role="status">
            <Spinner className="vault-state-spinner" />
            <p className="vault-state-label">Loading vault status…</p>
          </div>
        ) : (
          <>
            {statusErrorMessage ? (
              <div className="vault-banner" role="alert">
                <span className="vault-banner__text">Vault refresh failed: {statusErrorMessage}</span>
                <Button
                  variant="soft"
                  size="sm"
                  loading={refreshing}
                  onClick={() => void handleRefresh()}
                >
                  Retry
                </Button>
              </div>
            ) : null}

            {settingsLoadErrorMessage ? (
              <div className="vault-banner" role="alert">
                <span className="vault-banner__text">Settings unavailable: {settingsLoadErrorMessage}</span>
                <Button
                  variant="soft"
                  size="sm"
                  loading={settingsLoading}
                  onClick={() => void loadSettings()}
                >
                  Retry
                </Button>
              </div>
            ) : null}

            {!enabled ? (
              <div className="vault-card vault-card--disabled">
                <div className="vault-lock">
                  <LockIcon className="ico" />
                </div>
                <h2>Vault is off</h2>
                <p>
                  Vault is a local encrypted store for raw sensitive clipboard items. It is never
                  indexed, never synced to Git, and stays separate from search and AI features.
                </p>
                {entryCount > 0 ? (
                  <p className="vault-card-sub">
                    {entryCount === 1
                      ? "1 encrypted entry remains stored on this device. Re-enable Vault to unlock it."
                      : `${entryCount} encrypted entries remain stored on this device. Re-enable Vault to unlock them.`}
                  </p>
                ) : null}
                {enableError ? (
                  <div className="vault-inline-error" role="alert">
                    {enableError}
                  </div>
                ) : null}
                <div className="vault-form vault-form--single">
                  <Button
                    variant="forest"
                    block
                    loading={
                      settingsBusy ||
                      settingsSaving ||
                      (settingsData === null && (settingsLoading || settingsStatus === "idle"))
                    }
                    disabled={!settingsData || settingsStatus === "error"}
                    onClick={() => {
                      setEnableError(null);
                      setEnableConfirmOpen(true);
                    }}
                  >
                    Enable Vault
                  </Button>
                </div>
                <div className="vault-note">
                  <LockIcon className="ico" />
                  <span>Stored locally only · never synced to Git · default off</span>
                </div>
              </div>
            ) : !initialized ? (
              <div className="vault-card vault-card--create">
                <div className="vault-lock">
                  <LockIcon className="ico" />
                </div>
                <h2>Create vault password</h2>
                <p>
                  Choose a master password of at least 8 characters. It cannot be recovered —
                  GitMemo never stores or syncs it.
                </p>
                <form className="vault-form vault-form--column" onSubmit={(event) => void handleCreateVault(event)}>
                  <Input
                    label="Password"
                    type="password"
                    value={newPassword}
                    onChange={(event) => {
                      setNewPassword(event.target.value);
                      setCreateValidationError(null);
                    }}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                    disabled={loading}
                  />
                  <Input
                    label="Confirm password"
                    type="password"
                    value={confirmPassword}
                    onChange={(event) => {
                      setConfirmPassword(event.target.value);
                      setCreateValidationError(null);
                    }}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    disabled={loading}
                  />
                  {createValidationError || actionError ? (
                    <div className="vault-inline-error" role="alert">
                      {createValidationError ?? actionError}
                    </div>
                  ) : null}
                  <Button type="submit" variant="forest" block loading={loading}>
                    Initialize vault
                  </Button>
                </form>
                <div className="vault-note">
                  <LockIcon className="ico" />
                  <span>Argon2id + XChaCha20-Poly1305 · Stored locally only · never synced to Git</span>
                </div>
              </div>
            ) : locked ? (
              <div className="vault-card vault-card--locked">
                <div className="vault-lock">
                  <LockIcon className="ico" />
                </div>
                <h2>Local vault is locked</h2>
                <p>
                  Unlock with your master password to view, copy, or delete entries.{" "}
                  {entryCount === 1
                    ? "1 encrypted entry remains hidden on this device."
                    : `${entryCount} encrypted entries remain hidden on this device.`}
                </p>
                <form className="vault-form" onSubmit={(event) => void handleUnlockVault(event)}>
                  <Input
                    type="password"
                    aria-label="Vault password"
                    value={unlockPassword}
                    onChange={(event) => setUnlockPassword(event.target.value)}
                    placeholder="Vault password"
                    autoComplete="current-password"
                    autoFocus
                    disabled={loading}
                  />
                  <Button
                    type="submit"
                    variant="forest"
                    loading={loading}
                    disabled={unlockPassword.length === 0}
                  >
                    Unlock
                  </Button>
                </form>
                {actionError ? (
                  <div className="vault-inline-error" role="alert">
                    {actionError}
                  </div>
                ) : null}
                <div className="vault-note">
                  <LockIcon className="ico" />
                  <span>Stored locally only · never synced to Git</span>
                </div>
              </div>
            ) : (
              <div className="vault-card vault-card--unlocked">
                <div className="vault-entries">
                  <div className="vault-entries-head">
                    <div className="vault-entries-title">
                      <div className="eyebrow">VAULT · UNLOCKED</div>
                      <h2>Local vault</h2>
                    </div>
                    <div className="vault-head-actions">
                      <Button
                        variant="soft"
                        size="sm"
                        leadingIcon={<RefreshIcon className="ico" />}
                        loading={refreshingEntries}
                        disabled={loading && !refreshingEntries}
                        onClick={() => void handleRefreshEntries()}
                      >
                        Refresh entries
                      </Button>
                      <Button
                        variant="forest"
                        size="sm"
                        leadingIcon={<LockIcon className="ico" />}
                        loading={locking}
                        disabled={loading && !locking}
                        onClick={() => void handleLockVault()}
                      >
                        Lock
                      </Button>
                    </div>
                  </div>

                  {actionError ? (
                    <div className="vault-inline-error vault-inline-error--wide" role="alert">
                      {actionError}
                    </div>
                  ) : null}

                  {showEntriesLoading ? (
                    <div className="vault-entries-state" role="status">
                      <Spinner />
                      <span>Loading vault entries…</span>
                    </div>
                  ) : entries.length === 0 ? (
                    <EmptyState
                      compact
                      className="vault-empty"
                      icon={<LockIcon className="ico" />}
                      title="No vault entries"
                      description="Sensitive clipboard items are saved here encrypted when Vault is unlocked and capture is on."
                    />
                  ) : (
                    <div className="vault-entry-list" role="list">
                      {entries.map((entry) => {
                        const meta = kindMeta(entry.kind);
                        const isRevealing = revealingId === entry.id;
                        return (
                          <div className="vault-entry" role="listitem" key={entry.id}>
                            <span
                              className="file-badge"
                              style={{ background: meta.badgeColor }}
                              aria-hidden="true"
                            >
                              {meta.short}
                            </span>
                            <div className="vault-entry-copy">
                              <strong className="vault-entry-title" title={entry.title}>
                                {entry.title || "Untitled secret"}
                              </strong>
                              <div className="vault-entry-meta">
                                <span className={`chip ${meta.chipClass}`}>{meta.label}</span>
                                {entry.tags.map((tag) => (
                                  <span className="chip chip-muted" key={tag}>
                                    {tag}
                                  </span>
                                ))}
                                <span className="vault-entry-source" title={entry.source || undefined}>
                                  Source: {entry.source || "unknown"}
                                </span>
                              </div>
                              <div className="vault-entry-foot">
                                <span>
                                  fp{" "}
                                  <code title={entry.fingerprint || undefined}>
                                    {shortFingerprint(entry.fingerprint)}
                                  </code>
                                </span>
                                <span className="vault-entry-dot" aria-hidden="true">·</span>
                                <span title={formatLongDate(entry.createdAt)}>
                                  Created {formatShortDate(entry.createdAt)}
                                </span>
                                <span className="vault-entry-dot" aria-hidden="true">·</span>
                                <span title={formatLongDate(entry.updatedAt)}>
                                  Updated {formatShortDate(entry.updatedAt)}
                                </span>
                              </div>
                            </div>
                            <div className="vault-entry-actions">
                              <Button
                                variant="soft"
                                size="sm"
                                className="vault-row-btn"
                                leadingIcon={<EyeIcon className="ico" />}
                                loading={isRevealing}
                                disabled={(loading && !isRevealing) || (revealingId !== null && !isRevealing)}
                                onClick={() => void handleRevealEntry(entry.id)}
                              >
                                Reveal
                              </Button>
                              <Button
                                variant="soft"
                                size="sm"
                                className="vault-row-btn vault-row-btn--danger"
                                leadingIcon={<TrashIcon className="ico" />}
                                disabled={loading}
                                onClick={() => requestDeleteEntry(entry.id)}
                              >
                                Delete
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="vault-note">
                    <LockIcon className="ico" />
                    <span>
                      Stored locally only · never synced to Git · copied secrets clear from clipboard
                      after 30s if unchanged
                    </span>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <ContentModal
        open={revealed !== null}
        title={revealed ? revealed.title || "Untitled secret" : "Vault entry"}
        onClose={handleCloseRevealed}
        footer={
          <Button variant="soft" size="sm" onClick={handleCloseRevealed}>
            Close
          </Button>
        }
      >
        {revealed ? (
          <div className="vault-detail">
            <div className="vault-detail-meta">
              <span className={`chip ${kindMeta(revealed.kind).chipClass}`}>
                {kindMeta(revealed.kind).label}
              </span>
              {revealed.tags.map((tag) => (
                <span className="chip chip-muted" key={tag}>
                  {tag}
                </span>
              ))}
              <span className="vault-detail-source">Source: {revealed.source || "unknown"}</span>
            </div>

            <dl className="vault-detail-grid">
              <div>
                <dt>Fingerprint</dt>
                <dd className="vault-mono">{revealed.fingerprint || "—"}</dd>
              </div>
              <div>
                <dt>Entry ID</dt>
                <dd className="vault-mono">{revealed.id}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>{formatLongDate(revealed.createdAt)}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{formatLongDate(revealed.updatedAt)}</dd>
              </div>
            </dl>

            <div className="vault-detail-section">
              <div className="vault-detail-head">
                <span className="vault-detail-label">Secret</span>
                <div className="vault-detail-actions">
                  <Button
                    variant="soft"
                    size="sm"
                    leadingIcon={<EyeIcon className="ico" />}
                    aria-pressed={secretVisible}
                    onClick={() => setSecretVisible((visible) => !visible)}
                  >
                    {secretVisible ? "Hide" : "Show"}
                  </Button>
                  <Button
                    variant="soft"
                    size="sm"
                    leadingIcon={<CopyIcon className="ico" />}
                    onClick={() => void handleCopySecret(revealed.secret)}
                  >
                    Copy secret
                  </Button>
                </div>
              </div>
              <pre className={`vault-secret-box${secretVisible ? "" : " is-hidden"}`}>
                {secretVisible ? revealed.secret || "—" : "••••••••••••••••"}
              </pre>
              <p className="vault-detail-hint">
                Copying a secret is treated as a sensitive action. The clipboard clears after 30
                seconds if it still contains the copied value.
              </p>
            </div>

            <div className="vault-detail-section">
              <div className="vault-detail-head">
                <span className="vault-detail-label">Note</span>
              </div>
              {revealed.note.trim() ? (
                <div className="vault-note-box">{revealed.note}</div>
              ) : (
                <p className="vault-detail-empty">No note attached.</p>
              )}
            </div>
          </div>
        ) : null}
      </ContentModal>

      <Dialog
        open={enableConfirmOpen}
        onClose={() => {
          if (settingsBusy || settingsSaving) return;
          setEnableConfirmOpen(false);
          setEnableError(null);
        }}
        size="sm"
        title="Enable Vault?"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={settingsBusy || settingsSaving}
              onClick={() => {
                setEnableConfirmOpen(false);
                setEnableError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="forest"
              size="sm"
              loading={settingsBusy || settingsSaving}
              onClick={() => void handleEnableVault()}
            >
              Enable vault
            </Button>
          </>
        }
      >
        <div className="vault-dialog-copy">
          <p className="confirm-msg">
            Vault keeps raw sensitive clipboard items encrypted in a local store on this device.
            Entries are never indexed, never synced to Git, and stay separate from search and AI
            features.
          </p>
          <p className="confirm-msg">
            You will create a master password next. It cannot be recovered if forgotten.
          </p>
        </div>
        {enableError ? (
          <div className="vault-dialog-error" role="alert">
            {enableError}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={disableConfirmOpen}
        onClose={() => {
          if (settingsBusy || settingsSaving) return;
          setDisableConfirmOpen(false);
          setDisableError(null);
        }}
        size="sm"
        title="Disable Vault?"
        footer={
          <>
            <Button
              variant="soft"
              size="sm"
              disabled={settingsBusy || settingsSaving}
              onClick={() => {
                setDisableConfirmOpen(false);
                setDisableError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={settingsBusy || settingsSaving}
              onClick={() => void handleDisableVault()}
            >
              Disable vault
            </Button>
          </>
        }
      >
        <div className="vault-dialog-copy">
          <p className="confirm-msg">
            Vault will stop storing sensitive clipboard items
            {unlocked ? ", the vault will be locked, and revealed data will be cleared from this view" : ""}.
          </p>
          <p className="confirm-msg">
            Existing encrypted entries and your master password stay on this device. Re-enable Vault
            later to unlock them again.
          </p>
        </div>
        {disableError ? (
          <div className="vault-dialog-error" role="alert">
            {disableError}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={deleteTargetId !== null}
        onClose={closeDeleteDialog}
        size="sm"
        title="Delete vault entry?"
        footer={
          <>
            <Button variant="soft" size="sm" disabled={deleting} onClick={closeDeleteDialog}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              Delete entry
            </Button>
          </>
        }
      >
        <div className="vault-dialog-copy">
          <p className="confirm-msg">
            This removes the encrypted entry{" "}
            <strong>{deleteTarget?.title || "Untitled secret"}</strong> from the local vault. It
            cannot be undone.
          </p>
          <p className="confirm-msg">
            Vault entries exist only on this device — there is no Git copy to restore from.
          </p>
        </div>
        {deleteError ? (
          <div className="vault-dialog-error" role="alert">
            {deleteError}
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}
