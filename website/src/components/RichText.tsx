interface RichTextProps {
  text: string
}

/** Renders `backtick` segments as inline code chips without a markdown parser. */
export default function RichText({ text }: RichTextProps) {
  const parts = text.split('`')
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <code key={index} className="inline-code">
            {part}
          </code>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  )
}
