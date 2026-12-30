import { useState, useCallback, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useI18n, type Locale } from "../hooks/useI18n";
import { usePlatformFlags } from "../hooks/usePlatform";
import {
  Globe, HardDrive, Cloud, GitBranch, Code2, ChevronRight,
  Loader2, Copy, Rocket, ExternalLink, KeyRound,
} from "lucide-react";
import { AppIcon } from "./base/AppIcon";
import {
  SetupBadge,
  SetupBadgeRow,
  SetupBrand,
  SetupButton,
  SetupButtonRow,
  SetupCandidateList,
  SetupCenteredBlock,
  SetupCheck,
  SetupCheckbox,
  SetupDoneIcon,
  SetupFieldHint,
  SetupHeroIcon,
  SetupInfoPanel,
  SetupInfoRow,
  SetupInlineActions,
  SetupInput,
  SetupLanguageMark,
  SetupLogBody,
  SetupLogIcon,
  SetupLogItem,
  SetupLogPanel,
  SetupOptionButton,
  SetupOptionCopy,
  SetupOptionIcon,
  SetupPanel,
  SetupPlatformButton,
  SetupPlatformGrid,
  SetupPublicKeyBox,
  SetupResultList,
  SetupResultRow,
  SetupRunningLayout,
  SetupSectionLabel,
  SetupSidebar,
  SetupSidebarStack,
  SetupStack,
  SetupStepItem,
  SetupStepList,
  SetupText,
  SetupTip,
  SetupTitle,
  SetupValueGrid,
  SetupValueRow,
  SetupWizardFrame,
} from "./domain/setup/SetupWizardComponents";
import {
  getAccessTokenHelpUrl,
  getDoneDeployKeysUrl,
  getEditorBackStep,
  getGitUrlPlaceholder,
  getInitGitmemoRequest,
  getLatestInitLog,
  getRetrySetupStep,
  getSelectedSshKeyPath,
  getSetupNavSteps,
  getSetupSidebarTipKey,
  getSetupStepIndex,
  getSetupSteps,
  hasOnlyEncryptedSshKeys,
  isHttpsRemoteUrl,
  isMobileRemoteReady,
  isRemoteSetupReady,
  isRemoteStorageMode,
  isSetupSucceeded,
  isSshRemoteSetup,
  shouldShowSetupError,
  shouldShowSetupStepIndicator,
  type GitPlatform,
  type InitProgressEvent,
  type InitResult,
  type SshKeyCandidate,
  type SshKeyScanResult,
  type StorageMode,
  type WizardStep,
} from "./domain/setup/setupWizardLogic";

const PLATFORM_META: Record<GitPlatform, {
  label: string;
  placeholder: string;
  repoLimit: string;
  fileLimit: string;
  freeStorage: string;
  color: string;
}> = {
  github: {
    label: "GitHub",
    placeholder: "git@github.com:user/gitmemo-data.git",
    repoLimit: "< 5GB",
    fileLimit: "100MB",
    freeStorage: "unlimited",
    color: "var(--gm-provider-github)",
  },
  gitlab: {
    label: "GitLab",
    placeholder: "git@gitlab.com:user/gitmemo-data.git",
    repoLimit: "10GB",
    fileLimit: "—",
    freeStorage: "5GB",
    color: "var(--gm-provider-gitlab)",
  },
  gitee: {
    label: "Gitee",
    placeholder: "git@gitee.com:user/gitmemo-data.git",
    repoLimit: "500MB",
    fileLimit: "100MB",
    freeStorage: "5GB",
    color: "var(--gm-provider-gitee)",
  },
  bitbucket: {
    label: "Bitbucket",
    placeholder: "git@bitbucket.org:user/gitmemo-data.git",
    repoLimit: "4GB",
    fileLimit: "—",
    freeStorage: "1GB",
    color: "var(--gm-provider-bitbucket)",
  },
  other: {
    label: "Other",
    placeholder: "git@your-server.com:user/gitmemo-data.git",
    repoLimit: "—",
    fileLimit: "—",
    freeStorage: "—",
    color: "var(--gm-provider-other)",
  },
};

interface OAuthClientStatus {
  github_client_id: string;
  github_configured: boolean;
  gitee_client_id: string;
  gitee_configured: boolean;
  gitee_callback: string;
}

interface OAuthDeviceInfo {
  user_code: string;
  verification_uri: string;
  interval: number;
  expires_in: number;
}

interface OAuthPollResult {
  status: string;
  wait_seconds?: number;
  error?: string;
  provider?: "github" | "gitee";
  user_login?: string;
  repo_full_name?: string;
  repo_html_url?: string;
  repo_clone_url?: string;
  repo_created?: boolean;
}

export function SetupWizard({ onComplete }: { onComplete: (needsRemoteSync?: boolean) => void }) {
  const { t, locale, setLocale } = useI18n();
  const { isMobile, isDesktop } = usePlatformFlags();
  const isZh = locale === "zh";
  const [step, setStep] = useState<WizardStep>("language");
  const [lang, setLang] = useState<Locale>(locale);
  const [storageMode, setStorageMode] = useState<StorageMode>("local");
  const [platform, setPlatform] = useState<GitPlatform | null>(null);
  const [gitUrl, setGitUrl] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [editors, setEditors] = useState<string[]>([]);
  const [sshCandidates, setSshCandidates] = useState<SshKeyCandidate[]>([]);
  const [selectedSshKeyPath, setSelectedSshKeyPath] = useState<string | null>(null);
  const [deployKeysUrl, setDeployKeysUrl] = useState<string | null>(null);
  const [scanningSsh, setScanningSsh] = useState(false);
  const [sshScanError, setSshScanError] = useState("");
  const [generatingSshKey, setGeneratingSshKey] = useState(false);
  const [result, setResult] = useState<InitResult | null>(null);
  const [error, setError] = useState("");
  const [sshKeyCopied, setSshKeyCopied] = useState(false);
  const [entering, setEntering] = useState(false);
  const [initLogs, setInitLogs] = useState<InitProgressEvent[]>([]);
  const initLogRef = useRef<HTMLDivElement | null>(null);
  const [remoteAuthMode, setRemoteAuthMode] = useState<"oauth" | "manual">("oauth");
  const [oauthProvider, setOauthProvider] = useState<"github" | "gitee">("github");
  const [oauthClientStatus, setOauthClientStatus] = useState<OAuthClientStatus | null>(null);
  const [oauthClientIdInput, setOauthClientIdInput] = useState("");
  const [oauthClientSecretInput, setOauthClientSecretInput] = useState("");
  const [oauthSaving, setOauthSaving] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthError, setOauthError] = useState("");
  const [oauthDevice, setOauthDevice] = useState<OAuthDeviceInfo | null>(null);
  const [showOAuthConfig, setShowOAuthConfig] = useState(false);
  const [oauthConnected, setOauthConnected] = useState<{
    provider: "github" | "gitee";
    userLogin: string;
    repoFullName: string;
    repoHtmlUrl: string;
    repoCloneUrl: string;
    repoCreated: boolean;
  } | null>(null);

  useEffect(() => {
    let disposed = false;
    const unlisten = listen<InitProgressEvent>("setup-init-progress", ({ payload }) => {
      if (disposed) return;
      setInitLogs(prev => [...prev.slice(-80), payload]);
    });
    return () => {
      disposed = true;
      void unlisten.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    initLogRef.current?.scrollTo({ top: initLogRef.current.scrollHeight });
  }, [initLogs]);

  useEffect(() => {
    if (!isDesktop) return;
    let cancelled = false;
    void invoke<OAuthClientStatus>("oauth_get_client_status")
      .then((status) => {
        if (!cancelled) setOauthClientStatus(status);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isDesktop]);

  useEffect(() => {
    if (!oauthClientStatus) return;
    setOauthClientIdInput(
      oauthProvider === "github"
        ? (oauthClientStatus.github_client_id ?? "")
        : (oauthClientStatus.gitee_client_id ?? "")
    );
    setOauthClientSecretInput("");
  }, [oauthProvider, oauthClientStatus]);

  const handleLangSelect = useCallback((value: Locale) => {
    setLang(value);
    setLocale(value);
    void invoke<string>("set_language", { lang: value }).catch(() => undefined);
  }, [setLocale]);

  const toggleEditor = useCallback((editor: string) => {
    setEditors(prev => (
      prev.includes(editor) ? prev.filter(e => e !== editor) : [...prev, editor]
    ));
  }, []);

  const trimmedGitUrl = gitUrl.trim();
  const isSshRemote = isSshRemoteSetup(isDesktop, storageMode, trimmedGitUrl);
  const isHttpsRemote = isHttpsRemoteUrl(trimmedGitUrl);
  const mobileRemoteReady = isMobileRemoteReady(isMobile, storageMode, isHttpsRemote, accessToken);
  const manualRemoteReady = isRemoteSetupReady({ storageMode, platform, trimmedGitUrl, mobileRemoteReady });
  const oauthModeActive = !isMobile && isRemoteStorageMode(storageMode) && remoteAuthMode === "oauth";
  const oauthConfigured = oauthProvider === "github"
    ? Boolean(oauthClientStatus?.github_configured)
    : Boolean(oauthClientStatus?.gitee_configured);
  const oauthReady = oauthModeActive && Boolean(oauthConnected?.repoCloneUrl) && !oauthBusy;
  const remoteReady = isRemoteStorageMode(storageMode)
    ? (oauthModeActive ? oauthReady : manualRemoteReady)
    : true;

  const selectOAuthProvider = useCallback((next: "github" | "gitee") => {
    if (oauthBusy) return;
    setOauthProvider(next);
    setOauthError("");
    setOauthDevice(null);
    setShowOAuthConfig(false);
    setOauthConnected(null);
    setGitUrl("");
    setPlatform(null);
  }, [oauthBusy]);

  const saveOAuthClient = useCallback(async () => {
    setOauthSaving(true);
    setOauthError("");
    try {
      const status = await invoke<OAuthClientStatus>("oauth_save_client", {
        provider: oauthProvider,
        clientId: oauthClientIdInput.trim(),
        clientSecret: oauthProvider === "gitee" ? oauthClientSecretInput.trim() : null,
      });
      setOauthClientStatus(status);
      setOauthClientSecretInput("");
      setShowOAuthConfig(false);
    } catch (e) {
      setOauthError(`${e}`);
    } finally {
      setOauthSaving(false);
    }
  }, [oauthProvider, oauthClientIdInput, oauthClientSecretInput]);

  const acceptOAuthConnected = useCallback((res: OAuthPollResult) => {
    if (!res.repo_clone_url || !res.user_login) return;
    const provider: "github" | "gitee" = res.provider === "gitee" ? "gitee" : "github";
    setOauthConnected({
      provider,
      userLogin: res.user_login,
      repoFullName: res.repo_full_name ?? "gitmemo-data",
      repoHtmlUrl: res.repo_html_url ?? "",
      repoCloneUrl: res.repo_clone_url,
      repoCreated: Boolean(res.repo_created),
    });
    setGitUrl(res.repo_clone_url);
    setPlatform(provider);
    setOauthDevice(null);
    setOauthError("");
    setOauthBusy(false);
  }, []);

  const startOAuthLogin = useCallback(async () => {
    if (oauthBusy || oauthSaving) return;
    setOauthError("");
    if (!oauthConfigured) {
      setOauthError(isZh ? "请先保存 OAuth 应用配置" : "Save the OAuth app configuration first");
      return;
    }
    setOauthBusy(true);
    try {
      if (oauthProvider === "gitee") {
        const res = await invoke<OAuthPollResult>("oauth_gitee_login", {
          repo: "gitmemo-data",
          createRepo: true,
          lang,
        });
        if (res.status === "authorized") {
          acceptOAuthConnected(res);
        } else {
          setOauthError(res.error ?? "Gitee authorization failed");
          setOauthBusy(false);
        }
        return;
      }
      const device = await invoke<OAuthDeviceInfo>("oauth_github_start", {
        repo: "gitmemo-data",
        createRepo: true,
        lang,
      });
      setOauthDevice(device);
      void openUrl(device.verification_uri).catch(() => undefined);
      let wait = Math.max(device.interval || 5, 1);
      for (let attempt = 0; attempt < 200; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, wait * 1000));
        const res = await invoke<OAuthPollResult>("oauth_github_poll");
        if (res.status === "authorized") {
          acceptOAuthConnected(res);
          return;
        }
        if (res.status === "error") {
          setOauthError(res.error ?? "GitHub authorization failed");
          setOauthBusy(false);
          setOauthDevice(null);
          return;
        }
        if (res.wait_seconds && res.wait_seconds > 0) wait = res.wait_seconds;
      }
      setOauthError(isZh ? "GitHub 授权超时，请重试" : "GitHub authorization timed out");
      setOauthBusy(false);
      setOauthDevice(null);
    } catch (e) {
      setOauthError(`${e}`);
      setOauthBusy(false);
      setOauthDevice(null);
    }
  }, [oauthBusy, oauthSaving, oauthConfigured, oauthProvider, lang, isZh, acceptOAuthConnected]);

  const loadSshCandidates = useCallback(async () => {
    if (!isSshRemote) {
      setSshCandidates([]);
      setSelectedSshKeyPath(null);
      setDeployKeysUrl(null);
      setSshScanError("");
      setStep("editors");
      return;
    }

    setScanningSsh(true);
    setSshScanError("");
    try {
      const scan = await invoke<SshKeyScanResult>("scan_ssh_keys", { gitUrl });
      setSshCandidates(scan.candidates);
      setSelectedSshKeyPath(getSelectedSshKeyPath(scan));
      setDeployKeysUrl(scan.deploy_keys_url ?? null);
      setStep("ssh_key");
    } catch (e) {
      setSshScanError(`${e}`);
    } finally {
      setScanningSsh(false);
    }
  }, [gitUrl, isSshRemote]);

  const generateSshKey = useCallback(async () => {
    setGeneratingSshKey(true);
    setSshScanError("");
    try {
      const candidate = await invoke<SshKeyCandidate>("generate_ssh_key", { gitUrl });
      setSshCandidates(prev => {
        const next = prev
          .filter(item => item.path !== candidate.path)
          .map(item => ({ ...item, recommended: false }));
        return [candidate, ...next];
      });
      setSelectedSshKeyPath(candidate.path);
    } catch (e) {
      setSshScanError(`${e}`);
    } finally {
      setGeneratingSshKey(false);
    }
  }, [gitUrl]);

  const runInit = useCallback(async () => {
    setStep("running");
    setError("");
    setResult(null);
    setInitLogs([{
      step: "start",
      status: "running",
      message: t("setup.initStarting"),
    }]);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => setTimeout(resolve, 80));
    try {
      const res = await invoke<InitResult>("init_gitmemo", {
        request: getInitGitmemoRequest({
          lang,
          storageMode,
          gitUrl,
          isDesktop,
          isSshRemote,
          selectedSshKeyPath,
          isMobile,
          accessToken,
          editors,
        }),
      });
      setResult(res);
      setStep("done");
    } catch (e) {
      setError(`${e}`);
      setStep("done");
    }
  }, [lang, storageMode, gitUrl, isDesktop, isSshRemote, selectedSshKeyPath, isMobile, accessToken, editors, t]);

  const copySshKey = useCallback((publicKey?: string | null) => {
    if (!publicKey) return;
    void navigator.clipboard.writeText(publicKey);
    setSshKeyCopied(true);
    setTimeout(() => setSshKeyCopied(false), 2000);
  }, []);

  const steps = getSetupSteps(isDesktop, isSshRemote);
  const stepIndex = getSetupStepIndex(steps, step);
  const showStepIndicator = shouldShowSetupStepIndicator(stepIndex);
  const selectedPlatformMeta = platform ? PLATFORM_META[platform] : null;
  const setupSucceeded = isSetupSucceeded(result);
  const showSetupError = shouldShowSetupError(error, result);
  const retryStep = getRetrySetupStep(isDesktop, storageMode);
  const selectedSshCandidate = sshCandidates.find(candidate => candidate.path === selectedSshKeyPath) ?? null;
  const doneDeployKeysUrl = getDoneDeployKeysUrl(result, deployKeysUrl);
  const latestInitLog = getLatestInitLog(initLogs);
  const gitUrlPlaceholder = getGitUrlPlaceholder(isMobile, selectedPlatformMeta?.placeholder);

  const stepTitles: Partial<Record<WizardStep, string>> = {
    language: "Welcome to GitMemo",
    storage: t("setup.storageTitle"),
    ssh_key: t("setup.sshSelectTitle"),
    editors: t("setup.editorsTitle"),
    running: t("setup.settingUp"),
    done: showSetupError ? t("setup.failed") : t("setup.complete"),
  };

  const stepDescriptions: Partial<Record<WizardStep, string>> = {
    language: "Choose your preferred language",
    storage: isMobile ? t("setup.mobileStorageDesc") : t("setup.storageDesc"),
    ssh_key: t("setup.sshSelectDesc"),
    editors: t("setup.editorsDesc"),
    running: isMobile ? t("setup.mobilePleaseWait") : t("setup.pleaseWait"),
    done: showSetupError
      ? (isRemoteStorageMode(storageMode)
          ? (isMobile
              ? t("setup.mobileRemoteErrorDesc")
              : "Setup did not complete. Check the failed steps and retry after confirming your remote access.")
          : "Setup did not complete. Review the failed steps below and retry.")
      : t("setup.completeDesc"),
  };

  const navSteps = getSetupNavSteps(steps, step, stepTitles);
  const sidebarTip = t(getSetupSidebarTipKey(step, storageMode, isMobile));

  const sidebar = (
    <SetupSidebar mobile={isMobile}>
      <SetupSidebarStack>
        <SetupBrand title={stepTitles[step]} description={stepDescriptions[step]} />
        {!isMobile && (
          <SetupValueGrid>
            <SetupValueRow label={t("dashboard.storage")} value="~/.gitmemo" />
            <SetupValueRow
              label={t("settings.remoteRepo")}
              value={isRemoteStorageMode(storageMode) ? (selectedPlatformMeta?.label ?? "Git") : t("settings.noRemote")}
            />
            <SetupValueRow
              label={t("dashboard.syncStatus")}
              value={isRemoteStorageMode(storageMode) ? t("setup.remoteMode") : t("setup.localMode")}
            />
          </SetupValueGrid>
        )}
      </SetupSidebarStack>

      {showStepIndicator && (
        <SetupStepList mobile={isMobile}>
          {navSteps.map(({ key, label, active, complete }, index) => (
            <SetupStepItem
              key={key}
              index={index}
              label={label}
              active={active}
              complete={complete}
              mobile={isMobile}
            />
          ))}
        </SetupStepList>
      )}

      {!isMobile && <SetupTip title={t("setup.tipTitle")}>{sidebarTip}</SetupTip>}
    </SetupSidebar>
  );

  return (
    <SetupWizardFrame mobile={isMobile} done={step === "done"} sidebar={sidebar}>
      {step === "language" && (
        <SetupPanel mobile={isMobile}>
          <SetupHeroIcon icon={Globe} />
          <SetupStack gap="lg">
            <SetupStack gap="sm">
              <SetupOptionButton selected={lang === "en"} onClick={() => handleLangSelect("en")}>
                <SetupLanguageMark>EN</SetupLanguageMark>
                <SetupOptionCopy title="English" />
                <SetupCheck selected={lang === "en"} />
              </SetupOptionButton>
              <SetupOptionButton selected={lang === "zh"} onClick={() => handleLangSelect("zh")}>
                <SetupLanguageMark>ZH</SetupLanguageMark>
                <SetupOptionCopy title="中文" />
                <SetupCheck selected={lang === "zh"} />
              </SetupOptionButton>
            </SetupStack>
            <SetupButton onClick={() => setStep("storage")} icon={ChevronRight} iconPosition="end">
              {t("setup.next")}
            </SetupButton>
          </SetupStack>
        </SetupPanel>
      )}

      {step === "storage" && (
        <SetupPanel mobile={isMobile}>
          <SetupHeroIcon icon={HardDrive} />
          <SetupBadgeRow>
            <SetupBadge tone="success">{t("setup.localMode")}</SetupBadge>
            <SetupBadge tone="accent">Git</SetupBadge>
            <SetupBadge tone={isRemoteStorageMode(storageMode) ? "warning" : "muted"}>
              {isRemoteStorageMode(storageMode) ? t("setup.remoteMode") : t("settings.noRemote")}
            </SetupBadge>
          </SetupBadgeRow>

          <SetupStack gap="lg">
            <SetupStack gap="sm">
              <SetupOptionButton selected={storageMode === "local"} compact onClick={() => setStorageMode("local")}>
                <SetupOptionIcon icon={HardDrive} tone="success" />
                <SetupOptionCopy title={t("setup.localMode")} description={t("setup.localModeDesc")} />
                <SetupCheck selected={storageMode === "local"} />
              </SetupOptionButton>
              <SetupOptionButton selected={isRemoteStorageMode(storageMode)} compact onClick={() => setStorageMode("remote")}>
                <SetupOptionIcon icon={Cloud} tone="accent" />
                <SetupOptionCopy title={t("setup.remoteMode")} description={t("setup.remoteModeDesc")} />
                <SetupCheck selected={isRemoteStorageMode(storageMode)} />
              </SetupOptionButton>
            </SetupStack>

            {isRemoteStorageMode(storageMode) && !isMobile && (
              <SetupStack gap="sm">
                <SetupSectionLabel>{isZh ? "同步接入方式" : "Sync setup"}</SetupSectionLabel>
                <SetupOptionButton
                  selected={remoteAuthMode === "oauth"}
                  compact
                  onClick={() => { if (!oauthBusy) setRemoteAuthMode("oauth"); }}
                >
                  <SetupOptionIcon icon={Cloud} tone="accent" />
                  <SetupOptionCopy
                    title={isZh ? "OAuth 一键登录（推荐）" : "One-click OAuth login (recommended)"}
                    description={isZh ? "用 GitHub / Gitee 登录，自动创建或接入私有仓库，无需 SSH" : "Sign in with GitHub / Gitee; creates or attaches the private repo without SSH"}
                  />
                  <SetupCheck selected={remoteAuthMode === "oauth"} />
                </SetupOptionButton>
                <SetupOptionButton
                  selected={remoteAuthMode === "manual"}
                  compact
                  onClick={() => { if (!oauthBusy) setRemoteAuthMode("manual"); }}
                >
                  <SetupOptionIcon icon={KeyRound} tone="muted" />
                  <SetupOptionCopy
                    title={isZh ? "手动配置（SSH / HTTPS / Token）" : "Manual setup (SSH / HTTPS / Token)"}
                    description={isZh ? "兼容已有远端与高级用户" : "For existing remotes and advanced users"}
                  />
                  <SetupCheck selected={remoteAuthMode === "manual"} />
                </SetupOptionButton>
              </SetupStack>
            )}

            {isRemoteStorageMode(storageMode) && (isMobile || remoteAuthMode === "manual") && (
              <SetupStack gap="sm">
                <SetupSectionLabel>{t("setup.platformTitle")}</SetupSectionLabel>
                <SetupPlatformGrid>
                  {(Object.keys(PLATFORM_META) as GitPlatform[]).map(item => {
                    const meta = PLATFORM_META[item];
                    return (
                      <SetupPlatformButton
                        key={item}
                        selected={platform === item}
                        platform={item}
                        label={item === "other" ? t("setup.platformOther") : meta.label}
                        onClick={() => setPlatform(item)}
                      />
                    );
                  })}
                </SetupPlatformGrid>

                {platform && (
                  <SetupStack gap="sm">
                    {selectedPlatformMeta && platform !== "other" && (
                      <SetupFieldHint>
                        {t("setup.repoLimit")}: {selectedPlatformMeta.repoLimit}
                        {" · "}
                        {t("setup.fileLimit")}: {selectedPlatformMeta.fileLimit}
                        {" · "}
                        {t("setup.freeStorage")}: {selectedPlatformMeta.freeStorage}
                      </SetupFieldHint>
                    )}
                    <SetupInput
                      type="text"
                      value={gitUrl}
                      onChange={(e) => setGitUrl(e.target.value)}
                      placeholder={gitUrlPlaceholder}
                    />
                    <SetupFieldHint>
                      {isMobile ? t("setup.mobileGitUrlHint") : t("setup.gitUrlHint")}
                    </SetupFieldHint>

                    {isMobile && (
                      <>
                        <SetupInput
                          type="text"
                          value={accessToken}
                          onChange={(e) => setAccessToken(e.target.value)}
                          placeholder={t("setup.mobileAccessToken")}
                        />
                        <SetupFieldHint tone={trimmedGitUrl && !isHttpsRemote ? "danger" : "muted"}>
                          {trimmedGitUrl && !isHttpsRemote ? t("setup.mobileHttpsRequired") : t("setup.mobileTokenHint")}
                        </SetupFieldHint>
                        <SetupInfoPanel>
                          <SetupStack gap="sm">
                            <SetupInfoRow>
                              <AppIcon icon={KeyRound} size="xs" tone="accent" />
                              <SetupText>{t("setup.mobileTokenGuide")}</SetupText>
                            </SetupInfoRow>
                            <SetupButton
                              variant="secondary"
                              icon={ExternalLink}
                              iconPosition="end"
                              onClick={() => void openUrl(getAccessTokenHelpUrl(trimmedGitUrl, platform))}
                            >
                              {t("setup.createAccessToken")}
                            </SetupButton>
                          </SetupStack>
                        </SetupInfoPanel>
                      </>
                    )}
                  </SetupStack>
                )}
              </SetupStack>
            )}

            {oauthModeActive && (
              <SetupStack gap="sm">
                <SetupSectionLabel>{isZh ? "OAuth 登录" : "OAuth login"}</SetupSectionLabel>
                <SetupStack gap="sm">
                  <SetupOptionButton
                    selected={oauthProvider === "github"}
                    compact
                    onClick={() => selectOAuthProvider("github")}
                  >
                    <SetupOptionIcon icon={GitBranch} tone="accent" />
                    <SetupOptionCopy
                      title="GitHub"
                      description={isZh ? "Device Flow · 浏览器输入配对码" : "Device Flow · enter a code in the browser"}
                    />
                    <SetupCheck selected={oauthProvider === "github"} />
                  </SetupOptionButton>
                  <SetupOptionButton
                    selected={oauthProvider === "gitee"}
                    compact
                    onClick={() => selectOAuthProvider("gitee")}
                  >
                    <SetupOptionIcon icon={GitBranch} tone="accent" />
                    <SetupOptionCopy
                      title="Gitee"
                      description={isZh ? "授权码模式 · 本机 8787 回调" : "Authorization Code · localhost:8787 callback"}
                    />
                    <SetupCheck selected={oauthProvider === "gitee"} />
                  </SetupOptionButton>
                </SetupStack>

                {oauthConnected ? (
                  <SetupInfoPanel>
                    <SetupStack gap="sm">
                      <SetupInfoRow>
                        <AppIcon icon={KeyRound} size="xs" tone="accent" />
                        <SetupText>
                          {isZh
                            ? `已连接 ${oauthConnected.userLogin} · ${oauthConnected.repoFullName}${oauthConnected.repoCreated ? "（新建私有仓库）" : "（已有私有仓库）"}`
                            : `Connected ${oauthConnected.userLogin} · ${oauthConnected.repoFullName}${oauthConnected.repoCreated ? " (new private repo)" : " (existing private repo)"}`}
                        </SetupText>
                      </SetupInfoRow>
                      <SetupButton
                        variant="secondary"
                        onClick={() => {
                          setOauthConnected(null);
                          setGitUrl("");
                          setPlatform(null);
                        }}
                      >
                        {isZh ? "重新登录 / 切换账号" : "Sign in again / switch account"}
                      </SetupButton>
                    </SetupStack>
                  </SetupInfoPanel>
                ) : (
                  <SetupStack gap="sm">
                    {oauthConfigured && !showOAuthConfig ? (
                      <SetupInfoPanel>
                        <SetupStack gap="sm">
                          <SetupInfoRow>
                            <AppIcon icon={KeyRound} size="xs" tone="accent" />
                            <SetupText>
                              {oauthProvider === "github"
                                ? (isZh
                                    ? "已内置 GitMemo 的 GitHub 授权应用，无需填写 Client ID，直接点下方登录即可。"
                                    : "GitMemo's GitHub app is built in; no Client ID needed. Click sign in below.")
                                : (isZh
                                    ? "Gitee OAuth 应用配置已保存，可以发起授权。"
                                    : "Gitee OAuth app configuration saved; you can sign in.")}
                            </SetupText>
                          </SetupInfoRow>
                          <SetupButton variant="secondary" onClick={() => setShowOAuthConfig(true)}>
                            {isZh ? "更改 OAuth 应用配置" : "Change OAuth app config"}
                          </SetupButton>
                        </SetupStack>
                      </SetupInfoPanel>
                    ) : (
                      <>
                        <SetupFieldHint>
                          {oauthProvider === "github"
                            ? (isZh
                                ? "需要一个启用 Device Flow 的 GitHub OAuth App；只需 Client ID（公开信息），创建后请到应用设置勾选 Enable Device Flow。"
                                : "Needs a GitHub OAuth App with Device Flow enabled; only the public Client ID is required. Enable Device Flow in the app settings after creating it.")
                            : (isZh
                                ? `需要一个 Gitee OAuth App；授权回调地址必须为 ${oauthClientStatus?.gitee_callback ?? "http://127.0.0.1:8787/oauth/gitee/callback"}`
                                : `Needs a Gitee OAuth App; callback URL must be ${oauthClientStatus?.gitee_callback ?? "http://127.0.0.1:8787/oauth/gitee/callback"}`)}
                        </SetupFieldHint>
                        <SetupInput
                          type="text"
                          value={oauthClientIdInput}
                          onChange={(e) => setOauthClientIdInput(e.target.value)}
                          placeholder={oauthProvider === "github" ? "GitHub OAuth App Client ID" : "Gitee OAuth App Client ID"}
                        />
                        {oauthProvider === "gitee" && (
                          <SetupInput
                            type="password"
                            value={oauthClientSecretInput}
                            onChange={(e) => setOauthClientSecretInput(e.target.value)}
                            placeholder={
                              oauthClientStatus?.gitee_configured
                                ? (isZh ? "Client Secret 已保存，留空保持不变" : "Client Secret saved; leave blank to keep")
                                : "Gitee Client Secret"
                            }
                          />
                        )}
                        <SetupInlineActions>
                          <SetupButton
                            variant="secondary"
                            disabled={oauthSaving || oauthClientIdInput.trim().length === 0}
                            onClick={() => void saveOAuthClient()}
                          >
                            {oauthSaving
                              ? (isZh ? "保存中…" : "Saving…")
                              : (isZh ? "保存 OAuth 应用配置" : "Save OAuth app config")}
                          </SetupButton>
                          <SetupButton
                            variant="secondary"
                            icon={ExternalLink}
                            iconPosition="end"
                            onClick={() => void openUrl(
                              oauthProvider === "github"
                                ? "https://github.com/settings/applications/new"
                                : "https://gitee.com/oauth/applications/new"
                            )}
                          >
                            {isZh ? "创建 OAuth 应用" : "Create OAuth app"}
                          </SetupButton>
                        </SetupInlineActions>
                        <SetupFieldHint>
                          {oauthConfigured
                            ? (isZh ? "OAuth 应用配置已就绪，可以发起授权。" : "OAuth app config ready; you can sign in.")
                            : (isZh ? "保存配置后即可登录。" : "Save the configuration to continue.")}
                        </SetupFieldHint>
                      </>
                    )}
                    <SetupButton
                      disabled={!oauthConfigured || oauthBusy || oauthSaving}
                      icon={oauthBusy ? Loader2 : ChevronRight}
                      iconPosition="end"
                      iconSpin={oauthBusy}
                      onClick={() => void startOAuthLogin()}
                    >
                      {oauthBusy
                        ? (oauthProvider === "gitee"
                            ? (isZh ? "请在浏览器中完成 Gitee 授权…" : "Complete Gitee authorization in your browser…")
                            : (isZh ? "等待 GitHub 授权…" : "Waiting for GitHub authorization…"))
                        : (isZh
                            ? `用 ${oauthProvider === "github" ? "GitHub" : "Gitee"} 登录并同步`
                            : `Sign in with ${oauthProvider === "github" ? "GitHub" : "Gitee"} and sync`)}
                    </SetupButton>
                    {oauthDevice && (
                      <SetupInfoPanel>
                        <SetupStack gap="sm">
                          <SetupText>
                            {isZh ? "在 GitHub 页面输入配对码：" : "Enter this code on GitHub: "}
                            <strong>{oauthDevice.user_code}</strong>
                          </SetupText>
                          <SetupButton
                            variant="secondary"
                            icon={ExternalLink}
                            iconPosition="end"
                            onClick={() => void openUrl(oauthDevice.verification_uri)}
                          >
                            {isZh ? "打开 GitHub 输入代码" : "Open GitHub to enter code"}
                          </SetupButton>
                        </SetupStack>
                      </SetupInfoPanel>
                    )}
                    {oauthError && (
                      <SetupFieldHint tone="danger">{oauthError}</SetupFieldHint>
                    )}
                  </SetupStack>
                )}
              </SetupStack>
            )}

            <SetupButtonRow>
              <SetupButton variant="secondary" layout="nav-back" onClick={() => setStep("language")}>
                {t("setup.back")}
              </SetupButton>
              <SetupButton
                layout="nav-primary"
                disabled={!remoteReady}
                icon={scanningSsh ? Loader2 : ChevronRight}
                iconPosition="end"
                iconSpin={scanningSsh}
                onClick={() => {
                  setSshKeyCopied(false);
                  if (isMobile) {
                    void runInit();
                  } else if (oauthModeActive) {
                    setStep("editors");
                  } else {
                    void loadSshCandidates();
                  }
                }}
              >
                {t("setup.next")}
              </SetupButton>
            </SetupButtonRow>
          </SetupStack>
        </SetupPanel>
      )}

      {step === "ssh_key" && (
        <SetupPanel mobile={isMobile}>
          <SetupHeroIcon icon={KeyRound} />
          <SetupStack gap="lg">
            {sshScanError && (
              <SetupInfoPanel tone="danger">
                <SetupText tone="danger">{sshScanError}</SetupText>
              </SetupInfoPanel>
            )}

            <SetupCandidateList>
              {sshCandidates.map(candidate => (
                <SetupOptionButton
                  key={candidate.path}
                  selected={selectedSshKeyPath === candidate.path}
                  disabled={candidate.encrypted}
                  className="gm-setup-option-top"
                  onClick={() => {
                    if (candidate.encrypted) return;
                    setSelectedSshKeyPath(candidate.path);
                    setSshKeyCopied(false);
                  }}
                >
                  <div className="gm-setup-option-copy">
                    <div className="gm-setup-candidate-head">
                      <span className="gm-setup-candidate-path">{candidate.path}</span>
                      {candidate.recommended && <SetupBadge tone="accent">{t("setup.recommended")}</SetupBadge>}
                      {candidate.encrypted && <SetupBadge tone="warning">{t("setup.sshKeyEncrypted")}</SetupBadge>}
                    </div>
                    <div className="gm-setup-candidate-reason">
                      {candidate.encrypted ? t("setup.sshKeyEncryptedReason") : candidate.reason}
                    </div>
                  </div>
                  <SetupCheck selected={selectedSshKeyPath === candidate.path} />
                </SetupOptionButton>
              ))}
            </SetupCandidateList>

            <SetupInlineActions>
              <SetupButton
                variant="secondary"
                disabled={generatingSshKey}
                icon={generatingSshKey ? Loader2 : KeyRound}
                iconSpin={generatingSshKey}
                onClick={() => {
                  setSshKeyCopied(false);
                  void generateSshKey();
                }}
              >
                {t("setup.generateSshKey")}
              </SetupButton>
              <SetupButton
                variant="secondary"
                layout="auto"
                className="gm-setup-button-compact"
                onClick={() => {
                  setSshKeyCopied(false);
                  void loadSshCandidates();
                }}
              >
                {t("common.refresh")}
              </SetupButton>
            </SetupInlineActions>

            {selectedSshCandidate && (
              <SetupPublicKeyBox>
                <AppIcon icon={GitBranch} size="xs" tone="accent" />
                <span>{selectedSshCandidate.public_key}</span>
                <SetupButton
                  variant="ghost"
                  layout="auto"
                  className="gm-setup-button-compact"
                  icon={Copy}
                  onClick={() => copySshKey(selectedSshCandidate.public_key)}
                >
                  {sshKeyCopied ? t("setup.copied") : t("setup.copy")}
                </SetupButton>
              </SetupPublicKeyBox>
            )}

            {sshCandidates.length === 0 && !scanningSsh && (
              <SetupText>{t("setup.noSshKeysFound")}</SetupText>
            )}
            {hasOnlyEncryptedSshKeys(sshCandidates) && (
              <SetupFieldHint tone="warning">{t("setup.onlyEncryptedSshKeysFound")}</SetupFieldHint>
            )}

            <SetupButtonRow>
              <SetupButton variant="secondary" layout="nav-back" onClick={() => setStep("storage")}>
                {t("setup.back")}
              </SetupButton>
              <SetupButton
                layout="nav-primary"
                disabled={!selectedSshKeyPath}
                icon={ChevronRight}
                iconPosition="end"
                onClick={() => setStep("editors")}
              >
                {t("setup.next")}
              </SetupButton>
            </SetupButtonRow>
          </SetupStack>
        </SetupPanel>
      )}

      {step === "editors" && (
        <SetupPanel mobile={isMobile}>
          <SetupHeroIcon icon={Code2} />
          <SetupStack gap="lg">
            <SetupStack gap="sm">
              <SetupOptionButton selected={editors.includes("claude")} onClick={() => toggleEditor("claude")}>
                <SetupCheckbox checked={editors.includes("claude")} />
                <SetupOptionCopy title="Claude Code" description={t("setup.claudeDesc")} />
              </SetupOptionButton>
              <SetupOptionButton selected={editors.includes("cursor")} onClick={() => toggleEditor("cursor")}>
                <SetupCheckbox checked={editors.includes("cursor")} />
                <SetupOptionCopy title="Cursor" description={t("setup.cursorDesc")} />
              </SetupOptionButton>
              <SetupOptionButton selected={editors.includes("codex")} onClick={() => toggleEditor("codex")}>
                <SetupCheckbox checked={editors.includes("codex")} />
                <SetupOptionCopy title="Codex" description={t("setup.codexDesc")} />
              </SetupOptionButton>
              <SetupOptionButton selected={editors.includes("opencode")} onClick={() => toggleEditor("opencode")}>
                <SetupCheckbox checked={editors.includes("opencode")} />
                <SetupOptionCopy title="OpenCode" description={t("setup.opencodeDesc")} />
              </SetupOptionButton>
            </SetupStack>

            <SetupButtonRow>
              <SetupButton variant="secondary" layout="nav-back" onClick={() => setStep(getEditorBackStep(isSshRemote))}>
                {t("setup.back")}
              </SetupButton>
              <SetupButton layout="nav-primary" icon={Rocket} onClick={runInit}>
                {t("setup.startSetup")}
              </SetupButton>
            </SetupButtonRow>
            {editors.length === 0 && (
              <SetupText align="center" className="gm-setup-skip-hint">
                {t("setup.skipEditorsHint")}
              </SetupText>
            )}
          </SetupStack>
        </SetupPanel>
      )}

      {step === "running" && (
        <SetupPanel mobile={isMobile}>
          <SetupRunningLayout>
            <SetupCenteredBlock>
              <AppIcon icon={Loader2} size={isMobile ? "empty-lg" : "hero"} tone="accent" spin className="gm-setup-running-spinner" />
              <h2 className="gm-setup-running-title">{t("setup.settingUp")}</h2>
              <SetupText align="center">
                {latestInitLog?.message ?? (isMobile ? t("setup.mobilePleaseWait") : t("setup.pleaseWait"))}
              </SetupText>
            </SetupCenteredBlock>

            <SetupLogPanel title={t("setup.initLogTitle")} count={t("setup.initLogCount", initLogs.length)}>
              <SetupLogBody refNode={initLogRef}>
                {initLogs.length === 0 ? (
                  <SetupText>{t("setup.initWaitingLog")}</SetupText>
                ) : initLogs.map((item, index) => (
                  <SetupLogItem
                    key={`${item.step}-${index}`}
                    icon={<SetupLogIcon status={item.status} />}
                    message={item.message}
                    step={item.step}
                    error={item.status === "error"}
                  />
                ))}
              </SetupLogBody>
            </SetupLogPanel>

            <SetupText align="center">{t("setup.initLongRunningHint")}</SetupText>
          </SetupRunningLayout>
        </SetupPanel>
      )}

      {step === "done" && (
        <SetupPanel mobile={isMobile}>
          {error ? (
            <SetupCenteredBlock padded>
              <SetupDoneIcon error />
              <SetupTitle tone="danger">{t("setup.failed")}</SetupTitle>
              <SetupText align="center" tone="danger">{error}</SetupText>
              <SetupButton onClick={() => { setError(""); setStep(retryStep); }}>
                {t("setup.retry")}
              </SetupButton>
            </SetupCenteredBlock>
          ) : (
            <SetupStack gap="lg">
              <SetupCenteredBlock>
                <SetupDoneIcon error={showSetupError} />
                <SetupTitle tone={showSetupError ? "danger" : "default"}>
                  {showSetupError ? t("setup.failed") : t("setup.complete")}
                </SetupTitle>
                <SetupText align="center">
                  {showSetupError
                    ? (isRemoteStorageMode(storageMode)
                        ? (isMobile
                            ? t("setup.mobileRemoteErrorDesc")
                            : "Setup did not complete. Check the failed steps below, make sure your SSH key is ready in the remote repository, then retry.")
                        : "Setup did not complete. Review the failed steps below and retry.")
                    : t("setup.completeDesc")}
                </SetupText>
              </SetupCenteredBlock>

              {result && result.steps.length > 0 && (
                <SetupResultList>
                  {result.steps.map((item, index) => (
                    <SetupResultRow key={index} ok={item.ok} message={item.message} />
                  ))}
                </SetupResultList>
              )}

              {isDesktop && result?.ssh_public_key && doneDeployKeysUrl && (
                <SetupInfoPanel tone="dashed">
                  <SetupStack gap="sm">
                    <SetupInfoRow>
                      <AppIcon icon={GitBranch} size="xs" tone="accent" />
                      <SetupOptionCopy title={t("setup.sshKeyTitle")} />
                      <SetupButton
                        variant="ghost"
                        layout="auto"
                        className="gm-setup-button-compact"
                        icon={Copy}
                        onClick={() => copySshKey(result.ssh_public_key)}
                      >
                        {sshKeyCopied ? t("setup.copied") : t("setup.copy")}
                      </SetupButton>
                    </SetupInfoRow>
                    <code className="gm-setup-code-block">{result.ssh_public_key}</code>
                    <SetupFieldHint>{t("setup.sshKeyHint")}</SetupFieldHint>
                    <SetupFieldHint tone="warning">{t("setup.sshWriteAccess")}</SetupFieldHint>
                    <SetupButton
                      variant="secondary"
                      layout="auto"
                      className="gm-setup-button-compact"
                      icon={ExternalLink}
                      iconPosition="end"
                      onClick={() => void openUrl(doneDeployKeysUrl)}
                    >
                      {t("setup.openDeployKeys")}
                    </SetupButton>
                  </SetupStack>
                </SetupInfoPanel>
              )}

              {setupSucceeded ? (
                <SetupButton
                  disabled={entering}
                  icon={entering ? Loader2 : ChevronRight}
                  iconPosition="end"
                  iconSpin={entering}
                  onClick={() => {
                    setEntering(true);
                    onComplete(result?.needs_remote_sync);
                  }}
                >
                  {entering ? t("setup.pleaseWait") : t("setup.enterApp")}
                </SetupButton>
              ) : (
                <SetupStack gap="sm">
                  <SetupButton onClick={() => setStep(retryStep)}>
                    {t("setup.retry")}
                  </SetupButton>
                  <SetupButton variant="secondary" onClick={() => setStep("language")}>
                    Start over
                  </SetupButton>
                </SetupStack>
              )}
            </SetupStack>
          )}
        </SetupPanel>
      )}
    </SetupWizardFrame>
  );
}
