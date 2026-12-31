import type { HTMLAttributes } from "react";
import { cx } from "./cx";

export type BadgeTone =
  | "neutral"
  | "note"
  | "plan"
  | "scratch"
  | "clip"
  | "conversation"
  | "import"
  | "config"
  | "favorite"
  | "local"
  | "coral"
  | "success"
  | "warning"
  | "danger";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: "sm" | "md";
}

export function Badge({ tone = "neutral", size = "sm", className, children, ...props }: BadgeProps) {
  return (
    <span {...props} className={cx("ui-badge", `ui-badge--${tone}`, size === "md" && "ui-badge--md", className)}>
      {children}
    </span>
  );
}
