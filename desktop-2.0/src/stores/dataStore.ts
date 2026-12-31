import { create } from "zustand";
import { fetchOverview } from "../services";
import type {
  DataStatus,
  OverviewData,
  PagedQuerySnapshot,
  PagedResult,
  QuerySnapshot,
} from "../types/data";

export const OVERVIEW_QUERY_KEY = "overview";

export interface FetchQueryOptions {
  /** Bypass the ready cache and refetch. */
  force?: boolean;
}

export interface FetchPagedQueryOptions {
  /** Fetch the first page (start over). Default false = load the next page. */
  reset?: boolean;
  pageSize?: number;
  maxItems?: number;
}

interface DataState {
  /** Single-entity / aggregate query cache, keyed by query key. */
  queries: Record<string, QuerySnapshot<unknown>>;
  /** Paginated query cache, keyed by list key (list + filters + sort). */
  pagedQueries: Record<string, PagedQuerySnapshot<unknown>>;

  fetchQuery: <T>(
    key: string,
    loader: () => Promise<T>,
    options?: FetchQueryOptions,
  ) => Promise<T | null>;
  setQueryData: <T>(
    key: string,
    data: T | ((current: T | null) => T | null),
  ) => void;
  invalidateQuery: (key: string) => void;
  invalidateQueries: (prefix?: string) => void;

  loadOverview: (force?: boolean) => Promise<OverviewData | null>;

  fetchPagedQuery: <T>(
    key: string,
    loader: (offset: number, limit: number) => Promise<PagedResult<T>>,
    options?: FetchPagedQueryOptions,
  ) => Promise<void>;
  setPagedQueryData: <T>(
    key: string,
    updater: (current: PagedQuerySnapshot<T>) => PagedQuerySnapshot<T>,
  ) => void;
  invalidatePagedQuery: (key: string) => void;
  invalidatePagedQueries: (prefix?: string) => void;

  /** Drop every cached query page. In-flight requests are ignored when they settle. */
  resetData: () => void;
}

const EMPTY_PAGED_SNAPSHOT: PagedQuerySnapshot<never> = {
  items: [],
  hasMore: false,
  total: 0,
  status: "idle",
  loadingMore: false,
  error: null,
  loadedAt: null,
};

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function matchesPrefix(key: string, prefix?: string): boolean {
  return prefix === undefined || key.startsWith(prefix);
}

export const useDataStore = create<DataState>()((set, get) => {
  const queryInFlight = new Map<string, Promise<unknown>>();
  const queryTokens = new Map<string, number>();
  const pagedInFlight = new Map<string, { token: number; kind: "reset" | "more"; promise: Promise<void> }>();
  const pagedTokens = new Map<string, number>();

  const nextToken = (tokens: Map<string, number>, key: string): number => {
    const token = (tokens.get(key) ?? 0) + 1;
    tokens.set(key, token);
    return token;
  };

  return {
    queries: {},
    pagedQueries: {},

    fetchQuery: <T,>(
      key: string,
      loader: () => Promise<T>,
      options: FetchQueryOptions = {},
    ): Promise<T | null> => {
      const { force = false } = options;
      const existing = get().queries[key] as QuerySnapshot<T> | undefined;

      if (!force && existing?.status === "ready") return Promise.resolve(existing.data);
      // Single-flight per key: concurrent callers (mounts, duplicate panels, repeated
      // refresh clicks) share the in-flight request instead of hitting the backend again.
      const pending = queryInFlight.get(key) as Promise<T | null> | undefined;
      if (pending) return pending;

      const token = nextToken(queryTokens, key);
      set((state) => ({
        queries: {
          ...state.queries,
          [key]: {
            status: "loading",
            data: (state.queries[key]?.data as T | null | undefined) ?? null,
            error: null,
            loadedAt: state.queries[key]?.loadedAt ?? null,
          },
        },
      }));

      let task: Promise<T | null> | null = null;
      task = (async () => {
        try {
          const data = await loader();
          if (queryTokens.get(key) === token) {
            set((state) => ({
              queries: {
                ...state.queries,
                [key]: {
                  status: "ready" satisfies DataStatus,
                  data,
                  error: null,
                  loadedAt: new Date().toISOString(),
                },
              },
            }));
          }
          return data;
        } catch (cause) {
          const error = errorMessage(cause);
          if (queryTokens.get(key) === token) {
            set((state) => ({
              queries: {
                ...state.queries,
                [key]: {
                  status: "error" satisfies DataStatus,
                  data: (state.queries[key]?.data as T | null | undefined) ?? null,
                  error,
                  loadedAt: state.queries[key]?.loadedAt ?? null,
                },
              },
            }));
          }
          return null;
        } finally {
          if (task && queryInFlight.get(key) === task) queryInFlight.delete(key);
        }
      })();

      queryInFlight.set(key, task);
      return task;
    },

    setQueryData: <T,>(
      key: string,
      data: T | ((current: T | null) => T | null),
    ): void => {
      set((state) => {
        const current = state.queries[key] as QuerySnapshot<T> | undefined;
        const nextData =
          typeof data === "function"
            ? (data as (current: T | null) => T | null)(current?.data ?? null)
            : data;
        return {
          queries: {
            ...state.queries,
            [key]: {
              status: "ready",
              data: nextData,
              error: null,
              loadedAt: new Date().toISOString(),
            },
          },
        };
      });
    },

    invalidateQuery: (key: string): void => {
      nextToken(queryTokens, key);
      queryInFlight.delete(key);
      set((state) => {
        if (!(key in state.queries)) return state;
        const queries = { ...state.queries };
        delete queries[key];
        return { queries };
      });
    },

    invalidateQueries: (prefix?: string): void => {
      for (const key of Array.from(queryTokens.keys())) {
        if (matchesPrefix(key, prefix)) nextToken(queryTokens, key);
      }
      for (const key of Array.from(queryInFlight.keys())) {
        if (matchesPrefix(key, prefix)) queryInFlight.delete(key);
      }
      set((state) => {
        const queries: Record<string, QuerySnapshot<unknown>> = {};
        for (const [key, snapshot] of Object.entries(state.queries)) {
          if (!matchesPrefix(key, prefix)) queries[key] = snapshot;
        }
        return { queries };
      });
    },

    loadOverview: (force = false) =>
      get().fetchQuery<OverviewData>(OVERVIEW_QUERY_KEY, fetchOverview, { force }),

    fetchPagedQuery: async <T,>(
      key: string,
      loader: (offset: number, limit: number) => Promise<PagedResult<T>>,
      options: FetchPagedQueryOptions = {},
    ): Promise<void> => {
      const { reset = false, pageSize = 20, maxItems = 1000 } = options;
      const snapshot = get().pagedQueries[key] as PagedQuerySnapshot<T> | undefined;
      const pending = pagedInFlight.get(key);

      if (!reset) {
        // Single-flight: a load-more already running (or an initial load) is reused.
        if (pending) return pending.promise;
        if (!snapshot || snapshot.status !== "ready" || snapshot.loadingMore || !snapshot.hasMore) {
          return;
        }
      } else if (pending && pending.kind === "reset") {
        // First-page load / refresh already running: share it, even for forced refreshes.
        return pending.promise;
      }

      const offset = reset ? 0 : snapshot?.items.length ?? 0;
      const token = nextToken(pagedTokens, key);

      set((state) => {
        const current =
          (state.pagedQueries[key] as PagedQuerySnapshot<T> | undefined) ??
          (EMPTY_PAGED_SNAPSHOT as PagedQuerySnapshot<T>);
        return {
          pagedQueries: {
            ...state.pagedQueries,
            [key]: reset
              ? { ...current, status: "loading" satisfies DataStatus, loadingMore: false, error: null }
              : { ...current, loadingMore: true, error: null },
          },
        };
      });

      let task: Promise<void> | null = null;
      task = (async () => {
        try {
          const page = await loader(offset, pageSize);
          if (pagedTokens.get(key) !== token) return;
          const pageItems = Array.isArray(page?.items) ? page.items : [];
          set((state) => {
            const current = state.pagedQueries[key] as PagedQuerySnapshot<T> | undefined;
            const existingItems = reset ? [] : current?.items ?? [];
            const merged = existingItems.concat(pageItems).slice(0, maxItems);
            const hasMore = Boolean(page?.hasMore) && merged.length < maxItems;
            return {
              pagedQueries: {
                ...state.pagedQueries,
                [key]: {
                  items: merged,
                  hasMore,
                  total: typeof page?.total === "number" ? page.total : merged.length,
                  status: "ready" satisfies DataStatus,
                  loadingMore: false,
                  error: null,
                  loadedAt: new Date().toISOString(),
                },
              },
            };
          });
        } catch (cause) {
          if (pagedTokens.get(key) !== token) return;
          const error = errorMessage(cause);
          set((state) => {
            const current = state.pagedQueries[key] as PagedQuerySnapshot<T> | undefined;
            if (!current) return state;
            return {
              pagedQueries: {
                ...state.pagedQueries,
                [key]: {
                  ...current,
                  status:
                    current.items.length === 0
                      ? ("error" satisfies DataStatus)
                      : current.status,
                  loadingMore: false,
                  error,
                },
              },
            };
          });
        } finally {
          const entry = pagedInFlight.get(key);
          if (entry && entry.token === token) pagedInFlight.delete(key);
        }
      })();

      if (!task) return;
      pagedInFlight.set(key, { token, kind: reset ? "reset" : "more", promise: task });
      return task;
    },

    setPagedQueryData: <T,>(
      key: string,
      updater: (current: PagedQuerySnapshot<T>) => PagedQuerySnapshot<T>,
    ): void => {
      set((state) => {
        const current =
          (state.pagedQueries[key] as PagedQuerySnapshot<T> | undefined) ??
          (EMPTY_PAGED_SNAPSHOT as PagedQuerySnapshot<T>);
        return {
          pagedQueries: {
            ...state.pagedQueries,
            [key]: updater(current),
          },
        };
      });
    },

    invalidatePagedQuery: (key: string): void => {
      nextToken(pagedTokens, key);
      pagedInFlight.delete(key);
      set((state) => {
        if (!(key in state.pagedQueries)) return state;
        const pagedQueries = { ...state.pagedQueries };
        delete pagedQueries[key];
        return { pagedQueries };
      });
    },

    invalidatePagedQueries: (prefix?: string): void => {
      for (const key of Array.from(pagedTokens.keys())) {
        if (matchesPrefix(key, prefix)) nextToken(pagedTokens, key);
      }
      for (const key of Array.from(pagedInFlight.keys())) {
        if (matchesPrefix(key, prefix)) pagedInFlight.delete(key);
      }
      set((state) => {
        const pagedQueries: Record<string, PagedQuerySnapshot<unknown>> = {};
        for (const [key, snapshot] of Object.entries(state.pagedQueries)) {
          if (!matchesPrefix(key, prefix)) pagedQueries[key] = snapshot;
        }
        return { pagedQueries };
      });
    },

    resetData: (): void => {
      for (const key of Array.from(queryTokens.keys())) nextToken(queryTokens, key);
      for (const key of Array.from(pagedTokens.keys())) nextToken(pagedTokens, key);
      queryInFlight.clear();
      pagedInFlight.clear();
      set({ queries: {}, pagedQueries: {} });
    },
  };
});
