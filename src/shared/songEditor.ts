/**
 * The song editor's rules, without the page (unit tested in tests/songEditor.test.ts): the song order (the
 * arrangement), naming sections, and the "lines on each slide" choices.
 */
import type { SectionType, Song, SongSection } from './types'
import { sectionLabel } from './songImport'
import { slidesTimingKey, songToSlides } from './slides'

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

/**
 * The name a new section of this type gets: verses are numbered ("Verse 3"); a first chorus is just "Chorus", the
 * next "Chorus 2". Always a name no other section has (after a delete, the gap is filled), so the song order, the
 * preview and the stage never show two "Verse 3".
 */
export function nextSectionLabel(type: SectionType, sections: readonly Pick<SongSection, 'label'>[]): string {
  const taken = new Set(sections.map((s) => s.label))
  if (type !== 'verse' && !taken.has(sectionLabel(type))) return sectionLabel(type)
  for (let n = type === 'verse' ? 1 : 2; ; n++) if (!taken.has(sectionLabel(type, n))) return sectionLabel(type, n)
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

/** "Lines on each slide": the usual numbers as buttons… */
export const LINES_COMMON = [2, 3, 4, 5, 6]
/** …and every other number a song may use (1 to 12, as the song file allows), in a list beside them */
export function linesOther(current: number): number[] {
  const all = [1, 7, 8, 9, 10, 11, 12]
  return Number.isInteger(current) && current > 0 && !all.includes(current) && !LINES_COMMON.includes(current) ? [...all, current].sort((a, b) => a - b) : all
}

/** the backing track's recorded timing fits the song's slides (see slidesTimingKey) */
export function timingFits(song: Song, ccliLicense?: string): boolean {
  const tr = song.track
  if (!tr?.timings || !tr.timingsKey) return false
  const slides = songToSlides(song, { ccliLicense })
  return tr.timingsKey === slidesTimingKey(slides) && tr.timings.length === slides.length
}

/**
 * This change makes the recorded timing stop fitting (a section renamed, moved or deleted, another number of lines
 * on each slide): live, the lyrics would stop following the music — say so when it happens, not on Sunday.
 */
export function breaksTiming(song: Song, patch: Partial<Song>, ccliLicense?: string): boolean {
  return timingFits(song, ccliLicense) && !timingFits({ ...song, ...patch }, ccliLicense)
}
