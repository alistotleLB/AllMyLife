; AllMyLife's own installer and uninstaller look (electron-builder includes this file in both).
;
; Every page is drawn by AllMyLife itself. Installer: Welcome, Installing (three slides, about 5 seconds
; each, with a gold progress line) and Finish. Uninstaller: Remove (with "Save a backup of my timeline
; first"), Removing and a last page that says where the backup went. The pictures come from
; tools/installer-slides/pages.html and slides.html, drawn by `node tools/installer-slides.cjs` into
; build/slides/ at 100/125/150/200% display scaling, with build/slides/layout.nsh saying where each
; part goes. On each page the Windows controls are hidden (still there, so Enter and Esc work) and
; pictures are shown in their place. The button pictures can be clicked, and a timer steps them
; through their hover and press frames as the pointer moves over them.
; Silent installs and updates (--updated) skip the slides and the backup, and stay fast.
; Installing over LifeLine (the app's old name) removes the LifeLine app first, never its memories.
; If the window is ever too small for the pictures, the standard pages show, in navy (llDress).
;
; The installer and the uninstaller are built separately: in the uninstaller every function needs
; the "un." prefix, so function names here are written ${LLUN}name.

!include "${BUILD_RESOURCES_DIR}\slides\layout.nsh"

!ifdef BUILD_UNINSTALLER
  !define LLUN "un."
!else
  !define LLUN ""
!endif

!macro brandColors
  !define MUI_BGCOLOR "1B1D3A"
  !define MUI_TEXTCOLOR "FFFFFF"
  !define MUI_INSTFILESPAGE_PROGRESSBAR "smooth"
  !define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH "FitControl"
  !define MUI_HEADERIMAGE_BITMAP_STRETCH "FitControl"
!macroend

; These run before electron-builder's own section: the slides play before the files are copied, and
; the backup is saved before anything is removed.
!ifndef BUILD_UNINSTALLER
  Section "-llFromLifeLine"
    Call llRemoveLifeLine
  SectionEnd
  Section "-llSlides"
    Call llRunSlides
  SectionEnd
!else
  Section "un.llBackup"
    Call un.llBackupStep
  SectionEnd
!endif

; Always install for the current user (like 1.0.0), so updates stay in the same place.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; ---- Shared by both ----
Var llS       ; the picture size in use: 100, 125, 150 or 200; "-" = none fits, use the standard pages
Var llOX      ; where the 490 x 350 page sits in the window
Var llOY
Var llHideBtns
Var llFill    ; the gold progress line: left end, middle, right end, and the percentage
Var llCap
Var llCapL
Var llPct
Var llPctText
Var llTX
Var llTY
Var llTW
Var llTH
Var llCapW
Var llRun     ; the checkbox picture on this page
Var llB1      ; up to two buttons with hover frames: control, picture name, frame (0-3 or p)
Var llB2
Var llN1
Var llN2
Var llF1
Var llF2
!ifndef BUILD_UNINSTALLER
  Var llSlides  ; "1" while the slides are on screen
  Var llPic
!else
  Var llBackup        ; "1" when "Save a backup of my timeline first" is ticked
  Var llBackupName
  Var llBackupResult  ; "", saved, nothing, failed
  Var llStatus
!endif

; ---- Choosing the picture size and putting pictures on a page ----

!macro llExtract NAME S
  File "/oname=$PLUGINSDIR\ll_${NAME}.bmp" "${BUILD_RESOURCES_DIR}\slides\${NAME}-${S}.bmp"
!macroend

!macro llExtractButton NAME S
  !insertmacro llExtract ${NAME} ${S}
  !insertmacro llExtract ${NAME}_h1 ${S}
  !insertmacro llExtract ${NAME}_h2 ${S}
  !insertmacro llExtract ${NAME}_h3 ${S}
  !insertmacro llExtract ${NAME}_p ${S}
!macroend

!macro llTryScale S
  ${If} $llS == ""
  ${AndIf} $R2 >= ${LL_welcome_W_${S}}
  ${AndIf} $R3 >= ${LL_welcome_H_${S}}
    StrCpy $llS ${S}
    IntOp $llOX $R2 - ${LL_welcome_W_${S}}
    IntOp $llOX $llOX / 2
    IntOp $llOY $R3 - ${LL_welcome_H_${S}}
    IntOp $llOY $llOY / 2
    !insertmacro llExtract capl ${S}
    !insertmacro llExtract cap ${S}
    !insertmacro llExtractButton cancel ${S}
    !insertmacro llExtractButton finishbtn ${S}
    !ifndef BUILD_UNINSTALLER
      !insertmacro llExtract welcome ${S}
      !insertmacro llExtractButton install ${S}
      !insertmacro llExtract installing ${S}
      !insertmacro llExtract slide1 ${S}
      !insertmacro llExtract slide2 ${S}
      !insertmacro llExtract slide3 ${S}
      !insertmacro llExtract finish ${S}
      !insertmacro llExtract run_on ${S}
      !insertmacro llExtract run_off ${S}
    !else
      !insertmacro llExtract unwelcome ${S}
      !insertmacro llExtractButton remove ${S}
      !insertmacro llExtract bk_on ${S}
      !insertmacro llExtract bk_off ${S}
      !insertmacro llExtract removing ${S}
      !insertmacro llExtract unfinish ${S}
    !endif
  ${EndIf}
!macroend

; A picture that only shows (the page background, a slide). $R0 = page. Gives the control in $R9.
!macro llShowPic NAME PART S STYLE
  IntOp $R5 $llOX + ${LL_${PART}_X_${S}}
  IntOp $R6 $llOY + ${LL_${PART}_Y_${S}}
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i ${STYLE}, i R5, i R6, i ${LL_${PART}_W_${S}}, i ${LL_${PART}_H_${S}}, p R0, p 0, p 0, p 0)p.R9'
  StrCpy $0 $R9
  StrCpy $1 ${NAME}
  Call ${LLUN}llLoad
!macroend

; The page background: behind everything else, and never painting over it.
!macro llBackground NAME S
  !insertmacro llShowPic ${NAME} ${NAME} ${S} 0x5400000E
  System::Call 'user32::SetWindowPos(p R9, p 1, i 0, i 0, i 0, i 0, i 0x13)'
!macroend

; A picture you can click (on the nsDialogs pages: Welcome, Finish, Remove, and the last one).
; PART gives its place, NAME its picture. Gives the control in $R9.
!macro llClickPic NAME PART S FN
  IntOp $R5 $llOX + ${LL_${PART}_X_${S}}
  IntOp $R6 $llOY + ${LL_${PART}_Y_${S}}
  nsDialogs::CreateControl STATIC 0x5000010E 0 $R5 $R6 ${LL_${PART}_W_${S}} ${LL_${PART}_H_${S}} ""
  Pop $R9
  StrCpy $0 $R9
  StrCpy $1 ${NAME}
  Call ${LLUN}llLoad
  GetFunctionAddress $R8 ${FN}
  nsDialogs::OnClick $R9 $R8
!macroend

; A button with hover and press frames, as hover slot N (1 or 2).
!macro llButton N NAME S FN
  !insertmacro llClickPic ${NAME} ${NAME} ${S} ${FN}
  StrCpy $llB${N} $R9
  StrCpy $llN${N} ${NAME}
  StrCpy $llF${N} 0
!macroend

; Live text on a page: VAR gets the control. PART gives its place; PX the text size at 100%.
!macro llText VAR PART S STYLE PX WEIGHT COLOR
  IntOp $R5 $llOX + ${LL_${PART}_X_${S}}
  IntOp $R6 $llOY + ${LL_${PART}_Y_${S}}
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i ${STYLE}, i R5, i R6, i ${LL_${PART}_W_${S}}, i ${LL_${PART}_H_${S}}, p R0, p 0, p 0, p 0)p.R9'
  StrCpy ${VAR} $R9
  !define /redef /math llFontPx ${PX} * ${S}
  !define /redef /math llFontPx ${llFontPx} / 100
  System::Call 'gdi32::CreateFontW(i -${llFontPx}, i 0, i 0, i 0, i ${WEIGHT}, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "Segoe UI Variable Text")p.R8'
  SendMessage ${VAR} 0x0030 $R8 1 ; WM_SETFONT
  SetCtlColors ${VAR} "${COLOR}" "1B1D3A"
!macroend

; The gold progress line and its percentage. TRACK and PCT give their places.
!macro llProgress TRACK PCT S
  StrCpy $llTX ${LL_${TRACK}_X_${S}}
  IntOp $llTX $llTX + $llOX
  StrCpy $llTY ${LL_${TRACK}_Y_${S}}
  IntOp $llTY $llTY + $llOY
  StrCpy $llTW ${LL_${TRACK}_W_${S}}
  StrCpy $llTH ${LL_${TRACK}_H_${S}}
  StrCpy $llCapW ${LL_cap_W_${S}}
  !insertmacro llShowPic capl cap ${S} 0x5000000E
  StrCpy $llCapL $R9
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x50000000, i 0, i 0, i 0, i 0, p R0, p 0, p 0, p 0)p.R9'
  StrCpy $llFill $R9
  SetCtlColors $llFill "" "F9C66A"
  !insertmacro llShowPic cap cap ${S} 0x5000000E
  StrCpy $llCap $R9
  !insertmacro llText $llPct ${PCT} ${S} 0x50000002 14 600 "FFD27A"
  StrCpy $llPctText ""
  StrCpy $0 0
  Call ${LLUN}llSetBar
!macroend

; Runs a page-building macro for the picture size in use.
!macro llForScale MACRO
  ${If} $llS == 200
    !insertmacro ${MACRO} 200
  ${ElseIf} $llS == 150
    !insertmacro ${MACRO} 150
  ${ElseIf} $llS == 125
    !insertmacro ${MACRO} 125
  ${Else}
    !insertmacro ${MACRO} 100
  ${EndIf}
!macroend

; One step of hover slot N: towards the hover look while the pointer is on it, towards normal
; when it leaves, and the pressed look while the mouse button is held on it.
; $4 = the window under the pointer, $5 = mouse button down.
!macro llHoverStep N
  ${If} $llB${N} != ""
    StrCpy $6 $llF${N}
    ${If} $4 == $llB${N}
      ${If} $5 <> 0
        StrCpy $6 p
      ${ElseIf} $6 == p
        StrCpy $6 3
      ${ElseIf} $6 < 3
        IntOp $6 $6 + 1
      ${EndIf}
    ${Else}
      ${If} $6 == p
        StrCpy $6 0
      ${ElseIf} $6 > 0
        IntOp $6 $6 - 1
      ${EndIf}
    ${EndIf}
    ${If} $6 != $llF${N}
      StrCpy $llF${N} $6
      StrCpy $0 $llB${N}
      ${If} $6 == 0
        StrCpy $1 $llN${N}
      ${ElseIf} $6 == p
        StrCpy $1 "$llN${N}_p"
      ${Else}
        StrCpy $1 "$llN${N}_h$6"
      ${EndIf}
      Call ${LLUN}llLoad
    ${EndIf}
  ${EndIf}
!macroend

!macro llPressStep N
  ${If} $0 == $llB${N}
    StrCpy $1 "$llN${N}_p"
    StrCpy $llF${N} p
  ${EndIf}
!macroend

; Functions both need, written once per build (inside a page macro, after LogicLib and nsDialogs load).
!macro llCommon
  ; Finds the picture size that fits this window (it grows with Windows display scaling) and unpacks it.
  Function ${LLUN}llPickScale
    ${If} $llS != ""
      Return
    ${EndIf}
    InitPluginsDir
    System::Call '*(i,i,i,i)p.R1'
    System::Call 'user32::GetClientRect(p $HWNDPARENT, p R1)'
    System::Call '*$R1(i, i, i.R2, i.R3)'
    System::Free $R1
    !insertmacro llTryScale 200
    !insertmacro llTryScale 150
    !insertmacro llTryScale 125
    !insertmacro llTryScale 100
    ${If} $llS == ""
      StrCpy $llS "-"
    ${EndIf}
  FunctionEnd

  ; $0 = picture control, $1 = picture name
  Function ${LLUN}llLoad
    System::Call 'user32::LoadImageW(p 0, w "$PLUGINSDIR\ll_$1.bmp", i 0, i 0, i 0, i 0x10)p.r1'
    SendMessage $0 0x172 0 $1 $2 ; STM_SETIMAGE, gives back the old picture
    ${If} $2 <> 0
      System::Call 'gdi32::DeleteObject(p r2)'
    ${EndIf}
  FunctionEnd

  ; The window itself: navy, a navy title bar, and every standard control hidden but the page.
  Function ${LLUN}llWindow
    SetCtlColors $HWNDPARENT "FFFFFF" "1B1D3A"
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)' ; dark title bar
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0x003A1D1B, i 4)' ; navy title bar (Windows 11)
    StrCpy $R1 0
    ${Do}
      FindWindow $R1 "" "" $HWNDPARENT $R1
      ${If} $R1 = 0
        ${Break}
      ${EndIf}
      System::Call 'user32::GetClassNameW(p R1, w .R2, i 64)'
      ${If} $R2 != "#32770"
        ShowWindow $R1 ${SW_HIDE}
      ${EndIf}
    ${Loop}
  FunctionEnd

  ; $R0 = the page: fill the whole window, navy, with its own controls hidden. No hover buttons yet.
  Function ${LLUN}llPage
    System::Call '*(i,i,i,i)p.R1'
    System::Call 'user32::GetClientRect(p $HWNDPARENT, p R1)'
    System::Call '*$R1(i, i, i.R2, i.R3)'
    System::Free $R1
    System::Call 'user32::SetWindowPos(p R0, p 0, i 0, i 0, i R2, i R3, i 0x14)'
    SetCtlColors $R0 "FFFFFF" "1B1D3A"
    StrCpy $R1 0
    ${Do}
      FindWindow $R1 "" "" $R0 $R1
      ${If} $R1 = 0
        ${Break}
      ${EndIf}
      ShowWindow $R1 ${SW_HIDE}
    ${Loop}
    StrCpy $llB1 ""
    StrCpy $llB2 ""
  FunctionEnd

  ; Every 30 ms on pages with buttons: moves each button one frame towards how it should look.
  Function ${LLUN}llHoverTick
    System::Call '*(i,i)p.r0'
    System::Call 'user32::GetCursorPos(p r0)'
    System::Call '*$0(i.r1, i.r2)'
    System::Free $0
    System::Int64Op $2 << 32
    Pop $2
    System::Int64Op $1 & 0xFFFFFFFF
    Pop $1
    System::Int64Op $2 | $1
    Pop $3
    System::Call 'user32::WindowFromPoint(l r3)p.r4'
    System::Call 'user32::GetAsyncKeyState(i 1)i.r5'
    IntOp $5 $5 & 0x8000
    !insertmacro llHoverStep 1
    !insertmacro llHoverStep 2
  FunctionEnd

  ; $0 = the clicked button: show it pressed for a moment, so the click is felt, then act.
  Function ${LLUN}llPressed
    StrCpy $1 ""
    !insertmacro llPressStep 1
    !insertmacro llPressStep 2
    ${If} $1 != ""
      Call ${LLUN}llLoad
      System::Call 'user32::UpdateWindow(p r0)'
      Sleep 90
    ${EndIf}
  FunctionEnd

  Function ${LLUN}llClickNext
    Pop $0
    Call ${LLUN}llPressed
    SendMessage $HWNDPARENT 0x408 1 0 ; WM_NOTIFY_OUTER_NEXT, as the hidden Next button would
  FunctionEnd

  Function ${LLUN}llClickCancel
    Pop $0
    Call ${LLUN}llPressed
    SendMessage $HWNDPARENT 0x0111 2 0 ; WM_COMMAND IDCANCEL, as the hidden Cancel button would
  FunctionEnd

  ; $0 = how far, in thousandths
  Function ${LLUN}llSetBar
    IntOp $1 $llTW * $0
    IntOp $1 $1 / 1000      ; how much of the track is gold
    IntOp $3 $llTX + $1     ; where the right end goes
    IntOp $4 $1 - $llCapW   ; the plain middle
    ${If} $4 < 0
      StrCpy $4 0
    ${EndIf}
    ${If} $0 >= 1000
      IntOp $3 $3 - $llCapW
      IntOp $4 $4 - $llCapW
    ${EndIf}
    IntOp $5 $llTX + $llCapW
    System::Call 'user32::SetWindowPos(p $llCapL, p 0, i $llTX, i $llTY, i $llCapW, i $llTH, i 0x14)'
    System::Call 'user32::SetWindowPos(p $llFill, p 0, i r5, i $llTY, i r4, i $llTH, i 0x14)'
    System::Call 'user32::SetWindowPos(p $llCap, p 0, i r3, i $llTY, i $llCapW, i $llTH, i 0x14)'
    ${If} $0 <= 0
      ShowWindow $llCapL ${SW_HIDE}
      ShowWindow $llCap ${SW_HIDE}
    ${Else}
      ShowWindow $llCapL ${SW_SHOWNA}
      ShowWindow $llCap ${SW_SHOWNA}
    ${EndIf}
    IntOp $2 $0 / 10
    ${If} $2 != $llPctText
      StrCpy $llPctText $2
      SendMessage $llPct 0x000C 0 "STR:$2%" ; WM_SETTEXT
    ${EndIf}
  FunctionEnd

  ; The fallback: the standard pages, dressed in navy, with dark buttons and idle ones hidden.
  ; $llHideBtns has one character per button (Next, Cancel, Back), "x" hides it.
  Function ${LLUN}llDress
    SetCtlColors $HWNDPARENT "FFFFFF" "1B1D3A"
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0x003A1D1B, i 4)'
    StrCpy $R1 0
    ${Do}
      FindWindow $R1 "" "" $HWNDPARENT $R1
      ${If} $R1 = 0
        ${Break}
      ${EndIf}
      System::Call 'user32::GetClassNameW(p R1, w .R2, i 64)'
      System::Call 'user32::GetDlgCtrlID(p R1)i.R3'
      ${If} $R2 == "Button"
        SetCtlColors $R1 "FFFFFF" "1B1D3A"
        System::Call 'uxtheme::SetWindowTheme(p R1, w "DarkMode_Explorer", p 0)'
        ${If} $R3 >= 1
        ${AndIf} $R3 <= 3
          IntOp $R4 $R3 - 1
          StrCpy $R4 $llHideBtns 1 $R4
          ${If} $R4 == "x"
            ShowWindow $R1 ${SW_HIDE}
          ${Else}
            ShowWindow $R1 ${SW_SHOW}
          ${EndIf}
        ${EndIf}
      ${ElseIf} $R2 == "Static"
        ${If} $R3 = 1028
        ${OrIf} $R3 = 1256
        ${OrIf} $R3 = 1035
        ${OrIf} $R3 = 1036
        ${OrIf} $R3 = 1045
          ShowWindow $R1 ${SW_HIDE}
        ${Else}
          SetCtlColors $R1 "FFFFFF" "1B1D3A"
        ${EndIf}
      ${EndIf}
    ${Loop}
    System::Call 'user32::InvalidateRect(p $HWNDPARENT, p 0, i 1)'
  FunctionEnd
!macroend

!ifndef BUILD_UNINSTALLER
  ; ======== Installer ========

  !macro llWelcomePics S
    !insertmacro llBackground welcome ${S}
    !insertmacro llButton 1 cancel ${S} llClickCancel
    !insertmacro llButton 2 install ${S} llClickNext
  !macroend

  !macro customWelcomePage
    !insertmacro brandColors
    !define MUI_WELCOMEPAGE_TITLE "Welcome to AllMyLife"
    !define MUI_WELCOMEPAGE_TITLE_3LINES
    !define MUI_WELCOMEPAGE_TEXT "Your whole life, on one timeline.$\r$\n$\r$\nWhere you lived, who you loved, what you did and where you went, side by side.$\r$\n$\r$\nYour memories stay on this computer. Nothing is uploaded.$\r$\n$\r$\nClick Install to begin. It takes about 20 seconds."
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW llWelcomeShow
    !insertmacro MUI_PAGE_WELCOME
    !insertmacro llCommon

    Function llWelcomeShow
      GetDlgItem $0 $HWNDPARENT 1
      SendMessage $0 0x000C 0 "STR:Install" ; WM_SETTEXT
      StrCpy $llHideBtns "--x" ; Install and Cancel
      Call llPickScale
      ${If} $llS == "-"
        Call llDress
        Return
      ${EndIf}
      Call llWindow
      StrCpy $R0 $mui.WelcomePage
      Call llPage
      !insertmacro llForScale llWelcomePics
      ${NSD_CreateTimer} llHoverTick 30
    FunctionEnd
  !macroend

  !macro llInstallingPics S
    !insertmacro llBackground installing ${S}
    !insertmacro llShowPic slide1 slide ${S} 0x5000000E
    StrCpy $llPic $R9
    !insertmacro llProgress track pct ${S}
  !macroend

  ; electron-builder inserts this macro just before the install page.
  !macro customPageAfterChangeDir
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW llInstallingShow
    !define MUI_PAGE_HEADER_TEXT "Installing AllMyLife"
    !define MUI_PAGE_HEADER_SUBTEXT "While you wait, here's what your timeline can do."

    Function llInstallingShow
      StrCpy $llSlides ""
      StrCpy $llHideBtns "xxx" ; nothing to click while installing
      Call llPickScale
      ${If} $llS == "-"
        Call llDress
        Return
      ${EndIf}
      Call llWindow
      FindWindow $R0 "#32770" "" $HWNDPARENT
      Call llPage
      !insertmacro llForScale llInstallingPics
      StrCpy $llSlides "1"
    FunctionEnd

    ; $0 = slide number
    Function llShowSlide
      StrCpy $1 "slide$0"
      StrCpy $0 $llPic
      Call llLoad
    FunctionEnd

    ; Coming from LifeLine (the app's name up to 1.15.0): LifeLine's own updater runs this installer
    ; (silently, when LifeLine closes), or someone installs AllMyLife while LifeLine is still there.
    ; The LifeLine app is removed, so it stops offering this update, but never its memories folder:
    ; LifeLine's uninstaller keeps it, and run silently it skips its backup step. That folder is the
    ; backup; AllMyLife copies the timeline from it on its first start (electron/main.cjs).
    ; 62eceba1-… is the id electron-builder gave LifeLine (from com.alichehadefarhat.lifeline).
    Function llRemoveLifeLine
      ReadRegStr $R0 HKCU "Software\62eceba1-e073-502b-9a11-4a0f15ee7dd3" "InstallLocation"
      ${If} $R0 == ""
      ${OrIfNot} ${FileExists} "$R0\Uninstall LifeLine.exe"
        Return
      ${EndIf}
      ; LifeLine has closed itself before its updater runs this; wait for it and its helpers to go
      ; (up to 20 s). Still open after 2 s (installing by hand)? Ask it to close (no /F): it saves
      ; first. If it is still open after that, LifeLine stays: removing it would close it by force.
      StrCpy $R6 "open"
      ${For} $R4 1 80
        nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq LifeLine.exe" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"LifeLine.exe\""`
        Pop $R5
        ${If} $R5 = 1 ; findstr found no LifeLine.exe
          StrCpy $R6 "closed"
          ${Break}
        ${EndIf}
        ${If} $R4 = 8
          nsExec::Exec `"$SYSDIR\cmd.exe" /C taskkill /FI "USERNAME eq %USERNAME%" /IM LifeLine.exe`
          Pop $R5
        ${EndIf}
        Sleep 250
      ${Next}
      ${If} $R6 != "closed"
        Return
      ${EndIf}
      ; _?= keeps the uninstaller in place, so ExecWait waits for it; it can't remove itself then, so
      ; that is done here, but only once it has removed LifeLine (exit code 0, LifeLine.exe gone).
      ClearErrors
      ExecWait '"$R0\Uninstall LifeLine.exe" /currentuser /S _?=$R0' $R1
      ${IfNot} ${Errors}
      ${AndIf} $R1 = 0
      ${AndIfNot} ${FileExists} "$R0\LifeLine.exe"
        Delete "$R0\Uninstall LifeLine.exe"
        RMDir "$R0"
      ${EndIf}
    FunctionEnd

    ; Runs in the install section, before the files are copied: 3 slides x 5 s, the line to 90%.
    Function llRunSlides
      ${If} $llSlides != "1"
        Return
      ${EndIf}
      ${If} ${isUpdated}
        Return
      ${EndIf}
      System::Call 'kernel32::GetTickCount()i.R7'
      StrCpy $R9 1 ; the slide on screen
      ${Do}
        System::Call 'kernel32::GetTickCount()i.R8'
        IntOp $R8 $R8 - $R7 ; ms since the slides started
        ${IfThen} $R8 > 15000 ${|} StrCpy $R8 15000 ${|}
        IntOp $0 $R8 * 9
        IntOp $0 $0 / 150
        Call llSetBar
        IntOp $0 $R8 / 5000
        IntOp $0 $0 + 1
        ${If} $0 > $R9
        ${AndIf} $0 <= 3
          StrCpy $R9 $0
          Call llShowSlide
        ${EndIf}
        ${If} $R8 >= 15000
          ${Break}
        ${EndIf}
        Sleep 40
      ${Loop}
    FunctionEnd
  !macroend

  !macro customInstall
    ${If} $llSlides == "1"
      StrCpy $0 1000
      Call llSetBar
    ${EndIf}
  !macroend

  !macro llFinishPics S
    !insertmacro llBackground finish ${S}
    !insertmacro llClickPic run_on run_on ${S} llClickRun
    StrCpy $llRun $R9
    !insertmacro llButton 1 finishbtn ${S} llClickNext
  !macroend

  ; Same as electron-builder's own finish page, plus AllMyLife's words and pictures.
  !macro customFinishPage
    Function StartApp
      ${if} ${isUpdated}
        StrCpy $1 "--updated"
      ${else}
        StrCpy $1 ""
      ${endif}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd
    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
    !define MUI_FINISHPAGE_RUN_TEXT "Open AllMyLife now"
    !define MUI_FINISHPAGE_TITLE "AllMyLife is ready"
    !define MUI_FINISHPAGE_TEXT "Your timeline is waiting.$\r$\n$\r$\nStart with the places you've lived, then add the rest as it comes back to you. AllMyLife keeps itself up to date."
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW llFinishShow
    !insertmacro MUI_PAGE_FINISH

    Function llFinishShow
      StrCpy $llHideBtns "-xx" ; only Finish
      Call llPickScale
      ${If} $llS == "-"
        ; Themed checkboxes ignore the page's text colour, so draw this one unthemed (white on navy).
        StrCpy $0 $mui.FinishPage.Run
        System::Call 'UXTHEME::SetWindowTheme(p r0, w " ", w " ")'
        SetCtlColors $mui.FinishPage.Run "FFFFFF" "1B1D3A"
        Call llDress
        Return
      ${EndIf}
      Call llWindow
      StrCpy $R0 $mui.FinishPage
      Call llPage
      !insertmacro llForScale llFinishPics
      ${NSD_CreateTimer} llHoverTick 30
    FunctionEnd

    ; The checkbox picture ticks and unticks the hidden "Open AllMyLife now" checkbox.
    Function llClickRun
      Pop $0
      ${NSD_GetState} $mui.FinishPage.Run $0
      ${If} $0 == ${BST_CHECKED}
        ${NSD_Uncheck} $mui.FinishPage.Run
        StrCpy $1 run_off
      ${Else}
        ${NSD_Check} $mui.FinishPage.Run
        StrCpy $1 run_on
      ${EndIf}
      StrCpy $0 $llRun
      Call llLoad
    FunctionEnd
  !macroend

!else
  ; ======== Uninstaller ========

  !macro llUnWelcomePics S
    !insertmacro llBackground unwelcome ${S}
    !insertmacro llClickPic bk_on bk_on ${S} un.llClickBackup
    StrCpy $llRun $R9
    !insertmacro llButton 1 cancel ${S} un.llClickCancel
    !insertmacro llButton 2 remove ${S} un.llClickRemove
  !macroend

  !macro llRemovingPics S
    !insertmacro llBackground removing ${S}
    !insertmacro llText $llStatus status ${S} 0x50000000 13 600 "FFFFFF"
    !insertmacro llProgress untrack unpct ${S}
  !macroend

  !macro llUnFinishPics S
    !insertmacro llBackground unfinish ${S}
    !insertmacro llText $R7 unnote ${S} 0x50000000 13 400 "DCDDE6"
    !insertmacro llButton 1 finishbtn ${S} un.llClickNext
  !macroend

  !macro customUnWelcomePage
    !insertmacro brandColors
    !define MUI_WELCOMEPAGE_TITLE "Remove AllMyLife"
    !define MUI_WELCOMEPAGE_TEXT "This removes the AllMyLife app from this computer.$\r$\n$\r$\nYour memories and photos are kept. Install AllMyLife again and they will all be there."
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.llUnWelcomeShow
    !insertmacro MUI_UNPAGE_WELCOME
    !insertmacro llCommon

    Function un.llUnWelcomeShow
      StrCpy $llHideBtns "--x"
      StrCpy $llBackup "1" ; ticked to start with
      Call un.llPickScale
      ${If} $llS == "-"
        StrCpy $llBackup ""
        Call un.llDress
        Return
      ${EndIf}
      Call un.llWindow
      StrCpy $R0 $mui.WelcomePage
      Call un.llPage
      !insertmacro llForScale llUnWelcomePics
      ${NSD_CreateTimer} un.llHoverTick 30
    FunctionEnd

    Function un.llClickBackup
      Pop $0
      ${If} $llBackup == "1"
        StrCpy $llBackup ""
        StrCpy $1 bk_off
      ${Else}
        StrCpy $llBackup "1"
        StrCpy $1 bk_on
      ${EndIf}
      StrCpy $0 $llRun
      Call un.llLoad
    FunctionEnd

    ; The removing page can't use a page hook: electron-builder puts a hidden "who to remove it for"
    ; page in between, and that page takes the hook. So clicking Remove draws the removing page
    ; straight onto the window (its background goes underneath everything), and the first thing the
    ; removal does (un.llShowRemoving) is hide the standard page that Windows puts on top.
    Function un.llClickRemove
      Pop $0
      Call un.llPressed
      StrCpy $R0 $HWNDPARENT
      !insertmacro llForScale llRemovingPics
      SendMessage $llStatus 0x000C 0 "STR:Removing AllMyLife…"
      SendMessage $HWNDPARENT 0x408 1 0 ; on to the next page, as the hidden button would
    FunctionEnd

    ; Hides Windows' own controls and pages on the window, leaving AllMyLife's (they have no ID).
    Function un.llShowRemoving
      StrCpy $R1 0
      ${Do}
        FindWindow $R1 "" "" $HWNDPARENT $R1
        ${If} $R1 = 0
          ${Break}
        ${EndIf}
        System::Call 'user32::GetClassNameW(p R1, w .R2, i 64)'
        System::Call 'user32::GetDlgCtrlID(p R1)i.R3'
        ${If} $R2 == "#32770"
        ${OrIf} $R3 <> 0
          ShowWindow $R1 ${SW_HIDE}
        ${EndIf}
      ${Loop}
    FunctionEnd

    ; $0 from, $1 to (thousandths), over about $2 ms.
    Function un.llGlide
      StrCpy $R7 $0
      StrCpy $R8 $1
      IntOp $R9 $2 / 30
      ${If} $R9 < 1
        StrCpy $R9 1
      ${EndIf}
      ${For} $R6 1 $R9
        IntOp $0 $R8 - $R7
        IntOp $0 $0 * $R6
        IntOp $0 $0 / $R9
        IntOp $0 $0 + $R7
        Call un.llSetBar
        Sleep 30
      ${Next}
    FunctionEnd

    ; The section "un.llBackup": saves the backup (if ticked) by asking AllMyLife itself, which knows
    ; where the memories are kept, then moves the line on. The removal itself is quick.
    Function un.llBackupStep
      ${If} ${Silent}
      ${OrIf} $llStatus == ""
        Return
      ${EndIf}
      Call un.llShowRemoving
      StrCpy $llBackupResult ""
      ${If} $llBackup == "1"
        SendMessage $llStatus 0x000C 0 "STR:Saving a backup of your timeline…"
        ; Documents\AllMyLife backup YYYY-MM-DD.zip, with (2), (3)… if that name is taken.
        System::Call '*(&i2, &i2, &i2, &i2, &i2, &i2, &i2, &i2)p.R1'
        System::Call 'kernel32::GetLocalTime(p R1)'
        System::Call '*$R1(&i2.R2, &i2.R3, &i2, &i2.R4)'
        System::Free $R1
        IntFmt $R3 "%02d" $R3
        IntFmt $R4 "%02d" $R4
        StrCpy $llBackupName "AllMyLife backup $R2-$R3-$R4.zip"
        StrCpy $R5 2
        ${While} ${FileExists} "$DOCUMENTS\$llBackupName"
          StrCpy $llBackupName "AllMyLife backup $R2-$R3-$R4 ($R5).zip"
          IntOp $R5 $R5 + 1
        ${EndWhile}
        ${StdUtils.ExecShellWaitEx} $R1 $R2 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" '--backup-to "$DOCUMENTS\$llBackupName"'
        StrCpy $R3 1 ; the exit code: 1 = failed unless AllMyLife says otherwise
        ${If} $R1 == "ok"
          ; StdUtils gives the process as "hProc:<hex>": make it a number Windows can wait on.
          StrCpy $R2 $R2 "" 6
          IntOp $R2 0x$R2 + 0
          ; Creep the line towards 50% while AllMyLife writes the file.
          StrCpy $0 0
          ${Do}
            System::Call 'kernel32::WaitForSingleObject(p R2, i 60)i.R4'
            ${If} $R4 <> 258 ; anything but "still running"
              ${Break}
            ${EndIf}
            IntOp $R5 500 - $0
            IntOp $R5 $R5 / 25
            IntOp $0 $0 + $R5
            Call un.llSetBar
          ${Loop}
          ${If} $R4 = 0
            System::Call 'kernel32::GetExitCodeProcess(p R2, *i .R3)'
          ${EndIf}
          System::Call 'kernel32::CloseHandle(p R2)'
        ${EndIf}
        ; AllMyLife's helper processes close a moment after it does. Wait for them (up to 6 s), or
        ; the removal finds "AllMyLife is running" and stops to ask.
        ${For} $R4 1 24
          nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
          Pop $R5
          ${If} $R5 != 0
            ${Break}
          ${EndIf}
          Sleep 250
        ${Next}
        ${If} $R3 = 0
          StrCpy $llBackupResult saved
        ${ElseIf} $R3 = 2
          StrCpy $llBackupResult nothing
        ${ElseIf} $R3 = 5
          StrCpy $llBackupResult partial
        ${ElseIf} $R3 = 6
          StrCpy $llBackupResult unreadable
        ${Else}
          StrCpy $llBackupResult failed
        ${EndIf}
        StrCpy $1 $0
      ${Else}
        StrCpy $1 0
      ${EndIf}
      SendMessage $llStatus 0x000C 0 "STR:Removing AllMyLife…"
      StrCpy $0 $1
      StrCpy $1 850
      StrCpy $2 600
      Call un.llGlide
    FunctionEnd
  !macroend

  !macro customUnInstall
    ${IfNot} ${Silent}
    ${AndIf} $llStatus != ""
      StrCpy $0 1000
      Call un.llSetBar
    ${EndIf}
  !macroend

  ; electron-builder inserts this macro just before the uninstaller's last page.
  !macro customUninstallPage
    !define MUI_FINISHPAGE_TITLE "AllMyLife is removed"
    !define MUI_FINISHPAGE_TEXT "Your memories and photos are still on this computer."
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.llUnFinishShow

    Function un.llUnFinishShow
      StrCpy $llHideBtns "-xx"
      Call un.llPickScale
      ${If} $llS == "-"
        Call un.llDress
        Return
      ${EndIf}
      Call un.llWindow ; also hides the removing page's pictures
      ; The page: $mui.FinishPage isn't declared yet here, so ask a throwaway control for its parent.
      nsDialogs::CreateControl STATIC 0x40000000 0 0 0 0 0 ""
      Pop $R1
      System::Call 'user32::GetParent(p R1)p.R0'
      System::Call 'user32::DestroyWindow(p R1)'
      Call un.llPage
      !insertmacro llForScale llUnFinishPics
      ${If} $llBackupResult == saved
        StrCpy $1 "Your backup is in your Documents folder, as “$llBackupName”.$\r$\n$\r$\nTo bring it back, install AllMyLife and choose Restore from backup in its menu."
      ${ElseIf} $llBackupResult == partial
        StrCpy $1 "Your backup is in your Documents folder, as “$llBackupName”. Some photos, videos or albums aren't in it.$\r$\n$\r$\nKeep your memories folder too. Nothing in it was deleted."
      ${ElseIf} $llBackupResult == unreadable
        StrCpy $1 "Your timeline file is damaged, so AllMyLife can't restore the backup it saved in your Documents folder.$\r$\n$\r$\nKeep your memories folder too. Nothing in it was deleted."
      ${ElseIf} $llBackupResult == nothing
        StrCpy $1 "There was nothing to back up yet: your timeline was empty.$\r$\n$\r$\nInstall AllMyLife again any time to start it."
      ${ElseIf} $llBackupResult == failed
        StrCpy $1 "The backup couldn't be saved, but nothing was deleted: your memories are still in their folder on this computer."
      ${Else}
        StrCpy $1 "Thanks for using AllMyLife. Install it again any time, and your timeline will be right where you left it."
      ${EndIf}
      SendMessage $R7 0x000C 0 "STR:$1"
      ${NSD_CreateTimer} un.llHoverTick 30
    FunctionEnd
  !macroend
!endif

!macro customHeader
  ShowInstDetails nevershow
  ShowUninstDetails nevershow
  ManifestDPIAware true ; sharp at every display scaling: the pictures come in four sizes
!macroend
