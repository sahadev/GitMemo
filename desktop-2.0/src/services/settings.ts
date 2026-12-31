import type { Settings } from "../types/data";
import { invokeCommand } from "./invoke";

/** Read persisted desktop settings. */
export async function getSettings(): Promise<Settings> {
  return invokeCommand<Settings>("get_settings");
}

/** Persist the complete settings object; returns the normalized saved settings. */
export async function saveSettings(settings: Settings): Promise<Settings> {
  return invokeCommand<Settings>("save_settings", { settings });
}

/** Alias command for `save_settings`; returns the normalized saved settings. */
export async function updateSettings(settings: Settings): Promise<Settings> {
  return invokeCommand<Settings>("update_settings", { settings });
}
