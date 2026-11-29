import { describe, expect, it } from 'vite-plus/test'
import {
  compareYtdlpVersions,
  downloadBytes,
  isAllowedDownloadUrl,
  leftoverToolFiles,
  normalizeInstalled,
  packagesNeeded,
  parseSha256Sums,
  partialName,
  pickYtdlpRelease,
  stalePartials,
  TOOL_PACKAGES,
  unpackedBytes,
  YTDLP_EXE,
  type InstalledTools
} from '@shared/ytHelpers'

const H = (c: string) => c.repeat(64)

describe('the pinned tools', () => {
  it('come from GitHub releases, with a size and SHA-256 for every file', () => {
    for (const p of TOOL_PACKAGES) {
      expect(p.urls.length).toBeGreaterThan(0)
      for (const u of p.urls) expect(isAllowedDownloadUrl(u), u).toBe(true)
      expect(p.sha256).toMatch(/^[0-9a-f]{64}$/)
      for (const f of p.files) {
        expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
        expect(f.size).toBeGreaterThan(0)
        expect(!!f.entry).toBe(p.zip)
      }
    }
    expect(TOOL_PACKAGES.map((p) => p.id)).toEqual(['yt-dlp', 'deno', 'ffmpeg'])
  })
  it('say how much they take (about 190 MB to download, 340 MB unpacked)', () => {
    expect(Math.round(downloadBytes(TOOL_PACKAGES) / 1e6)).toBe(186)
    expect(Math.round(unpackedBytes(TOOL_PACKAGES) / 1e6)).toBe(343)
  })
})

describe('isAllowedDownloadUrl', () => {
  it('allows HTTPS to GitHub and its asset storage only', () => {
    expect(isAllowedDownloadUrl('https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp.exe')).toBe(true)
    expect(isAllowedDownloadUrl('https://release-assets.githubusercontent.com/github-production-release-asset/1?sig=x')).toBe(true)
    expect(isAllowedDownloadUrl('https://objects.githubusercontent.com/x')).toBe(true)
    expect(isAllowedDownloadUrl('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest')).toBe(true)
  })
  it('refuses plain HTTP, other hosts, ports and credentials', () => {
    for (const u of [
      'http://github.com/x',
      'https://github.com.evil.example/x',
      'https://evilgithub.com/x',
      'https://github.com:8443/x',
      'https://user@github.com/x',
      'https://raw.githubusercontent.com/x',
      'file:///C:/x.exe',
      'not a url',
      ''
    ])
      expect(isAllowedDownloadUrl(u), u).toBe(false)
  })
  it('allows the local test server only when given', () => {
    expect(isAllowedDownloadUrl('http://127.0.0.1:41234/deno.zip')).toBe(false)
    expect(isAllowedDownloadUrl('http://127.0.0.1:41234/deno.zip', 'http://127.0.0.1:41234')).toBe(true)
    expect(isAllowedDownloadUrl('http://127.0.0.1:41235/deno.zip', 'http://127.0.0.1:41234')).toBe(false)
  })
})

describe('compareYtdlpVersions', () => {
  it('compares date versions as numbers, with an optional fourth part', () => {
    expect(compareYtdlpVersions('2026.11.23', '2026.11.23')).toBe(0)
    expect(compareYtdlpVersions('2026.11.23.1', '2026.11.23')).toBe(1)
    expect(compareYtdlpVersions('2026.09.30', '2026.11.23')).toBe(-1)
    expect(compareYtdlpVersions('2027.01.02', '2026.12.31')).toBe(1)
    expect(compareYtdlpVersions('2026.11.23.10', '2026.11.23.9')).toBe(1)
  })
  it('refuses anything else', () => {
    expect(compareYtdlpVersions('v2026.11.23', '2026.11.23')).toBeNull()
    expect(compareYtdlpVersions('2026.11.23', 'nightly')).toBeNull()
  })
})

describe('pickYtdlpRelease', () => {
  const base = 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.01/'
  const release = (over: Record<string, unknown> = {}, exe: Record<string, unknown> = {}) => ({
    tag_name: '2026.12.01',
    draft: false,
    prerelease: false,
    assets: [
      { name: 'yt-dlp.exe', size: 23_700_000, digest: `sha256:${H('a')}`, browser_download_url: `${base}yt-dlp.exe`, ...exe },
      { name: 'SHA2-256SUMS', size: 1600, digest: `sha256:${H('b')}`, browser_download_url: `${base}SHA2-256SUMS` },
      { name: 'yt-dlp_linux', size: 30_000_000, browser_download_url: `${base}yt-dlp_linux` }
    ],
    ...over
  })
  it('accepts a release from the yt-dlp project with GitHub’s digest', () => {
    expect(pickYtdlpRelease(release())).toEqual({
      version: '2026.12.01',
      exe: { url: `${base}yt-dlp.exe`, size: 23_700_000, sha256: H('a') },
      sums: { url: `${base}SHA2-256SUMS`, size: 1600 }
    })
  })
  it('refuses another repository, a missing digest, odd sizes, drafts and pre-releases', () => {
    expect(pickYtdlpRelease(release({}, { browser_download_url: 'https://github.com/someone/yt-dlp/releases/download/2026.12.01/yt-dlp.exe' }))).toBeNull()
    expect(pickYtdlpRelease(release({}, { browser_download_url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.01/yt-dlp.exe' }))).toBeNull()
    expect(pickYtdlpRelease(release({}, { digest: undefined }))).toBeNull()
    expect(pickYtdlpRelease(release({}, { digest: 'md5:abc' }))).toBeNull()
    expect(pickYtdlpRelease(release({}, { size: 500 }))).toBeNull()
    expect(pickYtdlpRelease(release({}, { size: 200 * 1024 * 1024 }))).toBeNull()
    expect(pickYtdlpRelease(release({ draft: true }))).toBeNull()
    expect(pickYtdlpRelease(release({ prerelease: true }))).toBeNull()
    expect(pickYtdlpRelease(release({ tag_name: 'nightly' }))).toBeNull()
    expect(pickYtdlpRelease(release({ assets: [] }))).toBeNull()
    expect(pickYtdlpRelease(null)).toBeNull()
    expect(pickYtdlpRelease('x')).toBeNull()
  })
})

describe('parseSha256Sums', () => {
  const sums = `${H('1')}  yt-dlp\n${H('2')}  yt-dlp.exe\n${H('3')} *yt-dlp_x86.exe\r\n`
  it('finds the line for exactly that file', () => {
    expect(parseSha256Sums(sums, 'yt-dlp.exe')).toBe(H('2'))
    expect(parseSha256Sums(sums, 'yt-dlp_x86.exe')).toBe(H('3'))
    expect(parseSha256Sums(sums, 'yt-dlp')).toBe(H('1'))
    expect(parseSha256Sums(sums, 'yt-dlp_arm64.exe')).toBeNull()
    expect(parseSha256Sums('garbage', 'yt-dlp.exe')).toBeNull()
  })
})

describe('installed tools', () => {
  const pinned = (): InstalledTools => {
    const t: InstalledTools = { versions: {}, files: {} }
    for (const p of TOOL_PACKAGES) {
      t.versions[p.id] = p.version
      for (const f of p.files) t.files[f.dest] = { size: f.size, sha256: f.sha256 }
    }
    return t
  }
  it('normalizes helpers.json and drops anything unexpected', () => {
    expect(normalizeInstalled(null)).toEqual({ versions: {}, files: {} })
    expect(
      normalizeInstalled({
        versions: { 'yt-dlp': '2026.11.23', deno: '<script>', other: '1' },
        files: { [YTDLP_EXE]: { size: 5, sha256: H('a') }, '../evil.exe': { size: 5, sha256: H('a') }, 'deno/deno.exe': { size: 'x', sha256: H('a') } },
        lastYtdlpCheck: 123
      })
    ).toEqual({ versions: { 'yt-dlp': '2026.11.23' }, files: { [YTDLP_EXE]: { size: 5, sha256: H('a') } }, lastYtdlpCheck: 123 })
  })
  it('fetches everything the first time, nothing when all is installed', () => {
    expect(packagesNeeded({ versions: {}, files: {} }).map((p) => p.id)).toEqual(['yt-dlp', 'deno', 'ffmpeg'])
    expect(packagesNeeded(pinned())).toEqual([])
  })
  it('replaces a tool pinned differently, or with a file missing', () => {
    const t = pinned()
    t.versions.ffmpeg = '8.0'
    delete t.files['deno/deno.exe']
    expect(packagesNeeded(t).map((p) => p.id)).toEqual(['deno', 'ffmpeg'])
  })
  it('keeps a yt-dlp updated past the pin, replaces an older one', () => {
    const newer = pinned()
    newer.versions['yt-dlp'] = '2027.01.15'
    newer.files[YTDLP_EXE] = { size: 24_000_000, sha256: H('c') }
    expect(packagesNeeded(newer)).toEqual([])
    const older = pinned()
    older.versions['yt-dlp'] = '2026.01.01'
    expect(packagesNeeded(older).map((p) => p.id)).toEqual(['yt-dlp'])
    const tampered = pinned()
    tampered.files[YTDLP_EXE] = { size: 1, sha256: H('d') }
    expect(packagesNeeded(tampered).map((p) => p.id)).toEqual(['yt-dlp'])
  })
})

describe('leftoverToolFiles', () => {
  it('clears half-written files in the tool folders, keeps resumable downloads', () => {
    expect(
      leftoverToolFiles(['deno/deno.exe.tmp', 'ffmpeg\\ffmpeg.exe.tmp', 'deno.zip.download', 'yt-dlp/yt-dlp.exe', 'helpers.json.tmp', 'other/x.tmp'])
    ).toEqual(['deno/deno.exe.tmp', 'ffmpeg\\ffmpeg.exe.tmp'])
  })
})

describe('partial downloads', () => {
  it('are named after the file they must become, so another version is never resumed into them', () => {
    expect(partialName('deno', H('a'))).toBe(`deno-${'a'.repeat(16)}.download`)
    expect(partialName('deno', H('a'))).not.toBe(partialName('deno', H('b')))
  })
  it('only the current pins are kept; old versions and yt-dlp update partials go', () => {
    const current = TOOL_PACKAGES.map((p) => partialName(p.id, p.sha256))
    const old = partialName('ffmpeg', H('c'))
    const update = partialName('yt-dlp-update', H('d'))
    expect(stalePartials([...current, old, update, 'helpers.json'])).toEqual([old, update])
  })
  it('the zip of a package already installed goes too (main passes only the packages still to install)', () => {
    const [installed, ...toInstall] = TOOL_PACKAGES
    const names = TOOL_PACKAGES.map((p) => partialName(p.id, p.sha256))
    expect(stalePartials(names, toInstall)).toEqual([partialName(installed.id, installed.sha256)])
    expect(stalePartials(names, [])).toEqual(names)
  })
})
