import type { PageId } from "../../hooks";

export interface ChipMeta {
  label: string;
  className: string;
}

export interface ItemLike {
  title?: string;
  path: string;
  type?: string;
  sourceType?: string;
  kind?: string;
  source?: string;
}

const BASE_RESCUE_TERMS = ["OAuth", "Clip", "Plan"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fallbackTitle(path: string): string {
  const name = path.split("/").filter(Boolean).pop() ?? path;
  return name.replace(/\.md$/i, "");
}

export function itemTitle(item: Pick<ItemLike, "title" | "path">): string {
  const title = item.title?.trim();
  return title || fallbackTitle(item.path) || "Untitled";
}

/** Mirror of the Search page chip mapping so quick overlays label results the same way. */
export function chipFor(item: Pick<ItemLike, "type" | "sourceType" | "kind" | "path">): ChipMeta {
  const raw = (item.type || item.sourceType || "").toLowerCase();
  const kind = (item.kind || "").toLowerCase();
  const path = item.path || "";
  if (raw === "plan" || kind === "plan" || path.startsWith("plans/") || path.startsWith("notes/plan/")) {
    return { label: "Plan", className: "chip-plan" };
  }
  if (raw === "conversation" || kind === "conversation" || path.startsWith("conversations/")) {
    return { label: "Conversation", className: "chip-conv" };
  }
  if (raw === "clip" || kind === "clip" || path.startsWith("clips/")) {
    return { label: "Clip", className: "chip-clip" };
  }
  if (
    raw === "import" ||
    kind === "import" ||
    path.startsWith("imports/") ||
    path.startsWith("notes/imports/") ||
    path.startsWith("notes/import/")
  ) {
    return { label: "Import", className: "chip-import" };
  }
  if (
    raw === "config" ||
    kind === "config" ||
    path.startsWith("claude-config/") ||
    path.startsWith("cursor-config/")
  ) {
    return { label: "Config", className: "chip-config" };
  }
  if (raw === "note" || path.startsWith("notes/")) {
    return { label: "Note", className: "chip-note" };
  }
  if (!raw) return { label: "Item", className: "chip-muted" };
  return { label: raw.charAt(0).toUpperCase() + raw.slice(1), className: "chip-muted" };
}

/** Which library page owns an item; used after opening it from a quick overlay. */
export function pageForItem(item: Pick<ItemLike, "type" | "sourceType" | "kind" | "path">): PageId {
  const raw = (item.type || item.sourceType || "").toLowerCase();
  const kind = (item.kind || "").toLowerCase();
  const path = item.path || "";
  if (raw === "conversation" || kind === "conversation" || path.startsWith("conversations/")) {
    return "conversations";
  }
  if (raw === "clip" || kind === "clip" || path.startsWith("clips/")) {
    return "clips";
  }
  if (
    raw === "import" ||
    kind === "import" ||
    path.startsWith("imports/") ||
    path.startsWith("notes/imports/") ||
    path.startsWith("notes/import/")
  ) {
    return "imports";
  }
  if (
    raw === "config" ||
    kind === "config" ||
    path.startsWith("claude-config/") ||
    path.startsWith("cursor-config/")
  ) {
    return "config";
  }
  if (
    raw === "plan" ||
    kind === "plan" ||
    path.startsWith("plans/") ||
    path.startsWith("notes/plan/") ||
    raw === "note" ||
    path.startsWith("notes/")
  ) {
    return "notes";
  }
  return "search";
}

export function formatDateLabel(value: string | undefined, timestamp: number | undefined): string {
  const date =
    typeof timestamp === "number" && timestamp > 0
      ? new Date(timestamp)
      : value
        ? new Date(value)
        : null;
  if (!date || Number.isNaN(date.getTime())) return value ? value : "";
  const now = new Date();
  const startOfDay = (input: Date) => new Date(input.getFullYear(), input.getMonth(), input.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const hhmm = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  if (diffDays === 0) return `Today ${hhmm}`;
  if (diffDays === 1) return `Yesterday ${hhmm}`;
  const day = date.getDate();
  const month = MONTHS[date.getMonth()];
  if (date.getFullYear() === now.getFullYear()) {
    if (diffDays > 1 && diffDays < 7) return `${day} ${month} ${hhmm}`;
    return `${day} ${month}`;
  }
  return `${day} ${month} ${date.getFullYear()}`;
}

/** Same rescue-term cleanup the approved Search page uses for no-match states. */
export function buildRescueSuggestions(rawQuery: string): string[] {
  const raw = rawQuery.trim();
  if (!raw) return [];
  const cleaned = raw
    .replace(/["'“”‘’「」『』【】《》()（）\[\]{}<>，,。.、；;：:！!？?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter(Boolean);
  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  const rawLower = raw.toLowerCase();
  const candidates = [cleaned, longest, ...words.slice(0, 2), ...BASE_RESCUE_TERMS];
  const seen = new Set<string>();
  const suggestions: string[] = [];
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (key === rawLower || seen.has(key)) continue;
    seen.add(key);
    suggestions.push(value);
    if (suggestions.length === 4) break;
  }
  return suggestions;
}

export function errorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message) return cause.message;
  const text = String(cause);
  return text || "Unknown error";
}

/* ------------------------------- File helpers ------------------------------ */

const TEXT_EXTENSIONS = new Set([
  "md",
  "markdown",
  "txt",
  "text",
  "json",
  "csv",
  "tsv",
  "log",
  "yml",
  "yaml",
  "xml",
  "html",
  "htm",
  "css",
  "scss",
  "js",
  "jsx",
  "ts",
  "tsx",
  "py",
  "rs",
  "go",
  "java",
  "c",
  "cpp",
  "h",
  "hpp",
  "sh",
  "bash",
  "zsh",
  "sql",
  "toml",
  "ini",
  "cfg",
  "conf",
]);

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "heic", "tiff"]);
const DOC_EXTENSIONS = new Set(["doc", "docx", "rtf", "odt", "pages"]);

export function fileExtension(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const index = base.lastIndexOf(".");
  if (index <= 0 || index === base.length - 1) return "";
  return base.slice(index + 1).toLowerCase();
}

export function isTextFile(file: { name: string; type?: string }): boolean {
  const ext = fileExtension(file.name);
  if (TEXT_EXTENSIONS.has(ext)) return true;
  const mime = (file.type || "").toLowerCase();
  if (mime.startsWith("text/")) return true;
  return mime === "application/json" || mime === "application/xml" || mime === "application/javascript";
}

export function isMarkdownFile(name: string): boolean {
  const ext = fileExtension(name);
  return ext === "md" || ext === "markdown";
}

export function fileBadgeKind(name: string): { label: string; className: string } {
  const ext = fileExtension(name);
  const label = (ext || "FILE").toUpperCase().slice(0, 4);
  if (ext === "pdf") return { label, className: "pdf" };
  if (IMAGE_EXTENSIONS.has(ext)) return { label, className: "img" };
  if (DOC_EXTENSIONS.has(ext)) return { label, className: "doc" };
  if (TEXT_EXTENSIONS.has(ext)) return { label, className: "code" };
  return { label, className: "" };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatLimitLabel(limitKb: number): string {
  if (!Number.isFinite(limitKb) || limitKb <= 0) return "0 KB";
  if (limitKb >= 1024) {
    const mb = limitKb / 1024;
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  return `${Math.round(limitKb)} KB`;
}
