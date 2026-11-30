import { create } from 'zustand'
import type { BibleVersionInfo, LiveState, MediaItem, Person, PrayerRequest, Presentation, ServicePlan, Settings, Song, Team, Theme } from '@shared/types'
import i18n from '../i18n'
import { localDate } from '@shared/dates'
import { loggableError } from '@shared/loggableError'
import { MAX_MINUTES, normalizeTrack } from '@shared/tracks'
import { MAX_LIBRARY_SECONDS, type YtLast, type YtStatus } from '@shared/ytDownload'
import { makeThumb } from '../lib/media'

export type Page = 'live' | 'plans' | 'songs' | 'bible' | 'media' | 'themes' | 'people' | 'reports' | 'settings'

type Coll = 'songs' | 'plans' | 'media' | 'presentations' | 'themes' | 'people' | 'teams' | 'prayer'

interface Toast {
  id: number
  text: string
  kind: 'ok' | 'err' | 'info'
  /** a button on the toast, e.g. "Download" for an update */
  action?: { label: string; run: () => void }
}

interface AppState {
  ready: boolean
  page: Page
  settings: Settings
  songs: Song[]
  plans: ServicePlan[]
  media: MediaItem[]
  presentations: Presentation[]
  themes: Theme[]
  people: Person[]
  teams: Team[]
  prayer: PrayerRequest[]
  bibles: BibleVersionInfo[]
  live: LiveState | null
  progress: LiveState['videoProgress']
  activePlanId?: string
  selectedItemId?: string
  outputOpen: boolean
  toasts: Toast[]
  /** request from another page to open an editor (e.g. edit song from Live). `track`: open the song's backing
   *  track window with this file (music downloaded from YouTube); `pickSong`: ask which song a media item is for */
  focus?: { page: Page; id: string; track?: { url: string; name: string }; pickSong?: boolean }
  /** songs from a YouTube link: the download running in main, or how the last one ended (see ytDownload.ts) */
  youtube: YtStatus | null

  load: () => Promise<void>
  setPage: (p: Page, focusId?: string) => void
  save: <T extends { id: string }>(c: Coll, item: T) => Promise<T>
  remove: (c: Coll, id: string) => Promise<void>
  reload: (c: Coll) => Promise<void>
  setSettings: (patch: Partial<Settings>) => Promise<void>
  refreshBibles: () => Promise<void>
  setActivePlan: (id?: string) => void
  selectItem: (id?: string) => void
  /** shows a toast; returns its id (for dismissToast) */
  toast: (text: string, kind?: Toast['kind'], ms?: number, action?: Toast['action']) => number
  /** closes a toast now (its button was used) */
  dismissToast: (id: number) => void
  /** readOnly: the data was written by a newer ICCWorship; nothing is saved this session */
  dataStatus?: { readOnly: boolean; newerSchema?: number; upgradeFailed?: boolean; locked?: boolean }
}

let toastId = 0
/** when each visible toast goes away, and its timer */
const toastTimers = new Map<number, { until: number; timer: ReturnType<typeof setTimeout> }>()

/** Tell the operator why a live video/image isn't showing: missing file or unplayable. */
export async function reportMediaProblem(url: string | undefined, toast: AppState['toast']): Promise<void> {
  if (!url?.startsWith('media://')) return
  const [st] = await window.api.files.mediaStatus([url])
  if (!st?.path) return
  toast(st.exists ? i18n.t('errors.mediaUnplayable') : i18n.t('errors.mediaMissing', { file: st.path }), 'err', 10_000)
}

/** Fill in missing fields so an incomplete record (older version, hand-edited backup,
 *  third-party import) can't crash the editor with e.g. `undefined.join`. */
function normalizeSong(x: Song): Song {
  return {
    ...x,
    title: x.title ?? '',
    tags: x.tags ?? [],
    sections: (x.sections ?? []).map((z) => ({ ...z, en: z.en ?? '', es: z.es ?? '' })),
    arrangement: x.arrangement ?? [],
    linesPerSlide: x.linesPerSlide || 4,
    // keeps fields it doesn't know (a newer version's), drops broken timing
    track: normalizeTrack(x.track)
  }
}
let listening = false

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  page: 'live',
  settings: undefined as unknown as Settings,
  songs: [],
  plans: [],
  media: [],
  presentations: [],
  themes: [],
  people: [],
  teams: [],
  prayer: [],
  bibles: [],
  live: null,
  progress: undefined,
  outputOpen: false,
  toasts: [],
  youtube: null,

  async load() {
    const api = window.api
    const [settings, songs, plans, media, presentations, themes, people, teams, prayer, bibles, live, out, youtube] = await Promise.all([
      api.settings.get(),
      api.db.list<Song>('songs'),
      api.db.list<ServicePlan>('plans'),
      api.db.list<MediaItem>('media'),
      api.db.list<Presentation>('presentations'),
      api.db.list<Theme>('themes'),
      api.db.list<Person>('people'),
      api.db.list<Team>('teams'),
      api.db.list<PrayerRequest>('prayer'),
      api.bible.versions(),
      api.live.get(),
      api.output.status(),
      api.youtube.status()
    ])
    void i18n.changeLanguage(settings.uiLang)
    document.documentElement.lang = settings.uiLang
    document.documentElement.dataset.theme = settings.operatorTheme
    // default active plan: next upcoming (or most recent) non-template plan
    const today = localDate()
    const real = plans.filter((p) => !p.isTemplate).sort((a, b) => a.date.localeCompare(b.date))
    const active = real.find((p) => p.date >= today) || real[real.length - 1]
    set({
      ready: true,
      settings,
      songs: songs.map(normalizeSong),
      plans,
      media,
      presentations,
      themes,
      people,
      teams,
      prayer,
      bibles,
      live,
      outputOpen: out.open,
      youtube,
      // what is live, else the plan this window had selected before a reload (or a restart after a crash of this
      // window), else the next service
      activePlanId: live.planId || remembered(plans) || active?.id
    })
    if (!listening) {
      listening = true
      api.live.onState((s) => set({ live: s }))
      api.youtube.onProgress((y) => {
        // only what the page shows (progress comes 4 times a second; every page re-renders on a change)
        if (youtubeShown(y) !== youtubeShown(get().youtube)) set({ youtube: y })
        youtubeEnded(y.job ? null : y.last)
      })
      // asked again now that the listener is there: a download that ended in between is not missed
      void api.youtube.status().then((y) => {
        set({ youtube: y })
        if (!y.job) youtubeEnded(y.last)
      })
      api.live.onProgress((p) => {
        const wasError = get().progress?.error
        set({ progress: p })
        if (p?.error && !wasError) void reportMediaProblem(get().live?.video?.src || get().live?.slides[get().live?.slideIndex ?? -1]?.media, get().toast)
      })
      api.output.onStatus((s) => {
        // the projector window plays all sound: closing it mid-video / mid-song stops the sound — say so
        if (!s.open && get().outputOpen && get().live?.video?.playing) get().toast(i18n.t('live.outputClosedSound'), 'err', 10_000)
        set({ outputOpen: s.open })
      })
      api.db.onWriteError((e) => get().toast(i18n.t('errors.saveFailed', { what: e.name, reason: e.message }), 'err'))
      // safety net: an action that fails without its own error handling (e.g. saving a
      // file to a folder that no longer exists) must not fail silently
      window.addEventListener('unhandledrejection', (ev) => {
        toastError(ev.reason)
        api.app.log('warn', `unhandled rejection: ${loggableError(ev.reason)}`)
      })
      // what main reports: windows restarted after a crash, updates, diagnostics…
      api.app.onEvent((e) => {
        const toast = get().toast
        if (e.type === 'mainError') toast(i18n.t('recovery.mainError'), 'err', 15_000)
        else if (e.type === 'windowRecovered') {
          if (e.window === 'stage') toast(i18n.t('recovery.stageRestarted'), 'info', 10_000)
          else if (e.safe) projectorTrouble = toast(i18n.t('recovery.projectorSafe'), 'err', 120_000)
          else {
            projectorBack()
            toast(i18n.t('recovery.projectorRestarted'), 'info', 10_000)
          }
        } else if (e.type === 'windowFailed') {
          const id = toast(i18n.t(e.window === 'output' ? 'recovery.projectorFailed' : 'recovery.stageFailed'), 'err', 120_000)
          if (e.window === 'output') projectorTrouble = id
        } else if (e.type === 'renderError') toast(i18n.t(e.window === 'stage' ? 'recovery.stageRenderError' : 'recovery.renderError'), 'err', 10_000)
        else if (e.type === 'gpuCrashed') toast(i18n.t('recovery.gpuCrashed'), 'err', 30_000)
        else if (e.type === 'update')
          toast(i18n.t('updates.available', { version: e.latest }), 'info', 30_000, {
            label: i18n.t('updates.download'),
            run: () => void api.app.openRelease(e.url)
          })
        else if (e.type === 'updateReady')
          toast(i18n.t('updates.ready', { version: e.version }), 'info', 60_000, {
            label: i18n.t('updates.restartNow'),
            run: () => void installUpdate(toast)
          })
        else if (e.type === 'updateInstallFailed') toast(i18n.t(e.reason === 'live' ? 'updates.notWhileLive' : 'updates.installFailed'), 'err', 15_000)
        else if (e.type === 'diagnostics') toast(i18n.t(e.ok ? 'about.diagSaved' : 'about.diagFailed'), e.ok ? 'ok' : 'err')
        else if (e.type === 'openFailed') toast(i18n.t(e.what === 'logs' ? 'about.openLogsFailed' : 'about.noticesMissing'), 'err')
        else if (e.type === 'themesChanged') void get().reload('themes')
        else if (e.type === 'soundOutputMissing') toast(i18n.t('errors.soundOutputMissing', { label: e.label || '?' }), 'err', 15_000)
      })
    }
    // damaged data files found at startup: say so (and where the damaged copy was kept)
    for (const p of await api.db.problems()) {
      const key = p.kind === 'recovered' ? 'errors.dataRecovered' : p.kind === 'missing' ? 'errors.dataMissing' : 'errors.dataUnreadable'
      get().toast(i18n.t(key, { what: p.name, file: p.savedAs || '' }), 'err', 30_000)
    }
    // data written by a newer ICCWorship: shown as a banner (App)
    set({ dataStatus: await api.app.dataStatus() })
    // this window was restarted after a crash or a freeze: what the operator has to know
    for (const n of await api.app.notices()) {
      if (n === 'portableFallback') get().toast(i18n.t('data.portableFallback'), 'err', 30_000)
      if (n === 'portableDocuments') get().toast(i18n.t('data.portableDocuments'), 'info', 60_000)
      if (n === 'portableDocumentsAlso') get().toast(i18n.t('data.portableDocumentsAlso'), 'info', 60_000)
      if (n !== 'operatorRecovered') continue
      get().toast(i18n.t('recovery.operatorRecovered'), 'err', 30_000)
      // the music played on while this window was down: the lyrics catch up with it (see followTick)
      afterRecovery.followCatchUp = true
    }
  },

  setPage(page, focusId) {
    set({ page, focus: focusId ? { page, id: focusId } : undefined })
  },

  async save(c, item) {
    // optimistic: update the UI synchronously so controlled inputs never lose keystrokes
    set((s) => {
      const list = s[c] as unknown as { id: string }[]
      const i = list.findIndex((x) => x.id === item.id)
      const next = [...list]
      if (i >= 0) next[i] = item
      else next.push(item)
      return { [c]: next } as Partial<AppState>
    })
    return window.api.db.upsert(c, item)
  },

  async remove(c, id) {
    await window.api.db.remove(c, id)
    set((s) => ({ [c]: (s[c] as unknown as { id: string }[]).filter((x) => x.id !== id) }) as Partial<AppState>)
  },

  async reload(c) {
    const list = await window.api.db.list(c)
    set({ [c]: c === 'songs' ? (list as Song[]).map(normalizeSong) : list } as Partial<AppState>)
  },

  async setSettings(patch) {
    let s: Settings
    try {
      s = await window.api.settings.set(patch)
    } catch (e) {
      toastError(e) // e.g. the server couldn't restart on a new port: never fail silently
      return
    }
    if (patch.uiLang) {
      void i18n.changeLanguage(s.uiLang)
      document.documentElement.lang = s.uiLang
    }
    if (patch.operatorTheme) document.documentElement.dataset.theme = s.operatorTheme
    set({ settings: s })
  },

  async refreshBibles() {
    set({ bibles: await window.api.bible.versions() })
  },

  setActivePlan(id) {
    set({ activePlanId: id, selectedItemId: undefined })
    try {
      if (id) sessionStorage.setItem(PLAN_KEY, id)
      else sessionStorage.removeItem(PLAN_KEY)
    } catch {
      // storage blocked: the next service is picked after a reload, as before
    }
  },

  selectItem(id) {
    set({ selectedItemId: id })
  },

  toast(text, kind = 'ok', ms, action) {
    const duration = ms ?? (kind === 'err' ? 6000 : 4500)
    const hide = (id: number, after: number) => {
      const prev = toastTimers.get(id)
      if (prev) clearTimeout(prev.timer)
      const timer = setTimeout(() => {
        toastTimers.delete(id)
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
      }, after)
      toastTimers.set(id, { until: Date.now() + after, timer })
    }
    // the same message twice in a row (one action reported by two checks, a double click) is shown once — but a
    // repeat keeps it up for the full time again (a failure that happens again must not vanish a second later)
    const same = get().toasts.find((x) => x.text === text)
    if (same) {
      const left = (toastTimers.get(same.id)?.until ?? 0) - Date.now()
      hide(same.id, Math.max(left, duration))
      // an error repeating an info message with the same text is shown as an error
      if (kind === 'err' && same.kind !== 'err') set((s) => ({ toasts: s.toasts.map((t) => (t.id === same.id ? { ...t, kind } : t)) }))
      return same.id
    }
    const id = ++toastId
    set((s) => ({ toasts: [...s.toasts, { id, text, kind, action }] }))
    hide(id, duration)
    return id
  },

  dismissToast(id) {
    const prev = toastTimers.get(id)
    if (prev) clearTimeout(prev.timer)
    toastTimers.delete(id)
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  }
}))

/** The message of an Error (or error-like object from IPC) or string, without Electron's "Error invoking remote
 *  method…" prefix; '' for anything else. */
function errorMessage(e: unknown): string {
  const raw = typeof e === 'string' ? e : typeof (e as Error | null)?.message === 'string' ? (e as Error).message : ''
  return raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

/** Did main refuse because the data is open read-only (written by a newer ICCWorship)? */
export const isReadOnlyError = (e: unknown): boolean => errorMessage(e) === 'read-only'

const toastReadOnly = () => useApp.getState().toast(i18n.t('data.readOnlyAction'), 'err', 10_000)

/**
 * Before starting work that ends in a save (making a backing track takes a while): if the data is open read-only,
 * say so now and return true — don't let the operator wait for something that can't be kept.
 */
export function refuseWhileReadOnly(): boolean {
  if (!useApp.getState().dataStatus?.readOnly) return false
  toastReadOnly()
  return true
}

/** set when this window was restarted after a problem (read and cleared by liveControl's followTick) */
export const afterRecovery = { followCatchUp: false }

/** the plan selected in this window, kept over a reload of the window (sessionStorage: this window only) */
const PLAN_KEY = 'activePlanId'
function remembered(plans: { id: string }[]): string | undefined {
  try {
    const id = sessionStorage.getItem(PLAN_KEY)
    return id && plans.some((p) => p.id === id) ? id : undefined
  } catch {
    return undefined
  }
}

/** the "projector kept failing / gave up" toast (2 minutes long): taken down once the projector is back */
let projectorTrouble: number | undefined
/** the projector was restarted (Restart projector, or it recovered by itself): its trouble message is out of date */
export function projectorBack(): void {
  if (projectorTrouble !== undefined) useApp.getState().dismissToast(projectorTrouble)
  projectorTrouble = undefined
}

/** Tell the operator an action failed (instead of failing silently). */
export function toastError(e: unknown): void {
  // anything that isn't an error or a string gets the generic message, never "[object Object]"
  const msg = errorMessage(e)
  // data from a newer version is open read-only: say what that means instead of a technical message
  if (msg === 'read-only') return void toastReadOnly()
  useApp.getState().toast(`⚠ ${msg || i18n.t('errors.generic')}`, 'err', 8000)
}

export const t = (key: string, opts?: Record<string, unknown>): string => i18n.t(key, opts ?? {}) as string

/** "Restart now" on a downloaded update: main refuses while something is on screen (it installs at close anyway) */
export async function installUpdate(toast: AppState['toast']): Promise<void> {
  const r = await window.api.app.installUpdate()
  if (!r.ok) toast(i18n.t(r.error === 'live' ? 'updates.notWhileLive' : r.error === 'off' ? 'updates.turnedOff' : 'updates.notReady'), 'err', 10_000)
}

/* ------------------------------ songs from a YouTube link ------------------------------ */

/**
 * watching: YouTube dialogs following a download — they show how it ends (no error toast then). trackSongs: the songs
 * whose backing track window is open — each takes on the music downloaded for it (no "use as a backing track" offer
 * for that music then).
 */
export const youtubeDialogs = { watching: 0, trackSongs: [] as string[] }

/** what of the YouTube status is on screen (to skip updates that change nothing visible) */
function youtubeShown(y: YtStatus | null): string {
  if (!y) return ''
  const j = y.job
  return JSON.stringify([
    y.tools,
    y.readOnly,
    y.serviceRunning,
    y.last?.at,
    j && [
      j.phase,
      j.saving,
      j.title,
      j.duration,
      j.fetchedTools,
      Math.round((j.fraction ?? -1) * 100),
      Math.round((j.bytes ?? 0) / 1e6),
      Math.round((j.eta ?? -60) / 60)
    ]
  ])
}

const YT_DONE_KEY = 'youtubeHandledAt'
/** the last download announced (also kept in sessionStorage, so a reloaded window doesn't announce it again) */
let ytHandled = 0
function handledAt(): number {
  try {
    return Math.max(ytHandled, Number(sessionStorage.getItem(YT_DONE_KEY)) || 0)
  } catch {
    return ytHandled
  }
}

/** the message for a download that failed (the too-long one names the limit) */
export function youtubeErrorText(code: string, purpose: 'library' | 'track' = 'library'): string {
  const max = purpose === 'track' ? MAX_MINUTES : MAX_LIBRARY_SECONDS / 60
  return i18n.t(`youtube.err.${code}`, { max })
}

/**
 * A download ended (in main, which already saved the media item): once per download, even across a reload of this
 * window — read the library again, give a video its thumbnail, select it on the Media page and say so. Music
 * offers to become a song's backing track. A failure is a toast unless a YouTube dialog is open (it shows it).
 */
function youtubeEnded(last: YtLast | null): void {
  if (!last || last.at <= handledAt() || Date.now() - last.at > 10 * 60_000) return
  ytHandled = last.at
  try {
    sessionStorage.setItem(YT_DONE_KEY, String(last.at))
  } catch {
    // storage blocked: kept for this page only (a reload may announce it once more)
  }
  const { toast } = useApp.getState()
  if (!last.ok) {
    if (youtubeDialogs.watching === 0 && last.code !== 'canceled') toast(youtubeErrorText(last.code, last.purpose), 'err', 15_000)
    return
  }
  void (async () => {
    const st = useApp.getState()
    await st.reload('media')
    const item = useApp.getState().media.find((m) => m.id === last.mediaId)
    if (item?.kind === 'video' && !item.thumb) {
      const thumb = await makeThumb(item.path, 'video').catch(() => undefined)
      if (thumb)
        await useApp
          .getState()
          .save('media', { ...item, thumb })
          .catch(() => {})
    }
    if (useApp.getState().page === 'media') useApp.setState({ focus: { page: 'media', id: last.mediaId } })
    toast(
      i18n.t('youtube.added', { title: last.title }),
      'ok',
      10_000,
      // music: on to a song's backing track (unless that song's backing track window is open: it takes the music itself)
      last.mode === 'audio' && !(last.purpose === 'track' && last.forSong && youtubeDialogs.trackSongs.includes(last.forSong))
        ? { label: i18n.t('youtube.useAsTrack'), run: () => useApp.setState({ page: 'media', focus: { page: 'media', id: last.mediaId, pickSong: true } }) }
        : undefined
    )
  })()
}
