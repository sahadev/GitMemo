import Brand from '../components/Brand'
import GitHubIcon from '../components/GitHubIcon'
import { useI18n } from '../i18n/useI18n'

export default function Footer() {
  const { t } = useI18n()

  const productLinks = [
    { href: '#whats-new', label: t('footer.product.whatsNew') },
    { href: '#compare', label: t('footer.product.compare') },
    { href: '#features', label: t('footer.product.features') },
    { href: '#downloads', label: t('footer.product.downloads') },
  ]

  const resourceLinks = [
    { href: 'https://github.com/sahadev/GitMemo', label: t('footer.links.github'), external: true },
    { href: 'https://github.com/sahadev/GitMemo/releases', label: t('footer.links.releases'), external: true },
    { href: '/readme/', label: t('footer.links.readme') },
    { href: '/llms.txt', label: t('footer.links.llms') },
    { href: '/docs/overview.md', label: t('footer.links.docs') },
    {
      href: 'https://github.com/sahadev/GitMemo/issues/new?labels=feedback&title=Feedback%3A+',
      label: t('footer.links.feedback'),
      external: true,
    },
  ]

  return (
    <footer className="footer">
      <div className="wrap">
        <div className="footer__top">
          <div className="footer__brand">
            <Brand />
            <p className="footer__tagline">{t('footer.tagline')}</p>
          </div>

          <div>
            <h3 className="footer__col-title">{t('footer.col.product')}</h3>
            <div className="footer__links">
              {productLinks.map((link) => (
                <a key={link.href} href={link.href} className="footer__link">
                  {link.label}
                </a>
              ))}
            </div>
          </div>

          <div>
            <h3 className="footer__col-title">{t('footer.col.resources')}</h3>
            <div className="footer__links">
              {resourceLinks.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="footer__link"
                  {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                >
                  {link.label}
                </a>
              ))}
            </div>
          </div>

          <div className="footer__qr-col">
            <div>
              <h3 className="footer__col-title">{t('footer.col.community')}</h3>
              <p className="footer__community-copy">{t('footer.community.desc')}</p>
            </div>
            <div className="qr-card">
              <img
                src="/gitmemo-group.png"
                alt={t('footer.community.alt')}
                width={891}
                height={1082}
                loading="lazy"
              />
              <span>{t('footer.community.caption')}</span>
            </div>
          </div>
        </div>

        <div className="footer__bottom">
          <span>{t('footer.rights')} · {t('footer.mit')}</span>
          <div className="footer__meta-links">
            <a href="mailto:sahadev@foxmail.com">{t('footer.contact')}</a>
            <a
              href="https://github.com/sahadev/GitMemo"
              target="_blank"
              rel="noopener noreferrer"
            >
              <GitHubIcon size={13} />
              GitHub
            </a>
            <span>{t('footer.built')}</span>
          </div>
        </div>
      </div>
    </footer>
  )
}
