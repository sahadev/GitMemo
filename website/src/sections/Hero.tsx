import { ArrowRight, Download } from 'lucide-react'
import AppFrame from '../components/AppFrame'
import GitHubIcon from '../components/GitHubIcon'
import { useI18n } from '../i18n/useI18n'

export default function Hero() {
  const { t } = useI18n()

  const chips = [t('hero.chip1'), t('hero.chip2'), t('hero.chip3'), t('hero.chip4')]

  return (
    <section className="hero" id="top">
      <div className="wrap">
        <div className="hero__inner">
          <div className="hero__copy">
            <p className="eyebrow eyebrow--light">{t('hero.eyebrow')}</p>
            <h1 className="hero__title">
              <span>{t('hero.titleA')}</span>
              <span>
                {t('hero.titleB')} <em className="hero__accent">{t('hero.titleAccent')}</em>
              </span>
            </h1>
            <p className="hero__lede">{t('hero.subtitle')}</p>

            <div className="hero__ctas">
              <a href="#downloads" className="btn btn--primary">
                <Download size={16} aria-hidden="true" />
                {t('hero.ctaDownload')}
              </a>
              <a
                href="https://github.com/sahadev/GitMemo"
                className="btn btn--outline-light"
                target="_blank"
                rel="noopener noreferrer"
              >
                <GitHubIcon size={16} />
                {t('hero.ctaGithub')}
              </a>
              <a href="#compare" className="text-link text-link--light">
                {t('hero.ctaChanged')}
                <ArrowRight size={14} aria-hidden="true" />
              </a>
            </div>

            <div className="hero__chips">
              {chips.map((chip) => (
                <span key={chip} className="hero-chip">
                  {chip}
                </span>
              ))}
            </div>
          </div>

          <div className="hero__visual">
            <AppFrame
              title={t('hero.frameTitle')}
              meta={t('hero.frameMeta')}
              className="hero__frame"
            >
              <img
                src="/screenshots/2.0-overview.png"
                alt={t('hero.shotAlt')}
                width={1440}
                height={813}
                className="app-frame__img"
                fetchPriority="high"
              />
            </AppFrame>
            <p className="hero__caption">
              <i aria-hidden="true" />
              {t('hero.frameMeta')}
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
