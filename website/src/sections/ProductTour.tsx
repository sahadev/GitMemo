import {
  Check,
  FolderOpen,
  Images,
  Lock,
  MoonStar,
  PanelTop,
  RefreshCw,
  Rocket,
  Star,
} from 'lucide-react'
import AppFrame from '../components/AppFrame'
import { useI18n } from '../i18n/useI18n'

interface ShotProps {
  title: string
  meta: string
  caption: string
  alt: string
  src: string
  crop?: 'notes' | 'settings'
}

function Shot({ title, meta, caption, alt, src, crop }: ShotProps) {
  const img = (
    <img
      src={src}
      alt={alt}
      width={1440}
      height={813}
      className="app-frame__img"
      loading="lazy"
    />
  )
  return (
    <figure className="shot">
      <AppFrame title={title} meta={meta}>
        {crop ? <div className={`crop crop--${crop}`}>{img}</div> : img}
      </AppFrame>
      <figcaption className="shot__caption">{caption}</figcaption>
    </figure>
  )
}

interface CheckListProps {
  keys: string[]
  t: (key: string) => string
}

function CheckList({ keys, t }: CheckListProps) {
  return (
    <ul className="check-list">
      {keys.map((key) => (
        <li key={key} className="check-item">
          <Check size={15} strokeWidth={2.4} aria-hidden="true" />
          <span>{t(key)}</span>
        </li>
      ))}
    </ul>
  )
}

export default function ProductTour() {
  const { t } = useI18n()

  const moreItems = [
    { key: '1', icon: PanelTop },
    { key: '2', icon: Rocket },
    { key: '3', icon: Lock },
    { key: '4', icon: FolderOpen },
    { key: '5', icon: Star },
    { key: '6', icon: Images },
    { key: '7', icon: MoonStar },
    { key: '8', icon: RefreshCw },
  ]

  return (
    <section className="section section--paper section--bordered" id="features">
      <div className="wrap">
        <div className="section-head">
          <p className="eyebrow">{t('tour.eyebrow')}</p>
          <h2 className="section-title">{t('tour.title')}</h2>
          <p className="section-lede">{t('tour.lede')}</p>
        </div>

        <div className="tour-list">
          <div className="tour-row">
            <div className="tour-copy">
              <p className="eyebrow">{t('tour.search.eyebrow')}</p>
              <h3 className="tour-title">{t('tour.search.title')}</h3>
              <p className="tour-body">{t('tour.search.body')}</p>
              <CheckList
                t={t}
                keys={['tour.search.b1', 'tour.search.b2', 'tour.search.b3']}
              />
            </div>
            <div className="tour-visual">
              <Shot
                title="GitMemo 2.0 · Search"
                meta="⌘K"
                caption={t('tour.search.caption')}
                alt={t('tour.search.alt')}
                src="/screenshots/2.0-search.png"
              />
            </div>
          </div>

          <div className="tour-row tour-row--flip">
            <div className="tour-copy">
              <p className="eyebrow">{t('tour.notes.eyebrow')}</p>
              <h3 className="tour-title">{t('tour.notes.title')}</h3>
              <p className="tour-body">{t('tour.notes.body')}</p>
              <CheckList
                t={t}
                keys={['tour.notes.b1', 'tour.notes.b2', 'tour.notes.b3']}
              />
            </div>
            <div className="tour-visual">
              <Shot
                title="GitMemo 2.0 · Notes"
                meta="Plain Markdown"
                caption={t('tour.notes.caption')}
                alt={t('tour.notes.alt')}
                src="/screenshots/2.0-notes.png"
                crop="notes"
              />
            </div>
          </div>

          <div className="tour-row">
            <div className="tour-copy">
              <p className="eyebrow">{t('tour.clips.eyebrow')}</p>
              <h3 className="tour-title">{t('tour.clips.title')}</h3>
              <p className="tour-body">{t('tour.clips.body')}</p>
              <CheckList
                t={t}
                keys={['tour.clips.b1', 'tour.clips.b2', 'tour.clips.b3']}
              />
            </div>
            <div className="tour-visual">
              <Shot
                title="GitMemo 2.0 · Clips"
                meta="Clipboard capture"
                caption={t('tour.clips.caption')}
                alt={t('tour.clips.alt')}
                src="/screenshots/2.0-clips.png"
              />
            </div>
          </div>

          <div className="tour-setup">
            <div className="tour-copy tour-setup__copy">
              <p className="eyebrow">{t('tour.setup.eyebrow')}</p>
              <h3 className="tour-title">{t('tour.setup.title')}</h3>
              <p className="tour-body">{t('tour.setup.body')}</p>
              <CheckList
                t={t}
                keys={['tour.setup.b1', 'tour.setup.b2', 'tour.setup.b3']}
              />
            </div>
            <div className="shot-pair">
              <Shot
                title="GitMemo 2.0 · Onboarding"
                meta="Step 1 of 3"
                caption={t('tour.setup.cap1')}
                alt={t('tour.setup.alt1')}
                src="/screenshots/2.0-onboarding.png"
              />
              <Shot
                title="GitMemo 2.0 · Editor integrations"
                meta="Step 2 of 3"
                caption={t('tour.setup.cap2')}
                alt={t('tour.setup.alt2')}
                src="/screenshots/2.0-editor-integrations.png"
              />
            </div>
          </div>

          <div className="tour-row tour-row--flip">
            <div className="tour-copy">
              <p className="eyebrow">{t('tour.settings.eyebrow')}</p>
              <h3 className="tour-title">{t('tour.settings.title')}</h3>
              <p className="tour-body">{t('tour.settings.body')}</p>
              <CheckList
                t={t}
                keys={['tour.settings.b1', 'tour.settings.b2', 'tour.settings.b3']}
              />
            </div>
            <div className="tour-visual">
              <Shot
                title="GitMemo 2.0 · Settings"
                meta="General"
                caption={t('tour.settings.caption')}
                alt={t('tour.settings.alt')}
                src="/screenshots/2.0-settings.png"
                crop="settings"
              />
            </div>
          </div>
        </div>

        <div className="more-block">
          <h3 className="more-heading">{t('tour.more.title')}</h3>
          <div className="more-grid">
            {moreItems.map(({ key, icon: Icon }) => (
              <article key={key} className="more-card">
                <span className="more-card__icon">
                  <Icon aria-hidden="true" />
                </span>
                <h4 className="more-card__title">{t(`tour.more.${key}.title`)}</h4>
                <p className="more-card__desc">{t(`tour.more.${key}.desc`)}</p>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
