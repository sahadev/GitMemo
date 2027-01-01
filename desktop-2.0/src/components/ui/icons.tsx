import { useId, type SVGProps } from "react";
import { TRINKET_DEFS, TRINKET_PAINTS } from "./trinkets";
import "./trinkets.css";

export type IconProps = SVGProps<SVGSVGElement>;

/** Shared gradient / material definitions used by the Trinket icon paintings. */
export function IconDefs() {
  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      focusable="false"
      style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}
    >
      <defs dangerouslySetInnerHTML={{ __html: TRINKET_DEFS }} />
    </svg>
  );
}

function TrinketIcon({ paintKey, className, ...props }: IconProps & { paintKey: string }) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const paint = (TRINKET_PAINTS[paintKey] ?? "").replaceAll("__u__", `trinket-${reactId}`);
  return (
    <svg
      viewBox="0 0 96 96"
      width={20}
      height={20}
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
      className={["trinket-art", `icon-root-${paintKey}`, className].filter(Boolean).join(" ")}
    >
      <g className={`icon-${paintKey}`} dangerouslySetInnerHTML={{ __html: paint }} />
    </svg>
  );
}

export function LockIcon(props: IconProps) {
  return <TrinketIcon paintKey="lock" {...props} />;
}

export function CopyIcon(props: IconProps) {
  return <TrinketIcon paintKey="copy" {...props} />;
}

export function CheckIcon(props: IconProps) {
  return <TrinketIcon paintKey="check" {...props} />;
}

export function ExternalIcon(props: IconProps) {
  return <TrinketIcon paintKey="external" {...props} />;
}

export function ArrowRightIcon(props: IconProps) {
  return <TrinketIcon paintKey="arrow-right" {...props} />;
}

export function ArrowIcon(props: IconProps) {
  return <TrinketIcon paintKey="arrow-right" {...props} />;
}

export function BackIcon(props: IconProps) {
  return <TrinketIcon paintKey="back" {...props} />;
}

export function XIcon(props: IconProps) {
  return <TrinketIcon paintKey="x" {...props} />;
}

export function ChevronDownIcon(props: IconProps) {
  return <TrinketIcon paintKey="chevron-down" {...props} />;
}

export function ChevronLeftIcon(props: IconProps) {
  return <TrinketIcon paintKey="chevron-left" {...props} />;
}

export function ChevronRightIcon(props: IconProps) {
  return <TrinketIcon paintKey="chevron-right" {...props} />;
}

export function SearchIcon(props: IconProps) {
  return <TrinketIcon paintKey="search" {...props} />;
}

export function PlusIcon(props: IconProps) {
  return <TrinketIcon paintKey="plus" {...props} />;
}

export function EditIcon(props: IconProps) {
  return <TrinketIcon paintKey="edit" {...props} />;
}

export function TrashIcon(props: IconProps) {
  return <TrinketIcon paintKey="trash" {...props} />;
}

export function RefreshIcon(props: IconProps) {
  return <TrinketIcon paintKey="refresh" {...props} />;
}

export function StarIcon(props: IconProps) {
  return <TrinketIcon paintKey="star" {...props} />;
}

export function FolderIcon(props: IconProps) {
  return <TrinketIcon paintKey="folder" {...props} />;
}

export function FilesIcon(props: IconProps) {
  return <TrinketIcon paintKey="folder" {...props} />;
}

export function MoreIcon(props: IconProps) {
  return <TrinketIcon paintKey="more" {...props} />;
}

export function SplitIcon(props: IconProps) {
  return <TrinketIcon paintKey="split" {...props} />;
}

export function SaveIcon(props: IconProps) {
  return <TrinketIcon paintKey="save" {...props} />;
}

export function EyeIcon(props: IconProps) {
  return <TrinketIcon paintKey="eye" {...props} />;
}

export function ExpandIcon(props: IconProps) {
  return <TrinketIcon paintKey="expand" {...props} />;
}

export function NoteIcon(props: IconProps) {
  return <TrinketIcon paintKey="note" {...props} />;
}

export function HomeIcon(props: IconProps) {
  return <TrinketIcon paintKey="home" {...props} />;
}

export function ChatIcon(props: IconProps) {
  return <TrinketIcon paintKey="chat" {...props} />;
}

export function ClipIcon(props: IconProps) {
  return <TrinketIcon paintKey="clip" {...props} />;
}

export function ImportIcon(props: IconProps) {
  return <TrinketIcon paintKey="import" {...props} />;
}

export function ConfigIcon(props: IconProps) {
  return <TrinketIcon paintKey="config" {...props} />;
}

export function VaultIcon(props: IconProps) {
  return <TrinketIcon paintKey="vault" {...props} />;
}

export function SettingsIcon(props: IconProps) {
  return <TrinketIcon paintKey="settings" {...props} />;
}

export function ClockIcon(props: IconProps) {
  return <TrinketIcon paintKey="clock" {...props} />;
}

export function ExportIcon(props: IconProps) {
  return <TrinketIcon paintKey="export" {...props} />;
}

export function GitHubIcon(props: IconProps) {
  return <TrinketIcon paintKey="github" {...props} />;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={className ? `ui-spinner ${className}` : "ui-spinner"} aria-hidden="true" />;
}
