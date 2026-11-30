/**
 * Property-based fuzzing (fast-check) of everything that parses input we don't control: requests and WebSocket
 * messages from anyone on the church Wi-Fi, ids and settings from the renderer, song files people import and the
 * references the operator types. Each property runs a few hundred random (and shrunk, on failure) inputs on every
 * `pnpm test`; the example-based tests in security.test.ts, appUrl.test.ts, songImport.test.ts and scripture.test.ts
 * pin the exact behaviour. OpenSSF Scorecard's Fuzzing check recognises fast-check property tests.
 *
 * A longer run, e.g. before a release or after changing a parser: `FUZZ_RUNS=20000 pnpm test tests/fuzz.test.ts`
 * (PowerShell: `$env:FUZZ_RUNS=20000; pnpm test tests/fuzz.test.ts`). A failure prints the seed and the shrunk input.
 */
import { describe, expect, it } from 'vite-plus/test'
import fc from 'fast-check'
import { join, resolve, sep } from 'node:path'
import {
  isAllowedHost,
  isDevProxyPath,
  isSafeId,
  isSameOrigin,
  MAX_MESSAGE_LENGTH,
  parseRange,
  sanitizeSettingsPatch,
  validateCommand,
  versionIdFrom,
  wsMessageText
} from '@shared/security'
import { parseReference } from '@shared/scriptureRef'
import { detectAndParseSongFile, SongImportError, songFromChordPro, songFromOpenLyrics } from '@shared/songImport'
import { appFile, APP_ORIGIN } from '../src/main/appUrl'
import { within } from '../src/main/pathGuard'

fc.configureGlobal({ numRuns: Number(process.env.FUZZ_RUNS) || 200 })

/** Generous: catastrophic backtracking takes seconds on these inputs, and a busy CI runner must not fail the test. */
const SLOW_MS = 250

/** any string, including lone surrogates and control characters */
const anyText = fc.string({ unit: 'binary', maxLength: 300 })
/** strings built from the characters that matter to a parser, so the interesting cases come up often */
const textOf = (chars: string, maxLength = 200) => fc.string({ unit: fc.constantFrom(...Array.from(chars)), maxLength })

describe('fuzz: ids that become file names', () => {
  it('isSafeId never lets a path separator, dot or drive colon through', () => {
    fc.assert(
      fc.property(fc.oneof(anyText, textOf('ab09_-./\\:\0 '), fc.anything()), (id) => {
        if (!isSafeId(id)) return
        expect(id.length).toBeGreaterThanOrEqual(1)
        expect(id.length).toBeLessThanOrEqual(64)
        expect(id).not.toMatch(/[./\\:\0\s]/)
      })
    )
  })

  it('versionIdFrom always gives a safe id or nothing', () => {
    fc.assert(
      fc.property(fc.oneof(anyText, fc.anything()), (abbrev) => {
        const id = versionIdFrom(abbrev)
        expect(id === '' || isSafeId(id)).toBe(true)
      })
    )
  })

  it('within() never accepts a path outside the folder or the folder itself', () => {
    const root = resolve('C:', 'Users', 'x', 'Documents', 'ICCWorship', 'songs')
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.constantFrom('..', '.', '', 'a', 'B', '..\\..', '../x'), textOf('ab./\\:')), { maxLength: 6 }), (parts) => {
        const p = join(root, ...parts)
        if (!within(root, p)) return
        const full = resolve(p).toLowerCase()
        expect(full.startsWith(root.toLowerCase() + sep)).toBe(true)
      })
    )
  })
})

describe('fuzz: HTTP from the LAN', () => {
  it('parseRange never throws and only returns ranges inside the file', () => {
    const header = fc.oneof(
      anyText,
      fc.tuple(textOf('bytesBYTES '), textOf('0123456789 -,=', 40)).map(([u, r]) => `${u}=${r}`),
      fc.tuple(fc.nat(), fc.nat()).map(([a, b]) => `bytes=${a}-${b}`),
      fc.nat().map((n) => `bytes=-${n}`),
      fc.constant(undefined),
      fc.constant(null)
    )
    fc.assert(
      fc.property(header, fc.oneof(fc.nat(), fc.constantFrom(0, 1, Number.MAX_SAFE_INTEGER)), (h, size) => {
        const r = parseRange(h, size)
        if (r.kind !== 'partial') return
        expect(Number.isSafeInteger(r.start) && Number.isSafeInteger(r.end)).toBe(true)
        expect(r.start).toBeGreaterThanOrEqual(0)
        expect(r.start).toBeLessThanOrEqual(r.end)
        expect(r.end).toBeLessThan(size)
      })
    )
  })

  it('parseRange stays fast on hostile headers (no catastrophic backtracking)', () => {
    fc.assert(
      fc.property(textOf(' \t=-0123456789bytes', 200), (h) => {
        const t = performance.now()
        parseRange(h, 1000)
        expect(performance.now() - t).toBeLessThan(SLOW_MS)
      })
    )
  })

  it('isDevProxyPath refuses every path with a dot segment or an encoded slash, dot or backslash', () => {
    const prefix = fc.constantFrom('/stage/', '/remote/', '/lib/', '/@fs/C:/x/src/shared/', '/node_modules/', '/')
    const escape = fc.constantFrom('..', '.', '%2e%2e', '%2E', '%2f', '%2F', '%5c', '%5C', '\\')
    fc.assert(
      fc.property(prefix, escape, textOf('abc/._'), textOf('abc/._'), (p, e, before, after) => {
        const path = e === '..' || e === '.' ? `${p}${before}/${e}/${after}` : `${p}${before}${e}${after}`
        expect(isDevProxyPath(path)).toBe(false)
      })
    )
  })

  it('isAllowedHost never accepts a registrable domain (DNS rebinding)', () => {
    fc.assert(
      fc.property(fc.domain(), fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined }), (domain, port) => {
        // fc.domain() always ends in a letters-only TLD, so it is never an IP address or a bare machine name
        fc.pre(domain !== 'localhost' && !/\.(local|lan|home|home\.arpa|localdomain|internal)$/.test(domain))
        expect(isAllowedHost(port ? `${domain}:${port}` : domain, 'CHURCH-PC')).toBe(false)
      })
    )
  })

  it('isAllowedHost and isSameOrigin never throw', () => {
    const hostish = fc.oneof(anyText, textOf('[]:.0123456789abcdef-localhost'), fc.constant(undefined))
    fc.assert(
      fc.property(hostish, hostish, anyText, (a, b, machine) => {
        expect(typeof isAllowedHost(a, machine)).toBe('boolean')
        expect(typeof isSameOrigin(a, b)).toBe('boolean')
      })
    )
  })

  it('isSameOrigin refuses an origin on another host', () => {
    fc.assert(
      fc.property(fc.webUrl(), fc.domain(), (origin, host) => {
        fc.pre(new URL(origin).host.toLowerCase() !== host.toLowerCase())
        expect(isSameOrigin(origin, host)).toBe(false)
      })
    )
  })

  it('appFile never maps a URL outside the pages folder', () => {
    const root = join('C:', 'Program Files', 'ICCWorship', 'resources', 'app.asar', 'out', 'renderer')
    const segment = fc.oneof(
      fc.constantFrom('..', '.', '%2e%2e', '%2E%2e', '..%2f', '..%5c', '%2f', '%5c', '%00', 'C:', 'assets', 'index.html', 'a.js', 'x.css'),
      textOf('ab.%25/\\:')
    )
    fc.assert(
      fc.property(fc.array(segment, { maxLength: 6 }), anyText, (parts, junk) => {
        for (const url of [`${APP_ORIGIN}/${parts.join('/')}`, junk, `${APP_ORIGIN}/${junk}`]) {
          const file = appFile(url, root)
          if (file !== null) expect(within(root, file)).toBe(true)
        }
      })
    )
  })
})

describe('fuzz: phone and stage commands', () => {
  const KNOWN = ['next', 'prev', 'nextItem', 'prevItem', 'black', 'clearText', 'logo', 'clearAll', 'clearMessage', 'videoToggle']
  const command = fc.record(
    {
      type: fc.oneof(fc.constantFrom(...KNOWN, 'gotoItem', 'gotoSlide', 'displayLang', 'message', 'stageMessage', 'videoEnded', '__proto__'), anyText),
      index: fc.oneof(fc.integer(), fc.double(), anyText, fc.constant(null)),
      value: fc.oneof(fc.constantFrom('es', 'en', 'both'), anyText),
      text: fc.oneof(fc.string({ maxLength: MAX_MESSAGE_LENGTH + 20 }), fc.integer()),
      extra: fc.anything()
    },
    { requiredKeys: [] }
  )

  it('validateCommand never throws and only returns clean, known commands', () => {
    fc.assert(
      fc.property(fc.oneof(command, fc.anything(), fc.jsonValue()), (raw) => {
        const c = validateCommand(raw)
        if (c === null) return
        const keys = Object.keys(c)
        expect(keys[0]).toBe('type')
        expect(keys.length).toBeLessThanOrEqual(2)
        switch (c.type) {
          case 'gotoItem':
          case 'gotoSlide':
            expect(Number.isSafeInteger(c.index) && c.index >= 0).toBe(true)
            break
          case 'displayLang':
            expect(['es', 'en', 'both']).toContain(c.value)
            break
          case 'message':
          case 'stageMessage':
            expect(typeof c.text).toBe('string')
            expect(c.text.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH)
            break
          default:
            expect(KNOWN).toContain(c.type)
            expect(keys).toEqual(['type'])
        }
      })
    )
  })

  it('a WebSocket message decodes the same whether it arrives whole or in pieces', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 200 }), fc.array(fc.nat(), { maxLength: 5 }), (bytes, cuts) => {
        const at = [...new Set(cuts.map((c) => c % (bytes.length + 1)))].sort((a, b) => a - b)
        const parts = [0, ...at].map((start, i) => bytes.subarray(start, [...at, bytes.length][i]))
        const whole = wsMessageText(bytes)
        expect(wsMessageText(parts)).toBe(whole)
        expect(wsMessageText(bytes.slice().buffer)).toBe(whole)
      })
    )
  })
})

describe('fuzz: settings from the renderer', () => {
  it('sanitizeSettingsPatch never throws, never sets remotePin and keeps only keys it was given', () => {
    const patch = fc.oneof(
      fc.anything(),
      fc.dictionary(
        fc.oneof(
          fc.constantFrom(
            'remotePin',
            'uiLang',
            'port',
            'churchName',
            'messageSeconds',
            'operatorTheme',
            '__proto__',
            'constructor',
            'toString',
            'hasOwnProperty'
          ),
          anyText
        ),
        fc.anything()
      )
    )
    fc.assert(
      fc.property(patch, (p) => {
        const out = sanitizeSettingsPatch(p)
        expect(Object.getPrototypeOf(out)).toBe(Object.prototype)
        expect(out).not.toHaveProperty('remotePin')
        for (const k of Object.keys(out)) expect(Object.keys(p as object)).toContain(k)
      })
    )
  })
})

describe('fuzz: song files and references', () => {
  const songText = fc.oneof(
    anyText,
    fc
      .array(
        fc.oneof(
          textOf('[]{}:<>/="CGAmDE \n'),
          fc.constantFrom('Verse 1', 'Coro', '{title: X}', '{soc}', '{eoc}', '<song>', '</song>', '<verse name="v1"><lines>', '</lines></verse>', '\n\n')
        ),
        { maxLength: 30 }
      )
      .map((a) => a.join('\n'))
  )

  it('detectAndParseSongFile only ever fails with a SongImportError, and never returns an empty song', () => {
    fc.assert(
      fc.property(fc.constantFrom('a.txt', 'b.cho', 'c.xml', 'd.chordpro', 'e', 'f.pro'), songText, (name, content) => {
        try {
          const song = detectAndParseSongFile(name, content)
          expect(song.sections.some((s) => s.en.trim() || s.es.trim())).toBe(true)
        } catch (e) {
          expect(e).toBeInstanceOf(SongImportError)
        }
      })
    )
  })

  it('the ChordPro and OpenLyrics parsers never throw', () => {
    fc.assert(
      fc.property(songText, (text) => {
        songFromChordPro(text)
        songFromOpenLyrics(text)
      })
    )
  })

  it('parseReference never throws, stays fast and only returns real chapter and verse numbers', () => {
    const ref = fc.oneof(
      anyText,
      fc
        .tuple(
          fc.constantFrom('', '1 ', '2', 'I ', 'San ', 'primera '),
          fc.constantFrom('Juan', 'John', 'Gen', 'Salmos', 'Cor', 'xyz', ''),
          textOf('0123456789:.,;-–— ', 40)
        )
        .map((p) => p.join(' ')),
      textOf(' .abcdeJ1:', 2000)
    )
    fc.assert(
      fc.property(ref, (input) => {
        const t = performance.now()
        const r = parseReference(input)
        expect(performance.now() - t).toBeLessThan(SLOW_MS)
        if (!r.ok) return
        expect(r.ref.segments.length).toBeGreaterThan(0)
        for (const s of r.ref.segments) {
          for (const n of [s.startChapter, s.endChapter, s.startVerse, s.endVerse]) if (n !== undefined) expect(Number.isSafeInteger(n) && n >= 1).toBe(true)
        }
      })
    )
  })
})
