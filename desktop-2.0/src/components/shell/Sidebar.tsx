import { useEffect, useState, type ReactNode } from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChatIcon,
  ClipIcon,
  ConfigIcon,
  FilesIcon,
  HomeIcon,
  ImportIcon,
  MoreIcon,
  NoteIcon,
  RefreshIcon,
  SettingsIcon,
  StarIcon,
  VaultIcon,
} from "../ui";
import { useGitSync, useOverview, usePage, useSidebar, useToast, useUnread } from "../../hooks";
import type { PageId } from "../../stores";
import logo from "../../assets/logo.svg";

const integerFormat = new Intl.NumberFormat("en-US");

const MORE_PAGES: Array<{ id: PageId; label: string; icon: ReactNode; countKey?: "imports" | "config" }> = [
  { id: "imports", label: "Imports", icon: <ImportIcon className="ico" />, countKey: "imports" },
  { id: "config", label: "Editor config", icon: <ConfigIcon className="ico" /> },
  { id: "localfiles", label: "Local files", icon: <FilesIcon className="ico" /> },
  { id: "vault", label: "Vault", icon: <VaultIcon className="ico" /> },
  { id: "settings", label: "Settings", icon: <SettingsIcon className="ico" /> },
];

export default function Sidebar() {
  const { page, setPage } = usePage();
  const { sidebarCollapsed, toggleSidebar } = useSidebar();
  const { stats, storage, loading } = useOverview();
  const { gitStatus, syncState, syncing, syncMessage, syncNow } = useGitSync();
  const { counts: unreadCounts } = useUnread();
  const { showToast } = useToast();
  const [moreOpen, setMoreOpen] = useState(true);
  const [collapsedMoreOpen, setCollapsedMoreOpen] = useState(false);

  const notesCount = stats?.notes.total ?? 0;
  const conversationsCount = stats?.conversations.total ?? 0;
  const clipsCount = stats?.clips.total ?? 0;
  const favoritesCount = stats?.favorites ?? 0;
  const importsCount = stats?.imports ?? 0;
  const unpushed = gitStatus?.unpushed ?? stats?.unpushedItems ?? 0;
  const branch = gitStatus?.branch || "main";
  const syncFailed = syncState === "failed";
  const syncHead = syncing ? "Syncing…" : syncFailed ? "Sync failed" : unpushed > 0 ? `${unpushed} unpushed` : "Synced to Git";
  const repoSize = stats?.repositorySizeMb ?? 0;
  const clipsUsed = storage?.clipsUsedGb ?? 0;
  const clipsQuota = storage?.clipsQuotaGb ?? 4;
  const quotaPercent = clipsQuota > 0 ? Math.min(100, Math.round((clipsUsed / clipsQuota) * 100)) : 0;

  const activeMoreOpen = sidebarCollapsed ? collapsedMoreOpen : moreOpen;

  useEffect(() => {
    setCollapsedMoreOpen(false);
  }, [page, sidebarCollapsed]);

  const navButton = (id: PageId, label: string, icon: ReactNode, count?: string, unreadCount?: number) => (
    <button
      type="button"
      className={`nav-item${page === id ? " active" : ""}`}
      onClick={() => {
        setCollapsedMoreOpen(false);
        setPage(id);
      }}
      title={label}
    >
      {icon}
      <span>{label}</span>
      {count !== undefined ? <span className="nav-count">{count}</span> : null}
      {unreadCount && unreadCount > 0 ? (
        <span className="nav-unread" title={`${unreadCount} unread`}>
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
        title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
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
            <div className="wordmark">GitMemo<span>.</span></div>
            <small>Memory library</small>
          </div>
        </div>
        <nav>
          <div className="nav-group">
            <div className="nav-label">Library</div>
            {navButton("overview", "Overview", <HomeIcon className="ico" />)}
            {navButton("notes", "Notes", <NoteIcon className="ico" />, loading ? undefined : integerFormat.format(notesCount), unreadCounts.notes ?? 0)}
            {navButton("conversations", "Conversations", <ChatIcon className="ico" />, loading ? undefined : integerFormat.format(conversationsCount), unreadCounts.conversations ?? 0)}
            {navButton("clips", "Clips", <ClipIcon className="ico" />, loading ? undefined : integerFormat.format(clipsCount))}
            {navButton("favorites", "Favorites", <StarIcon className="ico" />, loading ? undefined : integerFormat.format(favoritesCount))}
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
              <MoreIcon className="ico" />
              <span>More</span>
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
                : `${unpushed} unpushed · dirty ${gitStatus?.dirtyFiles ?? 0} · ${repoSize} MB`}
            </div>
            <button
              className="sync-btn"
              type="button"
              disabled={syncing}
              onClick={() => {
                void syncNow().then((result) => {
                  if (result) showToast(result.message || (result.ok ? "Synced" : "Sync failed"));
                }).catch((cause) => showToast(String(cause), { tone: "error" }));
              }}
            >
              <RefreshIcon className="ico" />
              <span>{syncing ? "Syncing…" : "Sync now"}</span>
            </button>
            {syncFailed || (gitStatus && gitStatus.behind > 0) ? (
              <button className="link-btn" type="button" style={{ marginTop: 8, fontSize: 9.5, color: "#E9B5A6" }} onClick={() => setPage("settings")}>
                View sync details
              </button>
            ) : null}
            <div className="quota">
              <div>
                <span>Clips storage</span>
                <strong>{clipsUsed} / {clipsQuota} GB</strong>
              </div>
              <div className="quota-bar"><i style={{ width: `${quotaPercent}%` }} /></div>
            </div>
          </div>
          <button className="side-version" type="button" onClick={() => setPage("settings")}>
            <span className="upd" />
            <span>GitMemo v2.0.0</span>
            <small>Release</small>
          </button>
        </div>
      </aside>
    </>
  );
}
