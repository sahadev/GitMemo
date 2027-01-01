import { useState } from "react";
import { ChevronDownIcon } from "./icons";

/** Persisted expand/collapse state for a page's title + filter region. */
export function usePageTopCollapse(storageKey: string) {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(storageKey) === "true";
    } catch {
      return false;
    }
  });

  const update = (next: boolean) => {
    setCollapsed(next);
    try {
      localStorage.setItem(storageKey, String(next));
    } catch {
      /* storage may be unavailable; keep in-memory state */
    }
  };

  return {
    collapsed,
    collapse: () => update(true),
    expand: () => update(false),
  };
}

export function PageTopCollapseButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="page-top-collapse-btn"
      title={`Collapse ${title} header and filters`}
      aria-label={`Collapse ${title} header and filters`}
      onClick={onClick}
    >
      <span>Collapse</span>
      <ChevronDownIcon className="ico" aria-hidden="true" />
    </button>
  );
}

export function PageTopRestore({ title, onExpand }: { title: string; onExpand: () => void }) {
  return (
    <button
      type="button"
      className="page-top-restore"
      title={`Expand ${title} header and filters`}
      aria-label={`Expand ${title} header and filters`}
      aria-expanded={false}
      onClick={onExpand}
    >
      <span className="page-top-restore-title">{title}</span>
      <span className="page-top-restore-cue">
        <span>Show header &amp; filters</span>
        <ChevronDownIcon className="ico" aria-hidden="true" />
      </span>
    </button>
  );
}
