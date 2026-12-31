import { useState } from "react";
import Onboarding from "./Onboarding";

export default function App() {
  const [entered, setEntered] = useState(false);

  if (entered) {
    return (
      <main className="library-placeholder">
        <div className="window-drag-strip" data-tauri-drag-region />
        <div className="logo-mark" aria-hidden="true">G</div>
        <p className="blank-eyebrow">GITMEMO · LIBRARY</p>
        <h1>The library view is next.</h1>
        <p className="blank-copy">The onboarding shell is in place. Next we build the main library workspace.</p>
        <button type="button" className="btn btn-soft btn-sm" onClick={() => setEntered(false)}>
          Back to onboarding
        </button>
      </main>
    );
  }

  return <Onboarding onEnterLibrary={() => setEntered(true)} />;
}
