; ICCWorship's own steps in the Windows installer (electron-builder.yml → nsis.include).
;
; The YouTube tools (yt-dlp, Deno, ffmpeg; about 340 MB, ADR 0009) are fetched on first use into
; %LOCALAPPDATA%\ICCWorship\tools: outside the install folder and outside the church's data, so nothing else removes
; them. A real uninstall does; an update (which runs the old uninstaller with --updated) keeps them.
; The portable exe keeps them in its own ICCWorship Data folder; the church's data (Documents\ICCWorship) is never touched.

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ; the tools are per Windows account even when the app was installed for all users
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endIf}
    RMDir /r "$LOCALAPPDATA\ICCWorship\tools"
    RMDir "$LOCALAPPDATA\ICCWorship" ; only if nothing else is in it
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endIf}
  ${endIf}
!macroend
