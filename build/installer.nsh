; "Abrir no Lume" in Explorer's context menu, for the current user only
; (the installer is per user). On Windows 11 it shows under
; "Mostrar mais opções". Included by electron-builder (nsis.include).

!define LUME_FOLDER_KEY "Software\Classes\Directory\shell\Lume"
!define LUME_BACKGROUND_KEY "Software\Classes\Directory\Background\shell\Lume"

!macro customInstall
  ; Right-click on a folder: %1 is the folder.
  WriteRegStr HKCU "${LUME_FOLDER_KEY}" "" "Abrir no Lume"
  WriteRegStr HKCU "${LUME_FOLDER_KEY}" "Icon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr HKCU "${LUME_FOLDER_KEY}\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  ; Right-click on the empty space inside a folder: %V is that folder.
  WriteRegStr HKCU "${LUME_BACKGROUND_KEY}" "" "Abrir no Lume"
  WriteRegStr HKCU "${LUME_BACKGROUND_KEY}" "Icon" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}",0'
  WriteRegStr HKCU "${LUME_BACKGROUND_KEY}\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%V"'
  ; Tells Explorer the associations changed (SHCNE_ASSOCCHANGED).
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "${LUME_FOLDER_KEY}"
  DeleteRegKey HKCU "${LUME_BACKGROUND_KEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
