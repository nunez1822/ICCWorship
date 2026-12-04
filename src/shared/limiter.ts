/**
 * A look-ahead peak limiter for a finished backing track (unit tested in tests/limiter.test.ts).
 *
 * Changing the key of a loud master moves the phases its own limiter had lined up: the level stays, but short peaks
 * rise by up to ~3 dB (on a commercial recording about 1 sample in 2000 goes over full scale). Turning the whole song
 * down for those would make it quieter than the rest of the service; this turns down only the moments around them.
 *
 * - The gain at each sample is at most `ceiling / peak` for every sample in the next `attack` (a sliding minimum),
 *   averaged over that same length: the gain glides down over `attack` and reaches the needed value exactly at the
 *   peak, so nothing goes over and nothing clicks. Then it glides back up (exponentially, `release`).
 * - Both channels get the same gain (the stereo picture doesn't move).
 * - In place, in one pass, with buffers the size of the attack only: a 20-minute song needs no second copy.
 */
const RATE = 48000

export interface LimiterOptions {
  /** the highest sample value let through (0.891 = −1 dBFS: room for the Opus decoder's overshoot) */
  ceiling?: number
  attackMs?: number
  releaseMs?: number
}

/** Limit the peaks of a stereo signal, in place. Returns the lowest gain it used (1 = nothing was over). */
export function limitPeaks(left: Float32Array, right: Float32Array, o: LimiterOptions = {}): number {
  const ceiling = o.ceiling ?? 0.891
  const w = Math.max(1, Math.round(((o.attackMs ?? 5) / 1000) * RATE))
  const rel = Math.exp(-1 / (((o.releaseMs ?? 80) / 1000) * RATE))
  const len = Math.min(left.length, right.length)
  // the gain each sample needs on its own
  const need = (j: number) => {
    if (j >= len) return 1
    const p = Math.max(Math.abs(left[j]), Math.abs(right[j]))
    return p > ceiling ? ceiling / p : 1
  }
  // sliding minimum over the last w needs (a monotonic queue in a ring of w + 1 slots)
  const qIdx = new Int32Array(w + 1)
  const qVal = new Float64Array(w + 1)
  let head = 0
  let size = 0
  // the last w minimums and their sum (the average over the next w samples, seen from w − 1 samples back)
  const mins = new Float64Array(w).fill(1)
  let sum = w
  let gain = 1
  let lowest = 1
  for (let j = 0; j < len + w - 1; j++) {
    const g = need(j)
    while (size > 0 && qVal[(head + size - 1) % (w + 1)] >= g) size--
    const slot = (head + size) % (w + 1)
    qIdx[slot] = j
    qVal[slot] = g
    size++
    while (qIdx[head] <= j - w) {
      head = (head + 1) % (w + 1)
      size--
    }
    const m = qVal[head]
    sum += m - mins[j % w]
    mins[j % w] = m
    if (j % w === w - 1) sum = mins.reduce((a, b) => a + b, 0) // no rounding drift over a long song
    // sample i = j − w + 1 now has every minimum it averages
    const i = j - w + 1
    if (i < 0) continue
    const safe = Math.min(1, sum / w)
    gain = Math.min(safe, 1 - rel * (1 - gain))
    if (gain < 1) {
      if (gain < lowest) lowest = gain
      left[i] *= gain
      right[i] *= gain
    }
  }
  return lowest
}
