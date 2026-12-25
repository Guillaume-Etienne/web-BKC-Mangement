import type { PointerEvent } from 'react'
import { CELL_W, type DragMode, type DragState } from '../../hooks/useBookingDrag'
import { useLanguage } from '../../contexts/LanguageContext'
import { i18n } from '../../data/i18n'
import { addDaysISO, daysBetween, fmtDateShort, toISODate } from '../../utils/dates'
import { QUIET_DAYS, TO_PLACE_ID, rivalOf, type DatedProspect, type Nightly } from '../../utils/prospects'
import PlanningRow, { LANE_H } from './PlanningRow'
import type { ProspectsState } from './useProspects'

// The pieces the "Prospects" switch adds to the accommodation grid. With the
// switch off none of them renders, and the planning is exactly what it was.

const hatch = (rgb: string) => ({ backgroundImage: `repeating-linear-gradient(45deg, rgba(${rgb},0.30) 0 5px, rgba(${rgb},0.10) 5px 10px)` })
const VIOLET = '124,58,237'
const RED = '220,38,38'
const LOOK = {
  plain: { cls: 'border-dashed border-violet-600 dark:border-violet-400 text-violet-800 dark:text-violet-200', style: hatch(VIOLET) },
  two:   { cls: 'border-2 border-violet-700 dark:border-violet-300 text-violet-800 dark:text-violet-200', style: hatch(VIOLET) },
  taken: { cls: 'border-2 border-red-600 dark:border-red-400 text-red-800 dark:text-red-200', style: hatch(RED) },
}

type PointerDown = (e: PointerEvent, id: string, roomId: string, mode: DragMode) => void
interface GridProps {
  totalDays: number
  seasonStart: Date
  drag: DragState | null
  onPointerDown: PointerDown
}

function place(p: DatedProspect, seasonStart: Date, totalDays: number, delta = 0) {
  const start = toISODate(seasonStart)
  const a = Math.max(0, daysBetween(start, p.from) + delta)
  const z = Math.min(totalDays, daysBetween(start, p.to) + delta)
  return z <= a ? null : { left: a * CELL_W + CELL_W / 2, width: (z - a) * CELL_W }
}

/** The bars of one row: a room, or one line of the "to place" block. */
export function ProspectBars({ roomId, items, lanes, prospects, totalDays, seasonStart, drag, onPointerDown, takenBy, suffix }: GridProps & {
  roomId: string
  items: DatedProspect[]
  lanes?: Map<string, number>
  prospects: ProspectsState
  takenBy?: (roomId: string, from: string, to: string) => string | null
  suffix?: string
}) {
  const { lang } = useLanguage()
  const t = i18n.prospects
  const dragged = drag ? prospects.dated.find(p => p.id === drag.bookingId) : undefined
  const landing = dragged && drag!.targetRoomId === roomId && drag!.roomId !== roomId
    ? place(dragged, seasonStart, totalDays, dragged.approx ? drag!.dayDelta : 0) : null

  return (
    <>
      {items.map(p => {
        const moving = drag?.bookingId === p.id && drag.roomId === roomId
        const pos = place(p, seasonStart, totalDays, moving && p.approx ? drag!.dayDelta : 0)
        if (!pos) return null
        const taken = takenBy?.(roomId, p.from, p.to) ?? null
        const look = LOOK[taken ? 'taken' : takenBy && rivalOf(p, roomId, prospects.dated) ? 'two' : 'plain']
        const label = [p.name, p.pax && t.people[lang].replace('{n}', String(p.pax)), suffix, taken && t.bar_rehouse[lang]].filter(Boolean).join(' · ')
        return (
          <button
            key={p.id} type="button"
            className={`absolute h-6 rounded border text-xs font-semibold px-1.5 text-left truncate ${look.cls} ${
              p.approx ? 'border-l-4 border-r-4' : ''} ${p.silence >= QUIET_DAYS ? 'opacity-60' : ''} ${
              moving ? 'opacity-40' : ''} ${prospects.selectedId === p.id ? 'ring-2 ring-blue-500' : ''}`}
            style={{ ...pos, ...look.style, top: 2 + (lanes?.get(p.id) ?? 0) * LANE_H, cursor: p.group ? 'pointer' : 'grab' }}
            title={`${label} — ${fmtDateShort(p.from)} → ${fmtDateShort(p.to)}${taken ? ` (${taken})` : ''}`}
            onContextMenu={e => e.preventDefault()}
            onPointerDown={p.group ? undefined : e => onPointerDown(e, p.id, roomId, 'move')}
            // The pointer opens it through the drag hook's tap; detail 0 = keyboard.
            onClick={e => { if (p.group || e.detail === 0) prospects.select(p.id) }}
          >
            {label}
          </button>
        )
      })}
      {landing && (
        <div className="absolute top-0.5 h-6 rounded border-2 border-dashed border-blue-500 bg-blue-100/70 dark:bg-blue-900/50 text-blue-900 dark:text-blue-100 text-xs flex items-center px-1.5 overflow-hidden whitespace-nowrap pointer-events-none z-20" style={landing}>
          <span className="truncate">{dragged!.name}</span>
        </div>
      )}
    </>
  )
}

export function ProspectsToPlace({ prospects, ...grid }: GridProps & { prospects: ProspectsState }) {
  const { lang } = useLanguage()
  const t = i18n.prospects
  const { totalDays, seasonStart, drag } = grid
  const lines = prospects.dated.filter(p => place(p, seasonStart, totalDays)).flatMap(p => p.group
    ? [{ p, k: 0, suffix: t.bar_needs[lang].replace('{n}', String(p.rooms)) }]
    : Array.from({ length: p.rooms - p.placed.length }, (_, i) => {
        const k = p.placed.length + i
        return { p, k, suffix: p.rooms > 1 ? t.bar_room[lang].replace('{n}', String(k + 1)).replace('{total}', String(p.rooms)) : undefined }
      }))
  const over = drag?.targetRoomId === TO_PLACE_ID && !drag.roomId.startsWith(TO_PLACE_ID)
  return (
    <div data-drop-id={TO_PLACE_ID} className={over ? 'bg-blue-100 dark:bg-blue-900/30' : ''}>
      <div className="flex min-w-max border-b border-violet-300 dark:border-violet-800 bg-violet-50 dark:bg-violet-950/40 text-[11px] font-bold text-violet-900 dark:text-violet-200">
        <div className="sticky left-0 z-20 shrink-0 w-20 px-1.5 py-1.5 bg-violet-100 dark:bg-violet-950 border-r border-violet-300 dark:border-violet-800 flex items-center">
          {t.to_place[lang]}<span className="ml-auto px-1 rounded bg-violet-600 text-white">{lines.length}</span>
        </div>
        <div className="shrink-0" style={{ width: totalDays * CELL_W }} />
      </div>
      {lines.map(({ p, k, suffix }) => {
        const id = `${TO_PLACE_ID}#${k}`
        return (
          <PlanningRow key={`${p.id}-${k}`} roomId={id} dropTarget={false}
            label={(p.group ? t.row_group : p.approx ? t.row_approx : t.row_fixed)[lang]}
            totalDays={totalDays} seasonStart={seasonStart} bookings={[]} bookingParticipants={[]} agencies={[]}
            dragState={null} onPointerDown={() => {}}
            overlay={<ProspectBars {...grid} roomId={id} items={[p]} prospects={prospects} suffix={suffix} />} />
        )
      })}
    </div>
  )
}

export function ProspectNights({ nights, totalDays, seasonStart }: { nights: Nightly; totalDays: number; seasonStart: Date }) {
  const { lang } = useLanguage()
  const t = i18n.prospects
  return (
    <>
      {([['left', t.rooms_left, t.rooms_left_title], ['ifAll', t.if_all, t.if_all_title]] as const).map(([key, label, title]) => (
        <div key={key} title={title[lang]} className="flex min-w-max border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800 text-xs">
          <div className="sticky left-0 z-10 shrink-0 w-20 px-2 py-2 text-xs font-bold bg-gray-100 dark:bg-gray-800 border-r border-gray-200 dark:border-gray-800 whitespace-nowrap">
            {label[lang]}
          </div>
          <div className="flex shrink-0" style={{ width: totalDays * CELL_W }}>
            {nights[key].map((n, i) => (
              <div key={i} title={`${title[lang]} — ${fmtDateShort(addDaysISO(toISODate(seasonStart), i))}`}
                className={`shrink-0 flex items-center justify-center font-semibold border-r border-r-gray-100 dark:border-r-gray-700 ${
                  n < 0 ? 'bg-red-600 text-white' : n === 0 ? 'bg-violet-200 dark:bg-violet-900 text-violet-900 dark:text-violet-100' : 'text-gray-600 dark:text-gray-300'}`}
                style={{ width: CELL_W }}>
                {n < 0 ? `−${-n}` : n}
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  )
}

/** Consecutive short nights read as one period: "20 Feb → 23 Feb". */
function shortPeriods(ifAll: number[], startISO: string): string {
  const out: string[] = []
  for (let i = 0; i < ifAll.length; i++) {
    if (ifAll[i] >= 0) continue
    const a = i
    while (ifAll[i + 1] < 0) i++
    const from = fmtDateShort(addDaysISO(startISO, a))
    out.push(i === a ? from : `${from} → ${fmtDateShort(addDaysISO(startISO, i))}`)
  }
  return out.join(', ')
}

export function ProspectControls({ prospects, nights, startISO }: { prospects: ProspectsState; nights: Nightly | null; startISO: string }) {
  const { lang } = useLanguage()
  const t = i18n.prospects
  // Nights already behind us are not something to act on.
  const past = Math.max(0, daysBetween(startISO, toISODate(new Date())))
  const ahead = nights ? nights.ifAll.map((n, i) => (i < past ? 0 : n)) : []
  const worst = Math.min(0, ...ahead)
  const skipped = prospects.dated.filter(p => !p.counted).map(p => p.name).join(', ')
  return (
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" role="switch" aria-checked={prospects.on}
          onClick={() => { prospects.setOn(!prospects.on); prospects.select(null) }}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-violet-400 dark:border-violet-700 bg-violet-50 dark:bg-violet-950/40 text-violet-800 dark:text-violet-200 text-sm font-semibold">
          <span className={`relative w-8 h-[18px] rounded-full transition-colors ${prospects.on ? 'bg-violet-600' : 'bg-gray-300 dark:bg-gray-600'}`}>
            <span className={`absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white transition-all ${prospects.on ? 'left-4' : 'left-0.5'}`} />
          </span>
          {t.switch_label[lang]}
        </button>
        {prospects.on && (
          <>
            <select value={prospects.filter} aria-label={t.filter_label[lang]}
              onChange={e => prospects.setFilter(e.target.value as 'all' | 'serious')}
              className="text-sm border border-gray-300 dark:border-gray-700 rounded-lg px-2 py-1.5 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200">
              <option value="all">{t.filter_all[lang]}</option>
              <option value="serious">{t.filter_serious[lang]}</option>
            </select>
            <button type="button" onClick={prospects.undo} disabled={!prospects.canUndo}
              className="px-3 py-1.5 rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 text-sm font-medium disabled:opacity-40">
              ↺ {t.btn_undo[lang]}
            </button>
          </>
        )}
      </div>
      {nights && (
        <p className="text-sm text-gray-700 dark:text-gray-300" aria-live="polite">
          {worst < 0
            ? <span className="font-semibold text-red-700 dark:text-red-400">{t.sum_short[lang].replace('{n}', String(-worst)).replace('{dates}', shortPeriods(ahead, startISO))}</span>
            : <span>{t.sum_ok[lang]}</span>}
          {skipped && <span>{` ${t.sum_not_counted[lang].replace('{names}', skipped)}`}</span>}
        </p>
      )}
    </div>
  )
}

export function ProspectLegend() {
  const { lang } = useLanguage()
  const t = i18n.prospects
  return (
    <>
      {([['plain', t.legend_prospect], ['two', t.legend_two], ['taken', t.legend_taken]] as const).map(([k, label]) => (
        <span key={k} className="flex items-center gap-1">
          <span className={`w-4 h-3 rounded-sm border inline-block ${LOOK[k].cls}`} style={LOOK[k].style} /> {label[lang]}
        </span>
      ))}
    </>
  )
}

export function UndatedProspects({ prospects }: { prospects: ProspectsState }) {
  const { lang } = useLanguage()
  if (prospects.undated.length === 0) return null
  return (
    <details className="mt-3 text-sm text-gray-700 dark:text-gray-300">
      <summary className="cursor-pointer font-medium py-1">{i18n.prospects.undated[lang].replace('{n}', String(prospects.undated.length))}</summary>
      <div className="flex flex-wrap gap-2 mt-2">
        {prospects.undated.map(p => (
          <button key={p.id} type="button" onClick={() => prospects.select(p.id)}
            className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:border-violet-500">
            {p.name}{p.pax ? ` · ${i18n.prospects.people[lang].replace('{n}', String(p.pax))}` : ''}{p.enquiry.arrival_month ? ` · ${p.enquiry.arrival_month}` : ''}
          </button>
        ))}
      </div>
    </details>
  )
}
