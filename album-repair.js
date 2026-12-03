'use strict';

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

module.exports = { id, key, quote, trackHint, releaseId, editionSummary, editionTracks, matchEdition, overlayTrackMetadata };
