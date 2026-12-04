import { describe, expect, it } from 'vite-plus/test'
import { cleanVolume, isQuiet, playVolume, PREVIEW_DRIFT_SECONDS, previewSeek } from '@shared/mediaVolume'
import { sanitizeSettingsPatch } from '@shared/security'
import { MACHINE_SETTINGS } from '@shared/backupCore'

describe('cleanVolume', () => {
  it('keeps 0…1 in hundredths', () => {
    expect(cleanVolume(0.5)).toBe(0.5)
    expect(cleanVolume(0.123)).toBe(0.12)
    expect(cleanVolume(0)).toBe(0)
    expect(cleanVolume(3)).toBe(1)
    expect(cleanVolume(-1)).toBe(0)
  })
  it('has nothing to say about what is not a number', () => {
    for (const bad of [undefined, null, '0.5', Number.NaN, Infinity]) expect(cleanVolume(bad)).toBeUndefined()
  })
  it('is a setting the operator page may save, and stays with this computer on a restore', () => {
    expect(sanitizeSettingsPatch({ mediaVolume: 0.4 })).toEqual({ mediaVolume: 0.4 })
    expect(sanitizeSettingsPatch({ mediaVolume: 'loud' })).toEqual({})
    expect(MACHINE_SETTINGS).toContain('mediaVolume')
  })
})

describe('isQuiet', () => {
  it('is 10 % or less; unset is full', () => {
    expect(isQuiet(0)).toBe(true)
    expect(isQuiet(0.1)).toBe(true)
    expect(isQuiet(0.15)).toBe(false)
    expect(isQuiet(undefined)).toBe(false)
  })
})

describe('playVolume', () => {
  it("multiplies the item's own level by the operator's volume", () => {
    expect(playVolume(1, 0.5)).toBe(0.5)
    expect(playVolume(0.8, 0.5)).toBeCloseTo(0.4)
    expect(playVolume(0.8, undefined)).toBe(0.8) // no volume set yet: full
    expect(playVolume(undefined, 0.3)).toBe(0.3)
    expect(playVolume(2, 2)).toBe(1) // never above what <audio> accepts
    expect(playVolume(Number.NaN, 0)).toBe(0)
  })
})

describe('previewSeek', () => {
  it('leaves a playing preview alone while it is close to the projector', () => {
    expect(previewSeek(10, 10.5, true)).toBeUndefined()
    expect(previewSeek(10, 10 + PREVIEW_DRIFT_SECONDS + 0.1, true)).toBeCloseTo(10.85)
    expect(previewSeek(30, 2, true)).toBe(2) // the projector jumped back (seek, restart)
  })
  it('shows the same frame as the projector when paused', () => {
    expect(previewSeek(12.4, 12.1, false)).toBe(12.1)
    expect(previewSeek(12.1, 12.12, false)).toBeUndefined()
  })
  it('does nothing without a position from the projector', () => {
    expect(previewSeek(5, undefined, true)).toBeUndefined()
    expect(previewSeek(5, Number.NaN, false)).toBeUndefined()
    expect(previewSeek(5, -1, false)).toBeUndefined()
  })
})
