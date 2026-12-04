import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Song } from '@shared/types'
import { formatClock, slidesTimingKey, songName, songToSlides } from '@shared/slides'
import { cleanTimings } from '@shared/tracks'
import { cueAt, LEAD_IN_SECONDS, mergeTake, moveCue, tapTime } from '@shared/timing'
import { wavePeaks } from '@shared/trim'
import { useApp, toastError } from '../../store'
import { songEdited } from '../../liveControl'
import { Modal } from '../../../components/ui'
import { releaseAudio } from '../../../lib/media'
import { Waveform } from './Waveform'
import { TimeField } from './TimeField'

/** slices in the picture of the track */
const PEAK_BUCKETS = 800

type Phase = 'idle' | 'recording' | 'playback'

/**
 * When each slide starts in the backing track (like ProPresenter's Timeline, PowerPoint's Rehearse Timings): press
 * ⏺ Record and tap Space at the first word of each slide, with the lyrics in front of you like a teleprompter. The
 * times show on a picture of the music: drag one, type it, or press a slide's ⏺ to tap again from there (the slides
 * after keep their times). ▶ Play it back shows the lyrics changing by themselves before saving. Live, the lyrics
 * then follow the music.
 *
 * While this window is open it takes EVERY key the operator's shortcuts use (capture phase, before App sees them):
 * Space marking a slide must never also move the projector — even if a song is live right now.
 */
export function TimingModal({ song, onClose }: { song: Song; onClose: () => void }) {
  const { t } = useTranslation()
  const s = useApp()
  const track = song.track!
  const slides = useMemo(() => songToSlides(song, { ccliLicense: s.settings.ccliLicense }), [song, s.settings.ccliLicense])
  const fits = track.timingsKey === slidesTimingKey(slides) && track.timings?.length === slides.length
  const [marks, setMarks] = useState<number[]>(fits ? [...track.timings!] : [])
  const [phase, setPhase] = useState<Phase>('idle')
  const [playing, setPlaying] = useState(false)
  const [now, setNow] = useState(0)
  const [rate, setRate] = useState(1)
  const [wave, setWave] = useState<{ peaks: Float32Array; seconds: number } | 'failed' | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  /** the times before "Record from here", to keep the slides after the last tap (see mergeTake) */
  const take = useRef<number[]>([])
  /** the first slide this take records (← never takes back the times kept before it) */
  const fromRef = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const marksRef = useRef(marks)
  marksRef.current = marks
  const phaseRef = useRef(phase)
  phaseRef.current = phase

  useEffect(() => {
    const a = new Audio(track.url)
    audio.current = a
    a.onplay = () => setPlaying(true)
    a.onpause = () => setPlaying(false)
    a.onended = () => {
      if (phaseRef.current === 'recording') finish()
      else setPhase('idle')
    }
    a.onerror = () => s.toast(t('errors.mediaUnplayable'), 'err')
    return () => releaseAudio(a)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one player per open window
  }, [track.url])

  // the picture of the music, decoded at a low rate (a picture needs little: a 5-minute song is ~20 MB, not 110)
  useEffect(() => {
    let gone = false
    void (async () => {
      try {
        const r = await fetch(track.url)
        if (!r.ok) throw new Error('fetch')
        const b = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await r.arrayBuffer())
        const l = b.getChannelData(0)
        if (!gone) setWave({ peaks: wavePeaks(l, b.numberOfChannels > 1 ? b.getChannelData(1) : l, PEAK_BUCKETS), seconds: b.duration })
      } catch {
        window.api.app.log('warn', 'timing: track picture not drawn')
        if (!gone) setWave('failed')
      }
    })()
    return () => {
      gone = true
    }
  }, [track.url])

  // where the music is, ten times a second while it plays (the list and the big lyrics follow it)
  useEffect(() => {
    if (!playing) return
    const tick = setInterval(() => setNow(audio.current?.currentTime ?? 0), 100)
    return () => clearInterval(tick)
  }, [playing])

  const seconds = wave && wave !== 'failed' ? wave.seconds : audio.current?.duration || Math.max(60, (marks.at(-1) ?? 0) + 30)
  /** the slide on screen: while recording the last one tapped, while the music plays the one its time says */
  const cur = phase === 'recording' ? marks.length - 1 : playing ? cueAt(marks, now) : -2
  useEffect(() => {
    if (cur < 0) return
    list.current?.querySelector(`[data-slide="${cur}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [cur])

  const tap = () => {
    const a = audio.current
    if (!a || phaseRef.current !== 'recording') return
    const m = marksRef.current
    if (m.length >= slides.length) return
    const next = [...m, tapTime(m, a.currentTime)]
    setMarks(next)
    // the last slide: the recording is done (the music plays on, so the end can be heard)
    if (next.length === slides.length) {
      take.current = []
      setPhase('idle')
    }
  }
  const undo = () => setMarks((m) => (m.length > fromRef.current ? m.slice(0, -1) : m))

  // every shortcut key belongs to this window (see the comment above)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') return // the Modal / the browser handle these
      const el = e.target as HTMLElement | null
      if (phaseRef.current !== 'recording') {
        // a time being typed, or a marker's arrows: theirs (they keep them from the slide shortcuts themselves)
        if (el?.closest?.('input, textarea')) return
        // a dropdown (Speed) clicked with the mouse: the app would hand Space / ↓ to the live screen
        if (el?.closest?.('select')) return e.stopPropagation()
        if (el?.closest?.('[role="slider"]') && e.key.startsWith('Arrow')) return
        e.stopPropagation() // never to the live shortcuts
        // a focused button still works with Space / Enter; anything else does nothing here
        if (!el?.closest?.('button')) e.preventDefault()
        return
      }
      e.stopPropagation()
      e.preventDefault()
      if (e.repeat) return
      if ([' ', 'ArrowRight', 'ArrowDown', 'PageDown', 'Enter'].includes(e.key)) tap()
      else if (['Backspace', 'ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) undo()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- reads refs
  }, [])

  const playAt = (sec: number, speed = 1) => {
    const a = audio.current
    if (!a) return
    a.playbackRate = speed
    a.currentTime = Math.max(0, sec)
    setNow(a.currentTime)
    void a.play().catch(() => s.toast(t('errors.mediaUnplayable'), 'err'))
  }
  /** ⏺ Record (from slide 1) or a slide's ⏺: tap from that slide on; the slides before it keep their times */
  const record = (from: number) => {
    const m = marksRef.current
    take.current = m
    fromRef.current = from
    setMarks(m.slice(0, from))
    setPhase('recording')
    // from slide 1: the very beginning (the intro has no text); else a few seconds before, to catch the beat
    const at = from === 0 ? 0 : (m[from] ?? m[from - 1] ?? 0) - LEAD_IN_SECONDS
    playAt(at, rate)
  }
  const finish = () => {
    audio.current?.pause()
    // read now: the update below runs later, after take is emptied
    const before = take.current
    take.current = []
    setMarks((m) => mergeTake(m, before))
    setPhase('idle')
  }
  const playBack = () => {
    setPhase('playback')
    playAt(0)
  }
  const stop = () => {
    if (phaseRef.current === 'recording') return finish()
    audio.current?.pause()
    setPhase('idle')
  }

  const valid = marks.length === slides.length && !!cleanTimings(marks)
  const changed = JSON.stringify(marks) !== JSON.stringify(fits ? track.timings : [])
  const save = async () => {
    const timings = cleanTimings(marks)
    if (!timings || timings.length !== slides.length) return
    const cur = useApp.getState().songs.find((x) => x.id === song.id)
    if (!cur?.track) return onClose()
    try {
      await s.save('songs', { ...cur, track: { ...cur.track, timings, timingsKey: slidesTimingKey(slides) }, updatedAt: Date.now() })
      songEdited(song.id)
      s.toast(t('timing.saved'))
      onClose()
    } catch (e) {
      toastError(e)
    }
  }
  const clear = async () => {
    const cur = useApp.getState().songs.find((x) => x.id === song.id)
    if (!cur?.track) return onClose()
    const { timings: _t, timingsKey: _k, ...rest } = cur.track
    try {
      await s.save('songs', { ...cur, track: rest, updatedAt: Date.now() })
      songEdited(song.id)
      onClose()
    } catch (e) {
      toastError(e)
    }
  }
  const close = () => {
    if ((phase === 'recording' || changed) && !window.confirm(t('timing.confirmClose'))) return
    onClose()
  }

  const firstLine = (i: number) => {
    const sl = slides[i]
    return (sl?.text?.es || sl?.text?.en || '').split('\n')[0]
  }
  const twoLines = (i: number) => {
    const sl = slides[i]
    return (sl?.text?.es || sl?.text?.en || '').split('\n').slice(0, 2).join('\n')
  }
  const recording = phase === 'recording'
  const showing = recording || phase === 'playback'

  return (
    <Modal title={`⏱ ${t('timing.title')} — ${songName(song)}`} onClose={close} dismissable={false} wide>
      <div className="col" style={{ gap: 10 }}>
        <div className="small muted">
          {t('timing.help')} {t('track.headphones')}
        </div>
        {track.timings && !fits && (
          <div className="small" style={{ color: 'var(--warn)' }}>
            ⚠ {t('timing.oldHelp')}
          </div>
        )}

        {wave && wave !== 'failed' ? (
          <Waveform
            peaks={wave.peaks}
            seconds={wave.seconds}
            label={t('timing.wave')}
            markers={marks.map((at, i) => ({ id: String(i), at, tag: String(i + 1), name: t('timing.cue', { n: i + 1 }) }))}
            onMove={(id, at) => !recording && setMarks((m) => moveCue(m, +id, at, wave.seconds))}
            onSeek={(at) => !recording && playAt(at)}
            playing={playing}
            position={() => audio.current?.currentTime ?? null}
            height={64}
          />
        ) : (
          wave === 'failed' && <div className="small muted">{t('timing.waveFailed')}</div>
        )}

        <div className="row wrap" style={{ gap: 8 }}>
          <b style={{ fontVariantNumeric: 'tabular-nums' }}>
            {formatClock(now * 1000)} / {formatClock(seconds * 1000)}
          </b>
          {recording && <span className="pill live">⏺ {t('timing.recording')}</span>}
          <span style={{ flex: 1 }} />
          {showing || playing ? (
            <button className="btn" onClick={stop}>
              ⏹ {t('timing.stop')}
            </button>
          ) : (
            <>
              <button className="btn primary" onClick={() => record(0)}>
                ⏺ {t('timing.start')}
              </button>
              <button className="btn" disabled={!valid} onClick={playBack} title={t('timing.playBackHelp')}>
                ▶ {t('timing.playBack')}
              </button>
              <label className="check small" title={t('timing.speedHelp')}>
                {t('timing.speed')}
                <select className="select" value={rate} onChange={(e) => setRate(+e.target.value)}>
                  <option value={1}>100%</option>
                  <option value={0.75}>75%</option>
                </select>
              </label>
            </>
          )}
        </div>

        {/* the teleprompter: what is on screen now, big, and what the next tap shows */}
        {showing && (
          <div className="card" style={{ padding: '10px 14px' }} role="status">
            <div className="small muted">
              {t('timing.onScreen')} {cur >= 0 ? `${cur + 1} · ${slides[cur]?.group ?? ''}` : ''}
            </div>
            <div style={{ fontSize: 20, fontWeight: 600, whiteSpace: 'pre-line', minHeight: 52 }}>{cur < 0 ? `🎵 ${t('timing.intro')}` : twoLines(cur)}</div>
            {recording && (
              <div className="small" style={{ marginTop: 6 }}>
                {cur + 1 < slides.length ? (
                  <>
                    <span className="muted">{t('timing.nextPress', { n: cur + 2, total: slides.length })}</span> {firstLine(cur + 1)}
                  </>
                ) : (
                  <span className="muted">{t('timing.allMarked')}</span>
                )}
              </div>
            )}
          </div>
        )}
        {recording && <div className="small muted">{t('timing.keys')}</div>}

        <div ref={list} className="col" style={{ gap: 2, maxHeight: showing ? '28vh' : '42vh', overflow: 'auto' }}>
          {slides.map((sl, i) => {
            const at = marks[i]
            const here = i === cur
            return (
              <div
                key={sl.id}
                data-slide={i}
                className="row"
                style={{
                  gap: 6,
                  padding: '3px 6px',
                  borderRadius: 6,
                  background: here ? 'var(--panel-2)' : undefined,
                  outline: here ? '1px solid var(--accent)' : undefined
                }}
              >
                <span className="small" style={{ width: 22, textAlign: 'right', fontWeight: here ? 700 : undefined }}>
                  {i + 1}
                </span>
                {at !== undefined && !recording ? (
                  <TimeField
                    label={t('timing.startsAt', { n: i + 1 })}
                    value={at}
                    onCommit={(v) => {
                      const next = moveCue(marksRef.current, i, v, seconds)
                      setMarks(next)
                      return next[i]
                    }}
                    onBad={() => s.toast(t('track.trim.badTime'), 'err')}
                  />
                ) : (
                  <span className="small muted" style={{ width: 78, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>
                    {at !== undefined ? formatClock(at * 1000) : '—'}
                  </span>
                )}
                <span className="small muted" style={{ width: 80, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {sl.group}
                </span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{firstLine(i)}</span>
                {!showing && (
                  <>
                    <button
                      className="btn sm ghost"
                      disabled={at === undefined}
                      onClick={() => playAt((at ?? 0) - 2)}
                      aria-label={t('timing.listenSlide', { n: i + 1 })}
                      title={t('timing.listenHere')}
                    >
                      ▶
                    </button>
                    <button
                      className="btn sm ghost"
                      disabled={i > marks.length}
                      onClick={() => record(i)}
                      aria-label={t('timing.recordFromSlide', { n: i + 1 })}
                      title={t('timing.recordFrom', { s: LEAD_IN_SECONDS })}
                      style={{ color: i > marks.length ? undefined : 'var(--live)' }}
                    >
                      ⏺
                    </button>
                  </>
                )}
              </div>
            )
          })}
        </div>

        {!showing && (
          <div className="row wrap">
            <button className="btn primary" disabled={!valid || !changed} onClick={() => void save()}>
              ✓ {t('common.save')}
            </button>
            {!valid && marks.length > 0 && <span className="small muted">{t('timing.incomplete', { n: marks.length, total: slides.length })}</span>}
            <span style={{ flex: 1 }} />
            {track.timings && (
              <button className="btn ghost" onClick={() => void clear()}>
                {t('timing.clear')}
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
