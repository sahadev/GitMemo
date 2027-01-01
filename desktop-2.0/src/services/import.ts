import { open, type DialogFilter } from "@tauri-apps/plugin-dialog";
import type { ImportCheckResult, ImportResult } from "../types/data";
import { invokeCommand, isTauriRuntime } from "./invoke";

export interface PickImportFilesOptions {
  title?: string;
  filters?: DialogFilter[];
}

/**
 * Open the native multi-file picker for imports. Returns selected absolute paths,
 * or null when the dialog is cancelled/empty. Outside Tauri this rejects.
 */
export async function pickImportFiles(options?: PickImportFilesOptions): Promise<string[] | null> {
  if (!isTauriRuntime()) {
    throw new Error("File picker is unavailable outside the desktop runtime.");
  }
  const raw: unknown = await open({
    title: options?.title,
    multiple: true,
    directory: false,
    filters: options?.filters,
  });
  if (raw === null || raw === undefined) return null;
  const paths = Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === "string")
    : typeof raw === "string"
      ? [raw]
      : [];
  return paths.length > 0 ? paths : null;
}

/** Open the native picker for a single Markdown/plain-text file. */
export async function pickSingleFile(options?: PickImportFilesOptions): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error("File picker is unavailable outside the desktop runtime.");
  }
  const raw: unknown = await open({
    title: options?.title,
    multiple: false,
    directory: false,
    filters: options?.filters ?? [
      { name: "Markdown / Text", extensions: ["md", "markdown", "mdx", "mdc", "txt"] },
    ],
  });
  if (typeof raw === "string" && raw.trim()) return raw;
  if (Array.isArray(raw)) {
    const first = raw.find((item): item is string => typeof item === "string" && item.trim().length > 0);
    return first ?? null;
  }
  return null;
}

/** Validate paths against size/type limits without importing them. */
export async function checkImportFiles(paths: string[]): Promise<ImportCheckResult> {
  return invokeCommand<ImportCheckResult>("check_import_files", { paths });
}

/** Copy non-Markdown files into `imports/` with companion `.md` metadata records. */
export async function importFiles(paths: string[]): Promise<ImportResult> {
  return invokeCommand<ImportResult>("import_files", { paths });
}

/** Import Markdown documents into `notes/imports/` with dedupe/wrapping rules. */
export async function importMarkdownDocuments(paths: string[]): Promise<ImportResult> {
  return invokeCommand<ImportResult>("import_markdown_documents", { paths });
}
