import { useEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { formatTime } from '@shared/trim'

/** something to drag on the picture: an edge of the part kept, a slide's start… */
export interface WaveMarker {
  id: string
  /** seconds */
  at: number
  /** a small tag at the top (a slide number); none = a plain edge */
  tag?: string
  /** what a screen reader says ("Start of the track", "Slide 3 starts") */
  name: string
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/**
 * The picture of a recording (the loudest moment of each slice, scaled to the loudest of all, so a quiet recording
 * still shows where the music starts), with markers to drag and a playhead. Clicking the picture elsewhere asks to
 * listen from there. Markers are sliders: Tab to one, then ← → move it a tenth of a second (Shift: a second) — those
 * keys stay with the marker, never reaching the slide shortcuts (they would move the projector).
 */
export function Waveform({
  peaks,
  seconds,
  label,
  markers,
  onMove,
  onSeek,
  playing,
  position,
  keep,
  fadeOutEnd,
  fadeSeconds = 3,
  height = 72
}: {
  peaks: Float32Array
  seconds: number
  label: string
  markers: WaveMarker[]
  /** a marker dragged or moved with the keys (the caller keeps it where it may be) */
  onMove: (id: string, at: number) => void
  /** the picture clicked away from a marker */
  onSeek: (at: number) => void
  /** something plays: the playhead follows `position()` */
  playing: boolean
  position: () => number | null
  /** the part kept: the rest is dimmed */
  keep?: [number, number]
  /** draw the music fading out over `fadeSeconds` before this second */
  fadeOutEnd?: number
  fadeSeconds?: number
  height?: number
}) {
  const box = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const drag = useRef<string | null>(null)
  const positionRef = useRef(position)
  positionRef.current = position

  // the playhead follows the sound (drawn straight on the element: no re-render 60 times a second)
  useEffect(() => {
    const el = head.current
    if (!el) return
    if (!playing) {
      el.style.display = 'none'
      return
    }
    let frame = 0
    const tick = () => {
      const now = positionRef.current()
      el.style.display = now === null ? 'none' : 'block'
      if (now !== null) el.style.left = `${(now / seconds) * 100}%`
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [playing, seconds])

  const timeAt = (clientX: number) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || !r.width) return 0
    return clamp(((clientX - r.left) / r.width) * seconds, 0, seconds)
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const grabbed = (e.target as HTMLElement).closest<HTMLElement>('[data-marker]')
    if (grabbed) {
      drag.current = grabbed.dataset.marker ?? null
      e.currentTarget.setPointerCapture(e.pointerId)
      e.preventDefault() // no text selection while dragging…
      grabbed.focus() // …but the arrow keys work on the marker just grabbed
      return
    }
    onSeek(timeAt(e.clientX))
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) onMove(drag.current, timeAt(e.clientX))
  }
  const up = () => {
    drag.current = null
  }
  const nudge = (m: WaveMarker, e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation() // never the next slide
      onSeek(m.at)
      return
    }
    const step = e.shiftKey ? 1 : 0.1
    const by = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : 0
    if (!by) return
    e.preventDefault()
    e.stopPropagation() // the marker's keys, not the slide shortcuts'
    onMove(m.id, m.at + by)
  }

  const W = peaks.length
  const shape = useMemo(() => {
    const loudest = peaks.reduce((a, v) => Math.max(a, v), 0) || 1
    const fade = (i: number) => {
      if (fadeOutEnd === undefined) return 1
      const x = (fadeOutEnd - ((i + 0.5) / peaks.length) * seconds) / fadeSeconds
      return x >= 1 || x < 0 ? 1 : 0.5 - 0.5 * Math.cos(Math.PI * x)
    }
    const h = (i: number) => Math.max(0.6, (peaks[i] / loudest) * 46 * fade(i))
    let top = 'M0 50'
    let bottom = ''
    for (let i = 0; i < peaks.length; i++) {
      top += ` L${i + 0.5} ${(50 - h(i)).toFixed(1)}`
      bottom = ` L${i + 0.5} ${(50 + h(i)).toFixed(1)}` + bottom
    }
    return `${top} L${peaks.length} 50${bottom} Z`
  }, [peaks, fadeOutEnd, fadeSeconds, seconds])
  const x = (s: number) => (s / seconds) * W

  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      title={label}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      style={{
        position: 'relative',
        height,
        borderRadius: 6,
        background: 'var(--panel-2)',
        border: '1px solid var(--border)',
        cursor: 'pointer',
        touchAction: 'none',
        userSelect: 'none',
        overflow: 'hidden'
      }}
    >
      <svg viewBox={`0 0 ${W} 100`} preserveAspectRatio="none" width="100%" height="100%" aria-hidden style={{ display: 'block' }}>
        <path d={shape} fill="var(--accent)" />
        {keep && (
          <>
            <rect x={0} y={0} width={x(keep[0])} height={100} fill="var(--panel-2)" opacity={0.8} />
            <rect x={x(keep[1])} y={0} width={Math.max(0, W - x(keep[1]))} height={100} fill="var(--panel-2)" opacity={0.8} />
          </>
        )}
      </svg>
      <div
        ref={head}
        style={{ position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, background: 'var(--live)', display: 'none', pointerEvents: 'none' }}
      />
      {markers.map((m) => (
        <div
          key={m.id}
          data-marker={m.id}
          role="slider"
          tabIndex={0}
          aria-label={m.name}
          aria-valuemin={0}
          aria-valuemax={Math.round(seconds * 10) / 10}
          aria-valuenow={Math.round(m.at * 10) / 10}
          aria-valuetext={formatTime(m.at)}
          title={`${m.name} · ${formatTime(m.at)}`}
          onKeyDown={(e) => nudge(m, e)}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: `${(m.at / seconds) * 100}%`,
            width: 16,
            marginLeft: -8,
            cursor: 'ew-resize',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center'
          }}
        >
          {m.tag && (
            <span
              style={{
                fontSize: 10,
                lineHeight: '14px',
                minWidth: 14,
                padding: '0 3px',
                borderRadius: 7,
                textAlign: 'center',
                background: 'var(--text)',
                color: 'var(--panel)',
                fontWeight: 700
              }}
            >
              {m.tag}
            </span>
          )}
          <div style={{ width: m.tag ? 2 : 3, flex: 1, background: 'var(--text)', borderRadius: 2 }} />
        </div>
      ))}
    </div>
  )
}
