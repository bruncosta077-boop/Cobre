'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLyrics } = require('./desktop-library-api');

test('reads offset, repeated marks, word timing and ignores header tags', () => {
  const { synced, lines } = parseLyrics('\uFEFF[ar:X]\r\n[offset:+500]\r\n[00:10.50][01:00]chorus\r\n[00:01.5]<00:01.50>one <00:02.00>two\r\n[00:20.00]\r\n[00:75.00]bad');
  assert.equal(synced, true);
  assert.deepEqual(lines, [{ t: 1, x: 'one two' }, { t: 10, x: 'chorus' }, { t: 19.5, x: '' }, { t: 59.5, x: 'chorus' }]);
});

test('keeps plain text, section names and a lone time mark readable', () => {
  assert.deepEqual(parseLyrics('[Refrão]\nlinha').lines.map((l) => l.x), ['[Refrão]', 'linha']);
  assert.deepEqual(parseLyrics('[00:01.00]única'), { synced: false, lines: [{ t: null, x: 'única' }] });
  assert.deepEqual(parseLyrics('').lines.filter((l) => l.x), []);
});
