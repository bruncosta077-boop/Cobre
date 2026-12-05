# Registro de trabalho — Cobre Desktop

## 2026-12-04 — Cobre Desktop 3.40.0

- O catálogo carregado permanece aberto enquanto o player tenta retomar uma faixa do celular. O Desktop aceita o novo endereço somente para o mesmo compartilhamento e certificado.
- Em Android emulado com a tela apagada, a faixa passou de uma posição salva de 10,37 s para 10,63 s após desligar e religar o Wi-Fi.

## 2026-12-04 — Cobre Desktop 3.39.0

- Conexões lista os celulares que escolheram este Desktop para compartilhar uma pasta. O catálogo abre na biblioteca normal e pode ser trocado pela fonte local.
- O transporte direto usa HTTPS com o certificado autorizado pelo Cobre ID, miniaturas sob demanda e leitura de intervalos de áudio.
- O teste com o Electron e o Android emulado abriu o catálogo com a tela do celular apagada, reproduziu WAV, avançou para 10 segundos e voltou à biblioteca do computador.

## 2026-12-01 — Cobre Desktop 3.20.0

- Acrescentada reprodução de compatibilidade com FFmpeg 8.1.4, compilado para áudio local e distribuído com o app. O fluxo preserva a biblioteca original e usa cache FLAC.
- Em um perfil isolado do Electron, dez amostras chegaram ao fim pelo protocolo do aplicativo. Três arquivos M4A reais (ALAC, AAC e AC-3) também foram decodificados integralmente. Arquivos com DRM e variações não testadas permanecem fora da validação.

## 2026-11-29 — Cobre Desktop 3.19.4: faixa atual dos aparelhos Cobre ID

- A tela de dispositivos da Conta Cobre mostra a faixa e o artista publicados por Mobile e TV quando estão online; a exibição usa texto simples e não recebe mídia nem caminhos locais.
- Validação: 28 testes (26 passaram e 2 foram ignorados conforme previsto); instalador, ZIP portátil e pacote de atualização Windows compilados.

## 2026-11-28 — compartilhar qualidade de áudio com Cobre TV 3.19.3

- Ampliei a resposta autenticada `/v1/library` com formato do arquivo, codec, bitrate, sample rate, bit depth, lossless, Hi-Res e a especificação calculada no scanner do Desktop.
- Adicionei uma projeção explícita de campos públicos; caminhos absolutos e URLs locais permanecem fora da resposta. Valores numéricos são limitados e textos truncados.
- Mantive compatibilidade com caches antigos: o formato usa a extensão e a qualidade existente no campo `spec`; não é preciso apagar a biblioteca nem forçar a leitura de todas as faixas.
- Faixas M4A antigas que ainda não guardam codec serão reanalisadas na próxima varredura; outros formatos mantêm o cache existente.
- Adicionei testes unitários para FLAC, MP3 e campos privados/valores inválidos. `npm test`: 26 passaram, 0 falhas e 2 testes de empacotamento foram pulados por dependerem de artefatos; `npm audit --audit-level=moderate`: zero vulnerabilidades. Empacotamento Windows e CI/publicação ainda pendentes.

## 2026-11-22 — manutenção e player 3.14.0

- Corrigida a apresentação da duração e a barra de busca para usar os metadados locais quando Chromium retorna duração zero, `NaN` ou infinita; o mesmo tempo agora orienta a transição entre faixas. Testes unitários cobrem as durações finitas e inválidas.
- O atualizador faz uma checagem silenciosa ao abrir no máximo uma vez por dia; se houver uma versão nova, mostra notas e pede confirmação. API GitHub 403/429 agora tem alternativa por feed Atom público, conferindo checksum SHA-256 da release antes de aceitar o pacote.
- Antes de baixar a atualização, a aplicação testa a permissão de escrita e explica a reinstalação na pasta do usuário quando a instalação está protegida. O teste confirma que a verificação não deixa arquivo residual.
- Atualizado Electron 45.3.4 → 45.4.1, release estável de 18/11/2026, com Chromium 156.0.8078.100 e Node 24.22.3. Fonte: [Electron Releases](https://releases.electronjs.org/?channel=stable).
- `npm test`: 21 testes passaram, incluindo extração real do ZIP incremental; `npm audit --audit-level=moderate`: zero vulnerabilidades. `npm run dist` gerou instalador e ZIP. A conferência do pacote revelou divergências para `layout.js` e `theme.js` e uma entrada duplicada de `mini-renderer.js`; as listas foram alinhadas e o teste do workflow verifica o ZIP recém-gerado.
- CI de publicação concluído no [run 45065209437](https://github.com/bruncosta077-boop/Cobre/actions/runs/45065209437); release pública [Cobre Desktop 3.14.0](https://github.com/bruncosta077-boop/Cobre/releases/tag/cobre-desktop-v3.14.0), com instalador, ZIP portátil, pacote de atualização e checksums SHA-256.
- Os executáveis Windows continuam sem assinatura Authenticode; o build registra explicitamente que nenhum certificado está configurado.

## 2026-11-21 — descoberta mDNS 3.13.0

- Adicionado anúncio `_cobre._tcp` durante o servidor LAN ativo e somente com identidade Cobre ID válida. O anúncio inclui UUID do Desktop e versões, nunca credenciais ou tokens.
- O anúncio para ao desativar acesso remoto, sair da conta ou encerrar o app. Problemas de mDNS são isolados e não devem interromper a API local.
- Mobile/TV continuam passando pela autorização Cobre ID e aprovação local; a mídia não passa pelo Server.
- `npm test`: 13 testes passaram; `npm audit --audit-level=moderate` reportou zero vulnerabilidades conhecidas. `npm run dist` gerou instalador e ZIP portável localmente (sem assinatura digital de código).
- O pacote interno `Cobre-Update-v3.13.0-x64.zip` foi gerado com 2,57 MiB; conferi que contém `desktop-discovery.js` e que o extrator o permite apenas pela lista segura existente. SHA-256 local: `dbde07db5fa8635dc99c0be2980fb708685e17a995e9564ce83b50a51260733b`.
- GitHub Actions compilou e publicou EXE, ZIP, pacote interno e checksums no [run 44946779616](https://github.com/bruncosta077-boop/Cobre/actions/runs/44946779616); release pública: [Cobre Desktop 3.13.0](https://github.com/bruncosta077-boop/Cobre/releases/tag/cobre-desktop-v3.13.0). Os artefatos oficiais são reconstruídos no CI, sem assinatura de código Windows.
- Descoberta em roteadores/aparelhos físicos ainda precisa de validação pelo usuário; QR/endereço manual seguem disponíveis como alternativa.

## 2026-11-20 — versão 3.6.0

- Ativado `webSecurity` na janela principal, no mini player e na conta Cobre ID. A interface local usa `cobre://app/` com lista explícita de páginas, CSP (`script-src 'self'`), bloqueio de navegação/popup e media local por identificadores temporários. Scripts inline do mini player e da conta foram movidos para arquivos locais.
- O updater aceita o formato empacotado (`app.asar`) e a pasta portátil descompactada. O ZIP reúne os dois formatos e dependências de produção; o atualizador escolhe somente os arquivos de destino da instalação atual.
- Baixa da release fixa do GitHub, valida domínio, tamanho e SHA-256 publicado, confere manifesto e caminhos antes da extração, mantém backup e restaura arquivos caso a cópia falhe. A tela existente exibe as notas da release depois da instalação.
- A versão 3.5.0 ainda não consegue aplicar este pacote: seu atualizador tem allowlist/manifesto antigos e a instalação ativa foi confirmada como Cobre 3.5.0 descompactado com `music-metadata` 7.14.0. A atualização inicial para 3.6.0 precisa ser feita pelo instalador ou ZIP portátil; a partir de 3.6.0, o mecanismo novo está disponível.
- `npm ci`, `npm audit --audit-level=moderate` (zero vulnerabilidades conhecidas) e `npm run dist` passaram localmente. `node --test` não encontrou testes automatizados neste repositório.
- Smoke test do executável empacotado: a janela principal abriu em `cobre://app/index.html`; um WAV temporário foi lido como faixa e entregue por `cobre://app/media/...` com HTTP 200, tipo `audio/wav` e 8.864 bytes; a janela Conta Cobre também abriu pelo protocolo.
- O instalador de atualização foi executado em diretórios temporários: instalação simulada escreveu a versão e preservou cópia anterior; falha induzida ao copiar um arquivo seguinte restaurou o `app.asar` antigo e gerou nota de falha.
- O pacote interno final local tem 1,18 MiB, manifesto de 446 arquivos, dependências de produção e `app.asar` igual ao build. SHA-256 local do EXE `2b541e389ff0530aec121eb42616919b8a3f445207d5142b785a40466c5f594b`; ZIP portátil `11bca2341f9f39b8fa94eea91d280b44b8a8c05d9a86eae443a56258697be4d`; pacote interno `c0357821fa261ddf1e54c31a806d9f163863e866ff8e0c89f35036d443a414d3`.
- Estes são hashes do build local; os artefatos da release oficial são reconstruídos pelo GitHub Actions. O EXE não possui assinatura digital. Streaming real de biblioteca e validação do fluxo de download/atualização contra uma release publicada continuam pendentes.


## Ajuste de build CI — 2026-11-20

- A primeira execução do workflow Desktop falhou porque o electron-builder detectou CI e tentou publicar diretamente sem GH_TOKEN. O pacote local havia passado, pois não está sob CI. A causa foi corrigida em package.json com --publish never; agora só a etapa explícita do GitHub Actions cria a release.

## Publicação oficial — Desktop 3.6.0

- A build inicialmente falhou no GitHub porque o electron-builder inferiu publicação implícita em CI e não havia `GH_TOKEN`. `package.json` agora usa `--publish never`; a etapa explícita `softprops/action-gh-release` publica os artefatos. O build e o job de publicação passaram no workflow de tag.
- Release pública: https://github.com/bruncosta077-boop/Cobre/releases/tag/cobre-desktop-v3.6.0. Instalador e ZIP retornam HTTP 200; o ZIP de atualização foi baixado e seu SHA-256 conferido com `checksums-sha256.txt`.
- Checksums oficiais da release: EXE `eb560db2f3622002efca60b31511b7b68aa99476c14d5938d65fbe39c312c4c7`; ZIP portátil `cdcd6b80c4c643370837d2f67ffe0e6de26ec648fd1916d930de60949cf9cae3`; atualização interna `31b59cf552e03f87ee30b22f7bad03f10973e446103ebc64cda04b66f9068c75`.

## 3.21.0 — saída WASAPI exclusiva no Windows

- Saída de áudio oferece WASAPI exclusivo com seleção do dispositivo. O estado mostra taxa, bits e formato aceitos pelo driver.
- Enquanto ligado, o Cobre reserva a saída escolhida e envia o áudio por um processo nativo do Windows. O navegador usa destino silencioso durante esse percurso.
- O processamento mantém volume, equalizador, crossfeed e demais efeitos do Cobre. A taxa é a configurada no motor de áudio.
- Ao desativar, fechar o app ou recarregar a janela, o dispositivo é liberado. Recusa do driver e falha de processamento recuperam a saída compartilhada com aviso.
- Preferência e dispositivo ficam salvos e acompanham o backup. O modo salvo é ativado ao iniciar a reprodução.
- Validado no Electron e numa saída virtual do Windows a 44,1 kHz / PCM 24 bits, incluindo bloqueio de segunda abertura, avanço em ALAC e liberação da saída. Outros dispositivos dependem dos formatos e permissões do driver.
- Fontes do helper e instruções de compilação em native-src. Avisos de runtime distribuídos com o app.

Validação final da 3.21.0 — 33 testes passaram, incluindo os pacotes de atualização. Teste com o app.asar montado confirmou exclusividade, reprodução ALAC, avanço e liberação em saída virtual do Windows. A dependência tar do empacotador foi atualizada para 8.0.5 após auditoria.

## 3.21.1 — saída exclusiva e disponibilidade do dispositivo

- Inclui o WASAPI exclusivo da 3.21.0.
- Se outro aplicativo também impedir a reabertura compartilhada, o painel indica saída indisponível e permite escolher outro dispositivo.
- Escolher uma saída compartilhada atualiza o estado exibido pelo painel.

## 3.21.2 — DSD, DSF, DFF e identificação MQA

- DSD64 a DSD512 em DSF e DFF usa uma cópia FLAC com PCM de 24 bits e 176,4 kHz. O original fica intacto e a saída segue a taxa do motor.
- Arquivos MQA sinalizados por nome ou metadados aparecem como MQA e tocam o áudio base. O teste usou FLAC com sinalização simulada.
- A reanálise roda em lotes fora do caminho síncrono de leitura de pastas. Uma pasta indisponível preserva o catálogo anterior.
- A letra antiga sai da tela ao trocar de faixa. Consultas online de letras, capas e metadados têm limite de espera.
- Testes e pendências da revisão em docs/REVISAO-DESKTOP-3.21.2.md.

## 3.22.0 — caminho do áudio, conversão e biblioteca

- A biblioteca do Desktop mantém um registro local de IDs numéricos, compatível com o catálogo dos clientes existentes. Renomeações no mesmo volume preservam o ID quando o sistema reconhece o mesmo arquivo. Uma cópia em outro volume pode receber outro ID.
- A preparação de áudio compatível mostra progresso, preserva a faixa ao cancelar e compartilha o cache com Mobile e TV.
- O visor mostra a taxa do motor e, no exclusivo, o formato aceito pelo driver. A saída compartilhada indica o mixer do sistema e mantém a taxa e profundidade finais do DAC como desconhecidas.
- Ensaios físicos a 44,1 kHz no DAC USB NICEHCK (PCM 24 bits) e no HDMI LG (PCM 16 bits), com volume zerado. O Cobre abriu o dispositivo de forma exclusiva, reproduziu ALAC, avançou para 30 s e liberou a saída.

## 3.23.0 — taxa automática no DAC e aviso de atualização

- WASAPI exclusivo negocia a taxa de cada faixa com o driver. O motor Web Audio acompanha a taxa aceita e mantém volume, equalização e efeitos. Faixas da mesma taxa mantêm o mesmo motor e a mesma sessão do driver.
- Há opção de taxa fixa no menu de saída. Uma taxa recusada usa uma alternativa compatível e aparece no visor. Transições entre taxas diferentes podem ter uma pausa curta.
- Em pausa, o processamento deixa de despachar PCM quando a simulação de vinil está desligada.
- A barra lateral mostra se uma atualização está disponível ou pronta para instalar. A verificação em segundo plano usa a mesma fonte da ação manual e reaproveita consultas recentes.
- Ensaios no DAC USB NICEHCK com volume zerado confirmaram PCM a 44,1, 48, 96, 192 e 384 kHz em 24 bits, avanço automático, reutilização da taxa, pausa, taxa fixa e retorno ao modo compartilhado. O driver recusou 12,345 kHz e 176,4 kHz. O Cobre reproduziu a amostra de DSD128 convertida em PCM usando 192 kHz como alternativa.
