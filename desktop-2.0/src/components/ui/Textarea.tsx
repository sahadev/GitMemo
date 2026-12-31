import type { ReactNode, TextareaHTMLAttributes } from "react";
import { cx } from "./cx";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  mono?: boolean;
}

export function Textarea({ label, hint, error, mono = false, className, ...props }: TextareaProps) {
  const textarea = (
    <span className={cx("ui-input-wrap ui-input-wrap--textarea", Boolean(error) && "is-invalid")}>
      <textarea {...props} className={cx("ui-input", "ui-textarea", mono && "ui-mono", className)} aria-invalid={error ? true : props["aria-invalid"]} />
    </span>
  );

  if (!label && !hint && !error) return textarea;

  return (
    <label className="ui-field">
      {label ? <span className="ui-field__label">{label}</span> : null}
      {textarea}
      {error ? <span className="ui-field__error">{error}</span> : hint ? <span className="ui-field__hint">{hint}</span> : null}
    </label>
  );
}
