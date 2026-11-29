/**
 * Downloads from the internet, for the YouTube tools (ADR 0009). Nothing else in the app downloads files.
 *
 * - Only to addresses isAllowedDownloadUrl accepts (HTTPS to GitHub), and every redirect is checked before it is
 *   followed (GitHub's release links redirect to its asset storage).
 * - No cookies, no HTTP cache (a 120 MB zip must not also land in the profile), a generic User-Agent.
 * - Never more than expected: a size that doesn't match is refused, and the transfer stops the moment it goes past.
 * - A connection that goes quiet for 30 s is dropped; Cancel aborts at once.
 * - A file download resumes where a dropped one stopped (HTTP Range) and is checked against its SHA-256 before the
 *   caller may use it: `<dest>` is only ever a partial or a verified file, never a wrong one.
 */
import { net, type IncomingMessage } from 'electron'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, statSync, unlinkSync } from 'node:fs'
import type { Readable } from 'node:stream'
import { isAllowedDownloadUrl } from '@shared/ytHelpers'

export type DownloadErrorCode = 'offline' | 'checksum' | 'too-large' | 'refused' | 'stalled' | 'canceled' | 'no-space' | 'blocked'

/** a failed download, as a short code (the URL and server answers never go in a message or a log) */
export class DownloadError extends Error {
  constructor(readonly code: DownloadErrorCode) {
    super(code)
  }
}

const STALL_MS = 30_000
const MAX_REDIRECTS = 5
const UA = 'ICCWorship (+https://github.com/nunez1822/ICCWorship)'

interface Opened {
  res: IncomingMessage
  /** stop listening and drop the connection */
  close: () => void
}

/** a network or file error, as one of our codes (a full disk, or a file antivirus holds, is not "no internet") */
function netCode(e: unknown): DownloadErrorCode {
  const code = (e as { code?: unknown } | null)?.code
  if (code === 'ENOSPC') return 'no-space'
  if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') return 'blocked'
  return 'offline'
}

/**
 * Open a GET request: the response once its headers arrive, after checking every redirect. Resolves for any status:
 * the caller decides what it accepts.
 */
function open(url: string, headers: Record<string, string>, signal: AbortSignal, testOrigin?: string): Promise<Opened> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DownloadError('canceled'))
    if (!isAllowedDownloadUrl(url, testOrigin)) return reject(new DownloadError('refused'))
    const req = net.request({ url, method: 'GET', redirect: 'manual', cache: 'no-store', credentials: 'omit', useSessionCookies: false })
    for (const [k, v] of Object.entries({ 'User-Agent': UA, ...headers })) req.setHeader(k, v)
    let redirects = 0
    let settled = false
    const fail = (e: DownloadError) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      try {
        req.abort()
      } catch {
        /* already done */
      }
      reject(e)
    }
    const onAbort = () => fail(new DownloadError('canceled'))
    signal.addEventListener('abort', onAbort)
    const timer = setTimeout(() => fail(new DownloadError('stalled')), STALL_MS)
    req.on('redirect', (_status, _method, to) => {
      if (++redirects > MAX_REDIRECTS || !isAllowedDownloadUrl(to, testOrigin)) return fail(new DownloadError('refused'))
      req.followRedirect()
    })
    req.on('response', (res) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      resolve({
        res,
        close: () => {
          try {
            req.abort()
          } catch {
            /* already done */
          }
        }
      })
    })
    req.on('error', (e) => fail(new DownloadError(netCode(e))))
    req.end()
  })
}

/** read a response body, calling `onChunk` for each piece; the stall timer and Cancel apply throughout */
function readBody(o: Opened, signal: AbortSignal, onChunk: (b: Buffer) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let done = false
    let timer: NodeJS.Timeout
    const finish = (e?: unknown) => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      if (e) {
        o.close()
        reject(e instanceof DownloadError ? e : new DownloadError(netCode(e)))
      } else resolve()
    }
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(() => finish(new DownloadError('stalled')), STALL_MS)
    }
    const onAbort = () => finish(new DownloadError('canceled'))
    if (signal.aborted) return finish(new DownloadError('canceled'))
    signal.addEventListener('abort', onAbort)
    arm()
    o.res.on('data', (chunk: Buffer) => {
      if (done) return
      arm()
      try {
        onChunk(chunk)
      } catch (e) {
        finish(e)
      }
    })
    o.res.on('end', () => finish())
    o.res.on('aborted', () => finish(new DownloadError('offline')))
    o.res.on('error', (e: Error) => finish(e))
  })
}

const header = (res: IncomingMessage, name: string): string | undefined => {
  const v = res.headers[name]
  return Array.isArray(v) ? v[0] : v
}

/** A small text answer (GitHub's API, a SHA2-256SUMS file), refused past `maxBytes`. */
export async function fetchText(url: string, maxBytes: number, signal: AbortSignal, testOrigin?: string): Promise<string> {
  const o = await open(url, { Accept: 'application/vnd.github+json, text/plain' }, signal, testOrigin)
  if (o.res.statusCode !== 200) {
    o.close()
    throw new DownloadError('refused')
  }
  if (Number(header(o.res, 'content-length')) > maxBytes) {
    o.close()
    throw new DownloadError('too-large')
  }
  const parts: Buffer[] = []
  let n = 0
  await readBody(o, signal, (b) => {
    n += b.length
    if (n > maxBytes) throw new DownloadError('too-large')
    parts.push(b)
  })
  return Buffer.concat(parts).toString('utf8')
}

/** SHA-256 of a file, streamed (never all in memory: ffmpeg.exe is 110 MB) */
export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    createReadStream(path)
      .on('data', (c) => h.update(c))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject)
  })
}

const sizeOf = (p: string): number => {
  try {
    return statSync(p).size
  } catch {
    return 0
  }
}
const remove = (p: string) => {
  try {
    unlinkSync(p)
  } catch {
    /* not there */
  }
}

/**
 * Download `url` to `dest`, resuming a partial `dest` from an earlier attempt, and check it is exactly `size` bytes
 * with this SHA-256. A wrong file is deleted (DownloadError 'checksum'); a dropped connection or Cancel keeps the
 * partial file for next time. A partial file the server won't resume (416) is dropped and fetched again from the
 * start. `onProgress(bytes)` reports the bytes there so far.
 */
export async function downloadFile(opts: {
  url: string
  dest: string
  size: number
  sha256: string
  signal: AbortSignal
  testOrigin?: string
  onProgress?: (bytes: number) => void
}): Promise<void> {
  const { url, dest, size, sha256, signal, testOrigin } = opts
  let have = sizeOf(dest)
  if (have > size) {
    remove(dest)
    have = 0
  }
  if (have < size) {
    const o = await open(url, have ? { Range: `bytes=${have}-` } : {}, signal, testOrigin)
    const status = o.res.statusCode
    if (status === 416) {
      // the partial file doesn't fit the server's file: start again, now (once: without a Range there is no 416)
      o.close()
      remove(dest)
      return downloadFile(opts)
    }
    if (status === 200) have = 0 // the server sent the whole file instead of the rest
    else if (status !== 206 || !have) {
      o.close()
      throw new DownloadError('refused')
    }
    const length = header(o.res, 'content-length')
    if (length !== undefined && Number(length) !== size - have) {
      o.close()
      throw new DownloadError(Number(length) > size - have ? 'too-large' : 'refused')
    }
    opts.onProgress?.(have)
    const out = createWriteStream(dest, { flags: have ? 'a' : 'w' })
    const writeError = new Promise<never>((_, reject) => out.on('error', (e) => reject(new DownloadError(netCode(e)))))
    writeError.catch(() => {}) // observed below
    let n = have
    try {
      await Promise.race([
        readBody(o, signal, (b) => {
          n += b.length
          if (n > size) throw new DownloadError('too-large')
          // the disk is slower than the network (a portable app on a USB stick): wait for it, rather than holding
          // the rest of a 120 MB file in main's memory
          if (!out.write(b)) {
            // (Electron's IncomingMessage is a Readable at run time, with real flow control; its typings say less)
            const body = o.res as unknown as Readable
            body.pause()
            out.once('drain', () => body.resume())
          }
          opts.onProgress?.(n)
        }),
        writeError
      ])
    } catch (e) {
      o.close() // a write error ends the transfer too (nothing would take the rest)
      out.destroy()
      // more than the file should be: what was written can't be trusted
      if (e instanceof DownloadError && e.code === 'too-large') remove(dest)
      throw e
    }
    // the last writes can still fail (a full disk): that is the error, not a wrong file — what is there stays for resuming
    await Promise.race([
      new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(new DownloadError(netCode(e))) : resolve()))),
      writeError
    ])
    if (n !== size) throw new DownloadError('offline')
  }
  if ((await sha256File(dest)) !== sha256) {
    remove(dest)
    throw new DownloadError('checksum')
  }
}
