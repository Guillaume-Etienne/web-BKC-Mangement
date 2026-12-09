import { useTable } from './useSupabase'
import type { Quote, QuoteLine, QuoteOption } from '../types/database'

/** Quotes (devis) — admin only. Small tables: read whole, filtered on screen. */
export function useQuotes() {
  return useTable<Quote>('quotes', { order: 'quote_number', ascending: false })
}

export function useQuoteOptions() {
  return useTable<QuoteOption>('quote_options', { order: 'sort_order' })
}

export function useQuoteLines() {
  return useTable<QuoteLine>('quote_lines', { order: 'sort_order' })
}
