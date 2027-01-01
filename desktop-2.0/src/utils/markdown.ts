/** Strip leading YAML frontmatter (--- ... ---) from a Markdown document. */
export function stripMarkdownFrontmatter(content: string): string {
  if (!content.startsWith("---")) return content;
  const rest = content.slice(3);
  const match = rest.match(/\r?\n---\r?\n?/);
  if (!match || match.index === undefined) return content;
  const bodyStart = 3 + match.index + match[0].length;
  return content.slice(bodyStart).replace(/^\r?\n/, "");
}

/** Replace the markdown body while preserving any leading YAML frontmatter. */
export function replaceMarkdownBody(content: string, nextBody: string): string {
  if (!content.startsWith("---")) return nextBody;
  const rest = content.slice(3);
  const match = rest.match(/\r?\n---\r?\n?/);
  if (!match || match.index === undefined) return nextBody;
  const end = 3 + match.index + match[0].length;
  return `${content.slice(0, end)}${nextBody}`;
}

/** Resolve a Markdown image src relative to the containing document path. */
export function resolveMarkdownImagePath(filePath: string | undefined, src: string): string | null {
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (/^(https?:|data:|file:|blob:)/i.test(trimmed)) return null;
  let clean = trimmed.split(/[?#]/, 1)[0] ?? trimmed;
  try {
    clean = decodeURIComponent(clean);
  } catch {
    /* keep raw */
  }
  clean = clean.replace(/^\/+/, "").replace(/^\.\//, "");
  if (!filePath) return clean;
  if (/^(clips|imports|notes|conversations|plans|claude-config|cursor-config)\//.test(clean)) {
    return clean;
  }
  const dir = filePath.includes("/") ? filePath.slice(0, filePath.lastIndexOf("/")) : "";
  const parts = [...dir.split("/"), ...clean.split("/")];
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.join("/");
}
