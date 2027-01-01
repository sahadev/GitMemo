import { ArrowLeft } from 'lucide-react'
import readmeEn from '../../../README.md?raw'
import readmeZh from '../../../README_CN.md?raw'
import Brand from '../components/Brand'
import GitHubIcon from '../components/GitHubIcon'
import { useI18n } from '../i18n/useI18n'
import ReadmeMarkdown from './ReadmeMarkdown'

const repoBaseUrl = 'https://github.com/sahadev/GitMemo/blob/main/'

function resolveReadmeLink(href: string | undefined) {
  if (!href) return href
  if (/^(https?:|mailto:|#)/.test(href)) return href
  if (href === 'README.md') return '/docs/readme-en.md'
  if (href === 'README_CN.md') return '/docs/readme-zh.md'
  if (href.startsWith('/')) return href
  return `${repoBaseUrl}${href}`
}

function resolveReadmeImage(src: string | undefined) {
  if (!src) return src
  if (/^(https?:|data:|blob:)/.test(src)) return src
  if (src.startsWith('/')) return src
  if (src.startsWith('docs/assets/')) return `/${src}`
  return `${repoBaseUrl}${src}`
}

export default function ReadmePage() {
  const { lang, t } = useI18n()
  const content = lang === 'zh' ? readmeZh : readmeEn

  return (
    <main className="readme-shell">
      <nav className="readme-nav">
        <div className="readme-nav__inner">
          <Brand />
          <div className="readme-nav__links">
            <a href="/" className="btn btn--soft btn--sm">
              <ArrowLeft size={14} aria-hidden="true" />
              {t('readme.home')}
            </a>
            <a href="/llms.txt" className="btn btn--soft btn--sm">
              {t('readme.llms')}
            </a>
            <a href="/docs/overview.md" className="btn btn--soft btn--sm">
              {t('readme.docs')}
            </a>
            <a
              href="https://github.com/sahadev/GitMemo#readme"
              className="btn btn--soft btn--sm"
              target="_blank"
              rel="noopener noreferrer"
            >
              <GitHubIcon size={14} />
              GitHub
            </a>
          </div>
        </div>
      </nav>

      <div className="readme-main">
        <header className="readme-head">
          <p className="eyebrow">{t('readme.eyebrow')}</p>
          <h1 className="readme-title">{t('readme.title')}</h1>
          <p className="readme-lede">{t('readme.lede')}</p>
        </header>

        <ReadmeMarkdown
          content={content}
          resolveImage={resolveReadmeImage}
          resolveLink={resolveReadmeLink}
        />
      </div>
    </main>
  )
}
