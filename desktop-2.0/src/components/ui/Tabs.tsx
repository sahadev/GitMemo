import type { ReactNode } from "react";
import { cx } from "./cx";

export interface TabItem<T extends string = string> {
  value: T;
  label: ReactNode;
  count?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

export function Tabs<T extends string = string>({ items, value, onChange, ariaLabel, className }: TabsProps<T>) {
  return (
    <div className={cx("ui-tabs", className)} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            className={cx("ui-tab", active && "is-active")}
            onClick={() => {
              if (!active) onChange(item.value);
            }}
          >
            {item.label}
            {item.count != null && <span className="ui-tab__count">{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
