#!/usr/bin/env node
/**
 * Stands in for yt-dlp in development and e2e runs (ICCWORSHIP_TEST_YTDLP; a packaged app ignores it). Main runs it
 * with its own Electron as Node and the real yt-dlp arguments; it prints the same kind of lines yt-dlp prints
 * (see @shared/ytDownload: ICCW_INFO / ICCW_P / ICCW_PP / ICCW_FILE, errors on stderr) and copies a test file
 * (tests/fixtures) into the working folder. No network, no YouTube.
 *
 * The video id picks what happens (any other id: a normal download):
 *   privateVid0  "Video unavailable"         botCheck000  "Sign in to confirm you're not a bot"
 *   outdated000  "Requested format is not available" once, then works (main updates the tool and retries)
 *   offline0000  no internet                  liveStream0  a live stream (filtered out, no file)
 *   tooLong0000  two hours long (no file)     slowSong000  a slow download (~60 s: for Cancel and restarts)
 *   stillOld000  "Requested format is not available" every time (the update doesn't help, or fails)
 *   noLength000  YouTube gives no duration   isLiveOnly0  is_live without a live_status (filtered out, no file)
 *   webmOnly000  video: only a single WebM file (no separate streams)
 * The last three act as yt-dlp does with the arguments it was given: a length filter without `<=?` skips a video with
 * no duration silently, and without `--remux-video mp4` the WebM stays a .webm.
 */
import { copyFileSync, existsSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const url = args[args.indexOf('--') + 1] || ''
const id = new URL(url).searchParams.get('v') || ''
const work = args[args.indexOf('-P') + 1]
const audio = args.includes('-x')
const fixtures = resolve(import.meta.dirname, '..', '..', 'tests', 'fixtures')
const marker = join(process.env.TEMP || work, 'fake-ytdlp-outdated')

const out = (line) => process.stdout.write(line + '\n')
const err = (line) => process.stderr.write(line + '\n')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const info = (o) => out(`ICCW_INFO ${JSON.stringify(o)}`)
const fail = (msg) => {
  err(`ERROR: [youtube] ${id}: ${msg}`)
  process.exit(1)
}

err(`[youtube] ${id}: Downloading webpage`)
if (id === 'privateVid0') fail('Video unavailable. This video is private')
if (id === 'botCheck000') fail('Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.')
if (id === 'offline0000')
  fail("Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed> (caused by TransportError('[Errno 11001] getaddrinfo failed'))")
if (id === 'outdated000' && !existsSync(marker)) {
  writeFileSync(marker, '')
  fail('Requested format is not available. Use --list-formats for a list of available formats')
}
rmSync(marker, { force: true })
if (id === 'stillOld000') fail('Requested format is not available. Use --list-formats for a list of available formats')
if (id === 'liveStream0') {
  info({ title: 'Transmisión de prueba', live_status: 'is_live' })
  process.exit(0)
}
if (id === 'tooLong0000') {
  info({ title: 'Servicio completo de prueba', duration: 7200, live_status: 'not_live' })
  process.exit(0)
}
if (id === 'isLiveOnly0') {
  info({ title: 'Transmisión de prueba', is_live: true })
  process.exit(0)
}
const filter = args[args.indexOf('--match-filter') + 1] || ''
const noLength = id === 'noLength000'
if (noLength && !filter.includes('duration<=?')) {
  info({ title: 'Canto sin duración', live_status: 'not_live' })
  process.exit(0) // filtered out: --print makes yt-dlp quiet, so it says nothing
}

const src = audio ? join(fixtures, 'sample-stereo.mp3') : join(fixtures, 'sample.mp4')
const ext = audio ? 'mp3' : id === 'webmOnly000' && !args.includes('--remux-video') ? 'webm' : 'mp4'
const title = noLength ? 'Canto sin duración' : audio ? 'Canto de prueba – Él vive 🙌' : 'Video de prueba – Cuán grande 🎵'
info({ title, ...(noLength ? {} : { duration: 30 }), live_status: 'not_live' })
const total = 2_000_000
const steps = id === 'slowSong000' ? 240 : 8
for (let i = 1; i <= steps; i++) {
  await sleep(id === 'slowSong000' ? 250 : 120)
  out(`ICCW_P ${audio ? '140' : '137'} ${Math.round((total * i) / steps)} ${total} ${steps - i}`)
}
err(`ICCW_PP ${audio ? 'FixupM4a' : 'Merger'}`)
const dest = join(work, `${id}.${ext}`)
copyFileSync(src, dest)
err('ICCW_PP MoveFiles')
out(`ICCW_FILE ${JSON.stringify(dest)}`)
