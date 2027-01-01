import { Check } from 'lucide-react'
import RichText from '../components/RichText'
import { useI18n } from '../i18n/useI18n'

export default function Compare() {
  const { t } = useI18n()

  const rows = ['arch', 'ui', 'setup', 'desktop', 'data', 'mobile']
  const same = [
    t('compare.same.c1'),
    t('compare.same.c2'),
    t('compare.same.c3'),
    t('compare.same.c4'),
    t('compare.same.c5'),
  ]
  const statuses = ['s1', 's2', 's3']

  return (
    <section className="section section--cream" id="compare">
      <div className="wrap">
        <div className="section-head section-head--center">
          <p className="eyebrow">{t('compare.eyebrow')}</p>
          <h2 className="section-title">{t('compare.title')}</h2>
          <p className="section-lede">{t('compare.lede')}</p>
        </div>

        <div className="compare-board">
          <div className="compare-head" aria-hidden="true">
            <div className="compare-cell">{t('compare.col.area')}</div>
            <div className="compare-cell compare-cell--old">{t('compare.old')}</div>
            <div className="compare-cell compare-cell--new">{t('compare.new')}</div>
          </div>

          {rows.map((key) => (
            <div key={key} className="compare-row">
              <div className="compare-cell compare-cell--area">
                <span className="compare-dim">{t(`compare.${key}.label`)}</span>
              </div>
              <div className="compare-cell compare-cell--old">
                <span className="compare-tag compare-tag--old">1.0</span>
                <RichText text={t(`compare.${key}.old`)} />
              </div>
              <div className="compare-cell compare-cell--new">
                <span className="compare-tag compare-tag--new">2.0</span>
                <RichText text={t(`compare.${key}.new`)} />
              </div>
            </div>
          ))}
        </div>

        <div className="compare-same">
          <h3 className="compare-same__title">{t('compare.same.title')}</h3>
          {same.map((item) => (
            <span key={item} className="same-chip">
              <Check size={13} strokeWidth={2.6} aria-hidden="true" />
              {item}
            </span>
          ))}
        </div>

        <div className="status-panel">
          <div>
            <p className="eyebrow eyebrow--light">{t('compare.status.eyebrow')}</p>
            <h3 className="status-title">{t('compare.status.title')}</h3>
            <p className="status-body">{t('compare.status.body')}</p>
          </div>
          <div>
            <div className="status-list">
              {statuses.map((status) => (
                <div key={status} className="status-row">
                  <span className="status-row__label">
                    <i aria-hidden="true" />
                    {t(`compare.status.${status}.label`)}
                  </span>
                  <span className="status-row__value">{t(`compare.status.${status}.value`)}</span>
                </div>
              ))}
            </div>
            <p className="status-note">{t('compare.status.note')}</p>
          </div>
        </div>
      </div>
    </section>
  )
}
