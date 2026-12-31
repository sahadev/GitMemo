import type { CommitResult } from "../types/data";
import { invokeCommand } from "./invoke";

/** Commit staged worktree changes to the local Git repository (no push). */
export async function commitLibraryChanges(message: string): Promise<CommitResult> {
  return invokeCommand<CommitResult>("commit_library_changes", { message });
}
