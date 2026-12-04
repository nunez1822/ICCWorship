import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Song } from '@shared/types'
import { songName, uid } from '@shared/slides'
import { detectAndParseSongFile, nameCopy, findDuplicateSong, songFromPlainText, type SongImportError } from '@shared/songImport'
import { useApp } from '../store'
import { songEdited } from '../liveControl'
import { Field, Modal } from '../../components/ui'
import { filterSongs } from '../../lib/songSearch'
import { openOnLyrics, SongEditor } from './songs/SongEditor'

function blankSong(title: string): Song {
  const t = Date.now()
  return {
    id: uid(),
    title,
    tags: [],
    linesPerSlide: 4,
    arrangement: [],
    createdAt: t,
    updatedAt: t,
    sections: [{ id: uid().slice(0, 8), type: 'verse', label: 'Verse 1', en: '', es: '' }]
  }
}

export function SongsPage() {
  const { t } = useTranslation()
  const s = useApp()
  const [q, setQ] = useState('')
  const [selId, setSelId] = useState<string | undefined>(s.focus?.page === 'songs' ? s.focus.id : undefined)
  const [importing, setImporting] = useState(false)
  const list = useMemo(() => filterSongs(s.songs, q), [s.songs, q])
  const song = s.songs.find((x) => x.id === selId)

  useEffect(() => {
    if (!selId && list[0]) setSelId(list[0].id)
  }, [selId, list])

  return (
    <div className="split">
      <aside className="side">
        <div className="side-head">
          <input className="input" placeholder={`🔍 ${t('songs.search')}`} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="row">
            <button
              className="btn primary"
              style={{ flex: 1 }}
              onClick={async () => {
                const n = blankSong(t('songs.newTitle'))
                openOnLyrics() // a new song is about its words
                // Switch the editor to the new song *before* awaiting the disk write.
                // (s.save updates the list synchronously.) Awaiting first left the old
                // song's editor on screen for a moment, so a fast typist renamed it.
                const saved = s.save('songs', n)
                setSelId(n.id)
                setQ('')
                await saved
              }}
            >
              ＋ {t('songs.new')}
            </button>
            <button className="btn" onClick={() => setImporting(true)}>
              ⬇ {t('songs.import')}
            </button>
          </div>
        </div>
        <div className="side-body">
          <div className="small muted" style={{ padding: '4px 10px' }}>
            {list.length} {t('songs.count', { count: list.length })}
          </div>
          {list.map((x) => (
            <div key={x.id} className={`list-item ${x.id === selId ? 'on' : ''}`} onClick={() => setSelId(x.id)}>
              <div style={{ minWidth: 0 }}>
                <div className="title">{x.title || x.titleEs || t('songs.untitled')}</div>
                <div className="sub">{[x.title && x.titleEs, x.author].filter(Boolean).join(' · ')}</div>
              </div>
              <span style={{ marginLeft: 'auto' }} className="row" title={t('songs.langs')}>
                {x.sections.some((z) => z.es.trim()) && <span className="pill">ES</span>}
                {x.sections.some((z) => z.en.trim()) && <span className="pill">EN</span>}
              </span>
            </div>
          ))}
        </div>
      </aside>
      <div className="content">
        {song ? <SongEditor key={song.id} song={song} onDeleted={() => setSelId(undefined)} /> : <div className="empty">{t('songs.none')}</div>}
      </div>
      {importing && (
        <ImportModal
          onClose={() => setImporting(false)}
          onDone={(id) => {
            setImporting(false)
            openOnLyrics()
            if (id) setSelId(id)
          }}
        />
      )}
    </div>
  )
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: (id?: string) => void }) {
  const { t } = useTranslation()
  const s = useApp()
  const [tab, setTab] = useState<'paste' | 'files'>('paste')
  const [title, setTitle] = useState('')
  const [en, setEn] = useState('')
  const [es, setEs] = useState('')
  const [busy, setBusy] = useState(false)
  /** songs that are already in the library, waiting for Skip / Replace / Keep both */
  const [dups, setDups] = useState<{ song: Song; existing: Song }[] | null>(null)
  const [lastId, setLastId] = useState<string | undefined>()

  const importFiles = async () => {
    const paths = await window.api.files.open({
      multi: true,
      filters: [{ name: 'Songs (OpenLyrics, ChordPro, Text)', extensions: ['xml', 'cho', 'chopro', 'chordpro', 'crd', 'pro', 'txt'] }]
    })
    if (!paths.length) return
    setBusy(true)
    let last: string | undefined
    let ok = 0
    const found: { song: Song; existing: Song }[] = []
    const library = [...s.songs]
    for (const p of paths) {
      try {
        const content = await window.api.files.readText(p)
        const song = detectAndParseSongFile(p.split(/[\\/]/).pop() || p, content)
        const existing = findDuplicateSong(song, library)
        if (existing) {
          found.push({ song, existing })
          continue
        }
        await s.save('songs', song)
        library.push(song) // two copies of the same song in one batch count as a duplicate too
        last = song.id
        ok++
      } catch (e) {
        const file = p.split(/[\\/]/).pop() || p
        const code = (e as SongImportError).code
        s.toast(code ? t(`songs.importErr.${code}`, { file }) : `${file}: ${String((e as Error).message || e)}`, 'err', 8000)
      }
    }
    setBusy(false)
    if (ok) s.toast(t('songs.imported', { count: ok }))
    if (found.length) {
      setLastId(last)
      setDups(found)
      return
    }
    onDone(last)
  }

  /** what to do with every song that is already in the library */
  const resolveDups = async (choice: 'skip' | 'replace' | 'keep') => {
    if (!dups) return
    let last = lastId
    let n = 0
    // names already taken, including copies made earlier in this same import
    const taken = { titles: s.songs.map((x) => x.title), titlesEs: s.songs.map((x) => x.titleEs || '') }
    for (const { song, existing } of dups) {
      if (choice === 'skip') continue
      if (choice === 'replace') {
        // same library entry (plans keep pointing at it), new words
        // the new words replace the old ones; the song's backing track stays (recorded timing too: a later layout
        // change just stops following, with a message)
        await s.save('songs', { ...song, id: existing.id, createdAt: existing.createdAt, ...(existing.track ? { track: existing.track } : {}) })
        songEdited(existing.id) // on screen right now? show the new words
        last = existing.id
      } else {
        const copy = nameCopy(song, taken)
        await s.save('songs', copy)
        last = copy.id
      }
      n++
    }
    if (choice === 'skip') s.toast(t('songs.dupSkipped', { count: dups.length }))
    else if (choice === 'replace') s.toast(t('songs.dupReplaced', { count: n }))
    else s.toast(t('songs.imported', { count: n }))
    setDups(null)
    onDone(last)
  }

  return (
    <Modal
      wide
      title={`⬇ ${t('songs.import')}`}
      onClose={onClose}
      footer={
        tab === 'paste' ? (
          <>
            <button className="btn" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button
              className="btn primary"
              disabled={!en.trim() && !es.trim()}
              onClick={async () => {
                const song = songFromPlainText(title || t('songs.newTitle'), en, es)
                if (!en.trim() && es.trim()) {
                  // Spanish only: put the text in the Spanish column
                  const only = songFromPlainText(title || t('songs.newTitle'), es)
                  song.sections = only.sections.map((x) => ({ ...x, es: x.en, en: '' }))
                  song.arrangement = only.arrangement
                  // the title they typed is Spanish too (not shown twice as EN + ES)
                  song.titleEs = song.title
                  song.title = ''
                }
                await s.save('songs', song)
                onDone(song.id)
              }}
            >
              {t('common.create')}
            </button>
          </>
        ) : undefined
      }
    >
      <div className="tabs">
        <button className={tab === 'paste' ? 'on' : ''} onClick={() => setTab('paste')}>
          {t('songs.pasteTab')}
        </button>
        <button className={tab === 'files' ? 'on' : ''} onClick={() => setTab('files')}>
          {t('songs.filesTab')}
        </button>
      </div>
      {tab === 'paste' ? (
        <div className="col">
          <Field label={t('item.title')}>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          </Field>
          <div className="small muted">💡 {t('songs.pasteHelp')}</div>
          <div className="grid2">
            <div>
              <span className="lang-tag">ENGLISH</span>
              <textarea
                className="textarea"
                style={{ width: '100%' }}
                rows={16}
                value={en}
                onChange={(e) => setEn(e.target.value)}
                placeholder={'Verse 1\n...\n\nChorus\n...'}
              />
            </div>
            <div>
              <span className="lang-tag">ESPAÑOL</span>
              <textarea
                className="textarea"
                style={{ width: '100%' }}
                rows={16}
                value={es}
                onChange={(e) => setEs(e.target.value)}
                placeholder={'Verso 1\n...\n\nCoro\n...'}
              />
            </div>
          </div>
        </div>
      ) : dups ? (
        <div className="col" style={{ padding: 12 }}>
          <h3 style={{ margin: 0 }}>⚠ {t('songs.dupTitle', { count: dups.length })}</h3>
          <p className="muted" style={{ margin: 0 }}>
            {t('songs.dupHelp')}
          </p>
          <ul style={{ margin: '4px 0 8px 18px' }}>
            {dups.slice(0, 8).map(({ song, existing }) => (
              <li key={song.id}>
                <b>{songName(song)}</b>
                {existing.ccli ? ` · CCLI ${existing.ccli}` : ''}
              </li>
            ))}
            {dups.length > 8 && <li>…</li>}
          </ul>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primary" onClick={() => void resolveDups('skip')} title={t('songs.dupSkipHelp')}>
              {t('songs.dupSkip')}
            </button>
            <button className="btn" onClick={() => void resolveDups('replace')} title={t('songs.dupReplaceHelp')}>
              {t('songs.dupReplace')}
            </button>
            <button className="btn" onClick={() => void resolveDups('keep')} title={t('songs.dupKeepHelp')}>
              {t('songs.dupKeep')}
            </button>
          </div>
        </div>
      ) : (
        <div className="col" style={{ alignItems: 'center', padding: 20 }}>
          <p className="muted" style={{ textAlign: 'center', maxWidth: 520 }}>
            {t('songs.filesHelp')}
          </p>
          <button className="btn primary lg" disabled={busy} onClick={() => void importFiles()}>
            📂 {busy ? t('common.working') : t('songs.chooseFiles')}
          </button>
        </div>
      )}
    </Modal>
  )
}
