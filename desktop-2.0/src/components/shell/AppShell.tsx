import { useEffect } from "react";
import PageRouter from "../../pages/PageRouter";
import { GlobalOverlays } from "../overlays";
import { useClipboard, useControlCopyPasteBridge, useGitSync, useSettings, useSidebar, useUnread } from "../../hooks";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";

export default function AppShell() {
  const { sidebarCollapsed } = useSidebar();
  const { loadGitStatus } = useGitSync();
  const { loadUnread } = useUnread();
  const { watching, status: clipboardStatus, loadClipboardStatus, startClipboardWatch } = useClipboard();
  const { settings, status: settingsStatus, loadSettings } = useSettings();
  useControlCopyPasteBridge();

  useEffect(() => {
    void loadGitStatus();
    void loadUnread();
    void loadClipboardStatus();
    void loadSettings();
  }, [loadGitStatus, loadUnread, loadClipboardStatus, loadSettings]);

  useEffect(() => {
    if (settings?.clipboardAutostart && clipboardStatus && !watching) {
      void startClipboardWatch().catch(() => {});
    }
  }, [settings?.clipboardAutostart, clipboardStatus, watching, startClipboardWatch]);

  return (
    <div className={`app${sidebarCollapsed ? " sidebar-collapsed" : ""}`}>
      <Sidebar />
      <main className="main">
        <Topbar />
        <div className="pages">
          <PageRouter />
        </div>
      </main>
      <GlobalOverlays />
    </div>
  );
}
