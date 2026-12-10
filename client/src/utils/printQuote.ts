// Opens the quote as the client will receive it, ready for "Save as PDF" — the
// same pattern as the agency invoice and the visa letter: nothing is sent from
// here, gui reads it first.
import { notifyInfo } from '../lib/notify'
import { quotePhotoUrl } from '../lib/quotePhotos'
import { buildQuoteHtml, type QuoteDocInput } from './quoteDocument'

export function printQuote(input: Omit<QuoteDocInput, 'coverUrl' | 'secondUrl' | 'logoUrl'>, photos: readonly string[]): void {
  const cover = input.quote.cover_photo && photos.includes(input.quote.cover_photo) ? input.quote.cover_photo : photos[0] ?? null
  const second = photos.find(p => p !== cover) ?? null
  const html = buildQuoteHtml({
    ...input,
    coverUrl: cover ? quotePhotoUrl(cover) : null,
    secondUrl: second ? quotePhotoUrl(second) : null,
    logoUrl: `${window.location.origin}/docs/LOGO-bkc.png`,
  })
  const win = window.open('', '_blank', 'width=900,height=1100')
  if (!win) { notifyInfo('Please allow pop-ups to open the quote.'); return }
  win.document.write(html)
  win.document.close()
}
