// Combined lines « simplified for the Palmeiras » (2026-12-15, migration
// 2026-12-15_palmeiras_line_groups). Admin only: the share page gets the
// result from palmeiras_statement(). Groups are written by Claude in SQL —
// there is no form (gui's choice); see PALMEIRAS_ACCOUNT.md § « Regroupements ».
import { useMemo } from 'react'
import { useTable } from './useSupabase'
import type { LineGroup } from '../utils/palmeirasStatement'

interface Row {
  id: string
  note: string
  refs: { line_ref: string }[] | null
  lines: {
    position: number; date: string; side: 'to_bkc' | 'to_palmeiras'; look: 'stay_direct' | 'stay_ours' | 'entry'
    title: string; detail: string; amount: number | string; amount_mzn: number | string; won_mzn: number | string | null
  }[] | null
}

const SELECT = 'id,note,refs:palmeiras_line_group_refs(line_ref),'
  + 'lines:palmeiras_line_group_lines(position,date,side,look,title,detail,amount,amount_mzn,won_mzn)'

export function usePalmeirasLineGroups(): LineGroup[] {
  const { data } = useTable<Row>('palmeiras_line_groups', { select: SELECT })
  return useMemo(() => data.map(g => ({
    id: g.id,
    note: g.note,
    refs: (g.refs ?? []).map(r => r.line_ref),
    lines: (g.lines ?? []).map(l => ({
      position: l.position, date: l.date, side: l.side, look: l.look, title: l.title, detail: l.detail ?? '',
      amount: Number(l.amount), amount_mzn: Number(l.amount_mzn), won_mzn: l.won_mzn === null ? null : Number(l.won_mzn),
    })),
  })), [data])
}
