import { describe, expect, it } from 'vite-plus/test'
import {
  breaksTiming,
  isDefaultLabel,
  linesOther,
  moveItem,
  nextSectionLabel,
  retype,
  sectionTypeOf,
  songOrder,
  timingFits,
  withoutSection
} from '@shared/songEditor'
import { slidesTimingKey, songToSlides } from '@shared/slides'
import type { Song, SongSection } from '@shared/types'

const sec = (id: string, type: SongSection['type'], label: string): SongSection => ({ id, type, label, en: '', es: '' })
const sections = [sec('v1', 'verse', 'Verse 1'), sec('c', 'chorus', 'Chorus'), sec('v2', 'verse', 'Verse 2')]

describe('songOrder', () => {
  it('is the sections as written when there is no arrangement', () => {
    expect(songOrder({ sections, arrangement: [] })).toEqual(['v1', 'c', 'v2'])
  })
  it('is the arrangement, without sections that no longer exist', () => {
    expect(songOrder({ sections, arrangement: ['v1', 'c', 'v2', 'c'] })).toEqual(['v1', 'c', 'v2', 'c'])
    expect(songOrder({ sections, arrangement: ['v1', 'gone', 'c'] })).toEqual(['v1', 'c'])
    expect(songOrder({ sections, arrangement: ['gone'] })).toEqual(['v1', 'c', 'v2'])
  })
})

describe('moveItem', () => {
  it('moves one item, leaving the list alone when the move makes no sense', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b'])
    expect(moveItem(['a', 'b'], -1, 0)).toEqual(['a', 'b'])
  })
})

describe('section names', () => {
  it('numbers verses always, other sections from the second one', () => {
    expect(nextSectionLabel('verse', sections)).toBe('Verse 3')
    expect(nextSectionLabel('chorus', sections)).toBe('Chorus 2')
    expect(nextSectionLabel('bridge', sections)).toBe('Bridge')
  })
  it('knows a name the editor gave from one the operator typed', () => {
    expect(isDefaultLabel('Verse 2', 'verse')).toBe(true)
    expect(isDefaultLabel('Chorus', 'chorus')).toBe(true)
    expect(isDefaultLabel('Pre-Chorus 2', 'pre')).toBe(true)
    expect(isDefaultLabel('Coro final', 'chorus')).toBe(false)
    expect(isDefaultLabel('Verse 2b', 'verse')).toBe(false)
    expect(isDefaultLabel('Chorus', 'verse')).toBe(false)
  })
  it('never gives two sections the same name', () => {
    // a verse deleted: the next one fills the gap
    expect(nextSectionLabel('verse', [sec('a', 'verse', 'Verse 1'), sec('c', 'verse', 'Verse 3')])).toBe('Verse 2')
    expect(nextSectionLabel('chorus', [sec('c2', 'chorus', 'Chorus 2')])).toBe('Chorus')
    expect(nextSectionLabel('chorus', [sec('c', 'chorus', 'Chorus'), sec('c3', 'chorus', 'Chorus 2')])).toBe('Chorus 3')
    // a typed name that looks like ours still counts as taken
    expect(nextSectionLabel('verse', [sec('x', 'other', 'Verse 1')])).toBe('Verse 2')
  })
  it('a type changed by mistake and back gets its own name back, not a copy of another', () => {
    const song = [sec('v1', 'verse', 'Verse 1'), sec('v2', 'verse', 'Verse 2'), sec('v3', 'verse', 'Verse 3'), sec('c', 'chorus', 'Chorus')]
    const asChorus = retype(song[1], 'chorus', song)
    expect(asChorus.label).toBe('Chorus 2')
    const after = song.map((x) => (x.id === 'v2' ? asChorus : x))
    expect(retype(asChorus, 'verse', after).label).toBe('Verse 2')
  })
  it('a new type renames a given name, never a typed one', () => {
    expect(retype(sections[2], 'bridge', sections)).toMatchObject({ type: 'bridge', label: 'Bridge' })
    expect(retype(sections[2], 'chorus', sections)).toMatchObject({ type: 'chorus', label: 'Chorus 2' })
    const typed = sec('x', 'chorus', 'Coro final')
    expect(retype(typed, 'tag', [...sections, typed])).toMatchObject({ type: 'tag', label: 'Coro final' })
  })
})

describe('withoutSection', () => {
  it('removes the section and every place it is sung', () => {
    expect(withoutSection({ sections, arrangement: ['v1', 'c', 'v2', 'c'] }, 'c')).toEqual({
      sections: [sections[0], sections[2]],
      arrangement: ['v1', 'v2']
    })
  })
})

describe('preview helpers', () => {
  it('finds the section type of a slide by its name', () => {
    expect(sectionTypeOf({ sections }, 'Chorus')).toBe('chorus')
    expect(sectionTypeOf({ sections }, 'Nope')).toBeUndefined()
  })
  it('offers every other number of lines beside the usual buttons, and the song’s own odd one', () => {
    expect(linesOther(4)).toEqual([1, 7, 8, 9, 10, 11, 12])
    expect(linesOther(9)).toEqual([1, 7, 8, 9, 10, 11, 12])
    expect(linesOther(40)).toEqual([1, 7, 8, 9, 10, 11, 12, 40]) // an imported song keeps showing what it has
  })
})

describe('recorded timing and layout edits', () => {
  const base: Song = {
    id: 's',
    title: 'T',
    tags: [],
    linesPerSlide: 4,
    arrangement: [],
    createdAt: 0,
    updatedAt: 0,
    sections: [
      { id: 'v1', type: 'verse', label: 'Verse 1', en: 'a\nb', es: '' },
      { id: 'c', type: 'chorus', label: 'Chorus', en: 'c\nd', es: '' }
    ]
  }
  const slides = songToSlides(base)
  const timed: Song = { ...base, track: { url: 'u', sourceName: '', vocalsRemoved: false, timings: [1, 5], timingsKey: slidesTimingKey(slides) } }
  it('knows when the timing fits', () => {
    expect(timingFits(timed)).toBe(true)
    expect(timingFits(base)).toBe(false)
  })
  it('a renamed, reordered or re-split song breaks it; a typo does not', () => {
    expect(breaksTiming(timed, { sections: [timed.sections[0], { ...timed.sections[1], label: 'Bridge' }] })).toBe(true)
    expect(breaksTiming(timed, { arrangement: ['c', 'v1'] })).toBe(true)
    expect(breaksTiming(timed, { linesPerSlide: 1 })).toBe(true)
    expect(breaksTiming(timed, { sections: [{ ...timed.sections[0], en: 'a\nB' }, timed.sections[1]] })).toBe(false)
    expect(breaksTiming(base, { linesPerSlide: 1 })).toBe(false) // nothing recorded: nothing to break
  })
})
