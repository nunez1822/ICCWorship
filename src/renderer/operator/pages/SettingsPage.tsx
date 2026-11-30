import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { BilingualOrder, Lang } from '@shared/types'
import { uid } from '@shared/slides'
import { SETTING_LIMITS } from '@shared/security'
import { installUpdate, projectorBack, toastError, useApp, youtubeErrorText } from '../store'
import { Field, Seg } from '../../components/ui'
import { fileName, IMAGE_EXT, toMediaUrl } from '../../lib/media'
import { isLibraryPath } from '@shared/mediaLibrary'
import { updateLive } from '../liveControl'
import { backupNow } from '../backupNow'

export function SettingsPage() {
  const { t } = useTranslation()
  const s = useApp()
  const st = s.settings
  const [displays, setDisplays] = useState<{ id: number; label: string; width: number; height: number; primary: boolean }[]>([])
  const [server, setServer] = useState<Awaited<ReturnType<typeof window.api.server.info>> | null>(null)
  const [backups, setBackups] = useState<{ name: string; path: string; size: number; date: number }[]>([])
  const [info, setInfo] = useState<Awaited<ReturnType<typeof window.api.app.info>> | null>(null)
  const [includeDumps, setIncludeDumps] = useState(false)
  const [update, setUpdate] = useState<Awaited<ReturnType<typeof window.api.app.checkUpdates>> | 'checking' | null>(null)
  const [updateStatus, setUpdateStatus] = useState<Awaited<ReturnType<typeof window.api.app.updateStatus>> | null>(null)
  // the port is applied on Enter / leaving the field, not on every keystroke ("8080" would pass through 8, 80, 808)
  const [portDraft, setPortDraft] = useState<string | null>(null)
  const applyPort = () => {
    if (portDraft === null) return
    const n = Number(portDraft)
    setPortDraft(null)
    if (n === st.serverPort) return
    if (!Number.isInteger(n) || n < SETTING_LIMITS.portMin || n > SETTING_LIMITS.portMax) {
      // the field goes back to the port in use: say why instead of silently ignoring the number
      return s.toast(t('settings.portInvalid', { port: portDraft.trim() || '—', current: st.serverPort }), 'err', 8000)
    }
    void s.setSettings({ serverPort: n }).then(refresh)
  }

  const refresh = () => {
    void window.api.displays.list().then(setDisplays)
    void window.api.server.info().then(setServer)
    void window.api.backup.list().then(setBackups)
  }
  // opened from a "Ready for Sunday?" button: start at the section that fixes the problem
  const focusSection = s.focus?.page === 'settings' ? s.focus.id : undefined
  useEffect(() => {
    if (focusSection) document.getElementById(`settings-${focusSection}`)?.scrollIntoView({ block: 'start' })
  }, [focusSection])
  useEffect(() => {
    refresh()
    void window.api.app.info().then(setInfo)
    // a new version downloading or downloaded (installed app): poll while this page is open
    // (the phone count too: phones connect and leave without the server restarting)
    const poll = () => {
      void window.api.app.updateStatus().then(setUpdateStatus)
      void window.api.server.info().then(setServer)
    }
    poll()
    const pollTimer = setInterval(poll, 2000)
    const off = window.api.displays.onChange(refresh)
    const off2 = window.api.server.onStatus(() => void window.api.server.info().then(setServer))
    // a phone or stage screen connected or left: "N connected" follows at once
    const off3 = window.api.server.onClients(() => void window.api.server.info().then(setServer))
    return () => {
      off()
      off2()
      off3()
      clearInterval(pollTimer)
    }
  }, [])

  return (
    <div className="page">
      <div className="page-head">
        <h1>⚙️ {t('settings.title')}</h1>
      </div>
      <div className="grid2" style={{ alignItems: 'start', maxWidth: 1250 }}>
        <div className="col">
          <div className="card col">
            <h2>⛪ {t('settings.general')}</h2>
            <Field label={t('settings.churchName')}>
              <input
                className="input"
                value={st.churchName}
                maxLength={SETTING_LIMITS.churchName}
                onChange={(e) => void s.setSettings({ churchName: e.target.value })}
              />
            </Field>
            <div className="row wrap">
              <Field label={t('settings.appLanguage')}>
                <Seg<Lang>
                  value={st.uiLang}
                  onChange={(v) => void s.setSettings({ uiLang: v })}
                  options={[
                    { value: 'es', label: 'Español' },
                    { value: 'en', label: 'English' }
                  ]}
                />
              </Field>
              <Field label={t('settings.appearance')}>
                <Seg
                  value={st.operatorTheme}
                  onChange={(v) => void s.setSettings({ operatorTheme: v })}
                  options={[
                    { value: 'dark', label: `🌙 ${t('settings.dark')}` },
                    { value: 'light', label: `☀️ ${t('settings.light')}` }
                  ]}
                />
              </Field>
            </div>
            <Field label={t('settings.ccliLicense')}>
              <input
                className="input"
                value={st.ccliLicense || ''}
                maxLength={SETTING_LIMITS.ccliLicense}
                onChange={(e) => void s.setSettings({ ccliLicense: e.target.value })}
                placeholder="1234567"
              />
            </Field>
          </div>

          <div className="card col" id="settings-screens">
            <h2>🖥️ {t('settings.screens')}</h2>
            <div className="small muted">{t('settings.screensHelp')}</div>
            {displays.map((d) => (
              <label key={d.id} className="check card" style={{ padding: 10 }}>
                <input
                  type="radio"
                  name="out"
                  checked={(st.outputDisplayId ?? displays.find((x) => !x.primary)?.id) === d.id}
                  onChange={() => void s.setSettings({ outputDisplayId: d.id })}
                />
                <span>
                  <b>{d.label}</b> · {d.width}×{d.height} {d.primary && <span className="pill">{t('settings.mainScreen')}</span>}
                </span>
              </label>
            ))}
            {displays.length < 2 && (
              <div className="small" style={{ color: 'var(--warn)' }}>
                ℹ {t('settings.oneScreen')}
              </div>
            )}
            <div className="row wrap">
              <button className="btn" onClick={() => (s.outputOpen ? window.api.output.close() : window.api.output.open())}>
                {s.outputOpen ? t('settings.closeOutput') : t('settings.openOutput')}
              </button>
              <button className="btn" onClick={() => window.api.output.replace()}>
                ↻ {t('settings.replaceOutput')}
              </button>
              <button className="btn" onClick={() => window.api.stage.open()}>
                🎤 {t('settings.openStage')}
              </button>
              <button className="btn" title={t('settings.restartOutputHelp')} onClick={() => void window.api.output.restart().then(projectorBack)}>
                🔄 {t('settings.restartOutput')}
              </button>
            </div>
            <label className="check">
              <input type="checkbox" checked={st.outputEnabled} onChange={(e) => void s.setSettings({ outputEnabled: e.target.checked })} />{' '}
              {t('settings.openOnStart')}
            </label>
            <SoundOutput />
            <div className="row wrap">
              <Field label={t('settings.bilingualOrder')}>
                <Seg<BilingualOrder>
                  value={st.bilingualOrder}
                  onChange={(v) => {
                    void s.setSettings({ bilingualOrder: v })
                    void updateLive({ bilingualOrder: v })
                  }}
                  options={[
                    { value: 'es-first', label: t('settings.esFirst') },
                    { value: 'en-first', label: t('settings.enFirst') }
                  ]}
                />
              </Field>
            </div>
            <Field label={t('settings.logo')}>
              <div className="row">
                {st.logoPath ? (
                  // the picture itself and a readable name: never the library's internal media/<id> file name
                  <span className="small row" style={{ flex: 1, minWidth: 0, gap: 8 }} title={isLibraryPath(st.logoPath) ? undefined : st.logoPath}>
                    <img src={toMediaUrl(st.logoPath)} alt="" style={{ height: 32, maxWidth: 64, objectFit: 'contain', background: '#000', borderRadius: 4 }} />
                    <span style={{ wordBreak: 'break-all' }}>{isLibraryPath(st.logoPath) ? t('settings.logoInLibrary') : fileName(st.logoPath)}</span>
                  </span>
                ) : (
                  <span className="small muted" style={{ flex: 1 }}>
                    {t('settings.noLogo')}
                  </span>
                )}
                <button
                  className="btn sm"
                  onClick={async () => {
                    const [p] = await window.api.files.open({ filters: [{ name: 'Image', extensions: IMAGE_EXT }] })
                    if (!p) return
                    // the logo goes into the media library too, so backups and a new computer have it
                    if (st.copyMediaToLibrary === false) return void s.setSettings({ logoPath: p })
                    const r = await window.api.media.copyIn(p).catch(() => ({ ok: false as const, error: 'failed' as const }))
                    if (!r.ok) s.toast(t(r.error === 'no-space' ? 'media.copyNoSpace' : 'media.copyFailed', { name: fileName(p) }), 'err')
                    await s.setSettings({ logoPath: r.ok ? r.path : p })
                    // not saved (setSettings said why): nothing points to the copy
                    if (r.ok && useApp.getState().settings.logoPath !== r.path) void window.api.media.discardCopy(r.path)
                  }}
                >
                  📂 {t('settings.chooseLogo')}
                </button>
                {st.logoPath && (
                  <button className="btn sm ghost" onClick={() => void s.setSettings({ logoPath: '' })}>
                    ✕
                  </button>
                )}
              </div>
            </Field>
          </div>

          <div className="card col">
            <h2>💬 {t('settings.messages')}</h2>
            <div className="small muted">{t('settings.messagesHelp')}</div>
            {st.messageTemplates.map((m, i) => (
              <div key={m.id} className="row">
                <input
                  className="input"
                  style={{ flex: 1 }}
                  value={m.es}
                  maxLength={SETTING_LIMITS.messageTemplate}
                  placeholder="Español"
                  onChange={(e) => void s.setSettings({ messageTemplates: st.messageTemplates.map((x, j) => (j === i ? { ...x, es: e.target.value } : x)) })}
                />
                <input
                  className="input"
                  style={{ flex: 1 }}
                  value={m.en}
                  maxLength={SETTING_LIMITS.messageTemplate}
                  placeholder="English"
                  onChange={(e) => void s.setSettings({ messageTemplates: st.messageTemplates.map((x, j) => (j === i ? { ...x, en: e.target.value } : x)) })}
                />
                <button className="btn sm ghost" onClick={() => void s.setSettings({ messageTemplates: st.messageTemplates.filter((_, j) => j !== i) })}>
                  ✕
                </button>
              </div>
            ))}
            <div className="row">
              <button className="btn sm" onClick={() => void s.setSettings({ messageTemplates: [...st.messageTemplates, { id: uid(), en: '', es: '' }] })}>
                ＋ {t('settings.addTemplate')}
              </button>
              <span style={{ flex: 1 }} />
              <Field label={t('settings.messageSeconds')}>
                <input
                  className="input"
                  type="number"
                  min={5}
                  style={{ width: 90 }}
                  value={st.messageSeconds}
                  onChange={(e) => void s.setSettings({ messageSeconds: Math.max(5, +e.target.value) })}
                />
              </Field>
            </div>
          </div>
        </div>

        <div className="col">
          <div className="card col" id="settings-remote">
            <h2>📱 {t('settings.remote')}</h2>
            <div className="small muted">{t('settings.remoteHelp')}</div>
            <label className="check">
              <input type="checkbox" checked={st.serverEnabled} onChange={(e) => void s.setSettings({ serverEnabled: e.target.checked }).then(refresh)} />{' '}
              {t('settings.enableRemote')}
            </label>
            {server && st.serverEnabled && (
              <div className="row" style={{ alignItems: 'flex-start', gap: 18 }}>
                {server.qr && (
                  <div className="col" style={{ gap: 4, alignItems: 'center' }}>
                    <div className="qr">
                      <img src={server.qr} alt={`QR — ${t('settings.qrRemote')}`} />
                    </div>
                    <span className="small">📱 {t('settings.qrRemote')}</span>
                  </div>
                )}
                {server.stageQr && (
                  <div className="col" style={{ gap: 4, alignItems: 'center' }}>
                    <div className="qr">
                      <img src={server.stageQr} alt={`QR — ${t('settings.qrStage')}`} />
                    </div>
                    <span className="small">🎤 {t('settings.qrStage')}</span>
                  </div>
                )}
                <div className="col" style={{ gap: 6, minWidth: 0 }}>
                  <span className={`pill ${server.running ? 'ok' : 'warn'}`}>
                    <span className={`dot ${server.running ? 'on' : ''}`} /> {server.running ? t('settings.running') : t('settings.notRunning')}
                  </span>
                  <div className="small muted">{t('settings.scanQr')}</div>
                  {server.urls.map((u) => (
                    <div key={u} className="small">
                      📱 <b>{u}/remote</b>
                      <br />🎤 <b>{u}/stage</b>
                    </div>
                  ))}
                  {!server.urls.length && (
                    <div className="small" style={{ color: 'var(--warn)' }}>
                      {t('settings.noNetwork')}
                    </div>
                  )}
                  <div className="row">
                    <span className="small">PIN:</span>
                    <b style={{ fontSize: 22, letterSpacing: 4 }}>{st.remotePin}</b>
                    <button
                      className="btn sm"
                      title={t('settings.newPin')}
                      aria-label={t('settings.newPin')}
                      onClick={() =>
                        void window.api.server
                          .newPin()
                          .then((ns) => useApp.setState({ settings: ns }))
                          .then(refresh)
                          .catch(toastError)
                      }
                    >
                      ↻
                    </button>
                  </div>
                  <div className="small muted">
                    {server.clients} {t('settings.connected')}
                  </div>
                </div>
              </div>
            )}
            <Field label={t('settings.port')}>
              <input
                className="input"
                type="number"
                min={SETTING_LIMITS.portMin}
                max={SETTING_LIMITS.portMax}
                style={{ width: 120 }}
                value={portDraft ?? st.serverPort}
                onChange={(e) => setPortDraft(e.target.value)}
                onBlur={applyPort}
                onKeyDown={(e) => e.key === 'Enter' && applyPort()}
              />
            </Field>
            {portDraft !== null && <div className="small muted">{t('settings.portHelp')}</div>}
            <div className="small muted">🛡️ {t('settings.firewall')}</div>
          </div>

          <div className="card col">
            <h2>💾 {t('settings.backup')}</h2>
            <div className="small muted">{t('settings.backupHelp')}</div>
            <label className="check">
              <input type="checkbox" checked={st.copyMediaToLibrary !== false} onChange={(e) => void s.setSettings({ copyMediaToLibrary: e.target.checked })} />{' '}
              {t('settings.copyMedia')}
            </label>
            <div className="small muted">{t('settings.copyMediaHelp')}</div>
            <div className="row wrap">
              <button
                className="btn primary"
                onClick={async () => {
                  await backupNow()
                  refresh()
                }}
              >
                💾 {t('settings.backupNow')}
              </button>
              <button
                className="btn"
                onClick={async () => {
                  if (!window.confirm(t('settings.restoreConfirm'))) return
                  const r = await window.api.backup.restore()
                  if (r && !r.ok)
                    s.toast(t(`settings.restoreError.${r.error || 'not-a-backup'}`, { file: r.safetyBackup?.split(/[\\/]/).pop() ?? '' }), 'err', 15_000)
                }}
              >
                ♻️ {t('settings.restore')}
              </button>
              <button className="btn" onClick={() => void window.api.app.openDataFolder().then((ok) => ok || s.toast(t('settings.openDataFailed'), 'err'))}>
                📂 {t('settings.openData')}
              </button>
            </div>
            {backups.length > 0 && (
              <details>
                <summary className="small" style={{ cursor: 'pointer' }}>
                  {t('settings.autoBackups', { count: backups.length })}
                </summary>
                {backups.map((b) => (
                  <div key={b.path} className="row small" style={{ padding: '4px 0' }}>
                    <span style={{ flex: 1 }}>{b.name}</span>
                    <span className="muted">{(b.size / 1024).toFixed(0)} KB</span>
                    <button
                      className="btn sm ghost"
                      onClick={async () => {
                        if (window.confirm(t('settings.restoreConfirm'))) {
                          const r = await window.api.backup.restore(b.path)
                          if (r && !r.ok)
                            s.toast(
                              t(`settings.restoreError.${r.error || 'not-a-backup'}`, { file: r.safetyBackup?.split(/[\\/]/).pop() ?? '' }),
                              'err',
                              15_000
                            )
                        }
                      }}
                    >
                      ♻️
                    </button>
                  </div>
                ))}
              </details>
            )}
          </div>

          <div className="card col">
            <h2>✝ {t('settings.about')}</h2>
            <div>
              <b>ICCWorship</b> {info?.version} · Electron {info?.electron}
            </div>
            <div className="small muted">{t('settings.aboutText')}</div>
            <div className="small muted">{t('settings.credits')}</div>
            <div className="small muted" style={{ wordBreak: 'break-all' }}>
              {t('settings.dataAt')} {info?.dataPath}
              {info?.dataMode === 'portable' && <> · {t('settings.portableData')}</>}
              {info?.dataMode === 'portable-readonly' && <> · {t('settings.portableReadOnly')}</>}
              {info?.dataMode === 'portable-documents' && <> · {t('settings.portableDocuments')}</>}
              {info?.dataMode === 'portable-fallback' && <> · {t('settings.portableFallback')}</>}
            </div>
            <div className="row wrap">
              <button className="btn sm" onClick={() => void s.setSettings({ firstRunDone: false })}>
                👋 {t('settings.showWelcome')}
              </button>
              <button className="btn sm" onClick={() => void window.api.app.openNotices().then((ok) => ok || s.toast(t('about.noticesMissing'), 'err'))}>
                📜 {t('about.notices')}
              </button>
            </div>

            <h3 style={{ margin: '10px 0 0' }}>🛟 {t('about.troubleshooting')}</h3>
            <div className="small muted">{t('about.troubleshootingHelp')}</div>
            <div className="row wrap">
              <button className="btn sm" onClick={() => void window.api.app.reportProblem()}>
                🐞 {t('about.reportProblem')}
              </button>
              <button
                className="btn sm"
                onClick={async () => {
                  const r = await window.api.app.exportDiagnostics(includeDumps)
                  if (r) s.toast(t(r.ok ? 'about.diagSaved' : 'about.diagFailed'), r.ok ? 'ok' : 'err')
                }}
              >
                📦 {t('about.exportDiagnostics')}
              </button>
              <button
                className="btn sm"
                onClick={() =>
                  void window.api.app
                    .copySystemInfo()
                    .then(() => s.toast(t('about.copied')))
                    .catch(() => s.toast(t('about.copyFailed'), 'err'))
                }
              >
                📋 {t('about.copyInfo')}
              </button>
              <button className="btn sm" onClick={() => void window.api.app.openLogs().then((ok) => ok || s.toast(t('about.openLogsFailed'), 'err'))}>
                📂 {t('about.openLogs')}
              </button>
            </div>
            <label className="check small">
              <input type="checkbox" checked={includeDumps} onChange={(e) => setIncludeDumps(e.target.checked)} /> {t('about.includeDumps')}
            </label>
            <label className="check">
              <input type="checkbox" checked={!!st.disableHwAccel} onChange={(e) => void s.setSettings({ disableHwAccel: e.target.checked })} />{' '}
              {t('about.hwAccel')}
            </label>
            <div className="small muted">{t('about.hwAccelHelp')}</div>

            <h3 style={{ margin: '10px 0 0' }}>⬆️ {t('updates.title')}</h3>
            <label className="check">
              <input type="checkbox" checked={!!st.checkForUpdates} onChange={(e) => void s.setSettings({ checkForUpdates: e.target.checked })} />{' '}
              {t('updates.toggle')}
            </label>
            <div className="small muted">{t('updates.help')}</div>
            {updateStatus?.selfUpdate && (
              <label className="check">
                <input
                  type="checkbox"
                  disabled={!st.checkForUpdates}
                  checked={!!st.checkForUpdates && st.autoUpdate !== false}
                  onChange={(e) => void s.setSettings({ autoUpdate: e.target.checked })}
                />{' '}
                {t('updates.autoToggle')}
              </label>
            )}
            {updateStatus?.phase === 'downloading' && (
              <div className="small muted">⬇️ {t('updates.downloading', { version: updateStatus.version, percent: updateStatus.percent })}</div>
            )}
            {updateStatus?.phase === 'ready' && (
              <div className="row wrap" style={{ alignItems: 'center' }}>
                <span className="small">✓ {t('updates.ready', { version: updateStatus.version })}</span>
                <button className="btn sm primary" onClick={() => void installUpdate(s.toast)}>
                  🔄 {t('updates.restartNow')}
                </button>
              </div>
            )}
            {updateStatus?.phase === 'failed' && (
              <div className="small" style={{ color: 'var(--warn)' }}>
                {t('updates.downloadFailed')}
              </div>
            )}
            <div className="row wrap" style={{ alignItems: 'center' }}>
              <button
                className="btn sm"
                disabled={update === 'checking'}
                onClick={async () => {
                  setUpdate('checking')
                  setUpdate(await window.api.app.checkUpdates())
                }}
              >
                🔎 {t('updates.checkNow')}
              </button>
              {update === 'checking' && <span className="small muted">…</span>}
              {update && update !== 'checking' && update.ok && !update.newer && <span className="small">✓ {t('updates.upToDate')}</span>}
              {update && update !== 'checking' && update.ok && update.newer && update.deferred === 'live' && (
                <span className="small">{t('updates.waitingLive', { version: update.latest })}</span>
              )}
              {/* the installed app downloads it by itself (status above) unless that is turned off: then, the release page */}
              {update && update !== 'checking' && update.ok && update.newer && !(update.selfUpdate && st.checkForUpdates && st.autoUpdate !== false) && (
                <button className="btn sm primary" onClick={() => void window.api.app.openRelease(update.url)}>
                  ⬇️ {t('updates.available', { version: update.latest })}
                </button>
              )}
              {update && update !== 'checking' && !update.ok && (
                <span className="small" style={{ color: 'var(--warn)' }}>
                  {t('updates.failed')}
                </span>
              )}
            </div>

            <YouTubeTools />
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Where videos, audio and backing tracks play (the projector window plays all sound). The list comes from this
 * window; the projector finds the same device by id or name. Test sound plays a beep in the projector itself, so it
 * tests the path the congregation will hear.
 */
function SoundOutput() {
  const { t } = useTranslation()
  const s = useApp()
  const st = s.settings
  const [outs, setOuts] = useState<{ id: string; label: string }[] | null>(null)
  const [testing, setTesting] = useState(false)
  useEffect(() => {
    const list = () =>
      void navigator.mediaDevices
        ?.enumerateDevices()
        .then((ds) =>
          setOuts(
            ds
              // "default" / "communications" are Windows' aliases for a real device that is listed too
              .filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && d.label)
              .map((d) => ({ id: d.deviceId, label: d.label }))
          )
        )
        .catch(() => setOuts([]))
    list()
    navigator.mediaDevices?.addEventListener('devicechange', list)
    return () => navigator.mediaDevices?.removeEventListener('devicechange', list)
  }, [])
  const chosen = st.audioOutputLabel || ''
  // by id first: two identical devices share a name ("Speakers (USB Audio Device)") but never an id
  const current = chosen ? outs?.find((o) => !!st.audioOutputId && o.id === st.audioOutputId) || outs?.find((o) => o.label === chosen) : undefined
  const connected = !chosen || !!current
  /** the saved device that isn't connected (device ids are long hex strings: never this) */
  const MISSING = '-missing-'
  const test = async () => {
    setTesting(true)
    try {
      const r = await window.api.output.testSound()
      if (r.ok) s.toast(t('settings.testSoundOk', { device: chosen && connected ? chosen : t('settings.soundDefault') }), 'ok')
      else if (r.error === 'closed') s.toast(t('settings.testSoundClosed'), 'err', 8000)
      else s.toast(t('settings.testSoundFailed'), 'err', 8000)
    } catch (e) {
      toastError(e)
    } finally {
      setTesting(false)
    }
  }
  return (
    <Field label={`🔊 ${t('settings.soundOutput')}`}>
      <div className="small muted">{t('settings.soundOutputHelp')}</div>
      <div className="row">
        <select
          className="input"
          style={{ flex: 1 }}
          value={!chosen ? '' : current ? current.id : MISSING}
          onChange={(e) => {
            if (e.target.value === MISSING) return
            const o = outs?.find((x) => x.id === e.target.value)
            void s.setSettings({ audioOutputId: o?.id || '', audioOutputLabel: o?.label || '' })
          }}
        >
          <option value="">{t('settings.soundDefault')}</option>
          {chosen && !connected && <option value={MISSING}>{t('settings.soundMissing', { label: chosen })}</option>}
          {outs?.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <button className="btn" disabled={testing} onClick={() => void test()}>
          🔊 {t('settings.testSound')}
        </button>
      </div>
      {outs && outs.length === 0 && <div className="small muted">{t('settings.soundNoList')}</div>}
      {chosen && outs && !connected && (
        <div className="small" style={{ color: 'var(--warn)' }}>
          ⚠ {t('settings.soundNotConnected')}
        </div>
      )}
    </Field>
  )
}

/**
 * Settings → About → YouTube tools (ADR 0009): what is installed and how much room it takes, "Update tools" (the
 * newest yt-dlp now; it also updates itself once a day when used) and "Remove tools" (fetched again on the next
 * download). Both are refused while a download runs.
 */
function YouTubeTools() {
  const { t } = useTranslation()
  const s = useApp()
  const yt = s.youtube
  const [busy, setBusy] = useState(false)
  const tools = yt?.tools
  const v = tools?.versions ?? {}
  const running = !!yt?.job || busy
  const update = async () => {
    setBusy(true)
    try {
      const r = await window.api.youtube.updateTools()
      if (r.ok) {
        const version = useApp.getState().youtube?.tools.versions['yt-dlp'] ?? ''
        s.toast(t(r.result === 'updated' ? 'youtube.settings.updated' : 'youtube.settings.current', { version }))
      } else
        s.toast(
          r.code === 'missing'
            ? t('youtube.settings.missing') // antivirus removed or changed a tool: the next download fetches it again
            : r.code === 'busy' || r.code === 'tools-busy' || r.code === 'no-space' || r.code === 'blocked' || r.code === 'checksum'
              ? youtubeErrorText(r.code)
              : t('youtube.settings.updateFailed'),
          'err',
          10_000
        )
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!window.confirm(t('youtube.settings.confirmRemove'))) return
    setBusy(true)
    try {
      const r = await window.api.youtube.removeTools()
      if (r.ok) s.toast(t('youtube.settings.removed'))
      else s.toast(r.code === 'busy' || r.code === 'tools-busy' ? youtubeErrorText(r.code) : t('youtube.settings.removeFailed'), 'err', 10_000)
    } catch (e) {
      toastError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <h3 style={{ margin: '10px 0 0' }}>▶️ {t('youtube.settings.title')}</h3>
      <div className="small muted">{t('youtube.settings.help')}</div>
      <div className="small">
        {tools?.installed
          ? t('youtube.settings.installed', { mb: Math.round(tools.bytes / 1e6), ytdlp: v['yt-dlp'] ?? '?', deno: v.deno ?? '?', ffmpeg: v.ffmpeg ?? '?' })
          : tools?.bytes
            ? t('youtube.settings.outOfDate', { mb: Math.round(tools.bytes / 1e6) })
            : t('youtube.settings.notInstalled')}
      </div>
      {!!tools?.bytes && (
        <div className="row wrap" style={{ alignItems: 'center' }}>
          {tools.installed && (
            <button className="btn sm" disabled={running} onClick={() => void update()}>
              🔄 {t('youtube.settings.update')}
            </button>
          )}
          <button className="btn sm ghost" disabled={running} onClick={() => void remove()}>
            🗑️ {t('youtube.settings.remove')}
          </button>
          {busy && <span className="small muted">…</span>}
        </div>
      )}
      <div className="small muted">{t('youtube.settings.licenses')}</div>
    </>
  )
}
