// "+ Add line" of a quote: the app's current rates, searchable, grouped. A click adds
// the line at once and the picker stays open (a quote is built several lines at a
// time); the price is frozen on the line and stays editable there.
import { useMemo, useState } from 'react'
import Modal from '../common/Modal'
import { fmtEur, QTY_RULE_LABEL, type CatalogEntry } from '../../utils/quotes'

interface Props {
  catalog: CatalogEntry[]
  partySize: number
  onAdd: (entry: CatalogEntry | null) => Promise<boolean>
  onClose: () => void
}

export default function QuoteCatalogPicker({ catalog, partySize, onAdd, onClose }: Props) {
  const [q, setQ] = useState('')
  const [added, setAdded] = useState<Record<string, number>>({})

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const hit = (e: CatalogEntry) => !needle || `${e.group} ${e.label}`.toLowerCase().includes(needle)
    const map = new Map<string, CatalogEntry[]>()
    for (const e of catalog.filter(hit)) map.set(e.group, [...(map.get(e.group) ?? []), e])
    return [...map.entries()]
  }, [catalog, q])

  const add = async (e: CatalogEntry | null) => {
    if (await onAdd(e)) setAdded(a => ({ ...a, [e?.key ?? 'blank']: (a[e?.key ?? 'blank'] ?? 0) + 1 }))
  }

  return (
    <Modal onClose={onClose} lightDismiss labelledBy="quote-catalog-title">
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow-lg w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between gap-3 p-4 border-b dark:border-gray-800">
          <h3 id="quote-catalog-title" className="font-bold text-gray-800 dark:text-gray-200">Add a line</h3>
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search…" data-autofocus
            className="flex-1 max-w-xs px-3 py-1.5 border rounded-lg text-sm bg-white dark:bg-gray-950" />
          <button onClick={onClose} className="text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 text-xl font-bold">✕</button>
        </div>
        <div className="overflow-y-auto p-4 space-y-4">
          <button onClick={() => add(null)}
            className="w-full text-left px-3 py-2 rounded border border-dashed border-gray-300 dark:border-gray-700 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800">
            ✍️ Blank line — label and price typed by hand
            {added.blank ? <span className="ml-2 text-emerald-600">✓ added{added.blank > 1 ? ` ×${added.blank}` : ''}</span> : null}
          </button>
          {groups.map(([group, entries]) => (
            <div key={group}>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">{group}</h4>
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {entries.map(e => (
                  <li key={e.key}>
                    <button onClick={() => add(e)}
                      className={`w-full flex items-baseline gap-3 px-2 py-1.5 text-left text-sm hover:bg-blue-50 dark:hover:bg-blue-950/30 rounded ${e.fits === false ? 'opacity-50' : ''}`}>
                      <span className="flex-1 text-gray-800 dark:text-gray-200">
                        {e.label}
                        {e.fits === true && <span className="ml-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">fits {partySize} pax</span>}
                        {added[e.key] ? <span className="ml-2 text-emerald-600">✓{added[e.key] > 1 ? ` ×${added[e.key]}` : ''}</span> : null}
                      </span>
                      {e.qty_rule && <span className="text-[11px] text-gray-400">{QTY_RULE_LABEL[e.qty_rule]}</span>}
                      <span className="tabular-nums font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">
                        {fmtEur(e.unit_price)}{e.unit ? <span className="text-gray-400 font-normal"> {e.unit}</span> : null}
                      </span>
                      {e.currency_original && (
                        <span className="text-[11px] text-gray-400 tabular-nums whitespace-nowrap">
                          ({e.currency_original === 'USD' ? `$${e.price_original}` : `${Number(e.price_original).toLocaleString('en-US')} MZN`})
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {groups.length === 0 && <p className="text-sm text-gray-400 italic">Nothing matches.</p>}
        </div>
      </div>
    </Modal>
  )
}
