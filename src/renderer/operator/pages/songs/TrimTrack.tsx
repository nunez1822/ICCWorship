import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FADE_OUT_SECONDS, fitTrim, formatTime, MIN_KEEP_SECONDS, type Trim } from '@shared/trim'
import { useApp } from '../../store'
import { TimeField } from './TimeField'
import { Waveform } from './Waveform'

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
      const ticket = clip.ticket()
      const pair = await excerpt(from, to, asSaved ? fitTrim(trim, seconds) : undefined)
      await clip.play(pair, from, ticket)
    } catch (e) {
      onError(e)
    } finally {
      busy.current = false
    }
  }

  if (!(seconds > MIN_KEEP_SECONDS)) return <div className="small muted">{t('track.trim.short')}</div>

  return (
    <div className="col" style={{ gap: 8 }}>
      <Waveform
        peaks={peaks}
        seconds={seconds}
        label={t('track.trim.wave')}
        markers={[
          { id: 'start', at: start, name: t('track.trim.startHandle') },
          { id: 'end', at: end, name: t('track.trim.endHandle') }
        ]}
        onMove={(id, at) => (id === 'start' ? setStart(at) : setEnd(at))}
        onSeek={(at) => void play(at, Math.min(seconds, at + CLICK_SECONDS), false)}
        playing={clip.playing}
        position={clip.now}
        keep={[start, end]}
        fadeOutEnd={fadeOut ? end : undefined}
        fadeSeconds={FADE_OUT_SECONDS}
      />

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

/**
 * Plays one stretch of the recording at a time (this computer's default output) and says where in the recording
 * the sound is, for the playhead and "Start here" / "End here".
 */
export function useClipPlayer() {
  const ctx = useRef<AudioContext | null>(null)
  const src = useRef<AudioBufferSourceNode | null>(null)
  const clock = useRef<{ when: number; from: number; length: number } | null>(null)
  const [playing, setPlaying] = useState(false)
  /** bumped by every stop: a play asked for before it (its sound still on its way) is dropped */
  const gen = useRef(0)

  const stop = () => {
    gen.current++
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

  /** what to hand play() when the sound is fetched first: a Stop meanwhile cancels it */
  const ticket = () => gen.current
  const play = async (pair: Pair, from: number, asked = gen.current) => {
    if (asked !== gen.current) return
    stop()
    const mine = gen.current
    if (!pair[0].length) return
    const c = (ctx.current ??= new AudioContext({ sampleRate: 48000 }))
    if (c.state === 'suspended') await c.resume()
    if (mine !== gen.current) return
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

  return { playing, play, stop, now, dispose, ticket }
}
