import { useEffect } from "react";
import AppShell from "./components/shell/AppShell";
import Onboarding from "./Onboarding";
import { useAppView, useLibraryChanges, useTheme } from "./hooks";

export default function App() {
  useLibraryChanges();
  const { view, setView } = useAppView();
  const { theme } = useTheme();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  if (view === "library") {
    return <AppShell />;
  }

  return <Onboarding onEnterLibrary={() => setView("library")} />;
}
