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

// Busca de letras no LRCLIB. A mesma lógica existe em LyricsMatch.kt no Mobile e na TV; mude as três juntas.
const lyricsSearch = (() => {
  // Marcas de edição que não mudam a letra nem o tempo: "(2011 Remaster)", "- Radio Edit", "(feat. X)", "[Bonus Track]".
  const EDITION = String.raw`(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?(?:re-?master(?:ed|izad[oa])?(?:\s+(?:version|edition|\d{4}))?|radio edit|single version|album version|deluxe(?: edition| version)?|bonus track|faixa b[oô]nus|mono|stereo|explicit|clean)(?:\s+\d{4})?`;
  const BRACKETED = new RegExp(String.raw`\s*[([][^\])]*\b(?:${EDITION})\b[^\])]*[\])]`, 'giu');
  const TRAILING = new RegExp(String.raw`\s+[-–—]\s+(?:${EDITION})\s*$`, 'iu');
  const FEATURED = /\s*[([]\s*(?:feat(?:uring)?|ft|part(?:icipação)?)\b\.?[^\])]*[\])]|\s+(?:feat(?:uring)?|ft)\b\.?\s+.*$/giu;
  // Gravações diferentes: a letra pode ser outra e o tempo com certeza é.
  const VERSIONS = [/\b(?:live|ao vivo|en vivo|unplugged)\b/, /\b(?:acoustic|acustic[oa])\b/, /\b(?:remix|rmx|club mix|extended)\b/,
    /\bdemo\b/, /\b(?:karaoke|instrumental|playback)\b/, /\b(?:sped up|slowed|nightcore)\b/];

  const cleanTitle = (value) => {
    const text = String(value || '');
    return text.replace(FEATURED, '').replace(BRACKETED, '').replace(TRAILING, '').replace(/\s+/g, ' ').trim() || text.trim();
  };
  const plain = (value) => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const normalizeTitle = (value) => plain(cleanTitle(value));
  const artistParts = (value) => String(value || '').split(/\s*(?:;|\/|,|&|\+|\bfeat(?:uring)?\b\.?|\bft\b\.?|\bvs\b\.?|\s[xe]\s|\band\b)\s*/i)
    .map(plain).filter(Boolean);
  const primaryArtist = (value) => String(value || '').split(/\s*(?:;|\s\/\s|\bfeat(?:uring)?\b\.?|\bft\b\.?)\s*/i)[0].trim() || String(value || '').trim();

  function overlap(left, right) {
    const a = new Set(left.split(' ').filter(Boolean)), b = new Set(right.split(' ').filter(Boolean));
    if (!a.size || !b.size) return 0;
    let shared = 0;
    for (const token of a) if (b.has(token)) shared++;
    return (2 * shared) / (a.size + b.size);
  }
  const tokenSimilarity = (left, right) => overlap(normalizeTitle(left), normalizeTitle(right));
  function artistSimilarity(left, right) {
    const direct = overlap(plain(left), plain(right));
    if (direct >= 0.9) return direct;
    const a = artistParts(left), b = artistParts(right);
    // "Artista A & Artista B" e "Artista A": o LRCLIB costuma guardar só o principal
    return a.length && b.length && (a[0] === b[0] || a.includes(plain(right)) || b.includes(plain(left))) ? Math.max(direct, 0.9) : direct;
  }
  const versionOf = (value) => { const text = plain(value); return VERSIONS.map((pattern) => pattern.test(text)).join(); };

  const durationGap = (record, meta) => {
    const expected = Number(meta.dur), found = Number(record.duration);
    return expected > 0 && found > 0 ? Math.abs(expected - found) : null;
  };
  // Acima disso é outra gravação ou outro corte: o texto serve, o tempo das linhas não.
  const SYNC_TOLERANCE = 6;
  const usableSync = (record, meta) => !!record.syncedLyrics && (durationGap(record, meta) ?? 0) <= SYNC_TOLERANCE;

  function scoreLyricsRecord(record, meta) {
    if (!record || typeof record !== 'object') return 0;
    const title = tokenSimilarity(meta.title, record.trackName);
    const artist = artistSimilarity(meta.artist, record.artistName);
    if (title < 0.55 || artist < 0.4) return 0;
    let score = title * 0.58 + artist * 0.34;
    if (plain(meta.album) && plain(record.albumName)) score += tokenSimilarity(meta.album, record.albumName) * 0.05;
    else if (plain(meta.album)) score += 0.025;
    const gap = durationGap(record, meta);
    if (gap !== null) score += gap <= 2 ? 0.06 : gap <= SYNC_TOLERANCE ? 0.04 : gap <= 15 ? 0 : gap <= 45 ? -0.06 : -0.16;
    if (versionOf(meta.title + ' ' + (meta.album || '')) !== versionOf(record.trackName + ' ' + (record.albumName || '')) &&
        versionOf(meta.title) !== versionOf(record.trackName)) score -= 0.12;
    if (usableSync(record, meta)) score += 0.06;
    return Math.max(0, score);
  }

  function selectLyricsRecord(records, meta) {
    if (!Array.isArray(records)) return null;
    let best = null, bestScore = 0.72;
    for (const record of records.slice(0, 60)) {
      if (!record || (!record.instrumental && !record.syncedLyrics && !record.plainLyrics)) continue;
      const score = scoreLyricsRecord(record, meta);
      if (score > bestScore || (!best && score === bestScore)) { best = record; bestScore = score; }
    }
    return best;
  }

  const stamps = (text) => (String(text || '').match(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g) || []).length;
  const isSynced = (text) => stamps(text) >= 2;
  const withoutTimes = (text) => String(text || '').replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]|<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '')
    .split('\n').map((line) => line.trim()).join('\n').trim();
  /** Letra de um registro, sem os tempos quando eles são de outra gravação. */
  function recordText(record, meta) {
    if (!record || record.instrumental) return null;
    if (usableSync(record, meta)) return record.syncedLyrics;
    return record.plainLyrics || (record.syncedLyrics ? withoutTimes(record.syncedLyrics) : null);
  }
  /** As duas letras são da mesma música? Evita trocar o texto do usuário pelo de outra. */
  function sameText(left, right) {
    const words = (text) => new Set(plain(withoutTimes(text)).split(' ').filter((word) => word.length > 2));
    const a = words(left), b = words(right);
    if (!a.size || !b.size) return false;
    let shared = 0;
    for (const word of a) if (b.has(word)) shared++;
    return shared / Math.min(a.size, b.size) >= 0.6;
  }

  /** Letra gravada nas tags. O music-metadata devolve objetos, com os tempos separados do texto. */
  function fromTags(tags) {
    let text = '';
    for (const tag of Array.isArray(tags) ? tags : []) {
      if (typeof tag === 'string') { if (isSynced(tag)) return tag; text ||= tag.trim(); continue; }
      const rows = (Array.isArray(tag?.syncText) ? tag.syncText : []).filter((row) => Number.isFinite(row?.timestamp) && row.timestamp >= 0);
      if (rows.length >= 2 && tag.timeStampFormat === 2) {
        return rows.map(({ timestamp, text: line }) => {
          const ms = Math.round(timestamp), pad = (n, size = 2) => String(n).padStart(size, '0');
          return `[${pad(Math.floor(ms / 60_000))}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}]${String(line || '').trim()}`;
        }).join('\n');
      }
      if (typeof tag?.text === 'string') { if (isSynced(tag.text)) return tag.text; text ||= tag.text.trim(); }
    }
    return text;
  }

  function createLyricsLookup({ fetchOnline, userAgent, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    if (typeof fetchOnline !== 'function') throw new TypeError('fetchOnline is required');
    const headers = { 'User-Agent': String(userAgent || 'Cobre Desktop') };
    const query = values => new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString();

    function session() {
      let retriedRateLimit = false;
      const deadline = Date.now() + 24_000;
      const state = { usable: false };
      state.request = async (url) => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) return null;
        let response;
        try { response = await fetchOnline(url, { headers, timeoutMs: Math.min(8000, remaining) }); }
        catch { return null; }
        if (response.status === 429 && !retriedRateLimit) {
          retriedRateLimit = true;
          const retryAfter = Number(response.headers?.get?.('retry-after'));
          const delay = Math.max(250, Math.min(3000, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000));
          await wait(Math.min(delay, Math.max(0, deadline - Date.now())));
          const retryBudget = deadline - Date.now();
          if (retryBudget <= 0) return null;
          try { response = await fetchOnline(url, { headers, timeoutMs: Math.min(8000, retryBudget) }); }
          catch { return null; }
        }
        if (response.status === 404) { state.usable = true; return []; }
        if (!response.ok) return null;
        try {
          const data = await response.json();
          state.usable = true;
          return Array.isArray(data) ? data : [data];
        } catch { return null; }
      };
      return state;
    }

    /** Texto da letra; false quando não existe (ou é instrumental); null quando não deu para consultar. */
    async function lookup(meta) {
      if (!meta?.title || !meta?.artist) return null;
      const online = session();
      const found = [];
      const settled = () => {
        const best = selectLyricsRecord(found, meta);
        return best && (best.instrumental || usableSync(best, meta)) ? best : null;
      };
      const title = cleanTitle(meta.title), artist = primaryArtist(meta.artist), duration = Math.round(Number(meta.dur) || 0);
      const urls = [
        'https://lrclib.net/api/get?' + query({ artist_name: meta.artist, track_name: meta.title, album_name: meta.album,
          duration: duration >= 1 && duration <= 3600 ? duration : '' }),
        // sem o álbum: a mesma gravação costuma estar cadastrada pela coletânea ou pelo single
        'https://lrclib.net/api/search?' + query({ track_name: title, artist_name: artist }),
        'https://lrclib.net/api/search?' + query({ q: `${title} ${artist}` }),
      ];
      for (const url of urls) {
        found.push(...await online.request(url) || []);
        const best = settled();
        if (best) return recordText(best, meta) || false;
      }
      const best = selectLyricsRecord(found, meta);
      if (best) return recordText(best, meta) || false;
      return online.usable ? false : null;
    }

    /** Opções para a escolha manual, da mais parecida para a menos. */
    lookup.search = async (text, meta) => {
      const rows = await session().request('https://lrclib.net/api/search?' + query({ q: String(text || '').slice(0, 200) }));
      if (!rows) return null;
      return rows.filter((row) => row && (row.syncedLyrics || row.plainLyrics)).slice(0, 20).map((row) => ({
        id: row.id, title: String(row.trackName || '').slice(0, 200), artist: String(row.artistName || '').slice(0, 200),
        album: String(row.albumName || '').slice(0, 200), dur: Number(row.duration) || 0, synced: !!row.syncedLyrics,
        fits: usableSync(row, meta), text: row.syncedLyrics || row.plainLyrics, score: scoreLyricsRecord(row, meta),
      })).sort((a, b) => b.score - a.score);
    };
    return lookup;
  }

  return { cleanTitle, normalizeTitle, primaryArtist, artistSimilarity, tokenSimilarity, usableSync, recordText, scoreLyricsRecord,
    selectLyricsRecord, isSynced, withoutTimes, sameText, fromTags, createLyricsLookup };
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

// Volume gravado nas tags (ReplayGain em MP3, FLAC, M4A, APE...; R128 em Opus).
function loudnessTags(native) {
  const found = {};
  for (const { id, value } of Object.values(native || {}).flat()) {
    const name = /(?:^|:)(replaygain_(?:track|album)_(?:gain|peak)|r128_(?:track|album)_gain)$/i.exec(String(id || ''))?.[1].toLowerCase();
    if (!name || found[name] !== undefined) continue;
    const text = String(Array.isArray(value) ? value[0] : value?.text ?? value ?? '').trim();
    const number = Number(/^[-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[-+]?\d+)?/i.exec(text)?.[0].replace(',', '.') ?? NaN);
    if (Number.isFinite(number)) found[name] = number;
  }
  // R128 é relativo a -23 LUFS, em 1/256 dB; o ReplayGain usa -18.
  const gain = (kind) => [found[`replaygain_${kind}_gain`], found[`r128_${kind}_gain`] / 256 + 5].find((value) => value >= -60 && value <= 24) ?? null;
  const peak = (kind) => { const value = found[`replaygain_${kind}_peak`]; return value > 0 && value <= 20 ? value : null; };
  const track = gain('track'), album = gain('album');
  return track === null && album === null ? null : { track, trackPeak: peak('track'), album, albumPeak: peak('album') };
}

/** Volume medido pelo Cobre nas faixas sem tag. Uma linha por arquivo: [ganho, pico, parte ouvida, data, tamanho]. */
function createLoudnessStore({ load, save, dirname }) {
  let rows;
  const all = () => {
    if (!rows) { const saved = load(); rows = new Map(Object.entries(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}).filter(([, row]) => Array.isArray(row) && row.length === 5)); }
    return rows;
  };
  const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  return {
    get(file, stat) {
      const row = all().get(file);
      return row && Math.abs(row[3] - stat.mtimeMs) < 1 && row[4] === stat.size ? { track: row[0], trackPeak: row[1], heard: row[2] } : null;
    },
    set(file, stat, { gain, peak, heard }) {
      if (![gain, peak, heard].every(Number.isFinite) || gain < -60 || gain > 40 || peak <= 0 || peak > 20 || heard <= 0) return false;
      const before = this.get(file, stat);
      if (before && before.heard > heard + 0.02) return false;
      all().set(file, [+gain.toFixed(2), +peak.toFixed(4), +Math.min(1, heard).toFixed(2), stat.mtimeMs, stat.size]);
      save(Object.fromEntries(rows));
      return true;
    },
    /** Palpite para a primeira vez: o disco da faixa, depois o resto da coleção. */
    guess(file) {
      const folder = dirname(file), near = [], every = [];
      for (const [name, row] of all()) { every.push(row[0]); if (dirname(name) === folder) near.push(row[0]); }
      return Math.min(0, near.length ? median(near) : every.length >= 5 ? median(every) : -6);
    },
  };
}

/** Audições do Last.fm: entram na fila antes do envio e só saem depois da confirmação. */
function createScrobbleQueue({ load, save, send, now = Date.now }) {
  const MAX_AGE = 14 * 86_400_000, MAX_ITEMS = 3000; // o Last.fm recusa audições com mais de 14 dias
  const read = () => { const rows = load(); return (Array.isArray(rows) ? rows : []).filter((row) => row?.user && row.artist && row.track && row.ts * 1000 > now() - MAX_AGE); };
  const remove = (sent) => { const keys = new Set(sent.map((row) => JSON.stringify(row))); save(read().filter((row) => !keys.has(JSON.stringify(row)))); };
  const mine = (user) => read().filter((row) => row.user === user);
  let running = null;
  async function run(user) {
    for (;;) {
      const batch = mine(user).slice(0, 50);
      if (!batch.length) return 'ok';
      const result = await send(batch);
      if (result === 'ok') { remove(batch); continue; }
      if (result !== 'refused') return result;
      if (batch.length === 1) { remove(batch); continue; }
      for (const row of batch) { // uma faixa recusada não leva as outras junto
        const single = await send([row]);
        if (single !== 'ok' && single !== 'refused') return single;
        remove([row]);
      }
    }
  }
  return {
    add(user, { artist, track, album, ts }) {
      if (!user || !artist || !track || !Number.isInteger(ts)) return false;
      save([...read(), { user, artist: String(artist), track: String(track), album: String(album || ''), ts }].slice(-MAX_ITEMS));
      return true;
    },
    pending: (user) => mine(user).length,
    flush(user) { running ||= run(user).finally(() => { running = null; }); return running; },
  };
}
/** O que fazer com a resposta do Last.fm. */
function scrobbleResult(answer) {
  if (!answer?.error) return answer?.scrobbles ? 'ok' : 'retry';
  if ([8, 11, 16, 29].includes(answer.error)) return 'retry';
  return [4, 9, 10, 13, 14, 15, 17, 26].includes(answer.error) ? 'session' : 'refused';
}

/** Avisa quando músicas entram, mudam ou saem da pasta. Espera a cópia terminar antes de avisar. */
function createFolderWatch({ watch, isAudio, notify, quietMs = 4000, limitMs = 60_000 }) {
  let watcher = null, folder = null, enabled = true, timer = null, since = 0;
  const relevant = (name) => {
    if (!name) return true;
    const extension = /\.[a-z0-9]{2,5}$/i.exec(String(name))?.[0];
    return !extension || isAudio(extension.toLowerCase()); // sem extensão: provavelmente uma pasta
  };
  const stop = () => { clearTimeout(timer); timer = null; since = 0; watcher?.close(); watcher = null; };
  const start = () => {
    if (watcher || !enabled || !folder) return;
    try {
      const current = watch(folder, { recursive: true }, (_event, name) => {
        if (watcher !== current || !relevant(name)) return;
        since ||= Date.now();
        clearTimeout(timer);
        timer = setTimeout(() => { timer = null; since = 0; notify(folder); }, Math.max(0, Math.min(quietMs, since + limitMs - Date.now())));
        timer.unref?.();
      });
      watcher = current;
      current.on('error', () => { if (watcher === current) stop(); }); // pasta desconectada
    } catch { watcher = null; } // rede ou sistema sem suporte: continua valendo a verificação ao abrir
  };
  return {
    follow(next) { if (next !== folder) { stop(); folder = next; } start(); },
    enable(value) { enabled = !!value; if (enabled) start(); else stop(); },
    stop, get active() { return !!watcher; },
  };
}

module.exports = { createTrackIds, fileKey, libraryBackup, lyricsSearch, jsonFiles, playlistFiles, loudnessTags, createLoudnessStore, createScrobbleQueue, scrobbleResult, createFolderWatch };
