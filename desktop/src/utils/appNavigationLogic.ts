import type { Page } from "../App";
import type { AiRecordsTab } from "../hooks/useAppStore";

export const DESKTOP_PAGE_ORDER: readonly Page[] = [
  "dashboard",
  "search",
  "ai-records",
  "notes",
  "clipboard",
  "vault",
  "favorites",
  "claude-config",
  "external-files",
  "settings",
];

export const MOBILE_PAGE_ORDER: readonly Page[] = [
  "dashboard",
  "search",
  "ai-records",
  "notes",
  "clipboard",
  "favorites",
  "imports",
  "settings",
];

const APP_PAGES = new Set<Page>([
  "dashboard",
  "search",
  "ai-records",
  "notes",
  "clipboard",
  "vault",
  "favorites",
  "imports",
  "claude-config",
  "editor-home",
  "external-files",
  "settings",
]);

export interface MobileTouchPoint {
  x: number;
  y: number;
  time: number;
}

export interface ExternalSyncRoute {
  page: Page;
  aiRecordsTab?: AiRecordsTab;
}

export function getAppPageOrder(isDesktop: boolean) {
  return isDesktop ? DESKTOP_PAGE_ORDER : MOBILE_PAGE_ORDER;
}

export function isAppPage(value: string | null | undefined): value is Page {
  return Boolean(value && APP_PAGES.has(value as Page));
}

export function isMobileSupportedPage(page: Page) {
  return MOBILE_PAGE_ORDER.includes(page);
}

export function shouldResetUnsupportedMobilePage(isMobile: boolean, page: Page) {
  return isMobile && !isMobileSupportedPage(page);
}

export function shouldUseMobileBackFeatures(isMobile: boolean, initialized: boolean | null) {
  return isMobile && initialized !== false;
}

export function shouldInstallMobileHistoryGuard(
  isMobile: boolean,
  initialized: boolean | null,
  guardActive: boolean,
) {
  return shouldUseMobileBackFeatures(isMobile, initialized) && !guardActive;
}

export function shouldTriggerSearchEntryOnNavigate(isMobile: boolean, page: Page) {
  return isMobile && page === "search";
}

export function shouldPushMobilePageStack(isMobile: boolean, stackEnabled: boolean, page: Page, currentPage: Page) {
  return isMobile && stackEnabled && page !== currentPage;
}

export function getNextMobilePageStack(stack: Page[], currentPage: Page) {
  return [...stack, currentPage].slice(-30);
}

export function resolveMobileBackNavigation(currentPage: Page, stack: Page[]) {
  const previous = stack[stack.length - 1];
  if (previous) {
    return {
      handled: true,
      page: previous,
      stack: stack.slice(0, -1),
    };
  }
  if (currentPage !== "dashboard") {
    return {
      handled: true,
      page: "dashboard" as const,
      stack,
    };
  }
  return {
    handled: false,
    page: null,
    stack,
  };
}

export function shouldStartMobileBackGesture(
  isMobile: boolean,
  initialized: boolean | null,
  touchCount: number,
) {
  return shouldUseMobileBackFeatures(isMobile, initialized) && touchCount === 1;
}

export function isMobileBackSwipeGesture(start: MobileTouchPoint, end: MobileTouchPoint) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const elapsed = end.time - start.time;
  return start.x <= 36 && deltaX >= 72 && Math.abs(deltaY) <= 60 && elapsed <= 800;
}

export type MobileBackSwipeAxis = "pending" | "horizontal" | "vertical";

/** Decide axis once the finger leaves the touch-slop radius, then keep it locked. */
export function resolveMobileBackSwipeAxis(
  start: MobileTouchPoint,
  current: MobileTouchPoint,
  slop = 10,
): MobileBackSwipeAxis {
  const deltaX = current.x - start.x;
  const deltaY = current.y - start.y;
  if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < slop) return "pending";
  return Math.abs(deltaX) > Math.abs(deltaY) * 1.15 ? "horizontal" : "vertical";
}

/** Slide distance for the live edge-swipe affordance, damped after the comfortable range. */
export function getMobileBackSwipeOffset(startX: number, currentX: number, viewportWidth: number) {
  const raw = Math.max(0, currentX - startX);
  const threshold = Math.max(72, viewportWidth * 0.28);
  if (raw <= threshold) return raw;
  const extra = raw - threshold;
  return threshold + extra * 0.25;
}

/** Complete on a long enough drag, or a short flick with enough release velocity. */
export function shouldCompleteMobileBackSwipe(input: {
  start: MobileTouchPoint;
  current: MobileTouchPoint;
  velocityX: number;
  viewportWidth: number;
}) {
  const { start, current, velocityX, viewportWidth } = input;
  if (start.x > 36) return false;
  const deltaX = current.x - start.x;
  const deltaY = Math.abs(current.y - start.y);
  if (deltaX <= 0 || deltaY > 60) return false;
  const distanceThreshold = Math.min(96, Math.max(56, viewportWidth * 0.22));
  if (deltaX >= distanceThreshold) return true;
  return velocityX >= 0.35 && deltaX >= 24;
}

export function resolveQuickPasteOpenPage(page: string | null | undefined): Extract<Page, "settings" | "clipboard" | "search"> | null {
  if (page === "settings" || page === "clipboard" || page === "search") return page;
  return null;
}

export function resolveExternalSyncRoute(targetPage: string | null): ExternalSyncRoute | null {
  if (targetPage === "conversations") {
    return { page: "ai-records", aiRecordsTab: "conversations" };
  }
  if (targetPage === "plans") {
    return { page: "ai-records", aiRecordsTab: "plans" };
  }
  if (isAppPage(targetPage)) {
    return { page: targetPage };
  }
  return null;
}
