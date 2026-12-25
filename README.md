<div align="center">

  <img src="docs/images/cobre-logo-dark.svg" alt="Logo do Cobre" width="210">

  <h1>Cobre Desktop</h1>
  <p>Reprodutor de música local para Windows</p>
  <p><strong>Versão do código: 3.47.0</strong></p>
</div>

Desenvolvimento principal: Bruno C S Moraes · Contribuição ao projeto: [@dilucas00](https://github.com/dilucas00).

## Downloads

- [Release mais recente](https://github.com/bruncosta077-boop/Cobre/releases/latest): instalador, ZIP portátil, atualizações e checksums.
- [Histórico de versões](CHANGELOG.md) · [Roadmap](ROADMAP.md)

## Sobre o projeto

O Cobre organiza e reproduz uma biblioteca de música local. A letra vem do arquivo .lrc ou .txt, das tags ou do [LRCLIB](https://lrclib.net), com preferência para a sincronizada; dá para trocar a letra e ajustar o tempo. Ano, gênero e capa que faltarem podem ser completados pelo MusicBrainz e pelo Cover Art Archive, sem alterar os arquivos.

Playlists podem ser exportadas e importadas em M3U8, na tela **Playlists**.

O Desktop também pode compartilhar a biblioteca e o áudio diretamente com Mobile e TV após autorização. O Server coordena conta e permissões; não armazena nem retransmite os arquivos de áudio.

## O que mudou na 3.47.0

- **Temporizador para dormir** na barra do player.
- **Controles de mídia do Windows** com faixa, capa e botões.
- **Músicas repetidas:** encontra cópias e esconde as que você escolher, sem apagar arquivos.

## O que mudou na 3.46.0

- **Volume igual entre as músicas:** por música ou por álbum, com a marca do arquivo ou com a medição do próprio Cobre. Fica em **Som** e vem desligado.
- **Last.fm:** o que você ouve sem internet é guardado e enviado depois.
- **Músicas novas:** o que você copia para a pasta aparece sem reabrir o Cobre.

## O que mudou na 3.45.0

- **Memória:** cerca de metade do uso ao percorrer a biblioteca e menos ainda com o Cobre na bandeja. As medidas estão no [roadmap](ROADMAP.md).
- **Letras:** o Cobre compara o arquivo, as tags e o LRCLIB e prefere a sincronizada. Dá para escolher outra e ajustar o tempo.
- **Metadados:** ano, gênero e capa que faltam vêm do MusicBrainz, do Cover Art Archive e do Deezer, só quando o álbum confere.
- **Playlists:** importação e exportação em M3U8.
- **Segurança dos dados:** playlists, notas e histórico resistem a um desligamento no meio da gravação.

A lista completa está no [histórico de versões](CHANGELOG.md).

## Ecossistema Cobre

| Aplicativo | Papel |
| --- | --- |
| **Cobre Desktop** (este repositório) | Biblioteca e reprodução no Windows; compartilha o áudio com aparelhos autorizados. |
| [Cobre Server](https://github.com/bruncosta077-boop/Cobre-Server) | Conta Cobre ID, autorização, presença e Connect. Não armazena nem retransmite áudio. |
| [Cobre Mobile](https://github.com/bruncosta077-boop/Cobre-Mobile) | Player Android para as músicas do celular e do Desktop. |
| [Cobre TV](https://github.com/bruncosta077-boop/Cobre-TV) | Player para Android TV e Google TV. |

## Atualizações e dados

O aplicativo verifica atualizações ao abrir e também permite consulta manual em **Preferências → Manutenção → Atualizar Cobre**. Antes do download, mostra as notas da versão e valida o pacote. Atualizações normais preservam preferências e biblioteca no perfil do Windows.

## Compilar

Requer Windows x64 e Node.js 22.13 ou posterior:

```powershell
npm ci
npm start      # abre o aplicativo em modo de desenvolvimento
npm test
npm run dist   # gera o instalador e o ZIP em release/
```

Rode `npm ci` antes dos testes: o decodificador `cobre-audio` é instalado a partir de `vendor/`. Os testes que dependem do Windows são pulados em outros sistemas.

## Licença

O código é proprietário e publicado para inspeção. Consulte [LICENSE](LICENSE), o [inventário de licenças de terceiros](THIRD-PARTY-LICENSES.md) e o [histórico de alterações](CHANGELOG.md).
