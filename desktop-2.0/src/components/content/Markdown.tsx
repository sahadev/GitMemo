import ReactMarkdown from "react-markdown";
import "./Markdown.css";

export interface MarkdownProps {
  content: string;
  className?: string;
}

/** Shared safe Markdown renderer used by read views, editor previews and detail modals. */
export default function Markdown({ content, className = "preview-pane" }: MarkdownProps) {
  return (
    <div className={className}>
      <ReactMarkdown>{content}</ReactMarkdown>
    </div>
  );
}
