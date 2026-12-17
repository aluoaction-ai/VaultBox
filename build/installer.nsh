!macro customInit
  StrCpy $INSTDIR "D:\VaultBox"
  IfFileExists "D:\*.*" +3 0
    MessageBox MB_OK|MB_ICONSTOP "VaultBox requires a writable D: drive." /SD IDOK
    Abort
!macroend

!macro customUnInit
  StrCmp $INSTDIR "D:\VaultBox" +2 0
    Abort
!macroend

!macro customRemoveFiles
  SetOutPath "$TEMP"
  !include "installed-files.nsh"
  Delete "$INSTDIR\data\login.enc"
  Delete "$INSTDIR\${UNINSTALL_FILENAME}"
  RMDir "$INSTDIR"
!macroend
