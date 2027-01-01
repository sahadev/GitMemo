import { useEffect, useState, type ComponentType } from "react";
import type { PageId } from "../stores";
import ErrorBoundary from "../components/ErrorBoundary";
import { PageActiveProvider, usePage } from "../hooks";
import ConfigPage from "./ConfigPage";
import ConversationsPage from "./ConversationsPage";
import ClipsPage from "./ClipsPage";
import FavoritesPage from "./FavoritesPage";
import ImportsPage from "./ImportsPage";
import LocalFilesPage from "./LocalFilesPage";
import NotesPage from "./NotesPage";
import OverviewPage from "./OverviewPage";
import SearchPage from "./SearchPage";
import SettingsPage from "./SettingsPage";
import VaultPage from "./VaultPage";
import { t } from "../i18n";

const PAGES: Record<PageId, ComponentType> = {
  overview: OverviewPage,
  search: SearchPage,
  notes: NotesPage,
  conversations: ConversationsPage,
  clips: ClipsPage,
  favorites: FavoritesPage,
  imports: ImportsPage,
  config: ConfigPage,
  localfiles: LocalFilesPage,
  vault: VaultPage,
  settings: SettingsPage,
};

const PAGE_LABELS: Record<PageId, string> = {
  overview: t("Overview"),
  search: t("Search"),
  notes: t("Notes"),
  conversations: t("Conversations"),
  clips: t("Clips"),
  favorites: t("Favorites"),
  imports: t("Imports"),
  config: t("Editor config"),
  localfiles: t("Local files"),
  vault: t("Vault"),
  settings: t("Settings"),
};

const MAX_MOUNTED_PAGES = 4;

export default function PageRouter() {
  const { page } = usePage();
  const [mounted, setMounted] = useState<PageId[]>([page]);

  useEffect(() => {
    setMounted((previous) => {
      if (previous[previous.length - 1] === page) return previous;
      const next = [...previous.filter((entry) => entry !== page), page];
      return next.slice(-MAX_MOUNTED_PAGES);
    });
  }, [page]);

  return (
    <>
      {mounted.map((pageId) => {
        const Component = PAGES[pageId] ?? OverviewPage;
        const active = pageId === page;
        return (
          <PageActiveProvider key={pageId} active={active}>
            <div
              className="page-keepalive"
              style={{ display: active ? undefined : t("none") }}
              aria-hidden={!active}
            >
              <ErrorBoundary compact scope={PAGE_LABELS[pageId] ?? t("Page")} resetKey={pageId}>
                <Component />
              </ErrorBoundary>
            </div>
          </PageActiveProvider>
        );
      })}
    </>
  );
}
