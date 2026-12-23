; What the installer does besides copying the app (bundle.windows.nsis.installerHooks):
; removes the Electron version, and puts "Abrir no Lume" in Explorer's context menu,
; for the current user only. On Windows 11 it shows under "Mostrar mais opções".

!define LUME_FOLDER_KEY "Software\Classes\Directory\shell\Lume"
!define LUME_BACKGROUND_KEY "Software\Classes\Directory\Background\shell\Lume"

; How electron-builder registered Lume 0.1.0 (from the appId: it never changes).
!define ELECTRON_KEY "Software\75f0e7df-30db-5b9a-9eea-c046bd2e7534"
!define ELECTRON_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\75f0e7df-30db-5b9a-9eea-c046bd2e7534"
!define ELECTRON_UNINSTALLER "Uninstall lume.exe"

!macro NSIS_HOOK_PREINSTALL
  ; Its own uninstaller takes the files, shortcuts, menu and registry entries. It never touches
  ; %APPDATA%\lume: settings and presets stay, and this version reads them.
  Push $R0
  ReadRegStr $R0 HKCU "${ELECTRON_KEY}" "InstallLocation"
  ${If} $R0 != ""
    ${If} ${FileExists} "$R0\${ELECTRON_UNINSTALLER}"
      !insertmacro CheckIfAppIsRunning "$R0\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
      DetailPrint "Removendo a versão anterior do Lume..."
      ; "_?=" runs it in place, so ExecWait waits until it ends. It must come last, unquoted.
      ExecWait '"$R0\${ELECTRON_UNINSTALLER}" /currentuser /S _?=$R0'
      ${If} ${FileExists} "$R0\${MAINBINARYNAME}.exe"
        ; Never two versions side by side.
        MessageBox MB_OK|MB_ICONSTOP "Não foi possível remover a versão anterior do Lume. Feche o Lume e tente de novo." /SD IDOK
        Abort
      ${EndIf}
      ; Running in place, it could not delete itself.
      Delete "$R0\${ELECTRON_UNINSTALLER}"
      RMDir "$R0"
    ${EndIf}
    ; Left behind if the folder had been deleted by hand.
    DeleteRegKey HKCU "${ELECTRON_UNINSTALL_KEY}"
    DeleteRegKey HKCU "${ELECTRON_KEY}"
    ; Back, in case this version goes to the same folder.
    SetOutPath $INSTDIR
  ${EndIf}
  Pop $R0
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Right-click on a folder: %1 is the folder.
  WriteRegStr HKCU "${LUME_FOLDER_KEY}" "" "Abrir no Lume"
  WriteRegStr HKCU "${LUME_FOLDER_KEY}" "Icon" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr HKCU "${LUME_FOLDER_KEY}\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%1"'
  ; Right-click on the empty space inside a folder: %V is that folder.
  WriteRegStr HKCU "${LUME_BACKGROUND_KEY}" "" "Abrir no Lume"
  WriteRegStr HKCU "${LUME_BACKGROUND_KEY}" "Icon" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr HKCU "${LUME_BACKGROUND_KEY}\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%V"'
  ; Tells Explorer the associations changed (SHCNE_ASSOCCHANGED).
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "${LUME_FOLDER_KEY}"
  DeleteRegKey HKCU "${LUME_BACKGROUND_KEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
