import { BarChart3, Clipboard, GitCommit, Star, Camera, FileText, MessageSquare, Settings2, Target, Database } from 'lucide-react'
import FadeIn from '../components/FadeIn'
import { useI18n } from '../i18n/useI18n'

const monthlyCaptures = [
  { month: '2026-03', label: '03', count: 182 },
  { month: '2026-04', label: '04', count: 1922 },
  { month: '2026-05', label: '05', count: 1976 },
  { month: '2026-06', label: '06', count: 1694 },
  { month: '2026-07', label: '07', count: 2561 },
  { month: '2026-08', label: '08', count: 2076 },
  { month: '2026-09', label: '09', count: 1425 },
  { month: '2026-10', label: '10', count: 1080 },
  { month: '2026-11', label: '11', count: 1428 },
  { month: '2026-12', label: '12', count: 1320 },
]

const maxCaptures = Math.max(...monthlyCaptures.map((item) => item.count))

const stats = [
  { icon: Clipboard, value: '15,664', titleKey: 'realcase.stat.clips', unitKey: 'realcase.stat.clipsUnit' },
  { icon: Camera, value: '5,331', titleKey: 'realcase.stat.screenshots', unitKey: 'realcase.stat.screenshotsUnit' },
  { icon: Database, value: '1.2 GB', titleKey: 'realcase.stat.size', unitKey: 'realcase.stat.sizeUnit' },
  { icon: FileText, value: '957', titleKey: 'realcase.stat.notes', unitKey: 'realcase.stat.notesUnit' },
  { icon: MessageSquare, value: '772', titleKey: 'realcase.stat.conversations', unitKey: 'realcase.stat.conversationsUnit' },
  { icon: Target, value: '148', titleKey: 'realcase.stat.plans', unitKey: 'realcase.stat.plansUnit' },
  { icon: Star, value: '81', titleKey: 'realcase.stat.favorites', unitKey: 'realcase.stat.favoritesUnit' },
  { icon: Settings2, value: '1,007', titleKey: 'realcase.stat.configs', unitKey: 'realcase.stat.configsUnit' },
  { icon: GitCommit, value: '1,504', titleKey: 'realcase.stat.commits', unitKey: 'realcase.stat.commitsUnit' },
]

export default function RealCase() {
  const { t } = useI18n()

  return (
    <section id="real-case" className="border-t border-border px-6 py-24 scroll-mt-20">
      <div className="mx-auto max-w-6xl">
        <FadeIn>
          <div className="mx-auto max-w-3xl text-center">
            <p className="mb-4 text-sm font-semibold uppercase tracking-wider text-accent">
              {t('realcase.label')}
            </p>
            <h2 className="text-3xl font-bold leading-tight text-text sm:text-4xl">
              {t('realcase.title')}
            </h2>
            <p className="mt-5 text-base leading-8 text-text-secondary">
              {t('realcase.subtitle')}
            </p>
            <p className="mt-3 inline-flex items-center rounded-full border border-border bg-surface-2/50 px-3 py-1 font-mono text-xs text-text-secondary">
              {t('realcase.snapshot')}
            </p>
          </div>
        </FadeIn>

        <FadeIn delay={0.08}>
          <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-3">
            {stats.map((stat) => {
              const Icon = stat.icon
              return (
                <div key={stat.titleKey} className="rounded-lg border border-border bg-bg-card p-5">
                  <div className="flex items-center gap-2 text-accent">
                    <Icon size={15} />
                    <span className="text-xs font-medium text-text-secondary">{t(stat.titleKey)}</span>
                  </div>
                  <p className="mt-3 font-mono text-2xl font-bold text-text">{stat.value}</p>
                  <p className="mt-1 text-xs leading-5 text-text-secondary">{t(stat.unitKey)}</p>
                </div>
              )
            })}
          </div>
        </FadeIn>

        <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-[1.25fr_0.75fr]">
          <FadeIn delay={0.12}>
            <div className="h-full rounded-lg border border-border bg-bg-card p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="inline-flex items-center gap-2 text-base font-semibold text-text">
                  <BarChart3 size={16} className="text-accent" />
                  {t('realcase.chartTitle')}
                </h3>
                <span className="font-mono text-xs text-text-secondary">{t('realcase.chartRange')}</span>
              </div>

              <div className="mt-8 flex h-40 items-end gap-2 sm:gap-3" role="img" aria-label={t('realcase.chartTitle')}>
                {monthlyCaptures.map((item) => (
                  <div key={item.month} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
                    <div
                      className="w-full rounded-t bg-accent/75 transition-colors hover:bg-accent"
                      style={{ height: `${Math.max(4, Math.round((item.count / maxCaptures) * 100))}%` }}
                      title={`${item.month}: ${item.count.toLocaleString('en-US')}`}
                    />
                    <span className="font-mono text-[10px] text-text-secondary">{item.label}</span>
                  </div>
                ))}
              </div>
              <p className="mt-5 text-xs text-text-secondary">{t('realcase.chartTotal')}</p>
            </div>
          </FadeIn>

          <FadeIn delay={0.16}>
            <div className="flex h-full flex-col rounded-lg border border-border bg-bg-card p-6">
              <h3 className="text-base font-semibold text-text">{t('realcase.insightTitle')}</h3>
              <p className="mt-4 flex-1 text-sm leading-7 text-text-secondary">{t('realcase.insightBody')}</p>
              <p className="mt-5 border-t border-border/60 pt-4 text-xs leading-5 text-text-secondary">{t('realcase.source')}</p>
            </div>
          </FadeIn>
        </div>
      </div>
    </section>
  )
}
