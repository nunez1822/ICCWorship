import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MediaItem } from '@shared/types'
import { canonicalUrl, extractYouTubeLink, type YtErrorCode, type YtJob, type YtMode, type YtPurpose } from '@shared/ytDownload'
import { refuseWhileReadOnly, useApp, youtubeDialogs, youtubeErrorText } from '../../store'
import { Modal } from '../../../components/ui'

const mb = (bytes = 0) => Math.round(bytes / 1e6)
/** "4:32" */
const clock = (sec?: number) => (sec === undefined ? '' : `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`)

/** what one more try can fix (the others need another link, another day, or an app update) */
const RETRY: YtErrorCode[] = ['offline', 'sign-in', 'failed', 'no-space', 'checksum', 'tools-busy']

/**
 * "From YouTube" (ADR 0009): paste a link, choose the video (its lyrics are on it) or only the music, download.
 * Main does the work (src/main/ytDownload.ts) and saves the media item; this only shows it. The window can be closed
 * while it runs: the download carries on, and the store announces the outcome. Opened again while one runs (the
 * page's pill), it follows that download and shows how it ended, like the window that started it.
 *
 * `lockMode="audio"` + `purpose="track"` + `forSong`: opened from a song's backing track window, which takes the
 * music on (`onDone`) as soon as it is in the library — only music downloaded for that song (another window's
 * download it happened to follow is announced by the store, and this window stays open for its own link).
 */
export function YouTubeModal(p: { onClose: () => void; lockMode?: YtMode; purpose?: YtPurpose; forSong?: string; onDone?: (item: MediaItem) => void }) {
  const { t } = useTranslation()
  const s = useApp()
  const purpose = p.purpose ?? 'library'
  const [link, setLink] = useState('')
  const [mode, setMode] = useState<YtMode | null>(p.lockMode ?? null)
  const [error, setError] = useState<YtErrorCode | null>(null)
  const [starting, setStarting] = useState(false)
  const mounted = useRef(true)
  /** this window saw a download running: it shows how that one ends (and the store doesn't toast it) */
  const watching = useRef(false)
  const openedAt = useRef(Date.now())
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (watching.current) youtubeDialogs.watching--
      watching.current = false
    }
  }, [])

  const parsed = extractYouTubeLink(link)
  const job: YtJob | null = s.youtube?.job ?? null
  const busy = starting || !!job
  const kind = mode === 'video' ? 'video' : 'audio'
  const existing = parsed.ok && mode ? s.media.find((m) => m.source === canonicalUrl(parsed.id) && m.kind === kind) : undefined
  const tools = s.youtube?.tools

  useEffect(() => {
    if (job && !watching.current) {
      watching.current = true
      youtubeDialogs.watching++
    }
  }, [job])

  const finished = (item: MediaItem | undefined) => {
    if (!mounted.current) return
    if (item && p.onDone) p.onDone(item)
    else p.onClose()
  }

  // how the download this window watched ended (also one started before it opened, from the page's pill)
  const last = s.youtube?.last
  useEffect(() => {
    if (!last || job || !watching.current || last.at < openedAt.current) return
    openedAt.current = last.at + 1 // once
    if (!last.ok) {
      if (last.code !== 'canceled') setError(last.code)
      return
    }
    // a window that takes the music on (a backing track) takes only what was downloaded for it
    if (p.onDone && (last.purpose !== purpose || last.forSong !== p.forSong)) return
    void useApp
      .getState()
      .reload('media')
      .then(() => finished(useApp.getState().media.find((m) => m.id === last.mediaId)))
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- on a new outcome only
  }, [last, job])

  const start = async (again = false) => {
    if (!parsed.ok || !mode || busy) return
    if (refuseWhileReadOnly()) return
    if (existing && !again) return
    setError(null)
    setStarting(true)
    try {
      // asked now, not from the last status: something may have gone live since this window opened
      const now = await window.api.youtube.status()
      if (now.serviceRunning && !window.confirm(t('youtube.duringService'))) return
      if (!watching.current) {
        watching.current = true // (a download that fails at once may never be seen running)
        youtubeDialogs.watching++
      }
      openedAt.current = Math.min(openedAt.current, Date.now())
      const r = await window.api.youtube.start({ link, mode, purpose, ...(p.forSong ? { forSong: p.forSong } : {}) })
      // a download that ran is followed above (youtube:progress); these never started one
      if (!r.ok && (r.code === 'bad-link' || r.code === 'busy' || r.code === 'tools-busy' || r.code === 'read-only') && mounted.current) setError(r.code)
    } catch {
      if (mounted.current) setError('failed')
    } finally {
      if (mounted.current) setStarting(false)
    }
  }

  /** "Windows blocked the tool": fetch the tools again, then try again */
  const toolsAgain = async () => {
    const r = await window.api.youtube.removeTools()
    if (!r.ok) {
      if (r.code === 'busy' || r.code === 'tools-busy') return setError(r.code)
      // a tools file still in use (a program still ending, antivirus): say that; the button stays, to try again
      s.toast(t('youtube.settings.removeFailed'), 'err', 10_000)
      return
    }
    await start(true)
  }

  const progress = job && <Progress job={job} />
  const showExisting = existing && !busy
  return (
    <Modal
      title={`▶️ ${t('youtube.title')}`}
      onClose={p.onClose}
      dismissable={!busy}
      footer={
        <>
          {/* (not while the finished file is being saved: it is kept then) */}
          {job && !job.saving && (
            <button className="btn" onClick={() => void window.api.youtube.cancel()}>
              ⏹ {t('common.cancel')}
            </button>
          )}
          <button className="btn" onClick={p.onClose}>
            {t('common.close')}
          </button>
          {!showExisting && (
            <button className="btn primary" disabled={!parsed.ok || !mode || busy} onClick={() => void start()}>
              ⬇ {t('youtube.download')}
            </button>
          )}
        </>
      }
    >
      <div className="col" style={{ gap: 14, minWidth: 460, maxWidth: 560 }}>
        <label className="col" style={{ gap: 6 }}>
          <b>{t('youtube.linkLabel')}</b>
          <input
            className="input"
            autoFocus
            value={link}
            disabled={busy}
            placeholder={t('youtube.linkPlaceholder')}
            onChange={(e) => {
              setLink(e.target.value)
              setError(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void start()
            }}
          />
          {parsed.ok ? (
            <span className="small" style={{ color: 'var(--ok)' }}>
              {t('youtube.linkOk')}
              {parsed.droppedList && <span className="muted"> · {t('youtube.droppedList')}</span>}
              {!mode && <span style={{ color: 'var(--text)' }}> · {t('youtube.chooseMode')}</span>}
            </span>
          ) : (
            parsed.reason !== 'empty' && (
              <span className="small" style={{ color: 'var(--warn)' }}>
                {t(`youtube.link.${parsed.reason}`)}
              </span>
            )
          )}
        </label>

        {!p.lockMode && (
          <div className="row" style={{ gap: 10, alignItems: 'stretch' }} role="radiogroup">
            {(['video', 'audio'] as const).map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={mode === m}
                disabled={busy}
                className={`btn ${mode === m ? 'primary' : ''}`}
                style={{
                  flex: 1,
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  padding: '10px 12px',
                  height: 'auto',
                  whiteSpace: 'normal',
                  textAlign: 'left'
                }}
                onClick={() => setMode(m)}
              >
                <b>{t(m === 'video' ? 'youtube.modeVideo' : 'youtube.modeAudio')}</b>
                <span className="small">{t(m === 'video' ? 'youtube.modeVideoHelp' : 'youtube.modeAudioHelp')}</span>
              </button>
            ))}
          </div>
        )}
        {mode === 'audio' && <div className="small muted">💡 {t('youtube.audioTip')}</div>}

        <div className="small muted col" style={{ gap: 4 }}>
          <span>⚖️ {t('youtube.permission')}</span>
          <span>🌐 {t('youtube.internet')}</span>
          {!!tools?.toFetch && !job && (
            // first time until a tool was ever installed (a cancelled first download only leaves partial files)
            <span>
              🧰{' '}
              {t(Object.keys(tools.versions).length ? 'youtube.toolsUpdate' : 'youtube.firstTime', { mb: Math.max(1, Math.round(tools.toFetch / 1e7) * 10) })}
            </span>
          )}
        </div>

        {showExisting && (
          <div className="card col" style={{ gap: 8, padding: 12 }}>
            <span>ℹ {t('youtube.already', { name: existing.name })}</span>
            <div className="row wrap" style={{ gap: 8 }}>
              <button
                className="btn primary"
                onClick={() => {
                  if (p.onDone) return p.onDone(existing)
                  useApp.setState({ page: 'media', focus: { page: 'media', id: existing.id } })
                  p.onClose()
                }}
              >
                {t(p.onDone ? 'youtube.useThis' : 'youtube.showIt')}
              </button>
              <button className="btn" onClick={() => void start(true)}>
                ⬇ {t('youtube.downloadAgain')}
              </button>
            </div>
          </div>
        )}

        {progress}
        {job && <div className="small muted">{t('youtube.keepsGoing')}</div>}

        {error && !busy && (
          <div className="card col" role="alert" style={{ gap: 8, padding: 12, borderColor: 'var(--warn)' }}>
            <span>⚠ {youtubeErrorText(error, purpose)}</span>
            {(RETRY.includes(error) || error === 'blocked') && (
              <div className="row">
                {error === 'blocked' ? (
                  <button className="btn" onClick={() => void toolsAgain()}>
                    🧰 {t('youtube.getToolsAgain')}
                  </button>
                ) : (
                  <button className="btn" onClick={() => void start(true)}>
                    ↻ {t('youtube.retry')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}

/** the running download: which step, the video's title and length, a bar, what's left */
export function Progress({ job }: { job: YtJob }) {
  const { t } = useTranslation()
  const pct = job.fraction !== undefined ? Math.round(job.fraction * 100) : undefined
  const label =
    job.phase === 'tools'
      ? job.total
        ? t('youtube.step.tools', { done: mb(job.bytes), total: mb(job.total) })
        : t('youtube.step.check') // checking the installed tools (once a session)
      : job.phase === 'download' && !job.fetchedTools
        ? t('youtube.step.downloadOnly') // no "step 2 of 2" when there was no step 1
        : t(`youtube.step.${job.phase}`)
  const eta =
    job.phase === 'download' && job.eta !== undefined ? (job.eta < 60 ? t('youtube.etaSoon') : t('youtube.etaMin', { count: Math.round(job.eta / 60) })) : ''
  return (
    <div className="col" style={{ gap: 6 }} aria-live="polite">
      <b>⏳ {label}</b>
      {job.title && (
        <span className="small">
          «{job.title}»{job.duration ? ` · ${clock(job.duration)}` : ''}
        </span>
      )}
      <div className="progress" style={{ cursor: 'default' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${pct ?? (job.phase === 'finish' ? 100 : 4)}%` }} />
      </div>
      <span className="small muted">
        {pct !== undefined ? `${pct}%` : ''}
        {eta ? ` · ${eta}` : ''}
      </span>
    </div>
  )
}
