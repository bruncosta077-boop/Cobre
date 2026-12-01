# Decodificador de áudio do Cobre Desktop

O pacote em `vendor` inclui um executável separado do FFmpeg para Windows x64, sem rede, comprimido para distribuição. A interface usa caminhos de arquivos locais e pede ao processo FFmpeg a primeira faixa de áudio em FLAC. O arquivo de origem fica intacto. A licença do binário consta em COPYING.LGPLv2.1.

## Reproduzir a compilação

Use [FFmpeg n8.1.4, commit b591b1f](https://github.com/FFmpeg/FFmpeg/tree/b591b1fc0f69af869a2462963b96ef8aeeb456b6) e [w64devkit x64 2.11.0](https://github.com/skeeto/w64devkit/releases/tag/v2.11.0). Extraia o código-fonte original, coloque o diretório bin do compilador no PATH e execute no shell do w64devkit:

```sh
sh configure --disable-autodetect --disable-network --disable-everything --disable-ffprobe --disable-doc --disable-debug --disable-x86asm --enable-small --enable-ffmpeg --enable-protocol=file --enable-demuxer=mov,aac,aiff,asf,ape,wv,dsf,iff,tta,caf,mpc,mpc8,flac,ogg,mp3,wav,ac3,eac3,dts,matroska,amr,au,tak,oma --enable-decoder=alac,aac,flac,wavpack,ape,wmav1,wmav2,wmapro,wmalossless,dsd_lsbf,dsd_msbf,dsd_lsbf_planar,dsd_msbf_planar,dst,tta,mpc7,mpc8,pcm*,adpcm*,mp3,mp2,vorbis,opus,ac3,eac3,dca,amrnb,amrwb,tak,atrac3,atrac3p --enable-parser=aac,aac_latm,flac,mpegaudio,ac3,dca,opus,vorbis --enable-encoder=flac --enable-muxer=flac --enable-filter=aformat,aresample,anull --target-os=mingw32 --arch=x86_64 --cc=gcc --disable-w32threads --enable-w32threads
make -j8 ffmpeg.exe
```

No repositório do Cobre, execute `node scripts/pack-audio.cjs CAMINHO_DO_FFMPEG_EXE` com o binário compilado. A distribuição usa `npm ci` com o pacote local fixado no package-lock.json. Ao substituir o pacote, atualize a versão e a integridade da dependência no lockfile.
