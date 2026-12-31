import { useEffect, useRef, type RefObject } from "react";

type OutsideEvent = PointerEvent | MouseEvent | TouchEvent;

/**
 * Run `handler` when a pointerdown lands outside the referenced element.
 * Listens in capture phase so nested overlays and stopPropagation don't hide the click.
 */
export function useClickOutside<T extends HTMLElement>(
  ref: RefObject<T | null>,
  handler: (event: OutsideEvent) => void,
  enabled = true,
) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return;
    const listener = (event: OutsideEvent) => {
      const element = ref.current;
      if (element && !element.contains(event.target as Node)) {
        handlerRef.current(event);
      }
    };
    document.addEventListener("pointerdown", listener, true);
    return () => document.removeEventListener("pointerdown", listener, true);
  }, [enabled, ref]);
}
