import { createContext, useContext, type ReactNode } from "react";

const PageActiveContext = createContext(true);

export function PageActiveProvider({ active, children }: { active: boolean; children: ReactNode }) {
  return <PageActiveContext.Provider value={active}>{children}</PageActiveContext.Provider>;
}

/** True when the calling page is the visible page (used to gate page shortcuts/timers). */
export function usePageActive(): boolean {
  return useContext(PageActiveContext);
}
