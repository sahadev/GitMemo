import type { ReactNode, SelectHTMLAttributes } from "react";
import { cx } from "./cx";
import { ChevronDownIcon } from "./icons";

export interface SelectOption {
  label: string;
  value: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  options: SelectOption[];
  selectSize?: "md" | "sm";
}

export function Select({ label, hint, error, options, selectSize = "md", className, ...props }: SelectProps) {
  const select = (
    <span className={cx("ui-input-wrap", "ui-select-wrap", selectSize === "sm" && "ui-input-wrap--sm", Boolean(error) && "is-invalid")}>
      <select {...props} className={cx("ui-input", "ui-select", className)} aria-invalid={error ? true : props["aria-invalid"]}>
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon className="ui-select-chevron" />
    </span>
  );

  if (!label && !hint && !error) return select;

  return (
    <label className="ui-field">
      {label ? <span className="ui-field__label">{label}</span> : null}
      {select}
      {error ? <span className="ui-field__error">{error}</span> : hint ? <span className="ui-field__hint">{hint}</span> : null}
    </label>
  );
}
