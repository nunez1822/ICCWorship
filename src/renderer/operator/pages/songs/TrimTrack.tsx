import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { FADE_OUT_SECONDS, fitTrim, formatTime, MIN_KEEP_SECONDS, parseTime, type Trim } from '@shared/trim'
import { useApp } from '../../store'

type Pair = [Float32Array, Float32Array]
export type ClipPlayer = ReturnType<typeof useClipPlayer>

/** how much one listen plays: clicking the picture, "Hear the start", "Hear the end" */
const CLICK_SECONDS = 30
const START_SECONDS = 15
const END_SECONDS = 10

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/**
 * Backing track window → ✂ Start and end: a picture of the recording with the two edges to drag, the times to type,
 * and listening (click the picture, "Hear the start / end", "Start here" / "End here" while it plays). The audio
 * stays in the track worker; each listen asks it for a stretch.
 */
export function TrimEditor({
  seconds,
  peaks,
  trim,
  onChange,
  clip,
  excerpt,
  onError,
  beforePlay
}: {
  seconds: number
  peaks: Float32Array
  trim: Trim | undefined
  onChange: (t: Trim | undefined) => void
  clip: ClipPlayer
  excerpt: (from: number, to: number, trim?: Trim) => Promise<Pair>
  onError: (e: unknown) => void
  /** stop any other sound this window plays */
  beforePlay: () => void
}) {
  const { t } = useTranslation()
  const toast = useApp((s) => s.toast)
  const box = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const drag = useRef<'start' | 'end' | null>(null)
  const busy = useRef(false)
  const start = trim?.start ?? 0
  const end = trim?.end ?? seconds
  const fadeOut = !!trim?.fadeOut

  const set = (s: number, e: number, f = fadeOut) => onChange(fitTrim({ start: s, end: e, ...(f ? { fadeOut: true } : {}) }, seconds))
  /** move an edge (never closer than MIN_KEEP_SECONDS to the other); returns where it went */
  const setStart = (v: number) => {
    const s = clamp(v, 0, end - MIN_KEEP_SECONDS)
    set(s, end)
    return s
  }
  const setEnd = (v: number) => {
    const e = clamp(v, start + MIN_KEEP_SECONDS, seconds)
    set(start, e)
    return e
  }

  /** play seconds from…to (with the trim's fades when `asSaved`) */
  const play = async (from: number, to: number, asSaved: boolean) => {
    if (busy.current) return
    busy.current = true
    try {
      beforePlay()
      const pair = await excerpt(from, to, asSaved ? fitTrim(trim, seconds) : undefined)
      await clip.play(pair, from)
    } catch (e) {
      onError(e)
    } finally {
      busy.current = false
    }
  }

  // the playhead follows the sound (drawn straight on the element: no re-render 60 times a second)
  useEffect(() => {
    const el = head.current
    if (!el) return
    if (!clip.playing) {
      el.style.display = 'none'
      return
    }
    let frame = 0
    const tick = () => {
      const now = clip.now()
      el.style.display = now === null ? 'none' : 'block'
      if (now !== null) el.style.left = `${(now / seconds) * 100}%`
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [clip.playing, clip, seconds])

  const timeAt = (clientX: number) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || !r.width) return 0
    return clamp(((clientX - r.left) / r.width) * seconds, 0, seconds)
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const grabbed = (e.target as HTMLElement).closest<HTMLElement>('[data-edge]')
    if (grabbed) {
      drag.current = grabbed.dataset.edge === 'end' ? 'end' : 'start'
      e.currentTarget.setPointerCapture(e.pointerId)
      e.preventDefault() // no text selection while dragging…
      grabbed.focus() // …but the arrow keys work on the edge just grabbed
      return
    }
    const at = timeAt(e.clientX)
    void play(at, Math.min(seconds, at + CLICK_SECONDS), false)
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    const at = timeAt(e.clientX)
    if (drag.current === 'start') setStart(at)
    else setEnd(at)
  }
  const up = () => {
    drag.current = null
  }
  const nudge = (which: 'start' | 'end', e: KeyboardEvent) => {
    const step = e.shiftKey ? 1 : 0.1
    const by = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : 0
    if (!by) return
    e.preventDefault()
    if (which === 'start') setStart(start + by)
    else setEnd(end + by)
  }

  // the picture: one filled shape, the loudest sample of each slice above and below the middle line
  const W = peaks.length
  // (scaled to the loudest moment, so a quiet recording still shows where the music starts; the fade-out drawn in)
  const shape = useMemo(() => {
    const loudest = peaks.reduce((a, v) => Math.max(a, v), 0) || 1
    const fade = (i: number) => {
      if (!fadeOut) return 1
      const x = (end - ((i + 0.5) / peaks.length) * seconds) / FADE_OUT_SECONDS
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
  }, [peaks, fadeOut, end, seconds])

  if (!(seconds > MIN_KEEP_SECONDS)) return <div className="small muted">{t('track.trim.short')}</div>

  const x = (s: number) => (s / seconds) * W
  const edge = (which: 'start' | 'end') => {
    const v = which === 'start' ? start : end
    return (
      <div
        data-edge={which}
        role="slider"
        tabIndex={0}
        aria-label={t(which === 'start' ? 'track.trim.startHandle' : 'track.trim.endHandle')}
        aria-valuemin={0}
        aria-valuemax={Math.round(seconds * 10) / 10}
        aria-valuenow={Math.round(v * 10) / 10}
        aria-valuetext={formatTime(v)}
        onKeyDown={(e) => nudge(which, e)}
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: `${(v / seconds) * 100}%`,
          width: 16,
          marginLeft: -8,
          cursor: 'ew-resize',
          display: 'flex',
          justifyContent: 'center'
        }}
      >
        <div style={{ width: 3, background: 'var(--text)', borderRadius: 2 }} />
      </div>
    )
  }

  return (
    <div className="col" style={{ gap: 8 }}>
      <div
        ref={box}
        role="group"
        aria-label={t('track.trim.wave')}
        title={t('track.trim.wave')}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        style={{
          position: 'relative',
          height: 72,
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
          {/* the parts that are cut off, dimmed */}
          <rect x={0} y={0} width={x(start)} height={100} fill="var(--panel-2)" opacity={0.8} />
          <rect x={x(end)} y={0} width={Math.max(0, W - x(end))} height={100} fill="var(--panel-2)" opacity={0.8} />
        </svg>
        <div
          ref={head}
          style={{ position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, background: 'var(--live)', display: 'none', pointerEvents: 'none' }}
        />
        {edge('start')}
        {edge('end')}
      </div>

      {/* each edge's label, time and button stay together when the row wraps (longer Spanish labels) */}
      <div className="row wrap" style={{ alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div className="row" style={{ gap: 8 }}>
          <span className="small">{t('track.trim.start')}</span>
          <TimeField label={t('track.trim.start')} value={start} onCommit={setStart} onBad={() => toast(t('track.trim.badTime'), 'err')} />
          <button className="btn sm" onClick={() => void play(start, Math.min(end, start + START_SECONDS), true)} title={t('track.headphones')}>
            ▶ {t('track.trim.listenStart')}
          </button>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <span className="small">{t('track.trim.end')}</span>
          <TimeField label={t('track.trim.end')} value={end} onCommit={setEnd} onBad={() => toast(t('track.trim.badTime'), 'err')} />
          <button className="btn sm" onClick={() => void play(Math.max(start, end - END_SECONDS), end, true)} title={t('track.headphones')}>
            ▶ {t('track.trim.listenEnd')}
          </button>
        </div>
      </div>

      {clip.playing && (
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn sm" onClick={clip.stop}>
            ⏹ {t('track.stop')}
          </button>
          <button
            className="btn sm"
            onClick={() => {
              const now = clip.now()
              if (now !== null) setStart(now)
            }}
          >
            ⇤ {t('track.trim.startHere')}
          </button>
          <button
            className="btn sm"
            onClick={() => {
              const now = clip.now()
              if (now !== null) setEnd(now)
            }}
          >
            {t('track.trim.endHere')} ⇥
          </button>
        </div>
      )}

      <div className="row wrap" style={{ alignItems: 'center', gap: 8 }}>
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={fadeOut} onChange={(e) => set(start, end, e.target.checked)} />
          {t('track.trim.fadeOut')}
        </label>
        <span style={{ flex: 1 }} />
        {trim && (
          <button className="btn sm ghost" onClick={() => onChange(undefined)}>
            {t('track.trim.whole')}
          </button>
        )}
      </div>
      <div className="small muted">
        {t('track.trim.kept', { kept: formatTime(end - start), total: formatTime(seconds) })} {t('track.trim.help')}
      </div>
    </div>
  )
}

/** a time to type ("1:05.5"); a typo is said and undone, never guessed */
function TimeField({ label, value, onCommit, onBad }: { label: string; value: number; onCommit: (v: number) => number; onBad: () => void }) {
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

/**
 * Plays one stretch of the recording at a time (this computer's default output) and says where in the recording
 * the sound is, for the playhead and "Start here" / "End here".
 */
export function useClipPlayer() {
  const ctx = useRef<AudioContext | null>(null)
  const src = useRef<AudioBufferSourceNode | null>(null)
  const clock = useRef<{ when: number; from: number; length: number } | null>(null)
  const [playing, setPlaying] = useState(false)

  const stop = () => {
    const n = src.current
    src.current = null
    clock.current = null
    if (n) {
      n.onended = null
      try {
        n.stop()
      } catch {
        /* not started */
      }
    }
    setPlaying(false)
  }

  const play = async (pair: Pair, from: number) => {
    stop()
    if (!pair[0].length) return
    const c = (ctx.current ??= new AudioContext({ sampleRate: 48000 }))
    if (c.state === 'suspended') await c.resume()
    const b = c.createBuffer(2, pair[0].length, 48000)
    b.copyToChannel(pair[0] as Float32Array<ArrayBuffer>, 0)
    b.copyToChannel(pair[1] as Float32Array<ArrayBuffer>, 1)
    const n = c.createBufferSource()
    n.buffer = b
    n.connect(c.destination)
    const when = c.currentTime + 0.03
    n.start(when)
    n.onended = () => {
      if (src.current === n) stop()
    }
    src.current = n
    clock.current = { when, from, length: b.duration }
    setPlaying(true)
  }

  /** where in the recording the sound heard now is (seconds), or null when nothing plays */
  const now = (): number | null => {
    const c = ctx.current
    const k = clock.current
    if (!c || !k) return null
    // what is heard lags what is rendered by the output's delay
    return k.from + clamp(c.currentTime - k.when - (c.outputLatency || 0), 0, k.length)
  }

  /** the window closes: stop and let go of the audio device */
  const dispose = () => {
    stop()
    const c = ctx.current
    ctx.current = null
    if (c && c.state !== 'closed') void c.close().catch(() => {})
  }

  return { playing, play, stop, now, dispose }
}
