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
        `${file.name} (${formatBytes(file.size)}) is not a text file. Preview here supports text/Markdown only; binary files need the desktop file picker.`,
        { tone: "error", duration: 5000 },
      );
      return;
    }
    if (file.size > limitBytes) {
      showToast(`${file.name} (${formatBytes(file.size)}) is over the ${limitLabel} limit and was not opened.`, {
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
      showToast(`Could not read ${file.name}: ${errorMessage(cause)}`, { tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  async function handleImport() {
    if (busy) return;
    if (files.length > MAX_IMPORT_FILES) {
      showToast(`Import supports up to ${MAX_IMPORT_FILES} files at a time. Nothing was imported.`, {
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
          skipped.push(`${file.name}: unsupported file type`);
          continue;
        }
        if (file.size > limitBytes) {
          skipped.push(`${file.name}: over ${limitLabel}`);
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
          skipped.push(`${file.name}: empty file`);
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
      const firstReason = skipped[0] ?? "nothing eligible";
      const more = skipped.length > 1 ? ` (+${skipped.length - 1} more)` : "";
      showToast(`No files imported · ${firstReason}${more}`, { tone: "error", duration: 6000 });
      return;
    }

    onClose();
    if (skipped.length === 0) {
      const message =
        imported.length === 1
          ? `Imported ${imported[0].name} → ${imported[0].path}`
          : `Imported ${imported.length} files to Notes`;
      showToast(message, {
        tone: "success",
        action: { label: "Open Notes", onClick: () => setPage("notes") },
      });
    } else {
      showToast(
        `Imported ${imported.length} of ${files.length} files · skipped ${skipped.length} (${skipped[0]})`,
        {
          duration: 6000,
          action: { label: "Open Notes", onClick: () => setPage("notes") },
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
          tooBig ? `over ${limitLabel} limit` : null,
          binary ? "non-text · skipped on import" : null,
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
          <h2>Preview · {preview.name}</h2>
          <p>Read-only preview of the dropped file. Nothing has been added to GitMemo.</p>
        </div>
        <IconButton
          label="Close"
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
          Back to options
        </Button>
        <Button
          variant="forest"
          size="sm"
          leadingIcon={<ImportIcon className="ico" />}
          loading={busy === "import"}
          disabled={busy !== null}
          onClick={() => void handleImport()}
        >
          Import to GitMemo
        </Button>
      </div>
    </>
  ) : (
    <>
      <div className="drop-head">
        <div>
          <h2>Handle dropped files</h2>
          <p>
            Choose whether to preview the original file or import it into GitMemo-managed storage as notes.
          </p>
        </div>
        <IconButton
          label="Close"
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
            Open file
          </strong>
          <span>
            {busy === "open"
              ? "Reading file…"
              : single
                ? "Preview the file here without importing it. Read-only preview supports text and Markdown files."
                : "Open works one file at a time. Preview is read-only and supports text and Markdown files."}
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
            Import to GitMemo
          </strong>
          <span>
            {busy === "import"
              ? "Importing…"
              : `Copy text/Markdown files into GitMemo as manual notes in Notes. Supports multiple files (up to ${MAX_IMPORT_FILES}); binary and oversized files are skipped.`}
          </span>
        </button>
      </div>
      <div className="drop-note">
        Single imported files are limited to {limitLabel}; larger files are rejected. Open previews one text/Markdown
        file in place; Import creates manual notes from text/Markdown files and skips binary files.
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
        aria-label={preview ? `Preview ${preview.name}` : "Handle dropped files"}
        tabIndex={-1}
      >
        {cardContent}
      </div>
    </div>,
    document.body,
  );
}
