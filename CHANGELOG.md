# Histórico de versões — Cobre Desktop

## 3.47.0 — Temporizador, controles do Windows e músicas repetidas

- **Temporizador para dormir**, no botão de lua da barra: de 15 a 90 minutos ou no fim da faixa. O volume baixa aos poucos sem mexer no seu controle.
- **Controles de mídia do Windows:** a faixa, a capa e os botões aparecem no painel de volume e na tela de bloqueio. As teclas de mídia continuam funcionando, uma ação por toque.
- **Músicas repetidas**, em Preferências → Manutenção: encontra a mesma gravação em mais de um arquivo, sugere manter o melhor e esconde as cópias que você marcar. Os arquivos continuam no disco, as playlists passam a usar o que ficou, e dá para desfazer.

## 3.46.0 — Volume igual, Last.fm sem perdas e pasta atualizada

**Volume igual entre as músicas**

- Ligue em **Som → Volume igual entre as músicas**. **Por música** iguala todas; **Por álbum** mantém a diferença entre as faixas do mesmo disco. Vem desligado.
- O Cobre usa a marca de volume do arquivo (ReplayGain ou R128). Sem ela, mede enquanto a música toca e acerta a partir da próxima vez; na primeira, usa uma estimativa.
- Músicas baixas só sobem até onde não distorcem. Vale também para a saída exclusiva, e **Caminho do áudio** mostra o ajuste.
- A medição não lê o arquivo de novo nem guarda áudio na memória.

**Last.fm**

- Uma audição só sai da fila depois que o Last.fm confirma. Sem internet, ela fica guardada e é enviada quando a conexão volta, até o limite de 14 dias do Last.fm. Antes, ela se perdia sem aviso.
- A janela do Last.fm mostra quantas audições aguardam o envio e avisa se a sessão expirou.

**Biblioteca**

- Músicas copiadas para a pasta aparecem sozinhas, e as apagadas somem. O álbum aberto, a fila e a reprodução não são interrompidos.
- Para desligar: **Preferências → Biblioteca → Mostrar músicas novas automaticamente**. Desligue antes de ejetar um pendrive com a sua pasta.

## 3.45.0 — Letras, metadados e playlists em M3U8

**Letras**

- A letra gravada nas tags do arquivo volta a aparecer, com o tempo de cada linha quando houver. Antes ela travava a tela em “Buscando letra…”.
- O Cobre compara o arquivo .lrc ou .txt, as tags e o LRCLIB e prefere a que tem tempo. O seu texto só é trocado quando a letra é a mesma.
- A busca entende remasterizações, participações e parcerias, procura em outros álbuns e não usa o tempo de uma gravação com outra duração.
- **Letra errada?** abre as opções para você escolher. Os botões de 0,5 s adiantam ou atrasam a letra, e o ajuste fica salvo por música.
- Uma música sem letra é procurada de novo depois de 14 dias; antes, nunca mais.
- Mobile e TV recebem do computador a mesma letra, inclusive a que você escolheu. Músicas do celular também têm letra no Desktop.

**Metadados**

- **Preferências → Manutenção → Completar ano e gênero** procura no MusicBrainz só o que falta. Os arquivos não mudam e dá para desfazer.
- A capa automática só é aceita quando o álbum e o artista conferem, e vem com até 1200 px. Capas já salvas não mudam sozinhas; troque uma errada pelo menu do álbum.

**Desempenho e memória**

- As capas da grade são abertas em miniatura, não no tamanho original. Em um teste com 600 álbuns, percorrer a biblioteca inteira passou de 966 MB para 423 MB de memória. A tela cheia continua usando a capa original.
- Minimizado ou na bandeja, o Cobre só toca: visualizadores, disco e animações param e as capas são liberadas. No mesmo teste, de 805 MB para 323 MB.
- A fila abre com 60 faixas e carrega o resto conforme a rolagem. Com ela aberta, o uso do processador caiu de 24% para 9%.
- Com a música pausada, os visualizadores quase não usam o processador. A forma de onda e a análise de áudio leem o arquivo sem cópias extras.

**Playlists e correções**

- Exporte qualquer playlist em **Exportar M3U**, na página dela ou no menu do botão direito. Os caminhos são relativos quando possível, então a playlist continua valendo se a pasta inteira mudar de lugar. Faixas do celular não entram no arquivo.
- Importe arquivos M3U e M3U8 em **Playlists → Importar M3U…**. O Cobre procura pelo caminho e, se a pasta mudou, por artista, título e duração. As faixas ausentes ou com mais de uma cópia possível aparecem em uma lista.
- Corrigida a atualização de instalações descompactadas: o pacote da 3.44.1 saiu sem um dos arquivos, e o aplicativo não abria. O instalador e o ZIP portátil não foram afetados.
- Os gêneros da playlist inteligente aparecem em ordem alfabética, sem separar acentos e minúsculas.
- Playlists, notas, histórico e ajustes são gravados com segurança: se o computador desligar no meio, o arquivo anterior continua inteiro. Um arquivo já danificado é guardado como cópia em vez de ser sobrescrito.
- Artistas e álbuns em japonês, russo, árabe e outros alfabetos deixam de ser confundidos entre si na busca de capas, fotos e discografias.
- As mensagens indicam o caminho certo em **Preferências → Manutenção**.

## 3.44.1 — Busca de letras mais precisa

- A busca automática tenta primeiro a correspondência exata e depois combina título, artista, álbum e duração para escolher a letra mais provável.
- Se a busca estruturada não trouxer uma correspondência segura, o Cobre tenta uma busca ampla antes de concluir que a letra não foi encontrada.
- Respostas temporárias do LRCLIB, incluindo limite de acesso, não são gravadas como “sem letra”. Resultados antigos da busca passam a ser refeitos.

## 3.44.0 — Conexão e continuidade

- O Desktop mantém a leitura da biblioteca e do áudio por até 30 segundos após a última validação se o Server perder a conexão. A validade original da permissão continua valendo.
- Conexões mostra separadamente a conta vinculada e o compartilhamento da biblioteca deste computador.

## 3.43.0 — Transições de álbuns

- A capa acompanha a abertura do álbum nas visualizações Redondas, Quadradas e Discos. No carrossel, o vinil desliza para fora da capa e fica parcialmente visível no detalhe.
- Ao voltar, a capa retorna à biblioteca quando está visível. O Cobre recupera a posição da grade ou a seleção do carrossel e devolve o foco ao álbum.
- Enter e Espaço abrem o álbum pelo teclado, e Esc volta à biblioteca. As transições respeitam a preferência de movimento reduzido do Windows.

## 3.42.4 — Controles de letra e fila

- O botão de letra aparece uma única vez e só quando há letra disponível ou quando serve para fechá-la.
- O botão da fila aparece quando há uma faixa na fila ou quando a fila está aberta. Funciona na Biblioteca, em **Tocando agora**, em tela cheia e no modo Cinema. Feche pelo mesmo botão ou por **Esc** para voltar à tela anterior com a música no mesmo ponto.
- Em janelas compactas, a capa e a letra permanecem lado a lado, com espaço para ler.

## 3.42.1 — Biblioteca unificada

- Adicione a pasta compartilhada pelo celular em **Conexões** para vê-la junto com os álbuns do computador.
- Quando as duas fontes têm a mesma edição, aparece um álbum com prioridade para a cópia do computador. O menu do álbum também oferece **Tocar pelo celular**.
- Se o celular ficar indisponível durante a reprodução de uma edição equivalente, o Desktop retoma pela cópia local na mesma posição.

## 3.41.0 — Visual em destaque e alinhamento das faixas

- Quando a faixa está sem letra, o player centraliza o visual escolhido e reserva mais espaço para a capa, o vinil, o VU ou o espectro, inclusive em tela cheia e no modo Cinema.
- Use o ícone de letra em **Tocando agora** ou ajuste o padrão em **Preferências → Letras → Mostrar letra em Tocando agora**.
- A faixa em reprodução mantém o alinhamento das colunas na página do álbum.

## 3.40.0 — Retomada da biblioteca do celular

- Durante uma queda de Wi-Fi, o catálogo e as capas já carregadas continuam disponíveis na tela. O player mostra **Reconectando ao celular**.
- Quando o celular volta, a mesma faixa retoma no ponto salvo, preservando a fila e a escolha de tocar ou pausar.
- Para retomar após uma troca de endereço do celular, use Cobre Mobile 0.77.0 ou superior.

## 3.39.0 — Biblioteca do celular

- Abra **Conexões → Biblioteca do celular** e escolha um celular que compartilhou músicas com este computador.
- Navegue por álbuns, veja as miniaturas e reproduza com avanço dentro da faixa nos formatos compatíveis com o player.
- Use **Voltar à biblioteca do computador** para retornar. Requer Cobre Mobile 0.76.0 e Cobre Server 1.14.0.

## 3.38.0 — Recuperação da biblioteca

- Em **Preferências → Backup**, salve ou restaure playlists, avaliações, histórico, capas personalizadas e correções com a biblioteca.
- **Localizar nova pasta** reconecta uma biblioteca movida e conserva os IDs de faixas e edições. A pasta precisa conter os arquivos catalogados.
- Antes de aplicar uma restauração, o Cobre guarda uma cópia da biblioteca anterior no perfil.

## 3.37.0 — Playlists inteligentes nos aparelhos

- As playlists inteligentes do Desktop, incluindo as predefinidas, aparecem nos aparelhos autorizados. O catálogo leva os IDs das faixas na ordem calculada pelo Desktop.
- A seleção é recalculada quando a biblioteca, as avaliações ou as escutas mudam. A ordem aleatória é compartilhada durante o dia e muda diariamente.

## 3.36.1 — Suporte a capas de álbuns

- O Desktop procura capas embutidas em outras faixas da mesma edição, para a própria biblioteca e para Mobile e TV. Capas que faltaram temporariamente podem ser carregadas mais tarde.

## 3.36.0 — Correções compartilhadas

- O Desktop recebe os metadados e as capas publicados pelo Mobile na Conta Cobre e os apresenta na biblioteca e no catálogo usado pelos aparelhos autorizados.
- IDs de faixa e de edição preservam álbuns com o mesmo nome. Os arquivos de música continuam no computador.

## 3.35.2 — Arraste livre no carrossel

- Os discos acompanham o mouse durante o arraste. Segurar perto das bordas acelera aos poucos a passagem por vários álbuns.
- Ao soltar, o carrossel se alinha ao disco mais próximo.

## 3.35.1 — Abertura dos discos

- Arraste continuamente por vários discos, com volta do fim ao começo nas coleções maiores. O carrossel mantém até sete capas próximas prontas para navegar.
- Ao abrir um disco no carrossel, a capa desliza até o cabeçalho do álbum enquanto o vinil se recolhe. A transição respeita a preferência de reduzir movimentos.

## 3.35.0 — Visual dos álbuns

- Em **Preferências → Aparência → Visual dos álbuns**, escolha capas redondas, quadradas ou uma coleção de discos na horizontal.
- Navegue pelos discos com mouse, roda horizontal ou teclado. Abra um álbum e volte ao disco selecionado.
- A coleção carrega apenas as capas próximas e respeita a configuração de reduzir movimentos.

## 3.34.0 — Fluidez e navegação

- Grades e listas grandes mantêm na tela apenas os itens próximos da área visível.
- A biblioteca preserva a rolagem ao voltar de um álbum e limita o cache de capas em memória.
- A busca aguarda uma pausa curta na digitação. Biblioteca, fila e letras têm transições breves e respeitam a redução de movimento.

## 3.33.0 — Conexão e reprodução

- O Cobre Connect recupera a lista de aparelhos após quedas e mostra a causa da falha de reprodução quando o aparelho a informa.
- O áudio remoto mantém o suporte à retomada por intervalo de bytes e diferencia arquivos ausentes de falhas temporárias do Desktop.
- Requisições simultâneas usam a mesma validação de autorização, respeitando o vencimento do token.

## 3.32.0 — Coleção Cobre ID

- Abra **Coleção Cobre ID** no menu lateral para favoritar álbuns e faixas, criar e reorganizar playlists e retomar a última fila e posição compartilhadas.
- As playlists locais podem ser copiadas pela aba **Playlists** da coleção. Alterações feitas offline são enviadas ao reconectar.
- A coleção precisa do Cobre Server 1.9.0 e usa a sessão e a biblioteca do Desktop atual.

## 3.31.0 — atualização incremental da biblioteca

- Clientes compatíveis recebem somente as mudanças nas faixas e recebem a seção de playlists se ela tiver mudado. A ordem das faixas é preservada.
- O catálogo completo é usado na primeira abertura, quando a revisão anterior já não está disponível ou quando é menor que a resposta incremental.

## 3.30.0 — atualização mais leve da biblioteca

- O Desktop reaproveita a versão pronta do catálogo e só reenvia a biblioteca se ela tiver mudado desde a última consulta do Mobile ou da TV.
- Alterações nas faixas, nos metadados e nas playlists invalidam a versão correspondente. Cada consulta continua exigindo a permissão da biblioteca.

## 3.29.0 — playlists nos aparelhos conectados

- Playlists criadas no Desktop aparecem nos clientes compatíveis assim que atualizam a biblioteca. A ordem original é preservada.
- O catálogo autorizado compartilha apenas o nome da playlist e os IDs das faixas disponíveis. Playlists inteligentes ficam no Desktop.

## 3.28.3 — senha da Conta Cobre

- O login permite mostrar ou ocultar a senha.
- A opção **Lembrar senha neste computador** usa a proteção do Windows. Você pode reutilizar a senha na mesma conta e servidor ou apagá-la pelo formulário.

## 3.28.2 — aviso de atualização

- Ao detectar uma nova versão, o Desktop mostra um pop-up com acesso à atualização e a opção de adiar.
- O aviso automático aparece uma vez por versão. O indicador e a consulta manual continuam acessíveis.

## 3.28.1 — conexão com Mobile e TV

- Corrige a inicialização da Conta Cobre. O Desktop volta a enviar presença, aprovar pedidos e validar permissões da biblioteca.
- O pareamento e a reprodução continuam usando o mesmo protocolo, inclusive com aplicativos de versões anteriores compatíveis.

## 3.28.0 — caminho do áudio

- O visor separa o arquivo de origem, a preparação, os efeitos, o motor do Cobre e o formato confirmado pelo WASAPI exclusivo.
- O modo compartilhado mostra a saída usada pelo navegador e distingue a taxa do motor da entrega gerenciada pelo Windows.
- O streaming informa o formato original e quando o Desktop preparou uma cópia FLAC para Android.

## 3.27.2 — revisão de metadados por edição

- Em Corrigir metadados, escolha uma edição do MusicBrainz e confira títulos, artistas, discos e números. A busca também aceita o link da edição e usa IDs já gravados em alguns arquivos.
- Confirme ou ajuste as associações e deixe as faixas ambíguas de fora. A fila pode reordenar as faixas corrigidas que ainda vão tocar.
- As correções ficam no Cobre e aparecem na biblioteca compartilhada. Os arquivos de áudio são preservados.
- A prévia carrega a lista completa apenas no seletor em uso. Uma falha numa busca complementar mantém as edições já encontradas.

## 3.26.0 — troca de aparelho pelo Cobre Connect

- Em Conexões, use Enviar ou Trazer para mover a fila e a posição entre aparelhos ligados à mesma biblioteca.
- O destino confirma que a faixa está pronta antes de a origem pausar. A conexão do Connect tenta se restabelecer após falhas temporárias.
- A transferência exige o Cobre Server 1.8.0 e clientes compatíveis.

## 3.25.0 — biblioteca por edição e disco

- A biblioteca agrupa coletâneas pelo artista do álbum e ordena faixas pelo disco e número. O Desktop aproveita pastas como CD 2 quando a faixa está sem a tag de disco.
- Edições em pastas diferentes ficam separadas. O Mobile e a TV recebem esses dados pelo catálogo existente, preservando os IDs das faixas e sem compartilhar os caminhos dos arquivos.
- A lista de álbuns mais ouvidos conta as reproduções por faixa da edição.

## 3.24.0 — Cobre Connect no Desktop

- **Conexões** reúne celular e TV da mesma Conta Cobre e mostra o que está tocando em cada aparelho.
- Pause, retome e pule faixas na fila de cada aparelho. O painel aguarda a confirmação do aparelho antes de liberar o próximo comando.
- Requer o Server 1.7.0, o Mobile 0.51.0 ou a TV 0.23.0-rc.1 para receber comandos.

## 3.23.0 — taxa automática no DAC e aviso de atualização

- O WASAPI exclusivo acompanha a taxa da faixa quando a saída aceita. Em DSD, acompanha a taxa do PCM preparado pelo Cobre. O menu **Saída de áudio** também permite fixar a taxa do motor.
- O visor do caminho do áudio mostra a taxa efetiva e sinaliza quando o DAC usa uma taxa alternativa. A reprodução continua se a taxa original for recusada e houver uma taxa compatível.
- Faixas da mesma taxa reutilizam o motor e a saída. Ao alternar taxas, a transição espera a próxima configuração. Durante a pausa, o envio de PCM fica suspenso quando a simulação de vinil está desligada.
- A barra lateral indica **Atualização disponível**. O aviso abre as notas e a opção de baixar. Consultas automáticas e manuais próximas reaproveitam o resultado.
- Teste físico no DAC USB NICEHCK com 44,1, 48, 96, 192 e 384 kHz a 24 bits, passagem automática de faixa e opção de taxa fixa. Para DSD convertido, o driver recusou 176,4 kHz e aceitou 192 kHz como alternativa.

## 3.22.0 — caminho do áudio, conversão e biblioteca

- O visor **Caminho do áudio** abre pelo selo de formato no player ou pelo menu de saída. Mostra a origem, a preparação em FLAC quando necessária, a conversão de taxa, os ajustes do Cobre e a saída ativa. Em WASAPI exclusivo, mostra o dispositivo e o formato aceito pelo driver.
- A preparação de ALAC, DSD e outros formatos compatíveis exibe progresso e pode ser cancelada sem pular a faixa. Pressionar Tocar inicia uma nova tentativa. Outras sessões que usam a mesma conversão continuam normalmente.
- IDs persistentes para catálogo, capas, streaming e controle remoto. A migração preserva os números da biblioteca atual. Reanalisar a pasta, reordenar faixas ou adicionar arquivos mantém os IDs existentes.
- WASAPI exclusivo validado em duas saídas físicas a 44,1 kHz. O DAC USB NICEHCK aceitou PCM de 24 bits e a saída HDMI LG aceitou PCM de 16 bits. Os testes usaram volume zerado e conferiram reprodução ALAC, avanço na faixa, bloqueio de segunda abertura e liberação do dispositivo.

## 3.21.2 — DSD, DSF, DFF e identificação MQA

- DSD64 a DSD512 em DSF e DFF usa uma cópia FLAC com PCM de 24 bits e 176,4 kHz. O original fica intacto e a saída segue a taxa do motor.
- Arquivos MQA sinalizados por nome ou metadados aparecem como MQA e tocam o áudio base. O teste usou FLAC com sinalização simulada.
- A reanálise roda em lotes fora do caminho síncrono de leitura de pastas. Uma pasta indisponível preserva o catálogo anterior.
- A letra antiga sai da tela ao trocar de faixa. Consultas online de letras, capas e metadados têm limite de espera.
- Testes e pendências da revisão em docs/REVISAO-DESKTOP-3.21.2.md.

## 3.21.1 — saída exclusiva e disponibilidade do dispositivo

- Inclui o WASAPI exclusivo da 3.21.0.
- Se outro aplicativo também impedir a reabertura compartilhada, o painel indica saída indisponível e permite escolher outro dispositivo.
- Escolher uma saída compartilhada atualiza o estado exibido pelo painel.

## 3.21.0 — saída WASAPI exclusiva no Windows

- Saída de áudio oferece WASAPI exclusivo com seleção do dispositivo. O estado mostra taxa, bits e formato aceitos pelo driver.
- Enquanto ligado, o Cobre reserva a saída escolhida e envia o áudio por um processo nativo do Windows. O navegador usa destino silencioso durante esse percurso.
- O processamento mantém volume, equalizador, crossfeed e demais efeitos do Cobre. A taxa é a configurada no motor de áudio.
- Ao desativar, fechar o app ou recarregar a janela, o dispositivo é liberado. Recusa do driver e falha de processamento recuperam a saída compartilhada com aviso.
- Preferência e dispositivo ficam salvos e acompanham o backup. O modo salvo é ativado ao iniciar a reprodução.
- Validado no Electron e numa saída virtual do Windows a 44,1 kHz / PCM 24 bits, incluindo bloqueio de segunda abertura, avanço em ALAC e liberação da saída. Outros dispositivos dependem dos formatos e permissões do driver.
- Fontes do helper e instruções de compilação em native-src. Avisos de runtime distribuídos com o app.

## 3.20.3 — formatos para celular e TV

- Os clientes Android podem pedir áudio compatível. O Desktop prepara ALAC e formatos menos comuns em FLAC local, reaproveita a cópia e aceita avanço por posição. O arquivo original é preservado.

## 3.20.2 — posição de reprodução

- Inclui a correção da barra para MP3, ALAC e outros arquivos locais, além da atualização de segurança da dependência de empacotamento.

## 3.20.1 — posição de reprodução

- A barra permite avançar e voltar nas faixas locais, inclusive ALAC preparado pelo player. Uma mudança de posição também cancela a transição agendada para o fim da faixa.

## 3.20.0 — reprodução de formatos de áudio

- M4A com ALAC tem uma rota de reprodução por FLAC local. AAC usa a saída habitual, com uma segunda tentativa se o player recusar o arquivo.
- A biblioteca reconhece AIFF/AIFC, WMA, APE, WavPack, DSF/DFF, CAF, TTA e Musepack. A preparação ocorre em outro processo e a cópia fica em cache para as próximas reproduções.
- O original é preservado. DSD é reproduzido em PCM. Arquivos protegidos por DRM e variantes não reconhecidas podem não tocar.

## 3.19.4 — reprodução dos aparelhos Cobre ID

- A lista da Conta Cobre mostra, junto ao estado de cada aparelho, a faixa e o artista informados pelo Mobile ou pela TV enquanto estão online.
- Os nomes são exibidos como texto simples. O Desktop não recebe nem guarda caminhos de arquivo, tokens ou áudio pelo estado compartilhado.
- Validação local: 28 testes passaram (26 aprovados e 2 ignorados por condição prevista); instalador Windows, ZIP portátil e pacote de atualização compilados.

## 3.19.3 — qualidade de áudio disponível na biblioteca da TV

- A API autorizada `/v1/library` agora inclui formato, codec quando disponível, bitrate, sample rate, profundidade de bits, lossless/Hi-Res e a especificação de qualidade já lida pelo Desktop.
- Arquivos M4A já indexados sem codec serão reanalisados no próximo reescaneamento para distinguir ALAC de AAC, sem forçar uma releitura completa da biblioteca.
- A resposta pública contém apenas metadados necessários ao player; caminho local, URL de arquivo e outros campos internos não são serializados.
- O Cobre TV mostra formato e qualidade reais da faixa atual, sem inferir esses dados quando a versão antiga do Desktop não os fornece.
- A projeção da API tem testes para FLAC Hi-Res, MP3 e ausência de metadados; resposta segue retrocompatível para clientes antigos.

## 3.19.2 — instruções claras para conectar a TV

- Atualiza a Conta Cobre para explicar o fluxo entre os três apps: leia o QR da TV no Mobile, depois aprove no Desktop o pedido de acesso à biblioteca.
- Remove a instrução antiga que dizia que a conexão da TV seria habilitada em uma etapa futura.

## 3.19.1 — aprovação mais perto da conexão

- O botão Conexões informa se há pedidos de acesso pendentes.
- Um atalho abre diretamente a Conta Cobre para permitir ou recusar esses pedidos.

## 3.19.0 — conexões em acesso direto

- Um novo botão Conexões fica sempre visível na barra lateral e abre a central de QR, rede local e Tailscale.
- A tela explica quais endereços copiar para o Mobile e que o Cobre Server precisa estar ativo; o Desktop envia a biblioteca e o áudio diretamente.
- O atalho de conexão foi removido das Preferências para evitar caminhos duplicados.

## 3.18.0 — conexão pela VPN Tailscale

- A janela Acesso remoto mostra o endereço Tailscale do Desktop junto ao endereço local, quando a VPN está ativa.
- A interface explica o uso do endereço VPN no Mobile e a aprovação pelo Cobre ID.
- O cliente Cobre ID aceita HTTP na rede local/VPN e HTTPS público; bloqueia HTTP em domínio público para proteger credenciais e tokens.
- Biblioteca e áudio seguem diretamente do Desktop ao Mobile pelo túnel Tailscale, sem relay nem porta aberta no roteador.
- Testes cobrem descoberta do endereço Tailscale e validação segura do endereço do Server.

## 3.17.1 — atualização dentro do app instala de verdade

- A atualização dentro do app baixava e verificava a versão nova, fechava o Cobre e não instalava nada. O instalador era lançado como um PowerShell sem console, e nesse modo o Windows PowerShell termina na hora, sem erro e sem executar o script. Isso valia para todas as versões anteriores.
- O instalador agora é aberto num console próprio, oculto, que continua rodando depois que o Cobre fecha.
- O Cobre só fecha depois que o instalador confirma que começou. Se ele não começar, aparece um aviso e o Cobre continua aberto.
- Antes de trocar os arquivos, o instalador espera todos os processos do Cobre terminarem e tenta a cópia de novo se o arquivo ainda estiver em uso.
- As notas mostradas depois da atualização ("O que mudou") não perdem mais os acentos.
- Um teste novo confirma que o instalador continua rodando depois que o processo que o abriu termina.
- **Instale esta versão uma vez pelo instalador ou pelo ZIP portátil.** As versões anteriores não conseguem concluir a atualização sozinhas; a partir da 3.17.1, as próximas chegam pelo app.
- Inclui contribuição de [@dilucas00](https://github.com/dilucas00).

## 3.17.0 — Preferências redesenhadas, cor da capa e cinema no tema claro

- Preferências com cara nova: lateral com ícones, título e frase de apoio em cada categoria e opções agrupadas em cartões. Em janelas estreitas, a lateral vira uma faixa de ícones.
- Aparência: o tema é escolhido por cartões com a miniatura do app (Escuro, Claro, Seguir o Windows), e Visualização da capa e Barra de tempo viraram blocos com desenho.
- Manutenção, Backup e Conta e conexões mostram cada ação como uma linha com ícone, título e descrição.
- Letras ganhou uma prévia que muda junto com o estilo e o tamanho escolhidos.
- As setas do teclado andam pelas categorias e pelas opções.
- Cor de destaque: a opção dinâmica agora se chama "Da capa" e mostra a capa atual. Sem música tocando, ela usa o cobre e avisa o que fazer, em vez de não mudar nada. Capas que o Windows não consegue ler, como WebP, também funcionam.
- Nova opção "Personalizada": escolha qualquer cor de destaque, e o segundo tom é gerado a partir dela.
- O modo cinema passa a seguir o tema: no claro, fundo papel e barra de vidro clara. O encarte, a análise de espectro e a capa ampliada continuam escuros.
- Os arquivos da interface não ficam mais em cache, para uma atualização nunca exibir estilos ou scripts antigos.
- Inclui contribuição de [@dilucas00](https://github.com/dilucas00).

## 3.16.0 — atualização automática restaurada e capa quadrada

- A atualização dentro do app voltou a funcionar. O pacote publicado nas versões 3.14.0 e 3.15.0 tinha caminhos inválidos no manifesto (por exemplo `12/node_modules/...`), gerados porque o script de empacotamento cortava os caminhos pelo tamanho da pasta temporária, que no GitHub Actions aparece em formato curto do Windows. O app recusava o pacote com "O pacote lista arquivos inválidos". Os caminhos agora são montados pelos nomes das pastas.
- O pacote `Cobre-Update-v…-x64.zip` passa a conter só o `app.asar`, único arquivo trocado em instalações pelo instalador ou pelo ZIP portátil. Como esse arquivo é aceito pelo atualizador de todas as versões desde a 3.6, instalações antigas (3.6 a 3.15) conseguem atualizar direto para esta versão, sem reinstalar. Antes, cada arquivo novo do app fazia as versões anteriores recusarem o pacote inteiro.
- Instalações descompactadas (sem `app.asar`) usam o novo pacote `Cobre-Update-Full-v…-x64.zip` a partir desta versão.
- Os testes do CI agora aplicam ao pacote gerado a mesma validação de manifesto que o app faz depois do download, impedindo a publicação de um pacote que o app recusaria.
- Na tela Tocando agora, a capa do álbum aparece quadrada, mostrando a arte inteira em vez de cortá-la num círculo.
- Na barra do player, o botão de saída de áudio (fone) fica depois do botão de som e equalizador, ao lado do volume.
- Inclui contribuição de [@dilucas00](https://github.com/dilucas00).

## 3.15.0 — recuperação quando uma faixa não pode ser lida

- Se o Chromium não conseguir abrir ou decodificar uma faixa, o player informa qual faixa falhou e tenta a próxima faixa da fila.
- Faixas que falharam são lembradas durante aquela reprodução para não criar um ciclo infinito quando a repetição está ligada. Se nenhuma faixa restante tocar, o app mostra uma mensagem para verificar o arquivo ou formato.
- A versão mantém a instalação e atualização existentes. A versão exibida pela interface continua sendo obtida do executável Electron.

## 3.14.0 — atualização confiável e manutenção do player

- O tempo total, a barra de busca e a transição entre faixas usam a duração lida dos metadados do arquivo quando o elemento de áudio do Chromium ainda não informa uma duração finita. Isso evita mostrar `0:00` durante a reprodução e mantém a navegação da faixa disponível.
- O app verifica atualizações automaticamente ao abrir, no máximo uma vez a cada 24 horas; quando encontra uma versão nova, mostra as notas e pede confirmação antes de baixar ou instalar.
- Se a API REST do GitHub retornar 403/429 por limite de consultas, o atualizador consulta o feed público de releases e valida o arquivo pelo checksum SHA-256 publicado.
- Antes de baixar, o atualizador verifica se o usuário pode gravar na pasta do aplicativo e explica como corrigir uma instalação em pasta protegida. A atualização mantém backup e recuperação existentes.
- Corrigida a lista segura do extrator para reconhecer `layout.js` e `theme.js`; as listas de validação JavaScript e extração PowerShell agora são comparadas por teste, evitando que uma versão aprovada pelo manifesto falhe ao ser extraída.
- Atualizado Electron de 45.3.4 para 45.4.1, incorporando correções da série estável mais recente na data desta versão.
- `npm test`: 21 testes passaram, incluindo a extração do ZIP incremental 3.14.0 pelo extrator real do app; `npm audit --audit-level=moderate`: zero vulnerabilidades.
- Publicada em [Cobre Desktop 3.14.0](https://github.com/bruncosta077-boop/Cobre/releases/tag/cobre-desktop-v3.14.0); [CI de publicação concluído](https://github.com/bruncosta077-boop/Cobre/actions/runs/45065209437). A release inclui instalador, ZIP portátil, pacote de atualização e checksums SHA-256.

## 3.13.0 — descoberta local para Mobile e TV

- Com o acesso remoto ativo e o Cobre ID conectado, o Desktop anuncia seu identificador e as versões de protocolo por mDNS na rede local.
- O anúncio não inclui endereço de acesso, token, chave LAN, conta ou senha. Mobile/TV ainda pedem uma concessão pelo Cobre Server e o Desktop precisa aprovar o aparelho.
- O anúncio é removido ao desligar o acesso remoto, sair da conta ou encerrar o aplicativo; falhas do mDNS não interrompem o servidor LAN existente.
- O Server continua coordenando conta e autorização; o áudio segue diretamente do Desktop para o cliente.
- `npm test` passou (13 testes), `npm audit` reportou zero vulnerabilidades e o GitHub Actions compilou/publicou os quatro artefatos no [run 44946779616](https://github.com/bruncosta077-boop/Cobre/actions/runs/44946779616).
- Instalador, ZIP portátil, atualizador interno e checksums estão em [Cobre Desktop 3.13.0](https://github.com/bruncosta077-boop/Cobre/releases/tag/cobre-desktop-v3.13.0). O build local confirmou os mesmos nomes de pacote; binários de lançamento são reconstruídos no CI e não têm assinatura digital de código.

## 3.12.2 — versão exibida pelo próprio aplicativo

- A tela Sobre, o rodapé das configurações e o diagnóstico agora consultam a versão real do executável Electron, eliminando divergência entre o programa instalado e o número mostrado na interface.

## 3.12.1 — correção do atualizador interno

- Corrigida a extração segura do pacote de atualização para aceitar os arquivos de fonte e estilos locais introduzidos na interface 3.11.
- O pacote continua limitado aos caminhos explicitamente permitidos e valida o manifesto antes de instalar.
- Usuários na versão 3.12.0 devem instalar esta versão pelo instalador/ZIP uma vez; as próximas atualizações internas passam a funcionar normalmente.

## 3.12.0 — diagnóstico de acesso remoto

- Corrigido o erro que mascarava falhas de autorização do Cobre ID como HTTP 503 genérico.
- Permissões expiradas ou revogadas agora retornam HTTP 401; escopos insuficientes retornam HTTP 403; falhas reais de comunicação com o Cobre ID permanecem HTTP 503 com códigos específicos.
- A resposta continua sem expor tokens, credenciais ou mensagens internas.
- Inclui cobertura automatizada para autorização expirada, revogada, sem escopo e servidor indisponível.
- Esta correção permite ao Cobre Mobile indicar a ação adequada e solicitar novo pareamento por QR quando necessário.

## 3.11.0 — nova experiência visual

- Repaginada a interface com a identidade visual Cobre, navegação lateral e controles de reprodução reunidos numa barra inferior.
- Criada a tela “Tocando agora”, usada também nos modos de tela cheia e cinema.
- Preferências organizadas por categorias; controles de áudio reunidos no painel Som, com curva visual do equalizador.
- Adicionada opção de tema claro, além dos temas escuro e conforme o Windows.
- Fonte e estilos incluídos localmente para manter a mesma aparência sem depender de recursos externos.
- Reformuladas as janelas da Conta Cobre, mini player e controle remoto; os pedidos para permitir ou recusar acesso ao Desktop continuam disponíveis na tela da conta.
- Corrigido o pacote de atualização interno para incluir e aceitar o novo layout, estilos e fontes.
- Inclui contribuição de [@dilucas00](https://github.com/dilucas00).

## 3.10.0 — pareamento seguro por QR

- O painel Acesso remoto gera um QR curto com endereço local e identidade do Desktop, sem incluir senha, chave compartilhada ou token.
- O Cobre Mobile lê o QR, solicita acesso pelo Cobre ID e guarda o endereço local somente depois da aprovação explícita no Desktop.
- A biblioteca, as capas, o estado do player, os comandos e o áudio continuam usando as rotas autenticadas por cabeçalho `Authorization`; o Cobre Server não retransmite as músicas.
- Ler o QR descobre o endereço local automaticamente; o QR expira em cinco minutos e pode ser renovado na tela. O endereço manual continua como alternativa se o scanner não estiver disponível.
- O fluxo antigo de chave LAN permanece por compatibilidade com clientes anteriores; ele não é usado pelo novo pareamento Cobre ID.
- Inclui [@dilucas00](https://github.com/dilucas00).

## 3.9.0 — base de acesso Cobre ID por aparelho

- Conta Cobre mostra solicitações recebidas de Mobile/TV e permite aprovar ou recusar cada aparelho.
- Presença do Desktop informa quando o host de acesso remoto está ativo.
- Acrescentadas rotas locais protegidas por concessões Cobre ID: biblioteca, capas, áudio com `Range`, estado do player e comandos de reprodução/volume/busca.
- O Desktop valida a concessão no Cobre Server e guarda a validação positiva por até 5 segundos; indisponibilidade do serviço falha fechada para as rotas protegidas.
- O contrato novo não remove ainda as rotas antigas de chave compartilhada. O Mobile precisa migrar para o contrato protegido antes de desativar o caminho legado.
- Atualizador interno e pacote incremental incluem o novo módulo de autorização.
- A validação local e o build de distribuição ainda estão em andamento; não é release publicada.

## 3.8.0 — transmissão local mais robusta

- O acesso remoto agora trata corretamente faixas de bytes, incluindo pedidos parciais, sufixos, intervalos abertos e posições inválidas. Isso melhora seek e retomada ao transmitir áudio para o Mobile.
- Adicionado suporte a `HEAD`, respostas HTTP `416` para intervalos inválidos e encerramento correto do fluxo quando a conexão cai.
- Mantidos os controles de segurança existentes: endereço local com chave, HTTP privado e sem redirecionar a chave para outro host.
- Corrigido o pacote de atualização interno para incluir o novo módulo de faixa de bytes.
- Inclui [@dilucas00](https://github.com/dilucas00).

## 3.7.0 — preferências recuperáveis

- Corrige a migração das configurações salvas antes da troca para o protocolo seguro `cobre://app`.
- Guarda uma cópia local automática das preferências no perfil do usuário e restaura chaves ausentes ao iniciar.
- Adiciona exportação/importação manual de configurações; o arquivo não inclui senha nem token Cobre ID.
- A conta continua armazenada separadamente, criptografada pelo Windows; playlists, biblioteca e dados locais permanecem no perfil do usuário durante atualizações normais.
- Inclui [@dilucas00](https://github.com/dilucas00).

## 3.6.0 — 2026-11-20

- Atualizado `music-metadata` para 12.7.0, corrigindo avisos de segurança no processamento de arquivos ASF, ID3, APE e EBML.
- Atualizado `electron-builder` para 26.18.1 e aplicado override seguro de `minimatch` 11.0.9.
- Janela “Sobre” agora cita as contribuições de [@dilucas00](https://github.com/dilucas00).
- Versão enviada ao Cobre ID é lida do próprio `package.json` para evitar divergência.
- `webSecurity` permanece ativo nas janelas principal, mini player e Cobre ID; arquivos locais são servidos por protocolo `cobre://` com lista explícita, CSP, navegação e popups bloqueados.
- Atualizador interno agora troca o `app.asar` em instalações empacotadas e atualiza os arquivos e dependências de produção em instalações portáteis descompactadas. Confere SHA-256, manifesto e caminhos, cria backup e tenta restaurar em falha.
- A versão 3.5 não consegue aplicar este pacote com o próprio atualizador antigo; instale a 3.6 uma vez pelo instalador ou ZIP portátil. A partir da 3.6, a atualização interna está habilitada.
- `npm audit` não encontrou vulnerabilidades conhecidas; build Windows, pacote de atualização e inicialização do app foram verificados.

## 3.5.0 — 2026-11-19

- Interface reorganizada e refinamentos no mini player e nos controles.
- Busca e exibição de informações dos encartes aprimoradas.
- Atualização dentro do app disponível na edição portátil compatível, com notas e verificação SHA-256.
- Pacotes Windows x64: instalador, ZIP portátil e pacote de atualização.
- Tela “Sobre” identifica Bruno C S Moraes, as contribuições de @dilucas00 e a assistência do Claude.
- Créditos: Bruno C S Moraes, com contribuição de [@dilucas00](https://github.com/dilucas00).

### Compatibilidade

O atualizador da versão 3.5 não consegue substituir um `app.asar`; a versão 3.6 corrige isso para as próximas atualizações. A 3.6 também aceita instalações portáteis descompactadas. O executável não está assinado digitalmente pelo Windows.

## Histórico anterior

Versões anteriores e downloads: [releases do Cobre Desktop](https://github.com/bruncosta077-boop/Cobre/releases).
