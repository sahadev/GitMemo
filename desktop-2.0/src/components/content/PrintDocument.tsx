import { createPortal } from "react-dom";
import Markdown from "./Markdown";

interface PrintDocumentProps {
  title: string;
  meta?: string;
  markdown?: string;
  pre?: string;
  filePath?: string;
  imageSrc?: string;
}

/** Hidden print-only document rendered to body; `@media print` shows only this. */
export default function PrintDocument({ title, meta, markdown, pre, filePath, imageSrc }: PrintDocumentProps) {
  return createPortal(
    <div className="sp-print-doc" aria-hidden="true">
      <h1>{title}</h1>
      {meta ? <div className="sp-print-meta">{meta}</div> : null}
      {imageSrc ? (
        <img src={imageSrc} alt={title} className="sp-print-image" />
      ) : markdown !== undefined ? (
        <Markdown className="sp-print-body" content={markdown} filePath={filePath} />
      ) : (
        <pre className="sp-print-body fav-print-pre">{pre ?? ""}</pre>
      )}
    </div>,
    document.body,
  );
}
