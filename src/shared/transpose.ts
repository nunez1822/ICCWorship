/**
 * Moving a song's chords up or down (unit tested in tests/transpose.test.ts).
 *
 * Chords are the ChordPro ones in the lyrics ("[G]Amazing [D/F#]grace") and the song's Key field. Both ways of
 * naming notes that a bilingual band uses are understood and kept: letters (C D E F G A B) and the Spanish names
 * (Do Re Mi Fa Sol La Si). Anything in brackets that isn't clearly a chord ("[Chorus]", "[x2]", "[N.C.]") is left
 * alone, as is anything outside brackets.
 *
 * Sharps or flats: from the NEW key, the way musicians write it (F, B♭, E♭, A♭, D♭ and Dm, Gm, Cm, Fm, B♭m use flats;
 * the rest sharps). A note outside the key is written by what it is in that key: a borrowed ♭3, ♭6, ♭7 (B♭ in C) or ♭2
 * with a flat, a ♯4 or a minor key's raised 6th / 7th (C♯ in D minor) with a sharp. So moving up and back down gives
 * back exactly what was written. The key is the Key field's, or else the song's first chord.
 */
import type { Song, SongSection } from './types'

type System = 'letter' | 'solfege'

interface Note {
  pc: number
  system: System
  /** written in capitals ("SOL", "DO#") */
  caps: boolean
}

export interface Chord {
  root: Note
  /** what follows the root: "m7", "sus4", "maj7(#11)"… */
  suffix: string
  bass?: Note
}

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const SOLFEGE: [string, number][] = [
  ['Sol', 7],
  ['Do', 0],
  ['Re', 2],
  ['Mi', 4],
  ['Fa', 5],
  ['La', 9],
  ['Si', 11]
]
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const SOLFEGE_SHARP = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si']
const SOLFEGE_FLAT = ['Do', 'Reb', 'Re', 'Mib', 'Mi', 'Fa', 'Solb', 'Sol', 'Lab', 'La', 'Sib', 'Si']

/** what may follow a root: chord qualities, extensions and alterations — never a word like "horus" or "olo" */
const SUFFIX = /^(?:maj|min|dim|aug|sus|add|alt|omit|no|mi|ma|m|M|Δ|°|º|ø|\+|-|\d|\(|\)|#|♯|b|♭|,|\.)*$/

const mod12 = (n: number) => ((n % 12) + 12) % 12

function accidental(c: string | undefined): number {
  return c === '#' || c === '♯' ? 1 : c === 'b' || c === '♭' ? -1 : 0
}

/** a root at the start of `s`, in one system: the note and how many characters it took */
function readNote(s: string, system: System): { note: Note; length: number } | null {
  if (system === 'letter') {
    const m = /^([A-G])([#♯b♭]?)/.exec(s)
    if (!m) return null
    return { note: { pc: mod12(LETTER_PC[m[1]] + accidental(m[2])), system, caps: false }, length: m[0].length }
  }
  for (const [name, pc] of SOLFEGE) {
    const head = s.slice(0, name.length)
    const caps = head === name.toUpperCase()
    if (head !== name && !caps) continue
    const acc = s[name.length]
    const a = accidental(acc)
    return { note: { pc: mod12(pc + a), system, caps }, length: name.length + (a ? 1 : 0) }
  }
  return null
}

function parseIn(s: string, system: System): Chord | null {
  const r = readNote(s, system)
  if (!r) return null
  let rest = s.slice(r.length)
  let bass: Note | undefined
  const slash = rest.lastIndexOf('/')
  if (slash >= 0) {
    const b = readNote(rest.slice(slash + 1), system)
    if (b && b.length === rest.length - slash - 1) {
      bass = b.note
      rest = rest.slice(0, slash)
    }
  }
  // "/" is left only in a 6/9 chord ("C6/9")
  if (!SUFFIX.test(rest.replace(/(?<=\d)\/(?=\d)/g, ''))) return null
  return { root: r.note, suffix: rest, bass }
}

/** "G", "Am7", "D/F#", "Sol", "Rem", "La/Do#"… or null for anything that isn't clearly a chord */
export function parseChord(s: string): Chord | null {
  if (!s || s.length > 24) return null
  // Spanish names first ("Do" is Do, not D + "o"); "Fadd9" fails as Fa + "dd9" and is read as F + "add9"
  return parseIn(s, 'solfege') ?? parseIn(s, 'letter')
}

/** a key: its tonic and whether it is minor */
export interface KeyRef {
  pc: number
  minor: boolean
}
/** how to write black-key notes: always flats / always sharps, or as the notes of a key */
type Spelling = boolean | KeyRef

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]

/** is this note (a black key) written with a flat in this key? */
export function flatInKey(pc: number, key: KeyRef): boolean {
  const majorTonic = key.minor ? mod12(key.pc + 3) : mod12(key.pc)
  // a note of the key: the key's own sharps or flats
  if (MAJOR_SCALE.includes(mod12(pc - majorTonic))) return keyUsesFlats(key.pc, key.minor)
  // outside the key, by its degree: ♭2 ♭3 ♭6 ♭7 in major; ♭2 in minor (its ♮3, ♯4, ♮6, ♮7 are raised: sharps)
  const d = mod12(pc - key.pc)
  return key.minor ? d === 1 : [1, 3, 8, 10].includes(d)
}

function spell(n: Note, spelling: Spelling, unicode: boolean): string {
  const flats = typeof spelling === 'boolean' ? spelling : flatInKey(n.pc, spelling)
  const name = (n.system === 'letter' ? (flats ? FLAT_NAMES : SHARP_NAMES) : flats ? SOLFEGE_FLAT : SOLFEGE_SHARP)[n.pc]
  // the note's name, then its sharp or flat (never part of a name: no note name ends in "b")
  const acc = name.length > 1 && /[#b]$/.test(name) ? name.slice(-1) : ''
  const base = acc ? name.slice(0, -1) : name
  return (n.caps ? base.toUpperCase() : base) + (unicode ? { '#': '♯', b: '♭', '': '' }[acc] : acc)
}

/** "m", "m7", "mi", "min", "-7" are minor; "maj7", "M7", "7" are not */
function isMinor(suffix: string): boolean {
  return /^(?:m(?!a)|-)/.test(suffix)
}

/** whether a key is written with flats: F B♭ E♭ A♭ D♭ major, D G C F B♭ minor (their relative majors) */
export function keyUsesFlats(pc: number, minor: boolean): boolean {
  const major = minor ? mod12(pc + 3) : mod12(pc)
  return [5, 10, 3, 8, 1].includes(major)
}

function transposeParsed(c: Chord, semitones: number, flats: Spelling, unicode: boolean): string {
  const move = (n: Note): Note => ({ ...n, pc: mod12(n.pc + semitones) })
  return spell(move(c.root), flats, unicode) + c.suffix + (c.bass ? '/' + spell(move(c.bass), flats, unicode) : '')
}

/** one chord moved, or null when `chord` isn't one */
export function transposeChord(chord: string, semitones: number, flats: Spelling, unicode = /[♯♭]/.test(chord)): string | null {
  const c = parseChord(chord)
  return c ? transposeParsed(c, semitones, flats, unicode) : null
}

/** every [chord] in a text moved; a bracket may hold several chords ("[G  D]"), and anything else stays as it is */
export function transposeText(text: string, semitones: number, flats: Spelling): string {
  if (!mod12(semitones)) return text
  const unicode = /[♯♭]/.test(text)
  return text.replace(/\[([^\]\n]*)\]/g, (whole, inner: string) => {
    const parts = inner.split(/(\s+)/)
    const words = parts.filter((p) => p && !/^\s+$/.test(p))
    if (!words.length || !words.every((w) => parseChord(w))) return whole
    return '[' + parts.map((p) => (p && !/^\s+$/.test(p) ? transposeChord(p, semitones, flats, unicode) : p)).join('') + ']'
  })
}

/** the chord-like words of a Key field ("G", "Am", "Sol", "G / Sol", "A major"), each moved; the rest stays */
export function transposeKeyField(key: string, semitones: number, flats: Spelling): string {
  if (!mod12(semitones)) return key
  const unicode = /[♯♭]/.test(key)
  return key.replace(/[^\s/(),]+/g, (w) => transposeChord(w, semitones, flats, unicode) ?? w)
}

/** the song's key: the first chord in its Key field, else its first chord in the lyrics */
export function songKey(song: Pick<Song, 'key' | 'sections'>): Chord | null {
  for (const w of (song.key || '').match(/[^\s/(),]+/g) ?? []) {
    const c = parseChord(w)
    if (c) return c
  }
  for (const sec of song.sections) {
    for (const text of [sec.en, sec.es]) {
      for (const m of (text || '').matchAll(/\[([^\]\n]*)\]/g)) {
        const c = parseChord(m[1].trim().split(/\s+/)[0] ?? '')
        if (c) return c
      }
    }
  }
  return null
}

/** the key a move lands on, spelled the usual way ("G" + 2 → "A", "F" + 1 → "F#", "Am" + 1 → "Bbm") */
export function keyName(key: Chord, semitones = 0): string {
  const pc = mod12(key.root.pc + semitones)
  const minor = isMinor(key.suffix)
  return spell({ ...key.root, pc }, keyUsesFlats(pc, minor), false) + (minor ? 'm' : '')
}

/** can the song be moved at all (it has chords or a key)? */
export function canTranspose(song: Pick<Song, 'key' | 'sections'>): boolean {
  return songKey(song) !== null
}

/** the song's chords and Key field moved by `semitones`, or null when it has neither */
export function transposeSong(song: Pick<Song, 'key' | 'sections'>, semitones: number): { key?: string; sections: SongSection[] } | null {
  const k = songKey(song)
  if (!k) return null
  // every note written as a note of the new key (see flatInKey)
  const flats: KeyRef = { pc: mod12(k.root.pc + semitones), minor: isMinor(k.suffix) }
  const sections = song.sections.map((s) => ({ ...s, en: transposeText(s.en, semitones, flats), es: transposeText(s.es, semitones, flats) }))
  return song.key === undefined ? { sections } : { key: transposeKeyField(song.key, semitones, flats), sections }
}
