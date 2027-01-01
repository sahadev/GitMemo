import { useEffect, useRef, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  ExternalIcon,
  LockIcon,
  XIcon,
} from "./components/ui/icons";
import { TrinketIcon } from "./components/ui/trinkets";
import { useOnboarding, useRuntime, useTimedCopy, useToast } from "./hooks";
import logo from "./assets/logo.svg";

type Step = "step1" | "github" | "gitee" | "manual" | "editor" | "init" | "success";
type SetupMode = "local" | "manual" | "oauth";
type OAuthProviderKey = "github" | "gitee";
type Platform = "GitHub" | "GitLab" | "Gitee" | "Bitbucket" | "Other";
type EditorKey = "claude" | "cursor" | "codex" | "opencode";

const PLATFORM_SUGGESTIONS: Record<Platform, string> = {
  GitHub: "git@github.com:you/gitmemo-data.git",
  GitLab: "git@gitlab.com:you/gitmemo-data.git",
  Gitee: "git@gitee.com:you/gitmemo-data.git",
  Bitbucket: "git@bitbucket.org:you/gitmemo-data.git",
  Other: "git@your-git-host.example:you/gitmemo-data.git",
};

const PLATFORMS: Platform[] = ["GitHub", "GitLab", "Gitee", "Bitbucket", "Other"];

const EDITORS: { key: EditorKey; label: string; detail: string }[] = [
  { key: "claude", label: "Claude Code", detail: "CLAUDE.md, /save skill, MCP" },
  { key: "cursor", label: "Cursor", detail: "rules, /save skill, MCP" },
  { key: "codex", label: "Codex", detail: "read-only session capture" },
  { key: "opencode", label: "OpenCode", detail: "AGENTS.md, /save command, MCP" },
];

const OAUTH_REPO = "gitmemo-data";
const GITEE_CALLBACK_FALLBACK = "http://127.0.0.1:8787/oauth/gitee/callback";

function describeError(cause: unknown): string {
  if (cause instanceof Error && cause.message.trim()) return cause.message;
  if (typeof cause === "string" && cause.trim()) return cause;
  return "Something went wrong. Please try again.";
}

function formatDuration(seconds: number): string {
  const value = Math.max(1, Math.round(seconds));
  if (value >= 60) return `${Math.round(value / 60)} min`;
  return `${value}s`;
}

function ProviderBadge({ provider }: { provider: OAuthProviderKey }) {
  return (
    <span className="provider-icon">
      {provider === "gitee" ? (
        <span className="provider-glyph">G</span>
      ) : (
        <TrinketIcon paint="github" />
      )}
    </span>
  );
}

interface OnboardingProps {
  onEnterLibrary: () => void;
}

export default function Onboarding({ onEnterLibrary }: OnboardingProps) {
  const {
    oauthClientStatus,
    oauthClientStatusState,
    oauthClientLoading,
    oauthClientError,
    loadOauthClientStatus,
    saveOauthClient,
    githubDevice,
    githubPollResult,
    githubPollStatus,
    githubPolling,
    githubError,
    startGithubOAuth,
    pollGithubOAuth,
    cancelGithubOAuth,
    giteeResult,
    giteeAuthStatus,
    giteeLoading,
    giteeError,
    giteeLogin,
    initResult,
    initSteps,
    initializing,
    initError,
    runInit,
    finalizeOnboarding,
    remoteTestResult,
    remoteTestLoading,
    remoteTestError,
    testRemote,
    sshKeys,
    deployKeysUrl,
    sshKeyScanLoading,
    sshKeyError,
    generatedSshKey,
    generatingSshKey,
    scanSshKeys,
    generateSshKey,
    resetOnboarding,
  } = useOnboarding();
  const { showToast } = useToast();
  const { openExternalUrl } = useRuntime();
  const openUrl = (url: string) => {
    void openExternalUrl(url).catch((cause) => showToast(`Could not open browser: ${String(cause)}`, { tone: "error" }));
  };
  const { copied, copyText, clearCopied } = useTimedCopy<string>({
    successMessage: "Copied to clipboard",
  });

  const [step, setStep] = useState<Step>("step1");
  const [mode, setMode] = useState<SetupMode | null>(null);
  const [oauthProvider, setOauthProvider] = useState<OAuthProviderKey | null>(null);
  const [platform, setPlatform] = useState<Platform>("GitHub");
  const [gitUrl, setGitUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [selectedKeyPath, setSelectedKeyPath] = useState<string | null>(null);
  const [editors, setEditors] = useState<Record<EditorKey, boolean>>({
    claude: true,
    cursor: true,
    codex: false,
    opencode: true,
  });

  // Step 1 / GitHub device flow
  const [startingGithub, setStartingGithub] = useState(false);
  const [step1Error, setStep1Error] = useState<string | null>(null);
  const [githubActionError, setGithubActionError] = useState<string | null>(null);
  const [githubRetrying, setGithubRetrying] = useState(false);
  const [cancellingGithub, setCancellingGithub] = useState(false);

  // Gitee OAuth
  const [giteeAttempted, setGiteeAttempted] = useState(false);
  const [giteeSubmitError, setGiteeSubmitError] = useState<string | null>(null);
  const [giteeClientIdInput, setGiteeClientIdInput] = useState("");
  const [giteeClientSecretInput, setGiteeClientSecretInput] = useState("");
  const [editingGiteeCredentials, setEditingGiteeCredentials] = useState(false);
  const [savingGiteeCredentials, setSavingGiteeCredentials] = useState(false);
  const [giteeFormError, setGiteeFormError] = useState<string | null>(null);

  // Manual remote
  const [remoteLocalError, setRemoteLocalError] = useState<string | null>(null);
  const [lastTestedUrl, setLastTestedUrl] = useState<string | null>(null);
  const [sshLocalError, setSshLocalError] = useState<string | null>(null);

  // Initialize
  const [initLocalError, setInitLocalError] = useState<string | null>(null);
  const initInFlightRef = useRef(false);

  // Success
  const [restartConfirm, setRestartConfirm] = useState(false);

  const selectedEditorKeys = EDITORS.filter((editor) => editors[editor.key]).map((editor) => editor.key);
  const selectedCandidate = selectedKeyPath
    ? sshKeys.find((candidate) => candidate.path === selectedKeyPath) ?? null
    : null;
  const suggestion = PLATFORM_SUGGESTIONS[platform];
  const currentGitUrl = gitUrl.trim();
  const callbackUrl = oauthClientStatus?.giteeCallback ?? GITEE_CALLBACK_FALLBACK;
  const giteeConfigured = Boolean(oauthClientStatus?.giteeConfigured);

  const githubErrorMessage =
    githubActionError ??
    githubError ??
    (githubPollResult?.status === "error" ? githubPollResult.error ?? null : null);

  const giteeErrorText =
    giteeSubmitError ??
    giteeError ??
    (giteeResult?.status === "error" ? giteeResult.error ?? null : null);
  const giteeVisibleError = giteeAttempted ? giteeErrorText : giteeSubmitError;

  const freshRemoteResult = lastTestedUrl === currentGitUrl ? remoteTestResult : null;
  const remoteErrorMessage =
    remoteLocalError ?? (lastTestedUrl === currentGitUrl ? remoteTestError : null);
  let remoteStatusText = "";
  let remoteStatusClass = "ob-remote-status";
  if (remoteTestLoading) {
    remoteStatusText = "Testing connection…";
  } else if (remoteErrorMessage) {
    remoteStatusText = remoteErrorMessage;
    remoteStatusClass = "ob-remote-status error";
  } else if (freshRemoteResult) {
    remoteStatusText = freshRemoteResult.ok
      ? `Connection OK · ${freshRemoteResult.message}`
      : `Connection failed · ${freshRemoteResult.message}`;
    remoteStatusClass = `ob-remote-status ${freshRemoteResult.ok ? "ok" : "error"}`;
  } else if (!currentGitUrl) {
    remoteStatusText = "Enter a Git remote URL to test the connection.";
  } else {
    remoteStatusText = "Run Test connection to check this remote before continuing.";
  }

  const oauthSummary =
    mode === "oauth"
      ? oauthProvider === "gitee"
        ? giteeResult?.status === "authorized"
          ? giteeResult
          : null
        : githubPollResult?.status === "authorized"
          ? githubPollResult
          : null
      : null;

  const oauthSummaryProvider: OAuthProviderKey =
    oauthSummary?.provider === "gitee"
      ? "gitee"
      : oauthSummary?.provider === "github"
        ? "github"
        : oauthProvider ?? "github";
  const oauthSummaryProviderLabel = oauthSummaryProvider === "gitee" ? "Gitee" : "GitHub";

  const libraryPath = initResult?.syncDir ?? "";
  const successRemote = initResult?.remote?.trim()
    ? initResult.remote
    : mode === "manual"
      ? currentGitUrl
      : "";
  const successBranch = initResult?.branch?.trim()
    ? initResult.branch
    : mode === "manual"
      ? branch.trim() || "main"
      : "main";
  const successDeployKeysUrl = initResult?.deployKeysUrl ?? deployKeysUrl ?? null;
  const sshPublicKey =
    initResult?.sshPublicKey ??
    (mode === "oauth" ? null : selectedCandidate?.publicKey ?? generatedSshKey?.publicKey ?? null);

  const initFailureMessage =
    initLocalError ??
    initError ??
    (initResult && !initResult.ok
      ? "Some setup steps failed. Review the details above and try again."
      : !initializing && !initResult
        ? "Initialization did not complete. Try again."
        : null);

  // ---------- step 1 ----------
  const handleGithubStart = async () => {
    if (startingGithub) return;
    setStep1Error(null);
    setGithubActionError(null);
    setStartingGithub(true);
    try {
      await startGithubOAuth({ lang: "en", repo: OAUTH_REPO, createRepo: true });
      setMode("oauth");
      setOauthProvider("github");
      setStep("github");
    } catch (cause) {
      setStep1Error(describeError(cause));
    } finally {
      setStartingGithub(false);
    }
  };

  const handleGiteeSelect = () => {
    setStep1Error(null);
    setGiteeSubmitError(null);
    setGiteeFormError(null);
    setGiteeAttempted(false);
    setEditingGiteeCredentials(false);
    setMode("oauth");
    setOauthProvider("gitee");
    setStep("gitee");
  };

  const handleLocalSelect = () => {
    setStep1Error(null);
    setMode("local");
    setOauthProvider(null);
    setStep("editor");
  };

  const handleManualSelect = () => {
    setStep1Error(null);
    setMode("manual");
    setOauthProvider(null);
    setStep("manual");
  };

  // ---------- GitHub device flow ----------
  const handleGithubRetry = async () => {
    if (githubRetrying) return;
    setGithubActionError(null);
    setGithubRetrying(true);
    try {
      await startGithubOAuth({ lang: "en", repo: OAUTH_REPO, createRepo: true });
    } catch (cause) {
      setGithubActionError(describeError(cause));
    } finally {
      setGithubRetrying(false);
    }
  };

  const handleCancelGithub = async () => {
    if (cancellingGithub) return;
    setCancellingGithub(true);
    try {
      await cancelGithubOAuth();
    } catch (cause) {
      showToast(`Could not cancel GitHub sign-in: ${describeError(cause)}`, { tone: "error" });
    } finally {
      setCancellingGithub(false);
      setGithubActionError(null);
      setMode(null);
      setOauthProvider(null);
      setStep("step1");
    }
  };

  // ---------- Gitee ----------
  const handleSaveGiteeCredentials = async () => {
    if (savingGiteeCredentials) return;
    setGiteeFormError(null);
    const clientId = giteeClientIdInput.trim();
    const clientSecret = giteeClientSecretInput.trim();
    if (!clientId) {
      setGiteeFormError("Enter your Gitee OAuth app Client ID.");
      return;
    }
    if (!giteeConfigured && !clientSecret) {
      setGiteeFormError("Enter your Gitee OAuth app Client Secret.");
      return;
    }
    setSavingGiteeCredentials(true);
    try {
      await saveOauthClient("gitee", clientId, clientSecret || undefined);
      setGiteeClientSecretInput("");
      setEditingGiteeCredentials(false);
      showToast("Gitee OAuth credentials saved", { tone: "success" });
    } catch (cause) {
      setGiteeFormError(describeError(cause));
    } finally {
      setSavingGiteeCredentials(false);
    }
  };

  const handleStartUpdateGiteeCredentials = () => {
    setGiteeFormError(null);
    setGiteeClientIdInput(oauthClientStatus?.giteeClientId ?? "");
    setGiteeClientSecretInput("");
    setEditingGiteeCredentials(true);
  };

  const handleCancelUpdateGiteeCredentials = () => {
    setGiteeFormError(null);
    setGiteeClientSecretInput("");
    setEditingGiteeCredentials(false);
  };

  const handleAuthorizeGitee = async () => {
    if (giteeLoading) return;
    setGiteeSubmitError(null);
    setGiteeAttempted(true);
    try {
      await giteeLogin({ lang: "en", repo: OAUTH_REPO, createRepo: true });
    } catch (cause) {
      setGiteeSubmitError(describeError(cause));
    }
  };

  // ---------- manual remote ----------
  const handleGenerateSshKey = async () => {
    if (generatingSshKey) return;
    setSshLocalError(null);
    try {
      const candidate = await generateSshKey(currentGitUrl || undefined);
      setSelectedKeyPath(candidate.path);
      showToast("SSH key generated", { tone: "success" });
    } catch (cause) {
      setSshLocalError(describeError(cause));
    }
  };

  const runSshScan = async () => {
    setSshLocalError(null);
    try {
      const result = await scanSshKeys(gitUrl.trim() || undefined);
      setSelectedKeyPath((current) => {
        if (current && result.candidates.some((candidate) => candidate.path === current)) {
          return current;
        }
        return result.recommendedKeyPath ?? result.candidates[0]?.path ?? null;
      });
    } catch (cause) {
      setSshLocalError(describeError(cause));
    }
  };

  const handleTestRemote = async () => {
    const url = gitUrl.trim();
    setRemoteLocalError(null);
    if (!url) {
      setRemoteLocalError("Enter a Git remote URL first.");
      return;
    }
    setLastTestedUrl(url);
    try {
      await testRemote(url);
    } catch (cause) {
      setRemoteLocalError(describeError(cause));
    }
  };

  // ---------- editor / init ----------
  const handleEditorBack = () => {
    if (mode === "manual") {
      setStep("manual");
    } else {
      setStep("step1");
    }
  };

  const startInitialization = async () => {
    if (initInFlightRef.current) return;
    initInFlightRef.current = true;
    setInitLocalError(null);
    try {
      if (mode === "oauth") {
        await finalizeOnboarding(selectedEditorKeys);
      } else if (mode === "manual") {
        await runInit({
          gitUrl: currentGitUrl,
          branch: branch.trim() || "main",
          ...(selectedKeyPath ? { sshKeyPath: selectedKeyPath } : {}),
          lang: "en",
          editors: selectedEditorKeys,
        });
      } else {
        await runInit({ gitUrl: "", branch: "main", lang: "en", editors: selectedEditorKeys });
      }
    } catch (cause) {
      setInitLocalError(describeError(cause));
    } finally {
      initInFlightRef.current = false;
    }
  };

  const handleInitialize = () => {
    if (initInFlightRef.current) return;
    setStep("init");
    void startInitialization();
  };

  const handleInitRetry = () => {
    setInitLocalError(null);
    void startInitialization();
  };

  const handleRestartConfirm = () => {
    resetOnboarding();
    setMode(null);
    setOauthProvider(null);
    setPlatform("GitHub");
    setGitUrl("");
    setBranch("main");
    setSelectedKeyPath(null);
    setEditors({ claude: true, cursor: true, codex: false, opencode: true });
    setStartingGithub(false);
    setStep1Error(null);
    setGithubActionError(null);
    setGithubRetrying(false);
    setCancellingGithub(false);
    setGiteeAttempted(false);
    setGiteeSubmitError(null);
    setGiteeClientIdInput("");
    setGiteeClientSecretInput("");
    setEditingGiteeCredentials(false);
    setSavingGiteeCredentials(false);
    setGiteeFormError(null);
    setRemoteLocalError(null);
    setLastTestedUrl(null);
    setSshLocalError(null);
    setInitLocalError(null);
    setRestartConfirm(false);
    setStep("step1");
  };

  // ---------- effects ----------
  useEffect(() => {
    clearCopied();
  }, [step, clearCopied]);

  // GitHub Device Flow polling: one timeout chain owned by this effect.
  // `githubDevice` is cleared by the slice on authorized/error, and
  // `githubError` is set on thrown failures, so both end the loop.
  useEffect(() => {
    if (step !== "github" || !githubDevice || githubError) return;

    let cancelled = false;
    let timer: number | null = null;

    const requestPoll = async () => {
      timer = null;
      if (cancelled) return;
      try {
        const result = await pollGithubOAuth();
        if (cancelled) return;
        if (result.status !== "pending") return;
        const waitSeconds = result.waitSeconds ?? githubDevice.interval;
        const delay = Math.max(1, Math.round(waitSeconds)) * 1000;
        timer = window.setTimeout(() => {
          void requestPoll();
        }, delay);
      } catch {
        // The onboarding slice records the error in githubError.
      }
    };

    const initialDelay = Math.max(1, Math.round(githubDevice.interval)) * 1000;
    timer = window.setTimeout(() => {
      void requestPoll();
    }, initialDelay);

    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [step, githubDevice, githubError, pollGithubOAuth]);

  // Move forward once the device flow reports authorized.
  useEffect(() => {
    if (step !== "github") return;
    if (githubPollStatus !== "authorized") return;
    setMode("oauth");
    setOauthProvider("github");
    setStep("editor");
  }, [step, githubPollStatus]);

  // Load Gitee OAuth client status whenever the Gitee step is entered.
  useEffect(() => {
    if (step !== "gitee") return;
    void loadOauthClientStatus();
  }, [step, loadOauthClientStatus]);

  // Move forward once a Gitee authorization attempt succeeds.
  useEffect(() => {
    if (step !== "gitee" || !giteeAttempted) return;
    if (giteeAuthStatus !== "authorized") return;
    setMode("oauth");
    setOauthProvider("gitee");
    setStep("editor");
  }, [step, giteeAttempted, giteeAuthStatus]);

  // Scan local SSH keys once when the manual step is entered.
  useEffect(() => {
    if (step !== "manual") return;
    void runSshScan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  return (
    <div className="onboarding">
      <div className="window-drag-strip" data-tauri-drag-region />

      <div className="ob-left">
        <div className="ob-brand">
          <div className="logo-mark" aria-hidden="true"><img src={logo} alt="" /></div>
          <div className="ob-brand-copy">
            <div className="wordmark">GitMemo<span>.</span></div>
            <small>Personal memory library</small>
          </div>
        </div>

        <div className="ob-hero">
          <div className="eyebrow">GITMEMO 2.0 · A CALMER WAY TO REMEMBER</div>
          <h1>
            Keep what matters,<br />in a library that's <em>yours</em>.
          </h1>
          <p className="lede">
            Clipboard text, screenshots, AI conversations, plans, notes, and editor configs —
            collected into one plain-text Git repository. Easy to find again, and ready for your
            AI tools to use.
          </p>
          <div className="ob-principles">
            <div className="ob-principle">
              <b>01</b>
              <div>
                <strong>Remember it</strong>
                <span>Clipboard, screenshots, conversations, plans, and configs — only what you choose to keep.</span>
              </div>
            </div>
            <div className="ob-principle">
              <b>02</b>
              <div>
                <strong>Find it</strong>
                <span>Full-text search, AI tool access, and history, all in one place.</span>
              </div>
            </div>
            <div className="ob-principle">
              <b>03</b>
              <div>
                <strong>Own it</strong>
                <span>Plain Markdown files on your computer; connect Git only when you want to sync.</span>
              </div>
            </div>
          </div>
        </div>

        <div className="ob-foot">
          <span>Plain Markdown</span><i /><span>Local-first</span><i /><span>Optional Git sync</span>
        </div>
      </div>

      <div className="ob-stage">
        {step === "step1" && (
          <section className="ob-card">
            <div className="ob-topline">
              <div className="ob-progress"><i className="on" /><i /><i /></div>
              <span className="ob-step-label">STEP 1 OF 3</span>
            </div>
            <h2>Set up your<br />memory library.</h2>
            <p className="ob-desc">
              Sign in and GitMemo finds or creates a private Git repository, then backs up and syncs
              your local files. No SSH keys needed.
            </p>
            <div className="provider-list">
              <button
                type="button"
                className="provider primary"
                onClick={() => void handleGithubStart()}
                disabled={startingGithub}
              >
                <span className="provider-icon"><TrinketIcon paint="github" /></span>
                <span className="provider-copy">
                  <strong>Sign in with GitHub &amp; sync</strong>
                  <span>
                    {startingGithub
                      ? "Requesting a device code…"
                      : "Recommended · one click, enter a device code"}
                  </span>
                </span>
                <span className="provider-arrow">→</span>
              </button>
              <button
                type="button"
                className="provider"
                onClick={handleGiteeSelect}
                disabled={startingGithub}
              >
                <span className="provider-icon"><span className="provider-glyph">G</span></span>
                <span className="provider-copy">
                  <strong>Sign in with Gitee &amp; sync</strong>
                  <span>Use your own Gitee OAuth app</span>
                </span>
                <span className="provider-arrow">→</span>
              </button>
            </div>
            {step1Error && (
              <div className="ob-error" role="alert">{step1Error}</div>
            )}
            <div className="ob-divider">or</div>
            <button type="button" className="ob-local" onClick={handleLocalSelect} disabled={startingGithub}>
              <span>Use on this computer only — no remote for now</span>
              <span>→</span>
            </button>
            <button type="button" className="ob-local" onClick={handleManualSelect} disabled={startingGithub}>
              <span>Advanced: connect a Git remote manually (SSH / HTTPS)</span>
              <span>→</span>
            </button>
            <div className="ob-secure">
              <LockIcon className="ico" />
              <span>
                Creates a private repository only. Your token stays in the system keychain — never
                in the repo, config, or logs.
              </span>
            </div>
          </section>
        )}

        {step === "github" && (
          <section className="ob-card">
            <div className="ob-topline">
              <button
                type="button"
                className="ob-back"
                onClick={() => void handleCancelGithub()}
                disabled={cancellingGithub}
              >
                ← Back
              </button>
              <span className="ob-step-label">GITHUB DEVICE FLOW</span>
            </div>
            <h2>Confirm sign-in<br />on GitHub.</h2>

            {githubErrorMessage ? (
              <>
                <p className="ob-desc">GitHub sign-in did not complete.</p>
                <div className="ob-error" role="alert">{githubErrorMessage}</div>
                <div className="ob-actions-row">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleGithubRetry()}
                    disabled={githubRetrying}
                  >
                    {githubRetrying ? "Starting…" : "Retry"}
                  </button>
                  <button
                    type="button"
                    className="link-inline"
                    onClick={() => void handleCancelGithub()}
                    disabled={cancellingGithub}
                  >
                    {cancellingGithub ? "Back…" : "Back"}
                  </button>
                </div>
              </>
            ) : githubDevice ? (
              <>
                <p className="ob-desc">
                  Copy the code below, enter it on the GitHub page, and approve access. We'll continue
                  automatically.
                </p>
                <div className="ob-steps-lab">
                  <div className="ob-mini-step">
                    <span className="step-num">1</span>
                    <div>
                      <strong>Copy the device code</strong>
                      <span>The code expires in {formatDuration(githubDevice.expiresIn)} and works once.</span>
                      <div className="device-code">
                        <code>{githubDevice.userCode}</code>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void copyText(githubDevice.userCode, "device-code")}
                        >
                          {copied === "device-code" ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
                          <span>{copied === "device-code" ? "Copied" : "Copy"}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="ob-mini-step">
                    <span className="step-num">2</span>
                    <div>
                      <strong>Open GitHub and approve</strong>
                      <span>GitMemo will request access to create or use a private repository.</span>
                      <div className="ob-uri-row">
                        <code>{githubDevice.verificationUri}</code>
                        <button
                          type="button"
                          className="link-inline"
                          onClick={() => void copyText(githubDevice.verificationUri, "verification-uri")}
                        >
                          {copied === "verification-uri" ? "Copied" : "Copy URL"}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn btn-soft btn-block ob-open-btn"
                        onClick={() =>
                          openUrl(githubDevice.verificationUri)
                        }
                      >
                        <span>Open GitHub authorization page</span>
                        <ExternalIcon className="ico" />
                      </button>
                    </div>
                  </div>
                </div>
                <div className="wait-row">
                  <span className="spinner" />
                  <span>
                    {githubPolling ? "Checking with GitHub…" : "Waiting for you to approve on GitHub…"}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCancelGithub()}
                    disabled={cancellingGithub}
                  >
                    {cancellingGithub ? "Cancelling…" : "Cancel"}
                  </button>
                </div>
                <p className="ob-wait-note">
                  Checking every {Math.max(1, Math.round(githubDevice.interval))}s · code expires in{" "}
                  {formatDuration(githubDevice.expiresIn)}. Keep this window open.
                </p>
              </>
            ) : (
              <>
                <p className="ob-desc">
                  {githubPollStatus === "authorized"
                    ? "GitHub sign-in complete. Moving to editor setup…"
                    : "Requesting a GitHub device code…"}
                </p>
                <div className="wait-row">
                  <span className="spinner" />
                  <span>
                    {githubPollStatus === "authorized"
                      ? "Opening editor setup…"
                      : githubRetrying
                        ? "Starting GitHub sign-in…"
                        : "Preparing GitHub sign-in…"}
                  </span>
                </div>
              </>
            )}
          </section>
        )}

        {step === "gitee" && (
          <section className="ob-card">
            <div className="ob-topline">
              <button
                type="button"
                className="ob-back"
                onClick={() => setStep("step1")}
                disabled={giteeLoading}
              >
                ← Back
              </button>
              <span className="ob-step-label">GITEE OAUTH · AUTHORIZATION CODE</span>
            </div>
            <h2>Connect your<br />Gitee app.</h2>
            <p className="ob-desc">
              Gitee needs you to create a one-time OAuth app. Credentials stay on this device and
              never enter the repository.
            </p>

            {!oauthClientStatus &&
            !oauthClientError &&
            (oauthClientLoading || oauthClientStatusState === "idle") ? (
              <div className="wait-row">
                <span className="spinner" />
                <span>Checking Gitee OAuth configuration…</span>
              </div>
            ) : !oauthClientStatus && oauthClientError ? (
              <>
                <div className="ob-error" role="alert">{oauthClientError}</div>
                <div className="ob-actions-row">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void loadOauthClientStatus()}
                  >
                    Retry
                  </button>
                </div>
              </>
            ) : oauthClientStatus && giteeConfigured && !editingGiteeCredentials ? (
              <>
                <div className="ob-field">
                  <span className="ob-field-label">CLIENT ID</span>
                  <input readOnly value={oauthClientStatus.giteeClientId} />
                </div>
                <div className="ob-field">
                  <span className="ob-field-label">CLIENT SECRET</span>
                  <input readOnly type="password" value="••••••••••••••••••••" />
                </div>
                {oauthClientError && !oauthClientLoading && (
                  <div className="ob-error" role="alert">{oauthClientError}</div>
                )}
                <button
                  type="button"
                  className="link-inline ob-inline-link"
                  onClick={handleStartUpdateGiteeCredentials}
                  disabled={savingGiteeCredentials}
                >
                  Update credentials
                </button>
              </>
            ) : (
              <>
                <div className="ob-field">
                  <label htmlFor="gitee-client-id">
                    <span className="ob-field-label">CLIENT ID</span>
                  </label>
                  <input
                    id="gitee-client-id"
                    value={giteeClientIdInput}
                    onChange={(event) => setGiteeClientIdInput(event.target.value)}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                  />
                </div>
                <div className="ob-field">
                  <label htmlFor="gitee-client-secret">
                    <span className="ob-field-label">CLIENT SECRET</span>
                  </label>
                  <input
                    id="gitee-client-secret"
                    type="password"
                    value={giteeClientSecretInput}
                    onChange={(event) => setGiteeClientSecretInput(event.target.value)}
                    autoComplete="off"
                  />
                </div>
                <p className="ob-field-hint">
                  {giteeConfigured
                    ? "Leave the Client Secret blank to keep the saved secret."
                    : "Paste the Client ID and Client Secret from your Gitee OAuth app."}
                </p>
                {(giteeFormError ?? oauthClientError) && (
                  <div className="ob-error" role="alert">{giteeFormError ?? oauthClientError}</div>
                )}
                <div className="ob-credential-actions">
                  <button
                    type="button"
                    className="btn btn-forest"
                    onClick={() => void handleSaveGiteeCredentials()}
                    disabled={savingGiteeCredentials}
                  >
                    {savingGiteeCredentials
                      ? "Saving…"
                      : giteeConfigured
                        ? "Update credentials"
                        : "Save credentials"}
                  </button>
                  {giteeConfigured && (
                    <button
                      type="button"
                      className="link-inline"
                      onClick={handleCancelUpdateGiteeCredentials}
                      disabled={savingGiteeCredentials}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </>
            )}

            <div className="ob-callback">
              <div className="ob-callback-row">
                <span>Callback URL</span>
                <code>{callbackUrl}</code>
                <button
                  type="button"
                  className="link-inline"
                  onClick={() => void copyText(callbackUrl, "callback-url")}
                >
                  {copied === "callback-url" ? "Copied" : "Copy"}
                </button>
              </div>
              <span className="ob-callback-note">
                {giteeConfigured
                  ? "Configuration saved. You can authorize now."
                  : "Add this callback URL to your Gitee OAuth app, then save the credentials."}
              </span>
            </div>

            {giteeConfigured && !editingGiteeCredentials && (
              <>
                {giteeLoading ? (
                  <>
                    <div className="wait-row">
                      <span className="spinner" />
                      <span>Waiting for Gitee callback…</span>
                    </div>
                    <p className="ob-wait-note">
                      Finish authorizing in the browser tab that just opened. This window continues
                      automatically when Gitee redirects back.
                    </p>
                  </>
                ) : giteeAuthStatus === "authorized" ? (
                  <div className="wait-row">
                    <span className="spinner" />
                    <span>Authorized — opening editor setup…</span>
                  </div>
                ) : giteeVisibleError ? (
                  <>
                    <div className="ob-error" role="alert">{giteeVisibleError}</div>
                    <div className="ob-actions-row">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleAuthorizeGitee()}
                      >
                        Retry
                      </button>
                      <button
                        type="button"
                        className="link-inline"
                        onClick={() => setStep("step1")}
                      >
                        Back
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-forest btn-block ob-open-btn"
                      onClick={() => void handleAuthorizeGitee()}
                      disabled={oauthClientLoading || savingGiteeCredentials}
                    >
                      <span>Authorize with Gitee</span>
                      <ExternalIcon className="ico" />
                    </button>
                    <p className="ob-wait-note">
                      A browser window will open for Gitee authorization.
                    </p>
                  </>
                )}
              </>
            )}
          </section>
        )}

        {step === "manual" && (
          <section className="ob-card">
            <div className="ob-topline">
              <button type="button" className="ob-back" onClick={() => setStep("step1")}>
                ← Back
              </button>
              <span className="ob-step-label">MANUAL · GIT REMOTE</span>
            </div>
            <h2>Connect a remote<br />manually.</h2>
            <p className="ob-desc">
              Choose a host, enter an SSH or HTTPS URL, and pick or generate an SSH key. Manual
              setup stays available as an advanced path.
            </p>
            <div className="ob-platforms">
              {PLATFORMS.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={platform === name ? "active" : ""}
                  onClick={() => setPlatform(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="ob-field">
              <span className="ob-field-label">GIT URL</span>
              <input
                value={gitUrl}
                onChange={(event) => {
                  setGitUrl(event.target.value);
                  setLastTestedUrl(null);
                  setRemoteLocalError(null);
                }}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
              />
            </div>
            <p className="ob-field-hint">
              Suggested for {platform}: <code>{suggestion}</code>
            </p>
            <div className="ob-field">
              <span className="ob-field-label">SSH KEY</span>
              <select
                value={selectedKeyPath ?? ""}
                onChange={(event) => setSelectedKeyPath(event.target.value || null)}
                disabled={sshKeyScanLoading || generatingSshKey}
              >
                {sshKeyScanLoading && sshKeys.length === 0 ? (
                  <option value="">Scanning local SSH keys…</option>
                ) : sshKeys.length === 0 ? (
                  <option value="">No SSH keys found — generate a new key</option>
                ) : (
                  <>
                    {!selectedKeyPath && <option value="">Select an SSH key…</option>}
                    {sshKeys.map((candidate) => (
                      <option key={candidate.path} value={candidate.path}>
                        {candidate.path}
                        {candidate.recommended ? " · recommended" : ""}
                        {candidate.encrypted ? " · encrypted" : ""}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>
            {selectedCandidate && (
              <p className="ob-key-detail">
                {selectedCandidate.source}
                {selectedCandidate.recommended ? " · recommended" : ""}
                {selectedCandidate.encrypted ? " · encrypted" : " · unencrypted"}
                {selectedCandidate.reason ? ` · ${selectedCandidate.reason}` : ""}
              </p>
            )}
            <div className="ob-inline-actions">
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => void handleGenerateSshKey()}
                disabled={generatingSshKey || sshKeyScanLoading}
              >
                {generatingSshKey ? "Generating key…" : "Generate a new key…"}
              </button>
              <button
                type="button"
                className="link-inline"
                onClick={() => void runSshScan()}
                disabled={sshKeyScanLoading || generatingSshKey}
              >
                {sshKeyScanLoading ? "Scanning…" : "Rescan keys"}
              </button>
            </div>
            {(sshLocalError ?? sshKeyError) && (
              <div className="ob-error" role="alert">{sshLocalError ?? sshKeyError}</div>
            )}
            <div className="ob-manual-row">
              <label>
                <span className="ob-field-label">BRANCH</span>
                <input
                  value={branch}
                  onChange={(event) => setBranch(event.target.value)}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                />
              </label>
              <button
                type="button"
                className="link-inline"
                disabled={!deployKeysUrl}
                title={
                  deployKeysUrl
                    ? "Open the Deploy Keys page for this remote"
                    : "Enter an SSH remote URL to get a Deploy Keys link"
                }
                onClick={() => {
                  if (deployKeysUrl) openUrl(deployKeysUrl);
                }}
              >
                Deploy Keys ↗
              </button>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => void handleTestRemote()}
                disabled={remoteTestLoading || !currentGitUrl}
              >
                {remoteTestLoading ? "Testing…" : "Test connection"}
              </button>
            </div>
            <p className={remoteStatusClass}>{remoteStatusText}</p>
            <button
              type="button"
              className="btn btn-primary btn-block ob-continue-btn"
              disabled={!currentGitUrl}
              onClick={() => setStep("editor")}
            >
              Continue to editor integrations →
            </button>
          </section>
        )}

        {step === "editor" && (
          <section className="ob-card">
            <div className="ob-topline">
              <button type="button" className="ob-back" onClick={handleEditorBack}>
                ← Back
              </button>
              <span className="ob-step-label">EDITOR INTEGRATIONS</span>
            </div>
            <h2>Connect your<br />AI editors.</h2>
            <p className="ob-desc">
              GitMemo injects rules and capture hooks for the editors you choose. You can change
              this later in Settings → Integrations.
            </p>
            {mode === "oauth" && oauthSummary && (
              <div className="repo-card ob-editor-repo">
                <ProviderBadge provider={oauthSummaryProvider} />
                <div className="repo-copy">
                  <strong>{oauthSummary.repoFullName ?? "Repository connected"}</strong>
                  <span>
                    {oauthSummaryProviderLabel} ·{" "}
                    {oauthSummary.repoCreated ? "created private repository" : "existing private repository"}
                    {oauthSummary.userLogin ? ` · @${oauthSummary.userLogin}` : ""}
                  </span>
                </div>
                <span className="repo-badge">Connected</span>
              </div>
            )}
            <div className="ob-editor-list">
              {EDITORS.map((editor) => (
                <label key={editor.key} className="ob-editor-option">
                  <input
                    type="checkbox"
                    checked={editors[editor.key]}
                    onChange={() =>
                      setEditors((prev) => ({ ...prev, [editor.key]: !prev[editor.key] }))
                    }
                  />
                  <span>
                    <strong>{editor.label}</strong> · {editor.detail}
                  </span>
                </label>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-block ob-continue-btn"
              onClick={handleInitialize}
            >
              Initialize library →
            </button>
          </section>
        )}

        {step === "init" && (
          <section className="ob-card">
            <div className="ob-topline">
              <span className="ob-step-label">INITIALIZING LIBRARY</span>
            </div>
            <h2>
              {initializing
                ? "Setting things up…"
                : initResult?.ok
                  ? "Library initialized."
                  : "Setup needs attention."}
            </h2>
            <p className="ob-desc">
              {initializing
                ? "Preparing folders, Git, configuration, and editor integrations. Every step reports its own result."
                : initResult?.ok
                  ? "Every setup step completed successfully. Continue to see your library summary."
                  : "Review the step results below. Retry the same setup or go back to adjust your choices."}
            </p>
            {initSteps.length > 0 && (
              <div className="ob-steps-lab">
                {initSteps.map((initStep) => (
                  <div
                    key={initStep.id}
                    className={`ob-mini-step ob-init-step${initStep.ok ? "" : " fail"}`}
                  >
                    <span className="step-num">
                      {initStep.ok ? (
                        <CheckIcon className="step-check" />
                      ) : (
                        <XIcon className="step-check" />
                      )}
                    </span>
                    <div>
                      <strong>{initStep.title}</strong>
                      <span>{initStep.message}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {initializing && (
              <div className="wait-row">
                <span className="spinner" />
                <span>Initializing…</span>
              </div>
            )}
            {!initializing && initFailureMessage && (
              <>
                <div className="ob-error" role="alert">{initFailureMessage}</div>
                <div className="ob-actions-row">
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleInitRetry}>
                    Retry
                  </button>
                  <button type="button" className="link-inline" onClick={() => setStep("editor")}>
                    Back to editor setup
                  </button>
                </div>
              </>
            )}
            {!initializing && !initFailureMessage && initResult?.ok && (
              <button
                type="button"
                className="btn btn-primary btn-block ob-continue-btn"
                onClick={() => setStep("success")}
              >
                Continue to result →
              </button>
            )}
          </section>
        )}

        {step === "success" && (
          <section className="ob-card success">
            <div className="success-mark"><TrinketIcon paint="check" /></div>
            <div className="ob-step-label">
              {mode === "oauth"
                ? `CONNECTED · ${oauthSummaryProviderLabel.toUpperCase()} REPOSITORY READY`
                : mode === "manual"
                  ? "CONNECTED · REMOTE READY"
                  : "READY · LOCAL LIBRARY CREATED"}
            </div>
            <h2>{mode === "oauth" ? "Connected!" : "You're all set!"}</h2>
            <p className="ob-desc ob-success-desc">
              Your memory library is ready. Start tidying up in Notes, or let the clipboard begin
              remembering.
            </p>
            <div className="repo-card">
              {mode === "oauth" ? (
                <ProviderBadge provider={oauthSummaryProvider} />
              ) : (
                <span className="provider-icon"><TrinketIcon paint="folder" /></span>
              )}
              <div className="repo-copy">
                {mode === "oauth" ? (
                  <>
                    <strong>{oauthSummary?.repoFullName ?? successRemote ?? "Repository connected"}</strong>
                    <span>
                      {oauthSummaryProviderLabel} · Private repository ·{" "}
                      {oauthSummary?.repoCreated ? "created" : "connected"}
                      {oauthSummary?.userLogin ? ` · signed in as @${oauthSummary.userLogin}` : ""}
                    </span>
                  </>
                ) : (
                  <>
                    <strong>{libraryPath || "GitMemo library"}</strong>
                    <span>
                      {mode === "manual"
                        ? successRemote || "Manual remote"
                        : "Local only — no remote connected"}{" "}
                      · branch {successBranch}
                    </span>
                  </>
                )}
              </div>
              <span className="repo-badge">
                {mode === "oauth" ? "Synced" : mode === "manual" ? "Remote" : "Local"}
              </span>
            </div>
            {mode === "oauth" && libraryPath && (
              <p className="ob-success-path">
                Library location · <code>{libraryPath}</code>
              </p>
            )}
            {(oauthSummary?.repoHtmlUrl || successDeployKeysUrl || sshPublicKey) && (
              <div className="success-links">
                {oauthSummary?.repoHtmlUrl && (
                  <button
                    type="button"
                    className="link-inline"
                    onClick={() =>
                      openUrl(oauthSummary.repoHtmlUrl!)
                    }
                  >
                    Open repository ↗
                  </button>
                )}
                {successDeployKeysUrl && (
                  <button
                    type="button"
                    className="link-inline"
                    onClick={() => openUrl(successDeployKeysUrl)}
                  >
                    Deploy keys ↗
                  </button>
                )}
                {sshPublicKey && (
                  <button
                    type="button"
                    className="link-inline"
                    onClick={() => void copyText(sshPublicKey, "ssh-key")}
                  >
                    {copied === "ssh-key" ? "SSH public key copied" : "Copy SSH public key"}
                  </button>
                )}
              </div>
            )}
            <div className="success-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={onEnterLibrary}>
                Enter library →
              </button>
              {!restartConfirm && (
                <button type="button" className="link-inline" onClick={() => setRestartConfirm(true)}>
                  Switch account / start over
                </button>
              )}
            </div>
            {restartConfirm && (
              <div className="ob-error ob-restart-confirm" role="status">
                <span>
                  This library is already set up. Starting over won't delete local files, but
                  signing in again may switch the synced repository.
                </span>
                <div className="ob-actions-row">
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleRestartConfirm}>
                    Start over
                  </button>
                  <button
                    type="button"
                    className="link-inline"
                    onClick={() => setRestartConfirm(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
