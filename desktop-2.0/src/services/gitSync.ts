import type { GitStatus, LogEntry, SyncNowResult } from "../types/data";
import { invokeCommand } from "./invoke";

/** Read git repository status for the library. */
export async function getGitStatus(): Promise<GitStatus> {
  return invokeCommand<GitStatus>("get_git_status");
}

/** Commit and (when a remote is configured) push the library. */
export async function syncNow(): Promise<SyncNowResult> {
  return invokeCommand<SyncNowResult>("sync_now");
}

/** Test the configured remote; resolves with a success message or rejects. */
export async function testRemote(): Promise<string> {
  return invokeCommand<string>("test_remote");
}

/** Read recent sync log entries (newest first). */
export async function getSyncLogs(): Promise<LogEntry[]> {
  return invokeCommand<LogEntry[]>("get_sync_logs");
}

/** Clear all sync logs; returns the backend status string. */
export async function clearSyncLogs(): Promise<string> {
  return invokeCommand<string>("clear_sync_logs");
}

/** Read recent crash log entries (newest first). */
export async function getCrashLogs(): Promise<LogEntry[]> {
  return invokeCommand<LogEntry[]>("get_crash_logs");
}

/** Clear all crash logs; returns the backend status string. */
export async function clearCrashLogs(): Promise<string> {
  return invokeCommand<string>("clear_crash_logs");
}
