Unicode true
!include "MUI2.nsh"
Name "Flaschengeist"
OutFile "bin/Flaschengeist_${VERSION}_Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Flaschengeist"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_ICON "symbol.ico"
!define MUI_UNICON "symbol.ico"
!define MUI_FINISHPAGE_TITLE "Fertig"
!define MUI_FINISHPAGE_TEXT "Flaschengeist läuft jetzt und startet mit Windows.$\r$\n$\r$\nMinimiere ein Fenster, um es auszuprobieren. Die Einstellungen findest du über das Symbol neben der Uhr."
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "German"
!define UN "Software\Microsoft\Windows\CurrentVersion\Uninstall\Flaschengeist"

; Bittet ein laufendes Flaschengeist, sich sauber zu beenden und alle Fenster zurückzustellen.
!macro BEENDEN
  FindWindow $0 "FlaschengeistZentrale"
  StrCmp $0 0 +3
  SendMessage $0 ${WM_CLOSE} 0 0 /TIMEOUT=3000
  Sleep 1500
!macroend

Section
  !insertmacro BEENDEN
  SetOutPath "$INSTDIR"
  File "bin\flaschengeist.exe"
  WriteUninstaller "$INSTDIR\Entfernen.exe"
  CreateShortcut "$SMPROGRAMS\Flaschengeist.lnk" "$INSTDIR\flaschengeist.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Flaschengeist" '"$INSTDIR\flaschengeist.exe"'
  WriteRegStr HKCU "${UN}" "DisplayName" "Flaschengeist"
  WriteRegStr HKCU "${UN}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UN}" "DisplayIcon" "$INSTDIR\flaschengeist.exe"
  WriteRegStr HKCU "${UN}" "UninstallString" '"$INSTDIR\Entfernen.exe"'
  WriteRegDWORD HKCU "${UN}" "NoModify" 1
  WriteRegDWORD HKCU "${UN}" "NoRepair" 1
  Exec '"$INSTDIR\flaschengeist.exe"'
SectionEnd

Section "Uninstall"
  !insertmacro BEENDEN
  Delete "$INSTDIR\flaschengeist.exe"
  Delete "$INSTDIR\Entfernen.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Flaschengeist.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Flaschengeist"
  DeleteRegKey HKCU "${UN}"
  DeleteRegKey HKCU "Software\Flaschengeist"
SectionEnd
