'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { jsonFiles } = require('./track-ids');
const { foldName } = require('./desktop-library-api');

test('um arquivo de dados danificado é preservado antes de recomeçar', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cobre-dados-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'playlists.json');
  assert.deepEqual(jsonFiles.read(file, []), []);
  assert.deepEqual(fs.readdirSync(folder), []);
  fs.writeFileSync(file, '[{"id":"p1","name":"Favor');
  assert.deepEqual(jsonFiles.read(file, []), []);
  jsonFiles.save(file, [{ id: 'p2' }], 2);
  assert.deepEqual(jsonFiles.read(file, []), [{ id: 'p2' }]);
  assert.equal(fs.readFileSync(file + '.corrompido', 'utf8'), '[{"id":"p1","name":"Favor');
  assert.deepEqual(fs.readdirSync(folder).sort(), ['playlists.json', 'playlists.json.corrompido']);
});

test('nomes em outros alfabetos não são tratados como iguais', () => {
  const names = ['Кино', '宇多田ヒカル', '米津玄師', 'فيروز', '!!!', '아이유'];
  assert.equal(new Set(names.map(foldName)).size, names.length);
  assert.ok(names.every((name) => foldName(name)));
  assert.equal(foldName('  кино '), foldName('КИНО'));
  assert.equal(foldName('Sigur Rós'), 'sigurros');
  assert.equal(foldName('AC/DC'), 'acdc');
  assert.equal(foldName(''), '');
});
