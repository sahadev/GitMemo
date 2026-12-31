import { useEffect, useRef, useState } from "react";
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  ExternalIcon,
  GitHubIcon,
  LockIcon,
} from "./components/ui/icons";

type Step = "step1" | "github" | "gitee" | "manual" | "editor" | "init" | "success";
type Platform = "GitHub" | "GitLab" | "Gitee" | "Bitbucket" | "Other";
type EditorKey = "claude" | "cursor" | "codex" | "opencode";

const PLATFORMS: Platform[] = ["GitHub", "GitLab", "Gitee", "Bitbucket", "Other"];

const EDITORS: { key: EditorKey; label: string; detail: string }[] = [
  { key: "claude", label: "Claude Code", detail: "CLAUDE.md, /save skill, MCP" },
  { key: "cursor", label: "Cursor", detail: "rules, /save skill, MCP" },
  { key: "codex", label: "Codex", detail: "read-only session capture" },
  { key: "opencode", label: "OpenCode", detail: "AGENTS.md, /save command, MCP" },
];

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

interface OnboardingProps {
  onEnterLibrary: () => void;
}

export default function Onboarding({ onEnterLibrary }: OnboardingProps) {
  const [step, setStep] = useState<Step>("step1");
  const [copied, setCopied] = useState(false);
  const [platform, setPlatform] = useState<Platform>("GitHub");
  const [gitUrl, setGitUrl] = useState("git@github.com:sahadev/gitmemo-data.git");
  const [branch, setBranch] = useState("main");
  const [remoteStatus, setRemoteStatus] = useState("SSH key found · not tested yet.");
  const [editors, setEditors] = useState<Record<EditorKey, boolean>>({
    claude: true,
    cursor: true,
    codex: false,
    opencode: true,
  });
  const [initReady, setInitReady] = useState(false);
  const copiedTimer = useRef<number | null>(null);

  useEffect(() => {
    if (step !== "init") return;
    setInitReady(false);
    const timer = window.setTimeout(() => setInitReady(true), 900);
    return () => window.clearTimeout(timer);
  }, [step]);

  useEffect(() => {
    return () => {
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  const handlePlatform = (next: Platform) => {
    setPlatform(next);
    const host = next.toLowerCase();
    setGitUrl(next === "GitHub" ? "git@github.com:sahadev/gitmemo-data.git" : `git@${host}.com:sahadev/gitmemo-data.git`);
  };

  const handleCopyDeviceCode = async () => {
    await copyText("4714-7FBC");
    setCopied(true);
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), 1800);
  };

  const toggleEditor = (key: EditorKey) => {
    setEditors((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="onboarding">
      <div className="window-drag-strip" data-tauri-drag-region />

      <div className="ob-left">
        <div className="ob-brand">
          <div className="logo-mark" aria-hidden="true">G</div>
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
              <button type="button" className="provider primary" onClick={() => setStep("github")}>
                <span className="provider-icon"><GitHubIcon className="ico ico-lg" /></span>
                <span className="provider-copy">
                  <strong>Sign in with GitHub &amp; sync</strong>
                  <span>Recommended · one click, enter a device code</span>
                </span>
                <span className="provider-arrow">→</span>
              </button>
              <button type="button" className="provider" onClick={() => setStep("gitee")}>
                <span className="provider-icon"><span className="provider-glyph">G</span></span>
                <span className="provider-copy">
                  <strong>Sign in with Gitee &amp; sync</strong>
                  <span>Use your own Gitee OAuth app</span>
                </span>
                <span className="provider-arrow">→</span>
              </button>
            </div>
            <div className="ob-divider">or</div>
            <button type="button" className="ob-local" onClick={() => setStep("editor")}>
              <span>Use on this computer only — no remote for now</span>
              <span>→</span>
            </button>
            <button type="button" className="ob-local" onClick={() => setStep("manual")}>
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
              <button type="button" className="ob-back" onClick={() => setStep("step1")}>← Back</button>
              <span className="ob-step-label">GITHUB DEVICE FLOW</span>
            </div>
            <h2>Confirm sign-in<br />on GitHub.</h2>
            <p className="ob-desc">
              Copy the code below, enter it on the GitHub page, and approve access. We'll continue
              automatically.
            </p>
            <div className="ob-steps-lab">
              <div className="ob-mini-step">
                <span className="step-num">1</span>
                <div>
                  <strong>Copy the device code</strong>
                  <span>The code expires in 15 minutes and works once.</span>
                  <div className="device-code">
                    <code>4714-7FBC</code>
                    <button type="button" className="btn btn-primary btn-sm" onClick={handleCopyDeviceCode}>
                      {copied ? <CheckIcon className="ico" /> : <CopyIcon className="ico" />}
                      <span>{copied ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              </div>
              <div className="ob-mini-step">
                <span className="step-num">2</span>
                <div>
                  <strong>Open GitHub and approve</strong>
                  <span>GitMemo will request access to create or use a private repository.</span>
                  <button
                    type="button"
                    className="btn btn-soft btn-block ob-open-btn"
                    onClick={() => window.open("https://github.com/login/device", "_blank", "noopener,noreferrer")}
                  >
                    <span>Open GitHub authorization page</span>
                    <ExternalIcon className="ico" />
                  </button>
                </div>
              </div>
            </div>
            <div className="wait-row">
              <span className="spinner" />
              <span>Waiting for you to approve on GitHub…</span>
              <button type="button" onClick={() => setStep("step1")}>Cancel</button>
            </div>
            <button type="button" className="ob-secondary-action" onClick={() => setStep("editor")}>
              Simulate approval →
            </button>
          </section>
        )}

        {step === "gitee" && (
          <section className="ob-card">
            <div className="ob-topline">
              <button type="button" className="ob-back" onClick={() => setStep("step1")}>← Back</button>
              <span className="ob-step-label">GITEE OAUTH · AUTHORIZATION CODE</span>
            </div>
            <h2>Connect your<br />Gitee app.</h2>
            <p className="ob-desc">
              Gitee needs you to create a one-time OAuth app. Credentials stay on this device and
              never enter the repository.
            </p>
            <div className="ob-field">
              <span className="ob-field-label">CLIENT ID</span>
              <input readOnly value="3Dd6d569e4f822f85a8fb0e9acf4" />
            </div>
            <div className="ob-field">
              <span className="ob-field-label">CLIENT SECRET</span>
              <input readOnly type="password" value="••••••••••••••••••••" />
            </div>
            <div className="ob-callback">
              Callback URL <code>http://127.0.0.1:8787/oauth/gitee/callback</code>
              <br />Configuration saved. You can authorize now.
            </div>
            <button
              type="button"
              className="btn btn-forest btn-block ob-open-btn"
              onClick={() => window.open("https://gitee.com/oauth/authorize", "_blank", "noopener,noreferrer")}
            >
              <span>Open Gitee authorization page</span>
              <ExternalIcon className="ico" />
            </button>
            <div className="wait-row">
              <span className="spinner" />
              <span>Waiting for Gitee callback…</span>
              <button type="button" onClick={() => setStep("step1")}>Cancel</button>
            </div>
            <button type="button" className="ob-secondary-action" onClick={() => setStep("editor")}>
              Simulate approval →
            </button>
          </section>
        )}

        {step === "manual" && (
          <section className="ob-card">
            <div className="ob-topline">
              <button type="button" className="ob-back" onClick={() => setStep("step1")}>← Back</button>
              <span className="ob-step-label">MANUAL · GIT REMOTE</span>
            </div>
            <h2>Connect a remote<br />manually.</h2>
            <p className="ob-desc">
              Choose a host, paste an SSH or HTTPS URL, and pick or generate an SSH key. Manual
              setup stays available as an advanced path.
            </p>
            <div className="ob-platforms">
              {PLATFORMS.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={platform === name ? "active" : ""}
                  onClick={() => handlePlatform(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="ob-field">
              <span className="ob-field-label">GIT URL</span>
              <input value={gitUrl} onChange={(e) => setGitUrl(e.target.value)} />
            </div>
            <div className="ob-field">
              <span className="ob-field-label">SSH KEY</span>
              <select defaultValue="recommended">
                <option value="recommended">~/.ssh/id_ed25519 · recommended</option>
                <option value="rsa">~/.ssh/id_rsa · unencrypted</option>
                <option value="new">Generate a new key…</option>
              </select>
            </div>
            <div className="ob-manual-row">
              <label>
                <span className="ob-field-label">BRANCH</span>
                <input value={branch} onChange={(e) => setBranch(e.target.value)} />
              </label>
              <button type="button" className="link-inline" onClick={() => setRemoteStatus("Opened Deploy Keys page (placeholder).")}>
                Deploy Keys ↗
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setRemoteStatus("Connection OK · repository reachable · branch exists (simulated).")}>
                Test connection
              </button>
            </div>
            <p className="ob-remote-status">{remoteStatus}</p>
            <button type="button" className="btn btn-primary btn-block ob-continue-btn" onClick={() => setStep("editor")}>
              Continue to editor integrations →
            </button>
          </section>
        )}

        {step === "editor" && (
          <section className="ob-card">
            <div className="ob-topline">
              <button type="button" className="ob-back" onClick={() => setStep("manual")}>← Back</button>
              <span className="ob-step-label">EDITOR INTEGRATIONS</span>
            </div>
            <h2>Connect your<br />AI editors.</h2>
            <p className="ob-desc">
              GitMemo injects rules and capture hooks for the editors you choose. You can change
              this later in Settings → Integrations.
            </p>
            <div className="ob-editor-list">
              {EDITORS.map((editor) => (
                <label key={editor.key} className="ob-editor-option">
                  <input
                    type="checkbox"
                    checked={editors[editor.key]}
                    onChange={() => toggleEditor(editor.key)}
                  />
                  <span>
                    <strong>{editor.label}</strong> · {editor.detail}
                  </span>
                </label>
              ))}
            </div>
            <button type="button" className="btn btn-primary btn-block ob-continue-btn" onClick={() => setStep("init")}>
              Initialize library →
            </button>
          </section>
        )}

        {step === "init" && (
          <section className="ob-card">
            <div className="ob-topline">
              <span className="ob-step-label">INITIALIZING LIBRARY</span>
            </div>
            <h2>Setting things up…</h2>
            <p className="ob-desc">
              Preparing folders, Git, configuration, and editor integrations. Every step reports its
              own result.
            </p>
            <div className="ob-steps-lab">
              {[
                ["Prepare ~/.gitmemo directory", "Notes, conversations, clips, plans, imports, config folders ready."],
                ["Initialize Git repository", "Branch main · tracked origin/main · pull before first push."],
                ["Save configuration and integrations", "Claude Code, Cursor, OpenCode hooks injected."],
                ["Create initial commit", "chore: initialize GitMemo library."],
              ].map(([title, desc]) => (
                <div className="ob-mini-step ob-init-step" key={title}>
                  <span className="step-num"><CheckIcon className="step-check" /></span>
                  <div>
                    <strong>{title}</strong>
                    <span>{desc}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="ob-remote-status">
              {initReady
                ? "Ready · deploy keys page and SSH public key are shown in the result."
                : "Initializing… creating folders and Git remote."}
            </p>
            <button
              type="button"
              className="btn btn-primary btn-block ob-continue-btn"
              disabled={!initReady}
              onClick={() => setStep("success")}
            >
              Continue to result →
            </button>
          </section>
        )}

        {step === "success" && (
          <section className="ob-card success">
            <div className="success-mark"><CheckIcon /></div>
            <div className="ob-step-label">CONNECTED · PRIVATE REPOSITORY READY</div>
            <h2>Connected!</h2>
            <p className="ob-desc ob-success-desc">
              Your memory library is ready. Start tidying up in Notes, or let the clipboard begin
              remembering.
            </p>
            <div className="repo-card">
              <span className="provider-icon"><GitHubIcon className="ico" /></span>
              <div className="repo-copy">
                <strong>sahadev / gitmemo-data</strong>
                <span>Private repository · created 14:21 · signed in as @sahadev</span>
              </div>
              <span className="repo-badge">Synced</span>
            </div>
            <div className="success-links">
              <button type="button" className="link-inline">Deploy keys ↗</button>
              <button type="button" className="link-inline" onClick={() => void copyText("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGitMemoDemoKey user@gitmemo")}>
                Copy SSH public key
              </button>
            </div>
            <div className="success-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={onEnterLibrary}>
                Enter library →
              </button>
              <button type="button" className="link-inline" onClick={() => setStep("step1")}>
                Switch account
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
