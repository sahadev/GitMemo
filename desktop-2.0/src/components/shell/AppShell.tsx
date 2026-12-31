import { useEffect } from "react";
import PageRouter from "../../pages/PageRouter";
import { GlobalOverlays } from "../overlays";
import { useGitSync, useSidebar, useUnread } from "../../hooks";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";

export default function AppShell() {
  const { sidebarCollapsed } = useSidebar();
  const { loadGitStatus } = useGitSync();
  const { loadUnread } = useUnread();

  useEffect(() => {
    void loadGitStatus();
    void loadUnread();
  }, [loadGitStatus, loadUnread]);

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
