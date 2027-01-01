import type {
  OAuthClientStatus,
  OAuthDeviceInfo,
  OAuthLoginOptions,
  OAuthPollResult,
  OAuthProvider,
} from "../types/data";
import { invokeCommand } from "./invoke";

/** Read OAuth client configuration status (GitHub/Gitee). */
export async function oauthGetClientStatus(): Promise<OAuthClientStatus> {
  return invokeCommand<OAuthClientStatus>("oauth_get_client_status");
}

/** Save OAuth client credentials and return the updated status. */
export async function oauthSaveClient(
  provider: OAuthProvider | string,
  clientId: string,
  clientSecret?: string,
): Promise<OAuthClientStatus> {
  return invokeCommand<OAuthClientStatus>("oauth_save_client", {
    provider,
    clientId,
    clientSecret: clientSecret ?? null,
  });
}

/** Start GitHub Device Flow; returns the user code/verification URI. */
export async function oauthGithubStart(options?: OAuthLoginOptions): Promise<OAuthDeviceInfo> {
  return invokeCommand<OAuthDeviceInfo>("oauth_github_start", {
    repo: options?.repo ?? null,
    createRepo: options?.createRepo ?? null,
    lang: options?.lang ?? null,
  });
}

/** Poll GitHub Device Flow status once. */
export async function oauthGithubPoll(): Promise<OAuthPollResult> {
  return invokeCommand<OAuthPollResult>("oauth_github_poll");
}

/** Cancel an in-progress GitHub Device Flow. */
export async function oauthGithubCancel(): Promise<void> {
  return invokeCommand<void>("oauth_github_cancel");
}

/** Run Gitee OAuth login (blocks until loopback callback or timeout). */
export async function oauthGiteeLogin(options?: OAuthLoginOptions): Promise<OAuthPollResult> {
  return invokeCommand<OAuthPollResult>("oauth_gitee_login", {
    repo: options?.repo ?? null,
    createRepo: options?.createRepo ?? null,
    lang: options?.lang ?? null,
  });
}
