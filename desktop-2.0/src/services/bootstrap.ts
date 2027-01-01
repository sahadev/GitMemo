import type {
  BootstrapState,
  GitRemoteTestResult,
  InitRequest,
  InitResult,
  FinalizeOnboardingResult,
  SshKeyCandidate,
  SshKeyScanResult,
} from "../types/data";
import { invokeCommand } from "./invoke";

/** Read startup bootstrap state (initialized/libraryReady/config presence). */
export async function getBootstrapState(): Promise<BootstrapState> {
  return invokeCommand<BootstrapState>("get_bootstrap_state");
}

/** Alias command for `get_bootstrap_state`. */
export async function getInitStatus(): Promise<BootstrapState> {
  return invokeCommand<BootstrapState>("get_init_status");
}

function buildInitRequest(request: InitRequest): Record<string, unknown> {
  return {
    gitUrl: request.gitUrl ?? "",
    branch: request.branch ?? null,
    sshKeyPath: request.sshKeyPath ?? null,
    lang: request.lang ?? null,
    editors: request.editors ?? [],
  };
}

/** Initialize the GitMemo library (git init, remote pull, structure, index, editors). */
export async function initGitmemo(request: InitRequest): Promise<InitResult> {
  return invokeCommand<InitResult>("init_gitmemo", { request: buildInitRequest(request) });
}

/** Alias command for `init_gitmemo`. */
export async function initializeLibrary(request: InitRequest): Promise<InitResult> {
  return invokeCommand<InitResult>("initialize_library", { request: buildInitRequest(request) });
}

/** Test whether a git remote URL is reachable (empty/invalid returns ok: false). */
export async function testGitRemote(url: string): Promise<GitRemoteTestResult> {
  return invokeCommand<GitRemoteTestResult>("test_git_remote", { url });
}

/** Scan local SSH keys for a git URL; returns candidates + recommended key path. */
export async function scanSshKeys(gitUrl?: string): Promise<SshKeyScanResult> {
  return invokeCommand<SshKeyScanResult>("scan_ssh_keys", { gitUrl: gitUrl ?? null });
}

/** Generate a dedicated SSH key for GitMemo setup. */
export async function generateSshKey(gitUrl?: string): Promise<SshKeyCandidate> {
  return invokeCommand<SshKeyCandidate>("generate_ssh_key", { gitUrl: gitUrl ?? null });
}

/** Finish OAuth-based onboarding: build index + apply editor integrations. */
export async function finalizeOnboarding(editors: string[]): Promise<FinalizeOnboardingResult> {
  return invokeCommand<FinalizeOnboardingResult>("finalize_onboarding", { editors });
}
