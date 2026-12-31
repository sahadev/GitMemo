import type { UnreadCounts, UnreadSnapshot } from "../types/data";
import { invokeCommand } from "./invoke";

/** Snapshot unread counts by folder plus the unread relative paths. */
export async function getUnreadState(): Promise<UnreadSnapshot> {
  return invokeCommand<UnreadSnapshot>("get_unread_state");
}

/** Snapshot unread counts by folder plus the total unread count. */
export async function getUnreadCounts(): Promise<UnreadCounts> {
  return invokeCommand<UnreadCounts>("get_unread_counts");
}

/** Mark one library-relative path as read. */
export async function markRead(path: string): Promise<void> {
  return invokeCommand<void>("mark_read", { path });
}

/** Mark every tracked Markdown file in a top-level folder as read. */
export async function markFolderRead(folder: string): Promise<void> {
  return invokeCommand<void>("mark_folder_read", { folder });
}
