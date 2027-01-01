import { Dialog } from "./ui";
import { Button } from "./ui";
import { LockIcon } from "./ui/icons";
import { t } from "../i18n";

interface ClipboardPrivacyDialogProps {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** First-time clipboard capture consent explaining local-only storage. */
export default function ClipboardPrivacyDialog({ open, onConfirm, onCancel }: ClipboardPrivacyDialogProps) {
  const points = [
    t("GitMemo only watches the clipboard while capture is enabled."),
    t("Nothing is uploaded: clips stay in your local library and Git repository."),
    t("Very short text and common keys or tokens are ignored or filtered."),
    t("You can pause capture at any time from the app or the tray."),
  ];
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      size="sm"
      title={t("Turn on clipboard capture?")}
      footer={
        <>
          <Button variant="soft" size="sm" onClick={onCancel}>
            {t("Cancel")}
          </Button>
          <Button variant="primary" size="sm" onClick={onConfirm}>
            {t("Enable capture")}
          </Button>
        </>
      }
    >
      <div className="clipboard-privacy">
        <div className="clipboard-privacy-head">
          <span className="clipboard-privacy-icon" aria-hidden="true">
            <LockIcon className="ico" />
          </span>
          <p>{t("Clipboard items are stored locally in plain Markdown inside your GitMemo library.")}</p>
        </div>
        <ul>
          {points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
