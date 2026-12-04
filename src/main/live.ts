import { EventEmitter } from 'node:events'
import type { LiveState } from '@shared/types'
import { isLive, onScreen, OnScreenClock } from '@shared/updatePolicy'
import { cleanVolume } from '@shared/mediaVolume'
import { getSettings, getTheme } from './db'

/**
 * Single source of truth for what is on screen. The operator window computes slides
 * and pushes updates; main keeps the merged state and broadcasts it to the projector
 * window (IPC) and to stage/remote browsers (WebSocket).
 */
class LiveStore extends EventEmitter {
  state: LiveState
  /** when something was last on screen this run (see OnScreenClock: monotonic, sleep added back) */
  private seen = new OnScreenClock({ wall: () => Date.now(), mono: () => performance.now() })

  /** when something was last on screen (epoch ms); a timed message counts until it ran out */
  lastOnScreenAt(now = Date.now()): number | undefined {
    return this.seen.lastAt(this.state.message?.until, now)
  }

  /** a service may be running (see isLive): updates wait, and a Windows shutdown now is an interrupted service */
  serviceRunning(now = Date.now()): boolean {
    return isLive(this.state, now, this.lastOnScreenAt(now))
  }

  /** the PC is going to sleep / woke up (powerMonitor): sleep counts as time passed */
  suspended(): void {
    this.seen.suspended()
  }
  resumed(): void {
    this.seen.resumed()
  }

  constructor() {
    super()
    this.state = {
      planItems: [],
      itemIndex: -1,
      slides: [],
      slideIndex: -1,
      theme: undefined as unknown as LiveState['theme'],
      background: null,
      displayLang: 'both',
      bilingualOrder: 'es-first',
      layers: { black: false, clearText: false, clearBackground: false, logo: false },
      seq: 0
    }
  }

  init(): void {
    const s = getSettings()
    this.state.theme = getTheme()
    this.state.background = this.state.theme.background
    this.state.displayLang = s.displayLang
    this.state.bilingualOrder = s.bilingualOrder
    this.state.logoPath = s.logoPath
    this.state.churchName = s.churchName
    this.state.volume = cleanVolume(s.mediaVolume)
    if (s.audioOutputId || s.audioOutputLabel) this.state.audioOutput = { id: s.audioOutputId || undefined, label: s.audioOutputLabel || undefined }
  }

  update(patch: Partial<LiveState>): LiveState {
    const was = onScreen(this.state)
    this.state = { ...this.state, ...patch, seq: this.state.seq + 1 }
    // on screen until now (a video that played for 40 minutes, then Esc), or from now
    if (was || onScreen(this.state)) this.seen.seen()
    this.emit('change', this.state)
    return this.state
  }

  /** high-frequency updates (video progress) that do not need a full re-render */
  progress(p: LiveState['videoProgress']): void {
    const wasError = this.state.videoProgress?.error
    this.state.videoProgress = p
    this.emit('progress', p)
    // A video that failed to load is not "playing" — keep the operator's controls honest. Also
    // broadcast the error as part of the state, so every window (and the projector's own
    // "report it again" check) sees it until the operator moves on.
    if (p?.error && !wasError) this.update(this.state.video?.playing ? { video: { ...this.state.video, playing: false } } : {})
  }
}

export const live = new LiveStore()
