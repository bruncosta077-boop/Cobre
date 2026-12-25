'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { playlistFiles } = require('./track-ids');
const { decode, format, parse, match } = playlistFiles;

const library = [
  { path: 'D:\\Músicas\\Ângela Maria\\Babalu.flac', title: 'Babalu', artist: 'Ângela Maria', dur: 180.4 },
  { path: 'D:\\Músicas\\Banda\\01 Início.mp3', title: 'Início', artist: 'Banda', dur: 200 },
  { path: 'E:\\Outro\\01 Início.mp3', title: 'Início', artist: 'Banda', dur: 200 },
  { path: 'E:\\Outro\\Ao vivo.mp3', title: 'Início', artist: 'Banda', dur: 320 },
];

test('exportar e importar devolve as mesmas faixas na mesma ordem, inclusive de outro disco', () => {
  const chosen = [library[3], library[0], library[2]];
  const text = format('Favoritas', chosen, 'D:\\Músicas', path.win32);
  assert.match(text, /^#EXTM3U\r\n#PLAYLIST:Favoritas\r\n#EXTINF:320,Banda - Início\r\nE:\\Outro\\Ao vivo\.mp3\r\n/);
  assert.match(text, /\r\nÂngela Maria\\Babalu\.flac\r\n/);
  const read = parse('\uFEFF' + text, 'D:\\Músicas', path.win32);
  assert.equal(read.name, 'Favoritas');
  assert.deepEqual(match(read.entries, library, path.win32), { paths: chosen.map((t) => t.path), missing: [], ambiguous: [] });
});

test('encontra a faixa pelo título quando a pasta mudou e separa ausentes de ambíguas', () => {
  const { entries } = parse([
    '#EXTM3U', '#EXTINF:181,Angela Maria - Babalu', 'X:\\velho\\babalu.mp3',
    '#EXTINF:320,Banda - Início', 'X:\\velho\\faixa.mp3',
    '#EXTINF:200,Banda - Início', 'X:\\velho\\qualquer.mp3',
    '#EXTINF:90,Ninguém - Nada', 'X:\\velho\\nada.mp3',
    'https://radio.example/stream',
  ].join('\n'), 'C:\\', path.win32);
  assert.deepEqual(match(entries, library, path.win32), {
    paths: [library[0].path, library[3].path],
    missing: ['Ninguém - Nada', 'https://radio.example/stream'],
    ambiguous: ['Banda - Início'],
  });
});

test('aceita caminhos relativos, file:// e maiúsculas diferentes no Windows', () => {
  const { entries } = parse('ângela maria\\BABALU.flac\nfile:///D:/M%C3%BAsicas/Banda/01%20In%C3%ADcio.mp3\nfile://%zz\n', 'D:\\Músicas', path.win32);
  const result = match(entries, library, path.win32);
  assert.deepEqual(result.paths, [library[0].path, library[1].path]);
  assert.equal(result.missing.length, 1);
});

test('lê arquivos .m3u antigos em Windows-1252', () => {
  assert.equal(decode(Buffer.from('In\u00edcio', 'latin1')), 'Início');
  assert.equal(decode(Buffer.from('Início', 'utf8')), 'Início');
});
