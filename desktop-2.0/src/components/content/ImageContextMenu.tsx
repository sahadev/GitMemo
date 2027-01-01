import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { CopyIcon, FolderIcon, SaveIcon } from "../ui";
import { t } from "../../i18n";
import "./ImageContextMenu.css";

export interface ImageActionTarget {
  dataUrl?: string | null;
  filePath?: string | null;
  fileName?: string | null;
}

interface ImageContextMenuProps {
  x: number;
  y: number;
  target: ImageActionTarget;
  onCopy: () => void;
  onSave: () => void;
  onReveal: () => void;
  onClose: () => void;
}

/** Right-click menu for clipboard/library images: copy, save and reveal. */
export default function ImageContextMenu({
  x,
  y,
  target,
  onCopy,
  onSave,
  onReveal,
  onClose,
}: ImageContextMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
      if (items.length === 0) return;
      event.preventDefault();
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "ArrowDown" ? (current + 1) % items.length : (current - 1 + items.length) % items.length;
      items[next].focus();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    const first = ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    first?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      className="image-ctx-menu"
      role="menu"
      aria-label={t("Image actions")}
      style={{ left: x, top: y }}
    >
      <button
        type="button"
        role="menuitem"
        className="image-ctx-item"
        onClick={() => {
          onCopy();
          onClose();
        }}
      >
        <CopyIcon className="ico" />
        <span>{t("Copy image")}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="image-ctx-item"
        onClick={() => {
          onSave();
          onClose();
        }}
      >
        <SaveIcon className="ico" />
        <span>{t("Save image…")}</span>
      </button>
      {target.filePath ? (
        <button
          type="button"
          role="menuitem"
          className="image-ctx-item"
          onClick={() => {
            onReveal();
            onClose();
          }}
        >
          <FolderIcon className="ico" />
          <span>{t("Reveal in file manager")}</span>
        </button>
      ) : null}
    </div>,
    document.body,
  );
}
