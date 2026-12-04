/**
 * Making a backing track in the operator window: read the picked file, decode it (Chromium's decoders: mp3, m4a/aac,
 * wav, flac, ogg…), then let the worker encode it to Ogg/Opus. Every failure is a TrackError with a code the page
 * turns into a message — never a silent stop.
 */
import type { VoicePreset } from '@shared/types'
import type { StereoCheck } from '@shared/vocalRemoval'
import type { Trim } from '@shared/trim'
import { MAX_MINUTES, MAX_SOURCE_BYTES } from '@shared/tracks'
import { releaseAudio } from './media'
import AudioTrackWorker from './audioTrack.worker?worker&inline'

/** what the worker is doing while it makes the track */
export type TrackPhase = 'voice' | 'key' | 'encode'

export type TrackErrorCode = 'format' | 'memory' | 'too-long' | 'too-large' | 'encoder' | 'failed' | 'canceled' | 'empty'

export class TrackError extends Error {
  constructor(readonly code: TrackErrorCode) {
    super(code)
  }
}

export type WorkerIn =
  | { type: 'load'; left: Float32Array; right: Float32Array }
  | { type: 'excerpt'; from: number; to: number; trim?: Trim }
  | { type: 'preview'; preset?: VoicePreset; semitones: number; trim?: Trim }
  | { type: 'encode'; voice?: VoicePreset; semitones: number; trim?: Trim }
export type WorkerOut =
  | { type: 'loaded'; stereo: StereoCheck; peaks: Float32Array; seconds: number }
  | { type: 'excerpt'; audio: [Float32Array, Float32Array] }
  | { type: 'progress'; fraction: number; phase?: TrackPhase }
  | { type: 'preview'; original: [Float32Array, Float32Array]; processed: [Float32Array, Float32Array] }
  | { type: 'done'; ogg: Uint8Array; removedRatio?: number }
  | { type: 'error'; code: TrackErrorCode }

export { MAX_MINUTES }

/** the bytes of a picked file (main checks it was picked in a dialog) or of a media-library item (media:// URL) */
export async function readSource(src: { path: string } | { url: string }): Promise<Uint8Array> {
  try {
    if ('path' in src) return await window.api.tracks.readPicked(src.path)
    return await fetchLimited(src.url)
  } catch (e) {
    if (e instanceof TrackError) throw e
    throw new TrackError(String((e as Error)?.message || '').includes('too-large') ? 'too-large' : 'format')
  }
}

/** A media-library file, with the same size limit as a picked one (main checks those): a 1.5 GB recording of a whole
 *  service must say "too large", not fill the operator window's memory. */
async function fetchLimited(url: string): Promise<Uint8Array> {
  const ac = new AbortController()
  const r = await fetch(url, { signal: ac.signal })
  if (!r.ok) throw new TrackError('format')
  const tooLarge = () => {
    ac.abort()
    return new TrackError('too-large')
  }
  if (Number(r.headers.get('content-length')) > MAX_SOURCE_BYTES) throw tooLarge()
  if (!r.body) {
    const b = new Uint8Array(await r.arrayBuffer())
    if (b.length > MAX_SOURCE_BYTES) throw tooLarge()
    return b
  }
  const reader = r.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > MAX_SOURCE_BYTES) throw tooLarge()
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

export interface Decoded {
  left: Float32Array
  right: Float32Array
  /** channels in the file: 1 = mono (fine to play, but "Remove the voice" needs stereo) */
  channels: number
  seconds: number
}

/** how long the <audio> element may take to read a file's length before decoding goes ahead without it */
const PROBE_MS = 10_000

/**
 * The file's length in seconds as the <audio> element reads it from the header — without decoding anything — or
 * undefined when it can't tell (unknown format, no length in the header, too slow). Only a guess for some files
 * (an MP3 without a VBR header): good enough to turn away a whole-service recording before it is decoded.
 */
function probeSeconds(bytes: Uint8Array): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]))
    const el = new Audio()
    const done = (s?: number) => {
      clearTimeout(timer)
      releaseAudio(el)
      URL.revokeObjectURL(url)
      resolve(s !== undefined && Number.isFinite(s) && s > 0 ? s : undefined)
    }
    const timer = setTimeout(() => done(), PROBE_MS)
    el.preload = 'metadata'
    el.onloadedmetadata = () => done(el.duration)
    el.onerror = () => done()
    el.src = url
  })
}

/** Decode to 48 kHz (what Opus uses). A file with more than two channels keeps front left / right. */
export async function decodeAudio(bytes: Uint8Array): Promise<Decoded> {
  // Too long? Say so before decoding: a 2-hour recording under the size limit would need GBs of memory decoded and
  // could freeze the operator window. A header can be a little off (VBR MP3): only a clear "too long" is turned
  // away here; the exact check after decoding catches the rest.
  const guess = await probeSeconds(bytes)
  if (guess !== undefined && guess > MAX_MINUTES * 60 * 1.25) throw new TrackError('too-long')
  // OfflineAudioContext: no sound device needed, and it resamples to exactly 48 kHz
  const ctx = new OfflineAudioContext(2, 1, 48000)
  let buf: AudioBuffer
  try {
    // decodeAudioData takes (and detaches) the buffer: give it its own copy
    buf = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
  } catch (e) {
    throw new TrackError(e instanceof RangeError ? 'memory' : 'format')
  }
  if (!buf.length) throw new TrackError('empty')
  if (buf.duration > MAX_MINUTES * 60) throw new TrackError('too-long')
  try {
    const left = buf.getChannelData(0).slice()
    const right = buf.numberOfChannels > 1 ? buf.getChannelData(1).slice() : left.slice()
    return { left, right, channels: buf.numberOfChannels, seconds: buf.duration }
  } catch (e) {
    throw new TrackError(e instanceof RangeError ? 'memory' : 'failed')
  }
}

/** One track being made. `cancel()` stops the worker at once. */
export class TrackJob {
  private worker = new AudioTrackWorker()
  private waiting: ((m: WorkerOut) => void) | null = null
  private onProgress?: (f: number, phase?: TrackPhase) => void
  private canceled = false
  /** one question at a time: the worker answers in order, and each answer must reach its own question */
  private queue: Promise<unknown> = Promise.resolve()

  constructor() {
    this.worker.onmessage = (e: MessageEvent<WorkerOut>) => {
      if (e.data.type === 'progress') this.onProgress?.(e.data.fraction, e.data.phase)
      else this.waiting?.(e.data)
    }
    this.worker.onerror = () => this.waiting?.({ type: 'error', code: 'failed' })
  }

  private ask(m: WorkerIn, transfer: Transferable[] = []): Promise<WorkerOut> {
    const run = () => this.send(m, transfer)
    const p = this.queue.then(run, run)
    this.queue = p.catch(() => {})
    return p
  }

  private send(m: WorkerIn, transfer: Transferable[]): Promise<WorkerOut> {
    if (this.canceled) return Promise.reject(new TrackError('canceled'))
    return new Promise((resolve) => {
      this.waiting = (out) => {
        this.waiting = null
        resolve(out)
      }
      this.worker.postMessage(m, transfer)
    })
  }

  /** hand the decoded audio to the worker (the arrays move there: don't use them afterwards); says how stereo it is,
   *  and gives the picture of the recording for cutting it */
  async load(d: Decoded): Promise<{ stereo: StereoCheck; peaks: Float32Array; seconds: number }> {
    const r = await this.ask({ type: 'load', left: d.left, right: d.right }, [d.left.buffer, d.right.buffer])
    if (r.type === 'error') throw new TrackError(r.code)
    if (r.type !== 'loaded') throw new TrackError('failed')
    return r
  }

  /** seconds `from`…`to` of the recording, as it is or with the fades of `trim` */
  async excerpt(from: number, to: number, trim?: Trim): Promise<[Float32Array, Float32Array]> {
    const r = await this.ask({ type: 'excerpt', from, to, trim })
    if (r.type === 'error') throw new TrackError(r.code)
    if (r.type !== 'excerpt') throw new TrackError('failed')
    return r.audio
  }

  /** 20 s of the song, as it is and as it will be (without the voice and / or in another key; same loudness), for
   *  the A/B preview */
  async preview(
    preset: VoicePreset | undefined,
    semitones: number,
    trim: Trim | undefined
  ): Promise<{ original: [Float32Array, Float32Array]; processed: [Float32Array, Float32Array] }> {
    const r = await this.ask({ type: 'preview', preset, semitones, trim })
    if (r.type === 'error') throw new TrackError(r.code)
    if (r.type !== 'preview') throw new TrackError('failed')
    return r
  }

  /** the finished Ogg file — only the part `trim` keeps, with the voice removed when `voice` is given, in another key
   *  when `semitones` isn't 0 (this changes the loaded audio: call it last) */
  async encode(
    onProgress: (fraction: number, phase?: TrackPhase) => void,
    voice: VoicePreset | undefined,
    semitones: number,
    trim: Trim | undefined
  ): Promise<{ ogg: Uint8Array; removedRatio?: number }> {
    this.onProgress = onProgress
    const r = await this.ask({ type: 'encode', voice, semitones, trim })
    if (r.type === 'error') throw new TrackError(r.code)
    if (r.type !== 'done') throw new TrackError('failed')
    return { ogg: r.ogg, removedRatio: r.removedRatio }
  }

  cancel(): void {
    this.canceled = true
    this.worker.terminate()
    this.waiting?.({ type: 'error', code: 'canceled' })
  }

  /** done with it: the worker stops, and a question still waiting (or queued) ends as "canceled" */
  dispose(): void {
    this.cancel()
  }
}
