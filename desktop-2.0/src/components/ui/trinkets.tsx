import { useId, type SVGProps } from "react";
import { TRINKET_DEFS, TRINKET_PAINTS } from "./trinket-paintings";
import "./trinkets.css";

export type TrinketIconProps = Omit<SVGProps<SVGSVGElement>, "paint"> & {
  paint: string;
};

/** Shared gradient / material definitions used by the Trinket icon paintings. */
export function IconDefs() {
  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      focusable="false"
      style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}
    >
      <defs dangerouslySetInnerHTML={{ __html: TRINKET_DEFS }} />
    </svg>
  );
}

/**
 * Painted Trinket icon reserved for featured, brand-forward slots
 * (sidebar navigation, overview stat cards, onboarding milestones, empty states).
 * Everyday functional icons use the line-icon set in `icons.tsx`.
 */
export function TrinketIcon({ paint, className, width = 24, height = 24, ...props }: TrinketIconProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const paintMarkup = (TRINKET_PAINTS[paint] ?? "").replaceAll("__u__", `trinket-${reactId}`);
  return (
    <svg
      viewBox="0 0 96 96"
      width={width}
      height={height}
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
      className={["trinket-art", `icon-root-${paint}`, className].filter(Boolean).join(" ")}
    >
      <g className={`icon-${paint}`} dangerouslySetInnerHTML={{ __html: paintMarkup }} />
    </svg>
  );
}
