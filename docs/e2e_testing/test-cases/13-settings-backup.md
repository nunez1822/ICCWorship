# 13 · Settings, logo & backup

### TC-SET-01 · Church name everywhere  `P1`
**Steps**
1. Settings → Church name `Iglesia E2E`. Press `L` on the Live page.
**Expected**
- Top-left subtitle and the logo screen (no logo set) show "Iglesia E2E".

### TC-SET-02 · Logo image  `P1`
**Steps**
1. `queueOpenFiles([sample.jpg])` → Logo → **Choose**. Press `L`.
**Expected**
- Projector shows the image centered on black. Settings shows a small picture of the logo and "Logo picture (kept in
  the media library)" — never the internal `media/<id>.jpg` name (with copying off: the file name, `sample.jpg`). ✕
  removes it (back to church name).

### TC-SET-03 · Screens list  `P2`
**Expected**
- Every connected monitor is listed with resolution; the main one marked "main screen". Selecting one moves the projector there
  (only verify visually if launched with `--fullscreen`).

### TC-SET-04 · Bilingual order  `P1`
**Steps**
1. "When showing both languages" → **English on top**; go live on a song with ES + EN.
**Expected**
- English is now the large top text, Spanish the italic secondary.

### TC-SET-05 · Message templates editable  `P2`
**Steps**
1. Add template ES `Prueba {n}` / EN `Test {n}`. Live → number 5 → click it.
**Expected**
- Banner "Prueba 5 / Test 5" (two lines in ES + EN mode).

### TC-SET-06 · A port that can't be used is explained  `P2`
**Steps**
1. Settings → Phone remote & stage display → port field: type `80` → Enter. 2. Type `70000` → leave the field.
**Expected**
- Each time: error toast "Port 80 can't be used. Use a number from 1024 to 65535; the port stays 7272." /
  "No se puede usar el puerto 80…"; the field shows 7272 again and phones stay connected.

### TC-SET-07 · Text settings stop at their limit  `P2`
**Steps**
1. Paste 250 characters into the church name. 2. Paste 600 characters into a message template's English box.
**Expected**
- The church name holds 200 characters and is saved (still there after a reload); the template holds 500.
  Typing past the limit just stops — the field never silently ignores a change.

### TC-BAK-01 · Backup now  `P0`
**Steps**
1. `queueSaveFile('<repo>/.e2e-data/backup.zip')` → **Back up now**.
**Expected**
- Toast "Backup saved (N files, x MB)"; the zip exists and contains `iccworship-backup.json` and `data/songs.json`.
- `iccworship-backup.json` has `"schemaVersion": 2` and `"hasTracks": true` (a manual backup carries the backing tracks).
- `data/settings.json` inside the zip has **no** `remotePin` (a backup on a USB stick doesn't carry the remote's PIN;
  a restore keeps this PC's PIN anyway).
- `main.log` says `backup made: N files, x MB` (or `backup: cancelled (no file chosen)` when the dialog is cancelled).

### TC-BAK-02 · Restore replaces data with the backup  `P0`
**Pre:** TC-BAK-01
**Steps**
1. Delete a song **and** add a new song "Después de la copia". Note the PIN (Settings).
2. **Restore…** → accept confirm → `queueOpenFiles([backup.zip])` must be queued **before** clicking.
**Expected**
- The confirm says the restore **replaces** all data (pasted Bible verses and anything imported after the backup too)
  and that this computer's screen, sound output, remote and PIN settings are kept.
- Operator reloads; the deleted song is back and "Después de la copia" is **gone** (replace, not merge).
- The PIN is unchanged, and a phone on `/remote` before the restore stays connected (the server is not restarted).
  The sound output chosen in Settings → Screens is unchanged too.
  A safety zip "before-restore-…" appears in the backups list ("before-restore-tracks-…" when the backup holds
  backing tracks: then the safety copy holds the current tracks too).
- The projector and stage windows were not reloaded (what was live stays on screen).

### TC-BAK-03 · Automatic backups  `P2`
**Expected**
- Backups list shows "auto-YYYY-MM-DD-HHmm.zip" for today after launch (older "auto-YYYY-MM-DD.zip" files from
  1.0 are still listed and restorable).
- With the app left open, a new one appears about every hour **only if something was saved** since the last one,
  and never while something is live. Old ones are pruned: the newest per day for the last 14 days that have a backup (not calendar days) plus the last 6.
- Pasting, importing or deleting a Bible counts as "something was saved" (it leads to the next hourly backup). Left
  open past midnight with nothing changed, no extra backup is made just because the day changed.
- An `auto-….zip.tmp` older than an hour in `.e2e-data/backups/` (left by a backup that was cut off) is gone after
  the next automatic backup check.

### TC-SET-08 · Export diagnostics  `P1`
**Steps**
1. Settings → About → 📦 Export diagnostics… (queue a save path `.e2e-data/tmp/diag.zip` first; a fresh launch has
   no `.e2e-data/tmp/`, so create it first — `mkdir -p .e2e-data/tmp`). Leave "Include crash dumps" off.
2. Unzip it (Bash: `unzip -l` / `unzip -p`).
**Expected**
- Contains `logs/main.log`, `system.json`, `settings.json`, `data-summary.json`, `README.txt` — no `crash-dumps/`.
- `settings.json` has **no** `remotePin` and no church name; logo/CCLI show only `(set)`.
- `system.json` has `"dataFolder"` showing where the data lives with the user folder written as `%USERPROFILE%`
  (in a test run: the `.e2e-data` path) — not just `<data>` — and `"customDataFolder": true` (false on a normal install).
- No file contains the Windows user name, a song lyric, a person's name or a prayer request (grep for a few you added).
- Help menu (press Alt) has the same Export diagnostics, plus Open logs folder, Report a problem, Keyboard shortcuts.
- Saving into a folder that doesn't exist yet creates it (as Back up now does).

### TC-SET-09 · Update check is off until turned on  `P1`
**Steps**
1. Fresh install: Settings → About → Updates. 2. Click 🔎 Check now (with internet). 3. Disconnect the network, Check now.
**Expected**
- "Check for new versions once a day" is **unticked** by default; nothing contacts the internet until Check now or the box.
- Step 2 shows "You have the latest version" or an "ICCWorship x.y.z is available" button that opens the GitHub releases page.
- Step 3 shows "Could not check (no internet?)" — no error dialog. `main.log` has `update check failed:` with only a
  short code (`timeout`, a network error code, `http-404`…) — never the text of a web page.
- With the daily check on and a newer release out, the **portable** version shows "ICCWorship x.y.z is available"
  with a **Download page** button that opens the GitHub releases page (the installed version downloads it: TC-SET-15).
- In a dev build (`pnpm e2e:launch`) there is no "Download new versions…" box (only the installed app can update itself).

### TC-SET-10 · Graphics acceleration switch  `P2`
**Steps**
1. Settings → About → tick "Turn off graphics acceleration". Quit and relaunch (`--keep`). Show a video and a song.
**Expected**
- The setting is kept; the app starts and shows slides and video normally (the "graphics" line in
  `system.json` of a diagnostics export says features are software/disabled). Untick it afterwards.

### TC-SET-11 · Help buttons that can't open something say so  `P2`
`pnpm build` doesn't create the licences file (only `pnpm build:win` / `build:dir` do), but one of those run earlier
leaves it in `out/`, so a test run may have one.
**Steps**
1. Check whether `out/THIRD_PARTY_NOTICES.md` exists (`ls out/THIRD_PARTY_NOTICES.md`); if it does, rename it away
   (e.g. to `.bak`) for this case.
2. Settings → About → 📜 Open-source licences. 3. Help menu (press Alt) → Open-source licences.
**Expected**
- Each time a red toast: "The open-source licences file is missing from this copy of ICCWorship…" /
  "Falta el archivo de licencias de código abierto…" — never a click that does nothing.
- `main.log` has `open-source notices file missing`. Rename the file back if you moved it.
- (Same rule, not driven in tests because it opens Explorer: 📂 Open logs folder and 📂 Open data folder show
  "Could not open the logs/data folder." if Windows can't open it.)

### TC-SET-12 · Copy system info  `P2`
**Pre:** default
**Steps**
1. Settings → About → 📋 Copy system info.
2. Paste (Ctrl+V) into any text box, e.g. the song search box; clear it afterwards.
**Expected**
- Green toast "Copied — paste it into your report." / "Copiado — péguelo en su reporte." only **after** the copy is done.
- The pasted text starts `app: ICCWorship x.y.z`, has one `key: value` line per item (`packaged: false`,
  `memoryGB: <number>`, `displays: [...]` as JSON, `dataFolder:` without the Windows user name) and **no** `gpu` line.
- (Not driven in tests: if Windows can't copy, a red toast "Could not copy the system info." — never "Copied".)

### TC-BAK-04 · Restoring a backup without a PIN or settings keeps the phones working  `P1`
**Pre:** TC-BAK-01; phone connected to `/remote` (TC-REM-02). Note the PIN and port (Settings).
**Steps**
1. Copy `backup.zip` and, in the copy's `data/settings.json`, delete `"remotePin"` (an old backup from before PINs).
2. **Restore…** → accept confirm → `queueOpenFiles([<the copy>])` queued before clicking.
3. Make a second copy with `data/settings.json` removed entirely; restore it the same way.
**Expected**
- After each restore Settings shows the same 6-digit PIN and port as before (this PC's PIN is kept, never emptied),
  and the phone stays connected without asking for the PIN again.
- After step 3 the church settings (name, languages…) are back to their defaults, so the welcome dialog shows again
  (no sample songs or plans are added), but the screen, remote and PIN settings are still this PC's.

### TC-BAK-05 · Restore follows the backup's language in the menu  `P2`
**Steps**
1. App in English: Back up now. 2. Settings → language Español. 3. Restore the backup from step 1.
**Expected**
- After the operator reloads, the app and the menu bar (press Alt: "View", "Help"…) are in English again.

### TC-BAK-06 · A backup from a newer version is refused  `P1`
**Setup (node):** make three copies of a backup zip: (1) `iccworship-backup.json` → `{"app":"ICCWorship","format":99}`;
(2) `iccworship-backup.json` → `{"app":"ICCWorship","format":1,"schemaVersion":99}`; (3) `data/meta.json` →
`{"seeded":1,"schemaVersion":99}` (what a real newer version writes). **Steps** — Restore… each.
**Expected**
- All three: "That backup was made by a newer ICCWorship. Install the latest version…" — nothing changed, no
  reload, no new `before-restore-…` zip.

### TC-BAK-07 · Damaged backup changes nothing  `P1`
**Setup (node):** a backup zip whose `data/songs.json` is `[{"id":` (truncated). **Steps** — Restore… it.
**Expected**
- "That backup is damaged… Nothing was changed." Songs are as before; no `restore-staging-*` folder is left in `.e2e-data/`.
- Same result for a backup whose only damaged file is a Bible (`data/bibles/<abbr>.json` truncated to `{"verses":`):
  the Bible pasted on this PC still opens and shows its verses afterwards.

### TC-BAK-08 · Data from a newer version opens read-only  `P0`
**Steps**
1. Quit. Set `.e2e-data/data/meta.json` to `{"seeded":1,"schemaVersion":99}`. Launch `--keep`.
2. Show a song (a CCLI usage entry would normally be saved); edit a song title; quit; open `songs.json` and `usage.json`.
**Expected**
- A red bar at the bottom says the data was saved by a newer ICCWorship and changes are **not** saved, with "Open backups folder".
  Nothing sits under it: on Songs scrolled to the end, the last song is above the bar and can be clicked.
- The service runs normally (projector, remote). Trying to delete a presentation or save a pasted Bible verse
  says "Not saved: this data is open read-only (see the red bar at the bottom)" — the bar really is at the bottom — and
  `main.log` has no `unhandled rejection` line for either.
- After quitting, `songs.json`, `usage.json` and `meta.json` are byte-for-byte unchanged; no automatic backup was added.
- Restoring is refused while read-only: see TC-BAK-13.

### TC-BAK-09 · Data from 1.0 is upgraded safely  `P1`
**Steps**
1. Quit. Remove `schemaVersion` from `.e2e-data/data/meta.json` (as 1.0 wrote it). Launch `--keep`.
**Expected**
- A `before-migrate-….zip` appears in the backups folder; `meta.json` now has `"schemaVersion": 2`; everything works as before.
- The log has `data upgraded: 1: …; 2: …` (from 1.1 data — `"schemaVersion": 1` — only `2: …`).

### TC-BAK-10 · Automatic backup when the disk is nearly full  `P2` (manual)
**Steps**
1. Run from a small USB stick or a nearly full drive (less than 300 MB free) with `ICCWORSHIP_DATA` pointing there.
**Expected**
- No automatic backup is written; the log says "automatic backup skipped: the disk is nearly full"; saving songs still works.
- With backing tracks not yet copied beside the backups: none are copied into `backups/tracks/` either (the log says
  "backing tracks not copied beside the backups: the disk is nearly full"); they are copied on a later run once
  there is space.

### TC-BAK-11 · Restore doesn't bring back data from leftover .bak copies  `P1`
**Pre:** a fresh data folder (`pnpm e2e:launch`) where no song has been shown live yet, so there is no `usage.json`.
**Steps**
1. `queueSaveFile('<repo>/.e2e-data/early.zip')` → **Back up now** (the zip has no `data/usage.json`).
2. Show two different songs live (each logs CCLI usage, so `usage.json` and `usage.json.bak` now exist).
3. Restore `early.zip`.
**Expected**
- In `.e2e-data/data/` neither `usage.json` nor `usage.json.bak` exists, and no `.bak` is left for any file the backup
  doesn't have. Reports → CCLI shows no usage.
- Any `*.corrupt-*` copies that were in the folder are still there.

### TC-BAK-12 · A backup without meta.json keeps the church's themes  `P1`
**Pre:** a custom theme "Tema propio" exists (Themes page) and was saved before TC-BAK-01's backup.
**Steps**
1. Copy `backup.zip`; in the copy remove `data/meta.json` and set `data/songs.json` to `[]`.
2. Restore the copy.
**Expected**
- "Tema propio" is still on the Themes page next to the built-in themes; no sample songs or sample plan appear.
- `.e2e-data/data/meta.json` exists with a `seeded` time and `"schemaVersion": 2`.

### TC-BAK-13 · No restore while the data is read-only  `P1`
**Pre:** TC-BAK-08 step 1 (data from a newer version, red bar showing).
**Steps**
1. Settings → Backup → **Restore…** any backup (or one from the backups list).
**Expected**
- Red toast "This data is open read-only because a newer ICCWorship wrote it, so no backup can be restored here…"
  ("Estos datos están abiertos en solo lectura…" in Spanish). No reload, no new `before-restore-…` zip, and every
  file in `.e2e-data/data/` is byte-for-byte unchanged.
- (Not driven in tests: data read-only because it could not be *prepared* — no room for the safety backup, or a
  failed upgrade — answers "Your data is open read-only (see the red bar at the bottom)… restart ICCWorship", not
  the "newer ICCWorship" text.)

### TC-BAK-14 · A backup made while a data file is damaged keeps the good data  `P1`
**Steps**
1. `pnpm e2e:launch`, finish the welcome, quit. Copy `.e2e-data/data/songs.json` to `songs.json.bak`, then
   truncate `songs.json` to `[{"id":` (damaged). Launch `--keep`.
2. Songs page: the songs are there (recovered from the `.bak`). **Back up now** to `.e2e-data/tmp/recovered.zip`.
3. Restore `recovered.zip`.
**Expected**
- `unzip -p recovered.zip data/songs.json` is the full, valid song list (not the damaged file).
- The restore succeeds (no "damaged" message); afterwards the songs are all there, `songs.json` is valid, and a
  `songs.json.corrupt-…` copy of the damaged file is still in `.e2e-data/data/`.

### TC-SET-13 · Choose the sound output and test it  `P1`
**Pre:** projector on
**Steps**
1. Settings → Screens → **🔊 Sound output**: open the list. 2. Pick an output other than "Default (Windows)".
3. **🔊 Test sound**. 4. Turn the projector off, **Test sound** again. 5. Pick **Default (Windows)** again.
**Expected**
- The list shows this PC's sound outputs by name (not only "Default"); Windows' "Default -" / "Communications -"
  aliases are not listed twice.
- Step 2: `window.api.live.get().audioOutput.label` is the chosen name (the projector plays through it).
- Step 3: a short beep plays and the toast "🔊 Sound sent to: <name>". Step 4: "Open the projector first…".
- Step 5: `audioOutput` is gone from the live state.
- Choosing an output that isn't connected (`window.api.settings.set({ audioOutputId: 'x', audioOutputLabel: 'Gone' })`,
  then Test sound): the beep still plays (default speakers) and the toast says “Gone” isn't connected; after
  reloading the operator (`location.reload()`: a direct `settings.set` doesn't update the page's copy) the Settings
  list shows "Gone (not connected)" with a warning under it.
- With a real output chosen, quit and `pnpm e2e:launch --keep`, then start a video at once: it plays through the
  chosen output and `main.log` has no "the chosen sound output is not available" line (the projector looks again when
  its device list isn't ready yet).
- Two outputs with the same name (e.g. two identical USB interfaces): picking the second one saves **its** id
  (`(await window.api.settings.get()).audioOutputId` is the second device's id, not the first's), and the list
  shows the second one as chosen.

### TC-SET-14 · Losing the sound output a second time is told again  `P1` (manual)
**Pre:** a USB sound output chosen in Settings, projector on, a video or backing track playing
**Steps**
1. Unplug the USB output, start the video again. 2. Plug it back in. 3. Unplug it again, start the video again.
**Expected**
- Steps 1 and 3 each show the toast "⚠ The sound output chosen in Settings (“<name>”) isn't connected…" — the
  second loss is never silent. The sound plays through the default speakers both times.

### TC-SET-15 · The installed app downloads an update and installs it only when closed  `P0`
**Pre:** the installed app (not portable), an older release installed while a newer one is published
**Automated:** `pnpm smoke` runs the download part against a local test feed ("update found, downloaded and checked
(SHA-512)…", "update never installs while something is on screen"). **Manual** for a real release:
**Steps**
1. Install an older release (`ICCWorship-Setup-<old>.exe`) while a newer one is published. Settings → About →
   tick "Check for new versions once a day"; leave "Download new versions and install them when ICCWorship closes" ticked.
2. Put a song live; click 🔎 Check now. Press **Esc** (the screen is cleared but the item keeps its place: still a
   service for 2 hours) and Check now again. Quit, relaunch with nothing on screen, Check now again; wait.
3. Put a song live and click **Restart now** on the toast; press Esc and click it again.
4. With an update downloaded again (reinstall the old release, steps 1–2): put a song live and **close the window**
   (or Quit in the "window crashed" question); relaunch. Then, with an update downloaded: put a song live, press
   **Esc**, crash the operator page twice (TC-RES-*) and choose **Quit** in the "window crashed" question; relaunch.
   Once more with nothing on screen at all (nothing live this run).
5. With an update downloaded: untick "Download new versions…", click **Restart now** on a still-visible "is ready"
   toast, then quit with nothing on screen.
6. Untick it while "Downloading… n%" shows; separately, put a song live while it downloads.
**Expected**
- 2: while live, and after Esc, Check now says "ICCWorship x.y.z is available. It downloads later, after the
  service." and nothing downloads. After the relaunch, "Downloading ICCWorship x.y.z… n%", then a toast
  "ICCWorship x.y.z is ready. It installs when you close ICCWorship with nothing on screen." with **Restart now**.
  (Left running after Esc, it downloads at the first automatic check (every 6 h) after the screen has been cleared
  for 2 hours. The 2 hours don't depend on the clock: changing Windows' time doesn't shorten them, and time the
  laptop spent asleep counts — put it to sleep for over 2 hours after Esc, wake it, and the next automatic check
  downloads.)
- 3: while live, "Not while something is on screen (the black screen and the logo count too). Clear the screen with
  Esc first, or close ICCWorship after the service: the update installs then."; the toast's button closes the toast
  when clicked (open Settings → About for **Restart now** again). After Esc (nothing on screen) the app closes,
  installs silently and opens the new version with all data. A double click on **Restart now** starts only one
  installer. Quitting normally with nothing on screen installs it too. If the installer
  can't start, a toast says "The update could not be installed now…" and the app keeps running.
- 4: **nothing installs**, also for any Quit after a crash (screen cleared by Esc, or nothing on screen: the volunteer
  is about to start it again): the old version starts again at once (`main.log`: `update x.y.z not installed at this
  quit`). It installs at a later quit with nothing on screen.
- 5: unticking hides the "is ready" line and its **Restart now** in Settings; **Restart now** on the old toast says
  "Updates are turned off in Settings → About, so this update won't be installed."; nothing installs; the old version
  is still there.
- 6: the download stops (`update download stopped: updates turned off` / `something went live`); with updates still
  on, the next automatic check after the service (or Check now with nothing live) starts it again — the same day, not
  a day later.
- Unticking "Download new versions…" makes Check now show the "is available" button (download page) instead.
- `main.log` has `update check: latest x.y.z (newer)`, `downloading update x.y.z`, `update x.y.z downloaded…` and no
  web page text, URLs, file paths (they hold the Windows user name: `<path>`) or the updater's id (`<id>`) (updater
  errors are logged as short `ERR_UPDATER_…` or `net::ERR_…` codes; a download that can't be differential logs
  `downloading the whole installer`, not an error).

### TC-BAK-15 · A manual backup carries the backing tracks; restoring it brings them back  `P1`
**Pre:** a song with a backing track (TC-SONG-12)
**Steps**
1. **Back up now** to `.e2e-data/backup-tracks.zip`. 2. Songs → the song → **🎵 Backing track** tab → **Remove** the backing track.
3. Restore `backup-tracks.zip`.
**Expected**
- Step 1: the zip has `tracks/<songId>-<digits>.ogg`, stored uncompressed (same size as the file in `.e2e-data/tracks/`).
- Step 3: the song has its backing track again and it plays (▾ next to Show now → Show with track; `videoProgress.current` advances).

### TC-BAK-16 · Automatic backups leave the tracks out but keep one copy beside them  `P1`
**Pre:** a song with a backing track
**Steps**
1. Quit and relaunch with `--keep` (an automatic backup runs at start-up if today has none — delete today's
   `auto-….zip` first). 2. Look in `.e2e-data/backups/`.
3. Remove the song's track (song editor → ⋯ → Remove), restore the newest `auto-….zip`.
**Expected**
- The `auto-….zip` has **no** `tracks/` entries and its manifest says `"hasTracks": false`.
- `.e2e-data/backups/tracks/` holds a copy of the track file (copied once, not again on the next backup).
- Step 3: the restored song points to its track again, and the file is back in `.e2e-data/tracks/` (taken from
  `backups/tracks/`). The log says `backing tracks brought back from backups/tracks: 1`.
- Restoring an automatic backup never deletes tracks that exist now (tracks/ is left as it is).
- The copies never freeze the app: during the hourly backup slides, the phone remote and the projector keep
  responding. A copy that is cut off leaves only a `….ogg.tmp` (never a half `….ogg`) in `backups/tracks/` or `tracks/`.

### TC-BAK-17 · A track a song still uses is never thrown away from backups/tracks  `P1`
**Pre:** TC-BAK-16 (the track has a copy in `.e2e-data/backups/tracks/`)
**Steps**
1. Quit. Move the song's track file out of `.e2e-data/tracks/` (as antivirus or a sync tool might).
2. Relaunch with `--keep` (delete today's `auto-….zip` first so the start-up backup runs).
**Expected**
- The track file is back in `.e2e-data/tracks/`, the song plays its track, and the log says
  `backing tracks brought back from backups/tracks: 1`.
- The copy stays in `.e2e-data/backups/tracks/` (never moved to a `gone-<day>` folder while a song uses it).
- (Manual) On a disk with less than the app's minimum free space left after the copy, the track is **not** brought
  back: the log says `backing tracks not brought back from backups/tracks: the disk is nearly full`, and songs and
  plans can still be saved.

### TC-BAK-18 · Sample songs seeded into an empty data folder never cost the church its tracks  `P0`
**Pre:** a song with a backing track whose file is more than 7 days old (set its modified date back), with a copy in
`.e2e-data/backups/tracks/`
**Steps**
1. Quit. Delete `.e2e-data/data/` (as if it were lost or only partly synced), keep `tracks/` and `backups/`.
2. Relaunch with `--keep`. 3. Quit and relaunch with `--keep` again (delete today's `auto-….zip` first).
**Expected**
- The sample songs appear (a first run); the log says "sample songs added while tracks/ already holds backing
  tracks: they are kept" and `data/meta.json` lists the file under `keepTracks`.
- After **both** launches the track file is still in `.e2e-data/tracks/` (the log has no "removed unused backing
  tracks"), and its copy is still directly in `.e2e-data/backups/tracks/` (not in `gone-…`).
- After restoring the newest backup, the song plays its track again (and `keepTracks` is gone from `meta.json`).

### TC-BAK-19 · Back up now says when it can't save  `P1`
**Pre:** backing tracks in `tracks/`
**Steps**
1. `queueSaveFile` a path on a drive with less free space than **the data alone** (a nearly full USB stick), or a
   folder that can't be written → **Back up now**.
2. A drive with room for the data but not for the tracks (and the media library) → **Back up now**.
**Expected**
- 1: a red toast: "Not enough free space on that drive for the backup. Nothing was saved…" (or "The backup could not
  be saved. Check the drive…" for a write error). No `.zip` and no `.zip.tmp` is left at that path. Never silent.
- 2: the backup is saved with less, and says so: "Backup saved WITHOUT the backing tracks (…): there isn't room for
  them on that drive…" (or the media library / both versions; see TC-BAK-25).

### TC-BAK-20 · A big track library backs up and restores without freezing  `P2` (manual)
**Pre:** 100+ songs with backing tracks (≈ 600 MB in `tracks/`)
**Steps**
1. **Back up now**, then restore that backup. Watch the memory of ICCWorship in Task Manager.
**Expected**
- Both finish; the app's memory doesn't grow by the size of the library (the files are streamed, never all in memory).
  Slides, the phone remote and the projector keep responding.
- A restore when the disk doesn't have room to unpack the backup and keep a safety copy says "There isn't enough
  free disk space to restore this backup safely… Nothing was changed." and changes nothing.
- At most 2 `before-restore-tracks-…` safety zips are kept in the backups list; they don't push out the 5
  data-only `before-restore-…` ones.
- With thousands of slide images in `cache/presentations/` the backup still works (files are opened one at a time).

### TC-BAK-21 · A track library over 4 GB still gets a backup  `P2` (manual)
**Pre:** backing tracks totalling more than 4 GB in `tracks/`
**Steps**
1. **Back up now**. 2. Restore a manual backup that holds tracks.
**Expected**
- Step 1: a blue toast "Backup saved WITHOUT the backing tracks (<n> files, <size> MB): with them it would be over
  4 GB, too much for one backup file. Copy the tracks folder (in the data folder) to the same drive too." The zip's
  manifest says `"hasTracks": false`. (With the media library also too big, it is left out first; see TC-BAK-25.)
- If even the data and presentations alone are over 4 GB: "Even without the backing tracks and the media library, the
  data and presentations are too large for one backup file (over 4 GB). Nothing was saved. Remove presentations you no
  longer use and try again."
- Step 2: the restore works; its safety copy is a data-only `before-restore-…` zip, the backup's tracks are added
  and none of the current tracks are removed.
- If that restore fails while replacing files (hold a data file open in another program so it can't be replaced):
  "your previous data was put back", and the backup's tracks it had added are taken out of `tracks/` again (the log
  says `tracks the failed restore added were taken out again: <n>`); the tracks that were there before all stay.

### TC-BAK-22 · A songs list recovered from an older .bak never costs the church its tracks  `P0`
**Pre:** "Track Test" with a backing track whose file is more than 7 days old (set its modified date back), with a copy
in `.e2e-data/backups/tracks/`; at least one other song
**Steps**
1. Quit. Write `.e2e-data/data/songs.json.bak` as the songs list **without** "Track Test" (an older list), and
   truncate `songs.json` to `[{"id":` (damaged). Launch `--keep`.
2. Edit another song (fix a typo) and save, so `songs.json` is a good file again. Wait for the hourly backup, or
   quit and relaunch with `--keep` after deleting today's `auto-….zip`.
3. Quit and relaunch with `--keep` twice more.
4. Restore the newest backup made **before** step 1.
5. Repeat steps 1–3 with `songs.json` deleted and no `.bak` at all, then one new song added in step 2.
**Expected**
- Step 1: the log says `songs list degraded: every backing track there is now is kept`, and `data/meta.json` lists
  the track file under `keepTracks`.
- After steps 2–3: the track file is still in `.e2e-data/tracks/` (the log never says "removed unused backing
  tracks"), and its copy is still directly in `.e2e-data/backups/tracks/` (not in `gone-…`).
- Step 4: "Track Test" is back and plays its track.
- Step 5: the same, with the log saying `songs list missing: …`; at start the operator sees "⚠ The songs file is
  missing from the data folder (and there was no backup copy beside it), so the list is empty. Restore a backup…"
  (never an empty library with no word).

### TC-BAK-23 · A backup with more than 65,535 files restores every one of them  `P2` (manual)
**Pre:** more than 65,535 files in `data/`, `cache/presentations/` and `tracks/` together (e.g. many imported
presentations)
**Steps**
1. **Back up now**. 2. Restore that backup.
**Expected**
- The restore says it worked, and afterwards the number of files in `cache/presentations/` (and `tracks/`) is the
  same as before: no slide images or tracks are missing. (JSZip writes only the low 16 bits of the file count; the
  restore reads the whole list anyway.)

### TC-BAK-24 · The portable version keeps everything beside its exe  `P1` (packaged)
**Pre:** `pnpm build:win`; a USB stick; for steps 5, 7 and 8 a PC with data in `Documents\ICCWorship`
**Steps**
1. `pnpm build:win`. Copy `dist/ICCWorship-Portable-<version>.exe` into an empty folder (or a USB stick) and run it.
2. Add a song; Settings → About; quit.
3. On a write-protected stick holding that folder (or deny yourself **Write** on the folder in Properties → Security
   → Advanced: the Read-only checkbox on a folder doesn't stop writing), run the exe again.
4. Copy the exe alone to a new folder you can't write to (e.g. a folder under `C:\Program Files` as a standard
   user), with no `ICCWorship Data` beside it, and run it.
5. Copy the exe alone to an empty folder on a PC that already has data in `Documents\ICCWorship` (e.g. from the
   installed app or portable 1.0), and run it.
6. With the installed ICCWorship open, run the portable exe from step 1's folder (the one with `ICCWorship Data`),
   and the other way round.
7. On that PC (data in `Documents\ICCWorship`), run the exe from step 1's folder (it has its own `ICCWorship Data`);
   quit and run it again.
8. Take the same stick to a second PC that also has data in `Documents\ICCWorship`, and run the exe there.
**Expected**
- An `ICCWorship Data` folder appears beside the exe with `data\`, `backups\` and `.app\logs\main.log`; nothing new in
  `Documents\ICCWorship` or `%APPDATA%\ICCWorship`.
- About shows that folder as the data folder, marked "portable".
- 3: the song from step 2 is there; a red bar says the folder is write-protected and nothing is saved; About says
  "portable, read-only…". Nothing is written to the stick. Its profile and logs go to this PC's
  `%APPDATA%\ICCWorship Portable` (logs in `…\logs\main.log`), never the installed app's `%APPDATA%\ICCWorship`: it
  doesn't offer the installed app's "Put it back" item, and quitting it doesn't clear that offer.
- 4: a toast says the portable ICCWorship can't write to its folder and uses `Documents\ICCWorship` this time;
  About says so too ("portable, but the folder beside the exe can't be written…"), and no empty `ICCWorship Data`
  folder is left behind.
- 5: it opens the data in `Documents\ICCWorship` (no sample songs, the same PIN); a toast "This portable ICCWorship is
  using your data in Documents\ICCWorship on this computer (the installed app’s, or where earlier portable versions
  kept it). To carry the data with the exe instead…" says how to move it beside the exe; About says "portable, using Documents\ICCWorship…". Creating `ICCWorship Data` beside the exe makes the
  next start portable. (In a folder it can't write to, as in step 4, it uses Documents with step 4's toast instead:
  it never suggests creating a folder it couldn't.)
- 6: a message "ICCWorship is already running" / "ICCWorship ya está abierto", whose text ends "If you can't see it,
  end ICCWorship in Task Manager (Ctrl+Shift+Esc) or restart the computer."; the second copy doesn't start (no
  second projector window). A portable copy that uses Documents or the installed copy's profile (steps 3–5) instead
  brings the open window to the front and doesn't start either.
- 7: it uses its own `ICCWorship Data`, and a toast says this computer also has data in `Documents\ICCWorship` that
  this copy doesn't show. The second run doesn't say it again.
- 8: the toast shows again on the second PC (it is said once per computer, not once per stick); a second run there
  doesn't repeat it.
- The installed app started from another program's portable exe (which passes on `PORTABLE_EXECUTABLE_DIR`) still
  uses `Documents\ICCWorship`: only ICCWorship's own portable launcher counts.
- `pnpm packaged-check` covers the first expectation automatically ("portable: data, settings and logs are kept
  beside the exe").

### TC-BAK-25 · The media library is in "Back up now" and comes back on another computer  `P0`
**Pre:** default; the copy setting on
**Steps**
1. Add `sample.mp4` and `sample.jpg` to Media (copied into `.e2e-data/media/`); choose `sample.png` as the logo. Put a
   `Thumbs.db` file and a folder `old videos\` with a file in it into `.e2e-data/media/` by hand. **Back up now**.
2. Delete everything in `.e2e-data/media/`. **Restore** that backup.
3. Make the media folder over 4 GB (manual: big videos), **Back up now**.
4. Back up to a stick smaller than the media library.
5. Replace `.e2e-data/media/<id>.jpg` with a different picture of another size (same name), then restore step 1's
   backup.
6. (Optional, hard to provoke by hand) Back up to a drive that fills up while the backup is being written (a quota'd
   network share that reports the whole drive's free space, or copy a big file to the stick at the same time).
**Expected**
- `pnpm smoke` covers 1–2 ("the media library is in the backup and comes back on restore").
- 1: the .zip holds `media/<id>.mp4`, `media/<id>.jpg`, `media/<id>.png` (stored, not recompressed) and its
  `iccworship-backup.json` says `"hasMedia": true`. `Thumbs.db` and `old videos\` are not in it (only the library's
  own `<id>.<ext>` copies are; they don't count toward the room or the 4 GB either).
- 2: the files are back; the video plays, the image shows, the logo shows. A restore never deletes files from
  `media/` that the backup doesn't have.
- Automatic backups (`auto-…zip`) never contain `media/`.
- 3: "Backup saved WITHOUT the media library… over 4 GB… Copy the media folder… to the same drive too." (the tracks
  are still in it). If the tracks are what doesn't fit, the media stays in and the message names the tracks folder;
  only when neither fits are both left out.
- 4 (manual): **Back up now** to a USB stick with less room than the media library but enough for the data →
  "Backup saved WITHOUT the media library…: there isn't room for its pictures and videos on that drive. Copy the
  media folder… to a drive with more room." (never "Nothing was saved", and never "to the same drive"). Too small
  even for the data and tracks → saved without them too; only a stick too small for the data itself fails.
- Restoring a backup on the same PC (media already in `media/`) needs no room for the media again, and doesn't
  touch those files (a video playing meanwhile keeps playing).
- 5: the restore keeps the picture already in `media/` (a restore only ever adds to `media/`, whatever the size of a
  file already there).
- 6: the backup falls back exactly as with no room (step 4's messages), and no `.zip.tmp` is left behind.


### TC-BAK-26 · YouTube tools: shown, updated, removed  `P2`
**Pre:** `pnpm e2e:launch` (dev build: the YouTube fakes, see 07-media).
**Steps**
1. Settings → About → **YouTube tools** before any download.
2. Download any song from YouTube (TC-MED-14), then look again.
3. **🔄 Update tools**.
4. Start `https://youtu.be/slowSong000` and, while it runs, look at the buttons. Cancel it.
4b. Press **🔄 Update tools** and at once (while it runs) Media → **▶️ From YouTube** → any link → **Download**.
5. **🗑️ Remove tools** (confirm).
**Expected**
- 1: "Not downloaded yet." and the licences line (yt-dlp Unlicense, Deno MIT, ffmpeg GPL; not included in ICCWorship).
  The log has no `youtube tools: tidy-up failed` line (there is no tools folder yet, and that is not a problem).
- 2: "Downloaded: 4 MB · yt-dlp 2026.11.23 · Deno 2.9.8 · ffmpeg 9.1".
- 3: toast "The download tool was updated (2099.01.01)."; pressing it again says it is up to date.
- 4: both buttons are disabled while a download runs.
- 4b: "The YouTube tools are being updated or removed (Settings). Try again in a moment." with **↻ Try again** (never
  "Another download is running"). (Hard to catch with the fast fake server: with `--real-youtube` the update takes a few seconds.)
- 5: toast "The YouTube tools were removed."; `.e2e-data/.userdata/tools/` is gone; "Not downloaded yet." again.
- After an app update that pins newer tools (relaunch with `--keep`: the test server makes new files), it says
  "Downloaded: … MB. The rest is downloaded the next time you use “From YouTube”." and **Remove tools** is still
  there.

### TC-BAK-27 · Downloads stay in the library even with copying turned off  `P2`
**Steps**
1. Settings → Backup: untick "Keep a copy of added pictures, videos and sound…". Download a song from YouTube.
**Expected**
- The help under the setting says songs downloaded from YouTube are always kept in the folder.
- The new item's file is `media/<id>.<ext>` in `.e2e-data/media/` (not a link), and **Back up now** includes it.

### TC-BAK-28 · "Remove tools" while a tools file is in use says so  `P2`
**Pre:** the YouTube tools downloaded (TC-BAK-26 step 2).
**Steps**
1. Hold a tools file open from PowerShell:
   `$f = [IO.File]::Open("$PWD\.e2e-data\.userdata\tools\deno\deno.exe", 'Open', 'Read', 'None')`.
2. Settings → About → **🗑️ Remove tools** (confirm).
3. `$f.Close()`, then **🗑️ Remove tools** again.
**Expected**
- 2: toast "The tools couldn't be removed: one of them is still in use… Wait a minute and try again; if it keeps
  happening, restart the computer." Never "The download didn't work… try another link." The log says
  `youtube tools: could not remove`. (The YouTube dialog's **🧰 Download the tools again** shows the same toast and
  keeps its button, without starting a download.)
- 3: "The YouTube tools were removed."

### TC-BAK-29 · "Update tools" with a tool missing says what to do  `P2`
**Pre:** `pnpm e2e:launch --real-youtube` (the fake tools server pins new files at every launch, so with the fakes the
tools would only look out of date), one song downloaded so the real tools are installed. Close the app.
**Steps**
1. Delete `.e2e-data/.userdata/tools/deno/deno.exe` (as antivirus would), then `pnpm e2e:launch --keep --real-youtube`.
2. Settings → About → **🔄 Update tools**.
3. Download any song from YouTube.
**Expected**
- 2: toast "One of the tools is missing or was changed (often by antivirus). It is downloaded again the next time you
  use “From YouTube”." Never "Check the internet and try again." The section now says "Downloaded: … MB. The rest is
  downloaded the next time you use “From YouTube”." The log says `an installed file is missing or changed: deno/deno.exe`.
- 3: "Step 1 of 2" fetches Deno again and the download completes.

### TC-BAK-30 · Uninstalling removes the YouTube tools; an update keeps them  `P2` (manual, installer)
**Pre:** the NSIS installer (`pnpm build:win`) installed on a test PC or VM, and one YouTube download done with it
(the real tools are in `%LOCALAPPDATA%\ICCWorship\tools`, about 340 MB).
**Steps**
1. Install a newer build over it (an update), then open Settings → About → YouTube tools.
2. Uninstall ICCWorship (Settings → Apps, or "Uninstall ICCWorship.exe").
**Expected**
- 1: the tools are still there (same versions, no download needed for the next song).
- 2: `%LOCALAPPDATA%\ICCWorship\tools` is gone (and `%LOCALAPPDATA%\ICCWorship` if nothing else was in it). The church's
  data in `Documents\ICCWorship` is untouched. The same when it was installed "for all users": the tools of the
  Windows account that uninstalls are removed.
