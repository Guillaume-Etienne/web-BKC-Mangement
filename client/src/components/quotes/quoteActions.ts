// Writes shared by the Quotes tab and the enquiry panel (2026-12-10, step 2).
// Each one is a single handler that runs its writes in order: a later write
// depends on the earlier one (the option needs the quote, the link needs the
// published copy).
import { supabase } from '../../lib/supabase'
import { addDaysISO, daysBetween, todayISO } from '../../utils/dates'
import type { Enquiry, Quote, QuotePriceListRow, SharedLink } from '../../types/database'
import type { QuoteDoc } from '../../utils/quoteDocument'

export const quoteShareUrl = (token: string) => `${window.location.protocol}//${window.location.host}?share=${token}`

/** The active, unexpired 'quote' link of a quote, if any. */
export function quoteLinkOf(links: readonly SharedLink[], quoteId: string): SharedLink | null {
  const today = todayISO()
  return links.find(l => l.type === 'quote' && l.params?.quote_id === quoteId && l.is_active
    && (!l.expires_at || l.expires_at >= today)) ?? null
}

/** A new quote, with its first option. Returns its id, or the error to show. */
export async function createQuote(title: string, enquiry: Enquiry | null): Promise<{ id: string } | { error: string }> {
  const { data: q, error } = await supabase.from('quotes').insert([{
    title,
    enquiry_id: enquiry?.id ?? null,
    ...(enquiry?.arrival_date ? { arrival_date: enquiry.arrival_date } : {}),
    language: enquiry?.language === 'fr' || enquiry?.language === 'es' ? enquiry.language : 'en',
  }]).select().single()
  if (error || !q) return { error: error?.message ?? 'no quote created' }
  const { error: e2 } = await supabase.from('quote_options').insert([{
    quote_id: q.id, sort_order: 0, label: 'Option A', party_size: enquiry?.party_size ?? 2,
    nights: enquiry?.arrival_date && enquiry.departure_date ? daysBetween(enquiry.arrival_date, enquiry.departure_date) : 7,
  }])
  if (e2) return { error: `Quote created, but its first option failed: ${e2.message}` }
  return { id: q.id as string }
}

export interface PublishInput {
  quote: Quote
  /** The price list the quote shows now (frozen or current). */
  priceRows: QuotePriceListRow[]
  /** Builds the client document for this state of the quote. */
  docFor: (quote: Quote) => QuoteDoc
  link: SharedLink | null
  enquiry: Enquiry | null
}

/** Publishes the client page: a draft becomes "sent" (its price list frozen),
 *  the client-safe copy is written, the link created if there is none, and the
 *  enquiry moves to "Their turn" with a note. Returns the link's token. */
export async function publishQuote(p: PublishInput): Promise<{ token: string; first: boolean } | { error: string }> {
  const now = new Date().toISOString()
  const sentPatch: Partial<Quote> = p.quote.status === 'draft'
    ? {
        status: 'sent',
        sent_at: p.quote.sent_at ?? now,
        price_list_snapshot: (p.quote.price_list ?? []).length ? p.priceRows : null,
      }
    : {}
  const doc = p.docFor({ ...p.quote, ...sentPatch })
  const { error } = await supabase.from('quotes').update({
    ...sentPatch, client_snapshot: doc, client_snapshot_at: now, updated_at: now,
  }).eq('id', p.quote.id)
  if (error) return { error: error.message }

  let token = p.link?.token ?? null
  if (!token) {
    token = `quote_${crypto.randomUUID()}`
    const { error: e2 } = await supabase.from('shared_links').insert([{
      token, type: 'quote', label: `Quote Q-${p.quote.quote_number} — ${p.quote.title}`,
      params: { quote_id: p.quote.id }, created_at: todayISO(),
      expires_at: addDaysISO(todayISO(), 365), is_active: true,
    }])
    if (e2) return { error: `The page is published, but its link was NOT created: ${e2.message}` }
  }

  // The enquiry: the ball is in their court now (never pulls back a won/lost
  // one), and sending the quote IS an exchange — it resets the silence counter,
  // like a note written in the panel.
  if (p.enquiry && !p.link) {
    const reopen = p.enquiry.status === 'new' || p.enquiry.status === 'talking'
    await supabase.from('enquiries').update({
      last_contact_at: now, ...(reopen ? { status: 'waiting' } : {}),
    }).eq('id', p.enquiry.id)
    await supabase.from('enquiry_notes').insert([{
      enquiry_id: p.enquiry.id,
      body: `💶 Quote Q-${p.quote.quote_number} sent — ${quoteShareUrl(token)}`,
    }])
  }
  return { token, first: !p.link }
}

/** The booking a quote became: the quote is accepted on that option and points
 *  to it, the enquiry is won (as when a booking is made from its form).
 *  Returns what failed, for the caller to say — the booking itself exists. */
export async function linkQuoteToBooking(
  q: { quoteId: string | null; optionId: string | null; enquiryId: string | null },
  bookingId: string, clientId: string,
): Promise<string | null> {
  const problems: string[] = []
  if (q.quoteId) {
    const { error } = await supabase.from('quotes')
      .update({ booking_id: bookingId, client_id: clientId, status: 'accepted', updated_at: new Date().toISOString() })
      .eq('id', q.quoteId)
    if (error) problems.push(`the quote was not marked accepted (${error.message})`)
  }
  if (q.quoteId && q.optionId) {
    const { error: e1 } = await supabase.from('quote_options').update({ is_chosen: false }).eq('quote_id', q.quoteId).neq('id', q.optionId)
    const { error: e2 } = await supabase.from('quote_options').update({ is_chosen: true }).eq('id', q.optionId)
    if (e1 || e2) problems.push(`the chosen option was not starred (${(e1 ?? e2)!.message})`)
  }
  if (q.enquiryId) {
    const { error: e3 } = await supabase.from('enquiries').update({
      status: 'won', booking_id: bookingId, client_id: clientId, last_contact_at: new Date().toISOString(),
    }).eq('id', q.enquiryId)
    if (e3) problems.push(`the enquiry was not marked won (${e3.message})`)
  }
  return problems.length ? `Booking saved, but ${problems.join('; ')}.` : null
}
