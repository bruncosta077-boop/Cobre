# Saída WASAPI exclusiva

O processo separado recebe PCM estéreo do AudioWorklet do Cobre. Ele usa AUDCLNT_SHAREMODE_EXCLUSIVE, consulta o formato aceito na taxa do motor e reserva somente o dispositivo escolhido. O navegador muda para o destino silencioso enquanto essa saída está ativa.

O modo mantém o volume e os efeitos do aplicativo. Por padrão, o Cobre abre o AudioContext e o WASAPI na taxa da faixa. Se o driver recusar essa taxa, o Cobre tenta uma taxa alternativa e informa a conversão. A opção de taxa fixa usa a taxa do motor configurada no painel de áudio. Para DSD, o motor segue a taxa do PCM preparado pelo decodificador.

Para reproduzir o binário Windows x64, use w64devkit 2.11.0 no PATH.

~~~sh
g++ native-src/exclusive-output.cpp -std=c++17 -O2 -static -municode -o cobre-exclusive.exe -lole32 -luuid -lavrt
node scripts/pack-exclusive.cjs cobre-exclusive.exe
~~~

O binário fica comprimido em exclusive-output.gz e é conferido por SHA-256 antes de ser extraído para audio-output no perfil do usuário. O arquivo exclusive-runtime-license.txt contém os avisos do runtime MinGW. A fonte do helper é parte deste repositório.

O fechamento do aplicativo, a navegação da janela principal e a desativação do modo encerram o processo e liberam o dispositivo. Se o driver recusar a abertura, o aplicativo recupera a saída compartilhada e informa o erro.

