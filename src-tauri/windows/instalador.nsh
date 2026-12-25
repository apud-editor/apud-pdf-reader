; O PDF NO WINDOWS: o que o instalador acrescenta ao que o Tauri já faz (bundle > windows > nsis > installerHooks).
;
; O leitor entra em "Abrir com" e pode ser escolhido como padrão, sem tomar o lugar do que a pessoa usa hoje: nada
; aqui escreve no valor padrão de ".pdf". Por isso não se usa o "fileAssociations" do Tauri, que escreve nele.
; Tudo vai só para o usuário atual (SHCTX = HKCU), e o desinstalador tira o que o instalador pôs.
;
; O nome do tipo (PDF_PROGID) fica gravado na escolha de padrão de quem já usa o leitor: não o mude.

!define PDF_PROGID "ApudPDFReader.pdf"

; Pede ao Windows para reler os tipos de arquivo e os ícones.
!macro PDF_AVISAR_O_WINDOWS
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

; Enquanto o instalador troca os arquivos, dois cliques num PDF abririam o programa antigo, que prenderia o arquivo dele no
; meio da troca. Este sinal diz ao programa que espere: ele anota o PDF, sai, e o programa novo o abre
; (src-tauri/caixas/atualizacao/src/instalando.rs, com o mesmo nome). Se o instalador cair, o Windows apaga o sinal.
Var SinalDaInstalacao

!macro NSIS_HOOK_PREINSTALL
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "app.apud.leitor.instalando") p .s'
  Pop $SinalDaInstalacao
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; O tipo de arquivo do leitor: nome, ícone e como abrir.
  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}" "" "Documento PDF"
  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}\DefaultIcon" "" "$INSTDIR\pdf.ico"
  WriteRegStr SHCTX "Software\Classes\${PDF_PROGID}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""

  ; "Abrir com"
  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "${PDF_PROGID}" ""

  ; Configurações › Aplicativos padrão
  WriteRegStr SHCTX "${MANUPRODUCTKEY}\Capabilities" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${MANUPRODUCTKEY}\Capabilities" "ApplicationDescription" "Leitor de PDF"
  WriteRegStr SHCTX "${MANUPRODUCTKEY}\Capabilities\FileAssociations" ".pdf" "${PDF_PROGID}"
  WriteRegStr SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}" "${MANUPRODUCTKEY}\Capabilities"

  !insertmacro PDF_AVISAR_O_WINDOWS

  ; O programa novo já está inteiro no lugar, e o próprio instalador vai abri-lo.
  System::Call 'kernel32::CloseHandle(p $SinalDaInstalacao)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Numa atualização, o instalador novo vem em seguida e a escolha da pessoa continua valendo.
  ${If} $UpdateMode <> 1
    DeleteRegKey SHCTX "Software\Classes\${PDF_PROGID}"
    DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "${PDF_PROGID}"
    ; O Windows cria estas duas sozinho quando a pessoa usa o "Abrir com".
    DeleteRegKey SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.pdf\OpenWithProgids" "${PDF_PROGID}"

    DeleteRegValue SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}"
    DeleteRegKey SHCTX "${MANUPRODUCTKEY}\Capabilities"

    !insertmacro PDF_AVISAR_O_WINDOWS
  ${EndIf}
!macroend
