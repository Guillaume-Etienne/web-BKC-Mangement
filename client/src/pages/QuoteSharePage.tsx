// The client's quote, opened through a 'quote' share link (2026-12-10, step 2).
// One RPC, quote_share() (migration 2026-12-10c): it returns the client-safe copy
// the admin published — totals, what each option includes, texts, price list —
// and nothing else. No table opens to anon. Rendered by the same code as the
// PDF, in an iframe so its print styles stay its own ("Save as PDF" works).
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { renderQuoteHtml, shareDocTitle, type QuoteDoc } from '../utils/quoteDocument'

export default function QuoteSharePage() {
  const [doc, setDoc] = useState<QuoteDoc | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.rpc('quote_share').then(({ data, error }) => {
      if (error) console.error('QuoteSharePage:', error.message)
      setDoc((data as QuoteDoc | null) ?? null)
      setLoading(false)
    })
  }, [])

  useEffect(() => { if (doc) document.title = shareDocTitle(doc) }, [doc])

  if (loading) {
    return <div className="min-h-screen bg-gray-50 flex items-center justify-center"><p className="text-gray-400">Loading…</p></div>
  }
  if (!doc) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4 text-center">
        <p className="text-gray-500">This quote is not available any more. Please ask Bilene Kite Center for a new link.</p>
      </div>
    )
  }
  const html = renderQuoteHtml(doc, { mode: 'share', docTitle: shareDocTitle(doc), logoUrl: `${window.location.origin}/docs/LOGO-bkc.png` })
  return (
    <div className="min-h-screen bg-white">
      <iframe title={shareDocTitle(doc)} srcDoc={html} className="block w-full h-[calc(100vh-3rem)] border-0" />
    </div>
  )
}
