import { useEffect, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useLongPressImageSave } from "../../../hooks/useLongPressImageSave";
import { cacheLocalImageDataUrl, getCachedLocalImageDataUrl } from "../../../utils/localImages";
import { cx } from "../../base/classNames";
import { ImageContextMenu } from "./ImageContextMenu";

interface LocalImagePreviewProps {
  relPath: string;
  alt?: string;
  className?: string;
  style?: CSSProperties;
  placeholderClassName?: string;
  placeholderStyle?: CSSProperties;
  selected?: boolean;
  /** Use a small disk-cached thumbnail for list rows. */
  thumbnail?: boolean;
}

export function LocalImagePreview({
  relPath,
  alt = "",
  className,
  style,
  placeholderClassName,
  placeholderStyle,
  selected = false,
  thumbnail = false,
}: LocalImagePreviewProps) {
  const cacheKey = thumbnail ? `thumb:${relPath}` : relPath;
  const [src, setSrc] = useState<string | null>(() => getCachedLocalImageDataUrl(relPath, cacheKey));
  const imageActions = useLongPressImageSave({
    src,
    filePath: relPath,
    fileName: relPath.split("/").pop() ?? null,
  });

  useEffect(() => {
    let cancelled = false;
    const cached = getCachedLocalImageDataUrl(relPath, cacheKey);
    if (cached) {
      setSrc(cached);
      return;
    }
    setSrc(null);
    const request = thumbnail
      ? invoke<string>("read_image_thumbnail", { filePath: relPath, maxEdge: 480 })
          .catch(() => invoke<string>("read_file_base64", { filePath: relPath }))
      : invoke<string>("read_file_base64", { filePath: relPath });
    request
      .then((b64) => {
        if (!cancelled) setSrc(cacheLocalImageDataUrl(relPath, b64, cacheKey));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [cacheKey, relPath, thumbnail]);

  if (!src) {
    return <div className={placeholderClassName} style={placeholderStyle} />;
  }

  return (
    <>
      <img
        src={src}
        alt={alt}
        {...imageActions.imgProps}
        className={cx(className)}
        data-selected={selected ? "true" : "false"}
        style={{ ...style, ...imageActions.imgProps.style }}
      />
      <ImageContextMenu menu={imageActions.menu} />
    </>
  );
}
