import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { BibleVersionInfo, Lang, LiveState, PassageResult, Presentation, RemoteCommand, Settings, Verse, VideoEndedCommand } from '@shared/types'
import type { PasteParseResult } from '@shared/bibleCore'
import type { YtLast, YtMode, YtPurpose, YtStatus } from '@shared/ytDownload'
import type { ImportOutcome } from '../main/presentations'
import type { AppEvent, MainEvents } from '@shared/ipcEvents'
import type { IpcHandlers } from '../main/ipc/handlers'
import type { IpcListeners, VideoProgressReport } from '../main/ipc/listeners'

export type { AppEvent }
export type { ImportOutcome }

/*
 * The typed bridge between the pages and main. Channel names, arguments and results are checked against main's own
 * handler objects (src/main/ipc/handlers.ts, listeners.ts) and MainEvents (src/shared/ipcEvents.ts): if one side
 * changes, the other fails to compile.
 */

/** call main and wait for the answer */
function invoke<K extends keyof IpcHandlers>(channel: K, ...args: Parameters<IpcHandlers[K]>): Promise<Awaited<ReturnType<IpcHandlers[K]>>> {
  return ipcRenderer.invoke(channel, ...args)
}

type Rest<F> = F extends (e: never, ...args: infer A) => unknown ? A : never
/** tell main something, no answer */
function send<K extends keyof IpcListeners>(channel: K, ...args: Rest<IpcListeners[K]>): void {
  ipcRenderer.send(channel, ...args)
}

/** listen to a message from main; returns the function that stops listening */
function on<K extends keyof MainEvents>(channel: K, cb: (v: MainEvents[K]) => void): () => void {
  const fn = (_e: unknown, v: MainEvents[K]) => cb(v)
  ipcRenderer.on(channel, fn)
  return () => ipcRenderer.removeListener(channel, fn)
}

const api = {
  db: {
    // the collections hold different record types: the caller names the one it reads (main stores them as given)
    list: <T>(c: string) => invoke('db:list', c) as Promise<T[]>,
    get: <T>(c: string, id: string) => invoke('db:get', c, id) as Promise<T | undefined>,
    upsert: <T extends { id: string }>(c: string, item: T) => invoke('db:upsert', c, item) as Promise<T>,
    upsertMany: <T extends { id: string }>(c: string, items: T[]): Promise<void> => invoke('db:upsertMany', c, items),
    remove: (c: string, id: string): Promise<void> => invoke('db:remove', c, id),
    problems: (): Promise<{ name: string; kind: 'recovered' | 'unreadable' | 'missing'; savedAs?: string }[]> => invoke('db:problems'),
    onWriteError: (cb: (e: { name: string; message: string }) => void) => on('db:writeError', cb)
  },
  settings: {
    get: (): Promise<Settings> => invoke('settings:get'),
    set: (patch: Partial<Settings>): Promise<Settings> => invoke('settings:set', patch),
    onChange: (cb: (s: Settings) => void) => on('settings:changed', cb)
  },
  bible: {
    versions: (): Promise<BibleVersionInfo[]> => invoke('bible:versions'),
    passage: (id: string, ref: string): Promise<PassageResult> => invoke('bible:passage', id, ref),
    search: (id: string, q: string): Promise<Verse[]> => invoke('bible:search', id, q),
    structure: (): Promise<number[][]> => invoke('bible:structure'),
    createPasted: (meta: { id?: string; name: string; abbrev: string; lang: Lang; copyright?: string; verseLimit?: number }): Promise<BibleVersionInfo> =>
      invoke('bible:createPasted', meta),
    parsePaste: (ref: string, text: string): Promise<PasteParseResult> => invoke('bible:parsePaste', ref, text),
    savePasted: (id: string, verses: Verse[]): Promise<{ ok: boolean; info?: BibleVersionInfo; overLimit?: boolean }> => invoke('bible:savePasted', id, verses),
    listPasted: (id: string): Promise<Verse[]> => invoke('bible:listPasted', id),
    deletePastedVerse: (id: string, b: number, c: number, v: number): Promise<void> => invoke('bible:deletePastedVerse', id, b, c, v),
    deleteVersion: (id: string): Promise<void> => invoke('bible:deleteVersion', id),
    importFile: (meta: {
      name: string
      abbrev: string
      lang: Lang
      copyright?: string
    }): Promise<{ ok: boolean; info?: BibleVersionInfo; error?: string; canceled?: boolean }> => invoke('bible:importFile', meta)
  },
  live: {
    get: (): Promise<LiveState> => invoke('live:get'),
    update: (patch: Partial<LiveState>): Promise<LiveState> => invoke('live:update', patch),
    onState: (cb: (s: LiveState) => void) => on('live:state', cb),
    onProgress: (cb: (p: LiveState['videoProgress']) => void) => on('live:progress', cb),
    onCommand: (cb: (c: RemoteCommand | VideoEndedCommand) => void) => on('remote:command', cb),
    videoProgress: (p: VideoProgressReport) => send('output:progress', p),
    videoEnded: (info: { itemId?: string; src: string }) => send('output:ended', info),
    stageCommand: (cmd: RemoteCommand) => send('stage:command', cmd)
  },
  displays: {
    list: (): Promise<{ id: number; label: string; width: number; height: number; primary: boolean }[]> => invoke('displays:list'),
    onChange: (cb: () => void) => on('displays:changed', cb)
  },
  output: {
    open: () => invoke('output:open'),
    close: () => invoke('output:close'),
    status: (): Promise<{ open: boolean; failed: boolean }> => invoke('output:status'),
    replace: () => invoke('output:replace'),
    onStatus: (cb: (s: { open: boolean }) => void) => on('output:status', cb),
    /** reload the projector page (and leave "safe" mode after repeated crashes) */
    restart: () => invoke('output:restart'),
    /** Settings: play a short tone in the projector, through the chosen sound output */
    testSound: (): Promise<{ ok: boolean; error?: 'closed' | 'failed' }> => invoke('output:testSound'),
    /** projector page: main asks for the test tone / the page answers / the chosen output isn't there */
    onTestSound: (cb: () => void) => on('output:testSound', cb),
    testSoundResult: (r: { ok: boolean }) => send('output:testSoundResult', r),
    sinkFailed: () => send('output:sinkFailed')
  },
  /** every window: "I'm alive" every second (freeze detection), and the projector / stage: "my page broke, reload me" */
  win: {
    alive: () => send('win:alive'),
    /** operator: a confirm() is open (it blocks the page, so its heartbeat stops while the volunteer reads it) */
    busy: (busy: boolean) => send('win:busy', busy),
    fatal: (message: string) => send('win:fatal', message),
    /** this window couldn't draw the current slide (its error boundary caught it): tell the operator */
    renderError: (message: string) => send('win:renderError', message)
  },
  stage: { open: () => invoke('stage:open') },
  files: {
    open: (opts: { filters?: { name: string; extensions: string[] }[]; multi?: boolean; directory?: boolean }): Promise<string[]> =>
      invoke('dialog:openFiles', opts),
    exists: (paths: string[]): Promise<boolean[]> => invoke('file:exists', paths),
    /** media:// URLs → the file they point to on this PC and whether it is there (as the projector resolves them) */
    mediaStatus: (urls: string[]): Promise<{ path: string | null; exists: boolean }[]> => invoke('file:mediaStatus', urls),
    readText: (p: string): Promise<string> => invoke('file:readText', p),
    saveText: (name: string, content: string, filters?: { name: string; extensions: string[] }[]): Promise<string | null> =>
      invoke('file:saveText', name, content, filters),
    /** absolute path of a file dropped from Windows Explorer */
    pathOf: (f: File): string => webUtils.getPathForFile(f)
  },
  /** backing tracks (see src/main/tracks.ts): the renderer never names a file to write or delete */
  tracks: {
    /** the bytes of an audio file the user picked in a dialog (≤ 200 MB) */
    readPicked: (path: string): Promise<Uint8Array> => invoke('tracks:readPicked', path),
    /** store an encoded Ogg/Opus track for a song → its media:// URL */
    save: (songId: string, bytes: Uint8Array): Promise<string> => invoke('tracks:save', songId, bytes),
    /** delete the song's track files it no longer uses (after Replace / Remove) */
    prune: (songId: string): Promise<void> => invoke('tracks:prune', songId)
  },
  /** the media library's own copies (src/main/mediaLibrary.ts) */
  media: {
    /** copy a picture / video / sound file into the data folder → its stored path ("media/<id>.<ext>") */
    copyIn: (path: string) => invoke('media:copyIn', path),
    /** a copy whose item couldn't be saved: delete it again (kept if anything uses that file) */
    discardCopy: (path: string) => invoke('media:discardCopy', path)
  },
  /** songs from a YouTube link (src/main/ytDownload.ts): main runs it all, the page only shows it */
  youtube: {
    status: (): Promise<YtStatus> => invoke('youtube:status'),
    /** download a video or its music into the media library → how it ended (also sent as youtube:progress);
     *  forSong: the song whose backing track window started it (echoed back, so only that window takes the music) */
    start: (args: { link: string; mode: YtMode; purpose?: YtPurpose; forSong?: string }): Promise<YtLast> => invoke('youtube:start', args),
    cancel: (): Promise<void> => invoke('youtube:cancel'),
    /** Settings: the newest yt-dlp now */
    updateTools: () => invoke('youtube:updateTools'),
    /** Settings: delete the tools (refused while a download runs) */
    removeTools: () => invoke('youtube:removeTools'),
    onProgress: (cb: (s: YtStatus) => void) => on('youtube:progress', cb)
  },
  pres: {
    detect: (): Promise<{ powerpoint: boolean; libreoffice: string | null }> => invoke('pres:detect'),
    import: (path: string, prefer?: 'powerpoint' | 'libreoffice' | 'text', reuseId?: string): Promise<ImportOutcome> =>
      invoke('pres:import', path, prefer, reuseId),
    savePdfPages: (args: { id: string; name: string; sourcePath: string; method: 'libreoffice' | 'pdf'; pages: Uint8Array[] }): Promise<Presentation> =>
      invoke('pres:savePdfPages', args),
    importImages: (paths: string[], name: string): Promise<Presentation> => invoke('pres:importImages', paths, name)
  },
  server: {
    info: (): Promise<{ running: boolean; port: number; pin: string; urls: string[]; qr?: string; stageQr?: string; clients: number }> => invoke('server:info'),
    restart: (): Promise<{ ok: boolean; error?: string }> => invoke('server:restart'),
    /** generate a new 6-digit PIN in main (disconnects phones and stage screens using the old one) */
    newPin: (): Promise<Settings> => invoke('server:newPin'),
    onStatus: (cb: (s: { ok: boolean; error?: string }) => void) => on('server:status', cb),
    /** phones and stage screens connected now (with the PIN): whenever one connects or goes away */
    onClients: (cb: (count: number) => void) => on('server:clients', cb)
  },
  backup: {
    create: (): Promise<
      /** tracksLeftOut / mediaLeftOut: saved without those folders, because of leftOutBecause */
      | {
          ok: true
          path: string
          files: number
          bytes: number
          tracksLeftOut?: boolean
          mediaLeftOut?: boolean
          leftOutBecause?: 'too-large' | 'no-space'
        }
      /** nothing was saved: no room on that drive, more than one .zip can hold, or the write failed */
      | { ok: false; error: 'no-space' | 'too-large' | 'failed' }
      | null
    > => invoke('backup:create'),
    restore: (
      path?: string
    ): Promise<{
      ok: boolean
      error?:
        | 'not-a-backup'
        | 'newer-format'
        | 'newer-schema'
        | 'damaged-backup'
        | 'restore-failed'
        | 'no-space'
        | 'not-started'
        | 'restore-failed-mixed'
        | 'read-only'
        | 'read-only-unprepared'
        | 'forbidden'
      /** the copy of the data from just before the restore */
      safetyBackup?: string
    } | null> => invoke('backup:restore', path),
    list: (): Promise<{ name: string; path: string; size: number; date: number }[]> => invoke('backup:list')
  },
  print: {
    pdf: (html: string, name: string): Promise<string | null> => invoke('print:pdf', html, name),
    print: (html: string): Promise<void> => invoke('print:print', html)
  },
  /** test-only (pnpm e2e:launch): pre-answer the next native file dialog */
  e2e: {
    queueOpenFiles: (paths: string[]): Promise<void> => invoke('e2e:queueOpen', paths),
    queueSaveFile: (path: string): Promise<void> => invoke('e2e:queueSave', path),
    /** answer the next message box with this button index */
    queueMessageBox: (response: number): Promise<void> => invoke('e2e:queueMessageBox', response)
  },
  app: {
    info: () => invoke('app:info'),
    /** false when the folder could not be opened */
    openDataFolder: (): Promise<boolean> => invoke('app:openDataFolder'),
    /** false when the folder could not be opened */
    openBackups: (): Promise<boolean> => invoke('app:openBackups'),
    /** readOnly: the data was written by a newer ICCWorship (nothing is saved this session) */
    dataStatus: (): Promise<{ readOnly: boolean; newerSchema?: number; upgradeFailed?: boolean }> => invoke('app:dataStatus'),
    openExternal: (url: string) => invoke('app:openExternal', url),
    /** write a line to the app's log file (never put lyrics, people or PINs in it) */
    log: (level: 'info' | 'warn' | 'error', message: string) => send('app:log', level, message),
    /** false when the folder could not be opened */
    openLogs: (): Promise<boolean> => invoke('app:openLogs'),
    exportDiagnostics: (includeCrashDumps: boolean): Promise<{ ok: boolean; path: string } | null> => invoke('app:exportDiagnostics', includeCrashDumps),
    copySystemInfo: (): Promise<boolean> => invoke('app:copySystemInfo'),
    /** false when the licences file is missing */
    openNotices: (): Promise<boolean> => invoke('app:openNotices'),
    reportProblem: () => invoke('app:reportProblem'),
    checkUpdates: () => invoke('app:checkUpdates'),
    /** installed app: is a new version downloading / downloaded? */
    updateStatus: () => invoke('app:updateStatus'),
    /** install the downloaded version now (refused while something is on screen) */
    installUpdate: () => invoke('app:installUpdate'),
    openRelease: (url: string) => invoke('app:openRelease', url),
    /** things to tell the operator after a (re)load, e.g. 'operatorRecovered' */
    notices: (): Promise<string[]> => invoke('app:notices'),
    /** the plan item that was live when ICCWorship last closed unexpectedly (asked once, at startup) */
    resumeOffer: () => invoke('app:resumeOffer'),
    onEvent: (cb: (e: AppEvent) => void) => on('app:event', cb)
  }
}

export type Api = typeof api

contextBridge.exposeInMainWorld('api', api)
