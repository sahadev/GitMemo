import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ToastProvider } from "./hooks";
import { IconDefs } from "./components/ui";
import ErrorBoundary from "./components/ErrorBoundary";
import "./styles/tokens.css";
import "./styles.css";
import "./styles/prototype.css";
import "./styles/theme-dark.css";
import "./styles/brand.css";
import "./components/ui/ui.css";
import "./styles/trinkets.css";
import "./styles/responsive.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <ToastProvider>
        <IconDefs />
        <App />
      </ToastProvider>
    </ErrorBoundary>
  </StrictMode>,
);
