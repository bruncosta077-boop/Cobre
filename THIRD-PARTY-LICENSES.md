# Licenças de terceiros — Cobre Desktop

O código do Cobre é proprietário; consulte [LICENSE](LICENSE). Este inventário separa os componentes do aplicativo das dependências de terceiros e ferramentas de build.

## Dependências diretas

| Componente | Versão declarada | Licença indicada pelos metadados do pacote |
| --- | --- | --- |
| bonjour-service | 1.4.4 | MIT |
| music-metadata | 12.7.0 | MIT |
| qrcode | 1.5.4 | MIT |
| Electron | 45.4.1 | MIT; o pacote também contém avisos de componentes Chromium e demais terceiros |
| electron-builder | 26.18.1 | MIT |
| cobre-audio | 1.0.3 | Componente local privado do projeto, não um pacote público de terceiro; o aviso proprietário do Cobre se aplica |

O pacote local cobre-audio é marcado como privado no manifesto distribuído junto ao arquivo vendor. O runtime MinGW-w64 contém avisos próprios em [exclusive-runtime-license.txt](exclusive-runtime-license.txt).

## Dependências transitivas

package-lock.json registra o grafo npm travado e os identificadores de licença disponíveis nos metadados de cada pacote. Na revisão da versão 3.44.1, os registros incluíam MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, BlueOak-1.0.0, Python-2.0, 0BSD e licenças alternativas indicadas como WTFPL/MIT/ISC. Esses metadados são uma trilha de auditoria, não substituem os avisos e textos de licença fornecidos por cada pacote incluído no build.

Ao atualizar dependências, confira os novos registros do lockfile e preserve os avisos upstream exigidos pelos termos de redistribuição. Este documento não concede licença sobre o código do Cobre.
