/**
 * "Change the key" of a backing track: a pitch shift that keeps the tempo and the length, so recorded slide timing
 * still fits (unit tested in tests/pitchShift.test.ts). No library and no WebAssembly (the app's pages don't allow it):
 * a phase vocoder with peak-locked phases, after Laroche & Dolson, "New phase-vocoder techniques for pitch-shifting,
 * harmonizing and other exotic effects" (IEEE WASPAA 1999).
 *
 * - The same STFT as "Remove the voice" (4096-point frames, hop 1024, periodic Hann, weighted overlap-add), processed
 *   in place, frame by frame, with the same hop in and out: the output lines up with the input sample for sample.
 * - Phases are measured from each frame's centre, so a peak's frequency is not more than half a bin out where the
 *   window is large.
 * - Each frame's spectrum is split into regions around its peaks (local maxima of |L|² + |R|²; a region ends at the
 *   quietest bin between two peaks). A peak's true frequency ω comes from its phase change since the last frame. Its
 *   whole region moves by the nearest whole number of bins to (r − 1)·ω (r = 2^(semitones/12)), and is turned by a
 *   phase θ that grows by (r − 1)·ω·hop each frame (carried from the region the peak was in a frame before), so the
 *   moved peak sounds at r·ω. Turning the whole region by one phase keeps the peak's shape and its neighbours in step
 *   ("phase locking"), which avoids the hollow, phasey sound of a plain phase vocoder.
 * - Stereo: the regions and the turn come from both channels together and are applied to each, so the phase between
 *   left and right (the stereo picture, the mono sum) stays as it was.
 *
 * Honest limits: a sharp attack (a snare, a pick on a string) is a little softer; past about ±4 semitones voices and
 * drums start to sound artificial (their formants move too). Instruments within ±3 semitones sound natural.
 */
import { FFT } from './fft'

const N = 4096
const HOP = 1024
const WINDOW_SUM = 1.5
/** the most a track's key may move, either way (half an octave) */
export const MAX_SEMITONES = 6
/** past this many semitones the result starts to sound artificial (the window says so) */
export const NATURAL_SEMITONES = 3
/** peaks quieter than this, against the loudest in the frame, start no region of their own */
const PEAK_FLOOR = 1e-8

const TWO_PI = 2 * Math.PI
const wrap = (x: number) => x - TWO_PI * Math.round(x / TWO_PI)

/** a valid key change: a whole number of semitones within ±MAX_SEMITONES, 0 for anything else */
export function cleanSemitones(raw: unknown): number {
  return typeof raw === 'number' && Number.isInteger(raw) && Math.abs(raw) <= MAX_SEMITONES ? raw : 0
}

/** Move the pitch of a stereo signal by `semitones`, in place, keeping its tempo and length. */
export function shiftPitch(left: Float32Array, right: Float32Array, semitones: number, onProgress?: (fraction: number) => void): void {
  const len = Math.min(left.length, right.length)
  if (!semitones || !len) {
    onProgress?.(1)
    return
  }
  const r = Math.pow(2, semitones / 12)
  const half = N / 2
  const fft = new FFT(N)
  const win = new Float64Array(N)
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((TWO_PI * i) / N) // periodic Hann
  const re = new Float64Array(N)
  const im = new Float64Array(N)
  // this frame's spectra (phase from the frame's centre) and the output spectra
  const lr = new Float64Array(half + 1)
  const li = new Float64Array(half + 1)
  const rr = new Float64Array(half + 1)
  const ri = new Float64Array(half + 1)
  const olr = new Float64Array(half + 1)
  const oli = new Float64Array(half + 1)
  const orr = new Float64Array(half + 1)
  const ori = new Float64Array(half + 1)
  const power = new Float64Array(half + 1)
  // last frame's phases per channel, and the turn of the region each bin was in
  const lastL = new Float64Array(half + 1)
  const lastR = new Float64Array(half + 1)
  let turn = new Float64Array(half + 1)
  let nextTurn = new Float64Array(half + 1)
  const peaks = new Int32Array(half + 1)
  const accL = new Float64Array(N)
  const accR = new Float64Array(N)

  // padded with N zeros on both sides: padded index j = original index j − N (as in removeCenter)
  const frames = Math.floor((len + N - 1) / HOP) + 1
  const at = (x: Float32Array, j: number) => {
    const i = j - N
    return i >= 0 && i < len ? x[i] : 0
  }
  for (let f = 0; f < frames; f++) {
    const t = f * HOP
    for (let n = 0; n < N; n++) {
      re[n] = at(left, t + n) * win[n]
      im[n] = at(right, t + n) * win[n]
    }
    fft.transform(re, im)
    let loudest = 0
    for (let k = 0; k <= half; k++) {
      const nk = (N - k) % N
      // (−1)^k: phases measured from the frame's centre
      const s = k & 1 ? -1 : 1
      lr[k] = (s * (re[k] + re[nk])) / 2
      li[k] = (s * (im[k] - im[nk])) / 2
      rr[k] = (s * (im[k] + im[nk])) / 2
      ri[k] = (-s * (re[k] - re[nk])) / 2
      power[k] = lr[k] * lr[k] + li[k] * li[k] + rr[k] * rr[k] + ri[k] * ri[k]
      if (power[k] > loudest) loudest = power[k]
      olr[k] = oli[k] = orr[k] = ori[k] = 0
    }
    // peaks (never the DC or top bin)
    let count = 0
    for (let k = 1; k < half; k++) {
      const p = power[k]
      if (p <= loudest * PEAK_FLOOR || p <= power[k - 1] || p < power[k + 1]) continue
      if ((k > 1 && p < power[k - 2]) || (k + 2 <= half && p < power[k + 2])) continue
      peaks[count++] = k
    }
    nextTurn.fill(0)
    let from = 1
    for (let q = 0; q < count; q++) {
      const pk = peaks[q]
      // the region: up to the quietest bin before the next peak
      let to = half - 1
      if (q + 1 < count) {
        to = pk
        for (let k = pk + 1; k < peaks[q + 1]; k++) if (power[k] < power[to]) to = k
      }
      // the peak's true frequency (radians per sample) from its phase change, both channels weighted by loudness
      const expected = (TWO_PI * pk * HOP) / N
      const aL = Math.hypot(lr[pk], li[pk])
      const aR = Math.hypot(rr[pk], ri[pk])
      const devL = wrap(Math.atan2(li[pk], lr[pk]) - lastL[pk] - expected)
      const devR = wrap(Math.atan2(ri[pk], rr[pk]) - lastR[pk] - expected)
      const dev = aL + aR > 0 ? (aL * devL + aR * devR) / (aL + aR) : 0
      const omega = (TWO_PI * pk) / N + dev / HOP
      const shift = Math.round(((r - 1) * omega * N) / TWO_PI)
      const theta = wrap(turn[pk] + (r - 1) * omega * HOP)
      const c = Math.cos(theta)
      const s = Math.sin(theta)
      for (let k = from; k <= to; k++) {
        nextTurn[k] = theta
        const d = k + shift
        if (d < 1 || d >= half) continue
        olr[d] += lr[k] * c - li[k] * s
        oli[d] += lr[k] * s + li[k] * c
        orr[d] += rr[k] * c - ri[k] * s
        ori[d] += rr[k] * s + ri[k] * c
      }
      from = to + 1
    }
    for (let k = 0; k <= half; k++) {
      lastL[k] = Math.atan2(li[k], lr[k])
      lastR[k] = Math.atan2(ri[k], rr[k])
    }
    const swap = turn
    turn = nextTurn
    nextTurn = swap
    // back to Z′ = L′ + iR′ (undoing the centre phase), inverse FFT: real part = L′, imaginary part = R′
    for (let k = 0; k <= half; k++) {
      const s = k & 1 ? -1 : 1
      const ar = s * olr[k]
      const ai = s * oli[k]
      const br = s * orr[k]
      const bi = s * ori[k]
      re[k] = ar - bi
      im[k] = ai + br
      if (k > 0 && k < half) {
        re[N - k] = ar + bi
        im[N - k] = -ai + br
      }
    }
    fft.transform(re, im, true)
    for (let n = 0; n < N; n++) {
      const p = (t + n) % N
      accL[p] += re[n] * win[n]
      accR[p] += im[n] * win[n]
    }
    for (let j = t; j < t + HOP; j++) {
      const p = j % N
      const i = j - N
      if (i >= 0 && i < len) {
        left[i] = accL[p] / WINDOW_SUM
        right[i] = accR[p] / WINDOW_SUM
      }
      accL[p] = 0
      accR[p] = 0
    }
    if (onProgress && f % 256 === 0) onProgress(f / frames)
  }
  onProgress?.(1)
}
