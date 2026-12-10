// Options → Accommodations → one place: the "Your stay" paragraph of the quote
// PDF, in each language (2026-12-10, gui: "texte par logement dans l'app").
// A language left empty falls back to another one in the PDF.
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { notifyError } from '../../lib/notify'
import type { Accommodation, QuoteLanguage } from '../../types/database'

const LANGS: { key: QuoteLanguage; label: string }[] = [
  { key: 'fr', label: 'Français' }, { key: 'en', label: 'English' }, { key: 'es', label: 'Español' },
]

export default function AccommodationQuoteText({ accommodation, onSaved }: { accommodation: Accommodation; onSaved: () => void }) {
  const saved = accommodation.quote_description ?? {}
  const [draft, setDraft] = useState<Partial<Record<QuoteLanguage, string>> | null>(null)
  const [saving, setSaving] = useState(false)
  const filled = LANGS.filter(l => saved[l.key]?.trim())

  const save = async () => {
    if (!draft) return
    setSaving(true)
    const clean = Object.fromEntries(LANGS.map(l => [l.key, draft[l.key]?.trim() ?? '']).filter(([, v]) => v))
    const { error } = await supabase.from('accommodations').update({ quote_description: clean }).eq('id', accommodation.id)
    setSaving(false)
    if (error) { notifyError('Error: ' + error.message); return }
    setDraft(null)
    onSaved()
  }

  return (
    <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 p-4">
      <div className="flex items-center justify-between mb-2">
        <h4 className="font-semibold text-gray-700 dark:text-gray-300">📄 Quote text <span className="font-normal text-xs text-gray-500">“Your stay” in the quote PDF</span></h4>
        {!draft && (
          <button onClick={() => setDraft({ ...saved })} className="text-sm text-blue-600 dark:text-blue-400 hover:underline">✏️ Edit</button>
        )}
      </div>
      {draft ? (
        <div className="space-y-2">
          {LANGS.map(l => (
            <label key={l.key} className="block text-xs text-gray-600 dark:text-gray-400">
              <span className="block mb-1">{l.label}</span>
              <textarea rows={4} value={draft[l.key] ?? ''} onChange={e => setDraft({ ...draft, [l.key]: e.target.value })}
                className="w-full px-2 py-1.5 border rounded text-sm bg-white dark:bg-gray-950 text-gray-800 dark:text-gray-200" />
            </label>
          ))}
          <div className="flex justify-end gap-2">
            <button onClick={() => setDraft(null)} className="px-3 py-1.5 bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 rounded text-sm">Cancel</button>
            <button onClick={save} disabled={saving} className="px-3 py-1.5 bg-blue-600 text-white rounded text-sm disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      ) : filled.length === 0 ? (
        <p className="text-sm text-gray-400 italic">No text yet — the quote shows no “Your stay” paragraph for this place.</p>
      ) : (
        <div className="space-y-2">
          {filled.map(l => (
            <p key={l.key} className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line">
              <span className="text-[11px] font-semibold text-gray-400 mr-1">{l.key.toUpperCase()}</span>{saved[l.key]}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
