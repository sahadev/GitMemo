import { useI18n } from '../i18n/useI18n'

export default function DayWithGitMemo() {
  const { t } = useI18n()

  const items = [
    { key: 'i1', src: '/screenshots/2.0-clips.png', alt: t('day.alt1') },
    { key: 'i2', src: '/screenshots/2.0-search.png', alt: t('day.alt2') },
    { key: 'i3', src: '/screenshots/2.0-overview.png', alt: t('day.alt3') },
  ]

  return (
    <section className="section section--cream" id="day">
      <div className="wrap">
        <div className="section-head">
          <p className="eyebrow">{t('day.eyebrow')}</p>
          <h2 className="section-title">{t('day.title')}</h2>
          <p className="section-lede">{t('day.lede')}</p>
        </div>

        <div className="day-grid">
          {items.map(({ key, src, alt }) => (
            <article key={key} className="day-item">
              <div className="day-item__meta">
                <span className="day-time">{t(`day.${key}.time`)}</span>
                <span className="day-kicker">{t(`day.${key}.kicker`)}</span>
              </div>
              <h3 className="day-title">{t(`day.${key}.title`)}</h3>
              <p className="day-body">{t(`day.${key}.body`)}</p>
              <figure className="thumb">
                <img src={src} alt={alt} width={1440} height={813} loading="lazy" />
              </figure>
            </article>
          ))}
        </div>

        <p className="day-caption">{t('day.caption')}</p>
      </div>
    </section>
  )
}
