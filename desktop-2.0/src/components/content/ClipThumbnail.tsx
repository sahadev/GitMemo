import { useClipImagePreview } from "../../hooks";
import { cx } from "../ui";

interface ClipThumbnailProps {
  imagePath?: string;
  fileName?: string;
  className?: string;
}

/**
 * Real screenshot preview when available; falls back to the sketched mock
 * placeholder while loading or when the image cannot be read.
 */
export default function ClipThumbnail({ imagePath, fileName, className }: ClipThumbnailProps) {
  const preview = useClipImagePreview(imagePath);

  if (preview.src) {
    return (
      <img
        className={cx("clip-thumb-img", className)}
        src={preview.src}
        alt={fileName ? `Screenshot ${fileName}` : "Clipboard screenshot"}
        draggable={false}
      />
    );
  }

  return (
    <span className={cx("shot-mock", className)}>
      <span className="shot-bar" />
      <span className="shot-line w85" />
      <span className="shot-line w70" />
      <span className="shot-line w55" />
      <span className="shot-chip" />
      {fileName ? <span className="clips-shot-name">{fileName}</span> : null}
    </span>
  );
}
