import { useEffect, useId, useRef, type CSSProperties } from "react";
import { cx } from "./cx";
import "./trinket-clips.css";

export interface TrinketClipsIconProps {
  /** Rendered square size in CSS pixels. The artwork is drawn for 96px. */
  size?: number;
  className?: string;
  /** Accessible name for the interactive trinket. */
  label?: string;
}

export function TrinketClipsIcon({
  size = 96,
  className,
  label = "Clips icon. Hover, tap or focus to clip a note onto the clipboard.",
}: TrinketClipsIconProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const prefix = `trinket-clips-${uid}`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const replay = () => {
    const element = buttonRef.current;
    if (!element) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    element.classList.add("is-reset");
    void element.offsetWidth;
    element.classList.remove("is-reset");
    element.classList.add("is-playing");
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => element.classList.remove("is-playing"), 1350);
  };

  const id = (name: string) => `${prefix}-${name}`;

  return (
    <button
      ref={buttonRef}
      type="button"
      className={cx("trinket-clips", className)}
      style={{ width: size, height: size } as CSSProperties}
      aria-label={label}
      onClick={replay}
    >
      <svg className="trinket-clips__svg" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id("board")} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#e4b783" />
            <stop offset=".28" stopColor="#d5a36c" />
            <stop offset=".62" stopColor="#bf8a53" />
            <stop offset="1" stopColor="#9c6c3e" />
          </linearGradient>
          <linearGradient id={id("sheen")} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#ffffff" stopOpacity=".26" />
            <stop offset=".34" stopColor="#ffffff" stopOpacity=".06" />
            <stop offset=".6" stopColor="#ffffff" stopOpacity="0" />
            <stop offset=".82" stopColor="#3d2412" stopOpacity=".06" />
            <stop offset="1" stopColor="#3d2412" stopOpacity=".22" />
          </linearGradient>
          <linearGradient id={id("paper")} x1="0" y1="0" x2=".85" y2="1">
            <stop stopColor="#fffefa" />
            <stop offset=".55" stopColor="#f8f2e5" />
            <stop offset="1" stopColor="#ebe1cc" />
          </linearGradient>
          <linearGradient id={id("steel")} x1="0" y1="0" x2="1" y2=".15">
            <stop stopColor="#6e7a88" />
            <stop offset=".12" stopColor="#dbe4ee" />
            <stop offset=".26" stopColor="#ffffff" />
            <stop offset=".42" stopColor="#aab6c4" />
            <stop offset=".56" stopColor="#626e7c" />
            <stop offset=".7" stopColor="#dce6f1" />
            <stop offset=".84" stopColor="#8b98a7" />
            <stop offset="1" stopColor="#586472" />
          </linearGradient>
          <linearGradient id={id("hinge")} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#8d9aa9" />
            <stop offset=".38" stopColor="#5a6572" />
            <stop offset=".72" stopColor="#3d4854" />
            <stop offset="1" stopColor="#6a7684" />
          </linearGradient>
          <radialGradient id={id("hole")} cx=".35" cy=".3" r=".85">
            <stop stopColor="#0d141a" />
            <stop offset=".7" stopColor="#1f2a33" />
            <stop offset="1" stopColor="#3c4854" />
          </radialGradient>
          <linearGradient id={id("coral")} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#ff9d81" />
            <stop offset="1" stopColor="#e2603f" />
          </linearGradient>
          <clipPath id={id("board-clip")}>
            <rect x="24" y="11.5" width="48" height="70" rx="6" />
          </clipPath>
        </defs>

        <g transform="rotate(-4 48 48)">
          {/* kraft board: thickness edge + face */}
          <rect x="25.6" y="13.4" width="47" height="70" rx="6" fill="#5f3f22" />
          <rect x="24" y="11.5" width="48" height="70" rx="6" fill={`url(#${id("board")})`} stroke="#7a5630" strokeWidth=".65" />
          <rect x="24" y="11.5" width="48" height="70" rx="6" fill={`url(#${id("sheen")})`} />
          <path d="M24.5 17.6 A6 6 0 0 1 30 11.9" fill="none" stroke="#ffe2bf" strokeWidth=".8" strokeLinecap="round" opacity=".6" />
          <path d="M24.7 21 V73" fill="none" stroke="#ffd9ae" strokeWidth=".7" strokeLinecap="round" opacity=".25" />
          <g fill="none" stroke="#7c5633" strokeWidth=".45" strokeLinecap="round" opacity=".35">
            <path d="M27.5 77.2 Q34 75.9 41 77.3" />
            <path d="M55 78 Q61 76.8 68 78.2" />
            <path d="M27.5 58.5 Q31 57.4 34.5 58.4" />
          </g>
          <rect x="26.2" y="13.6" width="43.6" height="65.8" rx="4.6" fill="none" stroke="#ffffff" strokeOpacity=".08" strokeWidth=".8" />

          {/* dark recess revealed when the clip jaw lifts */}
          <rect x="37.6" y="15.4" width="20.8" height="13.6" rx="2.8" fill="#2a180b" opacity=".78" />

          {/* cream note slides up the board face, hidden by the board's own contour */}
          <g clipPath={`url(#${id("board-clip")})`}>
            <g className="trinket-clips__paper">
              <rect x="31.8" y="25.2" width="35" height="48" rx="1.8" fill="#2e1c0e" opacity=".32" />
              <rect x="30.5" y="23.4" width="35" height="48" rx="1.7" fill={`url(#${id("paper")})`} stroke="#c8bca3" strokeWidth=".55" />
              <path d="M32.2 24.9 H64.2" fill="none" stroke="#ffffff" strokeWidth=".65" strokeLinecap="round" opacity=".85" />
              <path d="M58.8 71.4 L65.5 64.7 L65.5 71.4 Z" fill="#e6dac2" stroke="#bfb298" strokeWidth=".5" strokeLinejoin="round" />
              <path d="M60.3 70.5 L64.8 66" fill="none" stroke="#f8f2e6" strokeWidth=".45" strokeLinecap="round" opacity=".7" />
              <rect x="35" y="29.8" width="11.5" height="2.8" rx="1.4" fill={`url(#${id("coral")})`} />
              <g fill="#71808a" opacity=".8">
                <rect x="35" y="36.6" width="24" height="1.8" rx=".9" />
                <rect x="35" y="41.8" width="20" height="1.8" rx=".9" />
                <rect x="35" y="47" width="15" height="1.8" rx=".9" opacity=".72" />
              </g>
            </g>
          </g>

          {/* fixed hinge bracket */}
          <g>
            <rect x="37" y="11.2" width="22" height="5.8" rx="2.9" fill={`url(#${id("hinge")})`} stroke="#4b5662" strokeWidth=".55" />
            <path d="M39.2 12.7 H56.8" fill="none" stroke="#e8f2fb" strokeWidth=".65" strokeLinecap="round" opacity=".6" />
            <circle cx="40.4" cy="14.5" r="1.05" fill="#2a343d" />
            <circle cx="40.1" cy="14.2" r=".32" fill="#d7e2ec" opacity=".8" />
            <circle cx="55.6" cy="14.5" r="1.05" fill="#2a343d" />
            <circle cx="55.3" cy="14.2" r=".32" fill="#d7e2ec" opacity=".8" />
          </g>

          {/* hinged jaw: squashes up around its top hinge to open, then snaps down */}
          <g className="trinket-clips__jaw">
            <rect x="38.2" y="14.4" width="19.6" height="14.8" rx="3.1" fill={`url(#${id("steel")})`} stroke="#4e5a67" strokeWidth=".55" />
            <path d="M40.8 15.5 H55.2" fill="none" stroke="#ffffff" strokeWidth=".7" strokeLinecap="round" opacity=".75" />
            <path d="M56.6 16.4 V27.2" fill="none" stroke="#47525f" strokeWidth=".8" strokeLinecap="round" opacity=".35" />
            <path d="M42 24.3 H54" fill="none" stroke="#5d6978" strokeWidth=".55" strokeLinecap="round" opacity=".55" />
            <path d="M42 25.6 H54" fill="none" stroke="#ffffff" strokeWidth=".55" strokeLinecap="round" opacity=".45" />
            <circle cx="48" cy="19.7" r="1.75" fill={`url(#${id("hole")})`} stroke="#4d5865" strokeWidth=".45" />
            <path d="M46.85 19.5 Q47.15 18.35 48.4 18.45" fill="none" stroke="#dbe8f3" strokeWidth=".45" strokeLinecap="round" opacity=".65" />
          </g>

          {/* tiny snap marks at the moment the clip lands */}
          <g className="trinket-clips__flash" fill="none" stroke="#e76f51" strokeWidth="1.15" strokeLinecap="round">
            <path d="M61.2 11.6 L63.6 10.2" />
            <path d="M62.6 15.2 L65.6 15" />
            <path d="M61.4 19 L63.8 20.4" />
          </g>
        </g>
      </svg>
    </button>
  );
}
