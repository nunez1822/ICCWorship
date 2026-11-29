import { describe, expect, it } from 'vite-plus/test'
import {
  buildYtdlpArgs,
  canonicalUrl,
  classifyYtdlpError,
  extractYouTubeLink,
  MAX_LIBRARY_SECONDS,
  maxSecondsFor,
  parseStartArgs,
  parseYtdlpLine,
  resultFileOk,
  runOutcome,
  YtProgress,
  type RunReport
} from '@shared/ytDownload'
import { MAX_MINUTES } from '@shared/tracks'

const ID = 'aB3_dE-5gH7'
const paths = { deno: 'C:\\t\\deno\\deno.exe', ffmpegDir: 'C:\\t\\ffmpeg', cacheDir: 'C:\\t\\cache', workDir: 'C:\\t\\downloads\\x' }

describe('extractYouTubeLink', () => {
  const ok = (text: string) => {
    const r = extractYouTubeLink(text)
    return r.ok ? r.id : r.reason
  }
  it('finds the video in every usual form of link', () => {
    for (const t of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://youtube.com/watch?v=${ID}&t=42s`,
      `https://m.youtube.com/watch?feature=share&v=${ID}`,
      `https://music.youtube.com/watch?v=${ID}&si=abcdef`,
      `https://youtu.be/${ID}?si=Xyz123`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube.com/live/${ID}?feature=shared`,
      `https://www.youtube.com/embed/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `http://www.youtube.com/watch?v=${ID}`
    ])
      expect(ok(t), t).toBe(ID)
  })
  it('accepts a link without https:// and inside other text (WhatsApp, share sheets)', () => {
    expect(ok(`youtube.com/watch?v=${ID}`)).toBe(ID)
    expect(ok(`youtu.be/${ID}`)).toBe(ID)
    expect(ok(`Miren este canto: https://youtu.be/${ID}?si=abc 🙏`)).toBe(ID)
    expect(ok(`  https://www.youtube.com/watch?v=${ID}\n`)).toBe(ID)
    expect(ok(`«https://youtu.be/${ID}»`)).toBe(ID)
  })
  it('leaves out the punctuation that ends the sentence around the link', () => {
    for (const t of [
      `Este es el canto: https://youtu.be/${ID}.`,
      `(https://youtu.be/${ID})`,
      `https://www.youtube.com/watch?v=${ID}, el de ayer`,
      `¡Miren! https://youtu.be/${ID}!!`,
      `https://www.youtube.com/watch?v=${ID}&t=30s.`,
      `https://youtube.com/shorts/${ID}…`,
      `[https://youtu.be/${ID}];`
    ])
      expect(ok(t), t).toBe(ID)
    // an id may end in - or _: those stay
    expect(ok('https://youtu.be/abcdefghij-.')).toBe('abcdefghij-')
    expect(ok('https://youtu.be/abcdefghij_')).toBe('abcdefghij_')
    // a longer token is still not an id
    expect(ok(`https://youtu.be/${ID}xyz.`)).toBe('not-video')
  })
  it('drops a playlist part and says so; a playlist alone is not one song', () => {
    expect(extractYouTubeLink(`https://www.youtube.com/watch?v=${ID}&list=PL123&index=4`)).toEqual({ ok: true, id: ID, droppedList: true })
    expect(extractYouTubeLink(`https://youtu.be/${ID}`)).toEqual({ ok: true, id: ID, droppedList: false })
    expect(ok('https://www.youtube.com/playlist?list=PL1234567890')).toBe('playlist')
    expect(ok('https://www.youtube.com/watch?list=PL1234567890')).toBe('playlist')
  })
  it('tells channels, other YouTube pages and other sites apart', () => {
    expect(ok('https://www.youtube.com/@iglesia')).toBe('channel')
    expect(ok('https://www.youtube.com/channel/UC123')).toBe('channel')
    expect(ok('https://www.youtube.com/c/Iglesia')).toBe('channel')
    expect(ok('https://www.youtube.com/results?search_query=cantos')).toBe('not-video')
    expect(ok('https://www.youtube.com/')).toBe('not-video')
    expect(ok('https://vimeo.com/123456')).toBe('not-youtube')
    expect(ok('just some words')).toBe('not-youtube')
    expect(ok('')).toBe('empty')
    expect(ok('   ')).toBe('empty')
    expect(extractYouTubeLink(42)).toEqual({ ok: false, reason: 'empty' })
  })
  it('refuses look-alike hosts and malformed ids', () => {
    expect(ok(`https://youtube.com.evil.example/watch?v=${ID}`)).not.toBe(ID)
    expect(ok(`https://notyoutube.com/watch?v=${ID}`)).toBe('not-youtube')
    expect(ok(`https://evil-youtube.com/watch?v=${ID}`)).toBe('not-youtube')
    expect(ok('https://www.youtube.com/watch?v=short')).toBe('not-video')
    expect(ok(`https://www.youtube.com/watch?v=${ID}x`)).toBe('not-video')
    expect(ok('https://www.youtube.com/watch?v=aaaa$aaaaaa')).toBe('not-video')
    expect(ok(`https://youtube.com.evil.example/watch?v=${ID}`)).toBe('not-youtube')
    // only the id is ever kept, so the rest of such a link can't reach yt-dlp
    expect(ok(`https://user:pw@www.youtube.com/watch?v=${ID}`)).toBe(ID)
  })
  it('refuses a text too long to be a pasted link', () => {
    expect(ok(`https://youtu.be/${ID} ${'x'.repeat(3000)}`)).toBe('not-youtube')
  })
})

describe('parseStartArgs', () => {
  it('keeps only the video id, a mode and a purpose', () => {
    expect(parseStartArgs({ link: `https://youtu.be/${ID}`, mode: 'audio' })).toEqual({ id: ID, mode: 'audio', purpose: 'library' })
    expect(parseStartArgs({ link: `https://youtu.be/${ID}`, mode: 'video', purpose: 'track' })).toEqual({ id: ID, mode: 'video', purpose: 'track' })
  })
  it('refuses anything else', () => {
    for (const bad of [
      null,
      'x',
      [],
      {},
      { link: `https://youtu.be/${ID}`, mode: 'mp3' },
      { link: `https://youtu.be/${ID}`, mode: 'audio', purpose: 'other' },
      { link: 42, mode: 'audio' },
      { link: 'https://vimeo.com/1', mode: 'audio' },
      { link: '--exec calc.exe', mode: 'audio' },
      { link: `-o C:\\Windows\\x https://youtu.be/${ID}`.repeat(200), mode: 'audio' }
    ])
      expect(parseStartArgs(bad), JSON.stringify(bad)).toBeNull()
  })
  it('carries the song a backing track is for, only as a safe id and only for a backing track', () => {
    expect(parseStartArgs({ link: `https://youtu.be/${ID}`, mode: 'audio', purpose: 'track', forSong: 'song_1-a' })).toEqual({
      id: ID,
      mode: 'audio',
      purpose: 'track',
      forSong: 'song_1-a'
    })
    for (const forSong of ['', '../x', 'a b', 42, null, 'x'.repeat(65)])
      expect(parseStartArgs({ link: `https://youtu.be/${ID}`, mode: 'audio', purpose: 'track', forSong }), String(forSong)).toBeNull()
    expect(parseStartArgs({ link: `https://youtu.be/${ID}`, mode: 'audio', forSong: 'song1' })).toBeNull()
  })
  it('turns an option-shaped link into the bare id (nothing else reaches yt-dlp)', () => {
    const r = parseStartArgs({ link: `--exec calc.exe -o C:\\x https://youtu.be/${ID} --cookies-from-browser chrome`, mode: 'audio' })
    expect(r).toEqual({ id: ID, mode: 'audio', purpose: 'library' })
  })
})

describe('canonicalUrl', () => {
  it('rebuilds the only address yt-dlp is given', () => {
    expect(canonicalUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`)
    expect(() => canonicalUrl('--exec')).toThrow('bad-id')
  })
})

describe('buildYtdlpArgs', () => {
  const video = buildYtdlpArgs(ID, 'video', 'library', paths)
  const audio = buildYtdlpArgs(ID, 'audio', 'track', paths)
  it('ends with -- and the canonical URL, and nothing after it', () => {
    for (const a of [video, audio]) {
      expect(a.slice(-2)).toEqual(['--', `https://www.youtube.com/watch?v=${ID}`])
      expect(a.indexOf('--')).toBe(a.length - 2)
    }
  })
  it('never lets yt-dlp read config, plugins, cookies or run anything else', () => {
    for (const a of [video, audio]) {
      expect(a).toContain('--ignore-config')
      expect(a).toContain('--no-plugin-dirs')
      expect(a).toContain('--no-js-runtimes')
      expect(a[a.indexOf('--js-runtimes') + 1]).toBe(`deno:${paths.deno}`)
      for (const banned of [
        '--exec',
        '-U',
        '--update',
        '--update-to',
        '--remote-components',
        '--cookies',
        '--cookies-from-browser',
        '--netrc',
        '--plugin-dirs',
        '--config-locations',
        '--load-info-json',
        '-a',
        '--batch-file'
      ])
        expect(a, banned).not.toContain(banned)
    }
  })
  it('writes only into the working folder, named by id', () => {
    expect(video[video.indexOf('-P') + 1]).toBe(paths.workDir)
    expect(video[video.indexOf('-o') + 1]).toBe('%(id)s.%(ext)s')
  })
  it('asks for 1080p H.264 with stereo sound in MP4, or stereo music not re-encoded', () => {
    expect(video[video.indexOf('-f') + 1]).toContain('ba[audio_channels<=2]')
    expect(video[video.indexOf('-S') + 1]).toBe('res:1080,fps:30,vcodec:h264,acodec:aac')
    expect(video[video.indexOf('--merge-output-format') + 1]).toBe('mp4')
    // a single pre-merged format (no separate streams) may be a WebM: remuxed, so the file is still the MP4 we keep
    expect(video[video.indexOf('--remux-video') + 1]).toBe('mp4')
    expect(audio).not.toContain('--remux-video')
    expect(audio[audio.indexOf('-f') + 1]).toMatch(/^ba\[ext=m4a\]\[audio_channels<=2\]/)
    expect(audio).toContain('-x')
    expect(audio).not.toContain('--audio-format')
  })
  it('limits the length: an hour for the library, the track maker’s limit for a backing track', () => {
    // (an unknown length passes: yt-dlp would skip it silently, and the volunteer would be told something wrong)
    expect(video[video.indexOf('--match-filter') + 1]).toBe(`!is_live & duration<=?${MAX_LIBRARY_SECONDS}`)
    expect(audio[audio.indexOf('--match-filter') + 1]).toBe(`!is_live & duration<=?${MAX_MINUTES * 60}`)
    expect(maxSecondsFor('track')).toBe(1200)
  })
  it('refuses an id that is not one', () => {
    expect(() => buildYtdlpArgs('--exec x', 'audio', 'library', paths)).toThrow('bad-id')
  })
})

describe('parseYtdlpLine', () => {
  it('reads the info line, with accents and emoji intact', () => {
    expect(parseYtdlpLine('ICCW_INFO {"title": "Canto de prueba – Él vive 🙌", "duration": 272, "live_status": "not_live"}')).toEqual({
      type: 'info',
      title: 'Canto de prueba – Él vive 🙌',
      duration: 272,
      liveStatus: 'not_live',
      sizeApprox: undefined
    })
    expect(parseYtdlpLine('ICCW_INFO {"title": "Canto \\u00e9", "filesize_approx": 288387264}')).toMatchObject({ title: 'Canto é', sizeApprox: 288387264 })
    expect(parseYtdlpLine('ICCW_INFO {"title": "x", "is_live": true}')).toMatchObject({ isLive: true })
    expect(parseYtdlpLine('ICCW_INFO {"title": "x", "is_live": false}')).not.toHaveProperty('isLive')
  })
  it('reads progress, with NA as unknown', () => {
    expect(parseYtdlpLine('ICCW_P 140 1024 30767611 159')).toEqual({ type: 'progress', format: '140', bytes: 1024, total: 30767611, eta: 159 })
    expect(parseYtdlpLine('ICCW_P 299 5000 NA NA\r')).toEqual({ type: 'progress', format: '299', bytes: 5000, total: undefined, eta: undefined })
    expect(parseYtdlpLine('ICCW_P 299 NA NA NA')).toBeNull()
  })
  it('reads the file and post-processing lines', () => {
    expect(parseYtdlpLine('ICCW_FILE "C:\\\\t\\\\downloads\\\\x\\\\aB3_dE-5gH7.m4a"')).toEqual({ type: 'file', path: 'C:\\t\\downloads\\x\\aB3_dE-5gH7.m4a' })
    expect(parseYtdlpLine('ICCW_PP FixupM4a')).toEqual({ type: 'post', step: 'FixupM4a' })
  })
  it('ignores everything else, and broken lines', () => {
    for (const l of ['[youtube] x: Downloading webpage', 'WARNING: Unknown codec', 'ICCW_INFO not json', 'ICCW_INFO [1,2]', 'ICCW_FILE 42', 'ICCW_FILE ""', ''])
      expect(parseYtdlpLine(l), l).toBeNull()
  })
})

describe('YtProgress', () => {
  it('adds up picture and sound and never goes back', () => {
    const p = new YtProgress()
    p.update({ type: 'progress', format: '299', bytes: 500, total: 1000 })
    expect(p.fraction).toBe(0.5)
    p.update({ type: 'progress', format: '299', bytes: 1000, total: 1000 })
    expect(p.fraction).toBe(0.99)
    // the sound starts: the total grows, the bar stays where it was
    p.update({ type: 'progress', format: '140', bytes: 10, total: 100 })
    expect(p.fraction).toBe(0.99)
    expect(p.bytes).toBe(1010)
    expect(p.total).toBe(1100)
  })
  it('uses the estimate for both parts when yt-dlp gave one', () => {
    const p = new YtProgress()
    p.info({ sizeApprox: 2000 })
    p.update({ type: 'progress', format: '299', bytes: 500, total: 1000 })
    expect(p.fraction).toBe(0.25)
  })
  it('is unknown without any size', () => {
    const p = new YtProgress()
    p.update({ type: 'progress', format: '140', bytes: 500 })
    expect(p.fraction).toBeUndefined()
  })
})

describe('classifyYtdlpError', () => {
  const cases: [string, string][] = [
    ['ERROR: [youtube] aB3_dE-5gH7: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.', 'sign-in'],
    ['ERROR: [youtube] aB3_dE-5gH7: Sign in to confirm your age. This video may be inappropriate for some users.', 'sign-in'],
    ["ERROR: [youtube] aB3_dE-5gH7: This content isn't available, try again later.", 'sign-in'],
    ['ERROR: Unable to download webpage: HTTP Error 429: Too Many Requests', 'sign-in'],
    ['ERROR: [youtube] aB3_dE-5gH7: This video is unavailable', 'unavailable'],
    ["ERROR: [youtube] aB3_dE-5gH7: Private video. Sign in if you've been granted access to this video", 'unavailable'],
    ['ERROR: [youtube] aB3_dE-5gH7: Video unavailable. This video has been removed by the uploader', 'unavailable'],
    ['ERROR: [youtube] aB3_dE-5gH7: The uploader has not made this video available in your country', 'unavailable'],
    ['ERROR: [youtube] aB3_dE-5gH7: Join this channel to get access to members-only content like this video', 'unavailable'],
    ['ERROR: [youtube] aB3_dE-5gH7: Premieres in 2 hours', 'live'],
    ['ERROR: [youtube] aB3_dE-5gH7: This live event will begin in a few moments.', 'live'],
    ['ERROR: [youtube] aB3_dE-5gH7: Requested format is not available. Use --list-formats for a list of available formats', 'outdated'],
    [
      'WARNING: [youtube] aB3_dE-5gH7: n challenge solving failed: Some formats may be missing.\nERROR: [youtube] aB3_dE-5gH7: Requested format is not available',
      'outdated'
    ],
    ['ERROR: unable to download video data: HTTP Error 403: Forbidden', 'outdated'],
    [
      'ERROR: [youtube] aB3_dE-5gH7: Unable to extract initial player response; please report this issue on https://github.com/yt-dlp/yt-dlp/issues?q= . Confirm you are on the latest version using yt-dlp -U',
      'outdated'
    ],
    [
      "ERROR: [youtube] aB3_dE-5gH7: Unable to download API page: ('Unable to connect to proxy', NewConnectionError(\"HTTPSConnection(host='127.0.0.1', port=9): Failed to establish a new connection: [WinError 10061] No connection could be made because the target machine actively refused it\")); please report this issue on https://github.com/yt-dlp/yt-dlp/issues?q= , filling out the appropriate issue template. Confirm you are on the latest version using yt-dlp -U",
      'offline'
    ],
    [
      "ERROR: [youtube] aB3_dE-5gH7: Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed> (caused by TransportError('[Errno 11001] getaddrinfo failed'))",
      'offline'
    ],
    ['ERROR: [download] Got error: The read operation timed out', 'offline'],
    ['ERROR: [Errno 28] No space left on device', 'no-space'],
    ["ERROR: Postprocessing: [WinError 5] Access is denied: 'C:\\\\x'", 'blocked'],
    ['ERROR: File is larger than max-filesize (3000000000 bytes > 2147483648 bytes). Aborting.', 'too-large'],
    ['ERROR: something nobody expected', 'failed'],
    ['', 'failed']
  ]
  it.each(cases)('%s → %s', (line, code) => {
    expect(classifyYtdlpError(line)).toBe(code)
  })
  it('takes a network problem before "outdated" (a filter blocking YouTube is not a YouTube change)', () => {
    expect(classifyYtdlpError('ERROR: [youtube] aB3_dE-5gH7: Unable to download webpage: HTTP Error 403: Forbidden')).toBe('offline')
    expect(classifyYtdlpError('ERROR: [youtube] aB3_dE-5gH7: Unable to extract initial player response (caused by: The read operation timed out)')).toBe(
      'offline'
    )
  })
  it('lets the last ERROR line decide over earlier warnings, and reads the warnings when it says nothing known', () => {
    // a retried network hiccup, then the real reason
    expect(
      classifyYtdlpError(
        'WARNING: [download] Got error: The read operation timed out. Retrying (1/10)...\nERROR: [youtube] aB3_dE-5gH7: Requested format is not available'
      )
    ).toBe('outdated')
    expect(classifyYtdlpError('WARNING: [youtube] n challenge solving failed\nERROR: [youtube] aB3_dE-5gH7: Unable to download webpage: timed out')).toBe(
      'offline'
    )
    expect(classifyYtdlpError('WARNING: [youtube] Unable to download webpage: timed out\nERROR: something nobody expected')).toBe('offline')
  })
  it('returns a code only, never the text (the title must never reach a log)', () => {
    const title = 'Canto secreto de prueba'
    expect(classifyYtdlpError(`ERROR: [youtube] x: ${title}: Video unavailable`)).not.toContain(title)
  })
})

describe('runOutcome', () => {
  const base: RunReport = { canceled: false, spawnFailed: false, exitCode: 0, stderr: '' }
  it('succeeds only with a file of the right kind', () => {
    expect(runOutcome({ ...base, file: 'C:\\w\\a.mp4' }, 'video', 'library')).toEqual({ ok: true, file: 'C:\\w\\a.mp4' })
    expect(runOutcome({ ...base, file: 'C:\\w\\a.m4a' }, 'audio', 'library')).toEqual({ ok: true, file: 'C:\\w\\a.m4a' })
    expect(runOutcome({ ...base, file: 'C:\\w\\a.opus' }, 'audio', 'track')).toEqual({ ok: true, file: 'C:\\w\\a.opus' })
    expect(runOutcome({ ...base, file: 'C:\\w\\a.webm' }, 'audio', 'library')).toEqual({ ok: false, code: 'failed' })
    expect(runOutcome({ ...base, file: 'C:\\w\\a.mkv' }, 'video', 'library')).toEqual({ ok: false, code: 'failed' })
  })
  it('explains a run that ended without a file (filtered out silently)', () => {
    expect(runOutcome({ ...base, info: { liveStatus: 'is_live' } }, 'video', 'library')).toEqual({ ok: false, code: 'live' })
    expect(runOutcome({ ...base, info: { liveStatus: 'is_upcoming' } }, 'video', 'library')).toEqual({ ok: false, code: 'live' })
    // is_live without a live_status: still live, not "too large"
    expect(runOutcome({ ...base, info: { isLive: true } }, 'video', 'library')).toEqual({ ok: false, code: 'live' })
    expect(runOutcome({ ...base, info: { duration: 3601 } }, 'video', 'library')).toEqual({ ok: false, code: 'too-long' })
    expect(runOutcome({ ...base, info: { duration: 1300 } }, 'audio', 'track')).toEqual({ ok: false, code: 'too-long' })
    expect(runOutcome({ ...base, info: { duration: 1300 } }, 'audio', 'library').ok).toBe(false)
    expect(runOutcome({ ...base, info: { duration: 300 } }, 'audio', 'library')).toEqual({ ok: false, code: 'too-large' })
  })
  it('puts cancel and blocked programs first', () => {
    expect(runOutcome({ ...base, canceled: true, file: 'C:\\w\\a.mp4' }, 'video', 'library')).toEqual({ ok: false, code: 'canceled' })
    expect(runOutcome({ ...base, spawnFailed: true, exitCode: null }, 'video', 'library')).toEqual({ ok: false, code: 'blocked' })
    expect(runOutcome({ ...base, exitCode: 0xc0000135 }, 'video', 'library')).toEqual({ ok: false, code: 'blocked' })
    expect(runOutcome({ ...base, exitCode: -1073741515 }, 'video', 'library')).toEqual({ ok: false, code: 'blocked' })
  })
  it('falls back to the error output', () => {
    expect(runOutcome({ ...base, exitCode: 1, stderr: 'ERROR: [youtube] x: This video is unavailable' }, 'audio', 'library')).toEqual({
      ok: false,
      code: 'unavailable'
    })
    expect(runOutcome({ ...base, exitCode: 1 }, 'audio', 'library')).toEqual({ ok: false, code: 'failed' })
  })
})

describe('resultFileOk', () => {
  it('wants MP4 for video and a sound file for music', () => {
    expect(resultFileOk('video', 'x.MP4')).toBe(true)
    expect(resultFileOk('video', 'x.webm')).toBe(false)
    expect(resultFileOk('audio', 'x.m4a')).toBe(true)
    expect(resultFileOk('audio', 'x.opus')).toBe(true)
    expect(resultFileOk('audio', 'x.mp4')).toBe(false)
  })
})
