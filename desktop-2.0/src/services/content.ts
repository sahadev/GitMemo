import type {
  CaptureNowResult,
  ClipImageData,
  ClipImageEntry,
  BatchDeleteResult,
  ContentDetail,
  ImageActionInput,
  ContentListPage,
  CreateNoteInput,
  CreateNoteResult,
  DeleteContentResult,
  SavedAttachment,
  SavedLocalImage,
  ListContentParams,
  SaveClipsAsNoteResult,
  SaveContentResult,
  SearchContentParams,
  SearchPage,
  SyncImagesResult,
  UndoDeleteResult,
} from "../types/data";
import { invokeCommand } from "./invoke";

/** List one content folder page (notes, plans, imports, conversations, clips, config). */
export async function listContent(params: ListContentParams): Promise<ContentListPage> {
  return invokeCommand<ContentListPage>("list_content", {
    folder: params.folder,
    kind: params.kind ?? null,
    source: params.source ?? null,
    query: params.query ?? null,
    starredOnly: params.starredOnly ?? false,
    unreadOnly: params.unreadOnly ?? false,
    sort: params.sort ?? null,
    offset: params.offset ?? 0,
    limit: params.limit ?? 20,
  }, 30000);
}

/** Read a single content document (Markdown body or binary/image metadata). */
export async function readContent(path: string): Promise<ContentDetail> {
  return invokeCommand<ContentDetail>("read_content", { path }, 30000);
}

/** Save an editable Markdown document. Read-only paths are rejected by the backend. */
export async function saveContent(path: string, content: string): Promise<SaveContentResult> {
  return invokeCommand<SaveContentResult>("save_content", { path, content });
}

/** Create a manual or scratch note and return its merged detail. */
export async function createNote(input: CreateNoteInput): Promise<CreateNoteResult> {
  return invokeCommand<CreateNoteResult>("create_note", {
    title: input.title ?? null,
    content: input.content,
    kind: input.kind,
  });
}

/** Move a content file (and its companions) to the content trash. */
export async function deleteContent(path: string): Promise<DeleteContentResult> {
  return invokeCommand<DeleteContentResult>("delete_content", { path });
}

/** Restore the latest deleted content file(s) from the trash. */
export async function undoDelete(): Promise<UndoDeleteResult> {
  return invokeCommand<UndoDeleteResult>("undo_delete");
}

/** Full-text search across indexed content. `type` restricts by item type. */
export async function searchContent(params: SearchContentParams): Promise<SearchPage> {
  return invokeCommand<SearchPage>("search_content", {
    query: params.query,
    type: params.type ?? "all",
    offset: params.offset ?? 0,
    limit: params.limit ?? 20,
  }, 30000);
}

/** Merge selected text clips into a new scratch note. */
export async function saveClipsAsNote(paths: string[]): Promise<SaveClipsAsNoteResult> {
  return invokeCommand<SaveClipsAsNoteResult>("save_clips_as_note", { paths });
}

/** Trigger an immediate conversation capture pass (new/updated/skipped counts). */
export async function captureConversationsNow(): Promise<CaptureNowResult> {
  return invokeCommand<CaptureNowResult>("capture_conversations_now");
}

/** Read a cached 480px thumbnail (base64 PNG) for list/card previews. */
export async function readImageThumbnail(filePath: string, maxEdge = 480): Promise<string> {
  return invokeCommand<string>("read_image_thumbnail", { filePath, maxEdge }, 30000);
}

/** Read one clip image (base64 data + MIME) for thumbnail/card previews. */
export async function readClipImage(imagePath: string): Promise<ClipImageData> {
  return invokeCommand<ClipImageData>("read_clip_image", { imagePath }, 30000);
}

/** List screenshot/image files under `clips/`. */
export async function listClipImages(): Promise<ClipImageEntry[]> {
  return invokeCommand<ClipImageEntry[]>("list_clip_images", undefined, 30000);
}

/** Delete one clip image (and its paired Markdown companion when applicable). */
export async function deleteClipImage(imagePath: string): Promise<DeleteContentResult> {
  return invokeCommand<DeleteContentResult>("delete_clip_image", { imagePath });
}

/** Undo the latest clip image deletion. */
export async function undoDeleteImage(): Promise<UndoDeleteResult> {
  return invokeCommand<UndoDeleteResult>("undo_delete_image");
}

/** Count clip images not yet committed to Git. */
export async function pendingClipImageCount(): Promise<number> {
  return invokeCommand<number>("pending_clip_image_count");
}

/** Commit one pending clip image (plus its paired Markdown) to Git. */
export async function syncClipImage(imagePath: string): Promise<SyncImagesResult> {
  return invokeCommand<SyncImagesResult>("sync_clip_image", { imagePath });
}

/** Commit all pending clip images to Git. */
export async function syncPendingClipImages(): Promise<SyncImagesResult> {
  return invokeCommand<SyncImagesResult>("sync_pending_clip_images");
}


/** Sync local Claude/Cursor config files into the library snapshot folders. */
export async function syncConfigSnapshots(): Promise<number> {
  return invokeCommand<number>("sync_config_snapshots");
}


/** Save a pasted binary attachment into clips/ or imports/ and return its Markdown reference. */
export async function savePastedAttachment(
  base64Data: string,
  mimeType: string,
  fileName?: string | null,
): Promise<SavedAttachment> {
  return invokeCommand<SavedAttachment>("save_pasted_attachment", {
    base64Data,
    mimeType,
    fileName: fileName ?? null,
  });
}

/** Delete several clips in one backend call and one Git commit. */
export async function deleteClips(paths: string[]): Promise<BatchDeleteResult> {
  return invokeCommand<BatchDeleteResult>("delete_clips", { paths }, 30000);
}

/** Save a clipboard/Markdown image to the user's Pictures/GitMemo folder. */
export async function saveImageToLocal(input: ImageActionInput): Promise<SavedLocalImage> {
  return invokeCommand<SavedLocalImage>("save_image_to_local", {
    dataUrl: input.dataUrl ?? null,
    filePath: input.filePath ?? null,
    fileName: input.fileName ?? null,
  }, 30000);
}

/** Copy an image (data URL or library file) to the system clipboard without re-capturing it. */
export async function copyImageToClipboard(input: ImageActionInput): Promise<void> {
  return invokeCommand<void>("copy_image_to_clipboard", {
    dataUrl: input.dataUrl ?? null,
    filePath: input.filePath ?? null,
  }, 30000);
}
