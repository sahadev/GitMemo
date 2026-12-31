import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

export type ButtonVariant = "primary" | "forest" | "soft" | "ghost" | "danger" | "link";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

export function Button({
  variant = "soft",
  size = "md",
  block = false,
  loading = false,
  leadingIcon,
  trailingIcon,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      className={cx(
        "ui-btn",
        `ui-btn--${variant}`,
        `ui-btn--${size}`,
        block && "ui-btn--block",
        loading && "is-loading",
        className,
      )}
    >
      {loading ? <span className="ui-spinner" aria-hidden="true" /> : leadingIcon ? <span className="ui-btn__icon">{leadingIcon}</span> : null}
      {children != null && <span className="ui-btn__label">{children}</span>}
      {trailingIcon ? <span className="ui-btn__icon">{trailingIcon}</span> : null}
    </button>
  );
}
