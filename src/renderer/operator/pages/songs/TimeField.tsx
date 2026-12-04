import { useEffect, useState } from 'react'
import { formatTime, parseTime } from '@shared/trim'

/** a time to type ("1:05.5"); a typo is said and undone, never guessed */
export function TimeField({ label, value, onCommit, onBad }: { label: string; value: number; onCommit: (v: number) => number; onBad: () => void }) {
  const [text, setText] = useState(formatTime(value))
  useEffect(() => setText(formatTime(value)), [value])
  const commit = () => {
    if (text === formatTime(value)) return
    const v = parseTime(text)
    if (v === undefined) {
      onBad()
      setText(formatTime(value))
      return
    }
    // where it really went (an edge can't pass the other one): shown even when that is where it already was
    setText(formatTime(onCommit(v)))
  }
  return (
    <input
      className="input"
      style={{ width: 78, height: 30, textAlign: 'center' }}
      aria-label={label}
      // while a time is being typed, Esc undoes it (the dialog's Esc waits — see Modal)
      data-own-escape={text !== formatTime(value) || undefined}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') {
          e.stopPropagation()
          setText(formatTime(value))
        }
      }}
    />
  )
}
