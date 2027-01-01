import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Markdown from "../content/Markdown";
import { Button, FilesIcon, IconButton, ImportIcon, XIcon, cx } from "../ui";
import { useModalA11y, useNotes, usePage, useSettings, useToast } from "../../hooks";
import {
  errorMessage,
  fileBadgeKind,
  formatBytes,
  formatLimitLabel,
  isMarkdownFile,
  isTextFile,
} from "./overlayUtils";
import { t } from "../../i18n";

const FALLBACK_IMPORT_LIMIT_KB = 2048;
const MAX_IMPORT_FILES = 20;

interface PreviewState {
  name: string;
  content: string;
}

export default function DropZoneOverlay({ files, onClose }: { files: File[]; onClose: () => void }) {
  const { settings, status: settingsStatus, loadSettings } = useSettings();
  const { createNote } = useNotes();
  const { setPage } = usePage();
  const { showToast } = useToast();

  const [busy, setBusy] = useState<null | "open" | "import">(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const openBtnRef = useRef<HTMLButtonElement>(null);
  const importBtnRef = useRef<HTMLButtonElement>(null);

  const limitKb = settings?.importFileSizeLimitKb ?? FALLBACK_IMPORT_LIMIT_KB;
  const limitBytes = limitKb * 1024;
  const limitLabel = formatLimitLabel(limitKb);
  const single = files.length === 1;

  /* Settings are loaded by the Settings page; load them on demand the first time a file is dropped. */
  useEffect(() => {
    if (!settings && settingsStatus === "idle") void loadSettings();
  }, [settings, settingsStatus, loadSettings]);

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  useModalA11y(dialogRef, handleClose);

  useEffect(() => {
    if (preview) return;
    const target = openBtnRef.current && !openBtnRef.current.disabled ? openBtnRef.current : importBtnRef.current;
    target?.focus({ preventScroll: true });
  }, [preview]);

  async function handleOpenFile() {
    if (busy) return;
    const file = files[0];
    if (!file) return;
    if (!isTextFile(file)) {
      showToast(
        t("{0} ({1}) is not a text file. Preview here supports text/Markdown only; binary files need the desktop file picker.", file.name, formatBytes(file.size)),
        { tone: "error", duration: 5000 },
      );
      return;
    }
    if (file.size > limitBytes) {
      showToast(t("{0} ({1}) is over the {2} limit and was not opened.", file.name, formatBytes(file.size), limitLabel), {
        tone: "error",
        duration: 5000,
      });
      return;
    }
    setBusy("open");
    try {
      const content = await file.text();
      setPreview({ name: file.name, content });
    } catch (cause) {
      showToast(t("Could not read {0}: {1}", file.name, errorMessage(cause)), { tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  async function handleImport() {
    if (busy) return;
    if (files.length > MAX_IMPORT_FILES) {
      showToast(t("Import supports up to {0} files at a time. Nothing was imported.", MAX_IMPORT_FILES), {
        tone: "error",
        duration: 5000,
      });
      return;
    }
    setBusy("import");
    const imported: Array<{ name: string; path: string }> = [];
    const skipped: string[] = [];
    try {
      for (const file of files) {
        if (!isTextFile(file)) {
          skipped.push(t("{0}: unsupported file type", file.name));
          continue;
        }
        if (file.size > limitBytes) {
          skipped.push(t("{0}: over {1}", file.name, limitLabel));
          continue;
        }
        let content: string;
        try {
          content = await file.text();
        } catch (cause) {
          skipped.push(`${file.name}: ${errorMessage(cause)}`);
          continue;
        }
        if (!content.trim()) {
          skipped.push(t("{0}: empty file", file.name));
          continue;
        }
        const title = file.name.replace(/\.[^.]+$/, "") || file.name;
        try {
          const result = await createNote({ title, content, kind: "manual" });
          imported.push({ name: file.name, path: result.path });
        } catch (cause) {
          skipped.push(`${file.name}: ${errorMessage(cause)}`);
        }
      }
    } finally {
      setBusy(null);
    }

    if (imported.length === 0) {
      const firstReason = skipped[0] ?? t("nothing eligible");
      const more = skipped.length > 1 ? t(" (+{0} more)", skipped.length - 1) : "";
      showToast(t("No files imported · {0}{1}", firstReason, more), { tone: "error", duration: 6000 });
      return;
    }

    onClose();
    if (skipped.length === 0) {
      const message =
        imported.length === 1
          ? t("Imported {0} → {1}", imported[0].name, imported[0].path)
          : t("Imported {0} files to Notes", imported.length);
      showToast(message, {
        tone: "success",
        action: { label: t("Open Notes"), onClick: () => setPage("notes") },
      });
    } else {
      showToast(
        t("Imported {0} of {1} files · skipped {2} ({3})", imported.length, files.length, skipped.length, skipped[0]),
        {
          duration: 6000,
          action: { label: t("Open Notes"), onClick: () => setPage("notes") },
        },
      );
    }
  }

  const filesList = (
    <div className="drop-files">
      {files.map((file, index) => {
        const badge = fileBadgeKind(file.name);
        const tooBig = file.size > limitBytes;
        const binary = !isTextFile(file);
        const meta = [
          formatBytes(file.size),
          tooBig ? t("over {0} limit", limitLabel) : null,
          binary ? t("non-text · skipped on import") : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <div className="drop-file-row" key={`${file.name}-${file.size}-${index}`}>
            <span className={cx("file-badge", badge.className)}>{badge.label}</span>
            <div className="drop-file-copy">
              <strong title={file.name}>{file.name}</strong>
              <span className={cx("drop-file-meta", (tooBig || binary) && "drop-file-warn")}>{meta}</span>
            </div>
          </div>
        );
      })}
    </div>
  );

  const cardContent = preview ? (
    <>
      <div className="drop-preview-head">
        <div>
          <h2>{t("Preview ·")} {preview.name}</h2>
          <p>{t("Read-only preview of the dropped file. Nothing has been added to GitMemo.")}</p>
        </div>
        <IconButton
          label={t("Close")}
          id="drop-cancel-btn"
          disabled={busy !== null}
          onClick={handleClose}
        >
          <XIcon className="ico" />
        </IconButton>
      </div>
      <div className="drop-preview-body">
        {isMarkdownFile(preview.name) ? (
          <Markdown className="preview-pane drop-preview-markdown" content={preview.content} />
        ) : (
          <pre className="drop-preview-pre">{preview.content}</pre>
        )}
      </div>
      <div className="drop-preview-foot">
        <Button variant="soft" size="sm" disabled={busy !== null} onClick={() => setPreview(null)}>
          {t("Back to options")}
        </Button>
        <Button
          variant="forest"
          size="sm"
          leadingIcon={<ImportIcon className="ico" />}
          loading={busy === "import"}
          disabled={busy !== null}
          onClick={() => void handleImport()}
        >
          {t("Import to GitMemo")}
        </Button>
      </div>
    </>
  ) : (
    <>
      <div className="drop-head">
        <div>
          <h2>{t("Handle dropped files")}</h2>
          <p>
            {t("Choose whether to preview the original file or import it into GitMemo-managed storage as notes.")}
          </p>
        </div>
        <IconButton
          label={t("Close")}
          id="drop-cancel-btn"
          disabled={busy !== null}
          onClick={handleClose}
        >
          <XIcon className="ico" />
        </IconButton>
      </div>
      {filesList}
      <div className="drop-options">
        <button
          ref={openBtnRef}
          id="drop-open-btn"
          className="drop-option"
          type="button"
          disabled={!single || busy !== null}
          onClick={() => void handleOpenFile()}
        >
          <strong>
            <FilesIcon className="ico" />
            {t("Open file")}
          </strong>
          <span>
            {busy === "open"
              ? t("Reading file…")
              : single
                ? t("Preview the file here without importing it. Read-only preview supports text and Markdown files.")
                : t("Open works one file at a time. Preview is read-only and supports text and Markdown files.")}
          </span>
        </button>
        <button
          ref={importBtnRef}
          id="drop-import-btn"
          className="drop-option"
          type="button"
          disabled={busy !== null}
          onClick={() => void handleImport()}
        >
          <strong>
            <ImportIcon className="ico" />
            {t("Import to GitMemo")}
          </strong>
          <span>
            {busy === "import"
              ? t("Importing…")
              : t("Copy text/Markdown files into GitMemo as manual notes in Notes. Supports multiple files (up to {0}); binary and oversized files are skipped.", MAX_IMPORT_FILES)}
          </span>
        </button>
      </div>
      <div className="drop-note">
        {t("Single imported files are limited to")} {limitLabel}{t("; larger files are rejected. Open previews one text/Markdown file in place; Import creates manual notes from text/Markdown files and skips binary files.")}
      </div>
    </>
  );

  return createPortal(
    <div
      id="drop-overlay"
      className="drop-overlay gm-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        className={cx("drop-card", preview && "drop-card--preview")}
        role="dialog"
        aria-modal="true"
        aria-label={preview ? t("Preview {0}", preview.name) : t("Handle dropped files")}
        tabIndex={-1}
      >
        {cardContent}
      </div>
    </div>,
    document.body,
  );
}
