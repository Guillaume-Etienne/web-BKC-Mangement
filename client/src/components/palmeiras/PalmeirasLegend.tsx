// The one legend of the bungalow colours, the same on every screen (the printed
// sheets draw the same one in HTML: palmeirasExports). See palmeirasStayStatus.
import {
  STAY_STATUSES, STAY_STATUS_CLS, STAY_STATUS_TEXT, type StatusLang, type StayStatus,
} from '../../utils/palmeirasStayStatus'

interface Props {
  lang?: StatusLang
  /** Add the BKC-only « 💶 Guest unpaid » tag. Never on the Palmeiras' page. */
  guestUnpaid?: boolean
  /** Add the dashed « provisional » swatch (where provisional stays are drawn dashed). */
  provisional?: boolean
  /** Only these colours (e.g. a bungalow card without upcoming stays). Default: all. */
  only?: StayStatus[]
  className?: string
}

export default function PalmeirasLegend({ lang = 'en', guestUnpaid = false, provisional = false, only, className = '' }: Props) {
  const t = STAY_STATUS_TEXT[lang]
  const shown = only ? STAY_STATUSES.filter(s => only.includes(s)) : STAY_STATUSES
  return (
    <div className={`flex flex-wrap gap-x-5 gap-y-1 text-xs text-gray-600 dark:text-gray-400 ${className}`} role="list" aria-label={t.legendTitle}>
      {shown.map(st => (
        <span key={st} role="listitem" className="flex items-center gap-1.5">
          <span className={`w-4 h-3 rounded-sm shrink-0 ${STAY_STATUS_CLS[st].dot}`} aria-hidden /> {t.long[st]}
        </span>
      ))}
      {provisional && (
        <span role="listitem" className="flex items-center gap-1.5">
          <span className="w-4 h-3 rounded-sm shrink-0 border-2 border-dashed border-gray-400" aria-hidden /> {t.provisional}
        </span>
      )}
      {guestUnpaid && <span role="listitem">{t.guestUnpaidLong}</span>}
    </div>
  )
}
