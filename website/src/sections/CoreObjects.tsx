import { Clipboard, FileDown, FileText, ListChecks, MessageSquare, Settings2 } from 'lucide-react'
import { useI18n } from '../i18n/useI18n'

export default function CoreObjects() {
  const { t } = useI18n()

  const objects = [
    {
      key: 'notes',
      icon: FileText,
      tone: 'tone-sage',
    },
    {
      key: 'conversations',
      icon: MessageSquare,
      tone: 'tone-conv',
    },
    {
      key: 'clips',
      icon: Clipboard,
      tone: 'tone-clip',
    },
    {
      key: 'plans',
      icon: ListChecks,
      tone: 'tone-gold',
    },
    {
      key: 'imports',
      icon: FileDown,
      tone: 'tone-import',
    },
    {
      key: 'configs',
      icon: Settings2,
      tone: 'tone-config',
    },
  ]

  const stats = [
    { value: t('core.stats.clipsValue'), label: t('core.stats.clipsLabel') },
    { value: t('core.stats.shotsValue'), label: t('core.stats.shotsLabel') },
    { value: t('core.stats.notesValue'), label: t('core.stats.notesLabel') },
    { value: t('core.stats.chatsValue'), label: t('core.stats.chatsLabel') },
  ]

  return (
    <section className="section section--cream" id="whats-new">
      <div className="wrap">
        <div className="section-head">
          <p className="eyebrow">{t('core.eyebrow')}</p>
          <h2 className="section-title">{t('core.title')}</h2>
          <p className="section-lede">{t('core.lede')}</p>
        </div>

        <div className="objects">
          {objects.map(({ key, icon: Icon, tone }) => (
            <article key={key} className="object-card">
              <span className={`object-card__icon ${tone}`}>
                <Icon aria-hidden="true" />
              </span>
              <h3 className="object-card__title">{t(`core.${key}.title`)}</h3>
              <p className="object-card__desc">{t(`core.${key}.desc`)}</p>
              <code className="object-card__path">{t(`core.${key}.path`)}</code>
            </article>
          ))}
        </div>

        <div className="stats-band">
          <div className="stats-band__intro">
            <p className="eyebrow eyebrow--light">{t('core.stats.eyebrow')}</p>
            <strong>{t('core.stats.title')}</strong>
            <small>{t('core.stats.note')}</small>
          </div>
          <div className="stats-band__items">
            {stats.map((stat) => (
              <div key={stat.label} className="stat">
                <span className="stat__value">{stat.value}</span>
                <span className="stat__label">{stat.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
