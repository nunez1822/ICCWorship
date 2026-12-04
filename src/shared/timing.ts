/**
 * Recording when each slide of a song starts in its backing track: the rules, without the window (unit tested in
 * tests/timing.test.ts). `marks[i]` is the second slide i appears; there may be fewer marks than slides while
 * recording.
 */

/** two slides never start closer together than this (a double tap is not two slides) */
export const MIN_GAP_SECONDS = 0.1
/** "Record from here" starts the music this long before the slide's time, to get into the beat */
export const LEAD_IN_SECONDS = 3

/** the slide on screen at second `t`: the last one that has started, or −1 for the intro (before slide 1) */
export function cueAt(marks: readonly number[], t: number): number {
  let i = -1
  while (i + 1 < marks.length && marks[i + 1] <= t) i++
  return i
}

/** a tap at second `t` while recording: the next slide's time (never before the previous one, nor at the same moment) */
export function tapTime(marks: readonly number[], t: number): number {
  const prev = marks.at(-1)
  return prev === undefined ? Math.max(0, t) : Math.max(prev + MIN_GAP_SECONDS, t)
}

/**
 * After "Record from here": the new taps, then the old times of the slides after the last tap, for as long as they
 * still come later — so fixing one slide is one tap and Stop. An old time that the new taps passed (and every one
 * after it) is dropped rather than shifted onto the wrong slide: those slides need a time again.
 */
export function mergeTake(taken: readonly number[], before: readonly number[]): number[] {
  const out = [...taken]
  for (let i = taken.length; i < before.length; i++) {
    const last = out.at(-1)
    if (last !== undefined && before[i] < last + MIN_GAP_SECONDS) break
    out.push(before[i])
  }
  return out
}

/** where slide i's time may go when moved by hand: after the slide before it and before the slide after it */
export function cueRange(marks: readonly number[], i: number, seconds: number): [number, number] {
  const lo = i > 0 ? marks[i - 1] + MIN_GAP_SECONDS : 0
  const hi = i + 1 < marks.length ? marks[i + 1] - MIN_GAP_SECONDS : seconds
  return [lo, Math.max(lo, hi)]
}

/** slide i's time moved to `t`, kept inside its range, to a hundredth of a second */
export function moveCue(marks: readonly number[], i: number, t: number, seconds: number): number[] {
  const [lo, hi] = cueRange(marks, i, seconds)
  const v = Math.round(Math.min(hi, Math.max(lo, t)) * 100) / 100
  return marks.map((x, j) => (j === i ? v : x))
}
