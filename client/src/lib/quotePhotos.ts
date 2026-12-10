// Photos of the quote PDF (2026-12-10): uploaded in the app (Options → Pricing →
// Quote photos), kept in the public bucket `quote-photos` — never in the code,
// the repository is public. Sorted by name; the first one is the default cover.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

const BUCKET = 'quote-photos'

export function quotePhotoUrl(path: string): string {
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

export async function listQuotePhotos(): Promise<{ data: string[]; error: string | null }> {
  const { data, error } = await supabase.storage.from(BUCKET).list('', { limit: 100, sortBy: { column: 'name', order: 'asc' } })
  if (error) return { data: [], error: error.message }
  // The bucket's placeholder entry has no id.
  return { data: (data ?? []).filter(f => f.id && f.name !== '.emptyFolderPlaceholder').map(f => f.name), error: null }
}

/** A safe, unique file name: the date first, so the list reads in upload order. */
export function photoFileName(original: string, now = new Date()): string {
  const dot = original.lastIndexOf('.')
  const ext = (dot > 0 ? original.slice(dot + 1) : 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const stem = (dot > 0 ? original.slice(0, dot) : original)
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'photo'
  const stamp = now.toISOString().slice(0, 19).replace(/[-:T]/g, '')
  return `${stamp}-${stem}.${ext}`
}

export async function uploadQuotePhoto(file: File): Promise<string | null> {
  const { error } = await supabase.storage.from(BUCKET).upload(photoFileName(file.name), file, {
    contentType: file.type || 'image/jpeg', upsert: false,
  })
  return error ? error.message : null
}

export async function deleteQuotePhoto(path: string): Promise<string | null> {
  const { error } = await supabase.storage.from(BUCKET).remove([path])
  return error ? error.message : null
}

export function useQuotePhotos() {
  const [photos, setPhotos] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    void listQuotePhotos().then(r => { if (live) { setPhotos(r.data); setError(r.error) } })
    return () => { live = false }
  }, [tick])
  const refresh = useCallback(() => setTick(t => t + 1), [])
  return { photos, error, refresh }
}
