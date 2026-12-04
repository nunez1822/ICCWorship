import { describe, expect, it } from 'vite-plus/test'
import {
  applyTrimFades,
  cleanTrim,
  EDGE_FADE_SECONDS,
  FADE_OUT_SECONDS,
  fitTrim,
  formatTime,
  MIN_KEEP_SECONDS,
  parseTime,
  trimSamples,
  wavePeaks
} from '@shared/trim'

const RATE = 1000 // small numbers: 1 sample = 1 ms

describe('cleanTrim', () => {
  it('keeps a sensible trim, rounded to the millisecond, and fields it does not know', () => {
    expect(cleanTrim({ start: 12.34567, end: 200 })).toEqual({ start: 12.346, end: 200 })
    expect(cleanTrim({ start: 0, end: 10, fadeOut: true, later: 1 })).toEqual({ start: 0, end: 10, fadeOut: true, later: 1 })
    expect(cleanTrim({ start: 0, end: 10, fadeOut: 'yes' })).toEqual({ start: 0, end: 10 })
  })
  it('drops a broken one rather than guessing', () => {
    for (const bad of [
      undefined,
      null,
      5,
      [],
      {},
      { start: 5 },
      { start: -1, end: 4 },
      { start: 4, end: 4 },
      { start: 5, end: 2 },
      { start: '1', end: 3 },
      { start: 0, end: Infinity }
    ])
      expect(cleanTrim(bad)).toBeUndefined()
  })
})

describe('fitTrim', () => {
  it('keeps a trim that fits the recording', () => {
    expect(fitTrim({ start: 12.5, end: 200 }, 240)).toEqual({ start: 12.5, end: 200 })
    expect(fitTrim({ start: 0, end: 240, fadeOut: true }, 240)).toEqual({ start: 0, end: 240, fadeOut: true })
  })
  it('means "the whole recording" when nothing is cut and nothing fades', () => {
    expect(fitTrim({ start: 0, end: 240 }, 240)).toBeUndefined()
    expect(fitTrim({ start: 0.0004, end: 239.9996 }, 240)).toBeUndefined()
    expect(fitTrim(undefined, 240)).toBeUndefined()
  })
  it('fits a trim made for a longer file inside this one', () => {
    expect(fitTrim({ start: 10, end: 300 }, 240)).toEqual({ start: 10, end: 240 })
    expect(fitTrim({ start: 250, end: 300 }, 240)).toEqual({ start: 240 - MIN_KEEP_SECONDS, end: 240 })
  })
  it('always keeps at least the minimum', () => {
    expect(fitTrim({ start: 100, end: 101 }, 240)).toEqual({ start: 100, end: 100 + MIN_KEEP_SECONDS })
    expect(fitTrim({ start: 3, end: 4 }, 240)).toEqual({ start: 3, end: 3 + MIN_KEEP_SECONDS })
  })
  it('never cuts a recording too short to cut', () => {
    expect(fitTrim({ start: 1, end: 3 }, MIN_KEEP_SECONDS)).toBeUndefined()
    expect(fitTrim({ start: 1, end: 3 }, Number.NaN)).toBeUndefined()
  })
})

describe('trimSamples', () => {
  it('turns seconds into samples, inside the recording', () => {
    expect(trimSamples(undefined, 5000, RATE)).toEqual([0, 5000])
    expect(trimSamples({ start: 1, end: 3.5 }, 5000, RATE)).toEqual([1000, 3500])
    expect(trimSamples({ start: 1, end: 9 }, 5000, RATE)).toEqual([1000, 5000])
  })
})

describe('applyTrimFades', () => {
  const ones = (n: number) => new Float32Array(n).fill(1)
  const edge = EDGE_FADE_SECONDS * RATE

  it('fades in and out quickly at a cut, leaving the rest alone', () => {
    const l = ones(10_000)
    const r = ones(10_000)
    const trim = { start: 2, end: 8 }
    applyTrimFades(l, r, 0, trim, 10_000, RATE)
    expect(l[2000]).toBeLessThan(0.05) // the first kept sample is almost silent…
    expect(l[2000 + edge]).toBe(1) // …and the music is back in full 30 ms later
    expect(l[5000]).toBe(1)
    expect(l[8000 - 1]).toBeLessThan(0.05)
    expect(l[8000 - edge - 1]).toBe(1)
    expect(r).toEqual(l)
    // outside the kept part nothing is touched (that audio is not used)
    expect(l[1000]).toBe(1)
    expect(l[9000]).toBe(1)
  })

  it("never fades the recording's own start and end", () => {
    const l = ones(5000)
    applyTrimFades(l, ones(5000), 0, { start: 0, end: 5, fadeOut: false }, 5000, RATE)
    expect(l[0]).toBe(1)
    expect(l[4999]).toBe(1)
  })

  it('fades out smoothly over the last seconds when asked', () => {
    const l = ones(10_000)
    applyTrimFades(l, ones(10_000), 0, { start: 0, end: 10, fadeOut: true }, 10_000, RATE)
    const from = 10_000 - FADE_OUT_SECONDS * RATE
    expect(l[from - 1]).toBe(1)
    expect(l[from + 1500]).toBeCloseTo(0.5, 2)
    expect(l[9999]).toBeLessThan(0.001)
    for (let i = from + 1; i < 10_000; i++) expect(l[i]).toBeLessThanOrEqual(l[i - 1]) // only ever goes down
  })

  it('gives an excerpt exactly the fades the whole track would have there', () => {
    const trim = { start: 1, end: 9, fadeOut: true }
    const whole = ones(10_000)
    applyTrimFades(whole, ones(10_000), 0, trim, 10_000, RATE)
    const part = ones(3000)
    applyTrimFades(part, ones(3000), 6000, trim, 10_000, RATE)
    expect(part).toEqual(whole.slice(6000, 9000))
  })
})

describe('times', () => {
  it('shows minutes, seconds and tenths', () => {
    expect(formatTime(0)).toBe('0:00.0')
    expect(formatTime(65.54)).toBe('1:05.5')
    expect(formatTime(59.97)).toBe('1:00.0') // never "0:60.0"
    expect(formatTime(-3)).toBe('0:00.0')
  })
  it('reads what people type', () => {
    expect(parseTime('1:05.5')).toBe(65.5)
    expect(parseTime(' 1:05 ')).toBe(65)
    expect(parseTime('65.5')).toBe(65.5)
    expect(parseTime('0:05,5')).toBe(5.5) // decimal comma (Spanish)
    expect(parseTime('12')).toBe(12)
    for (const bad of ['', 'abc', '1:75', '-3', '1:2:3', '1..2']) expect(parseTime(bad)).toBeUndefined()
  })
  it('reads back what it shows', () => {
    for (const s of [0, 4.2, 65.5, 599.9]) expect(parseTime(formatTime(s))).toBeCloseTo(s, 5)
  })
})

describe('wavePeaks', () => {
  it('gives the loudest sample of each slice, from either channel', () => {
    const l = new Float32Array([0.1, -0.5, 0, 0, 0.2, 0])
    const r = new Float32Array([0, 0, 0, -0.9, 0, 0])
    expect([...wavePeaks(l, r, 3)].map((v) => Math.round(v * 10) / 10)).toEqual([0.5, 0.9, 0.2])
  })
  it('copes with silence, nothing at all and more slices than samples', () => {
    expect([...wavePeaks(new Float32Array(4), new Float32Array(4), 2)]).toEqual([0, 0])
    expect(wavePeaks(new Float32Array(0), new Float32Array(0), 5)).toHaveLength(5)
    expect(wavePeaks(new Float32Array([1]), new Float32Array([0]), 3)).toHaveLength(3)
  })
})
