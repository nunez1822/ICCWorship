/**
 * The song editor's rules, without the page (unit tested in tests/songEditor.test.ts): the song order (the
 * arrangement), naming sections, and the "lines on each slide" choices.
 */
import type { SectionType, Song, SongSection } from './types'
import { sectionLabel } from './songImport'

/** the order the song is sung in: its arrangement, or the sections as written when it has none */
export function songOrder(song: Pick<Song, 'arrangement' | 'sections'>): string[] {
  const ids = new Set(song.sections.map((s) => s.id))
  const order = song.arrangement.filter((id) => ids.has(id))
  return order.length ? order : song.sections.map((s) => s.id)
}

/** an item moved from one place to another (both inside the list) */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length || to < 0 || to >= list.length) return [...list]
  const out = [...list]
  const [x] = out.splice(from, 1)
  out.splice(to, 0, x)
  return out
}

/** "Verse 3" for a third verse; a first chorus is just "Chorus", a second "Chorus 2" */
export function nextSectionLabel(type: SectionType, sections: readonly Pick<SongSection, 'type'>[]): string {
  const n = sections.filter((s) => s.type === type).length + 1
  return sectionLabel(type, type === 'verse' ? n : n > 1 ? n : undefined)
}

/** the name the editor gave it (not one the operator typed): "Verse", "Verse 2", "Chorus" */
export function isDefaultLabel(label: string, type: SectionType): boolean {
  const base = sectionLabel(type)
  return label === base || new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')} \\d+$`).test(label)
}

/**
 * A section whose type changes: a name the editor gave it follows ("Verse 2" → "Chorus"), a name the operator typed
 * ("Coro final") stays.
 */
export function retype(section: SongSection, type: SectionType, sections: readonly SongSection[]): SongSection {
  const label = isDefaultLabel(section.label, section.type)
    ? nextSectionLabel(
        type,
        sections.filter((s) => s.id !== section.id)
      )
    : section.label
  return { ...section, type, label }
}

/** a section deleted: gone from the words and from the song order */
export function withoutSection(song: Pick<Song, 'sections' | 'arrangement'>, id: string): Pick<Song, 'sections' | 'arrangement'> {
  return { sections: song.sections.filter((s) => s.id !== id), arrangement: song.arrangement.filter((x) => x !== id) }
}

/** the section a preview slide comes from (slides carry the section's name) */
export function sectionTypeOf(song: Pick<Song, 'sections'>, label: string | undefined): SectionType | undefined {
  return song.sections.find((s) => s.label === label)?.type
}

/** "Lines on each slide": the usual choices, plus the song's own number if it is another one */
export function linesChoices(current: number): number[] {
  return [...new Set([2, 3, 4, 5, 6, current])].filter((n) => Number.isInteger(n) && n >= 1 && n <= 12).sort((a, b) => a - b)
}
