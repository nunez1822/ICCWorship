/**
 * A song from a YouTube link (ADR 0009): fetch the tools if needed, run yt-dlp, move the file into the media library
 * and save its item — all here in main, so a reloaded or crashed operator window never loses a download (it asks
 * youtube:status when it comes back and is sent youtube:progress on every change).
 *
 * One thing at a time: a download, a tools update or "Remove tools" (a second request gets 'busy').
 *
 * yt-dlp runs locked down: the fixed argument list from @shared/ytDownload (the link reduced to its video id, after
 * `--`), an environment built from scratch (system folders; its temp, profile and caches inside the tools folder, so
 * no config, plugin or cookie of this Windows account is ever read), below-normal priority, in a working folder
 * outside Documents. Cancel, quitting and Windows sign-out kill its whole process tree (yt-dlp starts ffmpeg).
 *
 * Logs: the mode, sizes, tool versions and error codes. Never the link, video id, title or yt-dlp's output.
 */
import { app, powerSaveBlocker } from 'electron'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { rm, statfs } from 'node:fs/promises'
import { constants as osConstants, setPriority } from 'node:os'
import { join, resolve } from 'node:path'
import {
  buildYtdlpArgs,
  canonicalUrl,
  parseStartArgs,
  parseYtdlpLine,
  runOutcome,
  YtProgress,
  type RunReport,
  type StartArgs,
  type YtErrorCode,
  type YtJob,
  type YtLast,
  type YtStatus
} from '@shared/ytDownload'
import type { MediaItem } from '@shared/types'
import { MEDIA_DIR } from '@shared/mediaLibrary'
import { uid } from '@shared/slides'
import { loggableError } from '@shared/loggableError'
import { send, wins } from './appState'
import { writeFileAtomic } from './atomicWrite'
import { withBackupLock } from './backup'
import { db } from './db'
import { live } from './live'
import { log } from './log'
import { moveIntoLibrary } from './mediaLibrary'
import { mediaFile, toMediaUrl } from './mediaPath'
import { dataRoot } from './paths'
import { within } from './pathGuard'
import {
  denoPath,
  emptyToolsFolder,
  ffmpegDir,
  installTools,
  removeTools,
  toolsInfo,
  toolsRoot,
  toolsSubdir,
  ToolsError,
  updateYtdlp,
  verifyTools,
  ytdlpPath
} from './ytHelpers'

/**
 * ICCWORSHIP_TEST_YTDLP (development and e2e runs only; a packaged app ignores it): a script run instead of yt-dlp
 * (scripts/e2e/fake-ytdlp.mjs, with this Electron as Node), printing real-format output for each test scenario.
 */
const TEST_YTDLP = app.isPackaged ? undefined : process.env.ICCWORSHIP_TEST_YTDLP || undefined
const TEST_TOOLS = !app.isPackaged && !!process.env.ICCWORSHIP_TEST_TOOLS

/** free space wanted before a download starts (the parts and the merged file exist at the same time) */
const FLOOR_BYTES = { video: 1536 * 1024 * 1024, audio: 300 * 1024 * 1024 }
const KEEP_FREE = 300 * 1024 * 1024
const STDERR_TAIL = 4096
const PUBLISH_EVERY_MS = 250

type Busy = 'download' | 'update' | 'remove'
let busy: Busy | null = null
/** what to tell a request refused because something runs: another download, or Settings updating / removing the tools */
const busyCode = (): YtErrorCode => (busy === 'download' ? 'busy' : 'tools-busy')
let job: YtJob | null = null
let last: YtLast | null = null
let child: ChildProcess | null = null
let abort: AbortController | null = null
/** the finished download being moved into the library and saved (past Cancel: quitting waits for it) */
let saving: Promise<void> | null = null
/** what the last download left to remove (its working folder, yt-dlp's temp files): the next one waits for it */
let tidying: Promise<void> = Promise.resolve()

/* ------------------------------------------------ status ------------------------------------------------ */

let tools = { installed: false, versions: {} as Record<string, string>, bytes: 0, toFetch: 0 }
let toolsRead = false
function refreshTools(): void {
  try {
    tools = toolsInfo()
  } catch (e) {
    log.warn('youtube tools: could not read what is installed:', loggableError(e))
  }
  toolsRead = true
}

export function youtubeStatus(): YtStatus {
  if (!toolsRead) refreshTools()
  return { tools, readOnly: db().readOnly, serviceRunning: live.serviceRunning(), job: job ? { ...job } : null, last }
}

let lastPublish = 0
let publishTimer: NodeJS.Timeout | undefined
/** tell the operator window (a phase change at once; progress at most 4 times a second) */
function publish(now = false): void {
  clearTimeout(publishTimer)
  const wait = PUBLISH_EVERY_MS - (Date.now() - lastPublish)
  if (!now && wait > 0) {
    publishTimer = setTimeout(() => publish(true), wait)
    return
  }
  lastPublish = Date.now()
  send(wins.operator, 'youtube:progress', youtubeStatus())
}

/* ------------------------------------------------ the process ------------------------------------------------ */

const systemRoot = (): string => process.env.SystemRoot || process.env.windir || 'C:\\Windows'

/** the only environment yt-dlp and Deno get: nothing of this Windows account's own (no PATH, profile or config) */
function toolEnv(): NodeJS.ProcessEnv {
  const sr = systemRoot()
  const home = toolsSubdir('home')
  const tmp = toolsSubdir('tmp')
  return {
    SystemRoot: sr,
    windir: sr,
    SystemDrive: process.env.SystemDrive || sr.slice(0, 2),
    PATH: join(sr, 'System32'),
    PATHEXT: '.COM;.EXE',
    TEMP: tmp,
    TMP: tmp,
    USERPROFILE: home,
    HOME: home,
    APPDATA: home,
    LOCALAPPDATA: home,
    DENO_DIR: toolsSubdir('deno-cache'),
    DENO_NO_UPDATE_CHECK: '1',
    DENO_NO_PROMPT: '1',
    NO_COLOR: '1'
  }
}

/**
 * Kill a process and everything it started (yt-dlp → ffmpeg). `wait`: synchronous, for quitting and Windows sign-out
 * (the app must not exit before it is done); otherwise taskkill runs on its own, so Cancel never holds up main (live
 * state, the projector, the phone remote) while it walks the process tree.
 */
function killTree(pid: number | undefined, wait = false): void {
  if (!pid) return
  if (process.platform !== 'win32') {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      /* gone */
    }
    return
  }
  // the full path: Windows would look in the current folder first
  const exe = join(systemRoot(), 'System32', 'taskkill.exe')
  const args = ['/T', '/F', '/PID', String(pid)]
  if (wait) {
    spawnSync(exe, args, { windowsHide: true, timeout: 3000, stdio: 'ignore' })
    return
  }
  try {
    const k = spawn(exe, args, { windowsHide: true, stdio: 'ignore', shell: false })
    k.on('error', (e) => log.warn('youtube: could not stop the download tool:', loggableError(e)))
    const timer = setTimeout(() => k.kill(), 3000)
    k.on('close', () => clearTimeout(timer))
  } catch (e) {
    log.warn('youtube: could not stop the download tool:', loggableError(e))
  }
}

const RUNNING = () => join(toolsRoot(), 'running.json')

/** remember the running yt-dlp, so a crash of main doesn't leave it running: the next start ends it */
function noteRunning(pid: number | undefined): void {
  try {
    if (pid) writeFileAtomic(RUNNING(), JSON.stringify({ pid }))
    else rmSync(RUNNING(), { force: true })
  } catch {
    /* only a safety net */
  }
}

async function freeAt(dir: string): Promise<number> {
  try {
    const fs = await statfs(dir)
    return fs.bavail * fs.bsize
  } catch {
    return Infinity
  }
}

interface RunResult {
  outcome: ReturnType<typeof runOutcome>
  title?: string
  work: string
}

/** one run of yt-dlp for this video, until it exits (or is cancelled) */
async function runOnce(a: StartArgs, signal: AbortSignal): Promise<RunResult> {
  const work = join(toolsSubdir('downloads'), randomUUID())
  mkdirSync(work, { recursive: true })
  const report: RunReport = { canceled: false, spawnFailed: false, exitCode: null, stderr: '' }
  const done = (): RunResult => ({ outcome: runOutcome(report, a.mode, a.purpose), title: report.info?.title, work })
  if ((await freeAt(work)) < FLOOR_BYTES[a.mode] || (await freeAt(dataRoot())) < KEEP_FREE) {
    report.stderr = 'ERROR: [Errno 28] No space left on device'
    return done()
  }
  const argv = buildYtdlpArgs(a.id, a.mode, a.purpose, { deno: denoPath(), ffmpegDir: ffmpegDir(), cacheDir: toolsSubdir('cache'), workDir: work })
  const env = toolEnv()
  const [cmd, args] = TEST_YTDLP ? [process.execPath, [TEST_YTDLP, ...argv]] : [ytdlpPath(), argv]
  if (TEST_YTDLP) env.ELECTRON_RUN_AS_NODE = '1'

  const progress = new YtProgress()
  let lowSpace = false
  const onLine = (line: string) => {
    const l = parseYtdlpLine(line)
    if (!l) {
      // its own messages and errors: kept for classifying a failure, in memory only, never logged
      if (line.trim()) report.stderr = (report.stderr + line + '\n').slice(-STDERR_TAIL)
      return
    }
    if (!job) return
    if (l.type === 'info') {
      report.info = l
      progress.info(l)
      job.title = l.title
      job.duration = l.duration
      // now that the size is known: room for the parts and the merged file?
      if (l.sizeApprox)
        void freeAt(work).then((free) => {
          if (free < 2 * l.sizeApprox! + KEEP_FREE && !report.canceled) {
            lowSpace = true
            killTree(child?.pid)
          }
        })
    } else if (l.type === 'progress') {
      progress.update(l)
      job.phase = 'download'
      job.bytes = progress.bytes
      job.total = progress.total
      job.fraction = progress.fraction
      job.eta = progress.eta
    } else if (l.type === 'post') job.phase = 'finish'
    else if (l.type === 'file') {
      const p = resolve(l.path)
      if (within(work, p) && existsSync(p) && statSync(p).isFile()) report.file = p
    }
    publish()
  }

  // Cancel pressed while the space was being checked: don't start at all
  if (signal.aborted) {
    report.canceled = true
    return done()
  }
  await new Promise<void>((finished) => {
    let c: ChildProcess
    try {
      c = spawn(cmd, args, { cwd: work, env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      log.warn('youtube: could not start the download tool:', loggableError(e))
      report.spawnFailed = true
      return finished()
    }
    child = c
    noteRunning(c.pid)
    if (c.pid) {
      try {
        setPriority(c.pid, osConstants.priority.PRIORITY_BELOW_NORMAL) // a service can run meanwhile; ffmpeg inherits it
      } catch {
        /* not allowed: runs at normal priority */
      }
    }
    for (const stream of [c.stdout, c.stderr]) {
      if (!stream) continue
      let carry = ''
      stream.setEncoding('utf8')
      stream.on('data', (chunk: string) => {
        const lines = (carry + chunk).split('\n')
        carry = lines.pop() ?? ''
        if (carry.length > 64 * 1024) carry = '' // no line is that long
        for (const line of lines) onLine(line)
      })
      stream.on('end', () => {
        if (carry) onLine(carry)
        carry = ''
      })
      stream.on('error', () => {})
    }
    const onAbort = () => {
      report.canceled = true
      killTree(c.pid)
    }
    signal.addEventListener('abort', onAbort)
    if (signal.aborted) onAbort() // canceled in the moment it took to start
    c.on('error', (e) => {
      // couldn't start: missing, quarantined by antivirus, blocked by Smart App Control
      log.warn('youtube: the download tool did not start:', loggableError(e))
      report.spawnFailed = true
    })
    c.on('close', (code) => {
      signal.removeEventListener('abort', onAbort)
      report.exitCode = code
      child = null
      noteRunning(undefined)
      finished()
    })
  })
  if (lowSpace) report.stderr = 'ERROR: [Errno 28] No space left on device'
  return done()
}

/* ------------------------------------------------ a download ------------------------------------------------ */

function codeOf(e: unknown): YtErrorCode {
  if (e instanceof ToolsError) return e.code
  const msg = e instanceof Error ? e.message : ''
  if (msg === 'read-only') return 'read-only'
  if (msg === 'no-space' || (e as NodeJS.ErrnoException | null)?.code === 'ENOSPC') return 'no-space'
  return 'failed'
}

/*
 * Every removal here is asynchronous: after a Cancel, the yt-dlp and ffmpeg processes taskkill is ending may still hold
 * their files for a moment, and waiting between tries must never hold up main (live state, the projector, the phone
 * remote).
 */

/** a moved-in file whose media item couldn't be saved: nothing points to it, so it goes (it may be 2 GB) */
async function discardMoved(path: string): Promise<void> {
  const abs = mediaFile(toMediaUrl(path))
  if (!abs || !within(join(dataRoot(), MEDIA_DIR), abs)) return
  try {
    await rm(abs, { force: true, maxRetries: 3, retryDelay: 200 })
  } catch (e) {
    log.warn('youtube: could not remove a download whose item was not saved:', loggableError(e))
  }
}

/** a run's working folder (never rejects: what is still locked goes at the next start) */
const cleanWork = (dir: string | undefined): Promise<void> =>
  dir ? rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {}) : Promise.resolve()

/** after a download: its working folder and what a cancelled yt-dlp left in its temp folder (tens of MB each time) */
function tidyAfter(work: string | undefined): void {
  tidying = (async () => {
    await cleanWork(work)
    await emptyToolsFolder('tmp')
  })()
  // once more a little later: yt-dlp.exe is two processes, and the second one may still be ending (only if nothing
  // of ours runs then; a download starting meanwhile waits for it)
  setTimeout(() => {
    if (!busy) tidying = tidying.then(() => emptyToolsFolder('tmp'))
  }, 5000).unref()
}

/**
 * youtube:start → the outcome, once everything is done. Everything along the way (tools, progress, the title) is
 * sent as youtube:progress; the outcome is also kept as `last` for a window that reloaded meanwhile.
 */
export async function startDownload(raw: unknown): Promise<YtLast> {
  const a = parseStartArgs(raw)
  const now = () => Date.now()
  if (!a) {
    const mode = (raw as { mode?: unknown } | null)?.mode === 'video' ? 'video' : 'audio'
    return { ok: false, at: now(), mode, purpose: 'library', code: 'bad-link' }
  }
  /** what every outcome and the job carry (a backing track's song: only that song's window takes the music on) */
  const about = { mode: a.mode, purpose: a.purpose, ...(a.forSong ? { forSong: a.forSong } : {}) }
  if (busy) return { ok: false, at: now(), ...about, code: busyCode() }
  if (db().readOnly) return { ok: false, at: now(), ...about, code: 'read-only' }
  busy = 'download'
  abort = new AbortController()
  const signal = abort.signal
  job = { phase: 'tools', ...about }
  last = null
  publish(true)
  if (live.serviceRunning()) log.info('youtube: download started during a service')
  log.info(`youtube: download started (${a.mode}, ${a.purpose})`)
  const blocker = powerSaveBlocker.start('prevent-app-suspension')
  let work: string | undefined
  try {
    await tidying // the last download's leftovers (moments; a new yt-dlp must not unpack into a folder being emptied)
    if (!TEST_YTDLP || TEST_TOOLS) {
      if (!(await verifyTools())) {
        job.phase = 'tools'
        job.fetchedTools = true
        publish(true)
        await installTools(signal, (bytes, total) => {
          if (!job) return
          job.bytes = bytes
          job.total = total
          job.fraction = total ? Math.min(0.99, bytes / total) : undefined
          publish()
        })
        refreshTools()
      }
      // at most once a day: is there a newer yt-dlp? (any failure: go ahead with the one installed)
      job.phase = 'update'
      job.bytes = job.total = job.fraction = undefined
      publish(true)
      if ((await updateYtdlp(signal, false)) === 'updated') refreshTools()
    }
    if (signal.aborted) throw new ToolsError('canceled')
    job.phase = 'download'
    publish(true)
    let run = await runOnce(a, signal)
    work = run.work
    // YouTube changed and yt-dlp can't follow yet: get the newest yt-dlp and try once more
    if (!run.outcome.ok && run.outcome.code === 'outdated' && !signal.aborted) {
      log.info('youtube: the download tool looks outdated; updating it and trying again')
      job.phase = 'update'
      job.bytes = job.total = job.fraction = undefined
      publish(true)
      // (the e2e fake without test tools: there is nothing to update, so "updated" and try again)
      let updated: Awaited<ReturnType<typeof updateYtdlp>> = 'current'
      try {
        updated = TEST_YTDLP && !TEST_TOOLS ? 'updated' : await updateYtdlp(signal, true)
      } catch (e) {
        // the update didn't work (GitHub's rate limit, no internet): the volunteer is told what happened to the
        // download ("outdated"), not what happened to the update — unless it was Cancel or a full disk
        const code = codeOf(e)
        if (code === 'canceled' || code === 'no-space') throw e
      }
      refreshTools()
      if (updated === 'updated') {
        await cleanWork(work)
        job.phase = 'download'
        publish(true)
        run = await runOnce(a, signal)
        work = run.work
      }
    }
    if (!run.outcome.ok) throw new ToolsError(run.outcome.code)
    job.phase = 'finish'
    job.fraction = undefined
    publish(true)
    const file = run.outcome.file
    const title = (run.title || '').trim() || `YouTube ${a.id}`
    // A running backup or restore can hold the lock for minutes: Cancel ends the download at once meanwhile (see
    // untilCanceled); the save, still queued, then finds it cancelled and does nothing.
    const mine = job
    const save = withBackupLock(async () => {
      if (signal.aborted || job !== mine) throw new ToolsError('canceled')
      // from here on the download is kept: Cancel no longer applies (the dialog hides it) and quitting waits for it
      mine.saving = true
      publish(true)
      let saved!: () => void
      saving = new Promise<void>((r) => (saved = r))
      try {
        const path = await moveIntoLibrary(file)
        const m: MediaItem = { id: uid(), name: title, path, source: canonicalUrl(a.id), kind: a.mode === 'video' ? 'video' : 'audio', addedAt: Date.now() }
        try {
          return db().upsert('media', m)
        } catch (e) {
          await discardMoved(path)
          throw e
        }
      } finally {
        saving = null
        saved()
      }
    })
    const item = await untilCanceled(save, signal, () => !!mine.saving)
    log.info(`youtube: download done (${a.mode}, ${Math.round(statSafe(mediaFile(toMediaUrl(item.path))) / 1e5) / 10} MB)`)
    last = { ok: true, at: now(), ...about, mediaId: item.id, title: item.name, path: item.path }
  } catch (e) {
    // (quitting while it was being saved aborts the signal too: a save that failed then says why)
    const code = signal.aborted && !job?.saving ? 'canceled' : codeOf(e)
    if (code === 'failed') log.warn('youtube: download failed:', loggableError(e))
    else log.info(`youtube: download ended: ${code}`)
    last = { ok: false, at: now(), ...about, code }
  } finally {
    powerSaveBlocker.stop(blocker)
    tidyAfter(work) // (in the background: the outcome is shown at once)
    busy = null
    job = null
    abort = null
    child = null
    // what is on disk now (a cancelled first download leaves partial files; verifyTools may have forgotten one)
    refreshTools()
    publish(true)
  }
  return last
}

/**
 * `p`, or a ToolsError('canceled') as soon as `signal` aborts while `p` hasn't started saving yet (`started()`): a
 * download waiting for the backup lock ends at once on Cancel. Once the save has begun it is always waited for.
 */
function untilCanceled<T>(p: Promise<T>, signal: AbortSignal, started: () => boolean): Promise<T> {
  p.catch(() => {}) // (a save that runs after nobody waits for it any more rejects with 'canceled': expected)
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      if (!started()) reject(new ToolsError('canceled'))
    }
    signal.addEventListener('abort', onAbort)
    if (signal.aborted) onAbort()
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

function statSafe(p: string | null): number {
  if (!p) return 0
  try {
    return statSync(p).size
  } catch {
    return 0
  }
}

/**
 * youtube:cancel: stop the tools download or yt-dlp now (what was fetched of the tools is kept for next time).
 * Ignored once the finished download is being saved (job.saving): it is kept, and the dialog no longer offers Cancel.
 */
export function cancelDownload(): void {
  if (busy !== 'download' || !abort || job?.saving) return
  log.info('youtube: download canceled')
  abort.abort()
}

/* ------------------------------------------------ Settings ------------------------------------------------ */

/**
 * Settings → "Update tools": the newest yt-dlp now (Deno and ffmpeg update with the app). 'missing': an installed
 * file is gone or changed (antivirus): not something the internet fixes; the next download fetches it again.
 */
export async function updateToolsNow(): Promise<{ ok: true; result: 'updated' | 'current' } | { ok: false; code: YtErrorCode | 'missing' }> {
  if (busy) return { ok: false, code: busyCode() }
  busy = 'update'
  abort = new AbortController() // so quitting stops it (stopDownloadsNow)
  const signal = abort.signal
  try {
    if (!(await verifyTools())) return { ok: false, code: 'missing' }
    const r = await updateYtdlp(signal, true)
    return { ok: true, result: r === 'updated' ? 'updated' : 'current' }
  } catch (e) {
    return { ok: false, code: signal.aborted ? 'canceled' : codeOf(e) }
  } finally {
    busy = null
    abort = null
    refreshTools()
    publish(true)
  }
}

/** Settings → "Remove tools" (refused while a download runs) */
export async function removeToolsNow(): Promise<{ ok: true } | { ok: false; code: YtErrorCode }> {
  if (busy) return { ok: false, code: busyCode() }
  busy = 'remove'
  try {
    await tidying // (the last download's tidy-up first, so the two don't remove the same files at once)
    await removeTools()
    return { ok: true }
  } catch (e) {
    log.warn('youtube tools: could not remove:', loggableError(e))
    // (rm with force only fails on a file still in use: antivirus scanning it, a program that is still ending;
    // the page says so, not the download's "failed")
    return { ok: false, code: 'blocked' }
  } finally {
    busy = null
    refreshTools()
    publish(true)
  }
}

/* ------------------------------------------------ app lifecycle ------------------------------------------------ */

/** before-quit and Windows sign-out: nothing of ours keeps running after the app */
export function stopDownloadsNow(): void {
  if (!busy) return
  log.info(`youtube: stopping (${busy}; the app is closing)`)
  // first the process tree, waiting for it (the app must not exit before); then a tools download or update (no
  // yt-dlp running yet): their requests and files stop now
  if (child) killTree(child.pid, true)
  abort?.abort()
}

/** longest a quit waits for a download being saved (a copy of a 2 GB video to a slow USB stick) */
const SAVE_WAIT_MS = 3 * 60_000

/**
 * before-quit: the finished download being moved into the library and saved, if any (a rename on the same drive:
 * moments; a copy to another drive: longer). The app quits once it is done, so the file and its item stay together
 * (never a half-copied file, or a file no item points to). Resolves within SAVE_WAIT_MS.
 */
export function downloadBeingSaved(): Promise<void> | null {
  if (!saving) return null
  let timer: NodeJS.Timeout | undefined
  const wait = new Promise<void>((r) => (timer = setTimeout(r, SAVE_WAIT_MS)))
  return Promise.race([saving, wait]).finally(() => clearTimeout(timer))
}

/**
 * At startup: a yt-dlp left running by a crash of the app (rare: main crashed mid-download) is ended, if that pid is
 * still yt-dlp; then the working folders are emptied (see sweepTools). Never throws.
 */
export function endLeftoverDownload(): void {
  try {
    const { pid } = JSON.parse(readFileSync(RUNNING(), 'utf8')) as { pid?: unknown }
    rmSync(RUNNING(), { force: true })
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0 || process.platform !== 'win32') return
    const r = spawnSync(join(systemRoot(), 'System32', 'tasklist.exe'), ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      windowsHide: true,
      timeout: 3000,
      encoding: 'utf8'
    })
    if (/^"yt-dlp\.exe"/i.test(String(r.stdout || '').trim())) {
      log.warn('youtube: ending a download left running by the last session')
      killTree(pid, true) // before the tidy-up empties the folders it uses
    }
  } catch {
    /* nothing was running */
  }
}
