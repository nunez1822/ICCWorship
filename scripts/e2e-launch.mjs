#!/usr/bin/env node
/**
 * Starts ICCWorship for manual / AI-driven end-to-end testing (Playwright MCP).
 *
 *   pnpm e2e:launch               → fresh, empty test data every time
 *   pnpm e2e:launch --keep        → keep the data from the previous run
 *   pnpm e2e:launch --fullscreen  → let the projector go full-screen on a 2nd monitor
 *   pnpm e2e:launch --packaged    → run the installed-style build (dist/win-unpacked, from `pnpm build:dir`)
 *                                       instead of the dev build. A packaged app ignores ICCWORSHIP_E2E (see
 *                                       src/main/env.ts), so the window.api.e2e dialog hooks don't exist there:
 *                                       only cases without native file dialogs can run against it.
 *   pnpm e2e:launch --real-youtube → the dev build downloads the real YouTube tools and runs the real yt-dlp
 *                                       (needs the internet). Without it, YouTube downloads use the fakes in
 *                                       scripts/e2e/ (tools from a local server, a stand-in yt-dlp: see
 *                                       fake-ytdlp.mjs for the test video ids).
 *
 * - Uses its own data folder (.e2e-data/) so your real Documents\ICCWorship is never touched.
 * - Opens Chrome DevTools Protocol on http://localhost:9222 so Playwright MCP can attach:
 *     claude mcp add playwright-iccworship -- npx @playwright/mcp@latest --cdp-endpoint http://localhost:9222
 * - Run `pnpm build` first (the launcher uses the built app in out/).
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { startFakeTools } from './e2e/fakeTools.mjs'

const root = resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const data = join(root, '.e2e-data')
const port = process.env.E2E_CDP_PORT || '9222'

const packaged = args.includes('--packaged')
const packagedExe = join(root, 'dist', 'win-unpacked', 'ICCWorship.exe')
if (packaged ? !existsSync(packagedExe) : !existsSync(join(root, 'out', 'main', 'index.js'))) {
  console.error(packaged ? 'Build the packaged app first:  pnpm build:dir' : 'Build first:  pnpm build')
  process.exit(1)
}
if (!args.includes('--keep')) rmSync(data, { recursive: true, force: true })
mkdirSync(data, { recursive: true })

const electron = createRequire(import.meta.url)('electron')
const env = { ...process.env, ICCWORSHIP_DATA: data, ICCWORSHIP_TEST_PROFILE: '1', ICCWORSHIP_E2E: '1' }
if (!args.includes('--fullscreen')) env.ICCWORSHIP_WINDOWED = '1'
delete env.ELECTRON_RENDERER_URL
// YouTube downloads without the internet (the packaged app ignores these, like every test switch)
let fakeTools
if (!packaged && !args.includes('--real-youtube')) {
  fakeTools = await startFakeTools(join(data, '.fake-tools'))
  env.ICCWORSHIP_TEST_TOOLS = fakeTools.manifest
  env.ICCWORSHIP_TEST_YTDLP = join(root, 'scripts', 'e2e', 'fake-ytdlp.mjs')
} else {
  delete env.ICCWORSHIP_TEST_TOOLS
  delete env.ICCWORSHIP_TEST_YTDLP
}

console.log(`ICCWorship E2E
  app         : ${packaged ? packagedExe + ' (packaged)' : 'out/ (dev build)'}
  data folder : ${data}${args.includes('--keep') ? ' (kept)' : ' (fresh)'}
  CDP endpoint: http://localhost:${port}
  stage/remote: http://localhost:7272/stage#pin=<PIN>  ·  /remote#pin=<PIN>  (PIN in Settings)
  youtube     : ${fakeTools ? 'fake tools + fake yt-dlp (see scripts/e2e/fake-ytdlp.mjs)' : packaged ? 'real (packaged)' : 'real tools and yt-dlp (internet)'}
Press Ctrl+C to stop.`)

const cmd = packaged ? packagedExe : electron
const cmdArgs = packaged ? [`--remote-debugging-port=${port}`] : [root, `--remote-debugging-port=${port}`]
const child = spawn(cmd, cmdArgs, { env, stdio: 'inherit' })
child.on('exit', (code) => {
  fakeTools?.close()
  process.exit(code ?? 0)
})
process.on('SIGINT', () => {
  // ICCWorship.exe is the Electron binary itself: kill its helper processes too, or they keep dist\ locked
  if (packaged) spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' })
  else child.kill()
})
