import { RefreshIcon, SearchIcon } from "../ui";
import { formatShortcutLabel, useGitSync, useOverlayRequest, usePage, usePlatformFlags, useShortcutSettings, useToast } from "../../hooks";
import { t } from "../../i18n";

export default function Topbar() {
  const { setPage } = usePage();
  const { requestOverlay } = useOverlayRequest();
  const { syncing, syncNow } = useGitSync();
  const { showToast } = useToast();
  const shortcuts = useShortcutSettings();
  const { os } = usePlatformFlags();
  return (
    <header className="topbar">
      <button className="search-trigger" type="button" aria-haspopup="dialog" onClick={() => requestOverlay("search")}>
        <SearchIcon className="ico" />
        <span>{t("Search notes, conversations, clips…")}</span>
        <kbd>{formatShortcutLabel(shortcuts.appSearch, os)}</kbd>
      </button>
      <div className="top-actions">
        <button
          className="icon-btn"
          type="button"
          title={t("Sync")}
          disabled={syncing}
          onClick={() => {
            void syncNow()
              .then((result) => {
                if (result) showToast(result.message || (result.ok ? t("Synced") : t("Sync failed")));
              })
              .catch((cause) => showToast(String(cause), { tone: "error" }));
          }}
        >
          <RefreshIcon className="ico" />
        </button>
        <button
          className="top-note-btn"
          type="button"
          onClick={() => {
            setPage("overview");
            window.setTimeout(() => document.getElementById("quick-note-input")?.focus(), 60);
          }}
        >
          <span>＋</span>
          <span>{t("Quick note")}</span>
        </button>
      </div>
    </header>
  );
}
