; Keep PRODUCT_FILENAME stable so updates use the original executable and paths.
!define /redef PRODUCT_NAME "$(localizedName)"
!define /redef SHORTCUT_NAME "$(localizedName)"
!define /redef UNINSTALL_DISPLAY_NAME "$(localizedName) ${VERSION}"
!define MUI_LANGDLL_ALLLANGUAGES
!define MUI_LANGDLL_WINDOWTITLE "Yejian · 页间阅读"
!define MUI_LANGDLL_INFO "$(languagePrompt)"

!macro customHeader
  LangString localizedName ${LANG_ENGLISH} "Yejian"
  LangString localizedName ${LANG_SIMPCHINESE} "页间阅读"
  LangString localizedName ${LANG_HINDI} "Yejian"
  LangString localizedName ${LANG_PORTUGUESE} "Yejian"
  LangString localizedName ${LANG_INDONESIAN} "Yejian"
  LangString localizedName ${LANG_TURKISH} "Yejian"
  !ifndef BUILD_UNINSTALLER
    LangString installLocale ${LANG_ENGLISH} "en"
    LangString installLocale ${LANG_SIMPCHINESE} "zh-CN"
    LangString installLocale ${LANG_HINDI} "hi"
    LangString installLocale ${LANG_PORTUGUESE} "pt"
    LangString installLocale ${LANG_INDONESIAN} "id"
    LangString installLocale ${LANG_TURKISH} "tr"

    LangString languagePrompt ${LANG_ENGLISH} "Select a language"
    LangString languagePrompt ${LANG_SIMPCHINESE} "请选择安装语言"
    LangString languagePrompt ${LANG_HINDI} "भाषा चुनें"
    LangString languagePrompt ${LANG_PORTUGUESE} "Escolha o idioma"
    LangString languagePrompt ${LANG_INDONESIAN} "Pilih bahasa"
    LangString languagePrompt ${LANG_TURKISH} "Dilinizi seçin"
  !endif
!macroend

; An all-users install starts an elevated copy. Only the outer process asks.
!macro preInit
  !ifdef DISPLAY_LANG_SELECTOR
    !undef DISPLAY_LANG_SELECTOR
    !ifndef BUILD_UNINSTALLER
      ${If} ${UAC_IsInnerInstance}
        !insertmacro UAC_AsUser_GetGlobalVar $LANGUAGE
      ${Else}
        !insertmacro MUI_LANGDLL_DISPLAY
      ${EndIf}
    !endif
  !endif
!macroend

!macro restoreInstallLanguage
  ReadRegDWORD $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "InstallLanguage"
  ${If} $0 != ""
    StrCpy $LANGUAGE $0
  ${EndIf}
!macroend

!macro customInit
  ${If} ${Silent}
    !insertmacro restoreInstallLanguage
  ${EndIf}
!macroend

!macro customUnInit
  !insertmacro restoreInstallLanguage
!macroend

!macro customInstall
  WriteRegDWORD SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "InstallLanguage" $LANGUAGE
  ; ASCII locale code, shared by all users of this installation.
  FileOpen $0 "$INSTDIR\resources\install-locale" w
  FileWrite $0 "$(installLocale)"
  FileClose $0
!macroend
