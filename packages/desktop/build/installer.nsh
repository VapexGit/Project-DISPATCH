!define DISPATCH_EXE "$INSTDIR\${APP_EXECUTABLE_FILENAME}"

!macro dispatchMenuEntry KEY ARG
  WriteRegStr HKCU "Software\Classes\${KEY}\shell\Dispatch" "" "Open with Dispatch"
  WriteRegStr HKCU "Software\Classes\${KEY}\shell\Dispatch" "Icon" "${DISPATCH_EXE}"
  WriteRegStr HKCU "Software\Classes\${KEY}\shell\Dispatch\command" "" '"${DISPATCH_EXE}" "${ARG}"'
!macroend

!macro customInstall
  !insertmacro dispatchMenuEntry "*" "%1"
  !insertmacro dispatchMenuEntry "Directory" "%V"
  !insertmacro dispatchMenuEntry "Directory\Background" "%V"
  WriteRegStr HKCU "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "Dispatch"
  WriteRegStr HKCU "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"${DISPATCH_EXE}" "%1"'
  WriteRegStr HKCU "Software\Classes\*\OpenWithList\${APP_EXECUTABLE_FILENAME}" "" ""
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\*\shell\Dispatch"
  DeleteRegKey HKCU "Software\Classes\Directory\shell\Dispatch"
  DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\Dispatch"
  DeleteRegKey HKCU "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  DeleteRegKey HKCU "Software\Classes\*\OpenWithList\${APP_EXECUTABLE_FILENAME}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
