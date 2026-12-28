import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import {
  clampPanelWidth,
  computePanelDragWidth,
  getPanelDetents,
  getPanelKeyboardWidth,
  readStoredPanelWidth,
} from "../utils/panelResizeLogic";

interface DragSession {
  pointerId: number;
  startX: number;
  startWidth: number;
  activeDetent: number | null;
  target: HTMLElement;
}

export function useResizablePanel(key: string, defaultWidth: number, min = 200, max = 600) {
  const storageKey = `gitmemo-panel-${key}`;
  const defaultClamped = clampPanelWidth(defaultWidth, min, max);
  const [width, setWidth] = useState(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(storageKey); } catch { /* ignore */ }
    return readStoredPanelWidth(saved, { min, max, defaultWidth: defaultClamped });
  });
  const [dragging, setDragging] = useState(false);
  const widthRef = useRef(width);
  widthRef.current = width;
  const committedRef = useRef(width);
  const boundsRef = useRef({ min, max, defaultWidth: defaultClamped });
  boundsRef.current = { min, max, defaultWidth: defaultClamped };
  const dragRef = useRef<DragSession | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const clamped = clampPanelWidth(widthRef.current, min, max);
    if (clamped !== widthRef.current && !dragRef.current) {
      widthRef.current = clamped;
      committedRef.current = clamped;
      setWidth(clamped);
    }
  }, [min, max]);

  const commit = useCallback((nextWidth: number) => {
    const bounds = boundsRef.current;
    const clamped = clampPanelWidth(nextWidth, bounds.min, bounds.max);
    widthRef.current = clamped;
    committedRef.current = clamped;
    setWidth(clamped);
    try { localStorage.setItem(storageKey, String(Math.round(clamped))); } catch { /* ignore */ }
  }, [storageKey]);

  const finishDrag = useCallback((cancelled: boolean) => {
    const session = dragRef.current;
    if (!session) return;
    dragRef.current = null;
    cleanupRef.current?.();
    cleanupRef.current = null;
    setDragging(false);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    try {
      if (session.target.hasPointerCapture?.(session.pointerId)) {
        session.target.releasePointerCapture(session.pointerId);
      }
    } catch { /* ignore */ }

    if (cancelled) {
      const reverted = committedRef.current;
      widthRef.current = reverted;
      setWidth(reverted);
      return;
    }

    const committed = clampPanelWidth(widthRef.current, boundsRef.current.min, boundsRef.current.max);
    committedRef.current = committed;
    try { localStorage.setItem(storageKey, String(Math.round(committed))); } catch { /* ignore */ }
  }, [storageKey]);

  useEffect(() => () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }, []);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    const session: DragSession = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: widthRef.current,
      activeDetent: null,
      target,
    };
    dragRef.current = session;
    try { target.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    setDragging(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const detents = getPanelDetents(boundsRef.current.defaultWidth, boundsRef.current.min, boundsRef.current.max);

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (dragRef.current !== session || moveEvent.pointerId !== session.pointerId) return;
      const bounds = boundsRef.current;
      const result = computePanelDragWidth({
        startWidth: session.startWidth,
        deltaX: moveEvent.clientX - session.startX,
        min: bounds.min,
        max: bounds.max,
        detents,
        activeDetent: session.activeDetent,
      });
      session.activeDetent = result.snappedDetent;
      widthRef.current = result.width;
      setWidth(result.width);
    };
    const onPointerUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== session.pointerId) return;
      finishDrag(false);
    };
    const onPointerCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== session.pointerId) return;
      finishDrag(true);
    };
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.preventDefault();
      finishDrag(true);
    };
    const cleanup = () => {
      target.removeEventListener("pointermove", onPointerMove);
      target.removeEventListener("pointerup", onPointerUp);
      target.removeEventListener("pointercancel", onPointerCancel);
      target.removeEventListener("lostpointercapture", onLostCapture);
      window.removeEventListener("keydown", onKeyDown, true);
    };
    const onLostCapture = (lostEvent: PointerEvent) => {
      if (lostEvent.pointerId !== session.pointerId) return;
      if (dragRef.current === session) finishDrag(false);
    };

    cleanupRef.current = cleanup;
    target.addEventListener("pointermove", onPointerMove);
    target.addEventListener("pointerup", onPointerUp);
    target.addEventListener("pointercancel", onPointerCancel);
    target.addEventListener("lostpointercapture", onLostCapture);
    window.addEventListener("keydown", onKeyDown, true);
  }, [finishDrag]);

  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
    const bounds = boundsRef.current;
    const next = getPanelKeyboardWidth(widthRef.current, event.key, event.shiftKey, bounds);
    if (next === null) return;
    event.preventDefault();
    commit(next);
  }, [commit]);

  const reset = useCallback(() => {
    commit(boundsRef.current.defaultWidth);
  }, [commit]);

  return {
    width,
    dragging,
    defaultWidth: defaultClamped,
    min,
    max,
    onPointerDown,
    onKeyDown,
    onDoubleClick: reset,
  };
}
