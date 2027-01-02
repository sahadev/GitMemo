import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon, RefreshIcon, TrinketIcon } from "../ui";
import {
  useAppMeta,
  useGitSync,
  useOverview,
  usePage,
  useRuntime,
  useSettingsSection,
  useSidebar,
  useToast,
  useUnread,
} from "../../hooks";
import type { PageId } from "../../stores";
import logo from "../../assets/logo.svg";
import { t } from "../../i18n";

const integerFormat = new Intl.NumberFormat("en-US");

const MORE_PAGES: Array<{ id: PageId; label: string; icon: ReactNode; countKey?: "imports" | "config" }> = [
  { id: "imports", label: t("Imports"), icon: <TrinketIcon paint="import" />, countKey: "imports" },
  { id: "config", label: t("Editor config"), icon: <TrinketIcon paint="config" /> },
  { id: "localfiles", label: t("Local files"), icon: <TrinketIcon paint="folder" /> },
  { id: "vault", label: t("Vault"), icon: <TrinketIcon paint="vault" /> },
  { id: "settings", label: t("Settings"), icon: <TrinketIcon paint="settings" /> },
];

export default function Sidebar() {
  const { page, setPage } = usePage();
  const { sidebarCollapsed, toggleSidebar } = useSidebar();
  const { stats, storage, loading } = useOverview();
  const { gitStatus, syncState, syncing, syncMessage, syncNow } = useGitSync();
  const { counts: unreadCounts } = useUnread();
  const { showToast } = useToast();
  const { appMeta, status: appMetaStatus, loadAppMeta } = useAppMeta();
  const { updateCheck, updateCheckStatus, checkForUpdates } = useRuntime();
  const { openSettingsSection } = useSettingsSection();
  const [moreOpen, setMoreOpen] = useState(false);
  const [collapsedMoreOpen, setCollapsedMoreOpen] = useState(false);

  const notesCount = stats?.notes.total ?? 0;
  const conversationsCount = stats?.conversations.total ?? 0;
  const clipsCount = stats?.clips.total ?? 0;
  const favoritesCount = stats?.favorites ?? 0;
  const importsCount = stats?.imports ?? 0;
  const unpushed = gitStatus?.unpushed ?? stats?.unpushedItems ?? 0;
  const branch = gitStatus?.branch || "main";
  const syncFailed = syncState === "failed";
  const syncHead = syncing ? t("Syncing…") : syncFailed ? t("Sync failed") : unpushed > 0 ? t("{0} unpushed", unpushed) : t("Synced to Git");
  const repoSize = stats?.repositorySizeMb ?? 0;
  const clipsUsed = storage?.clipsUsedGb ?? 0;
  const clipsQuota = storage?.clipsQuotaGb ?? 4;
  const quotaPercent = clipsQuota > 0 ? Math.min(100, Math.round((clipsUsed / clipsQuota) * 100)) : 0;

  const activeMoreOpen = sidebarCollapsed ? collapsedMoreOpen : moreOpen;

  useEffect(() => {
    setCollapsedMoreOpen(false);
    setMoreOpen(false);
  }, [page, sidebarCollapsed]);

  useEffect(() => {
    if (appMetaStatus === "idle") void loadAppMeta();
  }, [appMetaStatus, loadAppMeta]);

  useEffect(() => {
    if (updateCheckStatus === "idle") void checkForUpdates();
  }, [updateCheckStatus, checkForUpdates]);

  const navButton = (id: PageId, label: string, icon: ReactNode, count?: string, unreadCount?: number) => (
    <button
      type="button"
      className={`nav-item${page === id ? " active" : ""}`}
      onClick={() => {
        setCollapsedMoreOpen(false);
        setMoreOpen(false);
        setPage(id);
      }}
      title={label}
    >
      {icon}
      <span>{label}</span>
      {count !== undefined ? <span className="nav-count">{count}</span> : null}
      {unreadCount && unreadCount > 0 ? (
        <span className="nav-unread" title={t("{0} unread", unreadCount)}>
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : null}
    </button>
  );

  return (
    <>
      <button
        className="sidebar-toggle"
        type="button"
        title={sidebarCollapsed ? t("Expand sidebar") : t("Collapse sidebar")}
        aria-label={sidebarCollapsed ? t("Expand sidebar") : t("Collapse sidebar")}
        onClick={() => {
          if (sidebarCollapsed) setCollapsedMoreOpen(false);
          toggleSidebar();
        }}
      >
        <ChevronLeftIcon className="ico" />
      </button>
      <aside className="sidebar">
        <div className="side-brand">
          <div className="logo-mark small" aria-hidden="true"><img src={logo} alt="" /></div>
          <div className="side-brand-copy">
            <div className="wordmark">{t("GitMemo")}<span>.</span></div>
            <small>{t("Memory library")}</small>
          </div>
        </div>
        <nav>
          <div className="nav-group">
            <div className="nav-label">{t("Library")}</div>
            {navButton("overview", t("Overview"), <TrinketIcon paint="home" />)}
            {navButton("notes", t("Notes"), <TrinketIcon paint="note" />, loading ? undefined : integerFormat.format(notesCount), unreadCounts.notes ?? 0)}
            {navButton("conversations", t("Conversations"), <TrinketIcon paint="chat" />, loading ? undefined : integerFormat.format(conversationsCount), unreadCounts.conversations ?? 0)}
            {navButton("clips", t("Clips"), <TrinketIcon paint="clip" />, loading ? undefined : integerFormat.format(clipsCount))}
            {navButton("favorites", t("Favorites"), <TrinketIcon paint="star" />, loading ? undefined : integerFormat.format(favoritesCount))}
          </div>
          <div className="nav-group">
            <button
              className="nav-more-toggle"
              type="button"
              aria-expanded={activeMoreOpen}
              onClick={() => {
                if (sidebarCollapsed) setCollapsedMoreOpen((open) => !open);
                else setMoreOpen((open) => !open);
              }}
            >
              <TrinketIcon paint="more" />
              <span>{t("More")}</span>
              <ChevronRightIcon className="ico chev" />
            </button>
            {activeMoreOpen ? (
              <div className="nav-more-items">
                {MORE_PAGES.map((entry) => {
                  const count =
                    entry.id === "imports" && !loading
                      ? integerFormat.format(importsCount)
                      : undefined;
                  return (
                    <span key={entry.id}>{navButton(entry.id, entry.label, entry.icon, count)}</span>
                  );
                })}
              </div>
            ) : null}
          </div>
        </nav>
        <div className="side-bottom">
          <div className="sync-card">
            <div className="sync-head">
              <span className="dot" style={syncFailed ? { background: "#E76F51", boxShadow: "0 0 0 3px rgba(231,111,81,.18)" } : undefined} />
              <span>{syncHead}</span>
              <span className="branch">{branch}</span>
            </div>
            <div className="sync-meta">
              {syncFailed && syncMessage
                ? syncMessage
                : t("{0} unpushed · dirty {1} · {2} MB", unpushed, gitStatus?.dirtyFiles ?? 0, repoSize)}
            </div>
            <button
              className="sync-btn"
              type="button"
              disabled={syncing}
              onClick={() => {
                void syncNow().then((result) => {
                  if (result) showToast(result.message || (result.ok ? t("Synced") : t("Sync failed")));
                }).catch((cause) => showToast(String(cause), { tone: "error" }));
              }}
            >
              <RefreshIcon className="ico" />
              <span>{syncing ? t("Syncing…") : t("Sync now")}</span>
            </button>
            {syncFailed || (gitStatus && gitStatus.behind > 0) ? (
              <button className="link-btn" type="button" style={{ marginTop: 8, fontSize: 9.5, color: "#E9B5A6" }} onClick={() => openSettingsSection("sync")}>
                {t("View sync details")}
              </button>
            ) : null}
            <div className="quota">
              <div>
                <span>{t("Clips storage")}</span>
                <strong>{clipsUsed} / {clipsQuota} GB</strong>
              </div>
              <div className="quota-bar"><i style={{ width: `${quotaPercent}%` }} /></div>
            </div>
          </div>
          <button className="side-version" type="button" onClick={() => openSettingsSection("about")}>
            {updateCheck?.available ? <span className="upd" title={t("Update available")} /> : null}
            <span>{`GitMemo v${appMeta?.version ?? "2.0.0-beta.1"}`}</span>
            <small>{updateCheck?.available ? t("Update available") : (appMeta?.version ?? "").includes("beta") ? t("Beta") : t("Release")}</small>
          </button>
        </div>
      </aside>
    </>
  );
}
