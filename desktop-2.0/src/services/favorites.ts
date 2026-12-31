import type { FavoriteEntry, SetFavoriteResult } from "../types/data";
import { invokeCommand } from "./invoke";

/** List all favorite targets (library-relative and external absolute paths). */
export async function listFavorites(): Promise<FavoriteEntry[]> {
  return invokeCommand<FavoriteEntry[]>("list_favorites");
}

/**
 * Add or remove a favorite. `path` may be a library-relative path or an absolute
 * external path (the same value returned as `relPath` / `absolutePath`).
 */
export async function setFavorite(path: string, favorite: boolean): Promise<SetFavoriteResult> {
  return invokeCommand<SetFavoriteResult>("set_favorite", { path, favorite });
}
