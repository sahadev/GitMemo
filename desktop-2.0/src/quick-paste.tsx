import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import QuickPasteOverlay from "./components/overlays/QuickPasteOverlay";
import { IconDefs } from "./components/ui";
import { pageForItem } from "./components/overlays/overlayUtils";
import { ToastProvider, useTheme } from "./hooks";
import {
  emitQuickPasteNavigate,
  emitQuickPasteOpen,
  listenQuickPasteShown,
} from "./services/globalShortcuts";
import { isTauriRuntime } from "./services/invoke";
import "./styles/tokens.css";
import "./styles.css";
import "./styles/prototype.css";
import "./styles/theme-dark.css";
import "./components/ui/ui.css";
import "./components/overlays/overlays.css";
import "./quick-paste.css";
import "./styles/trinkets.css";

function hideQuickPasteWindow() {
  if (!isTauriRuntime()) return;
  void getCurrentWindow()
    .hide()
    .catch((cause: unknown) => {
      console.error("[gitmemo] failed to hide Quick Paste window", cause);
    });
}

function forwardAndHide(action: () => Promise<void>) {
  void action()
    .catch((cause: unknown) => {
      console.error("[gitmemo] failed to forward Quick Paste action", cause);
    })
    .finally(hideQuickPasteWindow);
}

function QuickPasteStandalone() {
  const { theme } = useTheme();
  const [resetKey, setResetKey] = useState(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenQuickPasteShown(() => {
      setResetKey((value) => value + 1);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch((cause: unknown) => {
        console.error("[gitmemo] failed to listen for Quick Paste show events", cause);
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  return (
    <QuickPasteOverlay
      key={resetKey}
      standalone
      onClose={hideQuickPasteWindow}
      onOpenResult={(item) => {
        forwardAndHide(() =>
          emitQuickPasteOpen({ path: item.path, page: pageForItem(item) }),
        );
      }}
      onNavigatePage={(page) => {
        forwardAndHide(() => emitQuickPasteNavigate(page));
      }}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <IconDefs />
      <QuickPasteStandalone />
    </ToastProvider>
  </StrictMode>,
);
