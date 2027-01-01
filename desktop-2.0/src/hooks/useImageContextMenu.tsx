import { useCallback, useState, type MouseEvent } from "react";
import ImageContextMenu, { type ImageActionTarget } from "../components/content/ImageContextMenu";
import { useDataStore } from "../stores";
import { useToast } from "./useToast";
import { t } from "../i18n";

function errorMessage(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  return String(cause);
}

function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** Shared image context menu state/actions for Markdown images, clip cards and previews. */
export function useImageContextMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; target: ImageActionTarget } | null>(null);
  const saveImageToLocal = useDataStore((state) => state.saveImageToLocal);
  const copyImageToClipboard = useDataStore((state) => state.copyImageToClipboard);
  const revealPath = useDataStore((state) => state.revealPath);
  const revealContent = useDataStore((state) => state.revealContent);
  const { showToast } = useToast();

  const openMenu = useCallback((event: MouseEvent, target: ImageActionTarget) => {
    if (!target.dataUrl && !target.filePath) return;
    event.preventDefault();
    event.stopPropagation();
    const width = 190;
    const height = target.filePath ? 128 : 96;
    setMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8)),
      target,
    });
  }, []);

  const closeMenu = useCallback(() => setMenu(null), []);

  const handleCopy = useCallback(
    async (target: ImageActionTarget) => {
      try {
        await copyImageToClipboard({ dataUrl: target.dataUrl, filePath: target.filePath });
        showToast(t("Image copied to clipboard"), { tone: "success" });
      } catch (cause) {
        showToast(t("Could not copy image: {0}", errorMessage(cause)), { tone: "error" });
      }
    },
    [copyImageToClipboard, showToast],
  );

  const handleSave = useCallback(
    async (target: ImageActionTarget) => {
      try {
        const fileName = target.fileName?.trim() || (target.filePath ? basename(target.filePath) : null);
        const result = await saveImageToLocal({
          dataUrl: target.dataUrl,
          filePath: target.filePath,
          fileName,
        });
        showToast(t("Image saved to {0}", result.path), { tone: "success", duration: 4000 });
      } catch (cause) {
        showToast(t("Could not save image: {0}", errorMessage(cause)), { tone: "error" });
      }
    },
    [saveImageToLocal, showToast],
  );

  const handleReveal = useCallback(
    async (target: ImageActionTarget) => {
      const filePath = target.filePath?.trim();
      if (!filePath) return;
      try {
        if (/^([a-zA-Z]:[\\/]|\/)/.test(filePath)) {
          await revealPath(filePath);
        } else {
          await revealContent(filePath);
        }
      } catch (cause) {
        showToast(t("Could not reveal image: {0}", errorMessage(cause)), { tone: "error" });
      }
    },
    [revealContent, revealPath, showToast],
  );

  const menuElement = menu ? (
    <ImageContextMenu
      x={menu.x}
      y={menu.y}
      target={menu.target}
      onCopy={() => void handleCopy(menu.target)}
      onSave={() => void handleSave(menu.target)}
      onReveal={() => void handleReveal(menu.target)}
      onClose={closeMenu}
    />
  ) : null;

  return { openMenu, closeMenu, menuElement };
}
