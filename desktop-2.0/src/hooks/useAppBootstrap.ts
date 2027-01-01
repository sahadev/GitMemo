import { useCallback, useEffect, useRef } from "react";
import { useAppStore, useDataStore } from "../stores";

/**
 * App-shell startup hook. On mount, only when the current view is "onboarding",
 * it calls loadBootstrapState() once. If that initial check succeeds with
 * `initialized === true`, it switches the app view to "library".
 *
 * Starting in "library" (e.g. VITE_START_VIEW=library) skips the check entirely.
 * Later bootstrap refreshes triggered by onboarding init/OAuth do NOT auto-switch
 * the view; the onboarding UI decides when to enter the library.
 */
export function useAppBootstrap() {
  const view = useAppStore((state) => state.view);
  const setView = useAppStore((state) => state.setView);
  const bootstrap = useDataStore((state) => state.bootstrap.state);
  const status = useDataStore((state) => state.bootstrap.status);
  const error = useDataStore((state) => state.bootstrap.error);
  const loadedAt = useDataStore((state) => state.bootstrap.loadedAt);
  const loadBootstrapState = useDataStore((state) => state.loadBootstrapState);

  const checkedRef = useRef(false);
  const waitingForInitialRef = useRef(false);

  useEffect(() => {
    if (checkedRef.current) return;
    checkedRef.current = true;
    if (view !== "onboarding") return;
    waitingForInitialRef.current = true;
    void loadBootstrapState();
  }, [view, loadBootstrapState]);

  useEffect(() => {
    if (view !== "onboarding") {
      waitingForInitialRef.current = false;
      return;
    }
    if (!waitingForInitialRef.current) return;
    if (status === "idle" || status === "loading") return;
    waitingForInitialRef.current = false;
    if (status === "ready" && bootstrap?.initialized) {
      setView("library");
    }
  }, [view, status, bootstrap, setView]);

  const retry = useCallback(() => {
    waitingForInitialRef.current = true;
    return loadBootstrapState();
  }, [loadBootstrapState]);

  const loading = status === "loading" || (view === "onboarding" && status === "idle");

  return {
    bootstrap,
    state: bootstrap,
    status,
    loading,
    error,
    loadedAt,
    retry,
  };
}
