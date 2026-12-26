; An update or uninstall ends Vitrine at once, together with its taskbar guard.
!macro VITRINE_SHOW_TASKBAR
  FindWindow $0 "Shell_TrayWnd" ""
  ShowWindow $0 ${SW_SHOW}
!macroend
!macro NSIS_HOOK_POSTINSTALL
  !insertmacro VITRINE_SHOW_TASKBAR
!macroend
!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro VITRINE_SHOW_TASKBAR
!macroend
