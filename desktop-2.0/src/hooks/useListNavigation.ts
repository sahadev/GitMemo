import { useCallback, useEffect, useRef } from "react";

export interface UseListNavigationOptions<T> {
  items: T[];
  selectedKey: string | null;
  getKey: (item: T) => string;
  openItem: (key: string, item: T) => void | Promise<void>;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMore?: () => void;
  /** When nothing is selected: ↑ selects the last item, ↓ selects the first. Default true. */
  selectFromEmpty?: boolean;
}

/**
 * Arrow-key navigation for a file/content list with paged loading:
 * pressing ↓ at the last loaded item triggers `loadMore()` and opens the first item of the next page.
 */
export function useListNavigation<T>({
  items,
  selectedKey,
  getKey,
  openItem,
  hasMore = false,
  loadingMore = false,
  loadMore,
  selectFromEmpty = true,
}: UseListNavigationOptions<T>) {
  const pendingNextIndexRef = useRef<number | null>(null);

  const openAtIndex = useCallback(
    (index: number) => {
      const item = items[index];
      if (!item) return;
      void openItem(getKey(item), item);
    },
    [getKey, items, openItem],
  );

  const navPrev = useCallback(() => {
    if (items.length === 0) return;
    if (!selectedKey) {
      if (selectFromEmpty) openAtIndex(items.length - 1);
      return;
    }
    const index = items.findIndex((item) => getKey(item) === selectedKey);
    if (index > 0) openAtIndex(index - 1);
  }, [getKey, items, openAtIndex, selectFromEmpty, selectedKey]);

  const navNext = useCallback(() => {
    if (items.length === 0) return;
    if (!selectedKey) {
      if (selectFromEmpty) openAtIndex(0);
      return;
    }
    const index = items.findIndex((item) => getKey(item) === selectedKey);
    if (index < 0) return;
    if (index < items.length - 1) {
      openAtIndex(index + 1);
      return;
    }
    if (hasMore && !loadingMore && loadMore) {
      pendingNextIndexRef.current = index + 1;
      loadMore();
    }
  }, [getKey, hasMore, items, loadMore, loadingMore, openAtIndex, selectFromEmpty, selectedKey]);

  useEffect(() => {
    const pendingIndex = pendingNextIndexRef.current;
    if (pendingIndex === null) return;
    if (items.length > pendingIndex) {
      pendingNextIndexRef.current = null;
      openAtIndex(pendingIndex);
      return;
    }
    if (!hasMore && !loadingMore) pendingNextIndexRef.current = null;
  }, [hasMore, items, loadingMore, openAtIndex]);

  const resetPendingNavigation = useCallback(() => {
    pendingNextIndexRef.current = null;
  }, []);

  return { navPrev, navNext, resetPendingNavigation };
}

export function isEditableElement(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

function isEnterNativeTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement;
}

export interface UseListKeyboardNavigationOptions {
  active?: boolean;
  disabled?: boolean;
  navPrev: () => void;
  navNext: () => void;
  onEnter?: () => void;
  /** Allow navigation while focus is in an editable control (default: false). */
  allowFromEditable?: (event: KeyboardEvent) => boolean;
}

/** Window-level ↑/↓/Enter keyboard navigation for lists. Ignores editable fields by default. */
export function useListKeyboardNavigation({
  active = true,
  disabled = false,
  navPrev,
  navNext,
  onEnter,
  allowFromEditable,
}: UseListKeyboardNavigationOptions) {
  const handlersRef = useRef({ navPrev, navNext, onEnter, allowFromEditable });
  handlersRef.current = { navPrev, navNext, onEnter, allowFromEditable };

  useEffect(() => {
    if (!active || disabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const { navPrev: prev, navNext: next, onEnter: enter, allowFromEditable: allowEditable } = handlersRef.current;
      if (isEditableElement(event.target) && !(allowEditable?.(event) ?? false)) return;
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        event.preventDefault();
        if (event.key === "ArrowUp") prev();
        else next();
      } else if (event.key === "Enter" && !isEnterNativeTarget(event.target)) {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        event.preventDefault();
        enter?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active, disabled]);
}
