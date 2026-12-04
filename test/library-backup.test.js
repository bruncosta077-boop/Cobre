'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createTrackIds, libraryBackup } = require('../track-ids');
const { albumEditionId, publicLibraryPlaylists } = require('../desktop-library-api');

test('a moved library keeps playlist order, track IDs, covers and corrections after restore and rescan', t => {
  const temporary = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temporary, 'cobre-library-restore-test-'));
  t.after(() => {
    if (path.dirname(root) === temporary && path.basename(root).startsWith('cobre-library-restore-test-')) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  const profile = path.join(root, 'profile');
  const fresh = path.join(root, 'fresh');
  const from = path.join(root, 'original');
  const target = path.join(root, 'moved');
  const album = 'Primeiro álbum';
  fs.mkdirSync(path.join(from, album), { recursive: true });
  fs.mkdirSync(path.join(profile, 'covers'), { recursive: true });
  fs.mkdirSync(fresh);
  const original = [12, 7].map((id, index) => {
    const file = path.join(from, album, 'Faixa ' + (index + 1) + '.wav');
    fs.writeFileSync(file, 'audio fixture ' + index);
    return { path: file, id, album, artist: 'Cobre', no: index + 1, size: fs.statSync(file).size, albumEditionId: albumEditionId(file, from) };
  });
  const write = (file, data) => fs.writeFileSync(path.join(profile, file), JSON.stringify(data));
  write('library.json', { dir: from, tracks: original });
  write('track-ids.json', { next: 13, entries: original.map(t => [t.path, { id: t.id, identity: '' }]) });
  write('playlists.json', [{ id: 'p1', name: 'Em ordem', paths: [original[1].path, original[0].path] }]);
  write('reviews.json', { album: { rating: 5 } });
  write('overrides.json', { [original[0].path]: { title: 'Corrigida' } });
  const cover = crypto.createHash('md5').update('Cobre|' + album + '|').digest('hex') + '.custom.png';
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  fs.writeFileSync(path.join(profile, 'covers', cover), png);
  const exported = libraryBackup.captureLibrary(profile, { dir: from, albumLayout: 'records' });
  if (path.dirname(from) !== root || path.dirname(target) !== root) throw Error('Unexpected test path');
  fs.renameSync(from, target);
  const recovered = libraryBackup.prepareLibrary(exported, target, input => input, new Set(['.wav']));
  libraryBackup.stageLibrary(fresh, recovered);
  assert.equal(libraryBackup.applyPendingLibrary(fresh, input => input), true);
  assert.equal(libraryBackup.applyPendingLibrary(fresh, input => input), false);
  const restored = libraryBackup.readJson(path.join(fresh, 'library.json'));
  const items = createTrackIds(() => path.join(fresh, 'track-ids.json'), () => [])(
    restored.tracks.map(t => ({ ...t, identity: 'new:' + t.id })),
  );
  assert.deepEqual(items.map(t => t.id), [12, 7]);
  assert.equal(restored.editionRoot, from);
  assert.equal(albumEditionId(path.join(restored.editionRoot, path.relative(target, items[0].path)), restored.editionRoot),
    original[0].albumEditionId);
  const { playlists: catalogs } = publicLibraryPlaylists(libraryBackup.readJson(path.join(fresh, 'playlists.json')), new Map(items.map(t => [t.path, t.id])));
  assert.deepEqual(catalogs.find(p => p.id === 'p1').trackIds, [7, 12]);
  assert.equal(libraryBackup.readJson(path.join(fresh, 'overrides.json'))[items[0].path].title, 'Corrigida');
  assert.equal(libraryBackup.readJson(path.join(fresh, 'reviews.json')).album.rating, 5);
  assert.deepEqual(fs.readFileSync(path.join(fresh, 'covers', cover)), png);
  assert.equal(libraryBackup.readJson(path.join(fresh, 'preferences-backup.json')).preferences.dir, target);
});
