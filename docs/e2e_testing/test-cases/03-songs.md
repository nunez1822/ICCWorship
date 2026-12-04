# 03 · Songs

Backing-track fixture: `tests/fixtures/sample-stereo.mp3` — 12 s, 1 kHz tone in the center (both channels) plus a
440 Hz tone on the left only, placeholder audio made with
`ffmpeg -f lavfi -i "sine=frequency=1000:duration=12" -f lavfi -i "sine=frequency=440:duration=12" -filter_complex
"[0:a]volume=0.35[c];[1:a]volume=0.35[l];[c][l]amerge=inputs=2,pan=stereo|c0=c0+c1|c1=c0[out]" -map "[out]"
-c:a libmp3lame -b:a 192k -joint_stereo 0 sample-stereo.mp3`. `sample.mp3` is mono.

### TC-SONG-01 · Create a bilingual song  `P0` 📸
**Steps**
1. Songs → **New song**. Title (English) `E2E Song`, Title (Spanish) `Canto E2E`.
2. Verse 1 → ENGLISH: `Line one\nLine two`, ESPAÑOL: `Línea uno\nLínea dos`.
3. Click **+ Chorus**; ENGLISH `Chorus here`, ESPAÑOL `Coro aquí`.
**Expected**
- The list shows "E2E Song" with **ES** and **EN** pills. Preview shows 2 slides with both languages.
- Navigating away and back keeps everything (autosave).

### TC-SONG-02 · Song order: repeats, drag, take out  `P1`
**Pre:** TC-SONG-01
**Steps**
1. In **Song order** (the bar above the sections) pick `Verse 1`, then `Chorus` twice in **＋ Add to the order…** —
   or press **＋ Add to order** on the Chorus section.
2. Drag the last chip onto the first one; then Tab to a chip and press `Shift+←`.
3. Press a chip's **×**; then **↺ As written**.
**Expected**
- 1: the chips read in the chosen order, each with its section's color (verse blue, chorus red…); the preview's slide
  count grows and its labels read "n · Chorus" with the same color dot.
- 2: the chip moves to where it is dropped; `Shift+←` moves the focused chip one place left and keeps the focus on it.
  `Shift+←` / `→` never move the live screen.
- 3: × takes only that chip out (clicking the chip's name scrolls to its section instead); the last chip has no
  working ×. **↺ As written** brings back the sections once each in written order (`arrangement: []`).

### TC-SONG-03 · Lines on each slide  `P1`
**Steps**
1. Open **A Mighty Fortress Is Our God** (9 lines per verse, Lines on each slide **3**). Above the preview, click
   **Lines on each slide** → **5**.
**Expected**
- Preview drops from 6 slides to 4 at once. Spanish and English stay aligned line-for-line. The choices are 2–6 (a
  song saved with another number, e.g. 9, shows it as an extra choice); the tooltip says a blank line also starts a
  new slide.
- A section in one language only, with blank lines between groups of lines (e.g. English `Line one/Line two`,
  blank, `Line three/Line four`, blank, `Line five/Line six`, 4 lines on each slide): each group is its own slide (3
  slides of 2 lines), as the editor's hint says.

### TC-SONG-04 · Accent-insensitive search  `P0`
**Steps**
1. Search `senor omnipotente`. 2. Search `fortress`. 3. Search `xyz123`.
**Expected**
- 1 finds Holy, Holy, Holy (lyrics match without accents). 2 finds A Mighty Fortress. 3 shows no songs.

### TC-SONG-05 · Paste import (EN + ES with headers)  `P0`
**Steps**
1. Songs → **Import** → "Paste lyrics". Title `Pasted Song`.
2. English: `Verse 1\nHello\n\nChorus\nPraise\n\nVerse 2\nWorld\n\nChorus\nPraise`
3. Spanish: `Verso 1\nHola\n\nCoro\nAlabanza\n\nVerso 2\nMundo\n\nCoro\nAlabanza` → **Create**.
**Expected**
- Song has 3 sections (Verse 1, Chorus, Verse 2) and arrangement V1 C V2 C. Preview: 4 slides, each bilingual.

### TC-SONG-06 · Import OpenLyrics file (bilingual)  `P0`
**Fixture:** `tests/fixtures/sample-openlyrics.xml`
**Steps**
1. `queueOpenFiles([<abs path to fixture>])`. 2. Songs → Import → "From files" → **Choose files**.
**Expected**
- Toast "1 song imported". New song "E2E Test Hymn" / "Himno de Prueba E2E", CCLI 1234567.
- Arrangement v1 c1 v2 c1; verse 1 has English and Spanish text.

### TC-SONG-07 · Import ChordPro and chords on stage only  `P1`
**Fixture:** `tests/fixtures/sample.chordpro`
**Steps**
1. Import the file as in TC-SONG-06. 2. **Show now**. 3. Settings → **Open stage display window**; in the stage tab click 🎸.
**Expected**
- Song "E2E Chord Song", key G, CCLI 7654321. Projector shows lyrics **without** `[G]` brackets.
- Stage shows chord names above the lyrics when 🎸 is on.
- A ChordPro file with Spanish lyrics (e.g. `{title: Prueba}` / `{soc}` / `Cuán grande es Él, mi corazón entona` /
  `{eoc}` in `.e2e-data/tmp/es.cho`) lands in the **Español** box (only the ES pill); an English one in English.

### TC-SONG-08 · Export OpenLyrics round trip  `P2`
**Steps**
1. Open "E2E Test Hymn" → `queueSaveFile('<repo>/.e2e-data/export.xml')` → **Export**.
2. Delete the song (confirm). 3. Re-import `.e2e-data/export.xml`.
**Expected**
- File exists; re-imported song has the same titles, sections and both languages.

### TC-SONG-09 · Show now & add to plan  `P1`
**Steps**
1. On a song click **Show now**. 2. Click **Add to plan**.
**Expected**
- Projector shows slide 1 immediately (no plan item highlighted as LIVE).
- Toast "Added to …"; the plan now ends with that song.

### TC-SONG-10 · Delete song  `P2`
**Steps**
1. Delete "Pasted Song", accept the confirm dialog.
**Expected**
- Song disappears from the list and search.

### TC-SONG-11 · Text dragged into the lyrics box is inserted  `P2` (manual)
**Steps**
1. Songs → open a song. In Notepad, select two lines of placeholder text and drag them into the lyrics box.
**Expected**
- The text is inserted where it was dropped (dropping text into a text box works as in any program). The page
  does not navigate anywhere.

> **Backing-track buttons** (**＋ Add backing track…**, **Replace…**, **Remove**, **⏱ Record / Edit timing**, the
> card and its badges) are on the song's **🎵 Backing track** tab: open it first in every case below.

### TC-SONG-12 · Add a backing track that already has no singing ("Use as is")  `P1`
**Setup** (once; the "Track Test" song used by the backing-track cases — placeholder lyrics):
```js
await window.api.db.upsert('songs', { id: 'track-test', title: 'Track Test', titleEs: 'Prueba de pista', tags: [], linesPerSlide: 2,
  arrangement: [], createdAt: Date.now(), updatedAt: Date.now(),
  sections: [{ id: 'v1', type: 'verse', label: 'Verse 1', en: 'Line one\nLine two\n\nLine three\nLine four\n\nLine five\nLine six', es: '' }] })
await window.api.e2e.queueOpenFiles(['<repo>/tests/fixtures/sample-stereo.mp3'])
```
Reload the operator (`location.reload()`), then do TC-SONG-12.
**Steps**
1. Songs → "Track Test" → the **🎵 Backing track** tab → **＋ Add backing track…**.
2. **📂 Choose a file…** (the queued `sample-stereo.mp3`). 3. **✓ Yes — use it as is**.
**Expected**
- The window shows a progress bar, then the toast "🎵 Backing track ready." and closes. A click beside the window
  while it works does not close it. (The 12 s fixture finishes in well under a second: check the click-beside bullet
  with a long file, e.g. `ffmpeg -f lavfi -i "sine=frequency=440:duration=360" -ac 2 .e2e-data/tmp/six-min.mp3` queued for a **Replace…**.)
- The card shows "▶ Listen · sample-stereo.mp3 · ⏱ Record timing · Replace… · Remove"; the tab reads "🎵 Backing track ✓";
  **● Show now** gets a **▾** whose menu has **🎵 Show with track**.
- `(await window.api.db.list('songs')).find(s => s.id === 'track-test').track` →
  `{ url: 'media://local/tracks%2Ftrack-test-<digits>.ogg', sourceName: 'sample-stereo.mp3', vocalsRemoved: false }`,
  and the file is in `.e2e-data/tracks/` (about 240 KB).
- The file plays properly: `const a = new Audio(url)` → `a.duration` ≈ 12 (within 0.05 s); setting `a.currentTime = 7`
  plays from there; `decodeAudioData` of it gives 576000 samples per channel (12 s × 48 kHz).

### TC-SONG-13 · Remove a backing track  `P2`
**Pre:** TC-SONG-12
**Steps**
1. Songs → "Track Test" → **🎵 Backing track** tab → **Remove** → accept the confirm (stub `window.confirm = () => true` in the same call).
**Expected**
- Toast "Backing track removed."; the card says "No backing track…"; the tab loses its ✓ and **● Show now** its ▾.
- The `.ogg` file is gone from `.e2e-data/tracks/` (unless the song is the live item: then it goes once another item
  goes live — Esc then `Space` can still bring the music back, so the file stays until then).
- If **▶ Listen** was playing when the track was removed or replaced, the button says **▶ Listen** again, not Stop.

### TC-SONG-14 · Deleting a song deletes its backing track  `P2`
**Pre:** TC-SONG-12 (a song with a track that is not on screen)
**Steps**
1. Delete "Track Test" (stub the confirm; read the text it was given).
**Expected**
- The confirm says "Delete “Track Test”?" and "🎵 Its backing track is deleted too." (a song without a track: no
  such line).
- The song is gone and so is its `.ogg` in `.e2e-data/tracks/`. Other songs' tracks are untouched.

### TC-SONG-15 · Remove the voice from a stereo recording (no AI)  `P1`
**Pre:** TC-SONG-12's setup (a song, `sample-stereo.mp3` queued)
**Steps**
1. **Add backing track…** → choose `sample-stereo.mp3` → **No — remove the voice**.
2. Leave **Normal**; **▶ Listen to a 20-second sample**, switch **Original ⇄ Without voice**, **⏹ Stop**.
3. **✓ Save the track**.
**Expected**
- Step 1: "How much: Less · Normal · More · Maximum", the sample button and the limits note ("Works best on studio recordings…").
- Step 2: the sample plays on this PC (A/B switch at the same moment of the song).
- Step 3: progress "Removing the voice… %", then "🎵 Backing track ready."; the card shows the badge **voice removed**;
  the song's `track` has `vocalsRemoved: true, preset: 'normal'`.
- The voice is really gone (gain-independent check, in `browser_evaluate`): decode the saved track and the source
  with `OfflineAudioContext(2,1,48000).decodeAudioData`, measure 1000 Hz and 440 Hz (Goertzel over the middle) in the
  left channel: `level(1000)/level(440)` drops by **≥ 15 dB** compared with the source (measured: −26 dB). Same length.
- A 6-minute song takes well under 30 s and the operator window keeps responding.

### TC-SONG-16 · A mono file is explained  `P1`
**Steps**
1. **Add backing track…** → choose `sample.mp3` (mono) → **No — remove the voice**.
**Expected**
- "⚠ This file is mono (one channel): the voice can't be separated…"; there is no **Save the track** button.
  **← Back** and **Yes — use it as is** still work (a mono instrumental is fine to play).

### TC-SONG-17 · Record the timing, fix one slide, play it back  `P1`
**Pre:** TC-SONG-12 ("Track Test", 3 slides, with its track)
**Steps**
1. "Track Test" → **🎵 Backing track** tab → **⏱ Record timing** → **⏺ Record**. Press `Space` about 1 s, 3 s and 6 s into the music.
2. **⏹ Stop** (if the music still plays). On slide 2's row, press the red **⏺** ("Record from slide 2"), press
   `Space` about 1 s after the music starts, then **⏹ Stop**.
3. Tab to the cue marked **2** on the picture and press `→`, then `Shift+→`; type `2` in slide 1's time box + Enter,
   then `5` in slide 2's and `8` in slide 3's.
4. **▶ Play it back**, watch for 9 s, **⏹ Stop**. 5. **✓ Save**.
**Expected**
- Step 1: the window is titled "⏱ Record timing — Track Test", with one help line, a picture of the track and the 3
  slides listed with "—" for their times. While recording: a big "On screen now" box with "🎵 Intro (no text)"
  before the first press, then the first two lines of the slide each press started and "Next tap (n of 3): …"; the
  list highlights that slide and the picture shows a numbered marker at each press and a red playhead. `←` /
  `Backspace` takes the last press back. After the 3rd press the recording ends by itself and the music plays on.
- Step 2: the music starts 3 s before slide 2's time; only slide 2's time changes, slides 1 and 3 keep theirs
  (Save becomes possible without recording everything again).
- Step 3: the marker moves 0.1 s, then 1 s (the times box follows); a time can never pass its neighbours (typing
  `0:30` in slide 1's box stops just before slide 2). Times show as `0:02.0`.
- Step 4: the list's highlight and the big box change slide by themselves at 2, 5 and 8 s.
- Step 5: "⏱ Timing saved…"; the card shows **⏱ timing** and one button **⏱ Edit timing** (instead of Record
  timing); `track.timings` = `[2, 5, 8]` and `track.timingsKey` is set.
- **Edit timing** opens with the times in place; **Remove the timing** removes it. Closing with ✕ after no change
  asks nothing; after a change it asks "Close without saving the timing?".
- With slides changed since (an extra line), the window says the slides changed and starts with no times.
- Saving, closing (✕) or **Remove the timing** never shows an error toast such as "⚠ This video can't be played…" —
  nothing went wrong (also after ▶ listening to a cue).
- In Spanish: "⏱ Grabar tiempos — …", **⏺ Grabar**, **▶ Reproducir para revisar**, the row ⏺ reads "Grabar desde la
  diapositiva n".

### TC-SONG-18 · Cancel while the file is still being read makes no track  `P1`
**Pre:** TC-SONG-12's setup, "Track Test" without a backing track; a large audio file queued
(`window.api.e2e.queueOpenFiles([...])`) long enough that reading takes a moment — the 12 s fixture is too short;
make one after launching, e.g. `ffmpeg -f lavfi -i "sine=frequency=440:duration=1080" -ac 2 .e2e-data/tmp/long18.mp3`
**Steps**
1. **＋ Add backing track…** → **📂 Choose a file…** → **✓ Yes — use it as is**.
2. While it says "Reading…", **Cancel** and accept the confirm (stub `window.confirm = () => true` in the same call).
3. Wait 15 s. 4. Repeat with **No — remove the voice** and cancel while it reads.
**Expected**
- The window closes at once. No "🎵 Backing track ready." toast ever appears, and no error toast.
- The song still has no `track` (`db.list('songs')`), and no new `.ogg` for it is left in `.e2e-data/tracks/`.

### TC-SONG-19 · Closing the window after the A/B preview leaves no sound device open  `P2`
**Pre:** TC-SONG-15 step 2 done (the sample played)
**Steps**
1. Close the window (✕). 2. Open **Add backing track…** again, choose the file, **No — remove the voice**, play
the sample again. Repeat 3 times.
**Expected**
- The sample plays every time, and closing the window stops it at once (no sound left playing).

### TC-SONG-20 · Replacing the live song's track mid-song: Esc then Space still plays  `P1`
**Pre:** "Track Test" live with its music, using a track of several minutes (the 12 s fixture ends before steps 1–3
can be done: Replace "Track Test"'s track first with `ffmpeg -f lavfi -i "sine=frequency=440:duration=360" -ac 2 .e2e-data/tmp/six-min.mp3`); a second file queued
(`window.api.e2e.queueOpenFiles([...])`)
**Steps**
1. Songs → "Track Test" → **🎵 Backing track** tab → **Replace…** → choose the file → **Use it as is**. 2. `Esc`. 3. `Space`.
4. Double-click another plan item.
**Expected**
- Steps 2–3: the music fades out and comes back where it was (no "can't be played" toast): the old `.ogg` is still
  in `.e2e-data/tracks/`.
- Step 4: the old `.ogg` is deleted; the new one stays.

### TC-SONG-21 · A whole-service recording is turned away before it is decoded  `P1`
**Pre:** TC-SONG-12's setup, "Track Test" without a backing track. Make a 40-minute silent WAV (8 kHz mono 8-bit,
about 19 MB: under the 200 MB size limit) and queue it:
```bash
node -e "const n=8000*2400,b=Buffer.alloc(44+n,128);b.write('RIFF',0);b.writeUInt32LE(36+n,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(8000,28);b.writeUInt16LE(1,32);b.writeUInt16LE(8,34);b.write('data',36);b.writeUInt32LE(n,40);require('fs').writeFileSync('.e2e-data/long.wav',b)"
```
`window.api.e2e.queueOpenFiles(['<repo>/.e2e-data/long.wav'])`
**Steps**
1. **＋ Add backing track…** → **📂 Choose a file…** → **✓ Yes — use it as is**.
**Expected**
- Within a few seconds the toast "⚠ The file is longer than 20 minutes." ("⚠ El archivo dura más de 20 minutos.")
  appears and the window is back at the file choice. The operator window stays responsive throughout.
- The song still has no `track`, and no new `.ogg` is in `.e2e-data/tracks/`. The log says
  `backing track not made: too-long`.

### TC-SONG-22 · A backing track from a YouTube link  `P1`
**Pre:** `pnpm e2e:launch` (dev build: the YouTube fakes, see 07-media). A song without a backing track.
**Steps**
1. Songs → the song → **＋ Add backing track…** → **▶️ From a YouTube link**.
2. Paste `https://youtu.be/tRaCk_0001a` → **Download**.
3. **✓ Yes — use it as is**.
**Expected**
- 1: the YouTube dialog has no Video / Music choice (music only).
- 2: after the download, the YouTube dialog closes and the backing track window shows
  🎧 «Canto de prueba – Él vive 🙌» with "This recording probably has singing. Choose “No — remove the voice” if you
  want only the music."
- 3: "🎵 Backing track ready."; the song's track plays (stereo file, so **No — remove the voice** is also available).
- The music is also in Media → Audio.

### TC-SONG-24 · Music downloaded for one song never lands in another song's backing track  `P1`
**Pre:** `pnpm e2e:launch` (dev build: the YouTube fakes, see 07-media). Two songs without a backing track (A and B).
**Steps**
1. Song A → **＋ Add backing track…** → **▶️ From a YouTube link** → `https://youtu.be/slowSong000` → **Download**.
2. Close the YouTube dialog and A's backing track window (the download carries on). Open song B → **＋ Add backing
   track…** and leave that window open until the download ends.
3. Close B's window. Start the same download from song A again, close only the YouTube dialog, and keep A's backing
   track window open until it ends.
**Expected**
- 2: B's window stays at the file choice: it never shows A's music. The toast "Added: “Canto de prueba – Él vive 🙌”"
  offers **🎵 Use as a song's backing track…**. B still has no `track`.
- 3: A's window takes the music on by itself (🎧 «Canto de prueba – Él vive 🙌» with the singing question), and the
  toast offers no **Use as a song's backing track…**.
- Opening B's **▶️ From a YouTube link** while A's download runs shows that download's progress; when it ends, B's
  YouTube dialog stays open with an empty field and B's window doesn't take the music.

### TC-SONG-23 · "Use as a song's backing track…" from the Media page  `P2`
**Pre:** an audio item downloaded from YouTube (TC-MED-15).
**Steps**
1. Click **🎵 Use as a song's backing track…** on the toast (or on the selected 🎧 card's panel).
2. Search `grace` and choose **Amazing Grace**.
**Expected**
- 1: "Which song is this music for?" with a search and every song (a 🎵 badge on those that already have a track).
- 2: Songs opens on Amazing Grace, on its **🎵 Backing track** tab (whatever tab was open before), with its backing
  track window already holding that music. Closing it and coming
  back to the song later doesn't open it again.

### TC-SONG-25 · Music that arrives while the backing track window is busy waits in the list  `P2`
**Pre:** `pnpm e2e:launch` (dev build: the YouTube fakes, see 07-media). A song without a backing track, and a long
stereo audio file to choose (a few minutes, so removing the voice takes a while).
**Steps**
1. The song → **＋ Add backing track…** → **▶️ From a YouTube link** → `https://youtu.be/slowSong000` → **Download**,
   then close only the YouTube dialog (the download carries on).
2. **📂 Choose a file…** → the long file → **No — remove the voice**, so the window is working when the download ends.
3. Let it end (or press Cancel on the work, then pick another file from the list).
**Expected**
- When the download ends during step 2: toast "“Canto de prueba – Él vive 🙌” was downloaded. When you're ready,
  choose it under “— or from the media library —”." The work in progress keeps its own file.
- 3: the window never swaps to the downloaded music by itself afterwards (also not when another YouTube download or
  Settings → **🔄 Update tools** runs later); the music is in the "— or from the media library —" list.

### TC-SONG-26 · "Remove the voice" on a live recording  `P2` (manual)
**Pre:** a live worship recording in stereo (a congregation singing, a lot of reverb), downloaded as music only.
**Steps**
1. The song → **＋ Add backing track…** → choose it → **No — remove the voice** → **More** → **▶ Listen to a
   20-second sample**, switching **Original ⇄ Without voice** while the lead voice sings.
**Expected**
- "Without voice" makes the lead voice clearly quieter (roughly half as loud), not just slightly different; the
  instruments, the reverb and the stereo width stay. (Fully gone is not expected on a live recording: the part of the
  voice in the reverb and the congregation stay.) Normal takes out less, Less less still.
- **Maximum** takes out a little more of the voice than More (on such a recording, a bit quieter again); the bass and
  kick drum stay as loud as in the original, while some reverb and centered instruments (snare, keys) get quieter.

### TC-SONG-27 · Move a song's chords and key up or down (▲ ▼)  `P1`
**Pre:** a new song "E2E Transpose" with Key `G`, English lyrics `[G]Amazing [D/F#]grace [Chorus] [x2]` and Spanish
lyrics `[Sol]Sublime [Re/Fa#]gracia`; a second new song with plain lyrics (no `[…]` chords) and an empty Key.
**Steps**
1. "E2E Transpose" → **🎤 Lyrics** tab → click **▲** next to Key (above the sections) twice.
2. Click **▼** twice.
3. Click **▲** once.
4. Open the second song and hover ▲.
**Expected**
- Step 1: Key `A`; English `[A]Amazing [E/G#]grace [Chorus] [x2]`; Spanish `[La]Sublime [Mi/Sol#]gracia`; toast
  "Chords moved: the song is now in A". `[Chorus]` and `[x2]` are not touched; the projector still shows no brackets.
- Step 2: exactly what was typed at the start (Key `G`, `[G]…[D/F#]…`, `[Sol]…[Re/Fa#]…`).
- Step 3: written with flats, as A♭ is: Key `Ab`, `[Ab]Amazing [Eb/G]grace`, `[Lab]Sublime [Mib/Sol]gracia`; toast
  "…now in Ab".
- Step 4: ▲ and ▼ are greyed out; the hint says to add chords like [G] or a key.
- Chords outside the key keep their spelling both ways: Key `C`, lyrics `[C]a [Bb]b [Eb]c` → ▲ → `[Db]a [B]b [E]c`
  → ▼ → exactly `[C]a [Bb]b [Eb]c` again (never `A#` / `D#`). In a minor key the raised 7th is a sharp: Key `Cm`,
  `[B]` → ▲▲ → `[C#]` in D minor.

### TC-SONG-28 · Change the key of a backing track  `P1`
**Pre:** the "Track Test" song of TC-SONG-12 with its Key set to `G` and `[G]Amazing [C]grace` in its English lyrics;
`queueOpenFiles(['<repo>/tests/fixtures/sample-stereo.mp3'])`.
**Steps**
1. **Replace…** (or **＋ Add backing track…**) → **📂 Choose a file…**.
2. Click **▼** twice next to **🎼 Key**.
3. **▶ Listen to a 20-second sample**, switch **Original ⇄ New key**, **⏹ Stop**.
4. Click **▲** until it greys out, then **Back to the recording's key**, then **▼** twice again.
5. Tick **Also move the song's chords and key (G → F)** → **✓ Yes — use it in the new key**.
**Expected**
- Step 1: under the file name, "✂ Start and end" (TC-SONG-30), then "🎼 Key ▼ The recording's own key ▲" and the note "Higher or lower to suit your
  singers…"; the question buttons are unchanged ("✓ Yes — use it as is").
- Step 2: "2 semitones lower", a **Back to the recording's key** button, the sample button, the (unticked) checkbox
  "Also move the song's chords and key (G → F)", and the first button now reads "✓ Yes — use it in the new key".
- Step 3: "New key" is clearly lower than "Original" at the same speed (the beat lines up when switching).
- Step 4: ▲ stops at "6 semitones higher"; from "4 semitones higher" on, an orange note says it may start to sound
  artificial.
- Step 5: progress "Changing the key… N%", then "Preparing the track… N%"; toasts "🎵 Backing track ready." and
  "Chords moved: the song is now in F"; the Key field is `F` and the lyrics `[F]Amazing [Bb]grace`. The card shows a
  "key −2" pill. The song's `track` has `semitones: -2`; decoding the new file gives the same length as the original
  (12 s within 0.05 s). `main.log` has `backing track saved track-test …` and no error.
- A song without chords or a key has no checkbox.
- **Replace…** with the same file again: the window starts at "2 semitones lower" (the track's key) and the cut it had;
  **✓ Yes — use it in the new key** without changing the key keeps the chords in F (no checkbox: they already
  follow), and keeps the recorded timing (TC-SONG-17) when the cut is unchanged — the card still shows "⏱ timing".
  Moving one more semitone offers "Also move the song's chords and key (F → E)": one step, not three. Another file,
  or a changed cut, starts at the file's own key and drops the timing (it would not fit).

### TC-SONG-29 · Change the key and remove the voice together  `P2`
**Pre:** as TC-SONG-28, a stereo recording with singing (e.g. a downloaded song) queued.
**Steps**
1. **Replace…** → **📂 Choose a file…** → **▲** once → **No — remove the voice**.
2. **▶ Listen to a 20-second sample**, switch both ways, **⏹ Stop**, **← Back**, **No — remove the voice** again.
3. **✓ Save the track**.
**Expected**
- Step 1: the Key row ("1 semitone higher") stays above the voice settings; there is no second sample button in it.
- Step 2: the switch reads **Original ⇄ Without voice, new key**; the sample stops when going back.
- Step 3: progress "Removing the voice… N%", "Changing the key… N%", "Preparing the track… N%"; the card shows "voice
  removed" and "key +1"; the song's `track` has `vocalsRemoved: true`, the preset and `semitones: 1`.

### TC-SONG-30 · Cut a talk or an advertisement off the start and end of a backing track  `P1`
**Pre:** the "Track Test" song of TC-SONG-12; `queueOpenFiles(['<repo>/tests/fixtures/sample-stereo.mp3'])` (12 s).
**Steps**
1. **Replace…** (or **＋ Add backing track…**) → **📂 Choose a file…** → **Cut off the beginning or end…**.
2. Drag the left edge of the picture to about a fifth of the way, then press → and Shift+→ on it.
3. Type `0:10` in **Ends at** + Enter; then `abc` + Enter; then `0:04` + Enter; then `0:10` + Enter again.
4. Click the middle of the picture; while it plays, click **⇤ Start here**, then **⏹ Stop**.
5. **▶ Hear the start**, **▶ Hear the end**, then tick **Fade out at the end (3 seconds)**.
6. **✓ Yes — use it as is**.
7. **Replace…** → **📂 Choose a file…** with the same file queued again; **Change…**.
**Expected**
- Step 1: under "✂ Start and end", a picture of the recording with a white edge at each end; "Starts at 0:00.0",
  "Ends at 0:12.0", "The track will be 0:12.0 long (the recording is 0:12.0)".
- Step 2: the part before the edge is dimmed; the edge has the keyboard focus; → moves it 0.1 s, Shift+→ 1 s.
- Step 3: the end edge moves to 0:10.0; `abc` gives the toast "Write a time like 1:05.5 (minutes:seconds)." and
  the field goes back to 0:10.0; `0:04` stops 5 s after the start (a track keeps at least 5 s). Typing `0:0` and
  pressing `Esc` puts the field back and leaves the window open.
- Step 4: it plays from the clicked point with a red playhead moving; **⏹ Stop**, **⇤ Start here** and **End here ⇥**
  show while it plays; Start here moves the start edge to the playhead. Nothing plays once it is stopped — also when
  **⏹ Stop** (or **✓ Yes — use it as is**) is pressed right after the click, before the sound arrived. If a sample
  failed (an error toast), clicking the picture again reads the file and comes back to the editor (never stuck on
  "Reading the file…").
- Step 5: the start plays from the start edge, the end stops at the end edge (with the fade once ticked); the
  picture shows the music fading out before the end edge; **Keep the whole recording** is shown.
- Step 6: toast "🎵 Backing track ready."; the card shows a "✂ trimmed" pill whose tooltip reads "Made from 0:0x.x
  to 0:10.0 of the file"; the song's `track.trim` is `{ start, end: 10, fadeOut: true }`; decoding the new file gives
  `end − start` seconds (within 0.05 s), its last 0.1 s is almost silent, and it lines up with the original at
  `start` (no drift). `main.log` has `backing track saved …` and no error.
- Step 7: before decoding anything, the window says "Starts at 0:0x.x, ends at 0:10.0 and fades out" with
  **Change…** and **Keep the whole recording**; Change… opens the editor at the same edges with the fade ticked. A
  different file starts uncut.
- A key change (TC-SONG-28) and "Remove the voice" (TC-SONG-15) on a cut recording work on the part kept: their
  20-second sample comes from inside it, and the card shows both pills.
- In Spanish (Español): "✂ Inicio y final", **Recortar el inicio o el final…**; each label stays next to its time
  field and button when the row wraps.

### TC-SONG-31 · The song editor: tabs, sections, details  `P1`
**Pre:** fresh; Songs → **A Mighty Fortress Is Our God**
**Steps**
1. Look at the page; then **＋ Chorus** (under the sections), change its type to **Bridge**, type `Puente final` as its
   name and change the type to **Tag**.
2. Delete that empty section (🗑); then 🗑 on **Verse 2** and cancel the question.
3. **ℹ Details**: type `hymn, himno, reformation` in Tags (key by key). Open another song, then come back.
4. With a backing track (TC-SONG-12): **▾** next to **● Show now** → menu; `Esc`; **▾** → **🎵 Show with track**.
**Expected**
- 1: the titles, then **● Show now**, **＋ Add to plan**, **⬆ Export**, "✓ Changes save as you type", **🗑️ Delete**;
  tabs **🎤 Lyrics** (open), **ℹ Details**, **🎵 Backing track**; the **Song order** bar; the sections, each with a
  colored left edge, Key ▼▲ and "💡 Chords in [brackets] ⓘ" above them; the preview with **Lines on each slide** and
  "n · Verse 1" labels. Author, copyright and CCLI are not on this tab. The new section is named "Chorus", then
  "Bridge" with its type (a name the app gave follows the type), and keeps "Puente final" after that.
- 2: an empty section goes without a question; one with words asks "Delete “Verse 2” and its words?…" and stays when
  cancelled. Deleting a section also takes it out of the song order.
- 3: the field keeps the commas while typing; the song's `tags` are `["hymn","himno","reformation"]`; the note says
  the author and copyright show on the song's first slide. The other song opens on **Details** too (the tab is
  remembered while moving between songs).
- 4: the menu has **● Show the lyrics only** and **🎵 Show with track**; `Esc` closes it and does **not** clear the
  screen; the second choice plays the song with its track (`live.video.track` true). A click elsewhere closes the menu.
- With data opened read-only (TC-BAK-08) the note reads "⚠ Read-only: changes are not saved".
- Names never repeat: with Verse 1–3 and a Chorus, change Verse 2's type to Chorus ("Chorus 2") and back (it is
  "Verse 2" again, not a second "Verse 3"); delete Verse 2 and press **＋ Verse**: the new one is "Verse 2".
- On "Track Test" with recorded timing (TC-SONG-17): changing a section's type, moving a section, a song-order change or
  another **Lines on each slide** shows at once "This change means the backing track's recorded timing no longer
  fits…" (fixing a word does not). Dropping text dragged from a lyrics box onto a chip changes nothing; dropping a
  chip back on itself saves nothing (an "as written" song stays as written, no ↺).
- **Lines on each slide**: **Other…** offers 1 and 7–12; a song saved with 9 shows 9 there.
- Keyboard: ← → on a focused tab switch tabs; with the ▾ menu open the focus is in it, ↓ ↑ move, Space / Enter
  choose, Tab away closes it — none of these move the live screen.
- **＋ New song** and an import open on **🎤 Lyrics** even if another tab was open; the Live page's song button too.
- In Spanish: tabs **Letra / Detalles / Pista de acompañamiento**, **Orden del canto**, **↺ Como está escrito**,
  **Líneas por diapositiva**.
