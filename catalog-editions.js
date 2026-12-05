(function (root) {
  'use strict';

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

  const catalog = { editionSignature, matchEditions };
  if (typeof module === 'object' && module.exports) module.exports = catalog;
  else root.CobreCatalogEditions = catalog;
})(globalThis);
