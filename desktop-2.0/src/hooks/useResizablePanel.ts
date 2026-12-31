import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

export interface PanelWidthBounds {
  min: number;
  max: number;
  defaultWidth: number;
}

export function clampPanelWidth(width: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, width));
}

export function getPanelDetents(defaultWidth: number, min: number, max: number): number[] {
  const detents = [min, defaultWidth, defaultWidth + 120, max]
    .map((value) => Math.round(value))
    .filter((value) => value >= min && value <= max);
  return Array.from(new Set(detents)).sort((a, b) => a - b);
}

export interface PanelDragWidthInput {
  startWidth: number;
  deltaX: number;
  min: number;
  max: number;
  detents: number[];
  activeDetent: number | null;
  snapThreshold?: number;
  releaseThreshold?: number;
}

export interface PanelDragWidthResult {
  width: number;
  snappedDetent: number | null;
}

/** Magnetic width for a split divider: snap softly near detents, leave with a little extra movement. */
export function computePanelDragWidth({
  startWidth,
  deltaX,
  min,
  max,
  detents,
  activeDetent,
  snapThreshold = 8,
  releaseThreshold = 16,
}: PanelDragWidthInput): PanelDragWidthResult {
  const raw = clampPanelWidth(startWidth + deltaX, min, max);
  if (activeDetent !== null && Math.abs(raw - activeDetent) <= releaseThreshold) {
    return { width: activeDetent, snappedDetent: activeDetent };
  }
  let nearest: number | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const detent of detents) {
    const distance = Math.abs(raw - detent);
    if (distance <= snapThreshold && distance < nearestDistance) {
      nearest = detent;
      nearestDistance = distance;
    }
  }
  return nearest === null ? { width: raw, snappedDetent: null } : { width: nearest, snappedDetent: nearest };
}

export function getPanelKeyboardWidth(width: number, key: string, shiftKey: boolean, bounds: PanelWidthBounds): number | null {
  const step = shiftKey ? 64 : 16;
  switch (key) {
    case "ArrowLeft": return clampPanelWidth(width - step, bounds.min, bounds.max);
    case "ArrowRight": return clampPanelWidth(width + step, bounds.min, bounds.max);
    case "Home": return bounds.min;
    case "End": return bounds.max;
    default: return null;
  }
}

export function readStoredPanelWidth(storedValue: string | null | undefined, bounds: PanelWidthBounds): number {
  const parsed = storedValue ? parseInt(storedValue, 10) : Number.NaN;
  return Number.isFinite(parsed)
    ? clampPanelWidth(parsed, bounds.min, bounds.max)
    : clampPanelWidth(bounds.defaultWidth, bounds.min, bounds.max);
}

interface DragSession {
  pointerId: number;
  startX: number;
  startWidth: number;
  activeDetent: number | null;
  target: HTMLElement;
}

/**
 * Resizable split-pane width persisted per `key`:
 * pointer drag with detents, keyboard ←/→ (16px, Shift 64px), Home/End, double-click reset, Esc cancel.
 */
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
      if (upEvent.pointerId === session.pointerId) finishDrag(false);
    };
    const onPointerCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId === session.pointerId) finishDrag(true);
    };
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.preventDefault();
      finishDrag(true);
    };
    const onLostCapture = (lostEvent: PointerEvent) => {
      if (lostEvent.pointerId !== session.pointerId) return;
      if (dragRef.current === session) finishDrag(false);
    };
    const cleanup = () => {
      target.removeEventListener("pointermove", onPointerMove);
      target.removeEventListener("pointerup", onPointerUp);
      target.removeEventListener("pointercancel", onPointerCancel);
      target.removeEventListener("lostpointercapture", onLostCapture);
      window.removeEventListener("keydown", onKeyDown, true);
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

  const reset = useCallback(() => commit(boundsRef.current.defaultWidth), [commit]);

  return {
    width,
    dragging,
    defaultWidth: defaultClamped,
    min,
    max,
    onPointerDown,
    onKeyDown,
    onDoubleClick: reset,
    reset,
    setWidth: commit,
  };
}
