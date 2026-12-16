import { useState } from 'react'
import type { InputHTMLAttributes } from 'react'

// ── Numeric field that can be emptied ────────────────────────────────────────
// The old pattern `value={n} onChange={e => set(parseFloat(e.target.value) || 0)}`
// re-wrote the field the instant it was cleared (« 0 » or « 1 » came back, so
// typing 2 gave « 12 », and `|| 30` made a 0 % margin impossible).
// Here the TEXT is kept locally while typing; the number is pushed up as soon
// as it parses. An empty field pushes `empty` (default 0) but stays empty on
// screen until blur, when it shows the real value again.

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number
  onValue: (n: number) => void
  /** Number sent up while the field is empty. */
  empty?: number
  /** Whole numbers only (parseInt). */
  int?: boolean
  /** Show nothing (not « 0 ») when the value is 0 and the field is not being edited. */
  blankZero?: boolean
}

export default function NumInput({ value, onValue, empty = 0, int = false, blankZero = false, step, onBlur, ...rest }: Props) {
  const idle = (v: number) => (blankZero && v === 0 ? '' : String(v))
  const [text, setText] = useState(idle(value))

  const parse = (s: string): number => {
    if (s.trim() === '') return empty
    const n = int ? parseInt(s, 10) : parseFloat(s.replace(',', '.'))
    return Number.isFinite(n) ? n : empty
  }
  // The parent changed the value behind our back (reset, load, other field):
  // follow it, unless what is typed already means that number.
  const shown = parse(text) === value ? text : idle(value)

  return (
    <input
      {...rest}
      type="number"
      // `any`, never 0.01: the arrows then add 1 instead of a cent.
      step={step ?? (int ? 1 : 'any')}
      value={shown}
      onChange={e => {
        setText(e.target.value)
        onValue(parse(e.target.value))
      }}
      onBlur={e => { setText(idle(value)); onBlur?.(e) }}
    />
  )
}
