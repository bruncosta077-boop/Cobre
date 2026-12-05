'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { matchEditions } = require('../desktop-library-api');

const opening = { title: 'Introdução', year: 1994, no: 1, disc: 1, dur: 72, album: 'Coleção', artist: 'Grupo' };
const closing = { ...opening, title: 'Encerramento', disc: 2, dur: 180 };
const computer = { key: 'pc', tracks: [opening, closing] };

test('pairs a complete double album even if the source orders the tracks differently', () => {
  const phone = { key: 'phone', tracks: [{ ...closing, title: ' ENCERRAMENTO ' }, opening] };
  assert.equal(matchEditions([computer], [phone]).get('pc'), phone);
});

test('keeps partial, remastered and ambiguous editions separate', () => {
  assert.equal(matchEditions([computer], [{ key: 'partial', tracks: [opening] }]).size, 0);
  assert.equal(matchEditions([computer], [{ key: 'remaster', tracks: [opening, { ...closing, year: 2024 }] }]).size, 0);
  const ambiguous = ['copy1', 'copy2'].map(key => ({ ...computer, key }));
  assert.equal(matchEditions([computer], ambiguous).size, 0);
  assert.equal(matchEditions(ambiguous, [computer]).size, 0);
});
