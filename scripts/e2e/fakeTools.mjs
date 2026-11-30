/**
 * Fake YouTube tools for development and e2e runs (ICCWORSHIP_TEST_TOOLS; a packaged app ignores it): small stand-in
 * files laid out like the real downloads (yt-dlp.exe; a Deno zip with deno.exe at the root; an ffmpeg zip with
 * bin/ffmpeg.exe and bin/ffprobe.exe in a folder), served from 127.0.0.1 with HTTP Range and at a slow, steady pace,
 * so the first-run download, its progress, Cancel, resume and the SHA-256 checks run for real without the internet.
 *
 * A file named `refuse-update` in `dir` makes the server answer 403 for the newest yt-dlp (like GitHub's rate limit),
 * so a failed update can be tested.
 *
 * startFakeTools(dir) → { manifest: path of the JSON main reads, close() }
 */
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createRequire } from 'node:module'

const JSZip = createRequire(import.meta.url)('jszip')
const sha = (b) => createHash('sha256').update(b).digest('hex')
/** about 4 MB in all at 1 MB/s: long enough to see the progress, short enough for a test */
const BYTES_PER_SECOND = 1024 * 1024

export async function startFakeTools(dir) {
  mkdirSync(dir, { recursive: true })
  const ytdlp = randomBytes(800_000)
  const ytdlpNew = randomBytes(820_000)
  const deno = randomBytes(1_000_000)
  const ffmpeg = randomBytes(1_000_000)
  const ffprobe = randomBytes(900_000)
  const zip = async (files) => {
    const z = new JSZip()
    for (const [name, data] of Object.entries(files)) z.file(name, data)
    return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  }
  const denoZip = await zip({ 'deno.exe': deno })
  const ffmpegZip = await zip({ 'ffmpeg-test/bin/ffmpeg.exe': ffmpeg, 'ffmpeg-test/bin/ffprobe.exe': ffprobe, 'ffmpeg-test/LICENSE': 'test' })
  const files = { 'yt-dlp.exe': ytdlp, 'yt-dlp-new.exe': ytdlpNew, 'deno.zip': denoZip, 'ffmpeg.zip': ffmpegZip }
  for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, name), data)

  const server = createServer((req, res) => {
    req.on('error', () => {})
    res.on('error', () => {})
    const name = decodeURIComponent((req.url || '/').slice(1))
    if (!Object.hasOwn(files, name) || (name === 'yt-dlp-new.exe' && existsSync(join(dir, 'refuse-update')))) {
      res.writeHead(Object.hasOwn(files, name) ? 403 : 404).end()
      return
    }
    const data = readFileSync(join(dir, name))
    let start = 0
    const range = /^bytes=(\d+)-$/.exec(req.headers.range || '')
    if (range) start = Number(range[1])
    if (start >= data.length) {
      res.writeHead(416).end()
      return
    }
    res.writeHead(range ? 206 : 200, { 'Content-Length': data.length - start, 'Content-Type': 'application/octet-stream' })
    let at = start
    const tick = setInterval(() => {
      if (res.destroyed) return clearInterval(tick)
      const end = Math.min(data.length, at + BYTES_PER_SECOND / 10)
      res.write(data.subarray(at, end))
      at = end
      if (at >= data.length) {
        clearInterval(tick)
        res.end()
      }
    }, 100)
    res.on('close', () => clearInterval(tick))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const origin = `http://127.0.0.1:${server.address().port}`
  const manifest = {
    origin,
    packages: [
      {
        id: 'yt-dlp',
        version: '2026.11.23',
        urls: [`${origin}/yt-dlp.exe`],
        size: ytdlp.length,
        sha256: sha(ytdlp),
        zip: false,
        files: [{ dest: 'yt-dlp/yt-dlp.exe', size: ytdlp.length, sha256: sha(ytdlp) }]
      },
      {
        id: 'deno',
        version: '2.9.8',
        urls: [`${origin}/deno.zip`],
        size: denoZip.length,
        sha256: sha(denoZip),
        zip: true,
        files: [{ dest: 'deno/deno.exe', entry: 'deno.exe', size: deno.length, sha256: sha(deno) }]
      },
      {
        id: 'ffmpeg',
        version: '9.1',
        urls: [`${origin}/ffmpeg.zip`],
        size: ffmpegZip.length,
        sha256: sha(ffmpegZip),
        zip: true,
        files: [
          { dest: 'ffmpeg/ffmpeg.exe', entry: 'ffmpeg-test/bin/ffmpeg.exe', size: ffmpeg.length, sha256: sha(ffmpeg) },
          { dest: 'ffmpeg/ffprobe.exe', entry: 'ffmpeg-test/bin/ffprobe.exe', size: ffprobe.length, sha256: sha(ffprobe) }
        ]
      }
    ],
    // what "the newest yt-dlp" is when a test asks for an update (an outdated tool, or Settings → Update tools)
    latest: {
      version: '2099.01.01',
      exe: { url: `${origin}/yt-dlp-new.exe`, size: ytdlpNew.length, sha256: sha(ytdlpNew) },
      sums: { url: `${origin}/yt-dlp-new.exe`, size: ytdlpNew.length }
    }
  }
  const path = join(dir, 'tools.json')
  writeFileSync(path, JSON.stringify(manifest, null, 1))
  return { manifest: path, close: () => server.close() }
}
