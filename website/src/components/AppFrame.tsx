import type { ReactNode } from 'react'

interface AppFrameProps {
  title: string
  meta?: string
  className?: string
  children: ReactNode
}

export default function AppFrame({ title, meta, className, children }: AppFrameProps) {
  return (
    <div className={`app-frame${className ? ` ${className}` : ''}`}>
      <div className="app-frame__bar">
        <span className="app-dot app-dot--coral" />
        <span className="app-dot app-dot--gold" />
        <span className="app-dot app-dot--sage" />
        <span className="app-frame__title">{title}</span>
        {meta ? <span className="app-frame__meta">{meta}</span> : null}
      </div>
      {children}
    </div>
  )
}
