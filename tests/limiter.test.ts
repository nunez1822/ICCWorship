import { describe, expect, it } from 'vite-plus/test'
import { limitPeaks } from '../src/shared/limiter'

const RATE = 48000
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

function music(seconds: number, seed = 7): [Float32Array, Float32Array] {
  // a tone bed with sharp loud spikes here and there, like a loud master after a key change
  let s = seed
  const l = new Float32Array(seconds * RATE)
  const r = new Float32Array(seconds * RATE)
  for (let i = 0; i < l.length; i++) {
    l[i] = 0.5 * Math.sin((2 * Math.PI * 220 * i) / RATE)
    r[i] = 0.5 * Math.sin((2 * Math.PI * 330 * i) / RATE)
  }
  for (let k = 0; k < seconds * 4; k++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff
    const at = s % (l.length - 100)
    for (let i = 0; i < 40; i++) l[at + i] += 0.9 * Math.sin((Math.PI * i) / 40)
  }
  return [l, r]
}

describe('limitPeaks', () => {
  it('never lets a sample over the ceiling', () => {
    const [l, r] = music(5)
    expect(peak(l)).toBeGreaterThan(1.2)
    expect(limitPeaks(l, r)).toBeLessThan(0.75)
    expect(peak(l)).toBeLessThanOrEqual(0.891 + 1e-6)
    expect(peak(r)).toBeLessThanOrEqual(0.891 + 1e-6)
  })

  it('leaves a signal under the ceiling exactly as it was', () => {
    const l = new Float32Array(RATE).map((_, i) => 0.8 * Math.sin(i / 10))
    const r = l.map((v) => -v)
    const [cl, cr] = [l.slice(), r.slice()]
    expect(limitPeaks(l, r)).toBe(1)
    expect(l).toEqual(cl)
    expect(r).toEqual(cr)
  })

  it('turns down only the moments around a peak, both channels alike', () => {
    const l = new Float32Array(RATE).fill(0.5)
    const r = new Float32Array(RATE).fill(0.25)
    l[RATE / 2] = 1.5
    limitPeaks(l, r)
    expect(Math.abs(l[RATE / 2])).toBeLessThanOrEqual(0.891 + 1e-6)
    // the same gain on the right
    expect(r[RATE / 2 - 10] / 0.25).toBeCloseTo(l[RATE / 2 - 10] / 0.5, 6)
    // untouched well before (more than the 5 ms attack), and back to nearly full level 0.4 s after
    expect(l[RATE / 2 - 300]).toBe(0.5)
    expect(l[RATE / 2 + 0.4 * RATE]).toBeGreaterThan(0.495)
    // the gain (seen on the steady right channel) glides down and back up: no jump from one sample to the next
    let jump = 0
    for (let i = RATE / 2 - 300; i < RATE - 1; i++) jump = Math.max(jump, Math.abs(r[i + 1] - r[i]) / 0.25)
    expect(jump).toBeLessThan(0.002)
  })

  it('handles a peak at the very start and the very end', () => {
    const l = new Float32Array(1000).fill(0.1)
    const r = new Float32Array(1000).fill(0.1)
    l[0] = 2
    r[999] = -2
    limitPeaks(l, r)
    expect(Math.abs(l[0])).toBeLessThanOrEqual(0.891 + 1e-6)
    expect(Math.abs(r[999])).toBeLessThanOrEqual(0.891 + 1e-6)
  })
})
