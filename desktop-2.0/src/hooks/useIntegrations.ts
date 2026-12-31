import { useCallback } from "react";
import { useDataStore } from "../stores";
import type { IntegrationAction } from "../types/data";

/**
 * AI editor integrations slice. `updating` is the editor id currently being
 * updated (or null); `updateIntegration(editor, action)` reloads the list
 * before resolving.
 */
export function useIntegrations() {
  const slice = useDataStore((state) => state.integrations);
  const loadIntegrations = useDataStore((state) => state.loadIntegrations);
  const refreshIntegrations = useDataStore((state) => state.refreshIntegrations);
  const updateIntegration = useDataStore((state) => state.updateIntegration);

  const load = useCallback(() => loadIntegrations(), [loadIntegrations]);
  const refresh = useCallback(() => refreshIntegrations(), [refreshIntegrations]);
  const update = useCallback(
    (editor: string, action: IntegrationAction | string) => updateIntegration(editor, action),
    [updateIntegration],
  );

  return {
    items: slice.items,
    total: slice.items.length,
    status: slice.status,
    loading: slice.status === "loading",
    error: slice.error,
    loadedAt: slice.loadedAt,
    updating: slice.updating,
    updatingEditor: slice.updating,
    load,
    loadIntegrations,
    refresh,
    refreshIntegrations,
    update,
    updateIntegration,
  };
}
