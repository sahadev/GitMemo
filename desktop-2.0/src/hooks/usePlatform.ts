export type Platform = "desktop" | "mobile";
export type RuntimeOs = "macos" | "windows" | "linux" | "other";

export interface PlatformFlags {
  platform: Platform;
  isDesktop: boolean;
  isMobile: boolean;
  os: RuntimeOs;
  isTauri: boolean;
  capabilities: {
    supportsPdfExport: boolean;
    supportsSystemProxy: boolean;
    supportsControlCopyPaste: boolean;
  };
}

function detectOs(): RuntimeOs {
  const agent = navigator.userAgent.toLowerCase();
  const platform = (navigator.platform || "").toLowerCase();
  if (agent.includes("mac") || platform.includes("mac")) return "macos";
  if (agent.includes("win") || platform.includes("win")) return "windows";
  if (agent.includes("linux") || platform.includes("linux")) return "linux";
  return "other";
}

function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  const isTouchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  if (isMobileUa || isTouchMac) return "mobile";
  return "desktop";
}

function hasTauriRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { __TAURI_INTERNALS__?: unknown; __TAURI__?: unknown };
  return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

/** Static runtime flags for the current webview/browser. Safe to call outside React. */
export function getPlatformFlags(): PlatformFlags {
  const platform = detectPlatform();
  const os = detectOs();
  const isDesktop = platform === "desktop";
  return {
    platform,
    isDesktop,
    isMobile: !isDesktop,
    os,
    isTauri: hasTauriRuntime(),
    capabilities: {
      supportsPdfExport: isDesktop,
      supportsSystemProxy: os === "macos",
      supportsControlCopyPaste: os === "macos",
    },
  };
}

export function usePlatformFlags(): PlatformFlags {
  return getPlatformFlags();
}

export function usePlatform(): Platform {
  return getPlatformFlags().platform;
}
