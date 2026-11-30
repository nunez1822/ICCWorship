/**
 * The free tools a YouTube download needs (ADR 0009): what to fetch, from where, and how to tell the right file —
 * without network or file access (unit tested in tests/ytHelpers.test.ts). Main fetches them on first use
 * (src/main/ytHelpers.ts).
 *
 * Every file is pinned: release URL on GitHub, size and SHA-256 (cross-checked with the digest GitHub publishes for
 * each release asset). Only yt-dlp is updated between app releases (YouTube changes break it every few weeks), and
 * only from the yt-dlp project's own GitHub releases (see pickYtdlpRelease).
 */

export type ToolId = 'yt-dlp' | 'deno' | 'ffmpeg'

export interface ToolFile {
  /** where it goes, relative to the tools folder (each tool in its own folder: no exe picks up another's DLLs) */
  dest: string
  /** its name inside the zip (absent: the download is the file itself) */
  entry?: string
  size: number
  sha256: string
}

export interface ToolPackage {
  id: ToolId
  version: string
  /** where to download it from (GitHub first; any others must serve the same bytes) */
  urls: string[]
  size: number
  sha256: string
  zip: boolean
  files: ToolFile[]
}

export const YTDLP_EXE = 'yt-dlp/yt-dlp.exe'
export const DENO_EXE = 'deno/deno.exe'
export const FFMPEG_DIR = 'ffmpeg'

/** yt-dlp 2026.11.23, Deno 2.9.8 (yt-dlp needs ≥ 2.3), ffmpeg 9.1 essentials (Gyan's versioned builds stay put) */
export const TOOL_PACKAGES: readonly ToolPackage[] = [
  {
    id: 'yt-dlp',
    version: '2026.11.23',
    urls: ['https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp.exe'],
    size: 23_627_865,
    sha256: '622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c',
    zip: false,
    files: [{ dest: YTDLP_EXE, size: 23_627_865, sha256: '622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c' }]
  },
  {
    id: 'deno',
    version: '2.9.8',
    urls: ['https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-pc-windows-msvc.zip'],
    size: 42_917_472,
    sha256: 'cba84b26e0df5ae7f74fc66b86a95b866872a86292ebd84fa1e959927edd93bf',
    zip: true,
    files: [{ dest: DENO_EXE, entry: 'deno.exe', size: 98_081_568, sha256: '924397800533d3eb0ed0c889b20ad70e18b970d93acd8135bc043f425e528266' }]
  },
  {
    id: 'ffmpeg',
    version: '9.1',
    urls: ['https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip'],
    size: 119_467_219,
    sha256: 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd',
    zip: true,
    files: [
      {
        dest: `${FFMPEG_DIR}/ffmpeg.exe`,
        entry: 'ffmpeg-9.1-essentials_build/bin/ffmpeg.exe',
        size: 110_590_976,
        sha256: 'ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07'
      },
      {
        dest: `${FFMPEG_DIR}/ffprobe.exe`,
        entry: 'ffmpeg-9.1-essentials_build/bin/ffprobe.exe',
        size: 110_374_912,
        sha256: 'df0199f606faa88e9ad192732a7c3987acfb647663534c297772e17730611a08'
      }
    ]
  }
]

export const downloadBytes = (pkgs: readonly ToolPackage[]): number => pkgs.reduce((n, p) => n + p.size, 0)
export const unpackedBytes = (pkgs: readonly ToolPackage[]): number => pkgs.reduce((n, p) => n + p.files.reduce((m, f) => m + f.size, 0), 0)

/* ------------------------------------------------ where downloads may go ------------------------------------------------ */

/** GitHub's release downloads redirect to its asset storage; nothing else is ever fetched */
export const ALLOWED_HOSTS = new Set(['github.com', 'api.github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'])

/**
 * May a tool download (or one of its redirects) go to this address? HTTPS to GitHub's hosts only, no user name,
 * password or port. `testOrigin` (development runs only, see ICCWORSHIP_TEST_TOOLS) also allows a local test
 * server, e.g. "http://127.0.0.1:41234".
 */
export function isAllowedDownloadUrl(raw: string, testOrigin?: string): boolean {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  if (testOrigin && u.origin === testOrigin && !u.username && !u.password) return true
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && ALLOWED_HOSTS.has(u.hostname.toLowerCase())
}

/* ------------------------------------------------ yt-dlp updates ------------------------------------------------ */

export const YTDLP_RELEASES_API = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest'
export const YTDLP_DOWNLOAD_PREFIX = 'https://github.com/yt-dlp/yt-dlp/releases/download/'
/** caps for what an update reads: the API answer and SHA2-256SUMS are small, yt-dlp.exe is ~24 MB */
export const MAX_API_BYTES = 256 * 1024
export const MAX_SUMS_BYTES = 64 * 1024
export const MAX_YTDLP_BYTES = 60 * 1024 * 1024
/** how often a download first asks whether yt-dlp has a new release */
export const YTDLP_CHECK_EVERY_MS = 24 * 60 * 60_000

const VERSION = /^(\d{4})\.(\d{2})\.(\d{2})(?:\.(\d{1,6}))?$/

/** yt-dlp versions are dates, sometimes with a fourth part (2026.11.23.1): compare them as numbers. null = not one */
export function compareYtdlpVersions(a: string, b: string): number | null {
  const pa = VERSION.exec(a)
  const pb = VERSION.exec(b)
  if (!pa || !pb) return null
  for (let i = 1; i <= 4; i++) {
    const d = Number(pa[i] ?? 0) - Number(pb[i] ?? 0)
    if (d) return Math.sign(d)
  }
  return 0
}

export interface YtdlpRelease {
  version: string
  exe: { url: string; size: number; sha256: string }
  sums: { url: string; size: number }
}

const SHA256 = /^[0-9a-f]{64}$/

/**
 * The yt-dlp release GitHub's API describes, if it is one we accept: a date version, a `yt-dlp.exe` asset (1–60 MB)
 * with GitHub's SHA-256 digest, and the release's `SHA2-256SUMS`, both downloaded from the yt-dlp project's own
 * release URL for that version. null for anything else.
 */
export function pickYtdlpRelease(raw: unknown): YtdlpRelease | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { tag_name?: unknown; draft?: unknown; prerelease?: unknown; assets?: unknown }
  if (typeof r.tag_name !== 'string' || !VERSION.test(r.tag_name) || r.draft === true || r.prerelease === true || !Array.isArray(r.assets)) return null
  const version = r.tag_name
  const asset = (name: string) =>
    (r.assets as unknown[]).find((a) => !!a && typeof a === 'object' && (a as { name?: unknown }).name === name) as Record<string, unknown> | undefined
  const exe = asset('yt-dlp.exe')
  const sums = asset('SHA2-256SUMS')
  if (!exe || !sums) return null
  const base = `${YTDLP_DOWNLOAD_PREFIX}${version}/`
  const digest = typeof exe.digest === 'string' ? /^sha256:([0-9a-f]{64})$/i.exec(exe.digest)?.[1]?.toLowerCase() : undefined
  const exeSize = exe.size
  const sumsSize = sums.size
  if (exe.browser_download_url !== `${base}yt-dlp.exe` || sums.browser_download_url !== `${base}SHA2-256SUMS`) return null
  if (!digest || typeof exeSize !== 'number' || exeSize < 1024 * 1024 || exeSize > MAX_YTDLP_BYTES) return null
  if (typeof sumsSize !== 'number' || sumsSize <= 0 || sumsSize > MAX_SUMS_BYTES) return null
  return { version, exe: { url: `${base}yt-dlp.exe`, size: exeSize, sha256: digest }, sums: { url: `${base}SHA2-256SUMS`, size: sumsSize } }
}

/** the SHA-256 that a `SHA2-256SUMS` file gives for `name` (lines "<hash>  <name>" or "<hash> *<name>"), or null */
export function parseSha256Sums(text: string, name: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64}) [ *]?(.+)$/.exec(line.trim())
    if (m && m[2] === name) return m[1].toLowerCase()
  }
  return null
}

/* ------------------------------------------------ what is installed ------------------------------------------------ */

/** tools/helpers.json: what was installed (yt-dlp may be newer than the pin after an update) */
export interface InstalledTools {
  versions: Partial<Record<ToolId, string>>
  files: Record<string, { size: number; sha256: string }>
  /** when a download last asked GitHub for a newer yt-dlp */
  lastYtdlpCheck?: number
}

const safeDest = (d: string): boolean => /^(yt-dlp|deno|ffmpeg)\/[a-z0-9_.-]+\.exe$/i.test(d)

/** helpers.json as read from disk, cleaned: anything unexpected is dropped (then that tool is fetched again) */
export function normalizeInstalled(raw: unknown): InstalledTools {
  const out: InstalledTools = { versions: {}, files: {} }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  const r = raw as Record<string, unknown>
  const versions = r.versions && typeof r.versions === 'object' ? (r.versions as Record<string, unknown>) : {}
  for (const id of ['yt-dlp', 'deno', 'ffmpeg'] as const) {
    const v = versions[id]
    if (typeof v === 'string' && v.length <= 32 && /^[0-9A-Za-z._-]+$/.test(v)) out.versions[id] = v
  }
  const files = r.files && typeof r.files === 'object' ? (r.files as Record<string, unknown>) : {}
  for (const [dest, f] of Object.entries(files)) {
    if (!safeDest(dest) || !f || typeof f !== 'object') continue
    const { size, sha256 } = f as Record<string, unknown>
    if (typeof size === 'number' && size > 0 && typeof sha256 === 'string' && SHA256.test(sha256)) out.files[dest] = { size, sha256 }
  }
  if (typeof r.lastYtdlpCheck === 'number' && Number.isFinite(r.lastYtdlpCheck)) out.lastYtdlpCheck = r.lastYtdlpCheck
  return out
}

/**
 * The packages to fetch: those with a file missing from helpers.json, or pinned differently than installed. A yt-dlp
 * newer than the pin (updated since) is kept; an older one is replaced by the pin of this app version.
 */
export function packagesNeeded(installed: InstalledTools, pkgs: readonly ToolPackage[] = TOOL_PACKAGES): ToolPackage[] {
  return pkgs.filter((p) => {
    if (p.id === 'yt-dlp') {
      const have = installed.versions['yt-dlp']
      const cmp = have ? compareYtdlpVersions(have, p.version) : null
      if (!installed.files[YTDLP_EXE] || cmp === null || cmp < 0) return true
      // the pinned version itself must be the pinned file
      return cmp === 0 && installed.files[YTDLP_EXE].sha256 !== p.files[0].sha256
    }
    return (
      installed.versions[p.id] !== p.version || p.files.some((f) => installed.files[f.dest]?.sha256 !== f.sha256 || installed.files[f.dest]?.size !== f.size)
    )
  })
}

/**
 * Leftovers in the tools folder to clear at startup (no download can be running: one copy of the app at a time):
 * unpacked or half-written files (`*.tmp`) in the tool folders. Downloads in progress (`*.download`) are kept, so the
 * next attempt resumes them; the working and temp folders (downloads/, tmp/) are emptied as a whole by main.
 */
export function leftoverToolFiles(names: readonly string[]): string[] {
  return names.filter((n) => /^(yt-dlp|deno|ffmpeg)\/[^/]+\.tmp$/i.test(n.replace(/\\/g, '/')))
}

/**
 * The partial download of one file: named after what it must become (its SHA-256), so a download stopped for one
 * version is never resumed into another's bytes (an app update pinned a new one, or yt-dlp released again).
 */
export const partialName = (id: string, sha256: string): string => `${id}-${sha256.slice(0, 16)}.download`

/**
 * Partial downloads none of `pkgs` will resume (and every yt-dlp update partial: the next one may differ). Main passes
 * the packages still to install, so the zip of one already installed (left behind by antivirus holding it) goes too.
 */
export function stalePartials(names: readonly string[], pkgs: readonly ToolPackage[] = TOOL_PACKAGES): string[] {
  const wanted = new Set(pkgs.map((p) => partialName(p.id, p.sha256)))
  return names.filter((n) => n.endsWith('.download') && !wanted.has(n))
}
