'use strict';

(() => {
// Chave de comparação de nomes. Nomes latinos mantêm a chave de sempre (só a-z e 0-9). Em outros alfabetos ela
// ficava vazia, e álbuns em japonês, russo ou árabe eram tratados como o mesmo.
function foldName(value) {
  const text = String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const key = /(?!\p{Script=Latin})\p{L}/u.test(text) ? text.replace(/[^\p{L}\p{N}]/gu, '') : text.replace(/[^a-z0-9]/g, '');
  return key || text.trim();
}
// Lê LRC (inclusive [offset:], tempos por palavra e várias marcas na mesma linha) ou texto simples.
/** A mesma gravação em mais de um arquivo: título, artista e disco iguais e duração com até 2 s de diferença. O melhor arquivo vem primeiro. */
function copyGroups(tracks) {
  const fold = (value) => String(value || '').normalize('NFKD').replace(/\p{Mn}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const quality = (track) => [track.hi ? 1 : 0, track.hi ? track.bits || 0 : 0, track.hi ? track.sr || 0 : 0, parseInt(track.spec, 10) || 0, track.size || 0];
  const better = (a, b) => { const x = quality(a), y = quality(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return a.path.localeCompare(b.path); };
  const same = new Map();
  for (const track of tracks) {
    if (track.phoneTrack || !track.path || !fold(track.title) || !(track.dur > 0)) continue;
    const key = [track.title, track.artist, track.album, track.disc > 1 ? track.disc : 1, track.no || 0].map(fold).join('|') ;
    if (!same.has(key)) same.set(key, []);
    same.get(key).push(track);
  }
  const groups = [];
  for (const list of same.values()) {
    if (list.length < 2) continue;
    let group = [];
    for (const track of [...list].sort((a, b) => a.dur - b.dur)) {
      if (group.length && track.dur - group[0].dur > 2) { groups.push(group); group = []; }
      group.push(track);
    }
    groups.push(group);
  }
  return groups.filter((group) => group.length > 1).map((group) => group.sort(better));
}

/** Volume integrado em LUFS (ITU-R BS.1770) a partir da energia de cada 100 ms, com os dois cortes de silêncio. */
function integratedLoudness(energies) {
  const blocks = [];
  for (let i = 3; i < energies.length; i++) blocks.push((energies[i] + energies[i - 1] + energies[i - 2] + energies[i - 3]) / 4);
  const loudness = (energy) => -0.691 + 10 * Math.log10(energy);
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const audible = blocks.filter((energy) => energy > 0 && loudness(energy) > -70);
  if (!audible.length) return null;
  const limit = loudness(mean(audible)) - 10;
  return loudness(mean(audible.filter((energy) => loudness(energy) > limit)));
}
/** Multiplicador de volume da faixa. Só aumenta até onde o pico permite, para não distorcer. */
function levelGain(info, mode) {
  if (!info || (mode !== 'track' && mode !== 'album')) return 1;
  const useAlbum = Number.isFinite(info.album) && (mode === 'album' || !Number.isFinite(info.track));
  const db = useAlbum ? info.album : info.track, peak = useAlbum ? info.albumPeak : info.trackPeak;
  if (!Number.isFinite(db)) return Number.isFinite(info.guess) ? Math.min(1, 10 ** (info.guess / 20)) : 1;
  const gain = 10 ** (Math.max(-30, Math.min(15, db)) / 20);
  return gain <= 1 ? gain : Math.min(gain, Math.max(1, peak > 0 ? 1 / peak : 1));
}

function parseLyrics(text) {
  const timed = [], plain = [];
  const offset = Number(/^\s*\[offset:\s*([+-]?\d{1,6})\s*\]/im.exec(text || '')?.[1]) || 0;
  for (const raw of String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)) {
    const line = raw.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '');
    const words = line.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '').replace(/\s+/g, ' ').trim();
    const marks = [...line.matchAll(/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g)];
    if (marks.length) for (const [, minutes, seconds, fraction = ''] of marks) {
      const time = minutes * 60 + +seconds + Number('0.' + (fraction || '0')) - offset / 1000;
      timed.push({ t: Math.max(0, Math.round(time * 1000) / 1000), x: words });
    } else if (!/^\s*\[[a-z#]+:/i.test(raw)) plain.push({ t: null, x: words });
  }
  const synced = timed.length >= 2;
  return { synced, lines: synced ? timed.sort((a, b) => a.t - b.t) : plain.length ? plain : timed.map(({ x }) => ({ t: null, x })) };
}
const DAY = 864e5;
const builtinPlaylists = [
  { id: 'b-mes', name: 'Mais ouvidas do mês', builtin: true, smart: { plays: 'month', order: 'plays', limit: 100 } },
  { id: 'b-nota', name: 'Bem avaliadas (4★ ou mais)', builtin: true, smart: { stars: 4, order: 'random', limit: 200 } },
  { id: 'b-nunca', name: 'Nunca ouvidas', builtin: true, smart: { unplayed: true, order: 'random', limit: 100 } },
  { id: 'b-novas', name: 'Adicionadas nos últimos 30 dias', builtin: true, smart: { recent: 30, order: 'recent', limit: 200 } },
  { id: 'b-hires', name: 'Hi-Res', builtin: true, smart: { hires: true, order: 'random', limit: 200 } },
];

function smartPlaylistState(plays, reviews, now = Date.now()) {
  const all = new Set(), month = new Map();
  const date = new Date(now);
  const since = new Date(date.getFullYear(), date.getMonth(), 1).getTime();
  if (Array.isArray(plays)) for (const play of plays) {
    if (typeof play?.p !== 'string') continue;
    all.add(play.p);
    if (play.t >= since) month.set(play.p, (month.get(play.p) || 0) + 1);
  }
  return { all, month, reviews: reviews || {}, now };
}

function comparePlaylistTracks(a, b) {
  const name = (t) => (t.artist || '') + (t.album || '');
  return name(a).localeCompare(name(b), 'pt-BR') || (a.no || 0) - (b.no || 0) ||
    (a.title || '').localeCompare(b.title || '', 'pt-BR') || (a.id ?? 0) - (b.id ?? 0) ||
    (a.path || '').localeCompare(b.path || '', 'pt-BR');
}

function playlistRank(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  return (hash ^ (hash >>> 13)) >>> 0;
}

function evaluateSmartPlaylist(playlist, tracks, { all, month, reviews, now }) {
  const rule = playlist.smart;
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return [];
  const matches = tracks.filter((t) => {
    if (rule.genre && (t.genre || 'Sem gênero') !== rule.genre) return false;
    if (rule.fmt && t.fmt !== rule.fmt) return false;
    if (rule.yfrom && (t.year || 0) < rule.yfrom) return false;
    if (rule.yto && (!t.year || t.year > rule.yto)) return false;
    if (rule.stars && (reviews[t.artist + '|' + t.album]?.stars || 0) < rule.stars) return false;
    if (rule.hires && !t.hr) return false;
    if (rule.unplayed && all.has(t.path)) return false;
    if (rule.recent && now - (t.mtime || 0) > rule.recent * DAY) return false;
    if (rule.plays === 'month' && !month.has(t.path)) return false;
    return true;
  });
  const limit = rule.limit || 200;
  if (rule.order === 'random') {
    const seed = playlist.id + '|' + Math.floor(now / DAY) + '|';
    return matches.map((track) => ({ track, rank: playlistRank(seed + (track.id ?? track.path)) }))
      .sort((a, b) => a.rank - b.rank || comparePlaylistTracks(a.track, b.track))
      .slice(0, limit).map(({ track }) => track);
  }
  if (rule.order === 'plays') matches.sort((a, b) => (month.get(b.path) || 0) - (month.get(a.path) || 0) || comparePlaylistTracks(a, b));
  else if (rule.order === 'recent') matches.sort((a, b) => (b.mtime || 0) - (a.mtime || 0) || comparePlaylistTracks(a, b));
  else matches.sort(comparePlaylistTracks);
  return matches.slice(0, limit);
}

const normalize = value => String(value || '').trim().toLowerCase();

function editionSignature(tracks) {
  const slots = new Set();
  const songs = [];
  for (const track of tracks) {
    const disc = track.disc || 1;
    const duration = Math.round(track.dur || 0);
    const slot = disc + ':' + track.no;
    if (!(track.no > 0 && track.year > 0 && duration > 0) || slots.has(slot)) return null;
    slots.add(slot);
    songs.push([disc, track.no, normalize(track.title), normalize(track.artist), duration, track.year,
      normalize(track.album), normalize(track.albumArtist || track.artist)]);
  }
  if (!songs.length || !songs[0][6]) return null;
  return JSON.stringify(songs.sort((a, b) => a[0] - b[0] || a[1] - b[1]));
}

function matchEditions(preferred, other) {
  function index(albums) {
    const map = new Map();
    for (const album of albums) {
      const signature = editionSignature(album.tracks);
      if (signature !== null) map.set(signature, map.has(signature) ? null : album);
    }
    return map;
  }
  const first = index(preferred);
  const paired = new Map();
  for (const [signature, album] of index(other)) {
    const match = first.get(signature);
    if (match && album) paired.set(match.key, album);
  }
  return paired;
}

const smartPlaylists = { builtinPlaylists, smartPlaylistState, evaluateSmartPlaylist };
if (typeof module === 'undefined' || !module.exports) {
  window.CobreSmartPlaylists = smartPlaylists;
  window.CobreCatalogEditions = { matchEditions };
  window.CobreNames = { foldName };
  window.CobreLyrics = { parseLyrics };
  window.CobreLoudness = { integratedLoudness, levelGain };
  window.CobreCopies = { copyGroups };
  return;
}

const crypto = require('node:crypto');
const path = require('node:path');

const discFolderPattern = /^(?:cd|disc|disk|disco|volume)[ _.-]*0*(\d{1,3})$/i;

function discNumberFromFolder(folder) {
  return Number(discFolderPattern.exec(path.basename(folder))?.[1]) || 0;
}

function albumEditionId(file, scanRoot) {
  const folder = path.dirname(file);
  const relative = path.relative(scanRoot, folder);
  const albumFolder = relative && discNumberFromFolder(folder) ? path.dirname(folder) : folder;
  return crypto.createHash('sha256').update(albumFolder.toLowerCase()).digest('hex');
}

function finitePositive(value, ceiling) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.min(Math.round(number), ceiling) : 0;
}

function desktopAudioHeaders(track, converted) {
  const codec = String(track.codec || track.fmt || '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, 64);
  const fields = [
    ['X-Cobre-Source-Codec', codec],
    ['X-Cobre-Source-Rate', finitePositive(track.sr, 50_000_000)],
    ['X-Cobre-Source-Bits', finitePositive(track.bits, 64)],
    ['X-Cobre-Source-Channels', finitePositive(track.channels, 32)],
  ];
  return { 'X-Cobre-Audio-Preparation': converted ? 'flac' : 'original',
    ...Object.fromEntries(fields.filter(([, value]) => value).map(([name, value]) => [name, String(value)])) };
}

/** Public metadata projection for the paired TV/Mobile catalog. Never serialize local paths. */
function publicLibraryTrack(track, id) {
  const spec = typeof track.spec === 'string' ? track.spec.slice(0, 120) : '';
  const bitrateMatch = spec.match(/(\d{2,6})\s*kbps/i);
  const format = String(track.fmt || '').replace(/[^a-z0-9.+_-]/gi, '').slice(0, 16).toUpperCase();
  return {
    id: Number.isSafeInteger(id) && id >= 0 ? id : 0,
    title: String(track.title || '').slice(0, 512),
    artist: String(track.artist || '').slice(0, 512),
    album: String(track.album || '').slice(0, 512),
    year: finitePositive(track.year, 9999),
    genre: String(track.genre || '').slice(0, 128),
    durationSeconds: finitePositive(track.dur, 7 * 24 * 60 * 60),
    albumArtist: String(track.albumArtist || track.artist || '').slice(0, 512),
    discNumber: finitePositive(track.disc, 9999),
    ...(typeof track.albumEditionId === 'string' && /^[0-9a-f]{64}$/.test(track.albumEditionId)
      ? { albumEditionId: track.albumEditionId } : {}),
    ...(typeof track.coverRevision === 'string' && /^[a-f0-9]{64}$/.test(track.coverRevision) ? { coverRevision: track.coverRevision } : {}),
    trackNumber: finitePositive(track.no, 9999),
    format,
    codec: String(track.codec || format).replace(/[\r\n\0]/g, '').slice(0, 64),
    bitrateKbps: finitePositive(track.bitrate, 100_000) || (bitrateMatch ? Number(bitrateMatch[1]) : 0),
    sampleRateHz: finitePositive(track.sr, 768_000),
    bitDepth: finitePositive(track.bits, 64),
    lossless: track.hi === true,
    hiRes: track.hr === true,
    qualitySpec: spec,
  };
}

function publicLibraryPlaylists(stored, trackIds, smart) {
  const playlists = [];
  const seen = new Set();
  let remaining = 12_000;
  let limited = false;
  const local = Array.isArray(stored) ? stored : [];
  for (const playlist of smart ? [...local, ...builtinPlaylists] : local) {
    if (!playlist || (playlist.smart ? !smart : !Array.isArray(playlist.paths))) continue;
    const { id } = playlist;
    const name = typeof playlist.name === 'string' ? playlist.name.trim().slice(0, 120) : '';
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !name || seen.has(id)) continue;
    if (playlists.length === 100 || remaining === 0) {
      limited = true;
      break;
    }
    const limit = Math.min(2_000, remaining);
    const ids = [];
    let missing = 0;
    const files = playlist.smart ? evaluateSmartPlaylist(playlist, smart.tracks, smart.state).map((t) => t.path) : playlist.paths;
    for (const file of files) {
      const trackId = trackIds.get(file);
      if (trackId === undefined) missing++;
      else if (ids.length < limit) ids.push(trackId);
      else {
        limited = true;
        break;
      }
    }
    playlists.push({ id, name, trackIds: ids, missing, ...(playlist.smart ? { smart: true } : {}) });
    seen.add(id);
    remaining -= ids.length;
  }
  return { playlists, playlistsLimited: limited };
}

function serializeLibraryCatalog(tracks, collections = {}) {
  const rows = tracks.map(track => publicLibraryTrack(track, track.id));
  const body = Buffer.from(JSON.stringify({ tracks: rows, ...collections }));
  let revision = null;
  if (Array.isArray(collections.playlists) && body.length <= 16 * 1024 * 1024) {
    const byId = new Map(rows.map(track => [track.id, JSON.stringify(track)]));
    if (byId.size === rows.length) {
      revision = { byId, playlists: JSON.stringify(collections) };
    }
  }
  return { body, revision, etag: '"' + crypto.createHash('sha256').update(body).digest('hex') + '"' };
}

function catalogChanges(baseTag, before, current) {
  if (!before || !current.revision) return null;
  const after = current.revision;
  const tracks = [];
  const removedTrackIds = [];
  const expectedOrder = [];
  for (const id of before.byId.keys()) {
    if (after.byId.has(id)) expectedOrder.push(id);
    else removedTrackIds.push(id);
  }
  const order = [...after.byId.keys()];
  for (const [id, row] of after.byId) {
    if (before.byId.get(id) !== row) tracks.push(JSON.parse(row));
    if (!before.byId.has(id)) expectedOrder.push(id);
  }
  const reordered = order.some((id, i) => id !== expectedOrder[i]);
  const collections = before.playlists === after.playlists ? {} : JSON.parse(after.playlists);
  const body = Buffer.from(JSON.stringify({
    base: baseTag, tracks, removedTrackIds,
    ...(reordered ? { trackOrder: order } : {}),
    ...collections,
  }));
  return body.length < current.body.length ? body : null;
}

function matchesCatalogRevision(header, etag) {
  return typeof header === 'string' && header.split(',').some(value => {
    const tag = value.trim();
    return tag === '*' || tag.replace(/^W\//, '') === etag;
  });
}

const mbidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const id = (value) => typeof value === 'string' && mbidPattern.test(value) ? value.toLowerCase() : '';
const key = (value) => String(value || '').toLowerCase().normalize('NFD')
  .replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const fixArtist = (credits) => (credits || []).map((c) => (c.name || c.artist?.name || '') + (c.joinphrase || '')).join('').trim();
const quote = (value) => '"' + String(value).slice(0, 150).replace(/[\\"]/g, '\\$&') + '"';

function releaseId(value) {
  const text = String(value || '').trim();
  if (id(text)) return id(text);
  try {
    const u = new URL(text);
    return u.origin === 'https://musicbrainz.org' && !u.username && !u.password
      ? id(/^\/release\/([^/]+)\/?$/.exec(u.pathname)?.[1]) : '';
  } catch { return ''; }
}

function trackHint(value) {
  return key(String(value || '').replace(/^(?:(?:cd|disc|disk|disco)\s*\d+[ ._-]+)?\d{1,3}[ ._–-]+/i, ''))
    .replace(/^(?:(?:track|faixa|audio|musica|untitled|sem titulo)(?: +\d+)?|\d+)$/, '');
}

function editionSummary(row) {
  if (!id(row?.id) || !row.title) return null;
  const discs = Array.isArray(row.media) ? row.media : [];
  return { id: id(row.id), title: String(row.title).slice(0, 300), artist: fixArtist(row['artist-credit']),
    date: typeof row.date === 'string' ? row.date : '', country: typeof row.country === 'string' ? row.country : '',
    format: [...new Set(discs.map((disc) => disc.format).filter(Boolean))].join(' / '),
    count: row['track-count'] || discs.reduce((total, disc) => total + (disc['track-count'] || disc.tracks?.length || 0), 0),
    year: Number(String(row['release-group']?.['first-release-date'] || row.date || '').slice(0, 4)) || 0 };
}

function editionTracks(row) {
  return (row.media || []).flatMap((disc, discIndex) => (disc.tracks || []).flatMap((track, index) => {
    const recording = track.recording || {};
    const title = track.title || recording.title;
    if (!title) return [];
    return [{ title: String(title).slice(0, 300), artist: fixArtist(track['artist-credit'] || recording['artist-credit']),
      disc: disc.position || discIndex + 1, number: track.position || index + 1,
      lengthMs: track.length || recording.length || 0, recordingId: id(recording.id) }];
  }));
}

function matchEdition(files, reference) {
  const byFile = files.map(() => []);
  const byReference = reference.map(() => []);
  for (const [index, file] of files.entries()) {
    const names = [trackHint(file.title), trackHint(file.fileName)].filter(Boolean);
    for (const [targetIndex, target] of reference.entries()) {
      const exactRecording = file.recordingId && file.recordingId === target.recordingId;
      if (!exactRecording && file.recordingId && target.recordingId) continue;
      const duration = file.lengthMs > 0 && target.lengthMs > 0 ? Math.abs(file.lengthMs - target.lengthMs) : Infinity;
      const title = names.includes(key(target.title));
      const position = file.number === target.number && (!file.disc || file.disc === target.disc);
      if (!exactRecording && duration !== Infinity && duration > Math.max(14_000, target.lengthMs / 12)) continue;
      if (!exactRecording && !title && !(position && duration <= 2500) &&
          !(names.length === 0 && file.lengthMs >= 30_000 && duration <= 1250)) continue;
      const score = (exactRecording ? 120 : 0) + (title ? 60 : 0) + (duration <= 2500 ? 18 : 0) + (position ? 9 : 0);
      const match = { index, targetIndex, score };
      byFile[index].push(match);
      byReference[targetIndex].push(match);
    }
  }
  return Object.fromEntries(byFile.flatMap((matches) => matches.filter((match) =>
    !matches.some((other) => other !== match && other.score >= match.score - 5) &&
    !byReference[match.targetIndex].some((other) => other !== match && other.score >= match.score - 5)
  ).map((match) => [match.index, match.targetIndex])));
}

function overlayTrackMetadata(track, patch) {
  if (!patch || typeof patch !== 'object') return track;
  const next = { ...track };
  for (const name of ['title', 'artist', 'albumArtist', 'album', 'genre']) {
    if (typeof patch[name] === 'string') next[name] = patch[name].slice(0, 512);
  }
  for (const name of ['disc', 'no', 'year']) {
    if (Number.isInteger(patch[name]) && patch[name] >= 0 && patch[name] <= 9999) next[name] = patch[name];
  }
  return next;
}

// ---------- MusicBrainz: só aceita o mesmo álbum do mesmo artista
const editionMarks = /\s*[([][^\])]*\b(?:re-?master(?:ed)?|deluxe|expanded|anniversary|edition|edi[cç][aã]o|bonus|explicit|version)\b[^\])]*[\])]|\s+-\s+(?:single|ep)$/giu;
const albumKey = (value) => foldName(String(value || '').replace(editionMarks, '')) || foldName(value);
const artistKey = (value) => /^(?:v[aá]rios(?: artistas| int[eé]rpretes)?|various(?: artists)?|va)$/i.test(String(value || '').trim())
  ? 'variousartists' : foldName(value);
function sameRelease(row, artist, album) {
  const credit = Array.isArray(row?.['artist-credit']) ? row['artist-credit'] : [];
  const name = (part) => part?.name || part?.artist?.name || '';
  const full = credit.map((part) => name(part) + (part?.joinphrase || '')).join('');
  const wanted = artistKey(artist);
  return !!wanted && !!albumKey(album) && albumKey(row?.title) === albumKey(album) &&
    (artistKey(full) === wanted || artistKey(name(credit[0])) === wanted || credit.some((part) => artistKey(part?.artist?.name) === wanted));
}
/** Lançamentos do mesmo álbum, oficiais e mais antigos primeiro. */
const matchingReleases = (rows, artist, album) => (Array.isArray(rows) ? rows : []).filter((row) => sameRelease(row, artist, album))
  .sort((a, b) => (b.status === 'Official') - (a.status === 'Official') || (a.date || '9999').localeCompare(b.date || '9999'));
/** Grupo de lançamento do álbum; null quando há mais de um com o mesmo nome (ex.: vários álbuns homônimos do artista). */
function matchingReleaseGroup(rows, artist, album) {
  const found = (Array.isArray(rows) ? rows : []).filter((row) => sameRelease(row, artist, album));
  const live = /\b(?:live|ao vivo|en vivo|unplugged)\b/i.test(album);
  const rank = (row) => (row['primary-type'] === 'Album' ? 0 : row['primary-type'] === 'EP' ? 1 : 2) * 2 +
    ((row['secondary-types'] || []).some((type) => type !== 'Live' || !live) ? 1 : 0);
  const best = Math.min(...found.map(rank)), top = found.filter((row) => rank(row) === best);
  return top.length === 1 ? top[0] : null;
}
const topGenre = (rows) => {
  const name = [...(rows || [])].filter((row) => row?.name && row.count !== 0).sort((a, b) => (b.count || 0) - (a.count || 0))[0]?.name || '';
  return name.replace(/(^|[\s/&-])(\p{L})/gu, (_all, gap, letter) => gap + letter.toUpperCase());
};

module.exports = {
  foldName, parseLyrics, copyGroups, integratedLoudness, levelGain, matchingReleases, matchingReleaseGroup, topGenre,
  ...smartPlaylists,
  matchEditions,
  albumEditionId, discNumberFromFolder, publicLibraryTrack, publicLibraryPlaylists, desktopAudioHeaders,
  serializeLibraryCatalog, catalogChanges, matchesCatalogRevision,
  albumRepair: { id, key, quote, trackHint, releaseId, editionSummary, editionTracks, matchEdition, overlayTrackMetadata },
};
})();
