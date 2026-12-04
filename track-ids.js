'use strict';
const fs = require('node:fs');
const path = require('node:path');

const MAX_ID = 0x7fffffff;
const keyFor = file => path.normalize(file);
const fileKey = stat => stat?.ino && stat.birthtimeMs > 0
  ? [stat.dev, stat.ino, stat.birthtimeNs].join(':') : '';

function createTrackIds(file, readLegacyTracks) {
  let entries;
  let next;
  function persist(updated, sequence) {
    const temporary = file() + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify({ next: sequence, entries: [...updated] }), { mode: 0o600 });
      fs.renameSync(temporary, file());
    } finally { fs.rmSync(temporary, { force: true }); }
    entries = updated;
    next = sequence;
  }

  function load() {
    if (entries) return;
    let saved;
    try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!saved) {
      const legacy = readLegacyTracks();
      const initial = new Map();
      legacy.forEach((track, id) => {
        if (typeof track.path === 'string' && !initial.has(keyFor(track.path))) {
          initial.set(keyFor(track.path), { id, identity: track.identity || '' });
        }
      });
      persist(initial, legacy.length);
      return;
    }
    const restored = new Map(saved.entries);
    const unique = new Set();
    const limit = saved.next;
    if (!Number.isInteger(limit) || limit < 0 || limit > MAX_ID + 1) throw Error('Registro de faixas inválido');
    for (const [name, entry] of restored) {
      if (typeof name !== 'string' || !Number.isInteger(entry.id) || entry.id < 0 || entry.id >= limit || unique.has(entry.id)) {
        throw Error('Identificador de faixa inválido');
      }
      unique.add(entry.id);
    }
    entries = restored;
    next = limit;
  }

  return function assign(tracks) {
    load();
    let updated = entries;
    let sequence = next;
    const put = (name, entry, from) => {
      if (updated === entries) updated = new Map(entries);
      if (from) updated.delete(from);
      updated.set(name, entry);
    };
    const names = new Set(tracks.map(track => keyFor(track.path)));
    const counts = new Map();
    for (const { identity } of tracks) {
      if (identity) counts.set(identity, (counts.get(identity) || 0) + 1);
    }
    const byIdentity = new Map();
    for (const [name, entry] of entries) {
      if (entry.identity && counts.get(entry.identity) === 1) {
        byIdentity.set(entry.identity, byIdentity.has(entry.identity) ? null : name);
      }
    }
    const result = tracks.map(track => {
      const name = keyFor(track.path);
      let record = updated.get(name);
      if (!record) {
        const oldName = byIdentity.get(track.identity);
        if (oldName && !names.has(oldName) && updated.has(oldName) && !fs.existsSync(oldName)) {
          record = updated.get(oldName);
          put(name, record, oldName);
        } else {
          if (sequence > MAX_ID) throw Error('Limite de identificadores da biblioteca atingido');
          record = { id: sequence++, identity: track.identity || '' };
          put(name, record);
        }
      } else if (track.identity && track.identity !== record.identity) {
        record = { ...record, identity: track.identity };
        put(name, record);
      }
      return { ...track, id: record.id };
    });
    if (updated !== entries) persist(updated, sequence);
    return result;
  };
}

const libraryBackup = (() => {
  const FORMAT = 'Cobre Desktop Library';
  const MAX_BYTES = 128 * 1024 * 1024;
  const COVER_MAX = 12 * 1024 * 1024;
  const COVER = /^[a-f0-9]{32}\.custom\.(?:jpg|jpeg|png|webp)$/;
  const DATA = Object.freeze({
    'playlists.json': [], 'plays.json': [], 'reviews.json': {},
    'hidden.json': [], 'overrides.json': {}, 'bonus.json': {},
  });
  const RESTART_MARKER = 'libraryRecoveryRevision';

  function readJson(file, fallback) {
    let stat;
    try { stat = fs.statSync(file); } catch (error) {
      if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
      throw error;
    }
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('O backup ou a biblioteca excede 128 MB.');
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }

  function atomic(file, contents) {
    const temporary = file + '.' + crypto.randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temporary, contents, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, file);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }

  function encode(snapshot) {
    const data = JSON.stringify(snapshot);
    if (Buffer.byteLength(data) > MAX_BYTES) throw new Error('O backup da biblioteca excede 128 MB.');
    return data;
  }

  function captureLibrary(profile, preferences) {
    const library = readJson(path.join(profile, 'library.json'));
    const registry = readJson(path.join(profile, 'track-ids.json'), null);
    const data = Object.fromEntries(Object.entries(DATA).map(([name, fallback]) =>
      [name, readJson(path.join(profile, name), fallback)]));
    const folder = path.join(profile, 'covers');
    const covers = {};
    if (fs.existsSync(folder)) for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !COVER.test(entry.name)) continue;
      const file = path.join(folder, entry.name);
      if (fs.statSync(file).size > COVER_MAX) throw new Error('Uma capa personalizada excede 12 MB.');
      covers[entry.name] = fs.readFileSync(file).toString('base64');
    }
    return { format: FORMAT, schema: 1, savedAt: new Date().toISOString(), library, registry, data, covers, preferences };
  }

  function checked(snapshot) {
    const dir = snapshot?.library?.dir;
    const tracks = snapshot?.library?.tracks;
    if (snapshot?.format !== FORMAT || snapshot.schema !== 1 || typeof dir !== 'string' ||
      !path.isAbsolute(dir) || !Array.isArray(tracks) || tracks.length < 1 || tracks.length > 150_000 ||
      !snapshot.preferences || typeof snapshot.preferences !== 'object') {
      throw new Error('O arquivo não contém uma biblioteca compatível do Cobre Desktop.');
    }
    return { dir, tracks };
  }

  function within(root, file) {
    if (typeof file !== 'string' || !path.isAbsolute(file)) return null;
    const relative = path.relative(root, file);
    return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
      ? relative : null;
  }

  function rewritePaths(value, map) {
    if (typeof value === 'string') return map(value);
    if (Array.isArray(value)) return value.map(item => rewritePaths(item, map));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [map(key), rewritePaths(item, map)]));
    }
    return value;
  }

  function validCover(name, data) {
    if (!COVER.test(name) || typeof data !== 'string' || data.length > Math.ceil(COVER_MAX / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error('Uma capa personalizada é inválida.');
    const bytes = Buffer.from(data, 'base64');
    const jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    const png = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    const webp = bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    if (!jpg && !png && !webp) throw new Error('Uma capa personalizada não é JPG, PNG ou WebP.');
    return bytes;
  }

  function prepareLibrary(snapshot, chosenDirectory, filterPreferences, allowedExtensions) {
    const { dir, tracks } = checked(snapshot);
    const destination = fs.realpathSync(chosenDirectory);
    if (!fs.statSync(destination).isDirectory()) throw new Error('Escolha a pasta principal da biblioteca.');
    const relocate = file => {
      const relative = within(dir, file);
      return relative ? path.join(destination, relative) : file;
    };

    const registryEntries = snapshot.registry?.entries ?? tracks.map((t, index) => [t.path, { id: t.id ?? index, identity: t.identity || '' }]);
    const registryNext = snapshot.registry?.next ?? registryEntries.reduce((max, [, row]) => Math.max(max, row.id + 1), 0);
    const seenIds = new Set(), seenPaths = new Set();
    if (!Array.isArray(registryEntries) || !Number.isInteger(registryNext) || registryNext < 1 || registryNext > 0x80000000) {
      throw new Error('O registro de faixas do backup é inválido.');
    }
    const entries = registryEntries.flatMap(([file, row]) => {
      if (typeof file !== 'string' || !Number.isInteger(row?.id) || row.id < 0 || row.id >= registryNext ||
        seenIds.has(row.id) || seenPaths.has(file)) throw new Error('Identificadores de faixa inválidos no backup.');
      seenIds.add(row.id);
      seenPaths.add(file);
      if (!within(dir, file)) return [];
      return [[relocate(file), { id: row.id, identity: '' }]];
    });
    const byPath = new Map(entries);
    const movedTracks = tracks.map(track => {
      const file = within(dir, track.path) && relocate(track.path);
      const row = file && byPath.get(file);
      if (!row || !allowedExtensions.has(path.extname(file).toLowerCase()) || (track.id != null && row.id !== track.id)) throw new Error('A biblioteca do backup tem um caminho ou ID inválido.');
      let stats, real;
      try { real = fs.realpathSync(file); stats = fs.statSync(real); } catch {}
      if (!stats?.isFile() || !within(destination, real) || (track.size > 0 && stats.size !== track.size)) {
        throw new Error('Faltam faixas nesta pasta ou o conteúdo mudou. Escolha a pasta principal com os arquivos da biblioteca.');
      }
      return { ...track, path: file, id: row.id, mtime: 0, identity: '' };
    });
    const editionRoot = typeof snapshot.library.editionRoot === 'string' && path.isAbsolute(snapshot.library.editionRoot)
      ? snapshot.library.editionRoot : dir;
    const library = { dir: destination, editionRoot, tracks: movedTracks };
    const data = {};
    for (const [name, fallback] of Object.entries(DATA)) {
      const value = snapshot.data?.[name] ?? fallback;
      if (!value || typeof value !== 'object' || Array.isArray(value) !== Array.isArray(fallback)) {
        throw new Error('Uma coleção do backup está inválida.');
      }
      data[name] = rewritePaths(value, relocate);
    }
    const covers = {};
    for (const [name, value] of Object.entries(snapshot.covers || {})) {
      validCover(name, value);
      covers[name] = value;
    }
    for (const track of tracks) {
      if (track.album) continue;
      for (const artist of new Set([track.artist, track.albumArtist].filter(Boolean))) {
        const hash = file => crypto.createHash('md5').update(artist + '||' + file).digest('hex');
        const previous = hash(track.path);
        const current = hash(relocate(track.path));
        if (previous === current) continue;
        for (const extension of ['jpg', 'jpeg', 'png', 'webp']) {
          const suffix = '.custom.' + extension;
          if (covers[previous + suffix]) {
            covers[current + suffix] = covers[previous + suffix];
            delete covers[previous + suffix];
          }
        }
      }
    }
    const preferences = { ...filterPreferences(snapshot.preferences), dir: destination, [RESTART_MARKER]: crypto.randomUUID() };
    return { ...snapshot, preferences, library, data, covers, registry: { next: registryNext, entries } };
  }

  function stageLibrary(profile, next) {
    const previous = path.join(profile, 'library.json');
    if (fs.existsSync(previous)) {
      let current;
      try { current = captureLibrary(profile, readJson(path.join(profile, 'preferences-backup.json'), {}).preferences || {}); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (current) atomic(path.join(profile, 'Cobre-biblioteca-anterior.json'), encode(current));
    }
    atomic(path.join(profile, 'library-restore-pending.json'), encode(next));
  }

  function applyPendingLibrary(profile, filterPreferences) {
    const marker = path.join(profile, 'library-restore-pending.json');
    const backup = readJson(marker, null);
    if (!backup) return false;
    checked(backup);
    const preferences = filterPreferences(backup.preferences);
    const write = (name, data) => atomic(path.join(profile, name), JSON.stringify(data));
    const folder = path.join(profile, 'covers');
    fs.mkdirSync(folder, { recursive: true });
    for (const [name, data] of Object.entries(backup.covers || {})) atomic(path.join(folder, name), validCover(name, data));
    // Prefer the imported custom cover when the same album was previously assigned another image format.
    const restored = new Set(Object.keys(backup.covers || {}).map(name => name.slice(0, 32)));
    for (const name of fs.readdirSync(folder)) {
      if (COVER.test(name) && restored.has(name.slice(0, 32)) && !Object.hasOwn(backup.covers, name)) {
        fs.rmSync(path.join(folder, name), { force: true });
      }
    }
    for (const name of Object.keys(DATA)) write(name, backup.data[name]);
    write('track-ids.json', backup.registry);
    write('library.json', backup.library);
    write('preferences-backup.json', { app: 'Cobre Desktop', schema: 1, savedAt: new Date().toISOString(), preferences });
    fs.rmSync(marker);
    return true;
  }

  return { captureLibrary, prepareLibrary, stageLibrary, applyPendingLibrary, readJson, atomic, encode, RESTART_MARKER };
})();

module.exports = { createTrackIds, fileKey, libraryBackup };
