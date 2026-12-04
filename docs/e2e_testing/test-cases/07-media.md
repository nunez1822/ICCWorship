# 07 · Media: video, images, audio

Fixtures: `sample.mp4` (5 s color bars + tone), `sample.jpg`, `sample.mp3` (4 s tone, mono), `sample.flac` and `sample.opus`
(3 s 440 Hz tone, mono; `ffmpeg -f lavfi -i "sine=frequency=440:duration=3:sample_rate=22050" -ac 1 sample.flac`, and the same at
48000 Hz with `-c:a libopus -b:a 24k sample.opus`).

### TC-MED-01 · Add files to the library  `P0`
**Steps**
1. Media → `queueOpenFiles([mp4, jpg, mp3])` → **Add files**.
**Expected**
- Toast "3 files added". Cards: video with thumbnail and ▶ badge, image thumbnail, audio 🎧. Filters Images/Videos/Audio work.
- While adding: "Copying into the library: <file>". `.e2e-data/media/` now holds three `<id>.<ext>` copies, and
  `db.list('media')` paths are `media/<id>.<ext>` with `source` = the original file.
- Adding the same three files again only says they are already in the library (no new copies).
- With the data open read-only (written by a newer version, red bar showing): **Add files** says once "Not saved: this
  data is open read-only (see the red bar at the bottom)." — no "could not be copied" per file, no "n files added", no cards, nothing in `media/`.
- If saving an added file fails partway for another reason, an error toast says so, the "Working… <file>" pill goes
  away (it never stays on screen), the library shows only the items really saved, and the files added before it are
  announced ("n added"). A broken file whose thumbnail can't be made is simply added without a thumbnail.

### TC-MED-02 · Play an MP4 on the projector  `P0` 📸
**Steps**
1. Double-click the video card. 2. Go to Live.
**Expected**
- Projector shows moving color bars (screenshot twice ~1 s apart: frames differ).
- Live page shows a video panel: Pause button, progress bar advancing, "−0:0x" remaining.
- `window.api.live.get()` → `video.playing === true`, `videoProgress.duration ≈ 5`.

### TC-MED-03 · Video controls  `P0`
**Pre:** TC-MED-02
**Steps**
1. Press `P` (pause), then `P`. 2. Click the start of the progress bar. 3. Volume slider to 0, then back to full
   (it is kept for every later case). 4. Tick **Loop**, wait 7 s.
**Expected**
- Pause/resume works (the Live page's preview pauses too, TC-LIVE-37); seeking jumps to ~0:00; the volume slider
  turns the projector's sound down (it is the volume for everything, TC-LIVE-38); with Loop the video restarts
  instead of stopping.

### TC-MED-04 · Video item auto-next  `P1`
**Steps**
1. Plans → Video / Image → pick sample → ⚙ → "Go to next item when finished" → Save. Put an item after it.
2. Go live on the video and wait 6 s.
**Expected**
- When the video ends, the next item goes live automatically.

### TC-MED-05 · Video as motion background behind lyrics  `P0` 📸
**Steps**
1. Themes → duplicate "Classic Night" → Background **Motion video** → select sample → Dim 40%.
2. Make default. Go live on a song.
**Expected**
- Projector shows lyrics over the moving, darkened video, muted.

### TC-MED-06 · Image item  `P1`
**Steps**
1. Show now on the image.
**Expected**
- Image fills the projector (letterboxed, not stretched).

### TC-MED-07 · Use as background now  `P2`
**Steps**
1. Select the image → **Use as background now** while a song is live.
**Expected**
- Projector background changes immediately; text unchanged.

### TC-MED-08 · Missing file warning  `P1`
**Steps**
1. Copy `sample.jpg` to `.e2e-data/temp.jpg` and add it. Delete that copy on disk. Reopen Media.
2. Settings → Backup → untick "Keep a copy of added pictures, videos and sound…". Copy `sample.jpg` to
   `.e2e-data/temp2.jpg`, add it, then delete `temp2.jpg`. Reopen Media.
**Expected**
- 1: the card still shows and plays (the library has its own copy): deleting the original breaks nothing.
- 2: that card shows "⚠ Missing"; selecting it shows "This file was moved or the USB drive is not connected." No crash.
- Deleting a file inside `.e2e-data/media/` shows "⚠ Missing" for its card the same way.

### TC-MED-09 · Remove from library  `P1`
**Pre:** default; the copy setting on
**Steps**
1. Add `sample.jpg`. Themes → pick it as the **default** theme's background and save; then Media → select it →
   **Use as background now**.
2. Add `sample.mp4`. Remove both cards from the library (confirm).
3. Add a file with the copy setting off (TC-MED-08 step 2), and remove that card.
**Expected**
- Cards disappear, and both copies in `.e2e-data/media/` are deleted, also while that default theme is the live one
  (the live theme doesn't keep a copy). The theme shows the built-in gradient (as the Themes page shows "—"): a theme
  doesn't keep a removed item's file, and the theme itself is saved with that gradient (Themes shows it; previews no
  longer ask for the missing file: no "Failed to load resource" in the console). The picture that was the background on screen (Use as background now) is
  replaced on the projector by the theme's background first, so its copy is deleted too.
- A plan slide or something really on screen still keeps its copy (TC-MED-13).
- 3: the original file on disk still exists (ICCWorship never deletes the church's own files).

### TC-MED-10 · FLAC and Opus audio files play  `P2`
**Steps**
1. Media → `queueOpenFiles([sample.flac, sample.opus])` → **Add files**. 2. Show now on the FLAC card, then on the Opus card.
**Expected**
- Both are accepted as audio (🎧 cards). Each plays on the projector: `window.api.live.get()` → `video.playing === true`
  and `videoProgress.duration ≈ 3`, with no "can't be played" toast.

### TC-MED-11 · Audio item plays with sound  `P0`
**Pre:** projector on
**Steps**
1. Show now on the audio card (`sample.mp3`).
**Expected**
- Audio plays (progress advances on the Live page media bar) with the theme background visible on the projector.
- `window.api.live.get()` → `video.playing === true`; `videoProgress.current` increases between two reads ~1 s apart.

### TC-MED-12 · No room for a copy: the item links to the file instead  `P2` (manual)
**Steps**
1. With `ICCWORSHIP_DATA` on a nearly full drive or stick (under ~300 MB free), add a large video.
**Expected**
- "Not enough free disk space to keep a copy of “<file>”: it links to the original file instead." The card is added
  and plays (from the original file); nothing half-copied stays in `media/`.

### TC-MED-13 · Removing an item keeps the copy a plan slide or the projector still uses  `P1`
**Steps**
1. Add `sample.jpg`. In a plan, add an Announcement item and give one of its slides that picture (with text). Save.
2. Media → remove the `sample.jpg` card (confirm).
3. Add `sample.mp4`, **Show now** on it, and while it plays remove its card (confirm).
**Expected**
- 2: the copy stays in `.e2e-data/media/`; the announcement slide still shows the picture when it goes live.
- 3: the video keeps playing to the end (seeking still works). Its copy stays while it is on screen; it is not
  deleted later by itself (an unused copy stays until a later tidy-up).
- Removing an item while **Back up now** runs doesn't fail the backup (the copy is deleted after it).

## Songs from a YouTube link (TC-MED-14 … 30)

`pnpm e2e:launch` (dev build) runs these without the internet: the tools come from a slow local server
(`scripts/e2e/fakeTools.mjs`, about 4 MB at 1 MB/s) and a stand-in yt-dlp (`scripts/e2e/fake-ytdlp.mjs`) copies
`sample.mp4` / `sample-stereo.mp3`. Its video id picks the scenario: `privateVid0`, `botCheck000`, `outdated000`,
`offline0000`, `liveStream0`, `tooLong0000`, `slowSong000` (about 60 s), `stillOld000` (outdated every time),
`noLength000`, `isLiveOnly0`, `webmOnly000` (see TC-MED-29); any other
11-character id downloads normally. An empty file `.e2e-data/.fake-tools/refuse-update` makes the tools server refuse
the newest yt-dlp (403, like GitHub's rate limit) until it is deleted.
Not available with `--packaged` (a packaged app ignores the test switches).

### TC-MED-14 · Download a video into the library  `P1`
**Pre:** fresh data (`pnpm e2e:launch`, no `--keep`).
**Steps**
1. Media → **▶️ From YouTube**. Paste `https://www.youtube.com/watch?v=aB3_dE-5gH7`.
2. Choose **🎬 Show the video**. Press **Download**.
3. Double-click the new card.
**Expected**
- 1: "✓ YouTube link" under the field. The notes about permission, the internet and the one-time tools download
  (about 190 MB) are shown.
- 2: "Step 1 of 2: getting the tools ready — x of 4 MB" with a moving bar, then "Step 2 of 2:
  downloading…" with «Video de prueba – Cuán grande 🎵» · 0:30, then "Finishing…". The dialog closes, toast
  "Added: “Video de prueba – Cuán grande 🎵”", the card is selected and has a thumbnail.
- `.e2e-data/media/` holds a new `<id>.mp4`; the item's source is `https://www.youtube.com/watch?v=aB3_dE-5gH7`.
- 3: the video plays on the projector.

### TC-MED-15 · Download only the music  `P1`
**Steps**
1. Media → **▶️ From YouTube**, paste `https://youtu.be/mUs1c_0nly0`, choose **🎵 Music only**, **Download**.
**Expected**
- The tip about searching for "instrumental" shows when Music only is chosen.
- The tools are already there: after a short "Getting ready…" (their check, once a session) it says
  "Downloading…" — no "Step 1 of 2" / "Step 2 of 2".
- An 🎧 card is added; the toast has **🎵 Use as a song's backing track…**.

### TC-MED-16 · A link inside other text, or with a playlist  `P2`
**Steps**
1. In the YouTube dialog, paste `Miren este canto: youtu.be/aB3_dE-5gH7?si=abc&list=PL1 🙏`.
2. Paste `https://www.youtube.com/playlist?list=PL123`, then `https://www.youtube.com/@iglesia`, then `https://vimeo.com/1`.
3. Paste `Este es el canto: https://youtu.be/aB3_dE-5gH7.`, then `(https://www.youtube.com/watch?v=aB3_dE-5gH7),`.
**Expected**
- 1: "✓ YouTube link · Only this song is downloaded, not the whole list." Download is enabled once a mode is chosen.
- 2: "This link is a playlist…", "This link is a channel…", "This isn't a YouTube link." Download stays disabled.
- 3: both are accepted ("✓ YouTube link"): the full stop, brackets and comma around a pasted link are not part of it.

### TC-MED-17 · First-time tools download: cancel and resume  `P1`
**Pre:** fresh data.
**Steps**
1. Start a download (any normal id). During "Step 1 of 2", press **Cancel**.
2. Start it again.
**Expected**
- 1: the bar stops; no error message (canceled). `.e2e-data/.userdata/tools/` keeps a `<tool>-<hash>.download` file.
- The dialog's note still says it is the first time ("The first time, ICCWorship downloads some free tools…"), never
  "an update of its free tools", and its size is what is still left to fetch (less than before the cancel).
- Settings → About → YouTube tools says "Downloaded: n MB. The rest is downloaded the next time you use “From
  YouTube”." with **🗑️ Remove tools** right away (not "Not downloaded yet." until a restart).
- 2: "Step 1 of 2" continues from where it stopped (the MB count doesn't start at 0) and the download completes.

### TC-MED-18 · Cancel during the download leaves nothing behind  `P1`
**Steps**
1. Download `https://youtu.be/slowSong000` (music). After a few seconds press **Cancel**, and at once press → on a
   live song (or the phone remote's Next).
**Expected**
- The dialog shows no error; no card is added. The slide changes at once: Cancel never holds up the projector or the
  phone remote while the download's programs are stopped.
- `.e2e-data/.userdata/tools/downloads/` is empty and no `node`/`yt-dlp` process from the download is left in Task Manager.
- With the real tools (`--real-youtube`): no `yt-dlp.exe` / `ffmpeg.exe` is left, and within about 5 s
  `.userdata/tools/tmp/` is empty too (a cancelled yt-dlp leaves the folder it unpacks itself into).

### TC-MED-19 · Close the dialog while it downloads  `P2`
**Steps**
1. Download `https://youtu.be/slowSong000`. Close the dialog with **Close**.
2. Watch the Media page header, then click the **⏳ YouTube nn%** pill.
**Expected**
- The download continues; the pill shows the percentage. Clicking it reopens the dialog with the progress.
- When it finishes: the reopened dialog closes, toast "Added: …" and the card appears.
- Same with `https://youtu.be/offline0000` (fails at once: start it, close, reopen from the pill if you are quick, or
  keep it open): the dialog that follows the download shows the error; with no dialog open, the error is a toast.
  A failure is never silent.

### TC-MED-20 · Video unavailable  `P2`
**Steps**
1. Download `https://youtu.be/privateVid0` (either mode).
**Expected**
- In the dialog: "YouTube says this video isn't available (private, removed or blocked in this country)." No card.

### TC-MED-21 · YouTube's robot check  `P2`
**Steps**
1. Download `https://youtu.be/botCheck000`.
**Expected**
- "YouTube asked to confirm you're not a robot… try again in an hour, or on another connection…" with **↻ Try again**.

### TC-MED-22 · An outdated download tool is updated by itself  `P2`
**Steps**
1. Download `https://youtu.be/outdated000` (video).
**Expected**
- "Checking the download tool is up to date…" appears, then the download completes; no error is shown.
- Settings → About → YouTube tools shows `yt-dlp 2099.01.01` (the test server's "newest" version).

### TC-MED-23 · No internet  `P2`
**Steps**
1. Download `https://youtu.be/offline0000`.
**Expected**
- "No internet connection. Check the Wi-Fi and try again." with **↻ Try again**.

### TC-MED-24 · Live streams and very long videos are refused  `P2`
**Steps**
1. Download `https://youtu.be/liveStream0`, then `https://youtu.be/tooLong0000` (video).
**Expected**
- "It's a live stream or a premiere. Come back when it has finished."
- "It's longer than 60 minutes. ICCWorship downloads songs, not whole services." No card for either.

### TC-MED-25 · The same link again  `P2`
**Steps**
1. After TC-MED-14, open the dialog again with the same link and **Show the video**.
**Expected**
- "This one is already in your library: “…”." with **Show it** (selects the card, closes the dialog) and
  **Download again** (adds a second card). Choosing **Music only** for the same link downloads normally.

### TC-MED-26 · During a service it asks first  `P2`
**Steps**
1. Put a song live. Media → **▶️ From YouTube** → paste a normal link → **Download**.
**Expected**
- A question: "A service may be running… Download now anyway?". Cancel → nothing starts; OK → it downloads.
- It is asked even when the dialog was opened before the song went live (the dialog asks main at that moment).

### TC-MED-27 · Read-only data refuses at once  `P2`
**Pre:** data opened read-only, as in TC-BAK-08 (a `meta.json` from a newer version).
**Steps**
1. Media → **▶️ From YouTube**.
**Expected**
- The dialog doesn't open; the read-only message is shown (nothing can be added).

### TC-MED-28 · Outdated, and the update can't be fetched: the message is about the download  `P2`
**Pre:** fresh data (`pnpm e2e:launch`, no `--keep`: yt-dlp is not updated yet). Create an empty file
`.e2e-data/.fake-tools/refuse-update`.
**Steps**
1. Download `https://youtu.be/stillOld000` (music).
2. Settings → About → **🔄 Update tools**.
3. Delete `refuse-update`. Download `https://youtu.be/stillOld000` again.
**Expected**
- 1: "Checking the download tool is up to date…" appears, then "YouTube changed something and the download tool can't
  follow yet. Try again tomorrow; if it keeps happening, update ICCWorship." Never "The downloaded tools aren't what
  ICCWorship expects…". The log says `yt-dlp update failed: offline` and `download ended: outdated`.
- 2: toast "The tools couldn't be updated. Check the internet and try again."
- 3: the update works this time (Settings shows `yt-dlp 2099.01.01`), the download is tried again and still ends with
  the same "YouTube changed something…" message.

### TC-MED-29 · Unusual videos: no length, live without saying so, only a WebM  `P2`
**Steps**
1. Download `https://youtu.be/noLength000` (music).
2. Download `https://youtu.be/isLiveOnly0` (video).
3. Download `https://youtu.be/webmOnly000` (video).
**Expected**
- 1: it downloads like any other song: card "Canto sin duración". Never "The file is too large."
- 2: "It's a live stream or a premiere. Come back when it has finished." Never "The file is too large." No card.
- 3: it downloads: a video card whose file is `media/<id>.mp4` (never "The download didn't work…" after the whole
  download).

### TC-MED-30 · Cancel while the save waits for a backup; none once the file is being saved  `P2` (manual)
**Pre:** a data folder big enough for **Back up now** to take a minute (or a slow backup target).
**Steps**
1. Start `https://youtu.be/slowSong000` (music). Just before it ends, Settings → Backup → **Back up now**.
2. While the dialog says "Finishing…" (the save waits for the backup), press **⏹ Cancel**.
3. Repeat, and this time let the backup end without pressing anything.
**Expected**
- 2: the download ends at once as canceled (not when the backup ends): the dialog is ready for a new download, no
  card, no "Added" toast, and nothing new in `.e2e-data/media/` after the backup ends either. Another download can
  start right away.
- 3: as the file is moved into the library, **⏹ Cancel** disappears from the dialog (the download is kept now); then
  "Added: …" and the card appears.
