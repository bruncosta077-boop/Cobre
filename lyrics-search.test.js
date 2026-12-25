'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanTitle, normalizeTitle, artistSimilarity, scoreLyricsRecord, selectLyricsRecord, recordText, sameText, fromTags, isSynced, createLyricsLookup } = require('./track-ids').lyricsSearch;

const meta = { title: 'Héroes (2014 Remaster)', artist: 'David Bowie', album: 'Heroes', dur: 220 };
const record = overrides => ({
  trackName: 'Heroes', artistName: 'David Bowie', albumName: '"Heroes"', duration: 220,
  instrumental: false, plainLyrics: 'plain text', syncedLyrics: '[00:01.00]line', ...overrides
});
const response = (status, body, headers = {}) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: name => headers[name.toLowerCase()] ?? null },
  json: async () => body
});

test('normalizes accents, punctuation and remaster suffixes before comparison', () => {
  assert.equal(normalizeTitle('Héroes (2014 Remaster)'), 'heroes');
  assert.ok(scoreLyricsRecord(record(), meta) > 0.9);
});

test('chooses the best metadata match instead of trusting the first search result', () => {
  const wrong = record({ artistName: 'David Gilmour', trackName: 'Heroes', albumName: 'Heroes' });
  const right = record({ syncedLyrics: '' });
  assert.equal(selectLyricsRecord([wrong, right], meta), right);
});

test('rejects a result whose title or artist does not match', () => {
  assert.equal(scoreLyricsRecord(record({ trackName: 'Life on Mars?' }), meta), 0);
  assert.equal(selectLyricsRecord([record({ artistName: 'The Rolling Stones' })], meta), null);
});

test('searches the clean title in every album when exact lookup misses', async () => {
  const urls = [];
  const lookup = createLyricsLookup({
    userAgent: 'CobreDesktop/test',
    fetchOnline: async url => {
      urls.push(url);
      return urls.length === 1 ? response(404) : response(200, [record()]);
    },
    wait: async () => {}
  });
  assert.equal(await lookup(meta), '[00:01.00]line');
  assert.match(urls[0], /api\/get/);
  assert.match(urls[0], /duration=220/);
  assert.match(urls[1], /api\/search/);
  assert.equal(new URL(urls[1]).searchParams.get('track_name'), 'Héroes');
  assert.equal(new URL(urls[1]).searchParams.get('album_name'), null);
});

test('uses broad search when structured results are weak, then selects the close match', async () => {
  const urls = [];
  const weak = record({ trackName: 'Changes', artistName: 'David Bowie', albumName: 'Heroes' });
  const right = record({ syncedLyrics: '', plainLyrics: 'correct plain lyrics' });
  const lookup = createLyricsLookup({
    fetchOnline: async url => {
      urls.push(url);
      if (urls.length === 1) return response(404);
      if (urls.length === 2) return response(200, [weak]);
      return response(200, [weak, right]);
    },
    wait: async () => {}
  });
  assert.equal(await lookup(meta), 'correct plain lyrics');
  assert.equal(urls.length, 3);
  assert.equal(new URL(urls[2]).searchParams.get('q'), 'Héroes David Bowie');
});

test('retries one rate limit using a bounded Retry-After delay', async () => {
  let calls = 0;
  const waits = [];
  const lookup = createLyricsLookup({
    fetchOnline: async () => {
      calls++;
      if (calls === 1) return response(429, null, { 'retry-after': '9' });
      if (calls === 2) return response(404);
      if (calls === 3) return response(200, [record()]);
      throw new Error('lookup should stop after a reliable result');
    },
    wait: async ms => waits.push(ms)
  });
  assert.equal(await lookup(meta), '[00:01.00]line');
  assert.deepEqual(waits, [3000]);
});

test('does not cache a network outage as a missing lyric', async () => {
  const lookup = createLyricsLookup({ fetchOnline: async () => { throw new Error('offline'); } });
  assert.equal(await lookup(meta), null);
});

test('returns a genuine miss only after successful searches', async () => {
  const lookup = createLyricsLookup({ fetchOnline: async () => response(200, []) });
  assert.equal(await lookup(meta), false);
});

test('recognizes an explicitly instrumental exact match', async () => {
  const lookup = createLyricsLookup({
    fetchOnline: async () => response(200, record({ instrumental: true, plainLyrics: '', syncedLyrics: '' }))
  });
  assert.equal(await lookup(meta), false);
});

test('drops edition marks but keeps the ones that name another recording', () => {
  for (const title of ['Song - Remastered 2011', 'Song - 2011 Remaster', 'Song (Remasterizado)', 'Song [Bonus Track]', 'Song (feat. Someone)',
    'Song ft. Someone', 'Song - Radio Edit', 'Song (Deluxe Edition)']) assert.equal(cleanTitle(title), 'Song', title);
  for (const title of ['Song (Live)', 'Song - Ao Vivo', 'Song (Acoustic)', 'Song - Club Mix', 'Remastered']) assert.equal(cleanTitle(title), title);
});

test('accepts the main artist of a collaboration', () => {
  assert.ok(artistSimilarity('Artist A; Artist B', 'Artist A') >= 0.9);
  assert.ok(artistSimilarity('Artist A feat. B', 'Artist A') >= 0.9);
  assert.ok(artistSimilarity('Artist A', 'Another Person') < 0.5);
});

test('prefers the studio lyrics over a live version and keeps looking for synced lines', async () => {
  const live = record({ trackName: 'Heroes (Live)', duration: 220 }), studio = record({ syncedLyrics: '[00:09.00]studio' });
  assert.equal(selectLyricsRecord([live, studio], meta), studio);
  const urls = [];
  const lookup = createLyricsLookup({ fetchOnline: async (url) => { urls.push(url); return response(200, urls.length === 1 ? record({ syncedLyrics: null }) : [studio]); } });
  assert.equal(await lookup(meta), '[00:09.00]studio');
  assert.equal(urls.length, 2);
});

test('never uses timing from a recording with another length', () => {
  const longer = record({ duration: 245, plainLyrics: null, syncedLyrics: '[00:01.00]one\n[00:02.00]two' });
  assert.equal(recordText(longer, meta), 'one\ntwo');
  assert.equal(recordText({ ...longer, plainLyrics: 'texto' }, meta), 'texto');
  assert.equal(recordText({ ...longer, duration: 224 }, meta), longer.syncedLyrics);
});

test('reads lyrics stored in the tags, with or without timing', () => {
  const synced = fromTags([{ text: 'a\nb', timeStampFormat: 0, syncText: [] },
    { text: 'a\nb', timeStampFormat: 2, syncText: [{ timestamp: 1000, text: 'a' }, { timestamp: 62_345, text: 'b' }] }]);
  assert.equal(synced, '[00:01.000]a\n[01:02.345]b');
  assert.ok(isSynced(synced));
  assert.equal(fromTags([{ text: ' só texto ', syncText: [] }]), 'só texto');
  assert.equal(fromTags(undefined), '');
});

test('replaces the user text only with the same words', () => {
  const mine = 'alpha bravo charlie\ndelta echo foxtrot';
  assert.ok(sameText(mine, '[00:01.00]Alpha, bravo charlie\n[00:02.00]Delta echo foxtrot'));
  assert.ok(!sameText(mine, '[00:01.00]golf hotel india\n[00:02.00]juliet kilo lima'));
});
