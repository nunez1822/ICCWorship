# 0009 · Songs from a YouTube link: free tools fetched on first use

**Status:** Accepted (2026-11)

## Context
Many small churches have no musicians: the congregation sings with recorded music. Volunteers find the song on
YouTube and download either the video (when it already shows the lyrics) or only the music (to sing with their own
lyric slides, or as a song's backing track). They did this with outside websites full of ads and fake download
buttons, then copied the file into ICCWorship.

What the leaders do: ProPresenter's support tells churches to keep a local copy of a YouTube video and to ask the
uploader for the file and for permission to show it; EasyWorship plays YouTube through its web tab and FreeShow embeds
it, both streaming during the service (no internet, no song; ads; videos whose creator disabled embedding don't
play). None of them ship a downloader. Licensed sources exist (CCLI SongSelect lyric videos, WorshipHouse Media,
MultiTracks) and are the right answer when a church can pay for them.

YouTube's terms forbid downloading without the rights holder's permission (or a download button YouTube provides).
That is the church's responsibility, like the lyrics it types in. The tool that downloads, yt-dlp, is open-source
and lawful to distribute; it now also needs a JavaScript runtime (Deno) for YouTube, and ffmpeg to repair and join
YouTube's audio and video streams.

## Decision
- **Media → "From YouTube"** and **Songs → backing track → "From a YouTube link"**: paste a link, choose **Video**
  (the lyrics are on it) or **Music only**. The file goes into the media library like any other (ADR 0004: always a
  library copy, even with "copy media into the library" off, because the downloaded file has no other home); music
  can go straight on to a song's backing track. Sunday stays offline: internet is only needed while downloading.
- The dialog says to download only songs the church has permission to use, and to do it before the service.
- **The tools are not shipped.** The first download fetches yt-dlp, Deno and ffmpeg (about 190 MB, about 340 MB
  unpacked) into a tools folder outside the data and outside backups: `%LOCALAPPDATA%\ICCWorship\tools` (installed),
  `ICCWorship Data\.app\tools` (portable). One click, with the size said up front; "Remove tools" in Settings frees
  the space, and uninstalling the app removes the installed app's tools folder (`resources/installer.nsh`; an update
  keeps it).
- **Pinned and checked** (`src/shared/ytHelpers.ts`): each tool's release URL on GitHub, its size and SHA-256 are
  written in the app. Downloads go to GitHub hosts only, over HTTPS, every redirect checked, stopped at the expected
  size, resumed after a dropped connection, and never put in place unless the hash matches. Installed files are
  hashed again before their first use in each session.
- **yt-dlp stays current on its own.** YouTube changes break yt-dlp every few weeks and fixes ship within days, so a
  pin from the last app release is soon stale. At most once a day, a download first asks GitHub for yt-dlp's latest
  release; when a download fails in a way that means "outdated", it updates and tries once more. Such an update
  **trusts the yt-dlp project's GitHub releases**: the asset must be `yt-dlp.exe` from
  `github.com/yt-dlp/yt-dlp/releases/download/`, its SHA-256 must match both the release's `SHA2-256SUMS` and
  GitHub's own digest, and it is never older than the pinned one. Deno and ffmpeg only change with app releases.
- **Run locked down** (`src/main/ytDownload.ts`): a fixed argument list built in one tested function, the link
  parsed and rebuilt as `https://www.youtube.com/watch?v=<id>` after `--` (nothing the page sends becomes an option);
  no config files, no plugins, no cookies, no self-update; an environment built from scratch (system folders,
  temp and profile folders inside the tools folder); below-normal priority; one download at a time; killed with its
  whole process tree on Cancel, on quit and at Windows sign-out. Downloads work in a folder under the tools folder,
  not in Documents (OneDrive would sync the partial files; Controlled Folder Access blocks unknown programs there),
  and main moves the result into the library and saves the item itself, so a reloaded operator window never loses
  it.
- **Video** is up to 1080p, H.264 + AAC stereo in MP4 (plays smoothly on old church laptops); **music** is the stereo
  AAC (m4a) or Opus track as YouTube has it, repaired by ffmpeg, not re-encoded. Stereo matters: the backing track
  maker removes voices from the left/right difference.
- **Never during a service by accident**: like updates (ADR 0003), a download asks first when a service is running.
  Unlike updates it is started by a person, so it asks rather than refuses.
- **Logs** keep the mode, sizes, tool versions and error codes, never the link, video id, title or yt-dlp's output.

## Consequences
- The church is responsible for having permission; the app says so where the download starts, and the README and
  this record say what the leaders recommend.
- Some downloads fail for reasons outside the app: YouTube's "confirm you're not a bot" check (the app has no
  YouTube sign-in: try later or on another connection), private or region-blocked videos, live streams. Each has a
  plain message.
- About 340 MB of tools on disk once used. Antivirus or Smart App Control may block a downloaded tool; the message
  says so and offers to fetch it again.
- A yt-dlp update reaches every church within a day of its release, without an app release. If an update is ever
  bad, the next one (or an app release with a newer pin) replaces it.
- A tool whose release asset is replaced upstream fails its hash check until an app release pins the new one.

## Alternatives considered
- **Stream or embed YouTube during the service** (EasyWorship, FreeShow): breaks offline-first, shows ads, and many
  music videos disallow embedding.
- **Use a yt-dlp the church installs itself** (like the mpv player): no programs downloaded by the app, but a
  volunteer would have to install and update yt-dlp, Deno and ffmpeg by hand.
- **Ship the tools in the installer**: +340 MB for every church, ffmpeg's GPL builds inside our MIT installer, and a
  yt-dlp that is stale within weeks.
- **No YouTube at all** (only links to files, and licensed sources): what the leaders do, but it leaves volunteers on
  ad-ridden download sites, which is worse for the PC and no better for permission.
