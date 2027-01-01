import { useMemo, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useClipImagePreview, useImageContextMenu, useRuntime } from "../../hooks";
import {
  resolveMarkdownImagePath,
  stripMarkdownFrontmatter,
} from "../../utils/markdown";
import "./Markdown.css";
import { t } from "../../i18n";

export interface MarkdownProps {
  content: string;
  className?: string;
  /** Relative path of the source document, used to resolve local images. */
  filePath?: string;
}

function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function headingText(children: ReactNode): string {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(headingText).join("");
  if (children && typeof children === "object" && "props" in children) {
    return headingText((children as { props?: { children?: ReactNode } }).props?.children);
  }
  return "";
}

function MarkdownImage({
  src,
  alt,
  title,
  filePath,
}: {
  src?: string;
  alt?: string;
  title?: string;
  filePath?: string;
}) {
  const resolved = src ? resolveMarkdownImagePath(filePath, src) : null;
  const preview = useClipImagePreview(resolved ?? undefined);
  const { openMenu, menuElement } = useImageContextMenu();
  if (!src) return null;
  if (!resolved) {
    return <img src={src} alt={alt || ""} title={title} loading="lazy" />;
  }
  if (!preview.src) {
    return (
      <span className="md-local-image-pending" role="img" aria-label={alt || t("Local image")}>
        {alt || t("Local image")}
      </span>
    );
  }
  return (
    <>
      <img
        src={preview.src}
        alt={alt || ""}
        title={title}
        onContextMenu={(event) =>
          openMenu(event, {
            dataUrl: preview.src,
            filePath: resolved,
            fileName: resolved?.split("/").pop() ?? undefined,
          })
        }
      />
      {menuElement}
    </>
  );
}

/** Shared safe Markdown renderer used by read views, editor previews and detail modals. */
export default function Markdown({ content, className = "preview-pane", filePath }: MarkdownProps) {
  const { openExternalUrl } = useRuntime();
  const body = useMemo(() => stripMarkdownFrontmatter(content), [content]);
  const heading = (level: 1 | 2 | 3 | 4) =>
    function Heading({ children }: { children?: ReactNode }) {
      const text = headingText(children);
      const id = slugifyHeading(text);
      const Tag = `h${level}` as const;
      return <Tag id={id || undefined}>{children}</Tag>;
    };
  const components = useMemo(
    () => ({
      h1: heading(1),
      h2: heading(2),
      h3: heading(3),
      h4: heading(4),
      a: ({ href, children, ...props }: { href?: string; children?: ReactNode }) => {
        const external = Boolean(href && /^https?:\/\//i.test(href));
        return (
          <a
            {...props}
            href={href}
            target={external ? "_blank" : undefined}
            rel={external ? "noreferrer noopener" : undefined}
            onClick={
              external
                ? (event) => {
                    event.preventDefault();
                    if (href) void openExternalUrl(href);
                  }
                : undefined
            }
          >
            {children}
          </a>
        );
      },
      img: ({ src, alt, title }: { src?: string; alt?: string; title?: string }) => (
        <MarkdownImage src={src} alt={alt} title={title} filePath={filePath} />
      ),
    }),
    [filePath, openExternalUrl],
  );
  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {body}
      </ReactMarkdown>
    </div>
  );
}
