# Revisão do Cobre Desktop 3.21.2

| Área | O que foi conferido |
| --- | --- |
| Biblioteca | Busca de arquivos DSF, DFF, DSD e MQA; leitura de metadados; reanálise com pasta indisponível e preservação do catálogo. |
| Reprodução | DSF e DFF em DSD64, DSD128, DSD256 e DSD512 em instância isolada do Electron. Testes de M4A/AAC, M4A/ALAC, duração e intervalos de bytes. |
| MQA | Reconhecimento por nome ou metadados e reprodução do áudio base de FLAC de teste. As amostras tinham sinalização simulada. |
| Saída de áudio | Testes do transporte PCM e do controle exclusivo. O modo exclusivo aplica a taxa do motor de áudio. |
| Letras, capas e metadados online | Revisão da troca de faixa e dos pedidos a serviços externos. Letras antigas somem ao iniciar uma consulta e os pedidos têm limite de espera. |
| Conta, rede e publicação | Testes existentes de descoberta, pareamento, permissões, catálogo e atualização. Auditoria das dependências e validação dos pacotes Windows. |
| Interface e controles | Revisão dos fluxos de reprodução, fila, biblioteca, preferências e cinema. Verificações de reprodução e abertura no Electron. |

## Próximos pontos

1. **Caminho do áudio.** Mostrar separadamente formato da faixa, conversão, taxa do motor e formato aceito pelo dispositivo. Validar WASAPI em DAC USB, HDMI e Bluetooth.
2. **Preparação de faixas longas.** Exibir progresso e cancelamento para DSD e outros formatos que precisam de cache. Medir o tempo de abertura a frio com álbuns completos.
3. **Identidade das faixas no streaming.** O catálogo ainda usa índices que podem mudar após uma reanálise. Implementar identificadores estáveis antes de sincronizar favoritos e playlists entre aparelhos.
4. **Regressões da interface.** Automatizar fila, atalhos, mini player, modo cinema, painel de conta e restauração do backup. O conjunto atual cobre mais o motor e as APIs do que a navegação.
5. **Formatos em hardware.** DSD nativo e DoP exigem um caminho de saída próprio e ensaio com DAC compatível. A reprodução MQA em áudio base está disponível, e o desdobramento integral depende de integração específica. Falta conferir uma faixa MQA autenticada.

