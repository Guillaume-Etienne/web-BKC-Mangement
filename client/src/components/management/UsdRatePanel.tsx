// Options → Pricing: the USD rate used to turn the Kruger / Eswatini prices (in USD)
// into euros when they are added to a quote (2026-12-09). One figure, editable; a
// quote line keeps the euro price it got when it was added.
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { notifyError } from '../../lib/notify'
import FoldSection from '../common/FoldSection'
import type { TaxiPricingDefaults } from '../../types/database'

const inputCls = 'text-sm border rounded px-2 py-1.5 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200'

export default function UsdRatePanel({ defaults, onChanged }: {
  defaults: TaxiPricingDefaults | null
  onChanged: () => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const current = defaults?.usd_per_eur
  const value = draft === null ? NaN : parseFloat(draft)

  const save = async () => {
    if (!defaults || !(value > 0)) return
    setSaving(true)
    const { error } = await supabase.from('taxi_pricing_defaults')
      .update({ usd_per_eur: value, updated_at: new Date().toISOString() }).eq('id', defaults.id)
    setSaving(false)
    if (error) { notifyError('Error: ' + error.message); return }
    setDraft(null)
    onChanged()
  }

  return (
    <FoldSection title="💵 USD rate (quotes)" forceOpen={draft !== null}
      action={defaults && draft === null ? (
        <button onClick={() => setDraft(String(current ?? ''))}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-semibold transition-colors text-sm">
          ✏️ Edit
        </button>
      ) : undefined}>
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-6 space-y-3">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Turns the Kruger &amp; Eswatini prices (USD) into euros when they are added to a quote.
          A line already in a quote keeps its price.
        </p>
        {draft !== null ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400">
              <span className="block mb-1">1 € = … USD</span>
              <input type="number" min="0" step="0.01" value={draft} data-autofocus
                onChange={e => setDraft(e.target.value)} className={`${inputCls} w-28`} />
            </label>
            <button onClick={() => setDraft(null)}
              className="px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 font-medium text-sm">Cancel</button>
            <button onClick={save} disabled={!(value > 0) || saving}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 font-medium text-sm">
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        ) : (
          <p className="text-xl font-bold text-gray-900 dark:text-gray-100 tabular-nums">
            {current ? `1 € = ${Number(current)} USD` : <span className="text-sm font-normal text-red-600">Not set yet (migration 2026-12-09_quotes)</span>}
          </p>
        )}
      </div>
    </FoldSection>
  )
}
