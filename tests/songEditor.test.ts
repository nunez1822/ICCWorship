import { describe, expect, it } from 'vite-plus/test'
import { isDefaultLabel, linesChoices, moveItem, nextSectionLabel, retype, sectionTypeOf, songOrder, withoutSection } from '@shared/songEditor'
import type { SongSection } from '@shared/types'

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
  it('offers the usual lines-per-slide choices plus the song’s own', () => {
    expect(linesChoices(4)).toEqual([2, 3, 4, 5, 6])
    expect(linesChoices(9)).toEqual([2, 3, 4, 5, 6, 9])
    expect(linesChoices(1)).toEqual([1, 2, 3, 4, 5, 6])
    expect(linesChoices(40)).toEqual([2, 3, 4, 5, 6])
  })
})
