import type {
  EditorDirEntry,
  EditorFileContent,
  EditorRootInfo,
  EditorWriteResult,
} from "../types/data";
import { invokeCommand } from "./invoke";

/** List available editor workspace roots (claude, cursor, codex, anonymous). */
export async function getEditorRoots(): Promise<EditorRootInfo[]> {
  return invokeCommand<EditorRootInfo[]>("get_editor_roots");
}

/** List one directory under an editor workspace root. */
export async function listEditorDirectory(root: string, rel: string): Promise<EditorDirEntry[]> {
  return invokeCommand<EditorDirEntry[]>("list_editor_directory", { root, rel });
}

/** Read a text file under an editor root. */
export async function readEditorFile(root: string, rel: string): Promise<EditorFileContent> {
  return invokeCommand<EditorFileContent>("read_editor_file", { root, rel });
}

/** Save a file under an editor root. */
export async function saveEditorFile(
  root: string,
  rel: string,
  content: string,
): Promise<EditorWriteResult> {
  return invokeCommand<EditorWriteResult>("save_editor_file", { root, rel, content });
}

/** Create a new file under an editor root (anonymous root allocates a name for empty rel). */
export async function createEditorFile(
  root: string,
  rel: string,
  content?: string | null,
): Promise<EditorWriteResult> {
  return invokeCommand<EditorWriteResult>("create_editor_file", {
    root,
    rel,
    content: content ?? null,
  });
}

/** Create a new directory under an editor root. */
export async function createEditorDirectory(
  root: string,
  rel: string,
): Promise<EditorWriteResult> {
  return invokeCommand<EditorWriteResult>("create_editor_directory", { root, rel });
}

/** Delete a file under an editor root. */
export async function deleteEditorFile(root: string, rel: string): Promise<EditorWriteResult> {
  return invokeCommand<EditorWriteResult>("delete_editor_file", { root, rel });
}

/** Resolve the absolute path of an existing file under an editor root. */
export async function resolveEditorFileAbs(root: string, rel: string): Promise<string> {
  return invokeCommand<string>("resolve_editor_file_abs", { root, rel });
}

/** Reveal an editor file in the OS file manager. */
export async function revealEditorFile(root: string, rel: string): Promise<void> {
  return invokeCommand<void>("reveal_editor_file", { root, rel });
}
