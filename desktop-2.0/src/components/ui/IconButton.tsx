import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

export type IconButtonVariant = "default" | "danger" | "active";
export type IconButtonSize = "sm" | "md";

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  /** Accessible name, also used as the tooltip title. */
  label: string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  active?: boolean;
  children: ReactNode;
}

export function IconButton({
  label,
  variant = "default",
  size = "md",
  active = false,
  className,
  children,
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      {...props}
      type={type}
      aria-label={label}
      title={props.title ?? label}
      aria-pressed={props["aria-pressed"] ?? (active || undefined)}
      className={cx(
        "ui-icon-btn",
        size === "sm" && "ui-icon-btn--sm",
        variant === "danger" && "ui-icon-btn--danger",
        (active || variant === "active") && "is-active",
        className,
      )}
    >
      {children}
    </button>
  );
}
