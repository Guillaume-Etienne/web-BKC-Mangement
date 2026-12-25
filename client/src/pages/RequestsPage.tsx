import type { QuoteBookingStart } from '../utils/quoteToBooking'
import { useEffect, useMemo, useState } from 'react'
import { useTable } from '../hooks/useSupabase'
import { useLanguage } from '../contexts/LanguageContext'
import { i18n } from '../data/i18n'
import type { Enquiry, FormSubmission } from '../types/database'
import EnquiriesPage from './EnquiriesPage'
import SubmissionsPage from './SubmissionsPage'
import QuotesTab from '../components/quotes/QuotesTab'
import { isQualified, isSettled } from '../utils/enquiries'
import { useTrackTab } from '../hooks/useTrackTab'

/** Everything that arrives from outside and waits to be dealt with.
 *
 *  One nav entry, two tabs. gui's call (2026-08-15), and better than the merge
 *  I had originally recommended: folding the two screens into one would have
 *  put a forty-field dossier — passports, waiver, visa dates — inside a panel
 *  built to be cleared in twenty seconds. This keeps the single entry point,
 *  which was the actual problem, and leaves each object the screen it needs.
 *
 *  Both badges mean "something new arrived", never "there is work left": a
 *  badge that never reaches zero stops being read. The chasing lives in the
 *  Home pending actions and in the table's own "To chase" chip. */

type Tab = 'enquiries' | 'forms' | 'quotes'

interface Props {
  /** Set by the global search: open this enquiry straight away. */
  initialEnquiryId?: string | null
  onEnquiryOpened?: () => void
  /** Opens Planning → Accommodations with the Prospects on, on this enquiry. */
  onShowOnPlanning?: (enquiryId: string) => void
  /** Quotes, step 3: open the booking wizard prefilled from a quote. */
  onStartBooking?: (start: QuoteBookingStart) => void
  onOpenBooking?: (bookingId: string) => void
}

export default function RequestsPage({ initialEnquiryId, onEnquiryOpened, onShowOnPlanning, onStartBooking, onOpenBooking }: Props) {
  const [tab, setTab] = useState<Tab>('enquiries')
  // A quote opened from an enquiry: the Quotes tab is remounted on it.
  const [quoteToOpen, setQuoteToOpen] = useState<string | null>(null)
  const openQuote = (id: string) => { setQuoteToOpen(id); setTab('quotes'); window.scrollTo({ top: 0 }) }
  useTrackTab('requests', tab)
  const { lang } = useLanguage()

  // Arriving from ⌘K on the Booking forms tab would render the other screen and
  // silently swallow the request.
  useEffect(() => { if (initialEnquiryId) setTab('enquiries') }, [initialEnquiryId])

  const { data: enquiries } = useTable<Enquiry>('enquiries')
  const { data: submissions } = useTable<FormSubmission>('form_submissions')

  const newEnquiries = useMemo(
    () => enquiries.filter(e => !isSettled(e.status) && !isQualified(e)).length,
    [enquiries])
  const newForms = useMemo(
    () => submissions.filter(s => s.status === 'pending').length,
    [submissions])

  const tabs: { key: Tab; label: string; icon: string; count: number }[] = [
    { key: 'enquiries', label: i18n.pages.tab_enquiries[lang], icon: '📣', count: newEnquiries },
    { key: 'forms', label: i18n.pages.tab_booking_forms[lang], icon: '📝', count: newForms },
    { key: 'quotes', label: i18n.pages.tab_quotes[lang], icon: '💶', count: 0 },
  ]

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
      <div className="max-w-7xl mx-auto px-4 pt-4">
        <div className="sticky top-16 z-40 bg-gray-50 dark:bg-gray-950 flex gap-1 md:gap-2 overflow-x-auto border-b border-gray-200 dark:border-gray-800">
          {tabs.map(t => (
            <button key={t.key} onClick={() => { setTab(t.key); if (t.key === 'quotes') setQuoteToOpen(null) }}
              className={`relative shrink-0 px-3 py-2 md:px-4 text-sm md:text-base font-medium transition-colors ${
                tab === t.key
                  ? 'border-b-2 border-blue-600 dark:border-blue-500 text-blue-600 dark:text-blue-400'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'}`}>
              <span className="mr-1">{t.icon}</span>{t.label}
              {t.count > 0 && (
                <span className="ml-2 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-sky-500 text-white text-xs font-bold">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Each page keeps its own header and layout — they are different jobs,
          and squeezing them into a shared chrome would have been the merge we
          decided against. */}
      <div className="-mt-4">
        {tab === 'enquiries'
          ? <EnquiriesPage initialEnquiryId={initialEnquiryId} onEnquiryOpened={onEnquiryOpened} onOpenQuote={openQuote} onShowOnPlanning={onShowOnPlanning} />
          : tab === 'forms'
            ? <SubmissionsPage />
            : <div className="max-w-7xl mx-auto px-4 pt-8 pb-8"><QuotesTab key={quoteToOpen ?? 'list'} initialOpenId={quoteToOpen} onStartBooking={onStartBooking} onOpenBooking={onOpenBooking} /></div>}
      </div>
    </div>
  )
}
