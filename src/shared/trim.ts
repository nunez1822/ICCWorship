/**
 * Cutting the start and the end off a backing track (a talk, an advertisement, a "subscribe" at the end of a video):
 * the rules and the sample work, without the page (unit tested in tests/trim.test.ts). Times are seconds of the
 * decoded recording (48 kHz).
 */

/** the part of the recording a track keeps */
export interface Trim {
  start: number
  end: number
  /** fade the music out over the last FADE_OUT_SECONDS (cutting it in the middle of the music) */
  fadeOut?: boolean
}

/** a track keeps at least this much: a slip of the mouse must not leave a 0-second track */
export const MIN_KEEP_SECONDS = 5
/** at a cut, the music fades in / out this fast: no click, and the first beat still lands */
export const EDGE_FADE_SECONDS = 0.03
/** "Fade out at the end" */
export const FADE_OUT_SECONDS = 3

/** what counts as "at the very start / end": less than a millisecond away */
const EPS = 0.001

const ms = (s: number) => Math.round(s * 1000) / 1000
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/** a stored trim that makes sense, or undefined (dropped rather than guessed; a newer version may add fields) */
export function cleanTrim(raw: unknown): Trim | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const t = raw as Record<string, unknown>
  const { start, end } = t
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) return undefined
  if (start < 0 || end <= start) return undefined
  const out: Record<string, unknown> = { ...t, start: ms(start), end: ms(end) }
  if (t.fadeOut === true) out.fadeOut = true
  else delete out.fadeOut
  return out as unknown as Trim
}

/**
 * The trim fitted to a recording `seconds` long: inside it and at least MIN_KEEP_SECONDS long. Undefined means the
 * whole recording as it is (nothing cut, no fade), and so does a recording too short to cut.
 */
export function fitTrim(trim: Trim | null | undefined, seconds: number): Trim | undefined {
  if (!trim || !(seconds > MIN_KEEP_SECONDS)) return undefined
  let start = clamp(Number.isFinite(trim.start) ? trim.start : 0, 0, seconds)
  let end = clamp(Number.isFinite(trim.end) ? trim.end : seconds, 0, seconds)
  if (end - start < MIN_KEEP_SECONDS) {
    end = Math.min(seconds, Math.max(end, start + MIN_KEEP_SECONDS))
    start = end - MIN_KEEP_SECONDS
  }
  if (start < EPS) start = 0
  if (seconds - end < EPS) end = seconds
  if (start === 0 && end === seconds && !trim.fadeOut) return undefined
  return { start: ms(start), end: end === seconds ? seconds : ms(end), ...(trim.fadeOut ? { fadeOut: true } : {}) }
}

/** the first and the last + 1 sample the track keeps, of a recording `length` samples long */
export function trimSamples(trim: Trim | null | undefined, length: number, rate: number): [number, number] {
  if (!trim) return [0, length]
  const a = clamp(Math.round(trim.start * rate), 0, length)
  return [a, clamp(Math.round(trim.end * rate), a, length)]
}

/**
 * The fades a trim brings, in place, on audio whose first sample is sample `first` of the whole recording (`length`
 * samples): a short fade at each cut (none at the recording's own start or end), and the long fade-out if asked.
 */
export function applyTrimFades(l: Float32Array, r: Float32Array, first: number, trim: Trim, length: number, rate: number): void {
  const [a, b] = trimSamples(trim, length, rate)
  const last = first + l.length
  const fadeIn = a > 0 ? Math.max(1, Math.round(EDGE_FADE_SECONDS * rate)) : 0
  const fadeOut = trim.fadeOut ? Math.round(FADE_OUT_SECONDS * rate) : b < length ? Math.max(1, Math.round(EDGE_FADE_SECONDS * rate)) : 0
  for (let i = Math.max(a, first), to = Math.min(a + fadeIn, b, last); i < to; i++) {
    const g = (i - a + 0.5) / fadeIn
    l[i - first] *= g
    r[i - first] *= g
  }
  for (let i = Math.max(b - fadeOut, a, first), to = Math.min(b, last); i < to; i++) {
    const x = (b - i - 0.5) / fadeOut // 1 → 0
    // the long fade follows a smooth curve (sounds even); the short one is a straight line
    const g = trim.fadeOut ? 0.5 - 0.5 * Math.cos(Math.PI * x) : x
    l[i - first] *= g
    r[i - first] *= g
  }
}

/** how a time is shown and typed: 65.5 → "1:05.5" */
export function formatTime(seconds: number): string {
  const t = Math.round(Math.max(0, seconds) * 10) / 10
  const m = Math.floor(t / 60)
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`
}

/** a typed time ("1:05.5", "1:05", "65.5", "0:05,5" with a decimal comma), or undefined if it isn't one */
export function parseTime(text: string): number | undefined {
  const m = /^\s*(?:(\d{1,3}):)?(\d{1,5}(?:[.,]\d*)?)\s*$/.exec(text)
  if (!m) return undefined
  const sec = Number(m[2].replace(',', '.'))
  if (!Number.isFinite(sec) || (m[1] !== undefined && sec >= 60)) return undefined
  return (m[1] ? Number(m[1]) * 60 : 0) + sec
}

/** the picture of the recording: the loudest sample of each of `buckets` slices, both channels (0…1) */
export function wavePeaks(l: Float32Array, r: Float32Array, buckets: number): Float32Array {
  const out = new Float32Array(Math.max(0, buckets))
  const n = l.length
  if (!n || !buckets) return out
  for (let k = 0; k < buckets; k++) {
    let peak = 0
    for (let i = Math.floor((k * n) / buckets), to = Math.floor(((k + 1) * n) / buckets); i < to; i++) {
      const v = Math.max(Math.abs(l[i]), Math.abs(r[i]))
      if (v > peak) peak = v
    }
    out[k] = Math.min(1, peak)
  }
  return out
}
