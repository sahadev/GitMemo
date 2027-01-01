import { useEffect, useState } from "react";
import logo from "./assets/logo.svg";
import AppShell from "./components/shell/AppShell";
import Onboarding from "./Onboarding";
import { useAppBootstrap, useAppView, useLibraryChanges, useTheme } from "./hooks";
import "./onboarding.css";
import { t } from "./i18n";

function BootScreen({
  error,
  onRetry,
}: {
  error?: string | null;
  onRetry?: () => void;
}) {
  return (
    <div className="boot-screen">
      <div className="window-drag-strip" data-tauri-drag-region />
      <div className="ob-brand boot-brand">
        <div className="logo-mark" aria-hidden="true"><img src={logo} alt="" /></div>
        <div className="ob-brand-copy">
          <div className="wordmark">{t("GitMemo")}<span>.</span></div>
          <small>{t("Personal memory library")}</small>
        </div>
      </div>
      {error ? (
        <div className="boot-error-card" role="alert">
          <div className="ob-step-label">{t("STARTUP CHECK FAILED")}</div>
          <h1>{t("Couldn't check your library.")}</h1>
          <p className="boot-error-detail">{error}</p>
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            {t("Retry")}
          </button>
        </div>
      ) : (
        <div className="boot-status" role="status">
          <span className="boot-spinner" aria-hidden="true" />
          <span>{t("Checking your library…")}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  useLibraryChanges();
  const { view, setView } = useAppView();
  const { theme } = useTheme();
  const { bootstrap, status, error, retry } = useAppBootstrap();
  const [onboardingOpen, setOnboardingOpen] = useState(false);

  const [systemDark, setSystemDark] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    if (!window.matchMedia) return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const resolved = theme === "system" ? (systemDark ? "dark" : "light") : theme;
    document.documentElement.dataset.theme = resolved;
  }, [theme, systemDark]);

  const canOpenOnboarding =
    view === "onboarding" &&
    status === "ready" &&
    bootstrap !== null &&
    !bootstrap.initialized;

  if (canOpenOnboarding && !onboardingOpen) {
    setOnboardingOpen(true);
  }

  if (view === "library") {
    return <AppShell />;
  }

  // Once the initial bootstrap check confirms the library is not initialized,
  // onboarding owns the window until the user enters the library. Later
  // bootstrap refreshes (init / OAuth) must not replace onboarding mid-flow.
  if (onboardingOpen) {
    return <Onboarding onEnterLibrary={() => setView("library")} />;
  }

  if (status === "error") {
    return (
      <BootScreen
        error={error ?? t("Could not read the library state.")}
        onRetry={() => {
          void retry();
        }}
      />
    );
  }

  // Covers idle/loading, and the brief window where bootstrap is ready with
  // initialized=true while useAppBootstrap switches the view to "library".
  return <BootScreen />;
}
