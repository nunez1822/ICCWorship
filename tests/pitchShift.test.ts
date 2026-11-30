import { describe, expect, it } from 'vite-plus/test'
import { cleanSemitones, shiftPitch } from '../src/shared/pitchShift'
import { FFT } from '../src/shared/fft'

const RATE = 48000

function tone(seconds: number, parts: [hz: number, amp: number][], phase = 0): Float32Array {
  const x = new Float32Array(Math.round(seconds * RATE))
  for (let i = 0; i < x.length; i++) {
    let v = 0
    for (const [hz, a] of parts) v += a * Math.sin((2 * Math.PI * hz * i) / RATE + phase)
    x[i] = v
  }
  return x
}

/** the strongest frequency in x[from, from+n), to a small fraction of a bin (parabolic peak on a Hann-windowed FFT) */
function peakHz(x: Float32Array, from = RATE, n = 32768): number {
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  for (let i = 0; i < n; i++) re[i] = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))
  new FFT(n).transform(re, im)
  let best = 1
  const mag = (k: number) => Math.log(Math.hypot(re[k], im[k]) + 1e-30)
  for (let k = 2; k < n / 2 - 1; k++) if (mag(k) > mag(best)) best = k
  const a = mag(best - 1)
  const b = mag(best)
  const c = mag(best + 1)
  return ((best + (0.5 * (a - c)) / (a - 2 * b + c)) * RATE) / n
}

/** energy in a narrow band around hz, as a share of the whole signal, over x[from, from+n) */
function bandShare(x: Float32Array, hz: number, from = RATE, n = 32768): number {
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  for (let i = 0; i < n; i++) re[i] = x[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))
  new FFT(n).transform(re, im)
  let inBand = 0
  let all = 0
  for (let k = 1; k < n / 2; k++) {
    const e = re[k] * re[k] + im[k] * im[k]
    all += e
    if (Math.abs((k * RATE) / n - hz) < hz * 0.015) inBand += e
  }
  return inBand / all
}

const rms = (x: Float32Array, from = 0, to = x.length) => {
  let e = 0
  for (let i = from; i < to; i++) e += x[i] * x[i]
  return Math.sqrt(e / Math.max(1, to - from))
}
const db = (a: number, b: number) => 20 * Math.log10(a / b)

function noise(seconds: number, seed: number): Float32Array {
  let s = seed
  const x = new Float32Array(Math.round(seconds * RATE))
  for (let i = 0; i < x.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    x[i] = (s / 0x7fffffff - 0.5) * 0.5
  }
  return x
}

describe('shiftPitch', () => {
  it('moves a tone by the semitones asked, up and down', () => {
    for (const [hz, st] of [
      [440, 2],
      [440, -2],
      [1000, -3],
      [220, 5],
      [3000, 1],
      [110, -6]
    ] as const) {
      const l = tone(3, [[hz, 0.5]])
      const r = l.slice()
      shiftPitch(l, r, st)
      const want = hz * Math.pow(2, st / 12)
      expect(Math.abs(peakHz(l) / want - 1), `${hz} Hz ${st}`).toBeLessThan(0.002)
      expect(Math.abs(peakHz(r) / want - 1), `${hz} Hz ${st} right`).toBeLessThan(0.002)
    }
  })

  it('keeps the length, the loudness and a steady level (no warble)', () => {
    const l = tone(3, [[440, 0.5]])
    const r = l.slice()
    const before = rms(l, RATE, 2 * RATE)
    shiftPitch(l, r, 3)
    expect(l.length).toBe(3 * RATE)
    expect(Math.abs(db(rms(l, RATE, 2 * RATE), before))).toBeLessThan(0.5)
    // 10 ms blocks across the middle second: the level stays within ±0.5 dB
    const blocks: number[] = []
    for (let i = RATE; i < 2 * RATE; i += 480) blocks.push(rms(l, i, i + 480))
    expect(db(Math.max(...blocks), Math.min(...blocks))).toBeLessThan(1)
  })

  it('moves every harmonic of a chord together, leaving little where the notes were', () => {
    // a G major chord with a few harmonics each
    const notes = [196, 246.94, 293.66]
    const parts: [number, number][] = notes.flatMap((f) => [1, 2, 3].map((h) => [f * h, 0.15 / h] as [number, number]))
    const l = tone(3, parts)
    const r = l.slice()
    shiftPitch(l, r, 2)
    for (const f of notes) {
      expect(bandShare(l, f * Math.pow(2, 2 / 12)), `${f} moved`).toBeGreaterThan(0.08)
      expect(bandShare(l, f), `${f} gone`).toBeLessThan(0.01)
    }
  })

  it('keeps the timing: a note that starts at 1 s still starts at 1 s', () => {
    const l = new Float32Array(3 * RATE)
    const note = tone(1, [[523.25, 0.5]])
    l.set(note, RATE)
    const r = l.slice()
    shiftPitch(l, r, -2)
    const level = (i: number) => rms(l, i, i + 480)
    const full = level(Math.round(1.5 * RATE))
    let start = 0
    while (level(start) < full / 2) start += 48
    expect(Math.abs(start / RATE - 1)).toBeLessThan(0.05)
    let end = 3 * RATE - 480
    while (level(end) < full / 2) end -= 48
    expect(Math.abs((end + 480) / RATE - 2)).toBeLessThan(0.05)
  })

  it('keeps the stereo picture: a sound on one side stays there, opposite phase stays opposite', () => {
    const l = tone(3, [[440, 0.5]])
    const r = new Float32Array(l.length)
    shiftPitch(l, r, 2)
    expect(db(rms(r, RATE, 2 * RATE), rms(l, RATE, 2 * RATE))).toBeLessThan(-40)

    const a = tone(3, [[440, 0.4]])
    const b = a.map((v) => -v)
    shiftPitch(a, b, -3)
    let sum = 0
    let diff = 0
    for (let i = RATE; i < 2 * RATE; i++) {
      sum += (a[i] + b[i]) ** 2
      diff += (a[i] - b[i]) ** 2
    }
    expect(10 * Math.log10(sum / diff)).toBeLessThan(-40)
  })

  it('keeps noise as loud as it was and never makes NaN', () => {
    const l = noise(2, 1)
    const r = noise(2, 2)
    const before = rms(l) + rms(r)
    shiftPitch(l, r, 4)
    expect(l.every(Number.isFinite) && r.every(Number.isFinite)).toBe(true)
    expect(Math.abs(db(rms(l) + rms(r), before))).toBeLessThan(2)
  })

  it('leaves the audio alone for 0 semitones, and silence silent', () => {
    const l = tone(1, [[440, 0.5]])
    const copy = l.slice()
    shiftPitch(l, l.slice(), 0)
    expect(l).toEqual(copy)
    const z = new Float32Array(RATE)
    const zr = new Float32Array(RATE)
    shiftPitch(z, zr, 3)
    expect(z.every((v) => v === 0) && zr.every((v) => v === 0)).toBe(true)
  })

  it('reports progress up to 1', () => {
    const seen: number[] = []
    shiftPitch(tone(1, [[440, 0.5]]), tone(1, [[440, 0.5]]), 1, (f) => seen.push(f))
    expect(seen.at(-1)).toBe(1)
  })
})

describe('cleanSemitones', () => {
  it('accepts whole semitones within ±6 only', () => {
    expect(cleanSemitones(2)).toBe(2)
    expect(cleanSemitones(-6)).toBe(-6)
    for (const bad of [7, -7, 1.5, '2', null, undefined, NaN, Infinity]) expect(cleanSemitones(bad)).toBe(0)
  })
})
