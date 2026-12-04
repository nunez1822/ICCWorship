import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Song, VoicePreset } from '@shared/types'
import type { StereoCheck } from '@shared/vocalRemoval'
import { songName } from '@shared/slides'
import { useApp, isReadOnlyError, refuseWhileReadOnly, toastError, youtubeDialogs } from '../../store'
import { songEdited } from '../../liveControl'
import { Modal, Seg, confirmDel } from '../../../components/ui'
import { AUDIO_EXT, fileName, releaseAudio, toMediaUrl } from '../../../lib/media'
import { decodeAudio, MAX_MINUTES, readSource, TrackError, TrackJob, type TrackPhase } from '../../../lib/audioTrack'
import { slidesTimingKey, songToSlides } from '@shared/slides'
import { cleanSemitones, MAX_SEMITONES, NATURAL_SEMITONES } from '@shared/pitchShift'
import { canTranspose, keyName, songKey, transposeSong } from '@shared/transpose'
import { cleanTrim, fitTrim, formatTime, type Trim } from '@shared/trim'
import { TimingModal } from './TimingModal'
import { TrimEditor, useClipPlayer } from './TrimTrack'
import { YouTubeModal } from '../media/YouTubeModal'

/**
 * Song editor → Backing track: one compact row. A track is an instrumental the congregation sings with when there
 * are no musicians; it plays under the lyrics (through the projector window) when the song goes live.
 */
export function BackingTrackCard({ song }: { song: Song }) {
  const { t } = useTranslation()
  const s = useApp()
  // "Use as a song's backing track…" (Media page): open the track window at once, with that music loaded
  const [handed, setHanded] = useState(() => (s.focus?.page === 'songs' && s.focus.id === song.id ? s.focus.track : undefined))
  const [adding, setAdding] = useState(!!handed && !s.dataStatus?.readOnly)
  const [timing, setTiming] = useState(false)
  useEffect(() => {
    // taken: coming back to this song later must not open it again
    if (handed) useApp.setState({ focus: undefined })
  }, [handed])
  const [playing, setPlaying] = useState(false)
  const audio = useRef<HTMLAudioElement | null>(null)
  const track = song.track

  // stop the preview when the song changes or the editor closes
  useEffect(
    () => () => {
      releaseAudio(audio.current)
      audio.current = null
      setPlaying(false) // a replaced / removed track: the button says Listen again, not Stop
    },
    [track?.url]
  )

  const preview = () => {
    if (!track) return
    if (playing && audio.current) {
      audio.current.pause()
      setPlaying(false)
      return
    }
    const a = audio.current ?? new Audio(track.url)
    audio.current = a
    a.onended = () => setPlaying(false)
    a.onerror = () => {
      setPlaying(false)
      s.toast(t('errors.mediaUnplayable'), 'err')
    }
    void a
      .play()
      .then(() => setPlaying(true))
      .catch(() => setPlaying(false))
  }

  const remove = async () => {
    if (!track || !confirmDel(t('track.confirmRemove', { title: songName(song) }))) return
    audio.current?.pause()
    const cur = useApp.getState().songs.find((x) => x.id === song.id)
    if (!cur) return
    const { track: _old, ...rest } = cur
    try {
      await s.save('songs', { ...rest, updatedAt: Date.now() } as Song)
      await window.api.tracks.prune(song.id)
      songEdited(song.id)
      s.toast(t('track.removed'))
    } catch (e) {
      toastError(e)
    }
  }

  return (
    <>
      <div className="section-title" style={{ margin: '22px 0 8px' }}>
        🎵 {t('track.title')}
      </div>
      <div className="card row wrap" style={{ padding: 12, gap: 8 }}>
        {track ? (
          <>
            <button className="btn sm" onClick={preview} title={t('track.headphones')} aria-pressed={playing}>
              {playing ? `⏹ ${t('track.stop')}` : `▶ ${t('track.preview')}`}
            </button>
            <span style={{ minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={track.sourceName}>
              {track.sourceName || t('track.title')}
            </span>
            {track.vocalsRemoved && <span className="pill">{t('track.vocalsRemoved')}</span>}
            {!!cleanSemitones(track.semitones) && <span className="pill">{t('track.key.pill', { n: signed(cleanSemitones(track.semitones)) })}</span>}
            {cleanTrim(track.trim) && (
              <span
                className="pill"
                title={t('track.trim.pillHelp', { start: formatTime(cleanTrim(track.trim)!.start), end: formatTime(cleanTrim(track.trim)!.end) })}
              >
                ✂ {t('track.trim.pill')}
              </span>
            )}
            <TimingBadge song={song} />
            <button className="btn sm" onClick={() => refuseWhileReadOnly() || setTiming(true)} title={t('timing.recordHelp')}>
              ⏱ {t(track.timings ? 'timing.edit' : 'timing.record')}
            </button>
            <button className="btn sm" onClick={() => refuseWhileReadOnly() || setAdding(true)}>
              {t('track.replace')}
            </button>
            <button className="btn sm ghost" onClick={() => void remove()}>
              {t('track.remove')}
            </button>
          </>
        ) : (
          <>
            <span className="small muted" style={{ flex: 1 }}>
              {t('track.none')}
            </span>
            <button className="btn sm" onClick={() => refuseWhileReadOnly() || setAdding(true)}>
              ＋ {t('track.add')}
            </button>
          </>
        )}
      </div>
      {adding && (
        <AddTrackModal
          song={song}
          initialSource={handed}
          onClose={() => {
            setAdding(false)
            setHanded(undefined) // only for the first opening: Replace… later starts empty
          }}
        />
      )}
      {timing && track && <TimingModal song={song} onClose={() => setTiming(false)} />}
    </>
  )
}

/** "timing ✓" when recorded timing fits the song's slides, "timing out of date" after a layout change */
function TimingBadge({ song }: { song: Song }) {
  const { t } = useTranslation()
  const ccli = useApp((s) => s.settings.ccliLicense)
  const tr = song.track
  if (!tr?.timings) return null
  const slides = songToSlides(song, { ccliLicense: ccli })
  const ok = tr.timingsKey === slidesTimingKey(slides) && tr.timings.length === slides.length
  return (
    <span className="pill" style={ok ? undefined : { color: 'var(--warn)' }} title={ok ? t('timing.okHelp') : t('timing.oldHelp')}>
      {ok ? `⏱ ${t('timing.ok')}` : `⚠ ${t('timing.old')}`}
    </span>
  )
}

type Phase = { kind: 'pick' } | { kind: 'working'; label: string; fraction?: number }
/** "+2", "−1" */
const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`)
type Source = { path: string; name: string } | { url: string; name: string }
/** the loaded song in the worker, for one source (kept while the operator tries presets and listens) */
type Loaded = { key: string; job: TrackJob; channels: number; stereo: StereoCheck; peaks: Float32Array; seconds: number }
type Info = Pick<Loaded, 'channels' | 'stereo' | 'peaks' | 'seconds'>

const PRESETS: VoicePreset[] = ['less', 'normal', 'more', 'max']
const keyOf = (s: Source) => ('path' in s ? `p:${s.path}` : `u:${s.url}`)

function AddTrackModal({ song, onClose, initialSource }: { song: Song; onClose: () => void; initialSource?: Source }) {
  const { t } = useTranslation()
  const s = useApp()
  const audioItems = s.media.filter((m) => m.kind === 'audio')
  /** the song's track, when `src` is the file it was made from: Replace… then starts where that track is (its cut and
   *  its key — adjusting one must not undo the other) */
  const earlier = (src: Source | null) => (src && song.track && src.name === song.track.sourceName ? song.track : undefined)
  const earlierTrim = (src: Source | null) => cleanTrim(earlier(src)?.trim)
  const earlierKey = (src: Source | null) => cleanSemitones(earlier(src)?.semitones)
  const [source, setSource] = useState<Source | null>(initialSource ?? null)
  /** the part of the recording to keep (undefined = all of it) */
  const [trim, setTrim] = useState<Trim | undefined>(() => earlierTrim(initialSource ?? null))
  const [trimOpen, setTrimOpen] = useState(false)
  const [youtube, setYoutube] = useState(false)
  const [phase, setPhase] = useState<Phase>({ kind: 'pick' })
  const [mode, setMode] = useState<'choose' | 'voice'>('choose')
  const [preset, setPreset] = useState<VoicePreset>('normal')
  /** the key change asked for (0 = the file's own key) */
  const [semitones, setSemitones] = useState(() => earlierKey(initialSource ?? null))
  /** also move the song's chords and Key field by the same amount */
  const [alsoChords, setAlsoChords] = useState(false)
  const [info, setInfo] = useState<Info | null>(null)
  const loaded = useRef<Loaded | null>(null)
  /** the worker still being loaded (not in `loaded` yet), so Cancel can stop it too */
  const pending = useRef<TrackJob | null>(null)
  /** the window was closed: whatever is still running stops at its next step and changes nothing */
  const closed = useRef(false)
  const somethingLive = !!s.live && (s.live.slideIndex >= 0 || !!s.live.video?.playing)
  const ab = useAbPreview()
  const clip = useClipPlayer()

  /** stop everything this window started (worker, preview) */
  const shutDown = () => {
    closed.current = true
    pending.current?.cancel()
    pending.current = null
    loaded.current?.job.cancel()
    loaded.current = null
    ab.dispose()
    clip.dispose()
  }
  /** after each await: give up if the window was closed meanwhile */
  const stillOpen = () => {
    if (closed.current) throw new TrackError('canceled')
  }

  useEffect(
    () => shutDown,
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- on close only
    []
  )

  const working = phase.kind === 'working'
  const close = () => {
    if (working && !window.confirm(t('track.confirmCancel'))) return
    shutDown()
    onClose()
  }

  const pick = (src: Source | null) => {
    ab.stop()
    clip.stop()
    loaded.current?.job.dispose()
    loaded.current = null
    setInfo(null)
    setMode('choose')
    setTrimOpen(false)
    setTrim(earlierTrim(src))
    setSemitones(earlierKey(src))
    setAlsoChords(false)
    setSource(src)
  }

  // music downloaded for this song (its YouTube dialog, or the window, may have been closed while it ran): take it on.
  // Only this song's: a download started from another song's window is announced by the store instead.
  const openedAt = useRef(Date.now())
  const ytLast = s.youtube?.last
  useEffect(() => {
    youtubeDialogs.trackSongs.push(song.id)
    return () => {
      const i = youtubeDialogs.trackSongs.indexOf(song.id)
      if (i >= 0) youtubeDialogs.trackSongs.splice(i, 1)
    }
  }, [song.id])
  useEffect(() => {
    if (!ytLast?.ok || ytLast.purpose !== 'track' || ytLast.forSong !== song.id || ytLast.at < openedAt.current) return
    openedAt.current = ytLast.at + 1 // once
    // busy with another file (reading it, removing the voice, saving): that work keeps its file; the music waits in
    // the library list (never swapped in later, when the operator no longer expects it)
    if (phase.kind === 'working') {
      s.toast(t('track.youtubeLater', { title: ytLast.title }), 'ok', 10_000)
      return
    }
    setYoutube(false)
    pick({ url: toMediaUrl(ytLast.path), name: ytLast.title })
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- on a new download only
  }, [ytLast])

  const choose = async () => {
    const [p] = await window.api.files.open({ filters: [{ name: t('track.source'), extensions: AUDIO_EXT }] })
    if (p) pick({ path: p, name: fileName(p) })
  }

  const fail = (e: unknown) => {
    if (closed.current || (e instanceof TrackError && e.code === 'canceled')) return
    // main refused to store it (the data became read-only): say that, not "could not be made"
    if (isReadOnlyError(e)) {
      window.api.app.log('warn', 'backing track not made: read-only')
      toastError(e)
      onClose()
      return
    }
    const code = e instanceof TrackError ? e.code : 'failed'
    window.api.app.log('warn', `backing track not made: ${code}`)
    s.toast(t(`track.err.${code}`, { max: MAX_MINUTES }), 'err', 10_000)
    setPhase({ kind: 'pick' })
    // the worker may hold half-processed audio now: read the file again next time
    loaded.current?.job.dispose()
    loaded.current = null
  }

  /** read and decode the chosen file into a worker (once per file) */
  const load = async (src: Source): Promise<Loaded> => {
    if (loaded.current?.key === keyOf(src)) return loaded.current
    setPhase({ kind: 'working', label: t('track.reading') })
    const job = new TrackJob()
    pending.current = job
    try {
      const bytes = await readSource('path' in src ? { path: src.path } : { url: src.url })
      stillOpen()
      const decoded = await decodeAudio(bytes)
      stillOpen()
      const { stereo, peaks, seconds } = await job.load(decoded)
      stillOpen()
      const l: Loaded = { key: keyOf(src), job, channels: decoded.channels, stereo, peaks, seconds }
      loaded.current = l
      setInfo({ channels: l.channels, stereo, peaks, seconds })
      return l
    } catch (e) {
      job.dispose()
      throw e
    } finally {
      if (pending.current === job) pending.current = null
    }
  }

  /** encode (the part kept; removing the voice and changing the key if asked) → store → attach to the song; the old
   *  file goes once unused */
  const save = async (voice?: VoicePreset) => {
    if (!source) return
    ab.stop()
    clip.stop()
    try {
      const l = await load(source)
      const cut = fitTrim(trim, l.seconds)
      const label = (f: number, ph?: TrackPhase) =>
        t(ph === 'voice' ? 'track.voice.removing' : ph === 'key' ? 'track.key.changing' : 'track.encoding', { pct: Math.round(f * 100) })
      setPhase({ kind: 'working', label: label(0, voice ? 'voice' : semitones ? 'key' : 'encode'), fraction: 0 })
      const { ogg, removedRatio } = await l.job.encode((f, ph) => setPhase({ kind: 'working', label: label(f, ph), fraction: f }), voice, semitones, cut)
      // the audio in the worker is changed now: a second save reads the file again
      l.job.dispose()
      if (loaded.current === l) loaded.current = null
      stillOpen()
      const url = await window.api.tracks.save(song.id, ogg)
      if (closed.current) {
        await window.api.tracks.prune(song.id) // canceled while storing: the new file is not used by the song
        return
      }
      // the song as it is NOW (it may have been edited while the track was being made)
      const cur = useApp.getState().songs.find((x) => x.id === song.id)
      if (!cur) {
        await window.api.tracks.prune(song.id) // deleted meanwhile: don't leave the new file behind
        s.toast(t('track.songGone'), 'err')
        return onClose()
      }
      // the same file with the same cut keeps its length and timing (a key change keeps the speed; removing the voice
      // keeps the time): the recorded timing stays. Another file, or another cut, has other timing.
      const old = cur.track
      const sameTiming = !!old?.timings && old.sourceName === source.name && JSON.stringify(cleanTrim(old.trim) ?? null) === JSON.stringify(cut ?? null)
      const track = {
        url,
        sourceName: source.name,
        ...(voice ? { vocalsRemoved: true, preset: voice } : { vocalsRemoved: false }),
        ...(semitones ? { semitones } : {}),
        ...(cut ? { trim: cut } : {}),
        ...(sameTiming && old ? { timings: old.timings, timingsKey: old.timingsKey } : {})
      }
      // the chords follow the music when asked (the song as it is now), by the change from the track it replaces
      const key = songKey(cur)
      const moved = alsoChords && chordStep ? transposeSong(cur, chordStep) : null
      await s.save('songs', { ...cur, ...moved, track, updatedAt: Date.now() })
      await window.api.tracks.prune(song.id)
      songEdited(song.id)
      s.toast(t('track.saved'))
      if (moved && key) s.toast(t('songs.transposed', { key: keyName(key, chordStep) }))
      if (voice && removedRatio !== undefined && removedRatio < 0.02) s.toast(t('track.voice.little'), 'info', 12_000)
      if (voice && removedRatio !== undefined && removedRatio > 0.85) s.toast(t('track.voice.almostAll'), 'err', 12_000)
      onClose()
    } catch (e) {
      fail(e)
    }
  }

  /** "No — remove the voice": load the file and check it has real stereo before offering the settings */
  const startVoice = async () => {
    if (!source) return
    try {
      await load(source)
      stillOpen()
      setPhase({ kind: 'pick' })
      setMode('voice')
    } catch (e) {
      fail(e)
    }
  }

  /** the A/B sample: as the track will be, with the voice removed (`withVoice`) and / or in the new key */
  const listen = async (withVoice: boolean) => {
    if (ab.playing) return ab.stop()
    if (!source) return
    clip.stop()
    try {
      const l = await load(source)
      setPhase({ kind: 'working', label: t('track.voice.preparing') })
      const p = await l.job.preview(withVoice ? preset : undefined, semitones, fitTrim(trim, l.seconds))
      stillOpen()
      setPhase({ kind: 'pick' })
      await ab.play(p.original, p.processed)
    } catch (e) {
      fail(e)
    }
  }

  /** "Cut off the beginning or end…": the picture needs the decoded file */
  const openTrim = async () => {
    if (!source) return
    try {
      await load(source)
      stillOpen()
      setPhase({ kind: 'pick' })
      setTrimOpen(true)
    } catch (e) {
      fail(e)
    }
  }
  /** a stretch of the loaded recording, for the trim editor (read again if a failure let it go) */
  const excerpt = async (from: number, to: number, cut?: Trim) => {
    if (!source) throw new TrackError('canceled')
    const l = await load(source)
    stillOpen()
    // (read again after a failure: "Reading the file…" must give way to the editor again)
    setPhase((p) => (p.kind === 'working' ? { kind: 'pick' } : p))
    return l.job.excerpt(from, to, cut)
  }

  const canRemove = !!info && info.channels > 1 && info.stereo !== 'not-stereo'
  const key = songKey(song)
  /** how far the chords move: from the key the song's track for this file is in already (its chords followed it) */
  const chordStep = semitones - earlierKey(source)
  const changeKey = (n: number) => {
    ab.stop()
    setSemitones(Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, n)))
  }
  /** the A/B switch: the original against the track as it will be */
  const abSwitch = (withVoice: boolean) =>
    ab.playing && (
      <Seg<'original' | 'processed'>
        value={ab.hearing}
        onChange={ab.hear}
        options={[
          { value: 'original', label: t('track.voice.original') },
          { value: 'processed', label: t(withVoice ? (semitones ? 'track.key.withoutVoiceNewKey' : 'track.voice.without') : 'track.key.newKey') }
        ]}
      />
    )
  /** music downloaded from YouTube: most such recordings have singing (say how to remove it) */
  const fromYouTube =
    !!source && 'url' in source && s.media.some((m) => toMediaUrl(m.path) === source.url && !!m.source?.startsWith('https://www.youtube.com/'))
  return (
    <Modal title={`🎵 ${t('track.modalTitle')}`} onClose={close} dismissable={false}>
      <div className="col" style={{ gap: 14, minWidth: 480, maxWidth: 560 }}>
        <div className="col" style={{ gap: 6 }}>
          <b>{t('track.source')}</b>
          <div className="row wrap">
            <button className="btn" disabled={working} onClick={() => void choose()}>
              📂 {t('track.chooseFile')}
            </button>
            <button className="btn" disabled={working} onClick={() => setYoutube(true)}>
              {t('track.fromYouTube')}
            </button>
            {audioItems.length > 0 && (
              <select
                className="select"
                disabled={working}
                value={source && 'url' in source ? source.url : ''}
                onChange={(e) => {
                  const m = audioItems.find((x) => toMediaUrl(x.path) === e.target.value)
                  pick(m ? { url: toMediaUrl(m.path), name: m.name } : null)
                }}
                aria-label={t('track.fromLibrary')}
              >
                <option value="">{t('track.fromLibrary')}</option>
                {audioItems.map((m) => (
                  <option key={m.id} value={toMediaUrl(m.path)}>
                    🎧 {m.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          {source && <div className="small">🎧 {source.name}</div>}
          {fromYouTube && mode === 'choose' && <div className="small muted">ℹ {t('track.youtubeVoice', { button: t('track.removeVoice') })}</div>}
        </div>

        {source && !working && (
          <div className="col" style={{ gap: 6 }}>
            <b>✂ {t('track.trim.title')}</b>
            {trimOpen && info ? (
              <TrimEditor
                seconds={info.seconds}
                peaks={info.peaks}
                trim={trim}
                onChange={setTrim}
                clip={clip}
                excerpt={excerpt}
                onError={fail}
                beforePlay={ab.stop}
              />
            ) : (
              <div className="row wrap" style={{ alignItems: 'center' }}>
                {trim && (
                  <span className="small">
                    {t(trim.fadeOut ? 'track.trim.summaryFade' : 'track.trim.summary', { start: formatTime(trim.start), end: formatTime(trim.end) })}
                  </span>
                )}
                <button className="btn sm" onClick={() => void openTrim()}>
                  {t(trim ? 'track.trim.change' : 'track.trim.open')}
                </button>
                {trim && (
                  <button className="btn sm ghost" onClick={() => setTrim(undefined)}>
                    {t('track.trim.whole')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {source && !working && (
          <div className="col" style={{ gap: 6 }}>
            <b>🎼 {t('track.key.title')}</b>
            <div className="row wrap" style={{ alignItems: 'center' }}>
              <button
                className="btn sm"
                disabled={semitones <= -MAX_SEMITONES}
                onClick={() => changeKey(semitones - 1)}
                aria-label={t('track.key.lower')}
                title={t('track.key.lower')}
              >
                ▼
              </button>
              <span role="status" style={{ minWidth: 170, textAlign: 'center' }}>
                {semitones === 0 ? t('track.key.original') : t(semitones > 0 ? 'track.key.up' : 'track.key.down', { count: Math.abs(semitones) })}
              </span>
              <button
                className="btn sm"
                disabled={semitones >= MAX_SEMITONES}
                onClick={() => changeKey(semitones + 1)}
                aria-label={t('track.key.higher')}
                title={t('track.key.higher')}
              >
                ▲
              </button>
              {semitones !== 0 && (
                <button className="btn sm ghost" onClick={() => changeKey(0)}>
                  {t('track.key.reset')}
                </button>
              )}
              {semitones !== 0 && mode === 'choose' && (
                <>
                  <button className="btn sm" onClick={() => void listen(false)} title={t('track.headphones')}>
                    {ab.playing ? `⏹ ${t('track.stop')}` : `▶ ${t('track.voice.preview')}`}
                  </button>
                  {abSwitch(false)}
                </>
              )}
            </div>
            {Math.abs(semitones) > NATURAL_SEMITONES && (
              <div className="small" style={{ color: 'var(--warn)' }}>
                ⚠ {t('track.key.far')}
              </div>
            )}
            {chordStep !== 0 && canTranspose(song) && (
              <label className="row small" style={{ gap: 6 }}>
                <input type="checkbox" checked={alsoChords} onChange={(e) => setAlsoChords(e.target.checked)} />
                {key ? t('track.key.alsoChords', { from: keyName(key), to: keyName(key, chordStep) }) : t('track.key.alsoChordsNoKey')}
              </label>
            )}
            <div className="small muted">{t('track.key.help')}</div>
          </div>
        )}

        {source && !working && mode === 'choose' && (
          <div className="col" style={{ gap: 8 }}>
            <b>{t('track.question')}</b>
            <div className="row wrap">
              <button className="btn primary" onClick={() => void save()}>
                ✓ {t(semitones ? 'track.key.useAsIs' : 'track.useAsIs')}
              </button>
              <button className="btn" onClick={() => void startVoice()}>
                🎤✂ {t('track.removeVoice')}
              </button>
            </div>
            <div className="small muted">{t('track.useAsIsHelp')}</div>
            <div className="small muted">{t('track.removeVoiceHelp')}</div>
          </div>
        )}

        {source && !working && mode === 'voice' && info && (
          <div className="col" style={{ gap: 10 }}>
            <b>🎤✂ {t('track.removeVoice')}</b>
            {info.channels < 2 && (
              <div className="small" role="alert" style={{ color: 'var(--live)' }}>
                {t('track.voice.mono')}
              </div>
            )}
            {info.channels > 1 && info.stereo === 'not-stereo' && (
              <div className="small" role="alert" style={{ color: 'var(--live)' }}>
                {t('track.voice.notStereo')}
              </div>
            )}
            {canRemove && (
              <>
                {info.stereo === 'narrow' && (
                  <div className="small" style={{ color: 'var(--warn)' }}>
                    ⚠ {t('track.voice.narrow')}
                  </div>
                )}
                <div className="row wrap">
                  <span className="small">{t('track.voice.amount')}</span>
                  <Seg<VoicePreset>
                    value={preset}
                    onChange={(v) => {
                      ab.stop()
                      setPreset(v)
                    }}
                    options={PRESETS.map((p) => ({ value: p, label: t(`track.voice.${p}`) }))}
                  />
                </div>
                <div className="row wrap">
                  <button className="btn" onClick={() => void listen(true)} title={t('track.headphones')}>
                    {ab.playing ? `⏹ ${t('track.stop')}` : `▶ ${t('track.voice.preview')}`}
                  </button>
                  {abSwitch(true)}
                </div>
                <div>
                  <button className="btn primary" onClick={() => void save(preset)}>
                    ✓ {t('track.voice.save')}
                  </button>
                </div>
              </>
            )}
            <div className="small muted">{t('track.voice.limits')}</div>
            <div>
              <button
                className="btn sm ghost"
                onClick={() => {
                  ab.stop()
                  setMode('choose')
                }}
              >
                ← {t('track.voice.back')}
              </button>
            </div>
          </div>
        )}

        {working && (
          <div className="col" style={{ gap: 6 }} role="status">
            <div className="small">{phase.label}</div>
            <div className="progress">
              <div style={{ width: `${Math.round((phase.fraction ?? 0) * 100)}%` }} />
            </div>
            <div>
              <button className="btn sm" onClick={close}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}

        <div className="small muted">ℹ {t('track.notes')}</div>
        {somethingLive && (
          <div className="small" style={{ color: 'var(--warn)' }}>
            {t('track.liveWarning')}
          </div>
        )}
      </div>
      {youtube && (
        <YouTubeModal
          lockMode="audio"
          purpose="track"
          forSong={song.id}
          onClose={() => setYoutube(false)}
          onDone={(m) => {
            setYoutube(false)
            pick({ url: toMediaUrl(m.path), name: m.name })
          }}
        />
      )}
    </Modal>
  )
}

/**
 * The A/B preview: the original and the "without voice" excerpt start together, and the switch crossfades between
 * them in 10 ms — the same moment of the song, so the difference is easy to hear. Plays on this computer's default
 * output (the modal says to use headphones during a service).
 */
function useAbPreview() {
  const ctx = useRef<AudioContext | null>(null)
  const nodes = useRef<{ srcs: AudioBufferSourceNode[]; gains: GainNode[] } | null>(null)
  const [playing, setPlaying] = useState(false)
  const [hearing, setHearing] = useState<'original' | 'processed'>('processed')
  const hearingRef = useRef(hearing)
  hearingRef.current = hearing

  const stop = () => {
    for (const n of nodes.current?.srcs ?? []) {
      n.onended = null
      try {
        n.stop()
      } catch {
        /* not started */
      }
    }
    nodes.current = null
    setPlaying(false)
  }

  const apply = (which: 'original' | 'processed') => {
    const c = ctx.current
    const g = nodes.current?.gains
    if (!c || !g) return
    g[0].gain.setTargetAtTime(which === 'original' ? 1 : 0, c.currentTime, 0.003)
    g[1].gain.setTargetAtTime(which === 'processed' ? 1 : 0, c.currentTime, 0.003)
  }

  const play = async (original: [Float32Array, Float32Array], processed: [Float32Array, Float32Array]) => {
    stop()
    const c = (ctx.current ??= new AudioContext({ sampleRate: 48000 }))
    if (c.state === 'suspended') await c.resume()
    const buffer = (pair: [Float32Array, Float32Array]) => {
      const b = c.createBuffer(2, pair[0].length, 48000)
      b.copyToChannel(pair[0] as Float32Array<ArrayBuffer>, 0)
      b.copyToChannel(pair[1] as Float32Array<ArrayBuffer>, 1)
      return b
    }
    const when = c.currentTime + 0.05
    const srcs: AudioBufferSourceNode[] = []
    const gains: GainNode[] = []
    for (const [i, pair] of [original, processed].entries()) {
      const src = c.createBufferSource()
      src.buffer = buffer(pair)
      const g = c.createGain()
      g.gain.value = (i === 0) === (hearingRef.current === 'original') ? 1 : 0
      src.connect(g).connect(c.destination)
      src.start(when)
      srcs.push(src)
      gains.push(g)
    }
    srcs[0].onended = () => stop()
    nodes.current = { srcs, gains }
    setPlaying(true)
  }

  const hear = (which: 'original' | 'processed') => {
    setHearing(which)
    apply(which)
  }

  /** the window closes: stop and let go of the audio device */
  const dispose = () => {
    stop()
    const c = ctx.current
    ctx.current = null
    if (c && c.state !== 'closed') void c.close().catch(() => {})
  }

  return { playing, hearing, play, stop, hear, dispose }
}
