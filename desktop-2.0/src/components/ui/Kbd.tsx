import type { HTMLAttributes } from "react";
import { cx } from "./cx";

export function Kbd({ className, children, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd {...props} className={cx("ui-kbd", className)}>
      {children}
    </kbd>
  );
}
