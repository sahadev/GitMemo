import { useEffect } from "react";
import "./DataCheckPage.css";
import { Badge, Button, RefreshIcon } from "./components/ui";
import { useOverview } from "./hooks";
import { useDataStore } from "./stores";

const integerFormat = new Intl.NumberFormat("en-US");

function formatInt(value: number | null | undefined): string {
  return typeof value === "number" ? integerFormat.format(value) : "—";
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function SharedStateProbe() {
  const { stats, loadedAt, status } = useOverview();
  return (
    <span className="dc-probe" title="A second component subscribing to the same useOverview() hook">
      Consumer B · {status} · totalItems {formatInt(stats?.totalItems)} · loaded {formatDateTime(loadedAt)}
    </span>
  );
}

function kindTone(kind: string) {
  switch (kind) {
    case "note":
      return "note" as const;
    case "plan":
      return "plan" as const;
    case "conversation":
      return "conversation" as const;
    case "clip":
      return "clip" as const;
    case "import":
      return "import" as const;
    case "config":
      return "config" as const;
    default:
      return "neutral" as const;
  }
}

export default function DataCheckPage() {
  const { stats, recentActivity, storage, cli, meta, status, loading, error, loadedAt, refresh } = useOverview();
  const loadOverview = useDataStore((state) => state.loadOverview);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const hasData = stats !== null;
  const clipsPercent =
    storage && storage.clipsQuotaGb > 0
      ? Math.min(100, Math.round((storage.clipsUsedGb / storage.clipsQuotaGb) * 100))
      : 0;

  return (
    <main className="dc-page">
      <header className="dc-header" data-tauri-drag-region>
        <div className="dc-heading">
          <div className="logo-mark small" aria-hidden="true">G</div>
          <div>
            <h1>Data verification</h1>
            <p className="dc-eyebrow">OVERVIEW · LIVE LOCAL LIBRARY</p>
          </div>
        </div>
        <div className="dc-actions">
          <SharedStateProbe />
          <Button
            variant="soft"
            size="sm"
            leadingIcon={<RefreshIcon />}
            loading={loading}
            onClick={() => void refresh()}
          >
            Refresh
          </Button>
        </div>
      </header>

      {error ? (
        <div className="dc-error" role="alert">
          <span><strong>Could not read local data:</strong> {error}</span>
          <Button variant="soft" size="sm" onClick={() => void refresh()}>Retry</Button>
        </div>
      ) : null}

      <section className="dc-source" aria-label="Data source">
        <div>
          <span className="dc-label">Sync directory</span>
          <code>{meta?.syncDir ?? "—"}</code>
        </div>
        <div>
          <span className="dc-label">Index database</span>
          <code>{meta?.indexDb ?? "—"}</code>
        </div>
        <div className="dc-source-inline">
          <span><span className="dc-label">Indexed documents</span> <strong>{formatInt(meta?.indexedDocuments)}</strong></span>
          <span><span className="dc-label">Computed at</span> <strong>{formatDateTime(meta?.computedAt)}</strong></span>
          <span><span className="dc-label">Store loaded</span> <strong>{formatDateTime(loadedAt)}</strong></span>
          <Badge tone={status === "ready" ? "success" : status === "error" ? "danger" : "neutral"}>{status}</Badge>
        </div>
      </section>

      {!hasData && !error ? (
        <section className="dc-loading">Reading the local GitMemo index…</section>
      ) : null}

      {hasData ? (
        <>
          <section className="dc-stats" aria-label="Computed statistics">
            <article className="dc-card">
              <span className="dc-card-tag">Total items</span>
              <strong className="dc-num">{formatInt(stats.totalItems)}</strong>
              <span className="dc-card-label">Library total</span>
              <span className="dc-card-sub">Repository {stats.repositorySizeMb} MB · {stats.unpushedItems} unpushed</span>
            </article>
            <article className="dc-card">
              <span className="dc-card-tag">Notes</span>
              <strong className="dc-num">{formatInt(stats.notes.total)}</strong>
              <span className="dc-card-label">Unified notes</span>
              <span className="dc-card-sub">Manual {formatInt(stats.notes.manual)} · Scratch {formatInt(stats.notes.scratch)}</span>
              <span className="dc-card-extra">Plan {formatInt(stats.notes.plan)} · Legacy daily {formatInt(stats.notes.daily)}</span>
            </article>
            <article className="dc-card">
              <span className="dc-card-tag">Conversations</span>
              <strong className="dc-num">{formatInt(stats.conversations.total)}</strong>
              <span className="dc-card-label">AI conversations</span>
              <span className="dc-card-sub">Claude Code {formatInt(stats.conversations.claudeCode)} · Codex {formatInt(stats.conversations.codex)}</span>
              <span className="dc-card-extra">Other / legacy {formatInt(stats.conversations.other)}</span>
            </article>
            <article className="dc-card">
              <span className="dc-card-tag">Clips</span>
              <strong className="dc-num">{formatInt(stats.clips.total)}</strong>
              <span className="dc-card-label">Clipboard records</span>
              <span className="dc-card-sub">Text {formatInt(stats.clips.text)} · Images {formatInt(stats.clips.images)}</span>
              <span className="dc-card-extra">Image clips = *-screenshot.md</span>
            </article>
            <article className="dc-card">
              <span className="dc-card-tag">Favorites</span>
              <strong className="dc-num">{formatInt(stats.favorites)}</strong>
              <span className="dc-card-label">Favorites</span>
              <span className="dc-card-sub">favorites/items/*.json</span>
              <span className="dc-card-extra">Imports {formatInt(stats.imports)}</span>
            </article>
          </section>

          <section className="dc-grid">
            <div className="dc-panel">
              <div className="dc-panel-head">
                <h2>Calculation details</h2>
                <span className="dc-hint">All values read from SQLite index + filesystem + git</span>
              </div>
              <table className="dc-table dc-calc-table">
                <tbody>
                  <tr><th>totalItems</th><td>{formatInt(stats.totalItems)}</td><td>notes.total + conversations.total + clips.total + imports</td></tr>
                  <tr><th>notes.total</th><td>{formatInt(stats.notes.total)}</td><td>manual {formatInt(stats.notes.manual)} + scratch {formatInt(stats.notes.scratch)} + plan {formatInt(stats.notes.plan)} + daily {formatInt(stats.notes.daily)}</td></tr>
                  <tr><th>conversations.total</th><td>{formatInt(stats.conversations.total)}</td><td>claudeCode {formatInt(stats.conversations.claudeCode)} + codex {formatInt(stats.conversations.codex)} + other {formatInt(stats.conversations.other)}</td></tr>
                  <tr><th>clips.total</th><td>{formatInt(stats.clips.total)}</td><td>text {formatInt(stats.clips.text)} + images {formatInt(stats.clips.images)}</td></tr>
                  <tr><th>imports</th><td>{formatInt(stats.imports)}</td><td>documents in notes/imports/ or imports/</td></tr>
                  <tr><th>favorites</th><td>{formatInt(stats.favorites)}</td><td>JSON files in favorites/items/</td></tr>
                  <tr><th>repositorySizeMb</th><td>{stats.repositorySizeMb}</td><td>git count-objects size</td></tr>
                  <tr><th>unpushedItems</th><td>{formatInt(stats.unpushedItems)}</td><td>git ahead count</td></tr>
                </tbody>
              </table>
            </div>

            <div className="dc-side">
              <div className="dc-panel">
                <div className="dc-panel-head">
                  <h2>Clips storage</h2>
                  <span className="dc-hint">quota {storage?.clipsQuotaGb ?? "—"} GB</span>
                </div>
                <div className="dc-storage-row">
                  <strong>{storage?.clipsUsedGb ?? "—"} GB</strong>
                  <span>{clipsPercent}% of quota</span>
                </div>
                <div className="dc-bar" aria-hidden="true"><i style={{ width: `${clipsPercent}%` }} /></div>
                <div className="dc-kv">
                  <span>Text clips</span><strong>{formatInt(storage?.textClips)}</strong>
                  <span>Image clips</span><strong>{formatInt(storage?.images)}</strong>
                </div>
              </div>

              <div className="dc-panel">
                <div className="dc-panel-head">
                  <h2>CLI</h2>
                  <Badge tone={cli?.status === "ok" ? "success" : cli?.status === "outdated" ? "warning" : "neutral"}>{cli?.status ?? "unknown"}</Badge>
                </div>
                <div className="dc-kv">
                  <span>Installed</span><strong>{cli?.installedVersion ?? "not found"}</strong>
                  <span>Minimum required</span><strong>{cli?.minRequiredVersion ?? "—"}</strong>
                  <span>Latest known</span><strong>{cli?.latestVersion ?? "not checked"}</strong>
                </div>
              </div>
            </div>
          </section>

          <section className="dc-panel">
            <div className="dc-panel-head">
              <h2>Recent activity</h2>
              <span className="dc-hint">{recentActivity.length} rows · top activity_ts from index</span>
            </div>
            {recentActivity.length === 0 ? (
              <p className="dc-empty">No recent activity returned.</p>
            ) : (
              <div className="dc-activity-wrap">
                <table className="dc-table dc-activity-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Title</th>
                      <th>Type</th>
                      <th>Location</th>
                      <th>State</th>
                      <th>Source</th>
                      <th>Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentActivity.map((item) => (
                      <tr key={item.id}>
                        <td className="dc-nowrap">{item.timeLabel}</td>
                        <td className="dc-title-cell">{item.title}</td>
                        <td><Badge tone={kindTone(item.type)}>{item.type}</Badge></td>
                        <td className="dc-path-cell">{item.path}</td>
                        <td className="dc-nowrap">{item.state}</td>
                        <td className="dc-nowrap">{item.source}</td>
                        <td className="dc-nowrap dc-mono">{item.timestamp}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <details className="dc-panel dc-raw">
            <summary>Raw overview snapshot (global store)</summary>
            <pre>{JSON.stringify({ stats, recentActivity, storage, cli, meta }, null, 2)}</pre>
          </details>
        </>
      ) : null}
    </main>
  );
}
