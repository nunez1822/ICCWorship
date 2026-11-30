/**
 * Songs from a YouTube link (ADR 0009): the rules, without process or file access (unit tested in
 * tests/ytDownload.test.ts). Main (src/main/ytDownload.ts) runs yt-dlp with the arguments built here, reads its
 * output with parseYtdlpLine, and decides what happened with runOutcome.
 *
 * Nothing the page sends becomes a yt-dlp option: the link is parsed down to an 11-character video id and rebuilt as
 * `https://www.youtube.com/watch?v=<id>`, which goes after `--`.
 */
import { AUDIO_EXT } from './mediaLibrary'
import { isSafeId } from './security'
import { MAX_MINUTES } from './tracks'

export type YtMode = 'video' | 'audio'
/** where the file is going: the media library, or straight on to a song's backing track (shorter limit) */
export type YtPurpose = 'library' | 'track'
export const YT_MODES: readonly YtMode[] = ['video', 'audio']
export const YT_PURPOSES: readonly YtPurpose[] = ['library', 'track']

/** a song, not a whole service: longer videos are refused (a backing track has the track maker's own limit) */
export const MAX_LIBRARY_SECONDS = 60 * 60
export const maxSecondsFor = (purpose: YtPurpose): number => (purpose === 'track' ? MAX_MINUTES * 60 : MAX_LIBRARY_SECONDS)

/** the longest text accepted in the link field (a pasted WhatsApp message with the link in it) */
export const MAX_LINK_TEXT = 2048

export type YtErrorCode =
  | 'bad-link'
  | 'offline'
  | 'unavailable'
  | 'sign-in'
  | 'live'
  | 'too-long'
  | 'too-large'
  | 'no-space'
  | 'outdated'
  | 'checksum'
  | 'blocked'
  | 'read-only'
  | 'busy'
  | 'tools-busy'
  | 'canceled'
  | 'failed'

/** every error code (the i18n test checks each has a message in both languages) */
export const YT_ERROR_CODES: readonly YtErrorCode[] = [
  'bad-link',
  'offline',
  'unavailable',
  'sign-in',
  'live',
  'too-long',
  'too-large',
  'no-space',
  'outdated',
  'checksum',
  'blocked',
  'read-only',
  'busy',
  'tools-busy',
  'canceled',
  'failed'
]

/* ------------------------------------------------ links ------------------------------------------------ */

export type LinkProblem = 'empty' | 'not-youtube' | 'not-video' | 'playlist' | 'channel'
export type LinkResult = { ok: true; id: string; droppedList: boolean } | { ok: false; reason: LinkProblem }

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
export const isVideoId = (id: unknown): id is string => typeof id === 'string' && VIDEO_ID.test(id)

const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com'
])
/** the first thing in the text that looks like a YouTube address, with or without https:// */
const LINK_IN_TEXT = /(?<![a-z0-9.-])(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be|youtube-nocookie\.com)(?![a-z0-9.-])(?:\/[^\s<>"'«»]*)?/i

/**
 * The video a pasted text points to. Lenient on purpose (volunteers paste from WhatsApp, the YouTube app's share
 * sheet, a browser): the first YouTube address in the text, with or without https://, from youtube.com / m. / music.
 * / youtu.be / youtube-nocookie.com, as watch?v=, youtu.be/<id>, shorts/, live/ or embed/. Tracking parts (si=, t=,
 * pp=, feature=) are ignored; a playlist part is dropped (only this song is downloaded: `droppedList`). Punctuation
 * right after the link belongs to the sentence, not the link ("…: https://youtu.be/<id>.", "(https://youtu.be/<id>)").
 */
export function extractYouTubeLink(text: unknown): LinkResult {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, reason: 'empty' }
  if (text.length > MAX_LINK_TEXT) return { ok: false, reason: 'not-youtube' }
  const m = LINK_IN_TEXT.exec(text)
  if (!m) return { ok: false, reason: 'not-youtube' }
  // (never - or _: both can end a video id)
  const link = m[0].replace(/[.,;:!?¡¿)\]}…]+$/u, '')
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`)
  } catch {
    return { ok: false, reason: 'not-youtube' }
  }
  const host = url.hostname.toLowerCase()
  if (!HOSTS.has(host)) return { ok: false, reason: 'not-youtube' }
  const parts = url.pathname.split('/').filter(Boolean)
  const list = url.searchParams.has('list')
  const found = (id: string | null | undefined): LinkResult => (isVideoId(id) ? { ok: true, id, droppedList: list } : { ok: false, reason: 'not-video' })
  if (host.endsWith('youtu.be')) return parts.length ? found(parts[0]) : { ok: false, reason: 'not-video' }
  const first = (parts[0] || '').toLowerCase()
  if (first === 'watch') {
    const v = url.searchParams.get('v')
    if (!v && list) return { ok: false, reason: 'playlist' }
    return found(v)
  }
  if (['shorts', 'live', 'embed', 'v', 'e'].includes(first)) return found(parts[1])
  if (first === 'playlist') return { ok: false, reason: 'playlist' }
  if (first.startsWith('@') || ['channel', 'c', 'user'].includes(first)) return { ok: false, reason: 'channel' }
  return { ok: false, reason: 'not-video' }
}

/** the only address yt-dlp is ever given */
export function canonicalUrl(id: string): string {
  if (!isVideoId(id)) throw new Error('bad-id')
  return `https://www.youtube.com/watch?v=${id}`
}

export interface StartArgs {
  id: string
  mode: YtMode
  purpose: YtPurpose
  /** a backing track: the song whose window started it (echoed in the job and the outcome, so only that song's
   *  window takes the music on) */
  forSong?: string
}

/** youtube:start's argument, checked in main (ADR 0008: main never trusts the page), or null */
export function parseStartArgs(raw: unknown): StartArgs | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (typeof r.link !== 'string' || r.link.length > MAX_LINK_TEXT) return null
  if (!YT_MODES.includes(r.mode as YtMode)) return null
  const purpose = r.purpose === undefined ? 'library' : r.purpose
  if (!YT_PURPOSES.includes(purpose as YtPurpose)) return null
  if (r.forSong !== undefined && (purpose !== 'track' || !isSafeId(r.forSong))) return null
  const link = extractYouTubeLink(r.link)
  if (!link.ok) return null
  const a: StartArgs = { id: link.id, mode: r.mode as YtMode, purpose: purpose as YtPurpose }
  if (r.forSong !== undefined) a.forSong = r.forSong as string
  return a
}

/* ------------------------------------------------ arguments ------------------------------------------------ */

export interface YtPaths {
  /** deno.exe (yt-dlp needs a JavaScript runtime for YouTube) */
  deno: string
  /** the folder with ffmpeg.exe and ffprobe.exe */
  ffmpegDir: string
  /** yt-dlp's own cache (YouTube player data), inside the tools folder */
  cacheDir: string
  /** this download's empty working folder */
  workDir: string
}

/** prefixes of the lines main reads (from stdout and stderr) */
export const LINE = { info: 'ICCW_INFO ', progress: 'ICCW_P ', post: 'ICCW_PP ', file: 'ICCW_FILE ' } as const

/**
 * The whole yt-dlp command line. Fixed, apart from the paths main chose and the video id (already checked): no
 * config files, no plugins, no other JavaScript runtime than ours, no cookies, no self-update, no --exec.
 *
 * Video: up to 1080p, H.264 preferred (plays smoothly on old laptops), merged with a **stereo** audio track into
 * MP4; the single-file fallback (`b`, when there are no separate streams) is remuxed into MP4 too, never re-encoded.
 * Music: the stereo m4a (AAC) track, or Opus, repaired by ffmpeg and not re-encoded (`-x` keeps the codec).
 * Stereo matters: YouTube also offers 5.1 AAC, and the backing track maker removes voices from left/right.
 *
 * The length filter lets a video with no known duration through (`<=?`): yt-dlp would skip it without a word
 * (`--print` makes it quiet), and the volunteer would be told something wrong. The 2 GB limit still applies, and the
 * backing track maker checks the length of what it decodes.
 */
export function buildYtdlpArgs(id: string, mode: YtMode, purpose: YtPurpose, p: YtPaths): string[] {
  const url = canonicalUrl(id)
  const max = maxSecondsFor(purpose)
  const common = [
    '--ignore-config',
    '--no-plugin-dirs',
    '--no-js-runtimes',
    '--js-runtimes',
    `deno:${p.deno}`,
    '--ffmpeg-location',
    p.ffmpegDir,
    '--cache-dir',
    p.cacheDir,
    '--no-playlist',
    '--encoding',
    'utf-8',
    '--color',
    'no_color',
    '--newline',
    '--no-simulate',
    '--progress',
    '--progress-delta',
    '0.25',
    '-P',
    p.workDir,
    '-o',
    '%(id)s.%(ext)s',
    '--match-filter',
    `!is_live & duration<=?${max}`,
    '--max-filesize',
    '2G',
    '--print',
    `pre_process:${LINE.info}%(.{title,duration,live_status,is_live,filesize_approx})j`,
    '--print',
    `after_move:${LINE.file}%(filepath)j`,
    '--progress-template',
    `download:${LINE.progress}%(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s %(progress.eta)s`,
    '--progress-template',
    `postprocess:${LINE.post}%(progress.postprocessor)s`
  ]
  const format =
    mode === 'video'
      ? ['-f', 'bv*+ba[audio_channels<=2]/bv*+ba/b', '-S', 'res:1080,fps:30,vcodec:h264,acodec:aac', '--merge-output-format', 'mp4', '--remux-video', 'mp4']
      : ['-f', 'ba[ext=m4a][audio_channels<=2]/ba[audio_channels<=2]/ba/b', '-x']
  return [...common, ...format, '--', url]
}

/* ------------------------------------------------ output ------------------------------------------------ */

export interface YtInfo {
  title?: string
  duration?: number
  liveStatus?: string
  /** yt-dlp's is_live (some videos have it without a live_status) */
  isLive?: boolean
  sizeApprox?: number
}

export type YtLine =
  | ({ type: 'info' } & YtInfo)
  | { type: 'progress'; format: string; bytes: number; total?: number; eta?: number }
  | { type: 'post'; step: string }
  | { type: 'file'; path: string }

const num = (s: unknown): number | undefined => {
  const n = typeof s === 'number' ? s : typeof s === 'string' && /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

function json(s: string): unknown {
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}

/** One line of yt-dlp's output → what it says, or null for anything else (its own messages, warnings). */
export function parseYtdlpLine(raw: string): YtLine | null {
  const line = raw.replace(/\r$/, '')
  if (line.startsWith(LINE.progress)) {
    const [format, bytes, total, eta] = line.slice(LINE.progress.length).trim().split(/\s+/)
    const b = num(bytes)
    if (!format || b === undefined) return null
    return { type: 'progress', format, bytes: b, total: num(total), eta: num(eta) }
  }
  if (line.startsWith(LINE.info)) {
    const v = json(line.slice(LINE.info.length))
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null
    const o = v as Record<string, unknown>
    return {
      type: 'info',
      title: typeof o.title === 'string' ? o.title.slice(0, 300) : undefined,
      duration: num(o.duration),
      liveStatus: typeof o.live_status === 'string' ? o.live_status : undefined,
      ...(o.is_live === true ? { isLive: true } : {}),
      sizeApprox: num(o.filesize_approx)
    }
  }
  if (line.startsWith(LINE.file)) {
    const v = json(line.slice(LINE.file.length))
    return typeof v === 'string' && v ? { type: 'file', path: v } : null
  }
  if (line.startsWith(LINE.post)) {
    const step = line.slice(LINE.post.length).trim()
    return step ? { type: 'post', step } : null
  }
  return null
}

/**
 * Overall progress of one download. Video comes as two parts (picture, then sound), each counting 0 → 100%; the
 * total is the size yt-dlp estimated for both (when it knows it) or the sum of the parts seen so far, and the
 * fraction never goes back, so the bar doesn't jump to 0 when the sound starts.
 */
export class YtProgress {
  private parts = new Map<string, { bytes: number; total?: number }>()
  private approx?: number
  private shown = 0
  eta?: number

  info(i: YtInfo): void {
    if (i.sizeApprox) this.approx = i.sizeApprox
  }

  update(l: Extract<YtLine, { type: 'progress' }>): void {
    this.parts.set(l.format, { bytes: l.bytes, total: l.total })
    this.eta = l.eta
  }

  get bytes(): number {
    let n = 0
    for (const p of this.parts.values()) n += p.bytes
    return n
  }

  get total(): number | undefined {
    let n = 0
    for (const p of this.parts.values()) {
      if (!p.total) return this.approx
      n += p.total
    }
    return Math.max(n, this.approx ?? 0) || undefined
  }

  /** 0…0.99 while downloading (the last step, finishing, is shown separately), or undefined when unknown */
  get fraction(): number | undefined {
    const total = this.total
    if (!total) return this.shown || undefined
    this.shown = Math.max(this.shown, Math.min(0.99, this.bytes / total))
    return this.shown
  }
}

/* ------------------------------------------------ outcome ------------------------------------------------ */

/**
 * What a failed run's error output means, as a code (never the text: it holds the video id and title, which never
 * reach a log or the page). yt-dlp's last ERROR line is the reason it stopped, so that decides first; only when it
 * says nothing we know is the whole output read (warnings included). Checked in this order: "not a bot" and rate
 * limits before network errors (both can say "Unable to download"), network errors before "outdated" (a network or
 * filter problem must not be taken for a YouTube change: that would fetch a yt-dlp update and run it all again).
 */
export function classifyYtdlpError(stderr: string): YtErrorCode {
  const lastError = stderr
    .split('\n')
    .filter((l) => /^\s*ERROR:/.test(l))
    .pop()
  const fromError = lastError ? classifyText(lastError) : 'failed'
  return fromError !== 'failed' ? fromError : classifyText(stderr)
}

function classifyText(s: string): YtErrorCode {
  if (/Errno 28|No space left|not enough space on the disk|ENOSPC/i.test(s)) return 'no-space'
  if (
    /not a bot|Sign in to confirm|confirm your age|age[- ]restricted|inappropriate for some users|HTTP Error 429|Too Many Requests|content isn.t available, try again later/i.test(
      s
    )
  )
    return 'sign-in'
  if (/Premieres in|live event will begin|This live stream recording is not available|is currently live|is a live stream/i.test(s)) return 'live'
  if (
    /Private video|Video unavailable|video is unavailable|has been removed|no longer available|not available in your country|made this video available in your country|members[- ]only|Join this channel|account associated with this video has been terminated|copyright claim/i.test(
      s
    )
  )
    return 'unavailable'
  if (/larger than max-filesize|File is larger than/i.test(s)) return 'too-large'
  if (
    /getaddrinfo failed|Errno 1100[14]|Failed to establish a new connection|timed out|Temporary failure in name resolution|Network is unreachable|WinError 100(5[01]|6[05])|Unable to download (webpage|API page)|Connection reset|Remote end closed connection/i.test(
      s
    )
  )
    return 'offline'
  if (
    /Requested format is not available|challenge solving failed|Signature solving failed|signature extraction failed|nsig extraction failed|Only images are available|HTTP Error 403|No supported JavaScript runtime|Failed to extract any player response|Unable to extract|PO Token/i.test(
      s
    )
  )
    return 'outdated'
  if (/PermissionError|WinError 5\b|Access is denied/i.test(s)) return 'blocked'
  return 'failed'
}

/** the file a download must produce: MP4 for video, a sound file the app plays for music */
export function resultFileOk(mode: YtMode, path: string): boolean {
  const ext = (path.split(/[\\/]/).pop() || '').split('.').pop()?.toLowerCase() || ''
  return mode === 'video' ? ext === 'mp4' : AUDIO_EXT.includes(ext)
}

export interface RunReport {
  /** the volunteer pressed Cancel (or the app is quitting) */
  canceled: boolean
  /** the program could not be started at all (missing, quarantined, blocked) */
  spawnFailed: boolean
  exitCode: number | null
  info?: YtInfo
  /** the file yt-dlp said it wrote (after checking it is in the working folder and exists) */
  file?: string
  /** the tail of yt-dlp's other output, kept in memory only */
  stderr: string
}

/**
 * Success is a file, not an exit code: yt-dlp exits 0 without writing anything when a video is filtered out (live,
 * too long, too large), and says nothing about it (`--print` makes it quiet): the info line tells which.
 */
export function runOutcome(r: RunReport, mode: YtMode, purpose: YtPurpose): { ok: true; file: string } | { ok: false; code: YtErrorCode } {
  if (r.canceled) return { ok: false, code: 'canceled' }
  if (r.spawnFailed) return { ok: false, code: 'blocked' }
  if (r.file && resultFileOk(mode, r.file)) return { ok: true, file: r.file }
  // a Windows NTSTATUS exit (0xC0000xxx: blocked by antivirus or Smart App Control, missing DLL)
  if (r.exitCode !== null && (r.exitCode < 0 || r.exitCode >= 0xc0000000)) return { ok: false, code: 'blocked' }
  const live = r.info?.liveStatus
  if (live === 'is_live' || live === 'is_upcoming' || live === 'post_live' || r.info?.isLive) return { ok: false, code: 'live' }
  if (r.info?.duration !== undefined && r.info.duration > maxSecondsFor(purpose)) return { ok: false, code: 'too-long' }
  const code = classifyYtdlpError(r.stderr)
  if (code !== 'failed') return { ok: false, code }
  // filtered out without a reason we could read: live and a known length are explained above, and an unknown length
  // passes the filter (`<=?`), so what is left is the size limit
  if (r.exitCode === 0 && r.info && !r.file) return { ok: false, code: 'too-large' }
  return { ok: false, code: 'failed' }
}

/* ------------------------------------------------ status ------------------------------------------------ */

export type YtPhase = 'tools' | 'update' | 'download' | 'finish'

export interface YtJob {
  /** 'tools' with no `total` yet: checking the installed tools (hashing them, once a session) */
  phase: YtPhase
  /** this download had to fetch tools first (then the download is "step 2 of 2") */
  fetchedTools?: boolean
  mode: YtMode
  purpose: YtPurpose
  /** a backing track: the song it is for (see StartArgs) */
  forSong?: string
  /** the video's title, as soon as yt-dlp reports it (shown as text, never as HTML) */
  title?: string
  duration?: number
  bytes?: number
  total?: number
  fraction?: number
  /** seconds left, when known */
  eta?: number
  /** the last step (phase 'finish'): the file is being moved into the library and saved; it is kept now, so Cancel is
   *  no longer offered (and ignored) */
  saving?: boolean
}

/** forSong: a backing track's song (see StartArgs) */
export type YtLast =
  | { ok: true; at: number; mode: YtMode; purpose: YtPurpose; forSong?: string; mediaId: string; title: string; path: string }
  | { ok: false; at: number; mode: YtMode; purpose: YtPurpose; forSong?: string; code: YtErrorCode }

/** what the page shows: sent as a whole on every change (youtube:progress) and on request (youtube:status) */
export interface YtStatus {
  /** installed: all of them, as this app version pins them; bytes: on disk (partial downloads included); toFetch: what
   *  the next download will fetch first, in bytes */
  tools: { installed: boolean; versions: Record<string, string>; bytes: number; toFetch: number }
  /** the data opened read-only (a newer version's data, a write-protected stick): downloads are refused */
  readOnly: boolean
  /** a service may be running (see live.serviceRunning): the dialog asks before downloading */
  serviceRunning: boolean
  job: YtJob | null
  last: YtLast | null
}
