import { describe, expect, it } from 'vite-plus/test'
import {
  canTranspose,
  keyName,
  keyUsesFlats,
  parseChord,
  songKey,
  transposeChord,
  transposeKeyField,
  transposeSong,
  transposeText
} from '../src/shared/transpose'
import { hasChords } from '../src/shared/slides'
import type { SongSection } from '../src/shared/types'

const sec = (en: string, es = ''): SongSection => ({ id: 's', type: 'verse', label: 'Verse 1', en, es })

describe('parseChord', () => {
  it('reads letter chords', () => {
    for (const c of [
      'C',
      'G',
      'Am',
      'F#m7',
      'Bb',
      'Ebmaj7',
      'Dsus4',
      'Cadd9',
      'G/B',
      'D/F#',
      'Am7/G',
      'C#m7b5',
      'E7(#9)',
      'Bdim',
      'Caug',
      'C6/9',
      'A-7',
      'G°',
      'Cø7',
      'B♭',
      'F♯m',
      'Fadd9',
      'Faug'
    ]) {
      expect(parseChord(c), c).not.toBeNull()
    }
  })

  it('reads Spanish note names', () => {
    for (const c of ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si', 'Rem', 'Sol7', 'Fa#m', 'Sib', 'Mibmaj7', 'La/Do#', 'SOL', 'DO#m']) {
      expect(parseChord(c), c).not.toBeNull()
    }
    expect(parseChord('Sol')?.root).toEqual({ pc: 7, system: 'solfege', caps: false })
    expect(parseChord('Sib')?.root.pc).toBe(10)
  })

  it('tells Fa from F + "add9"', () => {
    expect(parseChord('Fa')?.root.system).toBe('solfege')
    expect(parseChord('Fadd9')).toMatchObject({ root: { pc: 5, system: 'letter' }, suffix: 'add9' })
  })

  it('leaves words and markers alone', () => {
    for (const w of ['Chorus', 'Coda', 'Intro', 'x2', 'N.C.', 'Solo', 'Bob', 'Dad', 'Repeat', '', 'Am Am', 'G/H', 'Lado']) {
      expect(parseChord(w), w).toBeNull()
    }
  })
})

describe('transposeChord', () => {
  it('moves the root and the bass, keeping the rest', () => {
    expect(transposeChord('G', 2, false)).toBe('A')
    expect(transposeChord('Am7', 2, false)).toBe('Bm7')
    expect(transposeChord('D/F#', 2, false)).toBe('E/G#')
    expect(transposeChord('Cmaj7(#11)', -1, false)).toBe('Bmaj7(#11)')
    expect(transposeChord('C6/9', 5, true)).toBe('F6/9')
    expect(transposeChord('B', 1, false)).toBe('C')
    expect(transposeChord('C', -1, false)).toBe('B')
  })

  it('spells with flats or sharps as asked', () => {
    expect(transposeChord('A', 1, true)).toBe('Bb')
    expect(transposeChord('A', 1, false)).toBe('A#')
    expect(transposeChord('Bb', 2, false)).toBe('C')
  })

  it('keeps Spanish names, capitals and ♯/♭ signs', () => {
    expect(transposeChord('Sol', 2, false)).toBe('La')
    expect(transposeChord('Rem', 3, true)).toBe('Fam')
    expect(transposeChord('La', 1, true)).toBe('Sib')
    expect(transposeChord('La/Do#', 2, false)).toBe('Si/Re#')
    expect(transposeChord('SOL', 1, true)).toBe('LAb')
    expect(transposeChord('A♭', 2, true)).toBe('B♭')
    expect(transposeChord('F♯m', 1, false)).toBe('Gm')
  })

  it('returns null for what is not a chord', () => {
    expect(transposeChord('Chorus', 2, false)).toBeNull()
  })
})

describe('transposeText', () => {
  it('moves every bracketed chord and nothing else', () => {
    expect(transposeText('[G]Amazing [D/F#]grace how [Em]sweet', 2, false)).toBe('[A]Amazing [E/G#]grace how [F#m]sweet')
    expect(transposeText('[Chorus] [x2] [N.C.] A G sing', 2, false)).toBe('[Chorus] [x2] [N.C.] A G sing')
    expect(transposeText('[G  D]', 2, false)).toBe('[A  E]')
    expect(transposeText('[G Chorus]', 2, false)).toBe('[G Chorus]')
  })

  it('uses ♯/♭ when the text already does', () => {
    expect(transposeText('[G]one [A]two', 3, true)).toBe('[Bb]one [C]two')
    expect(transposeText('[G]one [B♭]two', 3, true)).toBe('[B♭]one [D♭]two')
  })

  it('does nothing for 0 or a whole octave', () => {
    expect(transposeText('[G]x', 0, false)).toBe('[G]x')
    expect(transposeText('[G]x', 12, false)).toBe('[G]x')
  })
})

describe('keys', () => {
  it('knows which keys are written with flats', () => {
    expect([0, 2, 4, 6, 7, 9, 11].map((pc) => keyUsesFlats(pc, false))).toEqual(Array(7).fill(false))
    expect([1, 3, 5, 8, 10].map((pc) => keyUsesFlats(pc, false))).toEqual(Array(5).fill(true))
    // minor keys: their relative major
    expect(keyUsesFlats(2, true)).toBe(true) // Dm (F)
    expect(keyUsesFlats(7, true)).toBe(true) // Gm (Bb)
    expect(keyUsesFlats(9, true)).toBe(false) // Am (C)
    expect(keyUsesFlats(4, true)).toBe(false) // Em (G)
  })

  it('names the new key the usual way', () => {
    const g = parseChord('G')!
    expect(keyName(g)).toBe('G')
    expect(keyName(g, 2)).toBe('A')
    expect(keyName(g, -2)).toBe('F')
    expect(keyName(g, 3)).toBe('Bb')
    expect(keyName(g, -1)).toBe('F#')
    expect(keyName(parseChord('Am')!, 1)).toBe('Bbm')
    expect(keyName(parseChord('Sol')!, 1)).toBe('Lab')
  })

  it('moves the chord words of the Key field', () => {
    expect(transposeKeyField('G', 2, false)).toBe('A')
    expect(transposeKeyField('G / Sol', 2, false)).toBe('A / La')
    expect(transposeKeyField('A major', 1, true)).toBe('Bb major')
    expect(transposeKeyField('Capo 2', 2, false)).toBe('Capo 2')
  })

  it('finds the key in the Key field, else in the first chord', () => {
    expect(songKey({ key: 'Capo 2, G', sections: [] })?.root.pc).toBe(7)
    expect(songKey({ key: '', sections: [sec('no chords'), sec('[Chorus] [Em]la [C]la')] })?.root.pc).toBe(4)
    expect(songKey({ sections: [sec('', '[Rem]canto')] })?.root).toMatchObject({ pc: 2, system: 'solfege' })
    expect(songKey({ key: 'unknown', sections: [sec('lyrics only')] })).toBeNull()
  })
})

describe('transposeSong', () => {
  it('moves the lyrics chords in both languages and the key', () => {
    const r = transposeSong({ key: 'G', sections: [sec('[G]Amazing [C]grace', '[Sol]Sublime [Do]gracia')] }, 2)
    expect(r).toEqual({ key: 'A', sections: [sec('[A]Amazing [D]grace', '[La]Sublime [Re]gracia')] })
  })

  it('spells from the new key', () => {
    // G → Ab is a flat key: C becomes Db, not C#
    expect(transposeSong({ key: 'G', sections: [sec('[G]a [C]b [D]c')] }, 1)?.sections[0].en).toBe('[Ab]a [Db]b [Eb]c')
    // F → E is a sharp key
    expect(transposeSong({ key: 'F', sections: [sec('[F]a [Bb]b [C]c')] }, -1)?.sections[0].en).toBe('[E]a [A]b [B]c')
    // no Key field: the first chord is the key
    expect(transposeSong({ sections: [sec('[Dm]a [Bb]b [F]c')] }, 2)?.sections[0].en).toBe('[Em]a [C]b [G]c')
  })

  it('leaves the Key field empty or missing as it was', () => {
    expect(transposeSong({ sections: [sec('[G]x')] }, 2)).not.toHaveProperty('key')
    expect(transposeSong({ key: '', sections: [sec('[G]x')] }, 2)?.key).toBe('')
  })

  it('is null without chords or a key', () => {
    expect(transposeSong({ sections: [sec('words [Chorus]')] }, 2)).toBeNull()
    expect(canTranspose({ sections: [sec('words')] })).toBe(false)
    expect(canTranspose({ key: 'D', sections: [sec('words')] })).toBe(true)
  })

  it('goes back exactly with the opposite move', () => {
    const song = { key: 'E', sections: [sec('[E]a [B/D#]b [C#m7]c [A]d', '[Mi]a [Si/Re#]b [Do#m7]c [La]d')] }
    const up = transposeSong(song, 3)!
    expect(transposeSong({ key: up.key, sections: up.sections }, -3)).toEqual({ key: song.key, sections: song.sections })
  })
})

describe('hasChords', () => {
  it('counts real chords, including Spanish ones, and not section markers', () => {
    expect(hasChords('[G]Amazing')).toBe(true)
    expect(hasChords('[Sol]Sublime')).toBe(true)
    expect(hasChords('[Chorus] sing it again [x2]')).toBe(false)
    expect(hasChords('no chords')).toBe(false)
  })
})

describe('notes outside the key', () => {
  const song = (key: string, en: string) => ({ key, sections: [{ id: 's', type: 'verse' as const, label: 'V', en, es: '' }] })
  it('up and back down gives back exactly what was written (borrowed ♭7 / ♭3 in C)', () => {
    const start = song('C', '[C]a [Bb]b [F]c [Eb]d [Ab/C]e')
    const up = transposeSong(start, 1)!
    expect(up.sections[0].en).toBe('[Db]a [B]b [Gb]c [E]d [A/Db]e')
    const back = transposeSong({ ...start, ...up }, -1)!
    expect(back.key).toBe('C')
    expect(back.sections[0].en).toBe(start.sections[0].en)
  })
  it('writes a borrowed chord by what it is in the new key, in sharp keys too', () => {
    // G major: ♭VII = F, ♭III = Bb, ♭VI = Eb
    expect(transposeSong(song('F', '[F]a [Eb]b [Ab]c [Db]d'), 2)!.sections[0].en).toBe('[G]a [F]b [Bb]c [Eb]d')
  })
  it("writes a minor key's raised 7th with a sharp (the leading tone)", () => {
    expect(transposeSong(song('Cm', '[Cm]a [B]b'), 2)!.sections[0].en).toBe('[Dm]a [C#]b')
    expect(transposeSong(song('Am', '[Am]a [E]b [G#dim]c'), -2)!.sections[0].en).toBe('[Gm]a [D]b [F#dim]c')
  })
  it('works the same with Spanish note names', () => {
    const start = song('Do', '[Do]a [Sib]b [Mib]c')
    const up = transposeSong(start, 1)!
    expect(up.sections[0].en).toBe('[Reb]a [Si]b [Mi]c')
    expect(transposeSong({ ...start, ...up }, -1)!.sections[0].en).toBe(start.sections[0].en)
  })
})
