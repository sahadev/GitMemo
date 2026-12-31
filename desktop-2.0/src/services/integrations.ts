import type { IntegrationStatus, UpdateIntegrationResult } from "../types/data";
import { invokeCommand } from "./invoke";

/** List AI editor integration statuses (Claude Code, Cursor, OpenCode, Codex). */
export async function getIntegrationsStatus(): Promise<IntegrationStatus[]> {
  return invokeCommand<IntegrationStatus[]>("get_integrations_status");
}

/** Connect or disconnect an integration. */
export async function updateIntegration(
  editor: string,
  action: string,
): Promise<UpdateIntegrationResult> {
  return invokeCommand<UpdateIntegrationResult>("update_integration", { editor, action });
}
