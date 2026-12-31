import { useCallback, useMemo, useState } from "react";

/**
 * Ordered multi-selection for batch operations (e.g. Clips multi-select).
 * Selection order is preserved so UI can show numbers/badges.
 */
export function useSelection<T extends string>() {
  const [selectedOrder, setSelectedOrder] = useState<T[]>([]);
  const selectedIds = useMemo(() => new Set(selectedOrder), [selectedOrder]);

  const isSelected = useCallback((id: T) => selectedIds.has(id), [selectedIds]);

  const select = useCallback((id: T) => {
    setSelectedOrder((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const deselect = useCallback((id: T) => {
    setSelectedOrder((prev) => prev.filter((item) => item !== id));
  }, []);

  const toggle = useCallback((id: T) => {
    setSelectedOrder((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }, []);

  const clear = useCallback(() => setSelectedOrder([]), []);

  const selectMany = useCallback((ids: Iterable<T>) => {
    setSelectedOrder((prev) => {
      const next = [...prev];
      for (const id of ids) if (!next.includes(id)) next.push(id);
      return next;
    });
  }, []);

  const replace = useCallback((ids: Iterable<T>) => {
    setSelectedOrder(Array.from(new Set(ids)));
  }, []);

  return {
    selectedIds,
    selectedOrder,
    count: selectedOrder.length,
    isSelected,
    select,
    deselect,
    toggle,
    clear,
    selectMany,
    replace,
  };
}
