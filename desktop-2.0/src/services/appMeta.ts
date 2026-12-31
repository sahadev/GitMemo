import type { AppMeta } from "../types/data";
import { invokeCommand } from "./invoke";

/** Read application metadata (version, name, platform, data/library dirs). */
export async function getAppMeta(): Promise<AppMeta> {
  return invokeCommand<AppMeta>("get_app_meta");
}
