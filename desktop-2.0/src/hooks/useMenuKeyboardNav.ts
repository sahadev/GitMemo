import { useEffect, useRef } from "react";

const MENU_ITEM_SELECTOR = '[role="menuitem"]:not([disabled]), [data-menu-item]:not([disabled])';

/**
 * Roving keyboard focus for custom popover menus:
 * on open focus the first item; ↑/↓/Home/End move between items;
 * Esc closes and returns focus to the opener; Tab closes and lets focus move on.
 * Attach the returned ref to the menu container and mark items with role="menuitem" (or data-menu-item).
 */
export function useMenuKeyboardNav(open: boolean, onClose: () => void) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    const opener =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    let skipRestore = false;

    const items = (): HTMLElement[] => {
      if (!menu) return [];
      const nodes = Array.from(menu.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR));
      return Array.from(new Set(nodes)).filter(
        (item) => item.getAttribute("aria-disabled") !== "true" && item.offsetParent !== null,
      );
    };

    const focusRelative = (key: string) => {
      const list = items();
      if (list.length === 0) {
        menu?.focus({ preventScroll: true });
        return;
      }
      const current = list.indexOf(document.activeElement as HTMLElement);
      let next = current;
      if (current < 0) next = key === "ArrowUp" || key === "End" ? list.length - 1 : 0;
      else if (key === "ArrowDown") next = (current + 1) % list.length;
      else if (key === "ArrowUp") next = (current - 1 + list.length) % list.length;
      else if (key === "Home") next = 0;
      else if (key === "End") next = list.length - 1;
      list[next]?.focus({ preventScroll: true });
    };

    const frame = window.requestAnimationFrame(() => {
      const list = items();
      (list[0] ?? menu)?.focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab") {
        skipRestore = true;
        onCloseRef.current();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      if (!menu) return;
      event.preventDefault();
      event.stopPropagation();
      focusRelative(event.key);
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown, true);
      if (!skipRestore && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  return menuRef;
}
