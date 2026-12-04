import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PlanItem, Slide, Theme, Background } from '@shared/types'
import { formatClock, upcomingSlideIndex } from '@shared/slides'
import { useApp, t as tr } from '../store'
import * as live from '../liveControl'
import { buildItem } from '../../lib/buildSlides'
import { SlideView } from '../../components/SlideView'
import { TYPE_ICON, fmtMin, itemIcon } from '../../components/ui'
import { toMediaUrl } from '../../lib/media'
import { itemSourceMissing, playsTrack } from '../../lib/planRefs'
import { ReadyCheck } from '../ReadyCheck'
import { messageText } from '@shared/liveMessage'
import { cleanVolume, previewSeek } from '@shared/mediaVolume'

/** Replace every `{n}` placeholder in a message template. */
function fillTemplate(text: string, n: string): string {
  return text.replace(/\{n\}/g, n)
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

export function LivePage() {
  const { t } = useTranslation()
  const s = useApp()
  const plan = s.plans.find((p) => p.id === s.activePlanId)
  const liveSt = s.live
  const plans = useMemo(() => s.plans.filter((p) => !p.isTemplate).sort((a, b) => b.date.localeCompare(a.date)), [s.plans])
  const selected = plan?.items.find((i) => i.id === s.selectedItemId)
  const liveItemInPlan = liveSt && plan && liveSt.planId === plan.id ? liveSt.itemId : undefined
  const [readyCheck, setReadyCheck] = useState(false)

  return (
    <div className="live-page">
      {/* ----------------------- plan column ----------------------- */}
      <section className="live-col">
        <div className="col-head">
          <select className="select" style={{ flex: 1 }} value={s.activePlanId || ''} onChange={(e) => s.setActivePlan(e.target.value || undefined)}>
            {!plans.length && <option value="">{t('live.noPlans')}</option>}
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.date ? `${p.date} · ` : ''}
                {p.time && plans.filter((x) => x.date === p.date).length > 1 ? `${p.time} · ` : ''}
                {p.title}
              </option>
            ))}
          </select>
          <button className="btn sm" title={t('live.editPlan')} onClick={() => s.setPage('plans', s.activePlanId)}>
            ✏️
          </button>
          <button className="btn sm ready-btn" title={t('ready.button')} aria-label={t('ready.button')} onClick={() => setReadyCheck(true)}>
            ✅
          </button>
        </div>
        {readyCheck && <ReadyCheck onClose={() => setReadyCheck(false)} />}
        <div className="col-body">
          {!plan && (
            <div className="empty">
              <div className="big">🗓️</div>
              <p>{t('live.noPlanHelp')}</p>
              <button className="btn primary" onClick={() => s.setPage('plans')}>
                {t('live.createPlan')}
              </button>
            </div>
          )}
          {plan && !plan.items.length && (
            <div className="empty">
              <div className="big">📝</div>
              <p>{t('live.planEmpty')}</p>
              <button className="btn primary" onClick={() => s.setPage('plans', plan.id)}>
                {t('live.addItems')}
              </button>
            </div>
          )}
          {plan?.items.map((item, idx) => (
            <PlanRow
              key={item.id}
              item={item}
              index={idx}
              selected={item.id === s.selectedItemId}
              isLive={item.id === liveItemInPlan}
              onAir={item.id === liveItemInPlan && !!liveSt && (liveSt.slideIndex >= 0 || !!liveSt.video?.playing)}
              onSelect={() => s.selectItem(item.id)}
              onGo={() => void live.enqueue(() => live.goItem(idx))}
            />
          ))}
        </div>
        {plan && <PlanFooter />}
      </section>

      {/* ----------------------- slides column ----------------------- */}
      <section className="live-col" style={{ background: 'var(--bg)' }}>
        <SlidesColumn item={selected} />
      </section>

      {/* ----------------------- monitors & controls ----------------------- */}
      <section className="live-col">
        <Monitors />
        <Controls />
      </section>
    </div>
  )
}

function PlanRow(p: { item: PlanItem; index: number; selected: boolean; isLive: boolean; onAir: boolean; onSelect: () => void; onGo: () => void }) {
  const { item } = p
  const { t } = useTranslation()
  const missing = useApp((s) => itemSourceMissing(item, s))
  const music = useApp((s) => playsTrack(item, s.songs))
  const media = useApp((s) => s.media)
  const isHeader = item.type === 'header' && !item.slides?.length
  return (
    <div
      className={`plan-item ${p.selected ? 'sel' : ''} ${p.isLive ? 'live' : ''} ${isHeader ? 'header-row' : ''}`}
      onClick={p.onSelect}
      onDoubleClick={p.onGo}
      title={item.notes}
    >
      <span className="type-ico" title={music ? t('track.pill') : undefined}>
        {itemIcon(item, media)}
        {music && <span aria-label={t('track.pill')}>🎧</span>}
      </span>
      <div style={{ minWidth: 0 }}>
        <div className="ti">
          {missing && (
            <span title={t('plans.sourceMissing')} style={{ color: 'var(--warn)' }}>
              ⚠{' '}
            </span>
          )}
          {item.title}
        </div>
        {missing && (
          <div className="meta" style={{ color: 'var(--warn)' }}>
            {t('plans.sourceMissing')}
          </div>
        )}
        {(item.person || item.notes) && <div className="meta">{[item.person, item.notes].filter(Boolean).join(' · ')}</div>}
      </div>
      <div className="meta" style={{ textAlign: 'right' }}>
        {/* the live item: on air, or kept in place but cleared (Esc: Space puts it back) */}
        {p.isLive ? <span className={`pill ${p.onAir ? 'live' : ''}`}>{p.onAir ? t('top.onAir') : t('top.offAir')}</span> : fmtMin(item.durationMin)}
      </div>
    </div>
  )
}

function PlanFooter() {
  const { t } = useTranslation()
  const plan = live.activePlan()
  const total = (plan?.items || []).reduce((a, i) => a + (i.durationMin || 0), 0)
  return (
    <div className="col-head" style={{ borderTop: '1px solid var(--border)', borderBottom: 0 }}>
      <span className="small muted" style={{ flex: 1 }}>
        {plan?.items.length} {t('live.items', { count: plan?.items.length ?? 0 })} · {fmtMin(total)}
      </span>
      <button className="btn sm" onClick={() => void live.enqueue(() => live.nextItem())} title="Ctrl + →">
        {t('live.nextItem')} ⏭
      </button>
    </div>
  )
}

function SlidesColumn({ item }: { item?: PlanItem }) {
  const { t } = useTranslation()
  const s = useApp()
  const liveSt = s.live
  const [built, setBuilt] = useState<{ slides: Slide[]; theme?: Theme; background: Background | null; itemId: string } | null>(null)
  const [size, setSize] = useState(220)
  const isLiveItem = !!item && liveSt?.itemId === item.id
  const plan = live.activePlan()
  const index = plan && item ? plan.items.findIndex((i) => i.id === item.id) : -1
  // only the settings buildItem reads: the EN/ES/Both toggle also writes settings and must not rebuild
  const { defaultThemeId, ccliLicense } = s.settings

  // build preview slides for a selected item that is not live yet
  useEffect(() => {
    let cancel = false
    if (!item || isLiveItem) {
      setBuilt(null)
      return
    }
    buildItem(item, {
      songs: s.songs,
      media: s.media,
      presentations: s.presentations,
      themes: s.themes,
      settings: { defaultThemeId, ccliLicense },
      bibles: s.bibles,
      planDate: plan?.date
    }).then(
      (b) => {
        if (!cancel) setBuilt({ ...b, itemId: item.id })
      },
      (e: unknown) => {
        if (cancel) return
        console.error('preview build failed', e)
        setBuilt({ slides: [], background: null, itemId: item.id })
        useApp.getState().toast(tr('errors.previewFailed', { title: item.title }), 'err', 8000)
      }
    )
    return () => {
      cancel = true
    }
  }, [item, isLiveItem, s.songs, s.media, s.presentations, s.themes, defaultThemeId, ccliLicense, s.bibles, plan?.date])

  // what to show: live slides if the selected item (or nothing selected) is live
  const showLive = isLiveItem || (!item && !!liveSt && liveSt.slides.length > 0)
  // a preview built for a previously selected item must never show under this item's title:
  // clicking one of its thumbnails would send this item live at the other item's slide index
  const preview = built && item && built.itemId === item.id ? built : null
  const building = !showLive && !!item && !preview
  const slides = showLive ? liveSt!.slides : preview?.slides || []
  const theme = showLive ? liveSt!.theme : preview?.theme
  const bg = showLive ? liveSt!.background : preview?.background
  const title = showLive ? liveSt?.itemTitle : item?.title

  return (
    <>
      <div className="col-head">
        <h3 style={{ textTransform: 'none', fontSize: 15, color: 'var(--text)', letterSpacing: 0 }}>
          {item ? `${TYPE_ICON[item.type]} ` : ''}
          {title || t('live.selectItem')}
        </h3>
        <input type="range" min={150} max={360} value={size} onChange={(e) => setSize(+e.target.value)} title={t('live.thumbSize')} style={{ width: 90 }} />
        {item && item.type === 'song' && (
          <button className="btn sm" onClick={() => s.setPage('songs', item.refId)}>
            ✏️ {t('common.edit')}
          </button>
        )}
        {item && !isLiveItem && index >= 0 && (
          <button className="btn sm live" onClick={() => void live.enqueue(() => live.goItem(index))}>
            ● {t('live.goLive')}
          </button>
        )}
      </div>
      <div className="col-body" style={{ padding: 0 }}>
        {!slides.length && (
          <div className="empty">
            <div className="big">{building ? '⏳' : '👈'}</div>
            {building ? t('common.working') : item ? t('live.noSlides') : t('live.pickHelp')}
          </div>
        )}
        {theme && (
          <div className="slides-grid" style={{ ['--thumb' as string]: `${size}px` }}>
            {slides.map((sl, i) => {
              const on = showLive && liveSt!.slideIndex === i
              return (
                <div
                  key={sl.id}
                  className={`thumb ${on ? 'live' : ''}`}
                  onClick={() =>
                    showLive ? void live.enqueue(() => live.goSlide(i)) : index >= 0 ? void live.enqueue(() => live.goItem(index, i)) : undefined
                  }
                >
                  <div className="ratio">
                    <SlideView
                      slide={sl}
                      theme={theme}
                      background={bg}
                      displayLang={liveSt?.displayLang || 'both'}
                      order={liveSt?.bilingualOrder || 'es-first'}
                      thumb
                    />
                  </div>
                  <div className="cap">
                    {sl.group || (sl.kind === 'blank' ? '—' : '')}
                    <span className="num">{i + 1}</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}

/**
 * The live preview's copy of a video (muted) follows the projector: paused when it is paused, at the same place after
 * a seek, looping when it loops. Without this it played on by itself after Pause.
 */
function followProjector(el: HTMLVideoElement | null) {
  const { live: l, progress: p } = useApp.getState()
  const v = l?.video
  if (!el || !v || v.track) return
  el.loop = v.loop
  // paused on the projector: paused here, whatever state the element is in (pause() also stops a pending autoplay)
  if (!v.playing) el.pause()
  const at = p && !p.error && (!p.src || p.src === v.src) ? p.current : undefined
  // a jump still on its way reports the target as its position: don't start another one on top of it
  const to = el.readyState >= 1 && !el.seeking ? previewSeek(el.currentTime, at, v.playing) : undefined
  if (to !== undefined) el.currentTime = to
  if (v.playing && el.paused && !el.ended) void el.play().catch(() => {})
}

function Monitors() {
  const { t } = useTranslation()
  const l = useApp((s) => s.live)
  const settings = useApp((s) => s.settings)
  const preview = useRef<HTMLVideoElement | null>(null)
  // stable: a new callback each render would detach and re-attach the <video>
  const attachPreview = useCallback((el: HTMLVideoElement | null) => {
    preview.current = el
    if (!el) return
    el.autoplay = false // it plays when the projector plays (followProjector), never by itself
    followProjector(el)
    el.addEventListener('loadedmetadata', () => followProjector(el), { once: true })
  }, [])
  // the projector's position and the live video, read as they change (no re-render of the monitors for each report)
  useEffect(
    () =>
      useApp.subscribe((s, prev) => {
        if (s.progress !== prev.progress || s.live?.video !== prev.live?.video) followProjector(preview.current)
      }),
    []
  )
  if (!l?.theme) return null
  const cur = l.slideIndex >= 0 ? l.slides[l.slideIndex] : null
  // during a backing track's outro the next Space moves to the next item (see live.next)
  const nextIdx = l.outro ? -1 : upcomingSlideIndex(l)
  const nextSlide = nextIdx >= 0 ? l.slides[nextIdx] : null
  const nextItem = !nextSlide && l.itemIndex >= 0 ? l.planItems[l.itemIndex + 1] : undefined
  const msg = l.message && (!l.message.until || l.message.until > Date.now()) ? messageText(l.message, l.displayLang, l.bilingualOrder) : undefined
  return (
    <>
      <div className="monitor">
        <div className="monitor-label">
          <span className="dot live" /> {t('live.live')}
          <span style={{ flex: 1 }} />
          {l.layers.black && <span className="pill live">{t('live.black')}</span>}
          {l.layers.logo && <span className="pill gold">{t('live.logo')}</span>}
          {l.layers.clearText && <span className="pill warn">{t('live.textHidden')}</span>}
        </div>
        <div className="monitor-frame live">
          <SlideView
            slide={cur}
            theme={l.theme}
            background={l.background}
            displayLang={l.displayLang}
            order={l.bilingualOrder}
            layers={l.layers}
            message={msg}
            logoUrl={l.logoPath ? toMediaUrl(l.logoPath) : undefined}
            churchName={settings.churchName}
            videoRef={attachPreview}
          />
        </div>
      </div>
      <div className="monitor" style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 10, alignItems: 'center' }}>
        <div className="monitor-frame" style={{ borderWidth: 1 }}>
          {nextSlide ? (
            <SlideView slide={nextSlide} theme={l.theme} background={l.background} displayLang={l.displayLang} order={l.bilingualOrder} thumb />
          ) : (
            <div style={{ display: 'grid', placeItems: 'center', height: '100%', color: '#888', fontSize: 22 }}>⏭</div>
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="monitor-label" style={{ marginBottom: 2 }}>
            {t('live.next')}
          </div>
          <div className="small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {nextSlide ? nextSlide.group || `#${nextIdx + 1}` : nextItem ? `${TYPE_ICON[nextItem.type]} ${nextItem.title}` : t('live.endOfPlan')}
          </div>
          {cur?.notes && (
            <div className="small muted" style={{ marginTop: 4, maxHeight: 54, overflow: 'auto' }}>
              📝 {cur.notes}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

/** The operator's volume: one for every video, sound and backing track, kept where it is left (a setting). */
function VolumeSlider() {
  const { t } = useTranslation()
  const saved = useApp((s) => s.settings.mediaVolume)
  const setSettings = useApp((s) => s.setSettings)
  // while it moves, the slider shows where the hand is (the saved value arrives a moment later)
  const [moving, setMoving] = useState<number | null>(null)
  const done = () => setMoving(null)
  return (
    <>
      <span className="small muted">🔊</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={moving ?? cleanVolume(saved) ?? 1}
        aria-label={t('live.videoVolume')}
        title={t('live.volumeHelp')}
        onChange={(e) => {
          const mediaVolume = +e.target.value
          setMoving(mediaVolume)
          void setSettings({ mediaVolume })
        }}
        onPointerUp={done}
        onKeyUp={done}
        onBlur={done}
        style={{ flex: 1 }}
      />
    </>
  )
}

function Controls() {
  const { t } = useTranslation()
  const l = useApp((s) => s.live)
  const progress = useApp((s) => s.progress)
  const settings = useApp((s) => s.settings)
  const now = useNow(1000)
  const [msgText, setMsgText] = useState('')
  const [num, setNum] = useState('')
  const [stageText, setStageText] = useState('')
  if (!l) return null
  const plan = live.activePlan()
  const planned = plan?.items.find((i) => i.id === l.itemId)?.durationMin || 0
  const itemElapsed = l.itemStartedAt ? now - l.itemStartedAt : 0
  const serviceElapsed = l.serviceStartedAt ? now - l.serviceStartedAt : 0
  const over = planned > 0 && itemElapsed > planned * 60_000
  const lang = settings.uiLang
  // the video these controls act on (see live.videoSeek / videoSet)
  const videoSrc = l.video?.src

  const sendTemplate = (tpl: { en: string; es: string }) => {
    const fill = (s: string) => fillTemplate(s, num || '?')
    // both languages kept: the projector orders them as the screen language and bilingual order are when shown
    const bi = { en: fill(tpl.en), es: fill(tpl.es) }
    const text = messageText({ text: '', bi, seq: 0 }, l.displayLang, l.bilingualOrder)
    void live.enqueue(() => live.showMessage(text, bi))
  }

  return (
    <div className="controls">
      <div className="nav-big">
        <button className="btn lg" onClick={() => void live.enqueue(() => live.prev())} title="←">
          ◀ {t('live.prev')}
        </button>
        <button className="btn lg primary" onClick={() => void live.enqueue(() => live.next())} title={t('live.nextTip')}>
          {t('live.nextBtn')} ▶
        </button>
      </div>
      <div className="ctl-grid">
        <button className={`btn ${l.layers.black ? 'on live-on' : ''}`} onClick={() => void live.enqueue(() => live.toggleLayer('black'))}>
          ⬛ {t('live.black')} <span className="kbd">B</span>
        </button>
        <button className={`btn ${l.layers.clearText ? 'on' : ''}`} onClick={() => void live.enqueue(() => live.toggleLayer('clearText'))}>
          🔤 {t('live.clearText')} <span className="kbd">C</span>
        </button>
        <button className={`btn ${l.layers.logo ? 'on' : ''}`} onClick={() => void live.enqueue(() => live.toggleLayer('logo'))}>
          ✝ {t('live.logo')} <span className="kbd">L</span>
        </button>
        <button className="btn" onClick={() => void live.enqueue(() => live.clearAll())}>
          🧹 {t('live.clearAll')} <span className="kbd">Esc</span>
        </button>
      </div>

      {l.video && (
        <div className="card" style={{ padding: 12 }}>
          {/* stays up (unlike the toast) while the broken video is live */}
          {progress?.error && (
            <div className="small" role="alert" style={{ color: 'var(--live)', marginBottom: 8 }}>
              {t('live.videoError')}
            </div>
          )}
          {l.video.track && (
            <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>
              {t('track.label')}
            </div>
          )}
          {l.video.track && l.intro && (
            <div className="small" role="status" style={{ color: 'var(--gold, var(--warn))', marginBottom: 6 }}>
              {t('timing.introHint', { time: formatClock(Math.max(0, l.intro.firstAt - (progress?.current || 0)) * 1000) })}
            </div>
          )}
          {/* only while the music really plays (as the top bar): a finished or paused track leaves the room silent */}
          {l.video.track && l.outro && l.video.playing && (
            <div className="small" role="status" style={{ color: 'var(--gold, var(--warn))', marginBottom: 6 }}>
              {t('track.musicStill')}
            </div>
          )}
          {l.video.track && !l.video.playing && !(progress?.current && progress.current > 0) && !progress?.error && (
            <div className="small" role="status" style={{ color: 'var(--warn)', marginBottom: 6 }}>
              {t('track.paused')}
            </div>
          )}
          <div className="row" style={{ marginBottom: 8 }}>
            <button className="btn sm primary" onClick={() => void live.enqueue(() => live.videoToggle())}>
              {l.video.playing ? '⏸ ' + t('live.pause') : '▶ ' + t('live.play')}
            </button>
            <button className="btn sm" onClick={() => void live.enqueue(() => live.videoSeek(0, videoSrc))}>
              ⏮
            </button>
            {/* a backing track doesn't loop: the song ends with it (not rendered: `hidden` loses to .check's display) */}
            {!l.video.track && (
              <label className="check small">
                <input
                  type="checkbox"
                  checked={l.video.loop}
                  onChange={(e) => {
                    // read now: React resets the controlled box before the queued action runs
                    const loop = e.target.checked
                    void live.enqueue(() => live.videoSet({ loop }, videoSrc))
                  }}
                />{' '}
                {t('live.loop')}
              </label>
            )}
            <span style={{ flex: 1 }} />
            <span className="small" style={{ fontVariantNumeric: 'tabular-nums' }}>
              −{formatClock(((progress?.duration || 0) - (progress?.current || 0)) * 1000)}
            </span>
          </div>
          <div
            className="progress"
            role="slider"
            tabIndex={0}
            aria-label={t('live.seekBar')}
            title={t('live.seekBar')}
            aria-valuemin={0}
            aria-valuemax={Math.round(progress?.duration || 0)}
            aria-valuenow={Math.round(progress?.current || 0)}
            aria-valuetext={formatClock((progress?.current || 0) * 1000)}
            onClick={(e) => {
              const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect()
              if (!progress?.duration) return
              const to = ((e.clientX - r.left) / r.width) * progress.duration
              void live.enqueue(() => live.videoSeek(to, videoSrc))
            }}
            onKeyDown={(e) => {
              // the bar's own keys (focused with Tab): ← → seek 5 s, Home / End; never also the slide shortcuts
              const d = progress?.duration
              if (!d) return
              const cur = progress.current || 0
              const to = e.key === 'ArrowLeft' ? cur - 5 : e.key === 'ArrowRight' ? cur + 5 : e.key === 'Home' ? 0 : e.key === 'End' ? d - 1 : undefined
              if (to === undefined) return
              e.preventDefault()
              e.stopPropagation()
              const at = Math.max(0, Math.min(d, to))
              void live.enqueue(() => live.videoSeek(at, videoSrc))
            }}
          >
            <div style={{ width: `${progress?.duration ? (progress.current / progress.duration) * 100 : 0}%` }} />
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            {l.video.track && live.liveTimings(l) && (
              <label className="check small" title={t('timing.followHelp')}>
                <input
                  type="checkbox"
                  checked={!l.followOff}
                  onChange={(e) => {
                    const on = e.target.checked
                    void live.enqueue(() => live.setFollow(on))
                  }}
                />{' '}
                ⏱ {t('timing.follow')}
              </label>
            )}
            <VolumeSlider />
          </div>
        </div>
      )}

      <div className="timer-row">
        <div className="timer">
          <div className="lbl">{t('live.clock')}</div>
          <div className="val">{new Date(now).toLocaleTimeString(lang === 'es' ? 'es' : 'en', { hour: 'numeric', minute: '2-digit' })}</div>
        </div>
        <div className="timer" title={t('live.itemTimerTip')}>
          <div className="lbl">
            {t('live.item')} {planned ? `/ ${planned}m` : ''}
          </div>
          <div className={`val ${over ? 'over' : ''}`}>{l.itemStartedAt ? formatClock(itemElapsed) : '—'}</div>
        </div>
        <div className="timer" onDoubleClick={() => void live.enqueue(() => live.resetServiceTimer())} title={t('live.serviceTimerTip')}>
          <div className="lbl">{t('live.service')}</div>
          <div className="val">{l.serviceStartedAt ? formatClock(serviceElapsed) : '—'}</div>
        </div>
      </div>

      <div className="section-title">{t('live.messages')}</div>
      <div className="row">
        <input className="input" style={{ width: 70 }} placeholder="#" value={num} onChange={(e) => setNum(e.target.value)} />
        <div className="row wrap" style={{ gap: 6 }}>
          {settings.messageTemplates.map((tpl) => (
            <button key={tpl.id} className="btn sm" onClick={() => sendTemplate(tpl)} title={fillTemplate(lang === 'es' ? tpl.es : tpl.en, num || '…')}>
              {(lang === 'es' ? tpl.es : tpl.en)
                .replace(/[,:].*$/, '')
                .replace(/#?\{n\}/g, '')
                .trim()
                .slice(0, 24)}
            </button>
          ))}
        </div>
      </div>
      <div className="row">
        <input
          className="input"
          style={{ flex: 1 }}
          placeholder={t('live.customMessage')}
          value={msgText}
          onChange={(e) => setMsgText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && msgText.trim()) {
              const text = msgText.trim()
              void live.enqueue(() => live.showMessage(text))
              setMsgText('')
            }
          }}
        />
        <button
          className="btn sm"
          disabled={!msgText.trim()}
          onClick={() => {
            const text = msgText.trim()
            void live.enqueue(() => live.showMessage(text))
            setMsgText('')
          }}
        >
          {t('live.show')}
        </button>
        {l.message && (
          <button className="btn sm danger" onClick={() => void live.enqueue(() => live.clearMessage())}>
            ✕
          </button>
        )}
      </div>

      <div className="section-title">{t('live.stageMsg')}</div>
      <div className="row">
        <input
          className="input"
          style={{ flex: 1 }}
          placeholder={t('live.stagePlaceholder')}
          value={stageText}
          onChange={(e) => setStageText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            const text = stageText.trim()
            void live.enqueue(() => live.stageMessage(text))
          }}
        />
        <button
          className="btn sm"
          onClick={() => {
            const text = stageText.trim()
            void live.enqueue(() => live.stageMessage(text))
          }}
        >
          {t('live.send')}
        </button>
        {l.stageMessage && (
          <button className="btn sm danger" onClick={() => (void live.enqueue(() => live.stageMessage('')), setStageText(''))}>
            ✕
          </button>
        )}
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        {['wrap', 'slow', 'repeat', 'louder'].map((k) => (
          <button
            key={k}
            className="btn sm ghost"
            onClick={() => {
              const text = t(`stageQuick.${k}`)
              void live.enqueue(() => live.stageMessage(text))
            }}
          >
            {t(`stageQuick.${k}`)}
          </button>
        ))}
      </div>
      {l.itemNotes && (
        <div className="card small" style={{ padding: 10 }}>
          📝 {l.itemNotes}
        </div>
      )}
    </div>
  )
}
