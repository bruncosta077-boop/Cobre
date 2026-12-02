'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createTrackIds, fileKey } = require('./track-ids');

test('preserves previous catalog IDs through reordering, removal, restart and rename', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cobre-track-ids-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const track = name => ({ path: path.join(dir, name + '.flac') });
  const a = track('a'), b = track('b'), c = track('c'), renamed = track('renamed');
  fs.writeFileSync(a.path, 'sample-a');
  fs.writeFileSync(b.path, 'sample-b');
  a.identity = fileKey(fs.statSync(a.path, { bigint: true }));
  b.identity = fileKey(fs.statSync(b.path, { bigint: true }));
  const registry = () => path.join(dir, 'ids.json');
  const migrate = () => createTrackIds(registry, () => [b, a]);
  const ids = rows => rows.map(row => row.id);
  assert.deepEqual(ids(migrate()([a,b])), [1,0]);
  assert.deepEqual(ids(migrate()([c,a])), [2,1]);
  assert.deepEqual(ids(migrate()([b,c,a])), [0,2,1]);
  fs.renameSync(a.path, renamed.path);
  renamed.identity = fileKey(fs.statSync(renamed.path, { bigint: true }));
  if (renamed.identity) assert.deepEqual(ids(migrate()([b,renamed])), [0,1]);
  else assert.deepEqual(ids(migrate()([b,renamed])), [0,3]);
});

test('does not merge copies or recycle IDs from a corrupted registry', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cobre-track-ids-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const registry = () => path.join(dir, 'ids.json');
  const a = { path: path.join(dir,'a.flac'), identity: 'same-file-key' };
  const b = { path: path.join(dir,'b.flac'), identity: 'same-file-key' };
  const assign = createTrackIds(registry, () => []);
  assert.deepEqual(assign([a,b]).map(row => row.id), [0,1]);
  assert.equal(assign([b])[0].id, 1);
  fs.writeFileSync(registry(), '{');
  assert.throws(() => createTrackIds(registry, () => [b])([b]), SyntaxError);
});
