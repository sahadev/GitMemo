import { useCallback } from "react";
import { useDataStore } from "../stores";
import type {
  InitRequest,
  OAuthLoginOptions,
  OAuthProvider,
  SshKeyCandidate,
} from "../types/data";

const EMPTY_SSH_KEYS: SshKeyCandidate[] = [];

/**
 * Onboarding slice: OAuth client config, GitHub Device Flow state, Gitee login,
 * library init result/steps, remote test result, SSH key scan/generate, errors.
 * GitHub polling loop is owned by the UI; `pollGithubOAuth` just calls one poll
 * and shares an in-flight promise. Successful init/authorized OAuth refresh the
 * bootstrap slice synchronously; actions never auto-navigate.
 */
export function useOnboarding() {
  const slice = useDataStore((state) => state.onboarding);
  const loadOauthClientStatus = useDataStore((state) => state.loadOauthClientStatus);
  const saveOauthClient = useDataStore((state) => state.saveOauthClient);
  const startGithubOAuth = useDataStore((state) => state.startGithubOAuth);
  const pollGithubOAuth = useDataStore((state) => state.pollGithubOAuth);
  const cancelGithubOAuth = useDataStore((state) => state.cancelGithubOAuth);
  const giteeLogin = useDataStore((state) => state.giteeLogin);
  const runInit = useDataStore((state) => state.runInit);
  const finalizeOnboardingAction = useDataStore((state) => state.finalizeOnboarding);
  const testGitRemote = useDataStore((state) => state.testGitRemote);
  const scanSshKeys = useDataStore((state) => state.scanSshKeys);
  const generateSshKey = useDataStore((state) => state.generateSshKey);
  const resetOnboarding = useDataStore((state) => state.resetOnboarding);

  const saveClient = useCallback(
    (provider: OAuthProvider, clientId: string, clientSecret?: string) =>
      saveOauthClient(provider, clientId, clientSecret),
    [saveOauthClient],
  );
  const initialize = useCallback((request: InitRequest) => runInit(request), [runInit]);
  const testRemote = useCallback((url: string) => testGitRemote(url), [testGitRemote]);
  const startGithub = useCallback(
    (options?: OAuthLoginOptions) => startGithubOAuth(options),
    [startGithubOAuth],
  );
  const loginGitee = useCallback(
    (options?: OAuthLoginOptions) => giteeLogin(options),
    [giteeLogin],
  );
  const scanKeys = useCallback(
    (gitUrl?: string) => scanSshKeys(gitUrl),
    [scanSshKeys],
  );
  const generateKey = useCallback(
    (gitUrl?: string) => generateSshKey(gitUrl),
    [generateSshKey],
  );

  const sshKeys = slice.sshKeyScan?.candidates ?? EMPTY_SSH_KEYS;
  const githubPollStatus = slice.githubPollResult?.status ?? null;
  const giteeAuthStatus = slice.giteeResult?.status ?? null;

  return {
    // OAuth client configuration
    oauthClientStatus: slice.oauthClientStatus,
    oauthClientStatusState: slice.oauthClientStatusState,
    oauthClientLoading: slice.oauthClientStatusState === "loading",
    oauthClientError: slice.oauthClientError,
    loadOauthClientStatus,
    saveOauthClient: saveClient,
    saveClient,

    // GitHub Device Flow
    githubDevice: slice.githubDevice,
    githubDeviceInfo: slice.githubDevice,
    githubPollResult: slice.githubPollResult,
    githubPoll: slice.githubPollResult,
    githubAuth: slice.githubPollResult,
    githubPollStatus,
    githubPolling: slice.githubPolling,
    githubError: slice.githubError,
    startGithubOAuth: startGithub,
    pollGithubOAuth,
    cancelGithubOAuth,

    // Gitee OAuth (blocking loopback flow)
    giteeResult: slice.giteeResult,
    giteeAuth: slice.giteeResult,
    giteeAuthStatus,
    giteeLoading: slice.giteeLoading,
    giteeError: slice.giteeError,
    giteeLogin: loginGitee,

    // Library initialization
    initResult: slice.initResult,
    initSteps: slice.initializing ? slice.initProgressSteps : slice.initResult?.steps ?? [],
    initializing: slice.initializing,
    initError: slice.initError,
    runInit,
    initialize,
    finalizeOnboarding: finalizeOnboardingAction,

    // Remote reachability test
    remoteTestResult: slice.remoteTestResult,
    remoteTestLoading: slice.remoteTestLoading,
    testingRemote: slice.remoteTestLoading,
    remoteTestError: slice.remoteTestError,
    testRemote,
    testGitRemote: testRemote,

    // SSH keys
    sshKeyScan: slice.sshKeyScan,
    sshKeys,
    sshKeyCandidates: sshKeys,
    recommendedKeyPath: slice.sshKeyScan?.recommendedKeyPath ?? null,
    deployKeysUrl: slice.sshKeyScan?.deployKeysUrl ?? null,
    sshKeyScanLoading: slice.sshKeyScanLoading,
    sshKeyError: slice.sshKeyError,
    generatedSshKey: slice.generatedSshKey,
    generatingSshKey: slice.generatingSshKey,
    scanSshKeys: scanKeys,
    generateSshKey: generateKey,

    // Misc
    actionError: slice.actionError,
    updatedAt: slice.updatedAt,
    resetOnboarding,
  };
}
