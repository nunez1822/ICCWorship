/**
 * The free tools a YouTube download needs (yt-dlp, Deno, ffmpeg; ADR 0009): fetched on first use into a tools folder,
 * checked against the hashes pinned in @shared/ytHelpers, checked again before their first use in each session, and
 * yt-dlp kept current from its own GitHub releases. The download itself runs in ytDownload.ts, which also makes
 * sure only one of these runs at a time.
 *
 * Where: the installed app uses %LOCALAPPDATA%\ICCWorship\tools (not the roaming profile: 340 MB of programs would
 * sync at every sign-in); the portable exe its own profile (ICCWorship Data\.app\tools, so nothing is left on the PC);
 * test runs their test profile. Never in a backup: backups take only the data folders (restorePath.ts).
 */
import { app } from 'electron'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { readdir, rm, statfs } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  compareYtdlpVersions,
  DENO_EXE,
  FFMPEG_DIR,
  leftoverToolFiles,
  partialName,
  stalePartials,
  MAX_API_BYTES,
  MAX_SUMS_BYTES,
  normalizeInstalled,
  packagesNeeded,
  parseSha256Sums,
  pickYtdlpRelease,
  TOOL_PACKAGES,
  YTDLP_CHECK_EVERY_MS,
  YTDLP_EXE,
  YTDLP_RELEASES_API,
  type InstalledTools,
  type ToolPackage,
  type YtdlpRelease
} from '@shared/ytHelpers'
import type { YtErrorCode } from '@shared/ytDownload'
import { loggableError } from '@shared/loggableError'
import { renameSyncWithRetry, writeFileAtomic } from './atomicWrite'
import { isTestProfile, location } from './bootstrap'
import { DownloadError, downloadFile, fetchText, sha256File } from './download'
import { log } from './log'
import { ZipError, ZipReader } from './zipReader'

/* ------------------------------------------------ development switch ------------------------------------------------ */

/**
 * ICCWORSHIP_TEST_TOOLS (development and e2e runs only; a packaged app ignores it, like every test switch): a JSON
 * file describing tools served by a local test server (scripts/e2e/fakeTools.mjs), so the first-run download, resume
 * and hash checks run for real without the internet: `{ origin, packages: ToolPackage[], latest?: YtdlpRelease }`.
 */
interface TestTools {
  origin: string
  packages: ToolPackage[]
  latest?: YtdlpRelease
}
const TEST_TOOLS_FILE = app.isPackaged ? undefined : process.env.ICCWORSHIP_TEST_TOOLS || undefined
let testTools: TestTools | undefined
function test(): TestTools | undefined {
  if (!TEST_TOOLS_FILE) return undefined
  if (!testTools) {
    const raw = JSON.parse(readFileSync(TEST_TOOLS_FILE, 'utf8')) as TestTools
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(raw.origin)) throw new Error('bad-test-tools')
    testTools = raw
  }
  return testTools
}
const packages = (): readonly ToolPackage[] => test()?.packages ?? TOOL_PACKAGES
const testOrigin = (): string | undefined => test()?.origin

/* ------------------------------------------------ where ------------------------------------------------ */

let root: string | undefined
export function toolsRoot(): string {
  if (!root) {
    const own = isTestProfile || location.mode === 'portable' || location.mode === 'portable-readonly'
    const local = process.env.LOCALAPPDATA
    root = own || !local ? join(app.getPath('userData'), 'tools') : join(local, 'ICCWorship', 'tools')
  }
  return root
}
export const toolPath = (rel: string): string => join(toolsRoot(), ...rel.split('/'))
export const ytdlpPath = (): string => toolPath(YTDLP_EXE)
export const denoPath = (): string => toolPath(DENO_EXE)
export const ffmpegDir = (): string => toolPath(FFMPEG_DIR)
/** folders inside the tools folder that yt-dlp and Deno use (their temp, profile and caches stay in here) */
export const toolsSubdir = (name: 'downloads' | 'tmp' | 'home' | 'cache' | 'deno-cache'): string => {
  const d = join(toolsRoot(), name)
  mkdirSync(d, { recursive: true })
  return d
}

/* ------------------------------------------------ what is installed ------------------------------------------------ */

const INSTALLED = 'helpers.json'

export function readInstalled(): InstalledTools {
  try {
    return normalizeInstalled(JSON.parse(readFileSync(join(toolsRoot(), INSTALLED), 'utf8')))
  } catch {
    return { versions: {}, files: {} }
  }
}

function writeInstalled(t: InstalledTools): void {
  mkdirSync(toolsRoot(), { recursive: true })
  writeFileAtomic(join(toolsRoot(), INSTALLED), JSON.stringify(t, null, 1))
}

/** what Settings and the dialog show: installed or not, versions, the room they take (partial downloads too) and
 *  how much the next download still fetches first (what a cancelled download already got is resumed, not fetched) */
export function toolsInfo(): { installed: boolean; versions: Record<string, string>; bytes: number; toFetch: number } {
  const t = readInstalled()
  const pkgs = packages()
  const needed = packagesNeeded(t, pkgs)
  const files = pkgs.flatMap((p) => p.files.map((f) => f.dest))
  let partial = 0
  const partials = new Map<string, number>()
  try {
    for (const n of readdirSync(toolsRoot()))
      if (n.endsWith('.download')) {
        const size = statSync(join(toolsRoot(), n)).size
        partial += size
        partials.set(n, size)
      }
  } catch {
    /* no tools folder yet */
  }
  return {
    installed: needed.length === 0,
    versions: { ...t.versions },
    bytes: files.reduce((n, f) => n + (t.files[f]?.size ?? 0), 0) + partial,
    toFetch: needed.reduce((n, p) => n + Math.max(0, p.size - (partials.get(partialName(p.id, p.sha256)) ?? 0)), 0)
  }
}

/** the tools are all there (not yet checked this session: see verifyTools) */
export const toolsInstalled = (): boolean => packagesNeeded(readInstalled(), packages()).length === 0

let verified = false

/**
 * Before the first download of each session: every installed file still exists with the size and SHA-256 recorded
 * when it was installed (antivirus may have quarantined or changed one since). A file that doesn't match is
 * forgotten, so installTools fetches it again. Hashing is streamed and asynchronous (never blocks the window).
 */
export async function verifyTools(): Promise<boolean> {
  if (verified) return true
  const t = readInstalled()
  let changed = false
  for (const [dest, f] of Object.entries(t.files)) {
    const path = toolPath(dest)
    let ok: boolean
    try {
      ok = statSync(path).size === f.size && (await sha256File(path)) === f.sha256
    } catch {
      ok = false
    }
    if (!ok) {
      log.warn('youtube tools: an installed file is missing or changed:', dest)
      delete t.files[dest]
      changed = true
    }
  }
  if (changed) writeInstalled(t)
  verified = !changed && packagesNeeded(t, packages()).length === 0
  return verified
}

/* ------------------------------------------------ installing ------------------------------------------------ */

/** a failure while fetching tools, as the code the page shows */
export class ToolsError extends Error {
  constructor(readonly code: YtErrorCode) {
    super(code)
  }
}

function toolsCode(e: unknown): YtErrorCode {
  if (e instanceof ToolsError) return e.code
  if (e instanceof DownloadError) {
    if (e.code === 'canceled') return 'canceled'
    if (e.code === 'no-space') return 'no-space'
    if (e.code === 'blocked') return 'blocked'
    // GitHub said no (a rate limit behind the church's shared connection, a server error) or a filter sent us
    // elsewhere: "check the internet, try again" fits, not "the tools aren't what ICCWorship expects"
    if (e.code === 'offline' || e.code === 'stalled' || e.code === 'refused') return 'offline'
    return 'checksum' // the wrong file or size: only an app update (a new pin) fixes it
  }
  if (e instanceof ZipError) return 'checksum'
  const code = (e as { code?: unknown } | null)?.code
  if (code === 'ENOSPC') return 'no-space'
  if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') return 'blocked'
  return 'failed'
}

async function enoughRoomFor(bytes: number): Promise<boolean> {
  try {
    mkdirSync(toolsRoot(), { recursive: true })
    const fs = await statfs(toolsRoot())
    return fs.bavail * fs.bsize >= bytes + 100 * 1024 * 1024
  } catch {
    return true // can't tell: the write itself will say
  }
}

/** download one package, trying its addresses in turn (a hash mismatch on one isn't retried on the others' bytes) */
async function fetchPackage(p: ToolPackage, dest: string, signal: AbortSignal, onBytes: (n: number) => void): Promise<void> {
  let last: unknown
  for (const url of p.urls) {
    try {
      await downloadFile({ url, dest, size: p.size, sha256: p.sha256, signal, testOrigin: testOrigin(), onProgress: onBytes })
      return
    } catch (e) {
      last = e
      if (e instanceof DownloadError && (e.code === 'canceled' || e.code === 'no-space')) throw e
    }
  }
  throw last
}

/**
 * Fetch whatever is missing (all three the first time, about 190 MB), unpack and check every file, and record it.
 * `onProgress(bytes, total)` counts the download. Throws a ToolsError with the code to show; a Cancel or a dropped
 * connection keeps what was downloaded, so the next attempt resumes.
 */
export async function installTools(signal: AbortSignal, onProgress: (bytes: number, total: number) => void): Promise<void> {
  const t = readInstalled()
  const needed = packagesNeeded(t, packages())
  if (!needed.length) return
  const total = needed.reduce((n, p) => n + p.size, 0)
  const unpacked = needed.reduce((n, p) => n + p.files.reduce((m, f) => m + f.size, 0), 0)
  if (!(await enoughRoomFor(total + unpacked))) throw new ToolsError('no-space')
  let done = 0
  try {
    for (const p of needed) {
      const dl = join(toolsRoot(), partialName(p.id, p.sha256))
      await fetchPackage(p, dl, signal, (n) => onProgress(done + n, total))
      if (p.zip) {
        const zip = await ZipReader.open(dl)
        for (const f of p.files) {
          const e = f.entry ? zip.get(f.entry) : undefined
          if (!e || e.dir || e.size !== f.size) throw new ToolsError('checksum')
          const out = toolPath(f.dest)
          mkdirSync(dirname(out), { recursive: true })
          await zip.extractTo(e, out)
          if ((await sha256File(out)) !== f.sha256) {
            // (still being scanned: the startup tidy-up can't tell, but the next install overwrites it)
            await rm(out, { force: true }).catch(() => {})
            throw new ToolsError('checksum')
          }
        }
      } else {
        const out = toolPath(p.files[0].dest)
        mkdirSync(dirname(out), { recursive: true })
        renameSyncWithRetry(dl, out)
      }
      t.versions[p.id] = p.version
      for (const f of p.files) t.files[f.dest] = { size: f.size, sha256: f.sha256 }
      writeInstalled(t)
      // the zip is no longer needed. Only after recording the package: antivirus often still scans a file just
      // downloaded, and a zip it holds must not fail an install whose files are already in place (the startup
      // tidy-up removes it: see stalePartials)
      if (p.zip) void rm(dl, { force: true, maxRetries: 3, retryDelay: 500 }).catch(() => {})
      done += p.size
      onProgress(done, total)
      log.info(`youtube tools: installed ${p.id} ${p.version}`)
    }
  } catch (e) {
    const code = toolsCode(e)
    log.warn('youtube tools: install failed:', code, e instanceof DownloadError || e instanceof ToolsError ? '' : loggableError(e))
    throw new ToolsError(code)
  }
  verified = true
}

/* ------------------------------------------------ keeping yt-dlp current ------------------------------------------------ */

/**
 * Ask GitHub whether yt-dlp has a newer release and, if so, fetch it (about 24 MB). Automatic at most once a day
 * (`force` = false; any failure is logged and the download goes ahead with the installed one), or forced after a
 * download failed in a way that means "outdated" and from Settings (failures are thrown, as ToolsError).
 * Trusts the yt-dlp project's own releases: see pickYtdlpRelease for what is accepted.
 */
export async function updateYtdlp(signal: AbortSignal, force: boolean): Promise<'updated' | 'current' | 'skipped'> {
  // test runs: only the update a test asks for (an outdated tool), never the daily check (results must not depend on it)
  if (test() && !force) return 'skipped'
  const t = readInstalled()
  const now = Date.now()
  if (!force && t.lastYtdlpCheck && now - t.lastYtdlpCheck < YTDLP_CHECK_EVERY_MS && t.lastYtdlpCheck <= now) return 'skipped'
  try {
    // (inside the try: helpers.json held by antivirus must not stop a download that has a working yt-dlp)
    t.lastYtdlpCheck = now
    writeInstalled(t)
    let release: YtdlpRelease | null
    const tt = test()
    if (tt) release = tt.latest ?? null
    else {
      release = pickYtdlpRelease(JSON.parse(await fetchText(YTDLP_RELEASES_API, MAX_API_BYTES, signal)))
      if (release) {
        const sums = parseSha256Sums(await fetchText(release.sums.url, MAX_SUMS_BYTES, signal), 'yt-dlp.exe')
        // GitHub's digest and the project's own list must agree
        if (sums !== release.exe.sha256) throw new ToolsError('checksum')
      }
    }
    const have = t.versions['yt-dlp']
    if (!release) {
      log.warn('youtube tools: the latest yt-dlp release could not be used')
      return 'current'
    }
    const cmp = have ? compareYtdlpVersions(release.version, have) : 1
    if (cmp === null || cmp <= 0) return 'current'
    const dl = join(toolsRoot(), partialName('yt-dlp-update', release.exe.sha256))
    await downloadFile({ url: release.exe.url, dest: dl, size: release.exe.size, sha256: release.exe.sha256, signal, testOrigin: testOrigin() })
    mkdirSync(dirname(ytdlpPath()), { recursive: true })
    renameSyncWithRetry(dl, ytdlpPath())
    const after = readInstalled()
    after.versions['yt-dlp'] = release.version
    after.files[YTDLP_EXE] = { size: release.exe.size, sha256: release.exe.sha256 }
    writeInstalled(after)
    log.info(`youtube tools: yt-dlp updated to ${release.version}`)
    return 'updated'
  } catch (e) {
    const code = toolsCode(e)
    log.warn('youtube tools: yt-dlp update failed:', code)
    if (force) throw new ToolsError(code)
    return 'current'
  }
}

/* ------------------------------------------------ removing and tidying ------------------------------------------------ */

/**
 * Settings → "Remove tools": the whole tools folder (the caller makes sure nothing is running). Asynchronous, like
 * every removal while the app runs: 340 MB of files, some perhaps still held by antivirus or a program that is
 * ending, must not hold up main (live state, the projector, the phone remote) while it waits between tries.
 */
export async function removeTools(): Promise<void> {
  verified = false // first: if removing fails halfway, the next download checks (and fetches) the tools again
  await rm(toolsRoot(), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
  log.info('youtube tools: removed')
}

/**
 * Empty the working or temp folder (no download may be running: a cancelled yt-dlp leaves the folder its program
 * unpacks itself into, tens of MB each time). Asynchronous (see removeTools). Never rejects; what is still locked
 * goes at the next start.
 */
export async function emptyToolsFolder(d: 'downloads' | 'tmp'): Promise<void> {
  const dir = join(toolsRoot(), d)
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return // not there
  }
  await Promise.all(names.map((name) => rm(join(dir, name), { recursive: true, force: true, maxRetries: 2 }).catch(() => {})))
}

/**
 * At startup (one copy of the app at a time, so no download is running): empty the working and temp folders that
 * a crash or power cut left behind, and half-unpacked files. Partial downloads (`*.download`) of a package still to
 * install stay for resuming. Synchronous, before any window opens (so no download can start into a folder being
 * emptied), and without retries (nothing of ours runs yet; what is still locked goes next time). Never throws.
 */
export function sweepTools(): void {
  const base = toolsRoot()
  if (!existsSync(base)) return // YouTube never used on this PC: nothing to tidy
  for (const d of ['downloads', 'tmp']) {
    try {
      for (const name of readdirSync(join(base, d))) rmSync(join(base, d, name), { recursive: true, force: true })
    } catch {
      /* not there, or still locked: next time */
    }
  }
  try {
    const names: string[] = []
    for (const dir of ['yt-dlp', 'deno', 'ffmpeg']) {
      try {
        for (const n of readdirSync(join(base, dir))) names.push(`${dir}/${n}`)
      } catch {
        /* not installed */
      }
    }
    for (const n of leftoverToolFiles(names)) rmSync(toolPath(n), { force: true })
    // partial downloads no install will resume: another version than this app pins (an update since), or a package
    // already installed (its zip, left by antivirus holding it)
    const partials = readdirSync(base).filter((n) => n.endsWith('.download'))
    for (const n of stalePartials(partials, packagesNeeded(readInstalled(), packages()))) rmSync(join(base, n), { force: true })
  } catch (e) {
    log.warn('youtube tools: tidy-up failed:', loggableError(e))
  }
}
