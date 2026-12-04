/**
 * The backing-track worker: holds the decoded song (48 kHz stereo), keeps the part asked for, removes the voice and
 * changes the key if asked, and encodes it to Ogg/Opus — off the operator window's thread, so the operator stays responsive. Cancel = the page
 * terminates it.
 */
import type { VoicePreset } from '@shared/types'
import { analyseStereo, applyOutputGain, energy, N, removeCenter, VOICE_PRESETS } from '@shared/vocalRemoval'
import { cleanSemitones, shiftPitch } from '@shared/pitchShift'
import { limitPeaks } from '@shared/limiter'
import { applyTrimFades, trimSamples, wavePeaks } from '@shared/trim'
import { encodeOggOpus, opusSupported } from './opusEncode'
import type { TrackPhase, WorkerIn, WorkerOut } from './audioTrack'

let L: Float32Array | null = null
let R: Float32Array | null = null

const RATE = 48000
/** slices in the picture of the recording (the trim window draws it ~520 px wide) */
const PEAK_BUCKETS = 800

const post = (m: WorkerOut, transfer: Transferable[] = []) => self.postMessage(m, { transfer })

/** how long each step takes, roughly, for the progress bar */
const WEIGHT: Record<TrackPhase, number> = { voice: 3, key: 4, encode: 1 }

/**
 * The changes asked for, in place: the voice out (then back to the loudness it had), then the key (then the peaks the
 * new key brings turned down, never the whole song). Returns how much the voice removal took out.
 */
function change(
  l: Float32Array,
  r: Float32Array,
  voice: VoicePreset | undefined,
  semitones: number,
  progress?: (phase: TrackPhase, f: number) => void
): number | undefined {
  let removedRatio: number | undefined
  if (voice) {
    const before = energy(l, r)
    removedRatio = removeCenter(l, r, VOICE_PRESETS[voice], progress && ((f) => progress('voice', f)))
    applyOutputGain(l, r, before)
  }
  if (semitones) {
    shiftPitch(l, r, semitones, progress && ((f) => progress('key', f)))
    limitPeaks(l, r)
  }
  return removedRatio
}

/** the preview excerpt: 20 s from about a third into the song (past the intro), plus processing context */
const PREVIEW_SECONDS = 20

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const m = e.data
  try {
    if (m.type === 'load') {
      L = m.left
      R = m.right
      // the encoder is checked before any long work, so a PC without it says so at once
      if (!(await opusSupported())) return post({ type: 'error', code: 'encoder' })
      const peaks = wavePeaks(L, R, PEAK_BUCKETS)
      return post({ type: 'loaded', stereo: analyseStereo(L, R), peaks, seconds: L.length / RATE }, [peaks.buffer])
    }
    if (!L || !R) return post({ type: 'error', code: 'format' })
    if (m.type === 'excerpt') {
      // a stretch of the recording as it is (to find where to cut), or with the trim's fades (to hear the cut)
      const a = Math.min(L.length, Math.max(0, Math.round(m.from * RATE)))
      const b = Math.min(L.length, Math.max(a, Math.round(m.to * RATE)))
      const xl = L.slice(a, b)
      const xr = R.slice(a, b)
      if (m.trim) applyTrimFades(xl, xr, a, m.trim, L.length, RATE)
      return post({ type: 'excerpt', audio: [xl, xr] }, [xl.buffer, xr.buffer])
    }
    if (m.type === 'preview') {
      // inside the part the track keeps
      const [ta, tb] = trimSamples(m.trim, L.length, RATE)
      const len = tb - ta
      const n = Math.min(len, PREVIEW_SECONDS * RATE)
      const start = ta + Math.max(0, Math.min(Math.floor(len * 0.35), len - n))
      const a = Math.max(ta, start - N)
      const b = Math.min(tb, start + n + N)
      const pl = L.slice(a, b)
      const pr = R.slice(a, b)
      const semitones = cleanSemitones(m.semitones)
      if (m.preset) removeCenter(pl, pr, VOICE_PRESETS[m.preset])
      if (semitones) shiftPitch(pl, pr, semitones)
      const cut = (x: Float32Array) => x.slice(start - a, start - a + n)
      const ol = L.slice(start, start + n)
      const or = R.slice(start, start + n)
      const xl = cut(pl)
      const xr = cut(pr)
      // the same loudness as the original, or "without voice" always sounds worse; then the new key's peaks
      if (m.preset) applyOutputGain(xl, xr, energy(ol, or))
      if (semitones) limitPeaks(xl, xr)
      return post({ type: 'preview', original: [ol, or], processed: [xl, xr] }, [ol.buffer, or.buffer, xl.buffer, xr.buffer])
    }
    if (m.type === 'encode') {
      const voice = m.voice
      const semitones = cleanSemitones(m.semitones)
      // the steps this track needs, and where each starts on the progress bar
      const steps: TrackPhase[] = [...(voice ? (['voice'] as const) : []), ...(semitones ? (['key'] as const) : []), 'encode']
      const total = steps.reduce((a, s) => a + WEIGHT[s], 0)
      const progress = (phase: TrackPhase, f: number) => {
        const done = steps.slice(0, steps.indexOf(phase)).reduce((a, s) => a + WEIGHT[s], 0)
        post({ type: 'progress', fraction: (done + f * WEIGHT[phase]) / total, phase })
      }
      // in place, on the part kept: the song isn't copied (a 10-minute song is ~230 MB as numbers)
      const [a, b] = trimSamples(m.trim, L.length, RATE)
      const l = L.subarray(a, b)
      const r = R.subarray(a, b)
      const removedRatio = change(l, r, voice, semitones, progress)
      if (m.trim) applyTrimFades(l, r, a, m.trim, L.length, RATE)
      const ogg = await encodeOggOpus(l, r, (f) => progress('encode', f))
      return post({ type: 'done', ogg, removedRatio }, [ogg.buffer])
    }
  } catch (err) {
    post({ type: 'error', code: err instanceof RangeError ? 'memory' : err instanceof Error && err.message === 'encoder' ? 'encoder' : 'failed' })
  }
}
