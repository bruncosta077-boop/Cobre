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

// Este arquivo reúne módulos que só o processo principal usa. Um arquivo novo no pacote de atualização seria recusado
// pelos atualizadores das versões já instaladas sem app.asar, então código novo do processo principal entra aqui.

// Busca de letras no LRCLIB.
const lyricsSearch = (() => {
  function normalizeTitle(value) {
    return String(value || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s*[([][^\])]*(?:remaster(?:ed)?|radio edit|single version|album version|deluxe edition)[^\])]*[\])]/g, ' ')
      .replace(/\b(feat(?:uring)?|ft)\.?\s+.*$/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  function tokenSimilarity(left, right) {
    const a = new Set(normalizeTitle(left).split(/\s+/).filter(Boolean));
    const b = new Set(normalizeTitle(right).split(/\s+/).filter(Boolean));
    if (!a.size || !b.size) return 0;
    let shared = 0;
    for (const token of a) if (b.has(token)) shared++;
    return (2 * shared) / (a.size + b.size);
  }

  function scoreLyricsRecord(record, meta) {
    if (!record || typeof record !== 'object') return 0;
    const title = tokenSimilarity(meta.title, record.trackName);
    const artist = tokenSimilarity(meta.artist, record.artistName);
    if (title < 0.55 || artist < 0.4) return 0;

    const albumExpected = normalizeTitle(meta.album);
    const albumFound = normalizeTitle(record.albumName);
    let score = title * 0.58 + artist * 0.34;
    if (albumExpected && albumFound) score += tokenSimilarity(meta.album, record.albumName) * 0.08;
    else if (albumExpected) score += 0.04;

    const expectedDuration = Number(meta.dur);
    const foundDuration = Number(record.duration);
    if (expectedDuration > 0 && foundDuration > 0) {
      const difference = Math.abs(expectedDuration - foundDuration);
      if (difference <= 3) score += 0.04;
      else if (difference <= 12) score += 0.02;
      else if (difference > 45) score -= 0.08;
    }
    if (record.syncedLyrics) score += 0.005;
    return Math.max(0, Math.min(1, score));
  }

  function selectLyricsRecord(records, meta) {
    if (!Array.isArray(records)) return null;
    let best = null;
    let bestScore = 0.72;
    for (const record of records.slice(0, 20)) {
      if (!record || (!record.instrumental && !record.syncedLyrics && !record.plainLyrics)) continue;
      const score = scoreLyricsRecord(record, meta);
      if (score >= bestScore) {
        best = record;
        bestScore = score;
      }
    }
    return best;
  }

  function createLyricsLookup({ fetchOnline, userAgent, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    if (typeof fetchOnline !== 'function') throw new TypeError('fetchOnline is required');
    const headers = { 'User-Agent': String(userAgent || 'Cobre Desktop') };

    return async function lookupLyrics(meta) {
      if (!meta?.title || !meta?.artist) return null;
      let retriedRateLimit = false;
      let hadUsableResponse = false;
      const deadline = Date.now() + 24_000;
      const request = async (url) => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) return { kind: 'unavailable' };
        let response;
        try { response = await fetchOnline(url, { headers, timeoutMs: Math.min(8000, remaining) }); }
        catch { return { kind: 'unavailable' }; }
        if (response.status === 429 && !retriedRateLimit) {
          retriedRateLimit = true;
          const retryAfter = Number(response.headers?.get?.('retry-after'));
          const delay = Math.max(250, Math.min(3000, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000));
          await wait(Math.min(delay, Math.max(0, deadline - Date.now())));
          const retryBudget = deadline - Date.now();
          if (retryBudget <= 0) return { kind: 'unavailable' };
          try { response = await fetchOnline(url, { headers, timeoutMs: Math.min(8000, retryBudget) }); }
          catch { return { kind: 'unavailable' }; }
        }
        if (response.status === 404) {
          hadUsableResponse = true;
          return { kind: 'missing' };
        }
        if (!response.ok) return { kind: 'unavailable' };
        try {
          const data = await response.json();
          hadUsableResponse = true;
          return { kind: 'ok', data };
        } catch { return { kind: 'unavailable' }; }
      };
      const query = values => new URLSearchParams(values).toString();
      const getLyrics = (records) => {
        const record = selectLyricsRecord(records, meta);
        if (!record) return null;
        if (record.instrumental) return false;
        return record.syncedLyrics || record.plainLyrics || null;
      };

      const exact = await request('https://lrclib.net/api/get?' + query({
        artist_name: meta.artist,
        track_name: meta.title,
        album_name: meta.album || '',
        duration: Math.round(Number(meta.dur) || 0)
      }));
      if (exact.kind === 'ok') {
        const lyrics = getLyrics([exact.data]);
        if (lyrics !== null) return lyrics;
      }

      const structured = await request('https://lrclib.net/api/search?' + query({
        track_name: meta.title,
        artist_name: meta.artist,
        album_name: meta.album || ''
      }));
      if (structured.kind === 'ok') {
        const lyrics = getLyrics(structured.data);
        if (lyrics !== null) return lyrics;
      }

      const broad = await request('https://lrclib.net/api/search?' + query({
        q: [meta.title, meta.artist, meta.album].filter(Boolean).join(' ')
      }));
      if (broad.kind === 'ok') {
        const lyrics = getLyrics(broad.data);
        if (lyrics !== null) return lyrics;
      }
      return hadUsableResponse ? false : null;
    };
  }

  return { normalizeTitle, tokenSimilarity, scoreLyricsRecord, selectLyricsRecord, createLyricsLookup };
})();

// Dados do usuário em JSON. Gravar por cima do arquivo deixava-o pela metade se o computador desligasse no meio, e a
// próxima abertura começava do zero: playlists, notas e histórico se perdiam.
const jsonFiles = {
  read(file, fallback) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { return fallback; }
    try { return JSON.parse(text); }
    catch {
      try { fs.copyFileSync(file, file + '.corrompido', fs.constants.COPYFILE_EXCL); } catch { /* já existe uma cópia */ }
      return fallback;
    }
  },
  save(file, value, indent) {
    const text = JSON.stringify(value, null, indent);
    try { libraryBackup.atomic(file, text); }
    catch { try { fs.writeFileSync(file, text); } catch { /* disco cheio ou protegido */ } } // antivírus pode bloquear a troca
  },
};

// Playlists portáteis em M3U8: lê, escreve e associa as faixas à biblioteca atual.
const playlistFiles = (() => {
  const { fileURLToPath } = require('node:url');
  const nodePath = require('node:path');
  const MAX_ENTRIES = 20_000;
  const plain = (value) => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const label = (track) => [track.artist, track.title].filter(Boolean).join(' - ').replace(/[\r\n]+/g, ' ').trim();

  function decode(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('windows-1252').decode(bytes); } // .m3u antigos
  }

  function format(name, tracks, folder, paths = nodePath) {
    const lines = ['#EXTM3U', '#PLAYLIST:' + String(name || '').replace(/[\r\n]+/g, ' ').trim()];
    for (const track of tracks) {
      if (typeof track?.path !== 'string' || !paths.isAbsolute(track.path) || /[\r\n]/.test(track.path)) continue;
      const duration = Number(track.dur) > 0 ? Math.round(Number(track.dur)) : -1;
      // relativo quando possível: a playlist continua valendo se a pasta inteira mudar de lugar
      const relative = paths.relative(folder, track.path);
      lines.push(`#EXTINF:${duration},${label(track)}`, relative.startsWith('#') ? '.' + paths.sep + relative : relative);
    }
    return lines.join('\r\n') + '\r\n';
  }

  function parse(text, folder, paths = nodePath) {
    const entries = [];
    let name = '', info = null;
    for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('#')) {
        const extinf = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)[^,]*,(.*)$/i.exec(line);
        if (extinf) info = { dur: Number(extinf[1]), label: extinf[2].trim() };
        else if (/^#PLAYLIST:/i.test(line)) name = line.slice(10).trim();
        continue;
      }
      let file = null;
      if (/^file:/i.test(line)) {
        try { file = fileURLToPath(line, { windows: paths.sep === '\\' }); } catch { /* endereço inválido: tenta pelo título */ }
      } else if (!/^[a-z][a-z0-9+.-]+:\/\//i.test(line)) {
        file = paths.resolve(folder, paths.sep === '/' ? line.replaceAll('\\', '/') : line);
      }
      if (entries.length >= MAX_ENTRIES) throw new Error('A playlist passa do limite de 20.000 faixas.');
      entries.push({ path: file, label: info?.label || '', dur: info?.dur || 0, line });
      info = null;
    }
    return { name, entries };
  }

  function match(entries, tracks, paths = nodePath) {
    const fold = (file) => { const value = paths.normalize(file).normalize('NFC'); return paths.sep === '\\' ? value.toLowerCase() : value; };
    const fileName = (file) => paths.basename(file).normalize('NFC').toLowerCase();
    const byPath = new Map(), byLabel = new Map(), byName = new Map();
    const add = (map, key, track) => { if (key) map.set(key, [...(map.get(key) || []), track]); };
    for (const track of tracks) {
      byPath.set(fold(track.path), track);
      add(byLabel, track.title && track.artist ? plain(label(track)) : '', track);
      add(byName, fileName(track.path), track);
    }
    const found = new Set(), missing = [], ambiguous = [];
    for (const entry of entries) {
      const exact = entry.path && byPath.get(fold(entry.path));
      if (exact) { found.add(exact.path); continue; }
      const sameLength = (track) => !(entry.dur > 0 && track.dur > 0) || Math.abs(track.dur - entry.dur) <= 3;
      const name = entry.path ? fileName(entry.path) : '';
      let options = (byLabel.get(plain(entry.label)) || []).filter(sameLength);
      if (options.length > 1) {
        const sameFile = options.filter((track) => fileName(track.path) === name);
        if (sameFile.length === 1) options = sameFile;
      }
      if (!options.length) options = (byName.get(name) || []).filter(sameLength);
      if (options.length === 1) found.add(options[0].path);
      else (options.length ? ambiguous : missing).push(entry.label || (entry.path ? paths.basename(entry.path) : entry.line));
    }
    return { paths: [...found], missing, ambiguous };
  }
  return { decode, format, parse, match };
})();

module.exports = { createTrackIds, fileKey, libraryBackup, lyricsSearch, jsonFiles, playlistFiles };
