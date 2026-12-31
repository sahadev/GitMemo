import { useEffect } from "react";
import Onboarding from "./Onboarding";
import { useAppStore } from "./stores";

export default function App() {
  const view = useAppStore((state) => state.view);
  const setView = useAppStore((state) => state.setView);
  const theme = useAppStore((state) => state.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  if (view === "library") {
    return (
      <main className="library-placeholder">
        <div className="window-drag-strip" data-tauri-drag-region />
        <div className="logo-mark" aria-hidden="true">G</div>
        <p className="blank-eyebrow">GITMEMO · LIBRARY</p>
        <h1>The library view is next.</h1>
        <p className="blank-copy">The onboarding shell is in place. Next we build the main library workspace.</p>
        <button type="button" className="btn btn-soft btn-sm" onClick={() => setView("onboarding")}>
          Back to onboarding
        </button>
      </main>
    );
  }

  return <Onboarding onEnterLibrary={() => setView("library")} />;
}
