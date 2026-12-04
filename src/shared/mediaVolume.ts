/**
 * Sound and the live preview: the rules, without the pages (unit tested in tests/mediaVolume.test.ts).
 *
 * The operator's volume is one setting for every video, sound and backing track (it stays where it was set when the
 * next item goes live). A plan item may still set its own level (a quiet video turned up a little); the two are
 * multiplied.
 */

/** the operator's volume from settings or live state: 0…1 in steps of 0.01; anything else is full volume */
export function cleanVolume(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 100) / 100 : undefined
}

/** the operator's volume is so low the room would hear nothing (10 % or less) */
export function isQuiet(volume: unknown): boolean {
  const v = cleanVolume(volume)
  return v !== undefined && v <= 0.1
}

/** what the projector's <video> / <audio> plays at: the item's own level times the operator's volume */
export function playVolume(itemLevel: number | undefined, volume: number | undefined): number {
  const a = typeof itemLevel === 'number' && Number.isFinite(itemLevel) ? Math.min(1, Math.max(0, itemLevel)) : 1
  return a * (cleanVolume(volume) ?? 1)
}

/** the preview is this far from the projector before it jumps to where the projector is */
export const PREVIEW_DRIFT_SECONDS = 0.75

/**
 * Where the operator's muted preview of a live video should jump to, or undefined to leave it: it follows the
 * projector's reported position — exactly while paused (the same frame as the room sees), loosely while playing (a
 * jump every progress report would stutter).
 */
export function previewSeek(previewAt: number, projectorAt: number | undefined, playing: boolean): number | undefined {
  if (projectorAt === undefined || !Number.isFinite(projectorAt) || projectorAt < 0) return undefined
  const off = Math.abs(previewAt - projectorAt)
  return off > (playing ? PREVIEW_DRIFT_SECONDS : 0.05) ? projectorAt : undefined
}
