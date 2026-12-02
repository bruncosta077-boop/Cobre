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

module.exports = { albumEditionId, discNumberFromFolder, publicLibraryTrack };
