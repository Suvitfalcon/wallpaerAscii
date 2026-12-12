; Runs when the user uninstalls ASCII LIVE: put the original Windows wallpaper back.
; Only the wallpaper setting is touched. Nothing else on the system is changed.
!macro customUnInstall
  IfFileExists "$INSTDIR\resources\native\ascii-live-wallpaper-host.exe" 0 +3
    nsExec::Exec '"$INSTDIR\resources\native\ascii-live-wallpaper-host.exe" --restore "$APPDATA\ASCII LIVE\original-wallpaper.txt"'
    Pop $0
!macroend
