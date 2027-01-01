import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import "./overview.css";
import {
  ArrowRightIcon,
  Button,
  ChatIcon,
  ChevronDownIcon,
  ClipIcon,
  ClockIcon,
  ConfigIcon,
  EditIcon,
  EmptyState,
  FilesIcon,
  NoteIcon,
  PlusIcon,
  RefreshIcon,
  SaveIcon,
  StarIcon,
  TrinketIcon,
} from "../components/ui";
import {
  useClipboard,
  useGitSync,
  useIntegrations,
  useNotes,
  useOverview,
  usePage,
  useSettings,
  useToast,
  type PageId,
  usePendingOpenPath,
  useSettingsSection,
} from "../hooks";
import { getLocale, t } from "../i18n";
import ClipboardPrivacyDialog from "../components/ClipboardPrivacyDialog";
import { useClipboardPrivacy } from "../hooks";
import { formatClock, formatMonthDay } from "../utils/datetime";

type OverviewState = ReturnType<typeof useOverview>;
type OverviewStats = OverviewState["stats"];
type CliState = OverviewState["cli"];
type ActivityItem = OverviewState["recentActivity"][number];

const INTEGER_FORMAT = new Intl.NumberFormat("en-US");
const SIZE_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

const ONBOARDING_SKIPPED_KEY = "gitmemo-overview-onboarding-skipped";
const CLI_DISMISSED_KEY = "gitmemo-overview-cli-dismissed";
const QUICK_NOTE_COLLAPSED_KEY = "gitmemo-overview-quick-note-collapsed";
const ACTIVITY_HIDDEN_KEY = "gitmemo-overview-activity-hidden";

const QUICK_NOTE_TEMPLATE = "## Quick note\n\n### Context\n- \n\n### Next steps\n- [ ] \n";

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function readStoredFlag(key: string): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

function writeStoredFlag(key: string, value: boolean): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(key, String(value));
  } catch {
    /* localStorage can be unavailable in sandboxed webviews. */
  }
}

function formatInt(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? INTEGER_FORMAT.format(value) : "—";
}

function formatSize(value: number): string {
  return Number.isFinite(value) ? SIZE_FORMAT.format(value) : "—";
}

function formatEyebrowDate(date: Date): string {
  const weekday = t(WEEKDAY_NAMES[date.getDay()]);
  if (getLocale() === "zh") {
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${weekday}`;
  }
  const month = MONTH_NAMES[date.getMonth()];
  return `${weekday}, ${date.getDate()} ${month} ${date.getFullYear()}`.toUpperCase();
}

function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return t("Good morning");
  if (hour < 18) return t("Good afternoon");
  return t("Good evening");
}

function deriveQuickNoteTitle(content: string): string {
  const firstLine = content
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, "").trim())
    .find(Boolean);
  return (firstLine || t("Quick note")).slice(0, 60);
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  const text = String(error);
  return text || t("Unknown error");
}

function activityChip(item: ActivityItem): { className: string; label: string } {
  switch (item.type) {
    case "note":
      if (item.path.startsWith("notes/scratch/") || item.source.toLowerCase() === "scratch") {
        return { className: "chip chip-scratch", label: t("Note") };
      }
      return { className: "chip chip-note", label: t("Note") };
    case "plan":
      return { className: "chip chip-plan", label: t("Plan") };
    case "conversation":
      return { className: "chip chip-conv", label: t("Conversation") };
    case "clip":
      return { className: "chip chip-clip", label: t("Clip") };
    case "import":
      return { className: "chip chip-import", label: t("Import") };
    case "config":
      return { className: "chip chip-config", label: t("Config") };
    default: {
      const label = String(item.type || "item");
      return {
        className: "chip chip-muted",
        label: label.charAt(0).toUpperCase() + label.slice(1),
      };
    }
  }
}

function activityTarget(type: string): PageId {
  switch (type) {
    case "clip":
      return "clips";
    case "conversation":
      return "conversations";
    case "import":
      return "imports";
    case "config":
      return "config";
    case "plan":
    case "note":
    default:
      return "notes";
  }
}

function activityStateLabel(state: string): string {
  if (!state) return "—";
  const normalized = state.toLowerCase();
  if (normalized === "synced") return t("Synced");
  if (normalized === "new") return t("New");
  if (normalized === "draft") return t("Draft");
  return state.charAt(0).toUpperCase() + state.slice(1);
}

function formatActivityTime(item: ActivityItem): string {
  const date = item.timestamp ? new Date(item.timestamp) : null;
  if (!date || Number.isNaN(date.getTime())) return item.timeLabel || "—";
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(date, now)) return t("Today {0}", formatClock(date));
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return t("Yesterday {0}", formatClock(date));
  if (date.getFullYear() === now.getFullYear()) return formatMonthDay(date, { time: true });
  return formatMonthDay(date, { year: true });
}

function describeRemote(remote: string): string {
  const trimmed = remote.trim();
  if (!trimmed) return t("Backed up to Git");
  const scpMatch = trimmed.match(/^(?:ssh:\/\/)?[^@\s]+@([^:/]+)[:/]/i);
  if (scpMatch) return t("Backed up to Git · {0}", scpMatch[1]);
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname) return t("Backed up to Git · {0}", parsed.hostname);
  } catch {
    /* Fall back to the plain summary when the remote is not a URL. */
  }
  return t("Backed up to Git");
}

function joinLabels(labels: string[]): string {
  if (labels.length <= 1) return labels[0] ?? "";
  if (labels.length === 2) return t("{0} and {1}", labels[0], labels[1]);
  return t("{0}, and {1}", labels.slice(0, -1).join(", "), labels[labels.length - 1]);
}

interface OnboardingItem {
  id: string;
  title: string;
  description: string;
  done: boolean;
  action?: { label: string; onClick: () => void; disabled?: boolean };
}

function OnboardingCard({ stats }: { stats: OverviewStats }) {
  const { setPage } = usePage();
  const { showToast } = useToast();
  const { openSettingsSection } = useSettingsSection();
  const { gitStatus, status: gitStatusStatus, loadGitStatus } = useGitSync();
  const {
    items: integrations,
    status: integrationsStatus,
    loadIntegrations,
  } = useIntegrations();
  const { settings, status: settingsStatus, loadSettings } = useSettings();
  const {
    statusState: clipboardStatusState,
    watching: clipboardWatching,
    startClipboardWatch,
    loadClipboardStatus,
  } = useClipboard();
  const [skipped, setSkipped] = useState(() => readStoredFlag(ONBOARDING_SKIPPED_KEY));
  const [clipboardStarting, setClipboardStarting] = useState(false);

  useEffect(() => {
    if (gitStatusStatus === "idle") void loadGitStatus();
  }, [gitStatusStatus, loadGitStatus]);

  useEffect(() => {
    if (integrationsStatus === "idle") void loadIntegrations();
  }, [integrationsStatus, loadIntegrations]);

  useEffect(() => {
    if (settingsStatus === "idle") void loadSettings();
  }, [settingsStatus, loadSettings]);

  useEffect(() => {
    if (clipboardStatusState === "idle") void loadClipboardStatus();
  }, [clipboardStatusState, loadClipboardStatus]);

  const openSettings = () => openSettingsSection("general");
  const openSyncSettings = () => openSettingsSection("sync");
  const openIntegrationSettings = () => openSettingsSection("integrations");
  const clipboardPrivacy = useClipboardPrivacy();
  const [clipboardPrivacyOpen, setClipboardPrivacyOpen] = useState(false);

  const enableClipboardNow = async () => {
    if (clipboardStarting) return;
    setClipboardStarting(true);
    try {
      await startClipboardWatch();
      showToast(t("Clipboard capture enabled"), { tone: "success" });
    } catch (error) {
      showToast(t("Could not enable clipboard capture: {0}", errorText(error)), {
        tone: "error",
        duration: 4800,
      });
    } finally {
      setClipboardStarting(false);
    }
  };

  const handleEnableClipboard = async () => {
    if (!clipboardPrivacy.isConfirmed) {
      setClipboardPrivacyOpen(true);
      return;
    }
    await enableClipboardNow();
  };

  const remote = gitStatus?.remote?.trim() ?? "";
  const remoteDone = Boolean(gitStatus?.initialized && remote);
  const clipboardDone =
    (stats?.clips.total ?? 0) > 0 ||
    Boolean(settings?.clipboardAutostart) ||
    clipboardWatching;
  const clipboardOn = clipboardWatching || Boolean(settings?.clipboardAutostart);
  const connectedEditors = integrations.filter((item) => item.connected).map((item) => item.label);
  const editorsDone = connectedEditors.length > 0;

  const items: OnboardingItem[] = [
    {
      id: "install",
      title: t("Installation complete"),
      description: t("GitMemo is set up and ready to use"),
      done: true,
    },
    {
      id: "save",
      title: t("Do your first /save"),
      description: t("Claude Code, Cursor, or Codex captured a session"),
      done: (stats?.conversations.total ?? 0) > 0,
    },
    {
      id: "clipboard",
      title: t("Enable clipboard capture"),
      description: clipboardOn
        ? "Clipboard capture is on · copied text (20+ chars) is auto-saved"
        : "Auto-save copied text (20+ chars)",
      done: clipboardDone,
      action: {
        label: clipboardStarting ? t("Starting…") : t("Enable"),
        onClick: () => void handleEnableClipboard(),
        disabled: clipboardStarting,
      },
    },
    {
      id: "remote",
      title: t("Connect a Git remote"),
      description: remoteDone
        ? describeRemote(remote)
        : gitStatusStatus === "error"
          ? t("Couldn't load Git status · review Sync settings")
          : "Connect a remote repository to back up your library",
      done: remoteDone,
      action: { label: t("Sync settings"), onClick: openSyncSettings },
    },
    {
      id: "editor",
      title: t("Configure editor integration"),
      description: editorsDone
        ? t("{0} connected", joinLabels(connectedEditors))
        : integrationsStatus === "error"
          ? t("Couldn't load editor integrations · open Settings")
          : t("Connect Claude Code, Cursor, or Codex to capture sessions"),
      done: editorsDone,
      action: { label: t("Open settings"), onClick: openIntegrationSettings },
    },
  ];

  const doneCount = items.filter((item) => item.done).length;
  const allDone = doneCount === items.length;
  const remaining = items.length - doneCount;
  const progressText = allDone
    ? t("All done! Every setup step is complete.")
    : t("{0} step{1} left to finish setting up GitMemo.", remaining, remaining === 1 ? "" : "s");

  if (skipped || allDone) return null;

  const handleSkip = () => {
    setSkipped(true);
    writeStoredFlag(ONBOARDING_SKIPPED_KEY, true);
    showToast(t("Onboarding checklist skipped"));
  };

  return (
    <div className="onboard-card">
      <div className="onboard-head">
        <div>
          <h3>
            {t("Get started with GitMemo")}{" "}
            <span className="chip chip-local" style={{ verticalAlign: "middle" }}>
              {allDone ? t("All done!") : t("{0} of {1} done", doneCount, items.length)}
            </span>
          </h3>
          <p>{progressText}</p>
        </div>
        <button type="button" className="link-btn" onClick={handleSkip}>
          {t("Skip")}
        </button>
      </div>
      <div className="onboard-progress" aria-hidden="true">
        <i style={{ width: `${Math.round((doneCount / items.length) * 100)}%` }} />
      </div>
      <div className="onboard-items">
        {items.map((item) => (
          <div
            key={item.id}
            className="onboard-item"
            data-ob-item={item.id}
            data-done={item.done ? "true" : "false"}
          >
            <strong>
              <span className="ob-check" aria-hidden="true">
                {item.done ? "✓" : ""}
              </span>
              {item.title}
            </strong>
            <span>{item.description}</span>
            {!item.done && item.action ? (
              <button type="button" disabled={item.action.disabled} onClick={item.action.onClick}>
                {item.action.label}
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <ClipboardPrivacyDialog
        open={clipboardPrivacyOpen}
        onCancel={() => setClipboardPrivacyOpen(false)}
        onConfirm={() => {
          clipboardPrivacy.confirm();
          setClipboardPrivacyOpen(false);
          void enableClipboardNow();
        }}
      />
    </div>
  );
}

function CliWarning({ cli }: { cli: CliState }) {
  const { openSettingsSection } = useSettingsSection();
  const { showToast } = useToast();
  const [dismissed, setDismissed] = useState(() => readStoredFlag(CLI_DISMISSED_KEY));

  if (dismissed || !cli) return null;
  if (cli.status !== "outdated" && cli.status !== "not-installed") return null;

  const version = cli.installedVersion
    ? cli.installedVersion.startsWith("v")
      ? cli.installedVersion
      : `v${cli.installedVersion}`
    : t("unknown version");
  const heading =
    cli.status === "outdated"
      ? t("GitMemo CLI {0} is below the minimum supported version ({1}).", version, cli.minRequiredVersion)
      : t("GitMemo CLI is not installed (minimum supported version {0}).", cli.minRequiredVersion);
  const detail =
    cli.status === "outdated"
      ? t("Update to keep /save and capture working.")
      : t("Install it to keep /save and capture working.");

  const handleDismiss = () => {
    setDismissed(true);
    writeStoredFlag(CLI_DISMISSED_KEY, true);
    showToast(t("CLI warning dismissed"));
  };

  return (
    <div className="cli-warning" role="status">
      <ConfigIcon className="ico" />
      <span>
        <strong>{heading}</strong> {detail}
      </span>
      <Button variant="soft" size="sm" onClick={() => openSettingsSection("integrations")}>
        {t("Open settings")}
      </Button>
      <button type="button" className="link-btn" style={{ fontSize: 10 }} onClick={handleDismiss}>
        {t("Dismiss")}
      </button>
    </div>
  );
}

function QuickNotePanel() {
  const { createNote, saveContent } = useNotes();
  const { setPage } = usePage();
  const { showToast } = useToast();

  const [draft, setDraft] = useState("");
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [collapsed, setCollapsed] = useState(() => readStoredFlag(QUICK_NOTE_COLLAPSED_KEY));
  const savingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (collapsed) return;
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(220, el.scrollHeight)}px`;
  }, [draft, collapsed]);

  const scheduleFocusAtEnd = () => {
    const focus = () => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      try {
        el.setSelectionRange(el.value.length, el.value.length);
      } catch {
        /* selection is not supported in every test environment. */
      }
    };
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(focus);
    } else {
      focus();
    }
  };

  const handleSave = async () => {
    const content = draft.trim();
    if (!content) {
      showToast(t("Quick note content is required"), { tone: "error" });
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (savedPath) {
        const result = await saveContent(savedPath, content);
        const nextPath = result.path || savedPath;
        if (nextPath !== savedPath) setSavedPath(nextPath);
        showToast(t("Quick note updated · {0}", nextPath), { tone: "success" });
      } else {
        const result = await createNote({
          title: deriveQuickNoteTitle(content),
          content,
          kind: "scratch",
        });
        setSavedPath(result.path);
        showToast(t("Quick note saved · {0}", result.path), { tone: "success" });
      }
    } catch (error) {
      showToast(t("Could not save quick note: {0}", errorText(error)), { tone: "error" });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (
      (event.metaKey || event.ctrlKey) &&
      (event.key === "Enter" || event.key.toLowerCase() === "s")
    ) {
      event.preventDefault();
      void handleSave();
      return;
    }
    if (event.key === "Escape") {
      if (draft) {
        setDraft("");
        showToast(t("Draft cleared"));
      } else {
        event.currentTarget.blur();
      }
    }
  };

  const handleInsertTemplate = () => {
    if (draft.trim()) {
      showToast(t("Clear the draft before inserting the template"));
      return;
    }
    setDraft(QUICK_NOTE_TEMPLATE);
    showToast(t("Template inserted"));
    scheduleFocusAtEnd();
  };

  const handlePasteClipboard = async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.clipboard ||
      typeof navigator.clipboard.readText !== "function"
    ) {
      showToast(t("Clipboard access is not available"), { tone: "error" });
      return;
    }
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      showToast(t("Could not read the clipboard"), { tone: "error" });
      return;
    }
    if (!text.trim()) {
      showToast(t("Clipboard is empty"), { tone: "error" });
      return;
    }
    const hadDraft = draft.trim().length > 0;
    setDraft((prev) => {
      const trimmed = prev.replace(/\s+$/, "");
      return trimmed ? `${trimmed}\n\n${text}` : text;
    });
    showToast(hadDraft ? t("Clipboard text appended") : t("Clipboard text pasted"));
    scheduleFocusAtEnd();
  };

  const handleNew = () => {
    setDraft("");
    setSavedPath(null);
    showToast(t("New quick note started"));
    textareaRef.current?.focus();
  };

  const handleToggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    writeStoredFlag(QUICK_NOTE_COLLAPSED_KEY, next);
  };

  return (
    <div className="quick-note-panel" data-collapsed={collapsed ? "true" : "false"}>
      <div className="quick-note-head">
        <h3>{t("Quick note")}</h3>
        <div className="qn-head-tools">
          {!collapsed ? <span className="qn-hint">{t("⌘S saves · Esc clears")}</span> : null}
          {!collapsed ? (
            <span className="qn-head-actions">
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<SaveIcon className="ico" />}
                loading={saving}
                disabled={!draft.trim()}
                onClick={() => void handleSave()}
              >
                {t("Save")}
              </Button>
              {savedPath ? (
                <Button
                  variant="forest"
                  size="sm"
                  trailingIcon={<ArrowRightIcon className="ico" />}
                  onClick={() => setPage("notes")}
                >
                  {t("Open in Notes")}
                </Button>
              ) : null}
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<NoteIcon className="ico" />}
                onClick={handleInsertTemplate}
              >
                {t("Insert template")}
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<ClipIcon className="ico" />}
                onClick={() => void handlePasteClipboard()}
              >
                {t("Paste clipboard")}
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<PlusIcon className="ico" />}
                onClick={handleNew}
              >
                {t("New")}
              </Button>
            </span>
          ) : null}
          <button
            type="button"
            className="toolbar-btn qn-toggle-btn"
            aria-expanded={!collapsed}
            onClick={handleToggleCollapsed}
          >
            <ChevronDownIcon className="ico" />
            <span>{collapsed ? t("Expand") : t("Collapse")}</span>
          </button>
        </div>
      </div>
      <div id="qn-body" hidden={collapsed}>
        <div className="qn-box">
          <span className="qn-prefix" aria-hidden="true">
            <EditIcon className="ico" />
          </span>
          <textarea
            ref={textareaRef}
            id="quick-note-input"
            rows={2}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("Write a quick note. The first line becomes the title; it saves as a scratch note in Notes.")}
            aria-label={t("Quick note")}
          />
        </div>
        {savedPath ? (
          <div className="qn-path">
            <NoteIcon className="ico" />
            <code>{savedPath}</code>
            <span>{t("Saved as Scratch note")}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function StatsGrid({ stats, loading }: { stats: OverviewStats; loading: boolean }) {
  const fallback = loading ? t("Loading…") : "—";

  return (
    <div className="stats-grid five" aria-busy={loading || stats === null}>
      <article className="stat-card">
        <div className="stat-top">
          <span className="stat-icon">
            <TrinketIcon paint="folder" />
          </span>
          <span className="stat-tag">{t("Total items")}</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.totalItems) : "—"}
        </div>
        <div className="stat-label">{t("Library total")}</div>
        <div className="stat-sub">
          {stats
            ? t("Repository {0} MB · {1} unpushed", formatSize(stats.repositorySizeMb), formatInt(stats.unpushedItems))
            : fallback}
        </div>
      </article>

      <article className="stat-card">
        <div className="stat-top">
          <span className="stat-icon">
            <TrinketIcon paint="note" />
          </span>
          <span className="stat-tag">{t("Notes")}</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.notes.total) : "—"}
        </div>
        <div className="stat-label">{t("Unified notes")}</div>
        <div
          className="stat-sub"
          title={
            stats
              ? t("Plan {0} · Legacy daily {1}", formatInt(stats.notes.plan), formatInt(stats.notes.daily))
              : undefined
          }
        >
          {stats
            ? t("Manual {0} · Scratch {1}", formatInt(stats.notes.manual), formatInt(stats.notes.scratch))
            : fallback}
        </div>
      </article>

      <article className="stat-card">
        <div className="stat-top">
          <span className="stat-icon cool">
            <TrinketIcon paint="chat" />
          </span>
          <span className="stat-tag">{t("Conversations")}</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.conversations.total) : "—"}
        </div>
        <div className="stat-label">{t("AI conversations")}</div>
        <div
          className="stat-sub"
          title={stats ? t("Other / legacy {0}", formatInt(stats.conversations.other)) : undefined}
        >
          {stats
            ? `Claude Code ${formatInt(stats.conversations.claudeCode)} · Codex ${formatInt(stats.conversations.codex)}`
            : fallback}
        </div>
      </article>

      <article className="stat-card">
        <div className="stat-top">
          <span className="stat-icon coral">
            <TrinketIcon paint="clip" />
          </span>
          <span className="stat-tag">{t("Clips")}</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.clips.total) : "—"}
        </div>
        <div className="stat-label">{t("Clipboard records")}</div>
        <div className="stat-sub">
          {stats
            ? t("Text {0} · Images {1}", formatInt(stats.clips.text), formatInt(stats.clips.images))
            : fallback}
        </div>
      </article>

      <article className="stat-card">
        <div className="stat-top">
          <span className="stat-icon gold">
            <TrinketIcon paint="star" />
          </span>
          <span className="stat-tag">{t("Favorites")}</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.favorites) : "—"}
        </div>
        <div className="stat-label">{t("Favorites")}</div>
        <div className="stat-sub">
          {stats ? t("Across Note · Clip · Conversation") : fallback}
        </div>
      </article>
    </div>
  );
}

function RecentActivityPanel({
  recentActivity,
  status,
  loading,
  error,
  refresh,
}: {
  recentActivity: ActivityItem[];
  status: OverviewState["status"];
  loading: boolean;
  error: OverviewState["error"];
  refresh: () => Promise<void>;
}) {
  const { setPage } = usePage();
  const { setPendingOpenPath } = usePendingOpenPath();
  const [hidden, setHidden] = useState(() => readStoredFlag(ACTIVITY_HIDDEN_KEY));

  const toggleHidden = () => {
    const next = !hidden;
    setHidden(next);
    writeStoredFlag(ACTIVITY_HIDDEN_KEY, next);
  };

  const showInitialLoading = (loading || status === "idle") && recentActivity.length === 0;

  return (
    <div className="overview-grid single">
      <div className="panel flush recent-panel" data-hidden={hidden ? "true" : "false"}>
        <div className="panel-head">
          <h3>{t("Recent activity")}</h3>
          <div className="activity-tools">
            <button
              type="button"
              className="link-btn"
              onClick={() => void refresh()}
              disabled={loading}
            >
              {t("Refresh")}
            </button>
            <button
              type="button"
              className="link-btn"
              onClick={toggleHidden}
              aria-expanded={!hidden}
            >
              {hidden ? t("Show") : t("Hide")}
            </button>
          </div>
        </div>

        {error ? (
          <div className="activity-error" role="alert">
            <span>{t("Couldn't load recent activity:")} {error}</span>
            <button type="button" onClick={() => void refresh()} disabled={loading}>
              {t("Retry")}
            </button>
          </div>
        ) : null}

        {!hidden ? (
          <>
            <div className="activity-head">
              <span>{t("Time")}</span>
              <span>{t("Title")}</span>
              <span>{t("Type")}</span>
              <span>{t("Location")}</span>
              <span>{t("State")}</span>
              <span>{t("Source")}</span>
            </div>
            {recentActivity.length > 0 ? (
              <div className="activity-table">
                {recentActivity.map((item) => {
                  const chip = activityChip(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="activity-row"
                      onClick={() => {
                        setPendingOpenPath(item.path);
                        setPage(activityTarget(item.type));
                      }}
                    >
                      <span className="act-time">{formatActivityTime(item)}</span>
                      <span className="act-title" title={item.title}>
                        {item.title || t("Untitled")}
                      </span>
                      <span>
                        <span className={chip.className}>{chip.label}</span>
                      </span>
                      <span className="act-path" title={item.path}>
                        {item.path}
                      </span>
                      <span>{activityStateLabel(item.state)}</span>
                      <span>{item.source ? t(item.source) : "—"}</span>
                    </button>
                  );
                })}
              </div>
            ) : showInitialLoading ? (
              <div className="ov-activity-state" role="status">
                <span className="ui-spinner" aria-hidden="true" />
                <span>{t("Loading recent activity…")}</span>
              </div>
            ) : error ? null : (
              <EmptyState
                compact
                icon={<ClockIcon className="ico" />}
                title={t("No recent activity yet")}
                description={t("Notes, clips, conversations, and imports will appear here as you work.")}
              />
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}

export default function OverviewPage() {
  const { stats, recentActivity, cli, status, loading, error, loadOverview, refresh } =
    useOverview();

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const now = new Date();
  const headline = error ? t("Your library needs attention.") : t("Your library is in order.");

  return (
    <section className="page active" aria-busy={loading}>
      <div className="page-head">
        <div>
          <h1>
            {t("{0}. {1}", greetingFor(now), headline)}
          </h1>
          <div className="eyebrow">{t("OVERVIEW ·")} {formatEyebrowDate(now)}</div>
        </div>
        <div className="page-head-actions">
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={loading}
            onClick={() => void refresh()}
          >
            {t("Refresh")}
          </Button>
        </div>
      </div>

      <OnboardingCard stats={stats} />
      <CliWarning cli={cli} />
      <QuickNotePanel />
      <StatsGrid stats={stats} loading={loading} />
      <RecentActivityPanel
        recentActivity={recentActivity}
        status={status}
        loading={loading}
        error={error}
        refresh={refresh}
      />
    </section>
  );
}
