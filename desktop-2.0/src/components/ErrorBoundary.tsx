import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "../i18n";

interface ErrorBoundaryProps {
  children: ReactNode;
  compact?: boolean;
  scope?: string;
  resetKey?: unknown;
  onRetry?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/** Render-error isolation matching 1.0: full-shell fallback or compact per-page fallback. */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", this.props.scope ?? "render", error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const retry = () => {
      this.setState({ hasError: false, error: null });
      this.props.onRetry?.();
    };
    if (this.props.compact) {
      return (
        <div className="ui-error-boundary ui-error-boundary--compact" role="alert">
          <h3>{this.props.scope ? t("{0} could not load", this.props.scope) : t("This section could not load")}</h3>
          <p>{this.state.error?.message || t("Unexpected rendering error.")}</p>
          <button type="button" className="ui-btn ui-btn--soft ui-btn--sm" onClick={retry}>
            {t("Try again")}
          </button>
        </div>
      );
    }
    return (
      <div className="ui-error-boundary ui-error-boundary--full" role="alert">
        <div className="ui-error-boundary__card">
          <span className="ui-error-boundary__eyebrow">{t("RENDER ERROR")}</span>
          <h2>{t("Something went wrong")}</h2>
          <p>{t("GitMemo hit a render error. Retry the current view without restarting the app.")}</p>
          <pre>{this.state.error?.message}</pre>
          <button type="button" className="ui-btn ui-btn--primary ui-btn--sm" onClick={retry}>
            {t("Try again")}
          </button>
        </div>
      </div>
    );
  }
}
