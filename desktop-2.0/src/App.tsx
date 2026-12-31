import { useEffect } from "react";
import DataCheckPage from "./DataCheckPage";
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
    return <DataCheckPage />;
  }

  return <Onboarding onEnterLibrary={() => setView("library")} />;
}
