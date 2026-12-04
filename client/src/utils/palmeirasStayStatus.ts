// Where a bungalow stay stands with the Palmeiras — ONE rule and ONE palette for
// every screen and every printed sheet (gui, 2026-12-04: « la légende partout,
// harmonisée partout »). The colour says two things at once: who the guest paid
// (BKC or the Palmeiras) and whether that stay is settled between us.
//
//   🟢 ours_settled    guest paid BKC, the Palmeiras has had its 85 %
//   🟠 ours_open       guest paid BKC, BKC still owes the Palmeiras its 85 %
//   🔵 direct_settled  guest paid the Palmeiras, BKC has had its 15 %
//   🔴 direct_open     guest paid the Palmeiras, it still owes BKC its 15 %
//   ⚪ upcoming        the stay has not begun: nothing is due yet
//
// A card payment on the Palmeiras terminal is a guest paying BKC (our invoice),
// so it is « ours ». Whether the guest has paid BKC at all is another matter,
// for BKC alone (💶 Guest unpaid): BKC owes the Palmeiras its share regardless.
import { PALMEIRAS_COMMISSION_PCT } from './palmeirasTerms'
import { todayISO } from './dates'

export type StayStatus = 'ours_open' | 'direct_open' | 'ours_settled' | 'direct_settled' | 'upcoming'

/** Legend order: what needs doing first. */
export const STAY_STATUSES: StayStatus[] = ['ours_open', 'direct_open', 'ours_settled', 'direct_settled', 'upcoming']

/** `settled_on`: the date of the settlement that covers this stay, if any. */
export function stayStatus(
  s: { paid_direct: boolean; check_in: string; settled_on?: string | null },
  today: string = todayISO(),
): StayStatus {
  if (s.check_in > today) return 'upcoming'
  if (s.paid_direct) return s.settled_on ? 'direct_settled' : 'direct_open'
  return s.settled_on ? 'ours_settled' : 'ours_open'
}

export const isOpenStatus = (st: StayStatus) => st === 'ours_open' || st === 'direct_open'

/** Printed sheets (inline CSS) — the same hues as the Tailwind classes below. */
export const STAY_STATUS_HEX: Record<StayStatus, string> = {
  ours_settled:   '#059669',   // emerald-600
  ours_open:      '#ea580c',   // orange-600
  direct_settled: '#2563eb',   // blue-600
  direct_open:    '#dc2626',   // red-600
  upcoming:       '#9ca3af',   // gray-400
}

/** Screen classes. Literal strings so Tailwind keeps them. */
export const STAY_STATUS_CLS: Record<StayStatus, { bar: string; dot: string; pill: string; row: string }> = {
  ours_settled: {
    bar: 'bg-emerald-600 dark:bg-emerald-700', dot: 'bg-emerald-600',
    pill: 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300',
    row: 'border-l-4 border-l-emerald-600',
  },
  ours_open: {
    bar: 'bg-orange-600 dark:bg-orange-700', dot: 'bg-orange-600',
    pill: 'bg-orange-100 dark:bg-orange-900/40 text-orange-800 dark:text-orange-300',
    row: 'border-l-4 border-l-orange-600',
  },
  direct_settled: {
    bar: 'bg-blue-600 dark:bg-blue-700', dot: 'bg-blue-600',
    pill: 'bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300',
    row: 'border-l-4 border-l-blue-600',
  },
  direct_open: {
    bar: 'bg-red-600 dark:bg-red-700', dot: 'bg-red-600',
    pill: 'bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300',
    row: 'border-l-4 border-l-red-600',
  },
  upcoming: {
    bar: 'bg-gray-400 dark:bg-gray-600', dot: 'bg-gray-400',
    pill: 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300',
    row: 'border-l-4 border-l-gray-300 dark:border-l-gray-600',
  },
}

export type StatusLang = 'en' | 'fr' | 'es' | 'pt'

const OURS = 100 - PALMEIRAS_COMMISSION_PCT
const PCT = PALMEIRAS_COMMISSION_PCT

interface StatusStrings {
  /** The legend: what the colour means, in full. */
  long: Record<StayStatus, string>
  /** On a pill next to a line. */
  short: Record<StayStatus, string>
  provisional: string
  guestUnpaid: string
  guestUnpaidLong: string
  legendTitle: string
}

export const STAY_STATUS_TEXT: Record<StatusLang, StatusStrings> = {
  en: {
    long: {
      ours_open:      `Guest paid BKC · BKC owes the Palmeiras ${OURS}%`,
      direct_open:    `Guest paid the Palmeiras · the Palmeiras owes BKC ${PCT}%`,
      ours_settled:   `Guest paid BKC · the Palmeiras has been paid`,
      direct_settled: `Guest paid the Palmeiras · BKC's ${PCT}% received`,
      upcoming:       `Upcoming stay · nothing due yet`,
    },
    short: {
      ours_open: `Via BKC · ${OURS}% owed`, direct_open: `Paid to Palmeiras · ${PCT}% owed`,
      ours_settled: 'Via BKC · ✓ settled', direct_settled: 'Paid to Palmeiras · ✓ settled', upcoming: 'Upcoming',
    },
    provisional: 'provisional (dashed)', guestUnpaid: '💶 Guest unpaid', guestUnpaidLong: '💶 the guest has not fully paid BKC yet (BKC only)',
    legendTitle: 'Colours',
  },
  fr: {
    long: {
      ours_open:      `Payé à BKC · BKC doit ${OURS} % au Palmeiras`,
      direct_open:    `Payé au Palmeiras · le Palmeiras doit ${PCT} % à BKC`,
      ours_settled:   `Payé à BKC · Palmeiras réglé`,
      direct_settled: `Payé au Palmeiras · ${PCT} % de BKC reçus`,
      upcoming:       `Séjour à venir · rien de dû`,
    },
    short: {
      ours_open: `Via BKC · ${OURS} % dus`, direct_open: `Payé au Palmeiras · ${PCT} % dus`,
      ours_settled: 'Via BKC · ✓ réglé', direct_settled: 'Payé au Palmeiras · ✓ réglé', upcoming: 'À venir',
    },
    provisional: 'provisoire (pointillés)', guestUnpaid: '💶 Client pas payé', guestUnpaidLong: "💶 le client n'a pas tout payé à BKC (BKC seulement)",
    legendTitle: 'Couleurs',
  },
  es: {
    long: {
      ours_open:      `Pagado a BKC · BKC debe ${OURS} % al Palmeiras`,
      direct_open:    `Pagado al Palmeiras · el Palmeiras debe ${PCT} % a BKC`,
      ours_settled:   `Pagado a BKC · Palmeiras pagado`,
      direct_settled: `Pagado al Palmeiras · ${PCT} % de BKC recibido`,
      upcoming:       `Estancia futura · nada debido aún`,
    },
    short: {
      ours_open: `Vía BKC · ${OURS} % debido`, direct_open: `Pagado al Palmeiras · ${PCT} % debido`,
      ours_settled: 'Vía BKC · ✓ saldado', direct_settled: 'Pagado al Palmeiras · ✓ saldado', upcoming: 'Futura',
    },
    provisional: 'provisional (punteado)', guestUnpaid: '💶 Cliente no pagó', guestUnpaidLong: '💶 el cliente aún no ha pagado todo a BKC (solo BKC)',
    legendTitle: 'Colores',
  },
  pt: {
    long: {
      ours_open:      `Pago à BKC · a BKC deve ${OURS}% ao Palmeiras`,
      direct_open:    `Pago ao Palmeiras · o Palmeiras deve ${PCT}% à BKC`,
      ours_settled:   `Pago à BKC · Palmeiras pago`,
      direct_settled: `Pago ao Palmeiras · ${PCT}% da BKC recebidos`,
      upcoming:       `Estadia futura · nada devido ainda`,
    },
    short: {
      ours_open: `Via BKC · ${OURS}% em dívida`, direct_open: `Pago ao Palmeiras · ${PCT}% em dívida`,
      ours_settled: 'Via BKC · ✓ acertado', direct_settled: 'Pago ao Palmeiras · ✓ acertado', upcoming: 'Futura',
    },
    provisional: 'provisória (tracejado)', guestUnpaid: '💶 Hóspede não pagou', guestUnpaidLong: '💶 o hóspede ainda não pagou tudo à BKC (só BKC)',
    legendTitle: 'Cores',
  },
}

/** How many stays of each colour — the counters on a closed bungalow card. */
export function countStatuses(statuses: StayStatus[]): Partial<Record<StayStatus, number>> {
  const out: Partial<Record<StayStatus, number>> = {}
  for (const st of statuses) out[st] = (out[st] ?? 0) + 1
  return out
}

/** The emoji of each colour, for plain-text places (counters, titles). */
export const STAY_STATUS_EMOJI: Record<StayStatus, string> = {
  ours_settled: '🟢', ours_open: '🟠', direct_settled: '🔵', direct_open: '🔴', upcoming: '⚪',
}
