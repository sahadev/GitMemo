import { useI18n } from '../i18n/useI18n'

const features = [
  'cmp.features.capture',
  'cmp.features.aiCapture',
  'cmp.features.mcp',
  'cmp.features.git',
  'cmp.features.search',
  'cmp.features.writing',
  'cmp.features.local',
]

type Status = 'yes' | 'no' | 'partial'

interface Product {
  nameKey: string
  highlight?: boolean
  values: Status[]
}

const products: Product[] = [
  {
    nameKey: 'cmp.columns.clipboard',
    values: ['yes', 'no', 'no', 'no', 'partial', 'no', 'yes'],
  },
  {
    nameKey: 'cmp.columns.notes',
    values: ['no', 'partial', 'partial', 'partial', 'yes', 'yes', 'partial'],
  },
  {
    nameKey: 'cmp.columns.gitmemo',
    highlight: true,
    values: ['yes', 'yes', 'yes', 'yes', 'yes', 'partial', 'yes'],
  },
]

function Cell({ value }: { value: Status }) {
  if (value === 'yes') return <span className="font-medium text-green">&#10003;</span>
  if (value === 'no') return <span className="text-[#64748b]">&#10005;</span>
  return <span className="text-yellow-500">~</span>
}

export default function Comparison() {
  const { t } = useI18n()

  return (
    <section id="comparison" className="scroll-mt-20 border-t border-border px-6 py-24">
      <div className="mx-auto max-w-4xl">
        <p className="mb-4 text-center text-sm font-semibold uppercase tracking-wider text-accent">
          {t('cmp.label')}
        </p>
        <h2 className="mb-4 text-center text-3xl font-bold text-text sm:text-4xl">
          {t('cmp.title')}
        </h2>
        <p className="mx-auto mb-12 max-w-2xl text-center text-text-secondary">
          {t('cmp.subtitle')}
        </p>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] table-fixed overflow-hidden rounded-lg text-sm">
            <colgroup>
              <col className="w-[32%]" />
              <col className="w-[22.6%]" />
              <col className="w-[22.6%]" />
              <col className="w-[22.6%]" />
            </colgroup>
            <thead>
              <tr className="border-b border-border">
                <th className="px-4 py-4 text-left font-medium text-text-secondary">{t('cmp.feature')}</th>
                {products.map((product) => (
                  <th
                    key={product.nameKey}
                    className={`border-l border-border/40 px-4 py-4 text-center font-semibold ${
                      product.highlight ? 'bg-[rgba(0,122,255,0.04)] text-accent' : 'bg-surface-2/35 text-text'
                    }`}
                  >
                    {t(product.nameKey)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {features.map((feature, index) => (
                <tr key={feature} className="border-b border-border/50">
                  <td className="px-4 py-3 text-text-secondary">{t(feature)}</td>
                  {products.map((product) => (
                    <td
                      key={product.nameKey}
                      className={`border-l border-border/40 px-4 py-3 text-center ${
                        product.highlight ? 'bg-[rgba(0,122,255,0.04)]' : 'bg-surface-2/35'
                      }`}
                    >
                      <Cell value={product.values[index]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mt-6 text-center text-xs text-text-secondary">
          {t('cmp.note')} <span className="text-text">{t('cmp.note2')}</span>
        </p>
      </div>
    </section>
  )
}
