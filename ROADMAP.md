# Roadmap do Cobre Desktop

Atualizado em 2026-12-25. As notas de cada versão ficam no [histórico](CHANGELOG.md); a visão dos quatro aplicativos, em [Estado do ecossistema](https://github.com/bruncosta077-boop/Cobre-Server/blob/main/docs/ESTADO-ECOSSISTEMA.md).

## Feito na 3.47.0

| Área | O que mudou |
| --- | --- |
| Reprodução | Temporizador para dormir, por tempo ou no fim da faixa. |
| Windows | Faixa, capa e botões nos controles de mídia do sistema. Conferido em um Windows do GitHub: cada tecla age uma vez. |
| Biblioteca | Localizador de músicas repetidas, sem apagar arquivos. |

## Feito na 3.46.0

| Área | O que mudou |
| --- | --- |
| Volume | Volume igual por música ou por álbum. Usa a marca do arquivo ou a medição feita durante a reprodução. |
| Last.fm | Fila em disco: a audição só sai depois da confirmação, então ficar sem internet não perde nada. |
| Biblioteca | A pasta é acompanhada enquanto o Cobre está aberto, sem interromper a fila nem a tela. |

A medição de volume foi comparada com a do FFmpeg no mesmo áudio: −10,4 contra −10,3 LUFS. O uso de memória não aumentou no teste da 3.45.0.

## Feito na 3.45.0

| Área | O que mudou |
| --- | --- |
| Memória | Miniaturas na grade, capas liberadas com a janela escondida e fila carregada aos poucos. |
| Processador | Nada é desenhado com a janela minimizada ou na bandeja. Antes, a tela continuava a 60 quadros por segundo. |
| Letras | Arquivo, tags e LRCLIB comparados entre si; escolha manual e ajuste de tempo por música. |
| Metadados | Preenchimento de ano e gênero com opção de desfazer; capa automática só quando álbum e artista conferem. |
| Playlists | Importação e exportação em M3U8. |
| Dados | Gravação segura de playlists, notas, histórico e ajustes. |
| Atualização | Corrigido o pacote de instalações descompactadas, que saiu incompleto na 3.44.1. |

### Medidas de memória

Biblioteca de teste com 6.000 faixas e 600 álbuns, capas de 1.000 px, soma de todos os processos do Cobre:

| Situação | Antes | Depois |
| --- | --- | --- |
| Biblioteca aberta | 393 MB | 387 MB |
| Depois de percorrer todos os álbuns | 966 MB | 423 MB |
| Tocando, com a fila aberta | 839 MB | 434 MB |
| Janela escondida, tocando | 805 MB | 323 MB |

Medido em Linux, sem placa de vídeo. No Windows os números serão outros.

## A validar

- Usar a 3.47.0 em um computador com Windows: atualização por cima, letras, capas e uso de memória no Gerenciador de Tarefas.
- Na 3.46.0: volume igual na saída exclusiva, envio real ao Last.fm e pasta em unidade de rede ou pendrive.
- Conferir a busca de letras e metadados com uma biblioteca real. Os testes usaram respostas simuladas do LRCLIB e do MusicBrainz.

## Próximas ideias

- Identificar músicas sem tags pelo som (AcoustID). Precisa de uma chave gratuita do serviço.
- Reduzir os cerca de 300 MB do aplicativo recém-aberto. A maior parte é do Electron.
