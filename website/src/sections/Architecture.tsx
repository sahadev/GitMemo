import { Monitor, Plug, Terminal } from 'lucide-react'
import RichText from '../components/RichText'
import { useI18n } from '../i18n/useI18n'

export default function Architecture() {
  const { t } = useI18n()

  const services = [1, 2, 3, 4, 5, 6, 7]
  const consumers = [
    { key: 'desktop', icon: Monitor },
    { key: 'cli', icon: Terminal },
    { key: 'mcp', icon: Plug },
  ]
  const steps = ['s1', 's2', 's3', 's4']
  const paths = [1, 2, 3, 4, 5, 6, 7]

  return (
    <section className="section section--forest" id="architecture">
      <div className="wrap">
        <div className="section-head">
          <p className="eyebrow eyebrow--light">{t('arch.eyebrow')}</p>
          <h2 className="section-title">{t('arch.title')}</h2>
          <p className="section-lede">
            <RichText text={t('arch.lede')} />
          </p>
        </div>

        <div className="core-card">
          <div className="core-card__tag">{t('arch.coreTag')}</div>
          <h3 className="core-card__title">{t('arch.coreTitle')}</h3>
          <p className="core-card__desc">{t('arch.coreDesc')}</p>
          <div className="service-chips">
            {services.map((index) => (
              <span
                key={index}
                className={`service-chip${index === 7 ? ' service-chip--coral' : ''}`}
              >
                {t(`arch.service${index}`)}
              </span>
            ))}
          </div>
        </div>

        <svg
          className="arch-connector"
          viewBox="0 0 100 58"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M50 0 V16 M50 16 H16.5 V58 M50 16 V58 M50 16 H83.5 V58" />
        </svg>

        <div className="arch-consumers">
          {consumers.map(({ key, icon: Icon }) => (
            <article key={key} className="consumer-card">
              <div className="consumer-card__head">
                <span className="consumer-card__icon">
                  <Icon aria-hidden="true" />
                </span>
                <h3 className="consumer-card__title">{t(`arch.${key}.title`)}</h3>
              </div>
              <p className="consumer-card__desc">{t(`arch.${key}.desc`)}</p>
              <code className="consumer-card__meta">{t(`arch.${key}.meta`)}</code>
            </article>
          ))}
        </div>

        <div className="arch-lower">
          <div>
            <p className="eyebrow">{t('arch.loop.eyebrow')}</p>
            <h3 className="arch-subtitle">{t('arch.loop.title')}</h3>
            <p className="arch-copy">{t('arch.loop.body')}</p>
            <div className="loop-steps">
              {steps.map((step, index) => (
                <div key={step} className="loop-step">
                  <span className="loop-step__num">{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <h4 className="loop-step__title">{t(`arch.loop.${step}.t`)}</h4>
                    <p className="loop-step__desc">{t(`arch.loop.${step}.d`)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="storage-panel">
            <p className="eyebrow">{t('arch.storage.eyebrow')}</p>
            <h3 className="arch-subtitle">{t('arch.storage.title')}</h3>
            <p className="arch-copy">{t('arch.storage.body')}</p>
            <div className="path-chips">
              {paths.map((index) => (
                <code key={index} className="path-chip">
                  {t(`arch.storage.p${index}`)}
                </code>
              ))}
            </div>
            <p className="storage-note">{t('arch.storage.note')}</p>
          </div>
        </div>
      </div>
    </section>
  )
}
