import { useCallback, useEffect, useRef, useState } from "react";

export interface AsyncActionState<TArgs extends unknown[], TResult> {
  run: (...args: TArgs) => Promise<TResult | undefined>;
  loading: boolean;
  error: Error | null;
  reset: () => void;
}

/**
 * Wrap an async action with loading/error state. The latest action is read via ref,
 * so callers can pass inline closures without memoizing. Errors are captured (not thrown)
 * and returned as undefined.
 */
export function useAsyncAction<TArgs extends unknown[] = unknown[], TResult = void>(
  action: (...args: TArgs) => Promise<TResult>,
): AsyncActionState<TArgs, TResult> {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const actionRef = useRef(action);
  const mountedRef = useRef(true);
  const runIdRef = useRef(0);

  useEffect(() => {
    actionRef.current = action;
  }, [action]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const run = useCallback(async (...args: TArgs): Promise<TResult | undefined> => {
    const runId = ++runIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await actionRef.current(...args);
      if (mountedRef.current && runId === runIdRef.current) setLoading(false);
      return result;
    } catch (cause) {
      const normalized = cause instanceof Error ? cause : new Error(String(cause));
      if (mountedRef.current && runId === runIdRef.current) {
        setError(normalized);
        setLoading(false);
      }
      return undefined;
    }
  }, []);

  const reset = useCallback(() => {
    setError(null);
    setLoading(false);
  }, []);

  return { run, loading, error, reset };
}
