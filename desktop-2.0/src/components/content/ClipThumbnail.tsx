import { useEffect, useState } from "react";
import { useClipImagePreview, useImageContextMenu } from "../../hooks";
import { cx } from "../ui";
import { t } from "../../i18n";

interface ClipThumbnailProps {
  imagePath?: string;
  fileName?: string;
  className?: string;
}

/**
 * Real screenshot preview when available; falls back to the sketched mock
 * placeholder while loading, off-screen, or when the image cannot be read.
 * Images are only loaded once the thumbnail approaches the viewport so large
 * lists (e.g. the Image Cleanup overlay) never read thousands of files at once.
 */
export default function ClipThumbnail({ imagePath, fileName, className }: ClipThumbnailProps) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!imagePath) {
      setVisible(true);
      return;
    }
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    if (visible || !node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, imagePath, visible]);

  const preview = useClipImagePreview(imagePath, visible);
  const { openMenu, menuElement } = useImageContextMenu();

  if (preview.src) {
    return (
      <>
        <img
          ref={(element) => setNode(element)}
          className={cx("clip-thumb-img", className)}
          src={preview.src}
          alt={fileName ? t("Screenshot {0}", fileName) : t("Clipboard screenshot")}
          draggable={false}
          onContextMenu={(event) =>
            openMenu(event, {
              dataUrl: preview.src,
              filePath: imagePath,
              fileName: fileName ?? imagePath?.split("/").pop(),
            })
          }
        />
        {menuElement}
      </>
    );
  }

  return (
    <span
      ref={(element) => setNode(element)}
      className={cx("shot-mock", className)}
    >
      <span className="shot-bar" />
      <span className="shot-line w85" />
      <span className="shot-line w70" />
      <span className="shot-line w55" />
      <span className="shot-chip" />
      {fileName ? <span className="clips-shot-name">{fileName}</span> : null}
    </span>
  );
}
