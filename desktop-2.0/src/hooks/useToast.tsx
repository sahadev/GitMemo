import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cx } from "../components/ui";
import "./useToast.css";

export type ToastTone = "default" | "success" | "error";

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface ToastOptions {
  tone?: ToastTone;
  action?: ToastAction;
  /** Auto-dismiss delay in ms. Use 0 to keep the toast until dismissed. */
  duration?: number;
}

export interface ToastApi {
  showToast: (message: ReactNode, options?: ToastOptions) => number;
  dismissToast: (id: number) => void;
  clearToasts: () => void;
}

interface ToastRecord {
  id: number;
  message: ReactNode;
  tone: ToastTone;
  action?: ToastAction;
}

const ToastContext = createContext<ToastApi | null>(null);
let toastSeq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const timersRef = useRef(new Map<number, number>());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current.clear();
    setToasts([]);
  }, []);

  const showToast = useCallback(
    (message: ReactNode, options: ToastOptions = {}) => {
      const id = ++toastSeq;
      const duration = options.duration ?? 2600;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone: options.tone ?? "default", action: options.action }]);
      if (duration > 0) {
        const timer = window.setTimeout(() => dismissToast(id), duration);
        timersRef.current.set(id, timer);
      }
      return id;
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({ showToast, dismissToast, clearToasts }),
    [showToast, dismissToast, clearToasts],
  );

  const handleAction = (toast: ToastRecord) => {
    void toast.action?.onClick();
    dismissToast(toast.id);
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="ui-toast-viewport" aria-live="polite" aria-atomic="false">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={cx("ui-toast", toast.tone === "error" && "ui-toast--error", toast.tone === "success" && "ui-toast--success")}
              role={toast.tone === "error" ? "alert" : "status"}
            >
              <span>{toast.message}</span>
              {toast.action ? (
                <button type="button" className="ui-toast__action" onClick={() => handleAction(toast)}>
                  {toast.action.label}
                </button>
              ) : null}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside <ToastProvider>.");
  }
  return context;
}
