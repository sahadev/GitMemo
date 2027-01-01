import { useState } from "react";
import { ChevronDownIcon } from "./icons";
import { t } from "../../i18n";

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
      title={t("Collapse {0} header and filters", title)}
      aria-label={t("Collapse {0} header and filters", title)}
      onClick={onClick}
    >
      <span>{t("Collapse")}</span>
      <ChevronDownIcon className="ico" aria-hidden="true" />
    </button>
  );
}

export function PageTopRestore({ title, onExpand }: { title: string; onExpand: () => void }) {
  return (
    <button
      type="button"
      className="page-top-restore"
      title={t("Expand {0} header and filters", title)}
      aria-label={t("Expand {0} header and filters", title)}
      aria-expanded={false}
      onClick={onExpand}
    >
      <span className="page-top-restore-title">{title}</span>
      <span className="page-top-restore-cue">
        <span>{t("Show header &amp; filters")}</span>
        <ChevronDownIcon className="ico" aria-hidden="true" />
      </span>
    </button>
  );
}
