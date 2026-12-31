import type { InputHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: ReactNode;
}

export function Checkbox({ label, children, className, disabled, ...props }: CheckboxProps) {
  const content = label ?? children;
  return (
    <label className={cx("ui-checkbox", disabled && "is-disabled", className)}>
      <input {...props} type="checkbox" disabled={disabled} className="ui-checkbox__input" />
      {content != null && <span className="ui-checkbox__label">{content}</span>}
    </label>
  );
}
