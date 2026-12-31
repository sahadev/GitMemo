import type { ComponentType } from "react";
import type { PageId } from "../stores";
import { usePage } from "../hooks";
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

export default function PageRouter() {
  const { page } = usePage();
  const Component = PAGES[page] ?? OverviewPage;
  return <Component />;
}
