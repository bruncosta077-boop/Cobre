<div align="center">

  <img src="docs/images/cobre-logo-dark.svg" alt="Logo do Cobre" width="210">

  <h1>Cobre Desktop</h1>
  <p>Reprodutor de música local para Windows</p>
  <p><strong>Versão atual: 3.44.1</strong></p>
</div>

Desenvolvimento principal: Bruno C S Moraes · Contribuição ao projeto: [@dilucas00](https://github.com/dilucas00).

## Downloads

- [Release mais recente](https://github.com/bruncosta077-boop/Cobre/releases/latest): instalador, ZIP portátil, atualizações e checksums.
- [Histórico de versões](CHANGELOG.md)

## Sobre o projeto

O Cobre organiza e reproduz uma biblioteca de música local. Letras podem ser consultadas no LRCLIB; a busca seleciona resultados por título, artista, álbum e duração e evita tratar falhas temporárias como ausência definitiva de letra.

O Desktop também pode compartilhar a biblioteca e o áudio diretamente com Mobile e TV após autorização. O Server coordena conta e permissões; não armazena nem retransmite os arquivos de áudio.

## Atualizações e dados

O aplicativo verifica atualizações ao abrir e também permite consulta manual em **Preferências → Manutenção → Atualizar Cobre**. Antes do download, mostra as notas da versão e valida o pacote. Atualizações normais preservam preferências e biblioteca no perfil do Windows.

## Compilar

Requer Node.js e npm:

```powershell
npm install
npm test
npm run dist
```

O instalador e o ZIP são gerados em `release/`.

## Licença

O código é proprietário e publicado para inspeção. Consulte [LICENSE](LICENSE); componentes de terceiros mantêm seus próprios termos. O histórico de alterações fica em [CHANGELOG.md](CHANGELOG.md).
