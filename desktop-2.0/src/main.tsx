import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { ToastProvider } from "./hooks";
import "./styles/tokens.css";
import "./styles.css";
import "./styles/prototype.css";
import "./styles/theme-dark.css";
import "./styles/brand.css";
import "./components/ui/ui.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
