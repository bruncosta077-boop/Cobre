'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { albumRepair: { matchEdition, overlayTrackMetadata, releaseId, trackHint } } = require('./desktop-library-api');

test('recognizes only canonical MusicBrainz release links', () => {
  const id = '35c63df8-a58f-4b97-9e2f-2b8a3085c239';
  assert.equal(releaseId(id.toUpperCase()), id);
  assert.equal(releaseId('https://musicbrainz.org/release/' + id + '/'), id);
  assert.equal(releaseId('https://musicbrainz.org/recording/' + id), '');
  assert.equal(releaseId('https://example.test/release/' + id), '');
});

test('uses recording IDs and leaves ambiguous durations open', () => {
  const recordingId = 'recording-a';
  const files = [
    { title: 'Faixa 1', fileName: '01', lengthMs: 151000, recordingId },
    { title: 'Faixa 2', fileName: '02', lengthMs: 227000 },
  ];
  const releases = [
    { title: 'A', disc: 1, number: 1, lengthMs: 150500, recordingId },
    { title: 'B', disc: 1, number: 2, lengthMs: 226800 },
    { title: 'Bonus', disc: 2, number: 1, lengthMs: 227400 },
  ];
  assert.deepEqual(matchEdition(files, releases), { 0: 0 });
  assert.deepEqual(matchEdition([{ ...files[1], disc: 2, number: 1 }], releases), { 0: 2 });
  assert.equal(trackHint('Disc 02 - 01 - Coração'), 'coracao');
});

test('shared metadata changes cannot change the media identity', () => {
  const source = { id: 17, path: '/music/file', url: 'cobre://audio/x', artist: 'Guest', disc: 1 };
  const patch = { id: 80, path: '/other/file', url: 'other', albumArtist: 'Various', disc: 2 };
  assert.deepEqual(overlayTrackMetadata(source, patch), { ...source, albumArtist: 'Various', disc: 2 });
});
