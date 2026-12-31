import type { HTMLAttributes } from "react";
import { cx } from "./cx";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "subtle" | "outline";
  padding?: "md" | "sm" | "none";
}

export function Card({ variant = "default", padding = "md", className, children, ...props }: CardProps) {
  return (
    <div
      {...props}
      className={cx(
        "ui-card",
        variant !== "default" && `ui-card--${variant}`,
        padding !== "md" && `ui-card--pad-${padding}`,
        className,
      )}
    >
      {children}
    </div>
  );
}
