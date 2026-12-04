// The payments between BKC and the Palmeiras, and the lines each one settles
// (2026-12-04c, « X réglé le Y »). Admin only — the share page gets the dates
// from palmeiras_statement(). One hook so every screen that colours a bungalow
// stay (Palmeiras tab, Houses, booking finances) reads the same « settled on ».
import { useMemo } from 'react'
import { useTable } from './useSupabase'
import type { PalmeirasSettlement, PalmeirasSettlementItem } from '../types/database'
import { settledByRef } from '../components/accounting/palmeirasUtils'

export function usePalmeirasSettlements() {
  const { data: settlements, refresh: refreshSettlements } =
    useTable<PalmeirasSettlement>('palmeiras_settlements', { order: 'date', ascending: false })
  const { data: items, refresh: refreshItems } =
    useTable<PalmeirasSettlementItem>('palmeiras_settlement_items', { select: 'id,settlement_id,line_ref' })
  const settled = useMemo(() => settledByRef(settlements, items), [settlements, items])
  const refresh = () => { refreshSettlements(); refreshItems() }
  return { settlements, items, settled, refresh }
}
