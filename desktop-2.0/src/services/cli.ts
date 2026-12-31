import type { CliInfo } from "../types/data";
import { invokeCommand } from "./invoke";

/** Read the current GitMemo CLI installation status. */
export async function getCliStatus(): Promise<CliInfo> {
  return invokeCommand<CliInfo>("get_cli_status");
}

/** Re-detect the CLI installation status. */
export async function detectCli(): Promise<CliInfo> {
  return invokeCommand<CliInfo>("detect_cli");
}
