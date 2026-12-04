'use strict';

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

function publicLibraryPlaylists(stored, trackIds) {
  const playlists = [];
  const seen = new Set();
  let remaining = 12_000;
  let limited = false;
  for (const playlist of Array.isArray(stored) ? stored : []) {
    if (!playlist || playlist.smart || !Array.isArray(playlist.paths)) continue;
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
    for (const file of playlist.paths) {
      const trackId = trackIds.get(file);
      if (trackId === undefined) missing++;
      else if (ids.length < limit) ids.push(trackId);
      else {
        limited = true;
        break;
      }
    }
    playlists.push({ id, name, trackIds: ids, missing });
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

module.exports = {
  albumEditionId, discNumberFromFolder, publicLibraryTrack, publicLibraryPlaylists, desktopAudioHeaders,
  serializeLibraryCatalog, catalogChanges, matchesCatalogRevision,
  albumRepair: { id, key, quote, trackHint, releaseId, editionSummary, editionTracks, matchEdition, overlayTrackMetadata },
};
