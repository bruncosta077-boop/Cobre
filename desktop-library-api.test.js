'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { albumEditionId, discNumberFromFolder, publicLibraryTrack, publicLibraryPlaylists, desktopAudioHeaders,
  serializeLibraryCatalog, catalogChanges, matchesCatalogRevision } = require('./desktop-library-api');

test('publishes only catalog changes and an order list when retained IDs move', () => {
  const playlists = { playlists: [{ id: 'p1', trackIds: [1, 4] }], playlistsLimited: false };
  const tracks = Array.from({ length: 10 }, (_, id) => ({ id, title: 'Track ' + id }));
  const base = serializeLibraryCatalog(tracks, playlists);
  const next = [tracks[4], ...tracks.filter(t => t.id !== 2 && t.id !== 4)];
  next[1] = { id: 0, title: 'Edited' };
  next.push({ id: 20, title: 'New' });
  const current = serializeLibraryCatalog(next, playlists);
  const delta = JSON.parse(catalogChanges(base.etag, base.revision, current));
  assert.equal(delta.base, base.etag);
  assert.deepEqual(delta.removedTrackIds, [2]);
  assert.deepEqual(delta.tracks.map(t => t.id), [0, 20]);
  assert.deepEqual(delta.trackOrder, next.map(t => t.id));
  assert.equal(delta.playlists, undefined);
  assert.equal(catalogChanges(base.etag, null, current), null);
  const deleted = serializeLibraryCatalog(tracks, { playlists: [], playlistsLimited: false });
  assert.deepEqual(JSON.parse(catalogChanges(base.etag, base.revision, deleted)).playlists, []);
  const empty = serializeLibraryCatalog([], { playlists: [], playlistsLimited: false });
  assert.equal(catalogChanges(base.etag, base.revision, empty), null);
});

test('catalog revisions follow the selected representation and change with playlist order or metadata', () => {
  const tracks = [{ id: 7, title: 'Primeira' }, { id: 3, title: 'Segunda' }];
  const full = (trackIds) => serializeLibraryCatalog(tracks, { playlists: [{ id: 'p1', trackIds }] });
  const current = full([7, 3]);
  assert.equal(current.etag, full([7, 3]).etag);
  assert.notEqual(current.etag, full([3, 7]).etag);
  assert.notEqual(current.etag, serializeLibraryCatalog(tracks).etag);
  assert.notEqual(current.etag, serializeLibraryCatalog([{ id: 7, title: 'Outra' }, tracks[1]]).etag);
  assert.equal(matchesCatalogRevision('"velho", W/' + current.etag, current.etag), true);
  assert.equal(matchesCatalogRevision('"velho"', current.etag), false);
  assert.equal(matchesCatalogRevision(undefined, current.etag), false);
});

test('projects saved playlists in playback order with no file paths or private fields', () => {
  const stored = [
    { id: 'p1', name: ' Seleção ', paths: ['track-b', 'track-a', 'track-b', 'missing'], secret: 'private' },
    { id: 'p2', name: 'Inteligente', smart: {}, paths: [] },
    { id: 'p3', name: 'Vazia', paths: [] },
  ];
  const result = publicLibraryPlaylists(stored, new Map([['track-a', 0], ['track-b', 42]]));
  assert.deepEqual(result, {
    playlists: [
      { id: 'p1', name: 'Seleção', trackIds: [42, 0, 42], missing: 1 },
      { id: 'p3', name: 'Vazia', trackIds: [], missing: 0 },
    ],
    playlistsLimited: false,
  });
  assert.deepEqual(publicLibraryPlaylists(null, new Map()), { playlists: [], playlistsLimited: false });
});

test('bounds the playlist payload and reports when it truncates a selection', () => {
  const tracks = new Map([['track-a', 1]]);
  const playlists = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: 'X', paths: Array(2_001).fill('track-a') }));
  const result = publicLibraryPlaylists(playlists, tracks);
  assert.equal(result.playlistsLimited, true);
  assert.equal(result.playlists.length, 6);
  assert.equal(result.playlists.reduce((sum, row) => sum + row.trackIds.length, 0), 12_000);
});

test('publishes audio quality metadata and excludes local file paths', () => {
  const result = publicLibraryTrack({
    path: 'C:\\Users\\Bruno\\Music\\secret.flac', url: 'file:///secret.flac',
    title: 'Faixa', artist: 'Artista', album: 'Álbum', fmt: 'flac', codec: 'FLAC',
    year: 1984, genre: 'Rock', dur: 241.3, no: 4, spec: '24 bit · 96 kHz',
    sr: 96000, bits: 24, hi: true, hr: true,
  }, 17);

  assert.deepEqual(result, {
    id: 17, title: 'Faixa', artist: 'Artista', album: 'Álbum', year: 1984,
    genre: 'Rock', durationSeconds: 241, albumArtist: 'Artista', discNumber: 0, trackNumber: 4, format: 'FLAC', codec: 'FLAC',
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

test('groups discs within one album folder and distinguishes editions', () => {
  const root = path.resolve('music');
  const album = path.join(root, 'Album');
  const first = albumEditionId(path.join(album, 'CD 01', 'Track.flac'), root);
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(first, albumEditionId(path.join(album, 'Disco 02', 'Track.m4a'), root));
  assert.equal(first, albumEditionId(path.join(album, 'Bonus.flac'), root));
  assert.notEqual(first, albumEditionId(path.join(root, 'Album deluxe', 'Track.flac'), root));
  assert.equal(discNumberFromFolder(path.join(album, 'Disco 02')), 2);
  assert.equal(discNumberFromFolder(album), 0);
  const track = publicLibraryTrack({ artist: 'Artista', albumArtist: 'Vários', disc: 2, albumEditionId: first }, 4);
  assert.equal(track.albumArtist, 'Vários');
  assert.equal(track.discNumber, 2);
  assert.equal(track.albumEditionId, first);
});

test('audio stream reports the original format and actual preparation without local paths', () => {
  const headers = desktopAudioHeaders({ codec: 'DSD\r\n', sr: 2822400, bits: 1, channels: 2, path: 'private/song.dsf' }, true);
  assert.deepEqual(headers, {
    'X-Cobre-Audio-Preparation': 'flac', 'X-Cobre-Source-Codec': 'DSD',
    'X-Cobre-Source-Rate': '2822400', 'X-Cobre-Source-Bits': '1', 'X-Cobre-Source-Channels': '2',
  });
  assert.deepEqual(desktopAudioHeaders({}, false), { 'X-Cobre-Audio-Preparation': 'original' });
});

test('shares the same filtered smart playlist and keeps its rule data local', () => {
  const { smartPlaylistState, evaluateSmartPlaylist } = require('./desktop-library-api');
  const now = new Date(2026, 10, 12, 12).getTime();
  const tracks = [
    { id: 31, path: 'a.flac', artist: 'Banda', album: 'Disco', title: 'A', genre: 'Rock', fmt: 'FLAC', year: 1992, mtime: now - 2000 },
    { id: 32, path: 'b.flac', artist: 'Banda', album: 'Disco', title: 'B', genre: 'Rock', fmt: 'FLAC', year: 1992, mtime: now - 1000 },
    { id: 33, path: 'c.flac', artist: 'Outra banda', album: 'Disco', title: 'C', genre: 'Rock', fmt: 'FLAC', year: 1997, mtime: now - 500 },
    { id: 34, path: 'd.m4a', artist: 'Banda', album: 'Disco', title: 'D', genre: 'Rock', fmt: 'ALAC', year: 1995, mtime: now - 300 },
  ];
  const playlist = { id: 'rock-90', name: 'Rock dos anos 90', smart: {
    genre: 'Rock', fmt: 'FLAC', yfrom: 1990, yto: 1999, stars: 4, order: 'recent', limit: 20,
  } };
  const state = smartPlaylistState([{ p: 'a.flac', t: now - 365 * 864e5 }, { p: 'b.flac', t: now }],
    { 'Banda|Disco': { stars: 4 } }, now);
  const direct = evaluateSmartPlaylist(playlist, tracks, state).map(track => track.id);
  assert.deepEqual(direct, [32, 31]);
  const map = new Map(tracks.map(t => [t.path, t.id]));
  const shared = publicLibraryPlaylists([playlist], map, { tracks, state });
  assert.deepEqual(shared.playlists[0], { id: playlist.id, name: playlist.name, trackIds: direct, missing: 0, smart: true });
  assert.deepEqual(shared.playlists.find(p => p.id === 'b-mes').trackIds, [32]);
});

test('keeps randomized smart playlist order consistent for the same day and tracks', () => {
  const { smartPlaylistState, evaluateSmartPlaylist } = require('./desktop-library-api');
  const tracks = Array.from({ length: 36 }, (_, id) => ({ id, path: String(id), title: 'Faixa ' + id }));
  const playlist = { id: 'mixed', smart: { order: 'random', limit: 36 } };
  const today = Date.UTC(2026, 11, 4);
  const order = (rows, date) => evaluateSmartPlaylist(playlist, rows, smartPlaylistState([], {}, date)).map(t => t.id);
  const first = order(tracks, today);
  assert.deepEqual(order([...tracks].reverse(), today + 600_000), first);
  assert.deepEqual(order(tracks.slice(1), today), first.filter(id => id !== 0));
  assert.notDeepEqual(order(tracks, today + 864e5), first);
});
