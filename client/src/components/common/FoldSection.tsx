import { useState, type ReactNode } from 'react'

/** A titled section that starts folded (Options screens that get long: click the
 *  title to open). The fold state is not remembered on purpose — everything closed
 *  on arrival is the point (gui, 2026-12-09).
 *
 *  `action` stays visible when folded (e.g. "+ Add"); `alert` too, so a warning
 *  (a missing rate) is never hidden by the fold. */
interface Props {
  title: ReactNode
  /** Small grey figure after the title, e.g. the number of rows inside. */
  count?: number
  /** Always-visible text on the header, in red/amber. */
  alert?: ReactNode
  action?: ReactNode
  /** Keeps it open while true (an edit form started from `action`). */
  forceOpen?: boolean
  children: ReactNode
}

export default function FoldSection({ title, count, alert, action, forceOpen, children }: Props) {
  const [userOpen, setUserOpen] = useState(false)
  const open = userOpen || !!forceOpen
  return (
    <section>
      <div className={`flex flex-wrap items-center justify-between gap-2 ${open ? 'mb-4' : ''}`}>
        <button onClick={() => setUserOpen(!open)} aria-expanded={open}
          className="flex items-center gap-2 text-left hover:text-blue-600 dark:hover:text-blue-400">
          <span className="w-3 text-xs text-gray-400">{open ? '▾' : '▸'}</span>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-200">{title}</h2>
          {count !== undefined && <span className="text-xs font-normal text-gray-400 dark:text-gray-500">({count})</span>}
          {alert && <span className="text-xs font-medium text-red-600 dark:text-red-400">{alert}</span>}
        </button>
        {action}
      </div>
      {open && children}
    </section>
  )
}
