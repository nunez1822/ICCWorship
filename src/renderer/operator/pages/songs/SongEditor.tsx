import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { SectionType, Song, SongSection, Slide } from '@shared/types'
import { songName, songToSlides, uid } from '@shared/slides'
import { songToOpenLyrics } from '@shared/songImport'
import { breaksTiming, LINES_COMMON, linesOther, moveItem, nextSectionLabel, retype, sectionTypeOf, songOrder, withoutSection } from '@shared/songEditor'
import { DEFAULT_ITEM_TRACK } from '@shared/tracks'
import { canTranspose, keyName, songKey, transposeSong } from '@shared/transpose'
import { useApp } from '../../store'
import { showAdhoc, activePlan, syncPlanSummary, songEdited } from '../../liveControl'
import { usedInPlansNote } from '../../../lib/planRefs'
import { Field, Seg, confirmDel } from '../../../components/ui'
import { SlideView } from '../../../components/SlideView'
import { BackingTrackCard } from './BackingTrack'

const TYPES: SectionType[] = ['verse', 'chorus', 'pre', 'bridge', 'tag', 'intro', 'ending', 'other']
const ADD_TYPES: SectionType[] = ['verse', 'chorus', 'bridge', 'pre', 'tag']

type Tab = 'lyrics' | 'details' | 'track'
const TABS: Tab[] = ['lyrics', 'details', 'track']
/** the tab stays when the operator moves to another song in the list (doing the backing tracks of a whole list) */
let lastTab: Tab = 'lyrics'
/** a new or imported song opens on its words */
export function openOnLyrics(): void {
  lastTab = 'lyrics'
}

/**
 * The song editor (like ProPresenter's and Planning Center's): the words first, the song order as a colored bar at
 * the top, the details (author, copyright, CCLI) and the backing track in their own tabs. Every change saves at once.
 */
export function SongEditor({ song, onDeleted }: { song: Song; onDeleted: () => void }) {
  const { t } = useTranslation()
  const s = useApp()
  // sent here from elsewhere: Media's "Use as a song's backing track…" needs the track tab (its window opens there), the
  // Live page's song button the words; moving through the list keeps the last tab
  const [tab, setTabState] = useState<Tab>(() => {
    const f = s.focus
    if (f?.page === 'songs' && f.id === song.id) return f.track ? 'track' : 'lyrics'
    return lastTab
  })
  const setTab = (x: Tab) => {
    lastTab = x
    setTabState(x)
  }
  const save = (patch: Partial<Song>) => {
    void s.save('songs', { ...song, ...patch, updatedAt: Date.now() })
    songEdited(song.id) // live on screen? refresh it in place
  }
  /** a change to the slides' layout (order, names, lines): if it makes the recorded timing stop fitting, say so now */
  const saveLayout = (patch: Partial<Song>) => {
    const breaks = breaksTiming(song, patch, s.settings.ccliLicense)
    save(patch)
    if (breaks) s.toast(t('songs.timingBroken'), 'info', 10_000)
  }
  /** ← → move between the tabs (and stay out of the slide shortcuts) */
  const tabKeys = (e: KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]
    setTab(next)
    requestAnimationFrame(() => document.getElementById(`song-tab-${next}`)?.focus())
  }
  const slides = useMemo(() => songToSlides(song, { ccliLicense: s.settings.ccliLicense }), [song, s.settings.ccliLicense])

  const addToPlan = async () => {
    const plan = activePlan()
    if (!plan) return s.toast(t('songs.noActivePlan'), 'err')
    await s.save('plans', {
      ...plan,
      // a song with a backing track plays it in this service (switch it off in the item's options)
      items: [
        ...plan.items,
        { id: uid(), type: 'song', title: songName(song), refId: song.id, durationMin: 5, ...(song.track ? { track: DEFAULT_ITEM_TRACK } : {}) }
      ],
      updatedAt: Date.now()
    })
    void syncPlanSummary()
    s.toast(t('songs.addedToPlan', { plan: plan.date ? `${plan.date} · ${plan.title}` : plan.title }))
  }
  const readOnly = !!s.dataStatus?.readOnly

  return (
    <div>
      <div className="page-head">
        <div className="grid2" style={{ flex: 1 }}>
          <Field label={t('songs.titleEn')}>
            <input className="input big" value={song.title} onChange={(e) => save({ title: e.target.value })} />
          </Field>
          <Field label={t('songs.titleEs')}>
            <input className="input big" value={song.titleEs || ''} onChange={(e) => save({ titleEs: e.target.value })} />
          </Field>
        </div>
      </div>
      <div className="row wrap" style={{ marginBottom: 6 }}>
        <ShowNow song={song} slides={slides} />
        <button className="btn" onClick={() => void addToPlan()}>
          ＋ {t('songs.addToPlan')}
        </button>
        <button
          className="btn"
          onClick={() =>
            void window.api.files
              .saveText(`${songName(song) || 'song'}.xml`, songToOpenLyrics(song), [{ name: 'OpenLyrics', extensions: ['xml'] }])
              .then((f) => f && s.toast(t('common.savedTo', { file: f })))
          }
        >
          ⬆ {t('songs.export')}
        </button>
        <span style={{ flex: 1 }} />
        <span className="small" style={{ color: readOnly ? 'var(--warn)' : 'var(--muted)' }} role="status">
          {readOnly ? `⚠ ${t('songs.notSaved')}` : `✓ ${t('songs.autoSaved')}`}
        </span>
        <button
          className="btn ghost"
          onClick={async () => {
            // its backing track file is deleted with it: say so (it can't be brought back from an automatic backup)
            const trackNote = song.track ? '\n\n' + t('songs.confirmDeleteTrack') : ''
            if (!confirmDel(t('songs.confirmDelete', { title: songName(song) }) + trackNote + usedInPlansNote(s.plans, song.id, t))) return
            await s.remove('songs', song.id)
            onDeleted()
          }}
        >
          🗑️ {t('common.delete')}
        </button>
      </div>

      <div className="tabs" role="tablist" style={{ marginBottom: 14 }}>
        {TABS.map((x, i) => (
          <button
            key={x}
            id={`song-tab-${x}`}
            role="tab"
            aria-selected={tab === x}
            aria-controls="song-tab-panel"
            tabIndex={tab === x ? 0 : -1}
            className={tab === x ? 'on' : ''}
            onClick={() => setTab(x)}
            onKeyDown={(e) => tabKeys(e, i)}
          >
            {x === 'lyrics' ? `🎤 ${t('songs.tabLyrics')}` : x === 'details' ? `ℹ ${t('songs.tabDetails')}` : `🎵 ${t('track.title')}${song.track ? ' ✓' : ''}`}
          </button>
        ))}
      </div>

      <div id="song-tab-panel" role="tabpanel" aria-labelledby={`song-tab-${tab}`}>
        {tab === 'lyrics' && <Lyrics song={song} slides={slides} save={save} saveLayout={saveLayout} />}
        {tab === 'details' && <Details song={song} save={save} />}
        {tab === 'track' && <BackingTrackCard song={song} />}
      </div>
    </div>
  )
}

/** ● Show now, and (with a backing track) a ▾ menu with "Show with track": one red button in the editor, not two */
function ShowNow({ song, slides }: { song: Song; slides: Slide[] }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const show = (withTrack: boolean) => {
    setOpen(false)
    void showAdhoc({
      title: songName(song),
      type: 'song',
      slides,
      songId: song.id,
      ...(withTrack && song.track ? { track: { src: song.track.url, volume: 1 } } : {})
    })
  }
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const items = () => [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    items()[0]?.focus()
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const left = (e: FocusEvent) => !box.current?.contains(e.relatedTarget as Node | null) && setOpen(false)
    // the menu's keys stay in the menu — Esc there would clear the screen, ↓ / Space would move the slides
    const keys = (e: globalThis.KeyboardEvent) => {
      const list = items()
      const at = list.indexOf(document.activeElement as HTMLElement)
      const go = (i: number) => list[(i + list.length) % list.length]?.focus()
      if (e.key === 'Escape') {
        setOpen(false)
        toggle.current?.focus()
      } else if (e.key === 'ArrowDown') go(at + 1)
      else if (e.key === 'ArrowUp') go(at - 1)
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(list.length - 1)
      else if ((e.key === ' ' || e.key === 'Enter') && at >= 0) list[at].click()
      else return
      e.stopPropagation()
      e.preventDefault()
    }
    document.addEventListener('pointerdown', away)
    box.current?.addEventListener('focusout', left)
    window.addEventListener('keydown', keys, true)
    const el = box.current
    return () => {
      document.removeEventListener('pointerdown', away)
      el?.removeEventListener('focusout', left)
      window.removeEventListener('keydown', keys, true)
    }
  }, [open])
  return (
    <div ref={box} className="row" style={{ gap: 0, position: 'relative' }}>
      <button className="btn live" style={song.track ? { borderTopRightRadius: 0, borderBottomRightRadius: 0 } : undefined} onClick={() => show(false)}>
        ● {t('common.showNow')}
      </button>
      {song.track && (
        <button
          ref={toggle}
          className="btn live"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t('songs.showOptions')}
          title={t('songs.showOptions')}
          style={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0, paddingInline: 9, borderLeft: '1px solid rgba(0,0,0,0.3)' }}
          onClick={() => setOpen((o) => !o)}
        >
          ▾
        </button>
      )}
      {open && (
        <div role="menu" className="card" style={{ position: 'absolute', top: '100%', left: 0, marginTop: 4, zIndex: 30, padding: 4, minWidth: 230 }}>
          <button role="menuitem" className="btn ghost" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => show(false)}>
            ● {t('songs.showLyricsOnly')}
          </button>
          <button role="menuitem" className="btn ghost" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => show(true)}>
            🎵 {t('track.showWithTrack')}
          </button>
        </div>
      )}
    </div>
  )
}

/** The song order: the sections as sung, as colored chips — drag (or Shift+← →) to reorder, × to take one out. */
function SongOrder({ song, save }: { song: Song; save: (p: Partial<Song>) => void }) {
  // (save here is the editor's saveLayout: an order change can stop the recorded timing fitting)
  const { t } = useTranslation()
  const order = songOrder(song)
  const dragFrom = useRef<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const byId = new Map(song.sections.map((x) => [x.id, x]))
  /** a new order (nothing saved when it is the same: an "as written" song must not turn into a fixed order) */
  const setOrder = (next: string[]) => {
    if (next.length === order.length && next.every((id, i) => id === order[i])) return
    save({ arrangement: next })
  }
  const drop = (e: DragEvent, to: number) => {
    if (dragFrom.current === null) return // not one of our chips (text dragged from the lyrics or another program)
    e.preventDefault()
    setOver(null)
    setOrder(moveItem(order, dragFrom.current, to))
    dragFrom.current = null
  }
  const keys = (e: KeyboardEvent, i: number) => {
    if (!e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    e.stopPropagation() // the chip's keys, not the slide shortcuts'
    const to = e.key === 'ArrowLeft' ? i - 1 : i + 1
    if (to < 0 || to >= order.length) return
    setOrder(moveItem(order, i, to))
    // keep the focus on the chip that moved
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-order-chip="${to}"]`)?.focus())
  }
  return (
    <div className="card" style={{ padding: '10px 12px', marginBottom: 14 }}>
      <div className="row wrap" style={{ gap: 6 }}>
        <b className="small" style={{ marginRight: 4 }} title={t('songs.orderHelp')}>
          {t('songs.order')}
        </b>
        {order.map((id, i) => {
          const sec = byId.get(id)
          return (
            <span
              key={`${id}-${i}`}
              className={`chip sec-${sec?.type ?? 'other'}${over === i ? ' drag-over' : ''}`}
              draggable
              onDragStart={(e) => {
                dragFrom.current = i
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => {
                if (dragFrom.current === null) return
                e.preventDefault()
                setOver(i)
              }}
              onDragLeave={() => setOver((o) => (o === i ? null : o))}
              onDrop={(e) => drop(e, i)}
              onDragEnd={() => {
                // a drag let go elsewhere (cancelled) must not move a chip on the next drop
                dragFrom.current = null
                setOver(null)
              }}
              style={{ cursor: 'grab', paddingRight: 2 }}
            >
              <button
                type="button"
                data-order-chip={i}
                className="chip-label"
                title={t('songs.orderChipHelp')}
                onClick={() => document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                onKeyDown={(e) => keys(e, i)}
              >
                {sec?.label || '?'}
              </button>
              <button
                type="button"
                className="chip-x"
                aria-label={t('songs.removeFromOrder', { label: sec?.label || '?' })}
                title={t('songs.removeFromOrder', { label: sec?.label || '?' })}
                onClick={() => setOrder(order.filter((_, j) => j !== i))}
                disabled={order.length === 1}
              >
                ×
              </button>
            </span>
          )
        })}
        <select
          className="select"
          style={{ height: 28, width: 'auto' }}
          value=""
          aria-label={t('songs.addToOrder')}
          onChange={(e) => e.target.value && setOrder([...order, e.target.value])}
        >
          <option value="">＋ {t('songs.addToOrder')}</option>
          {song.sections.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        {song.arrangement.length > 0 && (
          <button className="btn sm ghost" onClick={() => save({ arrangement: [] })} title={t('songs.resetOrderHelp')}>
            ↺ {t('songs.resetOrder')}
          </button>
        )}
      </div>
      <div className="small muted" style={{ marginTop: 6 }}>
        {t('songs.orderHelp')}
      </div>
    </div>
  )
}

function Lyrics({ song, slides, save, saveLayout }: { song: Song; slides: Slide[]; save: (p: Partial<Song>) => void; saveLayout: (p: Partial<Song>) => void }) {
  const { t } = useTranslation()
  const s = useApp()
  const theme = s.themes.find((x) => x.id === s.settings.defaultThemeId) || s.themes[0]
  const order = songOrder(song)
  const movable = canTranspose(song)
  const setSection = (id: string, patch: Partial<SongSection>) => save({ sections: song.sections.map((x) => (x.id === id ? { ...x, ...patch } : x)) })
  /** the chords in the lyrics and the Key field, a semitone up or down (the opposite button goes back exactly) */
  const transpose = (step: number) => {
    const key = songKey(song)
    const moved = transposeSong(song, step)
    if (!key || !moved) return
    save(moved)
    s.toast(t('songs.transposed', { key: keyName(key, step) }))
  }
  const remove = (sec: SongSection) => {
    // words would be lost: ask first (an empty section just goes)
    if ((sec.en.trim() || sec.es.trim()) && !confirmDel(t('songs.confirmDeleteSection', { label: sec.label }))) return
    saveLayout(withoutSection(song, sec.id))
  }
  const add = (type: SectionType) => {
    const sec: SongSection = { id: uid().slice(0, 8), type, label: nextSectionLabel(type, song.sections), en: '', es: '' }
    // a fixed order gets the new section at its end (from the order as sung: unknown ids in it are not kept)
    saveLayout({ sections: [...song.sections, sec], arrangement: song.arrangement.length ? [...songOrder(song), sec.id] : [] })
    requestAnimationFrame(() => document.getElementById(`sec-${sec.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
  }

  return (
    <>
      <SongOrder song={song} save={saveLayout} />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 320px', gap: 20 }}>
        <div>
          <div className="row wrap" style={{ marginBottom: 8, gap: 8 }}>
            <div className="section-title" style={{ flex: 1, margin: 0 }}>
              {t('songs.sections')}
            </div>
            <span className="small">{t('songs.key')}</span>
            <input
              className="input"
              style={{ width: 70, height: 30 }}
              aria-label={t('songs.key')}
              value={song.key || ''}
              onChange={(e) => save({ key: e.target.value })}
            />
            {[-1, 1].map((step) => (
              <button
                key={step}
                className="btn sm"
                disabled={!movable}
                onClick={() => transpose(step)}
                title={movable ? t(step < 0 ? 'songs.transposeDown' : 'songs.transposeUp') : t('songs.transposeNone')}
                aria-label={t(step < 0 ? 'songs.transposeDown' : 'songs.transposeUp')}
              >
                {step < 0 ? '▼' : '▲'}
              </button>
            ))}
            <span className="small muted" title={t('songs.chordsHelp')} style={{ cursor: 'help' }}>
              💡 {t('songs.chordsShort')} ⓘ
            </span>
          </div>
          {song.sections.map((sec, i) => (
            <div className={`section-card sec-${sec.type}`} key={sec.id} id={`sec-${sec.id}`}>
              <div className="sc-head">
                <select
                  className="select"
                  style={{ height: 28 }}
                  value={sec.type}
                  aria-label={t('songs.sectionType')}
                  onChange={(e) => {
                    const next = retype(sec, e.target.value as SectionType, song.sections)
                    saveLayout({ sections: song.sections.map((x) => (x.id === sec.id ? next : x)) })
                  }}
                >
                  {TYPES.map((ty) => (
                    <option key={ty} value={ty}>
                      {t(`sectionTypes.${ty}`)}
                    </option>
                  ))}
                </select>
                <input
                  className="input"
                  style={{ height: 28, width: 160 }}
                  value={sec.label}
                  aria-label={t('songs.sectionName')}
                  title={t('songs.sectionNameHelp')}
                  onChange={(e) => setSection(sec.id, { label: e.target.value })}
                />
                <span style={{ flex: 1 }} />
                <button className="btn sm ghost" title={t('songs.addToOrderHelp')} onClick={() => saveLayout({ arrangement: [...order, sec.id] })}>
                  ＋ {t('songs.addToOrderShort')}
                </button>
                <button
                  className="btn sm ghost"
                  disabled={i === 0}
                  aria-label={t('songs.moveUp')}
                  title={t('songs.moveUp')}
                  onClick={() => saveLayout({ sections: moveItem(song.sections, i, i - 1) })}
                >
                  ↑
                </button>
                <button
                  className="btn sm ghost"
                  disabled={i === song.sections.length - 1}
                  aria-label={t('songs.moveDown')}
                  title={t('songs.moveDown')}
                  onClick={() => saveLayout({ sections: moveItem(song.sections, i, i + 1) })}
                >
                  ↓
                </button>
                <button
                  className="btn sm ghost"
                  aria-label={t('songs.deleteSection', { label: sec.label })}
                  title={t('songs.deleteSection', { label: sec.label })}
                  onClick={() => remove(sec)}
                >
                  🗑
                </button>
              </div>
              <div className="sc-body">
                <div>
                  <span className="lang-tag">ENGLISH</span>
                  <textarea
                    className="textarea"
                    style={{ width: '100%' }}
                    rows={Math.max(4, sec.en.split('\n').length + 1)}
                    value={sec.en}
                    aria-label={t('songs.lyricsIn', { label: sec.label, lang: 'English' })}
                    onChange={(e) => setSection(sec.id, { en: e.target.value })}
                  />
                </div>
                <div>
                  <span className="lang-tag">ESPAÑOL</span>
                  <textarea
                    className="textarea"
                    style={{ width: '100%' }}
                    rows={Math.max(4, sec.es.split('\n').length + 1)}
                    value={sec.es}
                    aria-label={t('songs.lyricsIn', { label: sec.label, lang: 'Español' })}
                    onChange={(e) => setSection(sec.id, { es: e.target.value })}
                  />
                </div>
              </div>
            </div>
          ))}
          <div className="row wrap">
            <span className="small muted">{t('songs.addSection')}</span>
            {ADD_TYPES.map((ty) => (
              <button key={ty} className={`btn sm sec-${ty} sec-btn`} onClick={() => add(ty)}>
                ＋ {t(`sectionTypes.${ty}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="col" style={{ position: 'sticky', top: 0, alignSelf: 'start' }}>
          <div className="section-title">
            {t('item.preview')} · {slides.length} {t('item.slides', { count: slides.length })}
          </div>
          <div className="row wrap" style={{ gap: 6 }} title={t('songs.linesHelp')}>
            <span className="small">{t('songs.linesPerSlide')}</span>
            <Seg<string>
              label={t('songs.linesPerSlide')}
              value={String(song.linesPerSlide)}
              onChange={(v) => saveLayout({ linesPerSlide: +v })}
              options={LINES_COMMON.map((n) => ({ value: String(n), label: String(n) }))}
            />
            {/* every other number (1, 7–12): the old number box allowed them, and some songs use them */}
            <select
              className="select"
              style={{ height: 30, width: 'auto' }}
              aria-label={t('songs.linesMore')}
              value={LINES_COMMON.includes(song.linesPerSlide) ? '' : String(song.linesPerSlide)}
              onChange={(e) => e.target.value && saveLayout({ linesPerSlide: +e.target.value })}
            >
              <option value="">{t('songs.linesMore')}</option>
              {linesOther(song.linesPerSlide).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="col" style={{ maxHeight: 'calc(100vh - 300px)', overflow: 'auto', gap: 8 }}>
            {theme &&
              slides.map((sl, i) => (
                <div key={sl.id}>
                  <div className={`small muted sec-${sectionTypeOf(song, sl.group) ?? 'other'} sec-dot`} style={{ marginBottom: 2 }}>
                    {i + 1} · {sl.group}
                  </div>
                  <div className="monitor-frame">
                    <SlideView slide={sl} theme={theme} displayLang={s.live?.displayLang || 'both'} order={s.settings.bilingualOrder} thumb />
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>
    </>
  )
}

function Details({ song, save }: { song: Song; save: (p: Partial<Song>) => void }) {
  const { t } = useTranslation()
  // the text as typed: rebuilt from the saved list, "hymn," would lose its comma and a second tag couldn't be typed
  const [tagText, setTagText] = useState(song.tags.join(', '))
  return (
    <div className="col" style={{ gap: 14, maxWidth: 860 }}>
      <div className="grid2">
        <Field label={t('songs.author')}>
          <input className="input" value={song.author || ''} onChange={(e) => save({ author: e.target.value })} />
        </Field>
        <Field label={t('songs.copyright')}>
          <input className="input" value={song.copyright || ''} onChange={(e) => save({ copyright: e.target.value })} />
        </Field>
      </div>
      <div className="grid2">
        <Field label={t('songs.ccli')}>
          <input className="input" value={song.ccli || ''} onChange={(e) => save({ ccli: e.target.value })} />
        </Field>
        <Field label={t('songs.tags')}>
          <input
            className="input"
            value={tagText}
            onChange={(e) => {
              setTagText(e.target.value)
              save({
                tags: e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
              })
            }}
          />
        </Field>
      </div>
      <div className="small muted">{t('songs.detailsHelp')}</div>
    </div>
  )
}
