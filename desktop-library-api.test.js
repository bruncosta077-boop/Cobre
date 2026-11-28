'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { publicLibraryTrack } = require('./desktop-library-api');

test('publishes audio quality metadata and excludes local file paths', () => {
  const result = publicLibraryTrack({
    path: 'C:\\Users\\Bruno\\Music\\secret.flac', url: 'file:///secret.flac',
    title: 'Faixa', artist: 'Artista', album: 'Álbum', fmt: 'flac', codec: 'FLAC',
    year: 1984, genre: 'Rock', dur: 241.3, no: 4, spec: '24 bit · 96 kHz',
    sr: 96000, bits: 24, hi: true, hr: true,
  }, 17);

  assert.deepEqual(result, {
    id: 17, title: 'Faixa', artist: 'Artista', album: 'Álbum', year: 1984,
    genre: 'Rock', durationSeconds: 241, trackNumber: 4, format: 'FLAC', codec: 'FLAC',
    bitrateKbps: 0, sampleRateHz: 96000, bitDepth: 24, lossless: true, hiRes: true,
    qualitySpec: '24 bit · 96 kHz',
  });
  assert.equal(JSON.stringify(result).includes('secret'), false);
  assert.equal(Object.hasOwn(result, 'path'), false);
  assert.equal(Object.hasOwn(result, 'url'), false);
});

test('derives lossy bitrate from the persisted scan cache and bounds bad values', () => {
  const result = publicLibraryTrack({ fmt: 'mp3', spec: '320 kbps', dur: -1, sr: Infinity, bits: 'NaN' }, 0);
  assert.equal(result.format, 'MP3');
  assert.equal(result.codec, 'MP3');
  assert.equal(result.bitrateKbps, 320);
  assert.equal(result.durationSeconds, 0);
  assert.equal(result.sampleRateHz, 0);
  assert.equal(result.bitDepth, 0);
});
