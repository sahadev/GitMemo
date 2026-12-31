import { useEffect } from "react";
import DataCheckPage from "./DataCheckPage";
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
    return <DataCheckPage />;
  }

  return <Onboarding onEnterLibrary={() => setView("library")} />;
}
