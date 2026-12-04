import { describe, expect, it } from 'vite-plus/test'
import { cueAt, cueRange, mergeTake, MIN_GAP_SECONDS, moveCue, tapTime } from '@shared/timing'
import { cleanTimings } from '@shared/tracks'

describe('cueAt', () => {
  const marks = [4, 20, 35]
  it('is the intro before the first slide, then the last slide that has started', () => {
    expect(cueAt(marks, 0)).toBe(-1)
    expect(cueAt(marks, 3.99)).toBe(-1)
    expect(cueAt(marks, 4)).toBe(0)
    expect(cueAt(marks, 34.9)).toBe(1)
    expect(cueAt(marks, 500)).toBe(2)
    expect(cueAt([], 10)).toBe(-1)
  })
})

describe('tapTime', () => {
  it('takes the moment of the tap', () => {
    expect(tapTime([], 4.2)).toBe(4.2)
    expect(tapTime([4], 9)).toBe(9)
  })
  it('never puts two slides at the same moment or out of order (a double tap, a tap after a jump back)', () => {
    expect(tapTime([4], 4)).toBeCloseTo(4 + MIN_GAP_SECONDS)
    expect(tapTime([4, 9], 2)).toBeCloseTo(9 + MIN_GAP_SECONDS)
    let m: number[] = []
    for (const t of [1, 1, 1, 0.5]) m = [...m, tapTime(m, t)]
    expect(cleanTimings(m)).toEqual(m.map((x) => Math.round(x * 1000) / 1000)) // what is recorded can be saved
  })
})

describe('mergeTake', () => {
  const before = [4, 20, 35, 50, 62]
  it('fixing one slide is one tap: the slides after it keep their times', () => {
    expect(mergeTake([4, 21.5], before)).toEqual([4, 21.5, 35, 50, 62])
  })
  it('keeps new taps over old times', () => {
    expect(mergeTake([4, 20, 36, 49], before)).toEqual([4, 20, 36, 49, 62])
  })
  it('drops old times the new taps went past (they would land on the wrong slide)', () => {
    // 35 (slide 3) is behind the new 40: slide 3 needs a time again, and so do the ones after it (times never skip a
    // slide, so 50 and 62 can't be kept without landing on slides 3 and 4)
    expect(mergeTake([4, 40], before)).toEqual([4, 40])
    expect(mergeTake([4, 40, 45], before)).toEqual([4, 40, 45, 50, 62]) // tapped past it: the rest are kept again
  })
  it('is the whole take when there was nothing before', () => {
    expect(mergeTake([4, 20], [])).toEqual([4, 20])
    expect(mergeTake([], before)).toEqual(before)
  })
})

describe('moving a cue by hand', () => {
  const marks = [4, 20, 35]
  it('stays between its neighbours', () => {
    expect(cueRange(marks, 1, 180)).toEqual([4 + MIN_GAP_SECONDS, 35 - MIN_GAP_SECONDS])
    expect(cueRange(marks, 0, 180)).toEqual([0, 20 - MIN_GAP_SECONDS])
    expect(cueRange(marks, 2, 180)).toEqual([20 + MIN_GAP_SECONDS, 180])
    expect(moveCue(marks, 1, 2, 180)).toEqual([4, 4.1, 35])
    expect(moveCue(marks, 1, 99, 180)).toEqual([4, 34.9, 35])
    expect(moveCue(marks, 2, 400, 180)).toEqual([4, 20, 180])
    expect(moveCue(marks, 0, 3.456, 180)).toEqual([3.46, 20, 35])
  })
  it('always leaves times that can be saved', () => {
    let m = [4, 20, 35]
    for (const [i, t] of [
      [1, 0],
      [0, 50],
      [2, 0],
      [1, 100]
    ] as const)
      m = moveCue(m, i, t, 180)
    expect(cleanTimings(m)).toEqual(m)
  })
})
