import type { BranchResult, RemoteResult, UpdateCheckResult } from "../types/data";
import { invokeCommand } from "./invoke";

/** Persist and apply the git remote URL (empty string clears the remote). */
export async function setRemote(url: string): Promise<RemoteResult> {
  return invokeCommand<RemoteResult>("set_remote", { url });
}

/** Persist and apply the git branch name. */
export async function setBranch(name: string): Promise<BranchResult> {
  return invokeCommand<BranchResult>("set_branch", { name });
}

/** Read the configured/default SSH public key. */
export async function getSshPublicKey(): Promise<string> {
  return invokeCommand<string>("get_ssh_public_key");
}

/** Reveal a library-relative content path in the OS file manager. */
export async function revealContent(path: string): Promise<void> {
  return invokeCommand<void>("reveal_content", { path });
}

/** Check for application updates (currently network-free on the backend). */
export async function checkForUpdates(): Promise<UpdateCheckResult> {
  return invokeCommand<UpdateCheckResult>("check_for_updates");
}

/** Open an http(s) URL in the system default browser. */
export async function openExternalUrl(url: string): Promise<void> {
  await invokeCommand<void>("open_external_url", { url });
}


/** Open the native print dialog for the current document. */
export async function printCurrentWindow(): Promise<void> {
  return invokeCommand<void>("print_current_window");
}

/** Show a native desktop notification (background sync/capture events). */
export async function sendDesktopNotification(title: string, body?: string | null): Promise<void> {
  return invokeCommand<void>("send_desktop_notification", { title, body: body ?? null });
}

/** Download and install the latest signed release, then restart the app. */
export async function installAppUpdate(): Promise<void> {
  return invokeCommand<void>("install_app_update", {}, 600000);
}
