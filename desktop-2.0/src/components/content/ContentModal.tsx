import { useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useModalA11y } from "../../hooks";
import { XIcon } from "../ui";
import { t } from "../../i18n";

export interface ContentModalProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  children: ReactNode;
  /** 90% × 90% detail modal (prototype `#item-overlay .modal-card.is-detail`). */
  detail?: boolean;
  /** Detail modals in the prototype hide the header and rely on the toolbar. */
  hideHead?: boolean;
  footer?: ReactNode;
}

/**
 * Shared modal shell matching the approved prototype's `#item-overlay` styles.
 * Used by Notes, Conversations, Clips, Favorites, Imports, Config and Local files details.
 */
export default function ContentModal({ open, title, onClose, children, detail = false, hideHead = false, footer }: ContentModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalA11y(dialogRef, onClose, { active: open });

  if (!open) return null;

  return createPortal(
    <div
      id="item-overlay"
      className={`select-overlay${detail ? " is-detail" : ""}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={`modal-card${detail ? " is-detail" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? t("Details")}
        tabIndex={-1}
      >
        {!hideHead ? (
          <div className="modal-head">
            <h2>{title}</h2>
            <button className="icon-btn" type="button" aria-label={t("Close")} onClick={onClose}>
              <XIcon className="ico" />
            </button>
          </div>
        ) : null}
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-actions">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
