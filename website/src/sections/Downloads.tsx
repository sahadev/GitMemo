import { ArrowRight, Monitor, Package, Terminal } from 'lucide-react'
import { useI18n } from '../i18n/useI18n'

export default function Downloads() {
  const { t } = useI18n()

  const docs = [
    { href: '/readme/', title: t('downloads.docs.readme'), path: '/readme/' },
    { href: '/llms.txt', title: t('downloads.docs.llms'), path: '/llms.txt' },
    { href: '/docs/overview.md', title: t('downloads.docs.overview'), path: '/docs/overview.md' },
    { href: '/docs/install.md', title: t('downloads.docs.install'), path: '/docs/install.md' },
    { href: '/docs/downloads.md', title: t('downloads.docs.downloads'), path: '/docs/downloads.md' },
    { href: '/docs/sync.md', title: t('downloads.docs.sync'), path: '/docs/sync.md' },
    { href: '/docs/mcp.md', title: t('downloads.docs.mcp'), path: '/docs/mcp.md' },
    { href: '/docs/android.md', title: t('downloads.docs.android'), path: '/docs/android.md' },
  ]

  return (
    <section className="section section--paper section--bordered" id="downloads">
      <div className="wrap">
        <div className="section-head section-head--center">
          <p className="eyebrow">{t('downloads.eyebrow')}</p>
          <h2 className="section-title">{t('downloads.title')}</h2>
          <p className="section-lede">{t('downloads.lede')}</p>
        </div>

        <div className="download-grid">
          <article className="dl-card dl-card--primary">
            <div className="dl-card__top">
              <span className="dl-card__icon">
                <Monitor aria-hidden="true" />
              </span>
              <span className="dl-card__tag">{t('downloads.desktop.tag')}</span>
            </div>
            <h3 className="dl-card__title">{t('downloads.desktop.title')}</h3>
            <p className="dl-card__desc">{t('downloads.desktop.desc')}</p>
            <a
              href="https://github.com/sahadev/GitMemo/releases/latest"
              className="dl-card__action"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('downloads.desktop.action')}
              <ArrowRight size={15} aria-hidden="true" />
            </a>
            <p className="dl-card__note">{t('downloads.desktop.note')}</p>
          </article>

          <article className="dl-card">
            <div className="dl-card__top">
              <span className="dl-card__icon">
                <Terminal aria-hidden="true" />
              </span>
              <span className="dl-card__tag">{t('downloads.cli.tag')}</span>
            </div>
            <h3 className="dl-card__title">{t('downloads.cli.title')}</h3>
            <p className="dl-card__desc">{t('downloads.cli.desc')}</p>
            <a href="/docs/install.md" className="dl-card__action">
              {t('downloads.cli.action')}
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          </article>

          <article className="dl-card">
            <div className="dl-card__top">
              <span className="dl-card__icon">
                <Package aria-hidden="true" />
              </span>
              <span className="dl-card__tag">{t('downloads.source.tag')}</span>
            </div>
            <h3 className="dl-card__title">{t('downloads.source.title')}</h3>
            <p className="dl-card__desc">{t('downloads.source.desc')}</p>
            <a
              href="https://github.com/sahadev/GitMemo"
              className="dl-card__action"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('downloads.source.action')}
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          </article>
        </div>

        <div className="install-panel">
          <div className="install-panel__head">
            <p className="install-panel__label">{t('downloads.install.label')}</p>
            <p className="install-panel__note">{t('downloads.install.note')}</p>
          </div>
          <pre className="install-code">
            <code>bash &lt;(curl -fsSL https://github.com/sahadev/GitMemo/raw/main/scripts/install.sh)</code>
          </pre>
        </div>

        <div className="docs-block">
          <h3 className="docs-title">{t('downloads.docs.title')}</h3>
          <div className="docs-links">
            {docs.map((doc) => (
              <a key={doc.href} href={doc.href} className="doc-link">
                {doc.title}
                <code>{doc.path}</code>
              </a>
            ))}
          </div>
        </div>

        <p className="legacy-note">
          {t('downloads.legacy')}{' '}
          <a href="/docs/downloads.md">{t('downloads.legacyLink')}</a>
        </p>
      </div>
    </section>
  )
}
