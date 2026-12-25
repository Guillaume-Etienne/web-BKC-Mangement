import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Enquiry } from '../../types/database'
import { useTable } from '../../hooks/useSupabase'
import { supabase } from '../../lib/supabase'
import { notifyError, notifyInfo } from '../../lib/notify'
import { useLanguage } from '../../contexts/LanguageContext'
import { i18n } from '../../data/i18n'
import { todayISO } from '../../utils/dates'
import { dropPatch, isDated, openProspects } from '../../utils/prospects'

/** State of the "Prospects" switch: what is shown, and the one way to write it.
 *  A change is saved at once (it blocks nothing) and can be undone. */
export function useProspects(initialId?: string | null) {
  const { lang } = useLanguage()
  const { data, refresh } = useTable<Enquiry>('enquiries')
  const [rows, setRows] = useState<Enquiry[]>([])
  useEffect(() => setRows(data), [data])

  const [on, setOn] = useState(!!initialId)
  const [filter, setFilter] = useState<'all' | 'serious'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(initialId ?? null)
  const [undoStack, setUndoStack] = useState<{ id: string; before: Partial<Enquiry> }[]>([])

  const all = useMemo(() => openProspects(rows, todayISO()), [rows])
  const shown = useMemo(() => all.filter(p => filter === 'all' || p.serious), [all, filter])
  const dated = useMemo(() => shown.filter(isDated), [shown])
  const undated = useMemo(() => shown.filter(p => !isDated(p)), [shown])

  const write = useCallback(async (id: string, patch: Partial<Enquiry>): Promise<boolean> => {
    setRows(prev => prev.map(e => (e.id === id ? { ...e, ...patch } : e)))
    const { error } = await supabase.from('enquiries').update(patch).eq('id', id)
    if (error) notifyError(`${i18n.prospects.err_save[lang]}\n\n${error.message}`)
    // Also after a failure: the screen goes back to what the database holds.
    refresh()
    return !error
  }, [lang, refresh])

  const change = useCallback(async (id: string, patch: Partial<Enquiry>) => {
    const row = rows.find(e => e.id === id)
    if (!row) return
    const before = Object.fromEntries(Object.keys(patch).map(k => [k, row[k as keyof Enquiry] ?? null])) as Partial<Enquiry>
    if (await write(id, patch)) setUndoStack(s => [...s, { id, before }])
  }, [rows, write])

  const undo = useCallback(async () => {
    const last = undoStack[undoStack.length - 1]
    if (last && await write(last.id, last.before)) setUndoStack(s => s.filter(u => u !== last))
  }, [undoStack, write])

  const drop = useCallback((id: string, dayDelta: number, from: string, to: string | null) => {
    const p = dated.find(x => x.id === id)
    if (!p) return
    const patch = dropPatch(p, dayDelta, from, to)
    if (patch === 'already') { notifyInfo(i18n.prospects.msg_already[lang].replace('{name}', p.name)); return }
    if (patch) void change(id, patch)
  }, [dated, change, lang])

  return {
    on, setOn, filter, setFilter, selectedId, select: setSelectedId,
    all, dated, undated, change, drop, undo, canUndo: undoStack.length > 0,
  }
}

export type ProspectsState = ReturnType<typeof useProspects>
