import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

interface ReadmeMarkdownProps {
  content: string
  resolveImage?: (src: string | undefined) => string | undefined
  resolveLink: (href: string | undefined) => string | undefined
}

export default function ReadmeMarkdown({ content, resolveImage, resolveLink }: ReadmeMarkdownProps) {
  return (
    <article className="readme-markdown readme-card">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children, ...props }) => (
            <a href={resolveLink(href)} {...props}>
              {children}
            </a>
          ),
          img: ({ alt, src, ...props }) => (
            <img alt={alt ?? ''} src={resolveImage?.(src) ?? src} {...props} loading="lazy" />
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </article>
  )
}
