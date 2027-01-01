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
} from "../hooks";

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
  const weekday = WEEKDAY_NAMES[date.getDay()];
  const month = MONTH_NAMES[date.getMonth()];
  return `${weekday}, ${date.getDate()} ${month} ${date.getFullYear()}`.toUpperCase();
}

function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function deriveQuickNoteTitle(content: string): string {
  const firstLine = content
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, "").trim())
    .find(Boolean);
  return (firstLine || "Quick note").slice(0, 60);
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  const text = String(error);
  return text || "Unknown error";
}

function activityChip(item: ActivityItem): { className: string; label: string } {
  switch (item.type) {
    case "note":
      if (item.path.startsWith("notes/scratch/") || item.source.toLowerCase() === "scratch") {
        return { className: "chip chip-scratch", label: "Note" };
      }
      return { className: "chip chip-note", label: "Note" };
    case "plan":
      return { className: "chip chip-plan", label: "Plan" };
    case "conversation":
      return { className: "chip chip-conv", label: "Conversation" };
    case "clip":
      return { className: "chip chip-clip", label: "Clip" };
    case "import":
      return { className: "chip chip-import", label: "Import" };
    case "config":
      return { className: "chip chip-config", label: "Config" };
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
  return state.charAt(0).toUpperCase() + state.slice(1);
}

function describeRemote(remote: string): string {
  const trimmed = remote.trim();
  if (!trimmed) return "Backed up to Git";
  const scpMatch = trimmed.match(/^(?:ssh:\/\/)?[^@\s]+@([^:/]+)[:/]/i);
  if (scpMatch) return `Backed up to Git · ${scpMatch[1]}`;
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname) return `Backed up to Git · ${parsed.hostname}`;
  } catch {
    /* Fall back to the plain summary when the remote is not a URL. */
  }
  return "Backed up to Git";
}

function joinLabels(labels: string[]): string {
  if (labels.length <= 1) return labels[0] ?? "";
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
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

  const openSettings = () => setPage("settings");

  const handleEnableClipboard = async () => {
    if (clipboardStarting) return;
    setClipboardStarting(true);
    try {
      await startClipboardWatch();
      showToast("Clipboard capture enabled", { tone: "success" });
    } catch (error) {
      showToast(`Could not enable clipboard capture: ${errorText(error)}`, {
        tone: "error",
        duration: 4800,
      });
    } finally {
      setClipboardStarting(false);
    }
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
      title: "Installation complete",
      description: "GitMemo is set up and ready to use",
      done: true,
    },
    {
      id: "save",
      title: "Do your first /save",
      description: "Claude Code, Cursor, or Codex captured a session",
      done: (stats?.conversations.total ?? 0) > 0,
    },
    {
      id: "clipboard",
      title: "Enable clipboard capture",
      description: clipboardOn
        ? "Clipboard capture is on · copied text (20+ chars) is auto-saved"
        : "Auto-save copied text (20+ chars)",
      done: clipboardDone,
      action: {
        label: clipboardStarting ? "Starting…" : "Enable",
        onClick: () => void handleEnableClipboard(),
        disabled: clipboardStarting,
      },
    },
    {
      id: "remote",
      title: "Connect a Git remote",
      description: remoteDone
        ? describeRemote(remote)
        : gitStatusStatus === "error"
          ? "Couldn't load Git status · review Sync settings"
          : "Connect a remote repository to back up your library",
      done: remoteDone,
      action: { label: "Sync settings", onClick: openSettings },
    },
    {
      id: "editor",
      title: "Configure editor integration",
      description: editorsDone
        ? `${joinLabels(connectedEditors)} connected`
        : integrationsStatus === "error"
          ? "Couldn't load editor integrations · open Settings"
          : "Connect Claude Code, Cursor, or Codex to capture sessions",
      done: editorsDone,
      action: { label: "Open settings", onClick: openSettings },
    },
  ];

  const doneCount = items.filter((item) => item.done).length;
  const allDone = doneCount === items.length;
  const remaining = items.length - doneCount;
  const progressText = allDone
    ? "All done! Every setup step is complete."
    : `${remaining} step${remaining === 1 ? "" : "s"} left to finish setting up GitMemo.`;

  if (skipped || allDone) return null;

  const handleSkip = () => {
    setSkipped(true);
    writeStoredFlag(ONBOARDING_SKIPPED_KEY, true);
    showToast("Onboarding checklist skipped");
  };

  return (
    <div className="onboard-card">
      <div className="onboard-head">
        <div>
          <h3>
            Get started with GitMemo{" "}
            <span className="chip chip-local" style={{ verticalAlign: "middle" }}>
              {allDone ? "All done!" : `${doneCount} of ${items.length} done`}
            </span>
          </h3>
          <p>{progressText}</p>
        </div>
        <button type="button" className="link-btn" onClick={handleSkip}>
          Skip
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
    </div>
  );
}

function CliWarning({ cli }: { cli: CliState }) {
  const { setPage } = usePage();
  const { showToast } = useToast();
  const [dismissed, setDismissed] = useState(() => readStoredFlag(CLI_DISMISSED_KEY));

  if (dismissed || !cli) return null;
  if (cli.status !== "outdated" && cli.status !== "not-installed") return null;

  const version = cli.installedVersion
    ? cli.installedVersion.startsWith("v")
      ? cli.installedVersion
      : `v${cli.installedVersion}`
    : "unknown version";
  const heading =
    cli.status === "outdated"
      ? `GitMemo CLI ${version} is below the minimum supported version (${cli.minRequiredVersion}).`
      : `GitMemo CLI is not installed (minimum supported version ${cli.minRequiredVersion}).`;
  const detail =
    cli.status === "outdated"
      ? "Update to keep /save and capture working."
      : "Install it to keep /save and capture working.";

  const handleDismiss = () => {
    setDismissed(true);
    writeStoredFlag(CLI_DISMISSED_KEY, true);
    showToast("CLI warning dismissed");
  };

  return (
    <div className="cli-warning" role="status">
      <ConfigIcon className="ico" />
      <span>
        <strong>{heading}</strong> {detail}
      </span>
      <Button variant="soft" size="sm" onClick={() => setPage("settings")}>
        Open settings
      </Button>
      <button type="button" className="link-btn" style={{ fontSize: 10 }} onClick={handleDismiss}>
        Dismiss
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
      showToast("Quick note content is required", { tone: "error" });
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
        showToast(`Quick note updated · ${nextPath}`, { tone: "success" });
      } else {
        const result = await createNote({
          title: deriveQuickNoteTitle(content),
          content,
          kind: "scratch",
        });
        setSavedPath(result.path);
        showToast(`Quick note saved · ${result.path}`, { tone: "success" });
      }
    } catch (error) {
      showToast(`Could not save quick note: ${errorText(error)}`, { tone: "error" });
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
        showToast("Draft cleared");
      } else {
        event.currentTarget.blur();
      }
    }
  };

  const handleInsertTemplate = () => {
    if (draft.trim()) {
      showToast("Clear the draft before inserting the template");
      return;
    }
    setDraft(QUICK_NOTE_TEMPLATE);
    showToast("Template inserted");
    scheduleFocusAtEnd();
  };

  const handlePasteClipboard = async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.clipboard ||
      typeof navigator.clipboard.readText !== "function"
    ) {
      showToast("Clipboard access is not available", { tone: "error" });
      return;
    }
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      showToast("Could not read the clipboard", { tone: "error" });
      return;
    }
    if (!text.trim()) {
      showToast("Clipboard is empty", { tone: "error" });
      return;
    }
    const hadDraft = draft.trim().length > 0;
    setDraft((prev) => {
      const trimmed = prev.replace(/\s+$/, "");
      return trimmed ? `${trimmed}\n\n${text}` : text;
    });
    showToast(hadDraft ? "Clipboard text appended" : "Clipboard text pasted");
    scheduleFocusAtEnd();
  };

  const handleNew = () => {
    setDraft("");
    setSavedPath(null);
    showToast("New quick note started");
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
        <h3>Quick note</h3>
        <div className="qn-head-tools">
          {!collapsed ? <span className="qn-hint">⌘S saves · Esc clears</span> : null}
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
                Save
              </Button>
              {savedPath ? (
                <Button
                  variant="forest"
                  size="sm"
                  trailingIcon={<ArrowRightIcon className="ico" />}
                  onClick={() => setPage("notes")}
                >
                  Open in Notes
                </Button>
              ) : null}
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<NoteIcon className="ico" />}
                onClick={handleInsertTemplate}
              >
                Insert template
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<ClipIcon className="ico" />}
                onClick={() => void handlePasteClipboard()}
              >
                Paste clipboard
              </Button>
              <Button
                variant="soft"
                size="sm"
                leadingIcon={<PlusIcon className="ico" />}
                onClick={handleNew}
              >
                New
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
            <span>{collapsed ? "Expand" : "Collapse"}</span>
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
            placeholder="Write a quick note. The first line becomes the title; it saves as a scratch note in Notes."
            aria-label="Quick note"
          />
        </div>
        {savedPath ? (
          <div className="qn-path">
            <NoteIcon className="ico" />
            <code>{savedPath}</code>
            <span>Saved as Scratch note</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function StatsGrid({ stats, loading }: { stats: OverviewStats; loading: boolean }) {
  const fallback = loading ? "Loading…" : "—";

  return (
    <div className="stats-grid five" aria-busy={loading || stats === null}>
      <article className="stat-card">
        <div className="stat-top">
          <span className="stat-icon">
            <TrinketIcon paint="folder" />
          </span>
          <span className="stat-tag">Total items</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.totalItems) : "—"}
        </div>
        <div className="stat-label">Library total</div>
        <div className="stat-sub">
          {stats
            ? `Repository ${formatSize(stats.repositorySizeMb)} MB · ${formatInt(stats.unpushedItems)} unpushed`
            : fallback}
        </div>
      </article>

      <article className="stat-card">
        <div className="stat-top">
          <span className="stat-icon">
            <TrinketIcon paint="note" />
          </span>
          <span className="stat-tag">Notes</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.notes.total) : "—"}
        </div>
        <div className="stat-label">Unified notes</div>
        <div
          className="stat-sub"
          title={
            stats
              ? `Plan ${formatInt(stats.notes.plan)} · Legacy daily ${formatInt(stats.notes.daily)}`
              : undefined
          }
        >
          {stats
            ? `Manual ${formatInt(stats.notes.manual)} · Scratch ${formatInt(stats.notes.scratch)}`
            : fallback}
        </div>
      </article>

      <article className="stat-card">
        <div className="stat-top">
          <span className="stat-icon cool">
            <TrinketIcon paint="chat" />
          </span>
          <span className="stat-tag">Conversations</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.conversations.total) : "—"}
        </div>
        <div className="stat-label">AI conversations</div>
        <div
          className="stat-sub"
          title={stats ? `Other / legacy ${formatInt(stats.conversations.other)}` : undefined}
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
          <span className="stat-tag">Clips</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.clips.total) : "—"}
        </div>
        <div className="stat-label">Clipboard records</div>
        <div className="stat-sub">
          {stats
            ? `Text ${formatInt(stats.clips.text)} · Images ${formatInt(stats.clips.images)}`
            : fallback}
        </div>
      </article>

      <article className="stat-card">
        <div className="stat-top">
          <span className="stat-icon gold">
            <TrinketIcon paint="star" />
          </span>
          <span className="stat-tag">Favorites</span>
        </div>
        <div className={`stat-num${stats ? "" : " ov-placeholder"}`}>
          {stats ? formatInt(stats.favorites) : "—"}
        </div>
        <div className="stat-label">Favorites</div>
        <div className="stat-sub">
          {stats ? "Across Note · Clip · Conversation" : fallback}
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
          <h3>Recent activity</h3>
          <div className="activity-tools">
            <button
              type="button"
              className="link-btn"
              onClick={() => void refresh()}
              disabled={loading}
            >
              Refresh
            </button>
            <button
              type="button"
              className="link-btn"
              onClick={toggleHidden}
              aria-expanded={!hidden}
            >
              {hidden ? "Show" : "Hide"}
            </button>
          </div>
        </div>

        {error ? (
          <div className="activity-error" role="alert">
            <span>Couldn't load recent activity: {error}</span>
            <button type="button" onClick={() => void refresh()} disabled={loading}>
              Retry
            </button>
          </div>
        ) : null}

        {!hidden ? (
          <>
            <div className="activity-head">
              <span>Time</span>
              <span>Title</span>
              <span>Type</span>
              <span>Location</span>
              <span>State</span>
              <span>Source</span>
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
                      <span className="act-time">{item.timeLabel || "—"}</span>
                      <span className="act-title" title={item.title}>
                        {item.title || "Untitled"}
                      </span>
                      <span>
                        <span className={chip.className}>{chip.label}</span>
                      </span>
                      <span className="act-path" title={item.path}>
                        {item.path}
                      </span>
                      <span>{activityStateLabel(item.state)}</span>
                      <span>{item.source || "—"}</span>
                    </button>
                  );
                })}
              </div>
            ) : showInitialLoading ? (
              <div className="ov-activity-state" role="status">
                <span className="ui-spinner" aria-hidden="true" />
                <span>Loading recent activity…</span>
              </div>
            ) : error ? null : (
              <EmptyState
                compact
                icon={<ClockIcon className="ico" />}
                title="No recent activity yet"
                description="Notes, clips, conversations, and imports will appear here as you work."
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
  const headline = error ? "Your library needs attention." : "Your library is in order.";

  return (
    <section className="page active" aria-busy={loading}>
      <div className="page-head">
        <div>
          <h1>
            {greetingFor(now)}. {headline}
          </h1>
          <div className="eyebrow">OVERVIEW · {formatEyebrowDate(now)}</div>
        </div>
        <div className="page-head-actions">
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon className="ico" />}
            loading={loading}
            onClick={() => void refresh()}
          >
            Refresh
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
