import { useState, useEffect } from 'react'
import { whatBlocksDelete, deleteErrorMessage } from '../../utils/deleteGuard'
import { supabase } from '../../lib/supabase'
import { useAgencies, useAgencyRateItems } from '../../hooks/useAgencies'
import type { Agency, AgencyRateItem, AgencyRateCategory, QuotePricing } from '../../types/database'
import { AGENCY_RATE_CATEGORIES, compareRateItems } from '../../types/database'
import { useLanguage } from '../../contexts/LanguageContext'
import { i18n } from '../../data/i18n'
import Modal from '../common/Modal'
import { notifyError, notifyInfo } from '../../lib/notify'
import { askConfirm } from '../../lib/confirm'

/** The icon of one category — AGENCY_RATE_CATEGORIES is the single source, in
 *  display order, shared with the booking's billing panel. */
const categoryIcon = (c: AgencyRateCategory) =>
  AGENCY_RATE_CATEGORIES.find(m => m.key === c)?.icon ?? ''

// ── Agency form (module scope) ────────────────────────────────────────────────
interface AgencyFormData {
  name: string
  commission_percent: number
  short_code: string | null
  notes: string | null
  is_active: boolean
  quote_pricing: QuotePricing
  quote_tagline: string | null
  quote_signoff: string | null
}
interface AgencyFormProps {
  initial: { name: string; commission_percent: string; short_code: string; notes: string; is_active: boolean; quote_pricing: QuotePricing; quote_tagline: string; quote_signoff: string }
  title: string
  onSave: (data: AgencyFormData) => Promise<void>
  onClose: () => void
}
function AgencyForm({ initial, title, onSave, onClose }: AgencyFormProps) {
  const { lang } = useLanguage()
  const [name,       setName]       = useState(initial.name)
  const [commission, setCommission] = useState(initial.commission_percent)
  const [shortCode,  setShortCode]  = useState(initial.short_code)
  const [notes,      setNotes]      = useState(initial.notes)
  const [active,     setActive]     = useState(initial.is_active)
  const [quotePricing, setQuotePricing] = useState<QuotePricing>(initial.quote_pricing)
  const [tagline,    setTagline]    = useState(initial.quote_tagline)
  const [signoff,    setSignoff]    = useState(initial.quote_signoff)
  const [saving,     setSaving]     = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    await onSave({
      name: name.trim(),
      commission_percent: parseFloat(commission) || 0,
      // Empty stays null, never an empty string: `agencyMarker` reads a missing
      // code as "no badge", and a stray "" would be one more thing to trim.
      short_code: shortCode.trim() || null,
      notes: notes.trim() || null,
      is_active: active,
      quote_pricing: quotePricing,
      quote_tagline: tagline.trim() || null,
      quote_signoff: signoff.trim() || null,
    })
    setSaving(false)
  }

  return (
    <Modal onClose={onClose}>
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow-lg w-full max-w-sm max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center p-4 border-b">
          <h3 className="font-bold text-gray-800 dark:text-gray-200">{title}</h3>
          <button onClick={onClose} className="text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 text-xl font-bold">✕</button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Name *</label>
            <input type="text" value={name} required
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Fun & Fly"
              className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Short code</label>
            <input type="text" value={shortCode} maxLength={6}
              onChange={e => setShortCode(e.target.value)}
              placeholder="e.g. FF"
              className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
              Shown beside the client’s name across the app — {shortCode.trim()
                ? <span className="font-medium text-gray-600 dark:text-gray-400">({shortCode.trim()}) Paul Durand</span>
                : 'e.g. (FF) Paul Durand'}. Leave empty for no badge. Keep it short: it has
              to fit inside a planning bar.
            </p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Commission (%) — retained by the agency</label>
            <input type="number" min="0" max="100" step="0.5" value={commission}
              onChange={e => setCommission(e.target.value)}
              placeholder="e.g. 20"
              className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Quotes are priced with</label>
            <select value={quotePricing} onChange={e => setQuotePricing(e.target.value as QuotePricing)}
              className="w-full px-3 py-2 border rounded-lg text-sm bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
              <option value="markup">Our prices + their commission on top</option>
              <option value="own_grid">Their own rate card</option>
            </select>
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
              {quotePricing === 'markup'
                ? 'The price is raised by exactly what they take, so we keep our net: 920 € at 12 % → 1,045.45 €.'
                : 'The quote uses their rate card as they pay it; the share they keep is shown.'}
            </p>
          </div>
          {quotePricing === 'markup' && (
            <div className="space-y-2 rounded-lg border border-gray-200 dark:border-gray-800 p-3">
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Quote PDF <span className="font-normal text-xs text-gray-400">optional, in the client's language</span></p>
              <input value={tagline} onChange={e => setTagline(e.target.value)}
                placeholder="Tagline under the title — e.g. Votre expert Adékua au Mozambique"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
              <textarea value={signoff} onChange={e => setSignoff(e.target.value)} rows={2}
                placeholder={'Sign-off, replaces ours — e.g.\nBien Adekuatement,\nGuillaume'}
                className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Notes</label>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3}
              placeholder="Billing details, contact, whatever's useful to remember"
              className="w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
            <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} className="rounded" />
            {i18n.common.label_active[lang]}
          </label>
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose}
              className="flex-1 px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 font-medium text-sm">{i18n.common.btn_cancel[lang]}</button>
            <button type="submit" disabled={saving}
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium text-sm disabled:opacity-60">
              {saving ? i18n.pages.btn_saving[lang] : i18n.common.btn_save[lang]}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  )
}

// ── Rate item add form (module scope) ─────────────────────────────────────────
interface RateItemAddFormProps {
  agencyId: string
  onAdd: (item: Omit<AgencyRateItem, 'id'>) => Promise<void>
}
function RateItemAddForm({ agencyId, onAdd }: RateItemAddFormProps) {
  const { lang } = useLanguage()
  const [category, setCategory] = useState<AgencyRateCategory>('lesson')
  const [label,     setLabel]   = useState('')
  const [hours,     setHours]   = useState('')
  const [price,     setPrice]   = useState('')
  const [saving,    setSaving]  = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    await onAdd({
      agency_id: agencyId,
      category,
      label: label.trim(),
      unit_hours: category === 'lesson' && hours !== '' ? parseFloat(hours) : null,
      price: parseFloat(price) || 0,
      is_active: true,
    })
    setSaving(false)
    setLabel('')
    setHours('')
    setPrice('')
  }

  return (
    <form onSubmit={handleSubmit} className="bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-800 rounded-lg p-3 space-y-3">
      <p className="text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wide">Add rate item</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Category</label>
          <select value={category} onChange={e => setCategory(e.target.value as AgencyRateCategory)}
            className="w-full text-sm border rounded px-2 py-1.5">
            {AGENCY_RATE_CATEGORIES.map(c => (
              <option key={c.key} value={c.key}>{c.icon} {c.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Label</label>
          <input type="text" value={label} required placeholder="e.g. Pack cours Privé 10x 2h"
            onChange={e => setLabel(e.target.value)}
            className="w-full text-sm border rounded px-2 py-1.5" />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {category === 'lesson' && (
          <div>
            <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Package hours</label>
            <input type="number" min="0" step="0.5" value={hours} placeholder="e.g. 20"
              onChange={e => setHours(e.target.value)}
              className="w-full text-sm border rounded px-2 py-1.5" />
          </div>
        )}
        <div className={category === 'lesson' ? '' : 'col-span-2'}>
          <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Price (€)</label>
          <input type="number" min="0" step="any" value={price} required placeholder="e.g. 450"
            onChange={e => setPrice(e.target.value)}
            className="w-full text-sm border rounded px-2 py-1.5" />
        </div>
      </div>
      <button type="submit" disabled={saving || label.trim() === ''}
        className="w-full px-3 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-700 font-medium text-sm disabled:opacity-60">
        {saving ? i18n.pages.btn_saving[lang] : i18n.management.btn_add_rate_item[lang]}
      </button>
    </form>
  )
}

// ── Rate items list (module scope) — deactivate, never delete: a rate already
// billed on an agency_billing_lines row must stay readable, same rule as the
// locked price_items rows in Options → Pricing. ─────────────────────────────
interface RateItemsListProps {
  items: AgencyRateItem[]
  onToggleActive: (item: AgencyRateItem) => void
  onEdit: (item: AgencyRateItem, patch: Pick<AgencyRateItem, 'label' | 'unit_hours' | 'price'>) => void
}
function RateItemsList({ items, onToggleActive, onEdit }: RateItemsListProps) {
  const { lang } = useLanguage()
  const [editingId, setEditingId] = useState<string | null>(null)

  if (items.length === 0) {
    return <p className="text-sm text-gray-400 dark:text-gray-400 italic">{i18n.management.msg_no_rate_items[lang]}</p>
  }
  // Grouped, not flat: a rate card is a price grid, and reads like one. Empty
  // categories are dropped rather than shown empty — an agency that sells no
  // accommodation should not carry an "Accommodation" heading.
  const groups = AGENCY_RATE_CATEGORIES
    .map(c => ({ ...c, rows: items.filter(i => i.category === c.key).sort(compareRateItems) }))
    .filter(g => g.rows.length > 0)

  return (
    <div className="space-y-4">
      {groups.map(group => (
        <div key={group.key} className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {group.icon} {group.label}
            <span className="ml-1.5 font-normal normal-case tracking-normal text-gray-400 dark:text-gray-500">
              ({group.rows.length})
            </span>
          </p>
      {group.rows.map(item => (
        <div key={item.id}
          className={`rounded-lg border px-3 py-2 text-sm ${
            item.is_active
              ? 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-800'
              : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-800 opacity-60'
          }`}>
          {editingId === item.id ? (
            <RateItemEditForm
              item={item}
              onSave={patch => { onEdit(item, patch); setEditingId(null) }}
              onCancel={() => setEditingId(null)}
            />
          ) : (
            <div className="flex items-center justify-between">
              <div>
                {/* No category icon here any more — the group heading carries it. */}
                <span className="font-medium text-gray-800 dark:text-gray-200">{item.label}</span>
                {item.unit_hours != null && (
                  <span className="ml-2 text-gray-500 dark:text-gray-400">({item.unit_hours}h)</span>
                )}
                <span className="ml-3 font-bold text-gray-800 dark:text-gray-200">{item.price}€</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button onClick={() => setEditingId(item.id)} title="Edit this rate"
                  className="text-xs px-2 py-1 rounded font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800">
                  ✏️
                </button>
                <button onClick={() => onToggleActive(item)}
                  className="text-xs px-2 py-1 rounded font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800">
                  {item.is_active ? i18n.management.btn_deactivate[lang] : i18n.management.btn_reactivate[lang]}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
        </div>
      ))}
    </div>
  )
}

// ── Rate item edit form (module scope) ───────────────────────────────────────
// The category stays fixed: it decides whether the row carries package hours at
// all, and changing it after the fact would strand that value. Create another
// row instead.
//
// Editing a rate does NOT re-price anything already invoiced — agency_billing_lines
// freeze `price` and `unit_hours` at creation, like every other snapshot here. So
// this corrects the catalogue going forward, it never rewrites past invoices.
interface RateItemEditFormProps {
  item: AgencyRateItem
  onSave: (patch: Pick<AgencyRateItem, 'label' | 'unit_hours' | 'price'>) => void
  onCancel: () => void
}
function RateItemEditForm({ item, onSave, onCancel }: RateItemEditFormProps) {
  const { lang } = useLanguage()
  const [label, setLabel] = useState(item.label)
  const [hours, setHours] = useState(item.unit_hours != null ? String(item.unit_hours) : '')
  const [price, setPrice] = useState(String(item.price))

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    onSave({
      label: label.trim(),
      // Only lesson packages carry hours — a transfer has none by design.
      unit_hours: item.category === 'lesson' && hours !== '' ? parseFloat(hours) : null,
      price: parseFloat(price) || 0,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <div className="flex items-center gap-2">
        <span>{categoryIcon(item.category)}</span>
        <input type="text" value={label} required onChange={e => setLabel(e.target.value)}
          className="flex-1 px-2 py-1 border border-gray-300 dark:border-gray-700 rounded text-sm bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200" />
      </div>
      <div className="flex items-center gap-2">
        {item.category === 'lesson' && (
          <label className="text-xs text-gray-500 dark:text-gray-400">
            Total hours
            <input type="number" min="0" step="0.5" value={hours} onChange={e => setHours(e.target.value)}
              placeholder="hours in the package"
              className="ml-1 w-20 px-2 py-1 border border-gray-300 dark:border-gray-700 rounded text-sm bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200" />
          </label>
        )}
        <label className="text-xs text-gray-500 dark:text-gray-400">
          Price €
          <input type="number" min="0" step="any" value={price} required onChange={e => setPrice(e.target.value)}
            className="ml-1 w-24 px-2 py-1 border border-gray-300 dark:border-gray-700 rounded text-sm bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200" />
        </label>
        <div className="ml-auto flex gap-1">
          <button type="button" onClick={onCancel}
            className="text-xs px-2 py-1 rounded bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 font-medium">{i18n.common.btn_cancel[lang]}</button>
          <button type="submit"
            className="text-xs px-2 py-1 rounded bg-blue-600 text-white font-medium hover:bg-blue-700">{i18n.common.btn_save[lang]}</button>
        </div>
      </div>
      {item.category === 'lesson' && (
        <p className="text-xs text-gray-400 dark:text-gray-500 italic">
          Hours the package really contains — a label like “10x 2h” may not mean what it says.
        </p>
      )}
    </form>
  )
}

// ── Main component ────────────────────────────────────────────────────────────
export default function AgenciesTab() {
  const { lang } = useLanguage()
  const { data: agenciesData,   refresh: refreshAgencies }   = useAgencies()
  const { data: rateItemsData,  refresh: refreshRateItems }  = useAgencyRateItems()

  const [agencies,  setAgencies]  = useState<Agency[]>([])
  const [rateItems, setRateItems] = useState<AgencyRateItem[]>([])

  useEffect(() => { setAgencies(agenciesData) },   [agenciesData])
  useEffect(() => { setRateItems(rateItemsData) }, [rateItemsData])

  const [selected, setSelected] = useState<Agency | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [editing,  setEditing]  = useState<Agency | null>(null)

  useEffect(() => {
    if (selected) {
      const updated = agencies.find(a => a.id === selected.id)
      if (updated) setSelected(updated)
    }
  }, [agencies]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── CRUD ──────────────────────────────────────────────────────────────────

  async function handleCreate(data: AgencyFormData) {
    const { error } = await supabase.from('agencies').insert([data])
    if (error) { notifyError('Error: ' + error.message); return }
    refreshAgencies()
    setShowForm(false)
  }

  async function handleEdit(data: AgencyFormData) {
    if (!editing) return
    const { error } = await supabase.from('agencies').update(data).eq('id', editing.id)
    if (error) { notifyError('Error: ' + error.message); return }
    refreshAgencies()
    setEditing(null)
  }

  async function handleDelete(agency: Agency) {
    const blocked = await whatBlocksDelete('agencies', agency.id)
    if (blocked) { notifyInfo(`${agency.name} can't be deleted: ${blocked}. Those bookings would silently become billed to the client.`); return }
    if (!await askConfirm(`Delete ${agency.name} and its rate card?`)) return
    const { error } = await supabase.from('agencies').delete().eq('id', agency.id)
    if (error) { notifyError('Error: ' + deleteErrorMessage(error)); return }
    if (selected?.id === agency.id) setSelected(null)
    refreshAgencies()
    refreshRateItems()
  }

  async function handleAddRateItem(item: Omit<AgencyRateItem, 'id'>) {
    const { error } = await supabase.from('agency_rate_items').insert([item])
    if (error) { notifyError('Error: ' + error.message); return }
    refreshRateItems()
  }

  async function handleToggleActive(item: AgencyRateItem) {
    const { error } = await supabase.from('agency_rate_items')
      .update({ is_active: !item.is_active }).eq('id', item.id)
    if (error) { notifyError('Error: ' + error.message); return }
    refreshRateItems()
  }

  async function handleEditRateItem(
    item: AgencyRateItem,
    patch: Pick<AgencyRateItem, 'label' | 'unit_hours' | 'price'>,
  ) {
    const { error } = await supabase.from('agency_rate_items').update(patch).eq('id', item.id)
    if (error) { notifyError('Error: ' + error.message); return }
    refreshRateItems()
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  function agencyRateItems(agencyId: string) {
    return rateItems.filter(r => r.agency_id === agencyId)
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">

      {/* ── Left: agency list ────────────────────────────────────────────── */}
      <div className="xl:col-span-1">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-semibold text-gray-800 dark:text-gray-200">{i18n.management.tab_agencies[lang]}</h2>
          <button onClick={() => setShowForm(true)}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-semibold text-sm">
            + {i18n.common.btn_add[lang]}
          </button>
        </div>

        {agencies.length === 0 ? (
          <div className="text-center py-12 text-gray-400 dark:text-gray-400 border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-lg">
            <p className="text-4xl mb-2">🤝</p>
            <p className="text-sm">{i18n.management.msg_no_agencies[lang]}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {agencies.map(agency => {
              const items = agencyRateItems(agency.id)
              const isSelected = selected?.id === agency.id
              return (
                <div key={agency.id}
                  onClick={() => setSelected(isSelected ? null : agency)}
                  className={`bg-white dark:bg-gray-900 rounded-lg border-2 p-3 cursor-pointer transition-all ${isSelected ? 'border-blue-500 dark:border-blue-600 shadow-md' : 'border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700'}`}>
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-bold text-gray-800 dark:text-gray-200 text-sm">
                        🤝 {agency.name}
                        {agency.short_code && (
                          <span className="ml-1.5 font-normal text-gray-500 dark:text-gray-400">({agency.short_code})</span>
                        )}
                      </p>
                      <div className="mt-1 flex gap-3 text-xs text-gray-500 dark:text-gray-400">
                        <span>{i18n.management.label_commission_pct[lang].replace('{pct}', String(agency.commission_percent))}</span>
                        <span>{(items.length === 1 ? i18n.management.label_rate_item_count[lang] : i18n.management.label_rate_item_count_pl[lang]).replace('{count}', String(items.length))}</span>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${agency.is_active ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400' : 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400'}`}>
                        {agency.is_active ? i18n.common.label_active[lang] : i18n.common.label_inactive[lang]}
                      </span>
                      <div className="flex gap-1 mt-1" onClick={e => e.stopPropagation()}>
                        <button onClick={() => setEditing(agency)}
                          className="p-1 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded text-sm">✏️</button>
                        <button onClick={() => handleDelete(agency)}
                          className="p-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded text-sm">🗑️</button>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ── Right: detail panel ──────────────────────────────────────────── */}
      <div className="xl:col-span-2">
        {!selected ? (
          <div className="flex items-center justify-center h-64 text-gray-400 dark:text-gray-400 border-2 border-dashed border-gray-200 dark:border-gray-800 rounded-lg">
            <p className="text-sm">{i18n.management.msg_select_agency[lang]}</p>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold text-gray-800 dark:text-gray-200">🤝 {selected.name}</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                  {i18n.management.label_commission_retained[lang].replace('{pct}', String(selected.commission_percent))}
                </p>
                {selected.notes && (
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 italic">{selected.notes}</p>
                )}
              </div>
              <button onClick={() => setSelected(null)} className="text-gray-400 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 text-xl">✕</button>
            </div>

            <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-4 space-y-4">
              <h4 className="font-semibold text-gray-700 dark:text-gray-300">{i18n.management.label_rate_card[lang]}</h4>
              <RateItemsList items={agencyRateItems(selected.id)} onToggleActive={handleToggleActive} onEdit={handleEditRateItem} />
              <RateItemAddForm agencyId={selected.id} onAdd={handleAddRateItem} />
            </div>
          </div>
        )}
      </div>

      {/* ── Modals ───────────────────────────────────────────────────────── */}
      {showForm && (
        <AgencyForm
          initial={{ name: '', commission_percent: '', short_code: '', notes: '', is_active: true, quote_pricing: 'markup', quote_tagline: '', quote_signoff: '' }}
          title={i18n.management.title_new_agency[lang]}
          onSave={handleCreate}
          onClose={() => setShowForm(false)}
        />
      )}
      {editing && (
        <AgencyForm
          initial={{
            name: editing.name,
            commission_percent: String(editing.commission_percent),
            short_code: editing.short_code ?? '',
            notes: editing.notes ?? '',
            is_active: editing.is_active,
            quote_pricing: editing.quote_pricing ?? 'markup',
            quote_tagline: editing.quote_tagline ?? '',
            quote_signoff: editing.quote_signoff ?? '',
          }}
          title={`${i18n.common.btn_edit[lang]} ${editing.name}`}
          onSave={handleEdit}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}
