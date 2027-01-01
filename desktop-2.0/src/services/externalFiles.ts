import type { ExternalFileContent, ExternalFileItem, ExternalOpenTarget } from "../types/data";
import { invokeCommand } from "./invoke";

/** List indexed external local files (refreshes existence metadata). */
export async function listExternalFiles(): Promise<ExternalFileItem[]> {
  return invokeCommand<ExternalFileItem[]>("list_external_files");
}

/** Add (or touch) an external file path in the index. */
export async function addExternalFile(path: string): Promise<ExternalFileItem> {
  return invokeCommand<ExternalFileItem>("add_external_file", { path });
}

/** Read an external file's content and record it as last opened. */
export async function readExternalFile(path: string): Promise<ExternalFileContent> {
  return invokeCommand<ExternalFileContent>("read_external_file", { path });
}

/** Save content to an indexed external file. */
export async function saveExternalFile(
  path: string,
  content: string,
): Promise<ExternalFileItem> {
  return invokeCommand<ExternalFileItem>("save_external_file", { path, content });
}

/** Remove one entry from the external files index; returns the updated list. */
export async function removeExternalFile(path: string): Promise<ExternalFileItem[]> {
  return invokeCommand<ExternalFileItem[]>("remove_external_file", { path });
}

/** Clear the external files index; returns an empty list. */
export async function clearExternalFiles(): Promise<ExternalFileItem[]> {
  return invokeCommand<ExternalFileItem[]>("clear_external_files");
}

/** Remove missing files from the index; returns the remaining list. */
export async function clearMissingExternalFiles(): Promise<ExternalFileItem[]> {
  return invokeCommand<ExternalFileItem[]>("clear_missing_external_files");
}

/** Reveal an absolute path in the OS file manager. */
export async function revealPath(path: string): Promise<void> {
  return invokeCommand<void>("reveal_path", { path });
}

/** Toggle the starred flag on an external file record. */
export async function setExternalFileStarred(path: string, starred: boolean): Promise<ExternalFileItem> {
  return invokeCommand<ExternalFileItem>("set_external_file_starred", { path, starred });
}

/** Start polling the active external/editor file for on-disk changes. */
export async function watchExternalFile(filePath: string): Promise<void> {
  return invokeCommand<void>("watch_external_file", { filePath });
}

/** Stop polling external file changes. */
export async function stopExternalFileWatch(): Promise<void> {
  return invokeCommand<void>("stop_external_file_watch");
}

/** Classify a file passed from OS file associations into a library or external target. */
export async function classifyExternalOpenTarget(filePath: string): Promise<ExternalOpenTarget> {
  return invokeCommand<ExternalOpenTarget>("classify_external_open_target", { filePath });
}
