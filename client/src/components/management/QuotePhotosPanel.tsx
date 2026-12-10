// Options → Pricing: the photos of the quote PDF (2026-12-10). Stored in the app
// (bucket quote-photos), not in the code. The first one is the default cover;
// each quote can pick another one.
import { useState } from 'react'
import { notifyError } from '../../lib/notify'
import { askConfirm } from '../../lib/confirm'
import { deleteQuotePhoto, quotePhotoUrl, uploadQuotePhoto, useQuotePhotos } from '../../lib/quotePhotos'
import FoldSection from '../common/FoldSection'

export default function QuotePhotosPanel() {
  const { photos, error, refresh } = useQuotePhotos()
  const [busy, setBusy] = useState(false)

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    for (const f of Array.from(files)) {
      const err = await uploadQuotePhoto(f)
      if (err) notifyError(`${f.name}: ${err}`)
    }
    setBusy(false)
    void refresh()
  }
  const remove = async (path: string) => {
    if (!await askConfirm('Delete this photo? Quotes that use it as cover fall back to the first photo.')) return
    const err = await deleteQuotePhoto(path)
    if (err) notifyError('Error: ' + err)
    void refresh()
  }

  return (
    <FoldSection title="📷 Quote photos" count={photos.length}
      action={
        <label className={`px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-semibold transition-colors text-sm cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
          {busy ? 'Uploading…' : '+ Add photos'}
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden"
            onChange={e => { void upload(e.target.files); e.target.value = '' }} />
        </label>
      }>
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-6 space-y-3">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Used in the quote PDF: the first is the default cover, the next one illustrates the price list.
          Each quote can pick its own cover. JPEG / PNG / WebP, 10 MB max.
        </p>
        {error && <p className="text-sm text-red-600">Could not list the photos: {error}</p>}
        {photos.length === 0 && !error ? (
          <p className="text-sm text-gray-400 italic">No photo yet.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {photos.map((p, i) => (
              <figure key={p} className="relative group">
                <img src={quotePhotoUrl(p)} alt={p} loading="lazy"
                  className="w-full h-28 object-cover rounded-lg border border-gray-200 dark:border-gray-800" />
                <figcaption className="mt-1 text-[11px] text-gray-500 truncate" title={p}>{i === 0 ? '★ default cover · ' : ''}{p}</figcaption>
                <button onClick={() => remove(p)} aria-label={`Delete ${p}`}
                  className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-white/90 dark:bg-gray-900/90 text-xs text-red-600 opacity-0 group-hover:opacity-100 focus:opacity-100">🗑️</button>
              </figure>
            ))}
          </div>
        )}
      </div>
    </FoldSection>
  )
}
