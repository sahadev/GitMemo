export interface PanelWidthBounds {
  min: number;
  max: number;
  defaultWidth: number;
}

export function clampPanelWidth(width: number, min: number, max: number) {
  return Math.max(min, Math.min(max, width));
}

export function getPanelDetents(defaultWidth: number, min: number, max: number) {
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

/**
 * Magnetic width for the split-pane divider:
 * snap softly near a detent, then require extra movement to leave it so the
 * divider does not jitter on the threshold.
 */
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

  return nearest === null
    ? { width: raw, snappedDetent: null }
    : { width: nearest, snappedDetent: nearest };
}

export function getPanelKeyboardWidth(
  width: number,
  key: string,
  shiftKey: boolean,
  bounds: PanelWidthBounds,
) {
  const step = shiftKey ? 64 : 16;
  switch (key) {
    case "ArrowLeft":
      return clampPanelWidth(width - step, bounds.min, bounds.max);
    case "ArrowRight":
      return clampPanelWidth(width + step, bounds.min, bounds.max);
    case "Home":
      return bounds.min;
    case "End":
      return bounds.max;
    default:
      return null;
  }
}

export function readStoredPanelWidth(storedValue: string | null | undefined, bounds: PanelWidthBounds) {
  const parsed = storedValue ? parseInt(storedValue, 10) : Number.NaN;
  return Number.isFinite(parsed)
    ? clampPanelWidth(parsed, bounds.min, bounds.max)
    : clampPanelWidth(bounds.defaultWidth, bounds.min, bounds.max);
}
