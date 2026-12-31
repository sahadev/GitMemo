import { useCallback, useEffect, useRef } from "react";

export interface UseAutoLoadMoreOptions {
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  onLoadMore: () => Promise<void> | void;
  /** IntersectionObserver root margin; defaults to 160px. */
  rootMargin?: string;
}

/**
 * Infinite-scroll helper: attach `sentinelRef` to an invisible element at the end of a list.
 * Calling `loadMore()` manually is safe and guarded against concurrent triggers.
 */
export function useAutoLoadMore({
  hasMore,
  loading,
  loadingMore,
  onLoadMore,
  rootMargin = "160px 0px",
}: UseAutoLoadMoreOptions) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingRef = useRef(false);
  const onLoadMoreRef = useRef(onLoadMore);

  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  }, [onLoadMore]);

  const loadMore = useCallback(() => {
    if (!hasMore || loading || loadingMore || loadingRef.current) return;
    loadingRef.current = true;
    try {
      Promise.resolve(onLoadMoreRef.current()).finally(() => {
        loadingRef.current = false;
      });
    } catch {
      loadingRef.current = false;
    }
  }, [hasMore, loading, loadingMore]);

  useEffect(() => {
    const element = sentinelRef.current;
    if (!element || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore();
      },
      { rootMargin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasMore, loadMore, rootMargin]);

  return { sentinelRef, loadMore };
}
