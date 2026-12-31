import type { InputHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  mono?: boolean;
  inputSize?: "md" | "sm";
}

export function Input({
  label,
  hint,
  error,
  leading,
  trailing,
  mono = false,
  inputSize = "md",
  className,
  id,
  ...props
}: InputProps) {
  const input = (
    <span className={cx("ui-input-wrap", inputSize === "sm" && "ui-input-wrap--sm", Boolean(error) && "is-invalid")}>
      {leading ? <span className="ui-input-affix">{leading}</span> : null}
      <input
        {...props}
        id={id}
        className={cx("ui-input", mono && "ui-mono", className)}
        aria-invalid={error ? true : props["aria-invalid"]}
      />
      {trailing ? <span className="ui-input-affix">{trailing}</span> : null}
    </span>
  );

  if (!label && !hint && !error) return input;

  return (
    <label className="ui-field">
      {label ? <span className="ui-field__label">{label}</span> : null}
      {input}
      {error ? <span className="ui-field__error">{error}</span> : hint ? <span className="ui-field__hint">{hint}</span> : null}
    </label>
  );
}
