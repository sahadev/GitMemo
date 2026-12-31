import type { ReactNode } from "react";
import { cx } from "./cx";

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  disabled = false,
  size = "sm",
  className,
}: SegmentedControlProps<T>) {
  return (
    <div className={cx("ui-seg", size === "md" && "ui-seg--md", disabled && "is-disabled", className)} role="group" aria-label={ariaLabel}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            className={cx("ui-seg__item", active && "is-active")}
            aria-pressed={active}
            disabled={disabled || option.disabled}
            onClick={() => {
              if (!active) onChange(option.value);
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
