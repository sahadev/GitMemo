import { isValidElement, type ReactNode } from "react";
import {
  ArrowIcon,
  ArrowRightIcon,
  BackIcon,
  ChatIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipIcon,
  ClockIcon,
  ConfigIcon,
  CopyIcon,
  EditIcon,
  ExpandIcon,
  ExportIcon,
  ExternalIcon,
  EyeIcon,
  FilesIcon,
  FolderIcon,
  GitHubIcon,
  HomeIcon,
  ImportIcon,
  LockIcon,
  MoreIcon,
  NoteIcon,
  PlusIcon,
  RefreshIcon,
  SaveIcon,
  SearchIcon,
  SettingsIcon,
  SplitIcon,
  StarIcon,
  TrashIcon,
  VaultIcon,
  XIcon,
} from "./icons";
import { TrinketIcon } from "./trinkets";

const PAINT_BY_ICON = new Map<unknown, string>([
  [HomeIcon, "home"],
  [NoteIcon, "note"],
  [ChatIcon, "chat"],
  [ClipIcon, "clip"],
  [StarIcon, "star"],
  [MoreIcon, "more"],
  [ImportIcon, "import"],
  [ConfigIcon, "config"],
  [FolderIcon, "folder"],
  [FilesIcon, "folder"],
  [VaultIcon, "vault"],
  [SettingsIcon, "settings"],
  [LockIcon, "lock"],
  [CopyIcon, "copy"],
  [CheckIcon, "check"],
  [ExternalIcon, "external"],
  [ArrowRightIcon, "arrow-right"],
  [ArrowIcon, "arrow-right"],
  [BackIcon, "back"],
  [XIcon, "x"],
  [ChevronDownIcon, "chevron-down"],
  [ChevronLeftIcon, "chevron-left"],
  [ChevronRightIcon, "chevron-right"],
  [SearchIcon, "search"],
  [PlusIcon, "plus"],
  [EditIcon, "edit"],
  [TrashIcon, "trash"],
  [RefreshIcon, "refresh"],
  [SaveIcon, "save"],
  [EyeIcon, "eye"],
  [ExpandIcon, "expand"],
  [SplitIcon, "split"],
  [ClockIcon, "clock"],
  [ExportIcon, "export"],
  [GitHubIcon, "github"],
]);

/**
 * Swap a line icon for its painted Trinket counterpart in featured slots.
 * Unknown children (e.g. a spinner) are returned untouched.
 */
export function asFeaturedIcon(icon: ReactNode): ReactNode {
  if (isValidElement(icon)) {
    const paint = PAINT_BY_ICON.get(icon.type);
    if (paint) return <TrinketIcon paint={paint} />;
  }
  return icon;
}
