const { app, BrowserWindow, dialog, ipcMain, globalShortcut, shell, nativeImage, Tray, Menu, clipboard, screen, safeStorage, protocol, net, nativeTheme } = require('electron');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const mm = require('music-metadata');

const { Readable } = require('node:stream');
const parseByteRange = require('./byte-range');
const { createTrackIds, fileKey, libraryBackup, playlistFiles, jsonFiles, lyricsSearch, loudnessTags, createLoudnessStore, createFolderWatch } = require('./track-ids');
const audioEngine = require('cobre-audio');
const EXT = new Set(Object.keys(audioEngine.formats).map(ext => '.' + ext));
protocol.registerSchemesAsPrivileged([{ scheme: 'cobre', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);
// Mesma identidade do atalho criado pelo instalador: os controles de mídia do Windows mostram “Cobre”.
if (process.platform === 'win32' && app.isPackaged) app.setAppUserModelId('com.cobre.desktop');
let win;
const sourceCodecs = new Map();
require('./exclusive-main')({ app, ipcMain, getWin: () => win });
let preferenceSnapshot = {};
let preferenceSnapshotJson = '';

const preferenceFile = () => path.join(app.getPath('userData'), 'preferences-backup.json');
function filterPreferences(input) {
  const source = Array.isArray(input) ? input : Object.entries(input && typeof input === 'object' ? input : {});
  const out = {};
  let bytes = 0;
  for (const entry of source) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const key = String(entry[0] ?? '');
    const value = entry[1];
    if (!/^[a-zA-Z0-9._-]{1,100}$/.test(key) || /token|secret|password|apikey|api[_-]?key|auth|remote.?key|access.?key|lan.?key/i.test(key) || typeof value !== 'string' || value.length > 256_000) continue;
    bytes += Buffer.byteLength(key) + Buffer.byteLength(value);
    if (bytes > 1_500_000) break;
    out[key] = value;
  }
  return out;
}
function readPreferenceSnapshot() {
  try {
    const data = JSON.parse(fs.readFileSync(preferenceFile(), 'utf8'));
    if (data.app !== 'Cobre Desktop' || data.schema !== 1) return {};
    return filterPreferences(data.preferences);
  } catch { return {}; }
}
function writePreferenceSnapshot(input) {
  const preferences = filterPreferences(input);
  if (!Object.keys(preferences).length) return false;
  const contents = JSON.stringify({ app: 'Cobre Desktop', schema: 1, savedAt: new Date().toISOString(), preferences }, null, 2);
  const file = preferenceFile(), temp = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temp, contents);
  fs.renameSync(temp, file);
  preferenceSnapshot = preferences;
  preferenceSnapshotJson = JSON.stringify(preferences);
  return true;
}
ipcMain.on('preferences:bootstrap', (event) => { event.returnValue = preferenceSnapshot; });
ipcMain.handle('preferences:save', (_event, input) => {
  const safe = filterPreferences(input), serialized = JSON.stringify(safe);
  if (serialized !== preferenceSnapshotJson) writePreferenceSnapshot(safe);
  return true;
});
ipcMain.handle('preferences:export', async (_event, input) => {
  const preferences = filterPreferences(input);
  const result = await dialog.showSaveDialog(win, { title: 'Salvar backup do Cobre', defaultPath: 'Cobre-configuracoes-backup.json', filters: [{ name: 'Backup do Cobre', extensions: ['json'] }] });
  if (result.canceled || !result.filePath) return false;
  fs.writeFileSync(result.filePath, JSON.stringify({ app: 'Cobre Desktop', schema: 1, savedAt: new Date().toISOString(), preferences }, null, 2));
  writePreferenceSnapshot(preferences);
  return true;
});
ipcMain.handle('preferences:import', async () => {
  const result = await dialog.showOpenDialog(win, { title: 'Restaurar backup do Cobre', properties: ['openFile'], filters: [{ name: 'Backup do Cobre', extensions: ['json'] }] });
  if (result.canceled || !result.filePaths[0]) return null;
  const file = result.filePaths[0], stat = fs.statSync(file);
  if (stat.size > 2_000_000) throw new Error('O arquivo de backup excede o limite de 2 MB.');
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (parsed.app !== 'Cobre Desktop' || parsed.schema !== 1) throw new Error('Este arquivo não é um backup compatível do Cobre Desktop.');
  const preferences = filterPreferences(parsed.preferences);
  if (!Object.keys(preferences).length) throw new Error('O backup não contém preferências válidas.');
  writePreferenceSnapshot(preferences);
  return preferences;
});

function currentLibraryBackup(input) {
  return libraryBackup.captureLibrary(app.getPath('userData'), filterPreferences(input));
}
ipcMain.handle('library:backup-export', async (event, input) => {
  if (!fromPlayer(event)) return false;
  const archive = currentLibraryBackup(input);
  const result = await dialog.showSaveDialog(win, {
    title: 'Salvar biblioteca do Cobre',
    defaultPath: 'Cobre-biblioteca.json',
    filters: [{ name: 'Biblioteca do Cobre', extensions: ['json'] }],
  });
  if (result.canceled || !result.filePath) return false;
  libraryBackup.atomic(result.filePath, libraryBackup.encode(archive));
  return true;
});
ipcMain.handle('library:recover', async (event, mode, input) => {
  if (!fromPlayer(event) || !['move', 'restore'].includes(mode)) return false;
  let archive;
  if (mode === 'restore') {
    const result = await dialog.showOpenDialog(win, {
      title: 'Abrir backup da biblioteca',
      properties: ['openFile'],
      filters: [{ name: 'Biblioteca do Cobre', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePaths[0]) return false;
    archive = libraryBackup.readJson(result.filePaths[0]);
  } else {
    archive = currentLibraryBackup(input);
  }
  const location = await dialog.showOpenDialog(win, {
    title: 'Escolher a pasta que contém as músicas desta biblioteca',
    properties: ['openDirectory'],
  });
  if (location.canceled || !location.filePaths[0]) return false;
  const recovered = libraryBackup.prepareLibrary(archive, location.filePaths[0], filterPreferences, EXT);
  const answer = await dialog.showMessageBox(win, {
    type: 'question',
    title: mode === 'move' ? 'Confirmar novo local' : 'Restaurar biblioteca',
    message: recovered.library.tracks.length + ' faixas localizadas na pasta escolhida.',
    detail: 'O Cobre cria uma cópia da biblioteca atual antes de aplicar a mudança e reiniciar.',
    buttons: ['Cancelar', 'Continuar'], cancelId: 0, defaultId: 0,
  });
  if (answer.response !== 1) return false;
  writePreferenceSnapshot(input);
  libraryBackup.stageLibrary(app.getPath('userData'), recovered);
  ++activeLibraryScan;
  app.relaunch();
  app.quit();
  return true;
});

async function migrateLegacyPreferences() {
  preferenceSnapshot = readPreferenceSnapshot();
  preferenceSnapshotJson = JSON.stringify(preferenceSnapshot);
  if (Object.keys(preferenceSnapshot).length) return;
  let legacy;
  try {
    legacy = new BrowserWindow({ show: false, width: 1, height: 1, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true } });
    await legacy.loadURL(pathToFileURL(path.join(__dirname, 'index.html')).href);
    const raw = await legacy.webContents.executeJavaScript('JSON.stringify(Object.entries(localStorage))');
    const migrated = filterPreferences(JSON.parse(raw || '[]'));
    if (Object.keys(migrated).length) {
      writePreferenceSnapshot(migrated);
      console.info(`Backup local criado a partir de ${Object.keys(migrated).length} preferências antigas do Cobre.`);
    }
  } catch (error) {
    console.warn('Migração das preferências antigas do Cobre não concluída:', error.message);
  } finally {
    if (legacy && !legacy.isDestroyed()) legacy.destroy();
  }
}

const mediaById = new Map();
const mediaIdByPath = new Map();
const APP_FILES = new Set([
  'index.html', 'desktop-library-api.js', 'exclusive-renderer.js', 'exclusive-worklet.js', 'renderer.js', 'playback-duration.js', 'features.js', 'mini.html', 'mini-renderer.js', 'account.html', 'account-renderer.js',
  'theme.js', 'layout.js', 'styles/tokens.css', 'styles/fonts.css', 'styles/app.css',
  'fonts/bricolage-latin.woff2', 'fonts/bricolage-latin-ext.woff2', 'fonts/jetbrains-mono-latin.woff2', 'fonts/jetbrains-mono-latin-ext.woff2'
]);
// Cor de fundo da janela antes da página pintar: segue o tema salvo (theme.js), para o tema claro não piscar escuro.
const themeBackground = () => {
  const t = preferenceSnapshot.theme;
  return t === 'light' || (t === 'system' && !nativeTheme.shouldUseDarkColors) ? '#f4efe8' : '#121110';
};
const mediaUrl = (file) => {
  const absolute = path.resolve(file);
  let id = mediaIdByPath.get(absolute);
  if (!id) { id = crypto.randomUUID(); mediaIdByPath.set(absolute, id); mediaById.set(id, absolute); }
  return `cobre://app/media/${id}`;
};
// Miniaturas: a grade mostra capas de 160 px, e abrir a original (1000 px ou mais) custa de 4 a 6 MB por capa na tela.
const COVER_SIZES = [192, 384, 768];
const IMAGE_FILE = /\.(?:jpe?g|png)$/i;
const thumbDir = () => path.join(app.getPath('userData'), 'covers', 'mini');
let thumbChain = Promise.resolve();
async function coverThumb(file, size) {
  if (!COVER_SIZES.includes(size) || !IMAGE_FILE.test(file)) return null;
  const { mtimeMs, size: bytes } = await fs.promises.stat(file);
  const target = path.join(thumbDir(), crypto.createHash('md5').update([file, mtimeMs, bytes, size].join('|')).digest('hex') + '.jpg');
  const saved = await fs.promises.readFile(target).catch(() => null);
  if (saved?.length) return saved;
  const job = thumbChain.then(async () => {
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) return null;
    const { width, height } = image.getSize();
    if (Math.min(width, height) <= size * 1.2) return null; // a original já é pequena
    const small = image.resize({ ...(width <= height ? { width: size } : { height: size }), quality: 'good' }).toJPEG(88);
    await fs.promises.mkdir(thumbDir(), { recursive: true });
    const temporary = target + '.' + crypto.randomUUID();
    await fs.promises.writeFile(temporary, small).then(() => fs.promises.rename(temporary, target)).catch(() => fs.promises.rm(temporary, { force: true }));
    return small;
  });
  thumbChain = job.catch(() => {}).then(() => new Promise(setImmediate)); // uma por vez, sem travar a janela
  return job;
}
/** Miniaturas de capas antigas ou trocadas não são mais lidas; sobram as 4.000 mais recentes. */
async function trimThumbs() {
  const files = await fs.promises.readdir(thumbDir()).catch(() => []);
  if (files.length <= 4_000) return;
  const rows = await Promise.all(files.map(async (name) => ({ name, time: (await fs.promises.stat(path.join(thumbDir(), name)).catch(() => null))?.mtimeMs || 0 })));
  for (const { name } of rows.sort((a, b) => b.time - a.time).slice(4_000)) await fs.promises.rm(path.join(thumbDir(), name), { force: true }).catch(() => {});
}
app.whenReady().then(() => setTimeout(() => void trimThumbs().catch(() => {}), 60_000).unref?.());
// Ler as tags com a capa embutida carrega o cabeçalho inteiro na memória: no máximo três arquivos por vez.
const coverSlots = { busy: 0, waiting: [] };
async function withCoverSlot(work) {
  if (coverSlots.busy >= 3) await new Promise((resolve) => coverSlots.waiting.push(resolve)); else coverSlots.busy++;
  try { return await work(); }
  finally { const next = coverSlots.waiting.shift(); if (next) next(); else coverSlots.busy--; }
}
function resolveMediaUrl(value) {
  try { const url = new URL(value); if (url.protocol !== 'cobre:' || url.hostname !== 'app') return null; return mediaById.get(url.pathname.split('/')[2]) || null; } catch { return null; }
}
let preparation;
const fromPlayer = event => event.sender === win?.webContents && event.senderFrame?.url === 'cobre://app/index.html';
ipcMain.handle('audio:prepare', async (event, url, id) => {
  if (!fromPlayer(event) || !Number.isSafeInteger(id) || id < 1 || typeof url !== 'string') return { ok: false };
  const file = resolveMediaUrl(url);
  if (!file || !sourceCodecs.has(file) || !EXT.has(path.extname(file).toLowerCase())) return { ok: false };
  preparation?.controller.abort();
  const job = { id, controller: new AbortController() };
  preparation = job;
  const { signal } = job.controller;
  const abort = () => job.controller.abort();
  event.sender.once('destroyed', abort);
  const navigation = (_e, _url, _same, mainFrame) => { if (mainFrame) abort(); };
  event.sender.on('did-start-navigation', navigation);
  try {
    const converted = await audioEngine.compatibleFile(file, path.join(app.getPath('userData'), 'decoded-audio'),
      signal, sourceCodecs.get(file), seconds => {
        if (!signal.aborted && !event.sender.isDestroyed()) event.sender.send('audio:progress', id, seconds);
      });
    const metadata = await mm.parseFile(converted, { skipCovers: true }).catch(() => null);
    signal.throwIfAborted();
    const format = metadata?.format;
    return { ok: true, url: mediaUrl(converted), rate: format?.sampleRate, bits: format?.bitsPerSample, channels: format?.numberOfChannels };
  } catch { return { ok: false, canceled: signal.aborted }; }
  finally {
    event.sender.removeListener('destroyed', abort);
    event.sender.removeListener('did-start-navigation', navigation);
    if (preparation === job) preparation = null;
  }
});
ipcMain.on('audio:cancel', (event, id) => {
  if (fromPlayer(event) && preparation?.id === id) preparation.controller.abort();
});
// Volume igual entre as músicas: a tag do arquivo vale mais; sem ela, o que o Cobre mediu enquanto tocava.
const LVF = () => path.join(app.getPath('userData'), 'loudness.json');
const loudnessStore = createLoudnessStore({ load: () => jsonFiles.read(LVF(), {}), save: (rows) => jsonFiles.save(LVF(), rows), dirname: path.dirname });
ipcMain.handle('loudness:get', async (event, url) => {
  const file = fromPlayer(event) && typeof url === 'string' ? resolveMediaUrl(url) : null;
  if (!file || !EXT.has(path.extname(file).toLowerCase())) return null;
  const stat = await fs.promises.stat(file).catch(() => null);
  if (!stat?.isFile()) return null;
  const tags = await mm.parseFile(file, { skipCovers: true }).then((data) => loudnessTags(data.native), () => null);
  return tags || loudnessStore.get(file, stat) || { guess: loudnessStore.guess(file) };
});
ipcMain.handle('loudness:save', async (event, url, measured) => {
  const file = fromPlayer(event) && typeof url === 'string' ? resolveMediaUrl(url) : null;
  if (!file || !EXT.has(path.extname(file).toLowerCase()) || !measured || typeof measured !== 'object') return false;
  const stat = await fs.promises.stat(file).catch(() => null);
  return !!stat?.isFile() && loudnessStore.set(file, stat, measured);
});
function installAppProtocol() {
  protocol.handle('cobre', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'app' || url.username || url.password) return new Response('Not found', { status: 404 });
      let file;
      if (url.pathname.startsWith('/phone-media/')) {
        return await cobreIdentity.readPhoneMedia?.(request, url) ?? new Response(null, { status: 404 });
      }
      if (url.pathname.startsWith('/media/')) {
        file = mediaById.get(url.pathname.slice('/media/'.length));
        if (!file || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
        if (url.searchParams.get('compat') === '1') {
          if (!EXT.has(path.extname(file).toLowerCase())) return new Response('Unsupported audio', { status: 415 });
          file = await audioEngine.compatibleFile(file, path.join(app.getPath('userData'), 'decoded-audio'), request.signal, sourceCodecs.get(file));
        }
        const mime = audioEngine.formats[path.extname(file).slice(1).toLowerCase()];
        if (mime) {
          const { size } = await fs.promises.stat(file);
          const range = parseByteRange(request.headers.get('range'), size);
          if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
          const headers = { 'Content-Type': mime, 'Content-Length': String(range.length), 'Accept-Ranges': 'bytes' };
          if (range.partial) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`;
          const body = request.method === 'HEAD' || !range.length ? null : Readable.toWeb(
            fs.createReadStream(file, { start: range.start, end: range.end, signal: request.signal })
          );
          return new Response(body, { status: range.partial ? 206 : 200, headers });
        }
        const small = url.searchParams.has('s') ? await coverThumb(file, Number(url.searchParams.get('s'))).catch(() => null) : null;
        if (small) return new Response(small, { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(small.length) } });
        return net.fetch(pathToFileURL(file).href, { headers: request.headers, signal: request.signal });
      }
      const relative = decodeURIComponent(url.pathname.replace(/^\//, '') || 'index.html');
      if (!APP_FILES.has(relative)) return new Response('Not found', { status: 404 });
      file = path.join(__dirname, relative);
      const response = await net.fetch(pathToFileURL(file).href);
      const headers = new Headers(response.headers);
      headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'none'");
      headers.set('X-Content-Type-Options', 'nosniff');
      // arquivos do próprio app: sempre relidos, para uma atualização nunca mostrar CSS/JS antigos do cache
      headers.set('Cache-Control', 'no-cache');
      headers.set('Referrer-Policy', 'no-referrer');
      return new Response(await response.arrayBuffer(), { status: response.status, headers });
    } catch (error) {
      console.error('cobre protocol:', error.message);
      return new Response('Bad request', { status: 400 });
    }
  });
}

function restrictWindowNavigation(window, page) {
  const blockUnexpectedNavigation = (event, url) => {
    try { const target = new URL(url); if (target.protocol !== 'cobre:' || target.hostname !== 'app' || target.pathname !== `/${page}`) event.preventDefault(); }
    catch { event.preventDefault(); }
  };
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', blockUnexpectedNavigation);
  window.webContents.on('will-redirect', blockUnexpectedNavigation);
}

async function walk(directory) {
  const files = [];
  const pending = [directory];
  while (pending.length) {
    const current = pending.pop();
    let entries;
    try { entries = await fs.promises.readdir(current, { withFileTypes: true }); }
    catch (error) {
      if (current === directory || error.code !== "ENOENT") throw error;
      continue;
    }
    for (const entry of entries) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(file);
      else if ((entry.isFile() || entry.isSymbolicLink()) && EXT.has(path.extname(entry.name).toLowerCase())) files.push(file);
    }
  }
  return files;
}

const { albumEditionId, discNumberFromFolder, foldName, matchingReleases } = require('./desktop-library-api');

async function readTrack(p, libraryRoot, editionRoot = libraryRoot) {
  const base = path.basename(p, path.extname(p));
  const t = { path: p, url: mediaUrl(p), title: base, artist: '', album: '', albumArtist: '', no: 0, disc: 0, dur: 0, fmt: path.extname(p).slice(1).toUpperCase(), codec: path.extname(p).slice(1).toUpperCase(), hi: false, spec: '', year: 0, genre: '', sr: 0, bits: 0, channels: 0, hr: false, v: 4 };
  try {
    const m = await mm.parseFile(p, { skipCovers: true });
    t.title = m.common.title || base;
    t.artist = m.common.artist || '';
    t.album = m.common.album || '';
    t.albumArtist = m.common.albumartist || t.artist;
    t.no = m.common.track?.no || 0;
    t.disc = m.common.disk?.no || 0;
    t.dur = m.format.duration || 0;
    t.year = m.common.originalyear || m.common.year || 0;
    t.genre = (m.common.genre || [])[0] || '';
    t.hi = !!m.format.lossless;
    const f = m.format;
    const dsd = f.container === 'DSF' || /^DSDIFF\//.test(f.container || '') || f.codec === 'DSD';
    t.codec = dsd ? 'DSD' : f.codec || t.fmt;
    const tags = Object.values(m.native || {}).flat();
    t.mqa = /^(FLAC|PCM|ALAC)$/i.test(t.codec) && (
      /\.mqa(?:\.flac)?$/i.test(p) || tags.some(({ id, value }) =>
        /^MQAENCODER$/i.test(id) ? Boolean(String(value).trim()) : /(?:^|:)ENCODER$/i.test(id) && /\bMQAEncode/i.test(String(value)))
    );
    t.sr = f.sampleRate || 0; t.bits = f.bitsPerSample || 0;
    t.channels = f.numberOfChannels || 0;
    t.hr = dsd || (!!f.lossless && ((f.bitsPerSample || 0) >= 24 || (f.sampleRate || 0) >= 88200));
    t.spec = dsd && t.sr
      ? 'DSD' + Math.round(t.sr / 44100) + ' · PCM na saída'
      : f.lossless
      ? [f.bitsPerSample && f.bitsPerSample + ' bit', f.sampleRate && (f.sampleRate / 1000) + ' kHz'].filter(Boolean).join(' · ')
      : (f.bitrate ? Math.round(f.bitrate / 1000) + ' kbps' : '');
  } catch {}
  t.disc ||= discNumberFromFolder(path.dirname(p));
  t.albumEditionId = albumEditionId(path.join(editionRoot, path.relative(libraryRoot, p)), editionRoot);
  return t;
}

ipcMain.handle('pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

const LIB = () => path.join(app.getPath('userData'), 'library.json');
const sortT = (a) => a.sort((x, y) => (x.artist + x.album).localeCompare(y.artist + y.album) || x.no - y.no || x.title.localeCompare(y.title));
function readLibrary() {
  try { return JSON.parse(fs.readFileSync(LIB(), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}
const assignTrackIds = createTrackIds(() => path.join(app.getPath('userData'), 'track-ids.json'),
  () => readLibrary().tracks || []);
function readCache(dir) {
  try { const c = readLibrary(); return c?.dir === dir && Array.isArray(c.tracks) ? c.tracks : undefined; } catch { return undefined; }
}


let sharedMetadata = { revision: -1, tracks: new Map(), covers: new Map() };
const sharedEditionByPath = new Map();
let embeddedArtworkIndex;
const sharedCoverCache = new Map();
const sharedCoverRequests = new Map();

function applySharedMetadata(track) {
  const patch = sharedMetadata.tracks.get(track.id);
  const coverRevision = sharedMetadata.covers.get(track.albumEditionId);
  if (!patch || patch.edition !== track.albumEditionId) return coverRevision ? { ...track, coverRevision } : track;
  return {
    ...track,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.artist !== undefined ? { artist: patch.artist } : {}),
    ...(patch.album !== undefined ? { album: patch.album } : {}),
    ...(patch.albumArtist !== undefined ? { albumArtist: patch.albumArtist } : {}),
    ...(patch.year !== undefined ? { year: patch.year } : {}),
    ...(patch.disc !== undefined ? { disc: patch.disc } : {}),
    ...(patch.number !== undefined ? { no: patch.number } : {}),
    ...(coverRevision ? { coverRevision } : {}),
  };
}

function installSharedMetadata(snapshot) {
  const tracks = new Map(), covers = new Map();
  for (const row of snapshot?.rows || []) {
    if (typeof row?.key !== 'string' || !row.value || typeof row.value !== 'object') continue;
    const [kind, id] = row.key.split(':');
    if (kind === 'track' && /^\d+$/.test(id) && /^[a-f0-9]{64}$/.test(row.value.edition || '')) tracks.set(Number(id), row.value);
    if (kind === 'cover' && /^[a-f0-9]{64}$/.test(id) && /^[a-f0-9]{64}$/.test(row.value.hash || '')) covers.set(id, row.value.hash);
  }
  sharedMetadata = { revision: snapshot?.revision ?? -1, tracks, covers };
  sharedCoverCache.clear();
  sharedCoverRequests.clear();
  cobreFeatures.invalidateMetadata?.();
  if (win && !win.isDestroyed()) win.webContents.send('library-edits:changed');
}

async function getSharedCover(edition) {
  const hash = sharedMetadata.covers.get(edition);
  if (!hash) return null;
  if (sharedCoverCache.has(hash)) return sharedCoverCache.get(hash);
  if (sharedCoverRequests.has(hash)) return sharedCoverRequests.get(hash);
  const state = sharedMetadata;
  const request = (async () => {
    try {
      const result = await cobreIdentity?.readMetadataArtwork?.(edition, hash);
      if (state !== sharedMetadata || typeof result?.jpeg !== 'string' || result.jpeg.length > 175000) return null;
      const bytes = Buffer.from(result.jpeg, 'base64');
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== hash) return null;
      const image = nativeImage.createFromBuffer(bytes);
      const { width, height } = image.getSize();
      if (image.isEmpty() || width > 720 || height > 720 || width < 64 || height < 64) return null;
      if (sharedCoverCache.size >= 24) sharedCoverCache.delete(sharedCoverCache.keys().next().value);
      sharedCoverCache.set(hash, image);
      return image;
    } catch { return null; }
    finally { if (state === sharedMetadata) sharedCoverRequests.delete(hash); }
  })();
  sharedCoverRequests.set(hash, request);
  return request;
}

function rendererTrack(track) {
  sharedEditionByPath.set(track.path, track.albumEditionId);
  track = applySharedMetadata(track);
  sourceCodecs.set(track.path, track.codec);
  return { ...track, url: mediaUrl(track.path) };
}

ipcMain.handle('cached', (_e, dir) => sortT((readCache(dir) || []).map((t, index) => ({ ...t, id: t.id ?? index }))).map(rendererTrack));

// Músicas copiadas para a pasta aparecem sem reabrir o Cobre.
const folderWatch = createFolderWatch({
  watch: fs.watch, isAudio: (extension) => EXT.has(extension),
  notify: (dir) => { if (win && !win.isDestroyed()) win.webContents.send('library:changed', dir); },
});
ipcMain.on('library:watch', (event, on) => { if (fromPlayer(event)) folderWatch.enable(on === true); });
app.on('before-quit', () => folderWatch.stop());

let activeLibraryScan = 0;
ipcMain.handle('scan', async (_e, dir) => {
  const scan = ++activeLibraryScan;
  assignTrackIds([]);
  const cached = readCache(dir);
  const editionRoot = cached ? readLibrary().editionRoot || dir : dir;
  const old = new Map((cached || []).map(t => [t.path, t]));
  const hid = loadHidden();
  const files = (await walk(dir)).filter((f) => !hid.has(f));
  const out = [], todo = [];
  // Stat in batches so inspecting a large network library does not block Electron.
  for (let i = 0; i < files.length; i += 64) {
    const batch = files.slice(i, i + 64);
    const stats = await Promise.all(batch.map(file => fs.promises.stat(file, { bigint: true }).catch(() => null)));
    for (const [index, f] of batch.entries()) {
      const st = stats[index];
      if (!st?.isFile()) continue;
      const o = old.get(f);
      const needsM4aCodec = path.extname(f).toLowerCase() === '.m4a' && !o?.codec;
      const needsFormatRefresh = o?.mqa === undefined && /\.(flac|mqa|dsf|dff|dsd|wv|wav|alac|m4[ab])$/i.test(f);
      const mtime = Number(st.mtimeNs) / 1e6, size = Number(st.size), identity = fileKey(st);
      if (o && o.v === 4 && !needsM4aCodec && !needsFormatRefresh && o.channels !== undefined && Math.abs(o.mtime - mtime) < 0.001 && o.size === size) {
        out.push(o.identity === identity ? o : { ...o, identity });
      } else todo.push([f, { mtime, size, identity }]);
    }
  }
  const changed = !cached || todo.length > 0 || out.length !== old.size ||
    out.some(t => t !== old.get(t.path) || !Number.isInteger(t.id));
  for (let i = 0; i < todo.length; i += 25) {
    out.push(...await Promise.all(todo.slice(i, i + 25).map(async ([f, stat]) => ({ ...(await readTrack(f, dir, editionRoot)), ...stat }))));
  }
  if (scan !== activeLibraryScan) return { tracks: [], changed: false };
  const visible = sortT(out.filter(t => !hid.has(t.path)));
  const tracks = assignTrackIds(visible);
  if (changed && scan === activeLibraryScan) {
    const temp = LIB() + '.' + crypto.randomUUID() + '.tmp';
    try {
      await fs.promises.writeFile(temp, JSON.stringify({ dir, editionRoot, tracks }));
      if (scan === activeLibraryScan && !tracks.some(t => hid.has(t.path))) fs.renameSync(temp, LIB());
    } catch (error) {
      console.warn('Não foi possível atualizar o cache da biblioteca:', error.code || error.name);
    } finally { await fs.promises.rm(temp, { force: true }).catch(() => {}); }
  }
  folderWatch.follow(dir);
  return { tracks: tracks.filter(t => !hid.has(t.path)).map(rendererTrack), changed };
});

function fetchOnline(url, options = {}) {
  const { timeoutMs = 12_000, ...requestOptions } = options;
  return fetch(url, { ...requestOptions, signal: AbortSignal.timeout(timeoutMs) });
}

const LDIR = () => path.join(app.getPath('userData'), 'lyrics');
const { isSynced, sameText, fromTags } = lyricsSearch;
const lookupLrclib = lyricsSearch.createLyricsLookup({
  fetchOnline,
  userAgent: `CobreDesktop/${app.getVersion()} (https://github.com/bruncosta077-boop/Cobre)`
});
const lyricsFile = (meta, version = 3) => path.join(LDIR(), crypto.createHash('md5').update(version === 3
  ? `lrclib-v3|${meta.artist}|${meta.title}|${meta.album || ''}|${Math.round(Number(meta.dur) || 0)}`
  : `lrclib-v2|${meta.artist}|${meta.title}|${meta.album}`).digest('hex'));
const fresh = (file, days) => { try { return Date.now() - fs.statSync(file).mtimeMs < days * 864e5; } catch { return false; } };
const readText = (file) => { try { return fs.statSync(file).size <= 1_000_000 ? playlistFiles.decode(fs.readFileSync(file)).trim() : ''; } catch { return ''; } };
const lyricsJobs = new Map();

async function onlineLyrics(meta, net) {
  const file = lyricsFile(meta), cached = readText(file + '.lrc');
  // o LRCLIB cresce todo dia: volta a procurar o que faltava ou só tinha texto
  if (cached && (isSynced(cached) || !net || fresh(file + '.lrc', 30))) return cached;
  if (!cached && (!net || fresh(file + '.none', 14))) return net ? '' : readText(lyricsFile(meta, 2) + '.lrc');
  if (!lyricsJobs.has(file)) lyricsJobs.set(file, lookupLrclib(meta).finally(() => lyricsJobs.delete(file)));
  const found = await lyricsJobs.get(file);
  if (found === null) return cached || readText(lyricsFile(meta, 2) + '.lrc');
  try {
    fs.mkdirSync(LDIR(), { recursive: true });
    if (found) { libraryBackup.atomic(file + '.lrc', found); fs.rmSync(file + '.none', { force: true }); }
    else if (cached) fs.utimesSync(file + '.lrc', new Date(), new Date());
    else fs.writeFileSync(file + '.none', '');
  } catch {}
  return found || cached;
}
/** Escolha manual, depois a melhor letra local e a do LRCLIB; com tempo ganha de sem tempo. */
async function lyricsFor(file, meta, net) {
  const known = !!meta?.title && !!meta.artist;
  const picked = known && readText(lyricsFile(meta) + '.pick.lrc');
  if (picked) return { text: picked, source: 'Escolhida por você' };
  let local = null;
  if (file && path.isAbsolute(file)) {
    const base = file.replace(/\.[^.\\/]+$/, '');
    for (const ext of ['.lrc', '.txt']) {
      const text = readText(base + ext);
      if (text && (!local || isSynced(text))) local = { text, source: 'Arquivo ' + ext };
      if (local && isSynced(local.text)) return local;
    }
    try {
      const text = fromTags((await mm.parseFile(file, { skipCovers: true })).common.lyrics);
      if (text && (!local || isSynced(text))) local = { text, source: 'Tags do arquivo' };
      if (local && isSynced(local.text)) return local;
    } catch {}
  }
  if (!known) return local;
  const online = await onlineLyrics(meta, net).catch(() => '');
  if (online && (!local || (isSynced(online) && sameText(local.text, online)))) return { text: online, source: 'LRCLIB' };
  return local;
}
const lyricsMeta = (meta) => ({ title: String(meta?.title || '').slice(0, 512), artist: String(meta?.artist || '').slice(0, 512),
  album: String(meta?.album || '').slice(0, 512), dur: Number(meta?.dur) || 0 });

ipcMain.handle('lyrics', (_e, p, meta, net) => lyricsFor(typeof p === 'string' ? p : '', lyricsMeta(meta), !!net));
ipcMain.handle('lyrics:search', (event, text, meta) => fromPlayer(event) ? lookupLrclib.search(text, lyricsMeta(meta)) : null);
ipcMain.handle('lyrics:pick', (event, meta, text) => {
  if (!fromPlayer(event)) return false;
  const file = lyricsFile(lyricsMeta(meta)) + '.pick.lrc';
  if (text === null) { fs.rmSync(file, { force: true }); return true; }
  if (typeof text !== 'string' || !text.trim() || text.length > 200_000) return false;
  fs.mkdirSync(LDIR(), { recursive: true });
  libraryBackup.atomic(file, text);
  return true;
});

const CDIR = () => path.join(app.getPath('userData'), 'covers');
const UA = { 'User-Agent': 'CobreDesktop/' + app.getVersion() + ' (https://github.com/bruncosta077-boop/Cobre)' };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let chain = Promise.resolve();
const queued = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}).then(() => wait(1100)); return p; };
const clean = (s) => String(s || '').replace(/["\\]/g, '');

const COVER_NONE_DAYS = 30;
async function releasesOf(artist, album) {
  const qs = encodeURIComponent(`release:"${clean(album)}" AND artist:"${clean(artist)}"`);
  const res = await fetchOnline(`https://musicbrainz.org/ws/2/release/?query=${qs}&limit=25&fmt=json`, { headers: UA });
  return res.ok ? matchingReleases((await res.json()).releases, artist, album) : null;
}
async function deezerCover(artist, album) {
  const r = await fetchOnline('https://api.deezer.com/search/album?limit=10&q=' + encodeURIComponent(`${artist} ${album}`), { headers: UA });
  if (!r.ok) return null;
  const same = ((await r.json()).data || []).find((x) => norm(x.title) === norm(album) && norm(x.artist?.name || '') === norm(artist));
  return same ? same.cover_xl || same.cover_big || '' : '';
}
/** true quando salvou, false quando o álbum não tem capa nas fontes, null quando não deu para consultar. */
async function fromNet(artist, album, file) {
  let answered = true;
  const save = async (url) => {
    const c = await fetchOnline(url, { headers: UA });
    if (!c.ok) { if (c.status !== 404) answered = false; return false; }
    const bytes = Buffer.from(await c.arrayBuffer());
    if (nativeImage.createFromBuffer(bytes).isEmpty()) return false;
    fs.writeFileSync(file, bytes);
    return true;
  };
  try {
    const releases = await releasesOf(artist, album);
    if (!releases) answered = false;
    for (const rel of (releases || []).slice(0, 3)) if (await save(`https://coverartarchive.org/release/${rel.id}/front-1200`)) return true;
    const group = releases?.find((rel) => rel['release-group']?.id)?.['release-group'].id;
    if (group && await save(`https://coverartarchive.org/release-group/${group}/front-1200`)) return true;
  } catch { answered = false; }
  try {
    const url = await deezerCover(artist, album);
    if (url === null) answered = false;
    else if (url && await save(url)) return true;
  } catch { answered = false; }
  return answered ? false : null;
}

function folderArt(dir) {
  let imgs = [];
  try { imgs = fs.readdirSync(dir).filter((n) => /\.(jpe?g|png|webp|gif)$/i.test(n)); } catch {}
  const best = imgs.find((n) => /^(cover|folder|front|capa|album|art)/i.test(n)) || (imgs.length === 1 ? imgs[0] : null);
  return best ? path.join(dir, best) : null;
}

function embeddedArtworkPaths(file, edition) {
  if (!edition) return [file];
  try {
    const { ino, mtimeNs, size } = fs.statSync(LIB(), { bigint: true });
    const revision = [ino, mtimeNs, size].join(':');
    if (embeddedArtworkIndex?.revision !== revision) {
      const byPath = new Map(), groups = new Map();
      for (const track of readLibrary().tracks || []) {
        if (!track.albumEditionId || typeof track.album !== 'string' || !track.album.trim() || !track.path) continue;
        const key = JSON.stringify([track.albumEditionId, String(track.albumArtist || track.artist || '').trim().toLowerCase(),
          track.album.trim().toLowerCase()]);
        const files = groups.get(key) || [];
        if (!groups.has(key)) groups.set(key, files);
        files.push(track.path);
        byPath.set(track.path, files);
      }
      embeddedArtworkIndex = { revision, byPath };
    }
    const siblings = embeddedArtworkIndex.byPath.get(file);
    if (!siblings) return [file];
    const candidates = [file];
    for (const sibling of siblings) {
      if (sibling !== file) candidates.push(sibling);
      if (candidates.length >= 12) break;
    }
    return candidates;
  } catch {
    return [file];
  }
}

async function readEmbeddedArtwork(file, edition) {
  for (const candidate of embeddedArtworkPaths(file, edition)) {
    try {
      const pictures = (await mm.parseFile(candidate)).common.picture || [];
      for (const picture of pictures) {
        const image = nativeImage.createFromBuffer(Buffer.from(picture.data));
        if (!image.isEmpty()) return { image, file: candidate, data: picture.data };
      }
    } catch {}
  }
  return null;
}

const jpegUrl = (image) => 'data:image/jpeg;base64,' + image.toJPEG(86).toString('base64');
ipcMain.handle('albumCover', async (_e, p, artist, album, net) => {
  try {
    const shared = await getSharedCover(sharedEditionByPath.get(p));
    if (shared) return jpegUrl(shared);
    const cu = customOf(ckey(p, artist, album));
    if (cu) return mediaUrl(cu) + '?v=' + Math.round(fs.statSync(cu).mtimeMs);
    const fa = folderArt(path.dirname(p));
    if (fa) return mediaUrl(fa);
    fs.mkdirSync(CDIR(), { recursive: true });
    const h = crypto.createHash('md5').update(`${artist}|${album}|${album ? '' : p}`).digest('hex');
    const f = path.join(CDIR(), h + '.jpg');
    const ok = () => mediaUrl(f);
    if (fs.existsSync(f)) return ok();
    const picture = await withCoverSlot(() => readEmbeddedArtwork(p, sharedEditionByPath.get(p)));
    if (picture?.file === p) { fs.writeFileSync(f, Buffer.from(picture.data)); return ok(); }
    if (picture) return jpegUrl(picture.image.resize({ width: Math.min(640, picture.image.getSize().width) }));
    if (net && album && artist && !fresh(f + '.none', COVER_NONE_DAYS)) {
      const r = await queued(() => fromNet(artist, album, f));
      if (r) return ok();
      if (r === false) fs.writeFileSync(f + '.none', '');
    }
  } catch (e) { console.error(e); }
  return null;
});
const PL = () => path.join(app.getPath('userData'), 'plays.json');
let plays = null;
const loadPlays = () => { if (!plays) { plays = jsonFiles.read(PL(), []); if (!Array.isArray(plays)) plays = []; } return plays; };
ipcMain.handle('plays', () => loadPlays());
ipcMain.on('playAdd', (_e, r) => { loadPlays().push(r); jsonFiles.save(PL(), plays); });

const ADIR = () => path.join(app.getPath('userData'), 'artists');
let dq = Promise.resolve();
const dqueued = (fn) => { const p = dq.then(fn); dq = p.catch(() => {}).then(() => wait(300)); return p; };
const norm = foldName;
async function fromDeezer(name, file) {
  try {
    const res = await fetchOnline('https://api.deezer.com/search/artist?limit=5&q=' + encodeURIComponent(name), { headers: UA });
    if (!res.ok) return null;
    const a = ((await res.json()).data || []).find((x) => norm(x.name) === norm(name));
    const u = a && (a.picture_xl || a.picture_big);
    if (!u || /\/images\/artist\/\/|default/i.test(u)) return false;
    const img = await fetchOnline(u);
    if (!img.ok) return null;
    fs.writeFileSync(file, Buffer.from(await img.arrayBuffer()));
    return true;
  } catch { return null; }
}
ipcMain.handle('artistPhoto', async (_e, name, net) => {
  if (!name) return null;
  try {
    fs.mkdirSync(ADIR(), { recursive: true });
    const f = path.join(ADIR(), crypto.createHash('md5').update(name.toLowerCase()).digest('hex') + '.jpg');
    if (fs.existsSync(f)) return mediaUrl(f);
    if (!net || fs.existsSync(f + '.none')) return null;
    const r = await dqueued(() => fromDeezer(name, f));
    if (r) return mediaUrl(f);
    if (r === false) fs.writeFileSync(f + '.none', '');
  } catch {}
  return null;
});

const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
function hsl2rgb(h, s, l) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return hex(f(0) * 255, f(8) * 255, f(4) * 255);
}
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, s, l];
}
ipcMain.handle('palette', (_e, u) => {
  try {
    const imagePath = resolveMediaUrl(u);
    if (!imagePath) return null;
    const bm = nativeImage.createFromPath(imagePath).resize({ width: 24, height: 24 }).toBitmap();
    const bins = new Map();
    for (let i = 0; i + 3 < bm.length; i += 4) {
      const r = bm[i + 2], g = bm[i + 1], b = bm[i], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const s = mx ? (mx - mn) / mx : 0, v = mx / 255;
      if (s < 0.25 || v < 0.3) continue;
      const k = (r >> 5) + ',' + (g >> 5) + ',' + (b >> 5), o = bins.get(k) || { w: 0, r: 0, g: 0, b: 0 }, w = s * v;
      o.w += w; o.r += r * w; o.g += g * w; o.b += b * w; bins.set(k, o);
    }
    const t = [...bins.values()].sort((x, y) => y.w - x.w)[0];
    if (!t) return null;
    const [h, s0, l0] = rgb2hsl(t.r / t.w, t.g / t.w, t.b / t.w);
    const s = Math.max(0.45, Math.min(1, s0)), l = Math.max(0.52, Math.min(0.68, l0));
    return [hsl2rgb(h, s, l), hsl2rgb((h + 28) % 360, s, Math.min(0.78, l + 0.14))];
  } catch { return null; }
});

const PLF = () => path.join(app.getPath('userData'), 'playlists.json');
ipcMain.handle('plLoad', () => jsonFiles.read(PLF(), []));
ipcMain.handle('playlist:export', async (event, playlist) => {
  if (!fromPlayer(event) || !Array.isArray(playlist?.tracks)) return false;
  const name = String(playlist.name || 'Playlist');
  const result = await dialog.showSaveDialog(win, {
    title: 'Exportar playlist',
    defaultPath: (name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/[. ]+$/, '').trim() || 'Playlist') + '.m3u8',
    filters: [{ name: 'Playlist M3U8', extensions: ['m3u8'] }],
  });
  if (result.canceled || !result.filePath) return false;
  libraryBackup.atomic(result.filePath, playlistFiles.format(name, playlist.tracks, path.dirname(result.filePath)));
  return true;
});
ipcMain.handle('playlist:import', async (event, tracks) => {
  if (!fromPlayer(event) || !Array.isArray(tracks)) return null;
  const result = await dialog.showOpenDialog(win, {
    title: 'Importar playlist', properties: ['openFile'],
    filters: [{ name: 'Playlists M3U', extensions: ['m3u8', 'm3u'] }],
  });
  const file = result.filePaths?.[0];
  if (result.canceled || !file) return null;
  if (fs.statSync(file).size > 8_000_000) throw new Error('O arquivo da playlist passa do limite de 8 MB.');
  const { name, entries } = playlistFiles.parse(playlistFiles.decode(fs.readFileSync(file)), path.dirname(file));
  return { name: name || path.basename(file, path.extname(file)), total: entries.length, ...playlistFiles.match(entries, tracks) };
});
ipcMain.on('plSave', (_e, all) => { jsonFiles.save(PLF(), all, 2); });

const HID = () => path.join(app.getPath('userData'), 'hidden.json');
let hidden = null;
function loadHidden() { if (!hidden) { const saved = jsonFiles.read(HID(), []); hidden = new Set(Array.isArray(saved) ? saved : []); } return hidden; }
const saveHidden = () => jsonFiles.save(HID(), [...hidden]);
function dropFromCache(paths) {
  try {
    const c = readLibrary(), s = new Set(paths);
    if (!c.tracks?.some(t => s.has(t.path))) return;
    assignTrackIds([]);
    c.tracks = c.tracks.map((t, index) => ({ ...t, id: t.id ?? index })).filter(t => !s.has(t.path));
    const temporary = LIB() + '.remove.tmp';
    try { fs.writeFileSync(temporary, JSON.stringify(c)); fs.renameSync(temporary, LIB()); }
    finally { fs.rmSync(temporary, { force: true }); }
  } catch {}
}
ipcMain.handle('hide', (_e, paths) => { const h = loadHidden(); paths.forEach((p) => h.add(p)); saveHidden(); dropFromCache(paths); return true; });
ipcMain.handle('unhide', () => { loadHidden().clear(); saveHidden(); return true; });
ipcMain.handle('trash', async (_e, paths) => {
  const ok = [];
  for (const p of paths) { try { await shell.trashItem(p); ok.push(p); } catch {} }
  dropFromCache(ok);
  return ok;
});

ipcMain.handle('readFile', async (_e, p) => {
  try { const st = await fs.promises.stat(p); if (st.size > 300e6) return null; return await fs.promises.readFile(p); } catch { return null; }
});
ipcMain.handle('health', async () => {
  const v = process.versions; let latest = null;
  try {
    const r = await fetchOnline('https://api.github.com/repos/electron/electron/releases/latest', { headers: { 'User-Agent': 'Cobre' } });
    if (r.ok) latest = (await r.json()).tag_name;
  } catch {}
  return { electron: v.electron, chrome: v.chrome, node: v.node, latest };
});
ipcMain.handle('app:version', () => app.getVersion());

const ckey = (p, artist, album) => crypto.createHash('md5').update(`${artist}|${album}|${album ? '' : p}`).digest('hex');
const CEX = ['.jpg', '.jpeg', '.png', '.webp'];
const customOf = (h) => CEX.map((x) => path.join(CDIR(), h + '.custom' + x)).find((f) => fs.existsSync(f));
const clearCustom = (h) => CEX.forEach((x) => { try { fs.unlinkSync(path.join(CDIR(), h + '.custom' + x)); } catch {} });
async function curCover(p, artist, album, edition = sharedEditionByPath.get(p)) {
  fs.mkdirSync(CDIR(), { recursive: true });
  const hash = ckey(p, artist, album);
  let file = customOf(hash) || null;
  if (!file) file = folderArt(path.dirname(p));
  if (!file && fs.existsSync(path.join(CDIR(), hash + '.jpg'))) file = path.join(CDIR(), hash + '.jpg');
  let img = await getSharedCover(edition) || (file ? nativeImage.createFromPath(file) : null);
  if (!img || img.isEmpty()) {
    img = (await readEmbeddedArtwork(p, edition))?.image || null;
  }
  const s = img && !img.isEmpty() ? img.getSize() : { width: 0, height: 0 };
  return { img, hash, w: s.width, ht: s.height };
}
async function bestCover(artist, album) {
  const cands = [];
  const grab = async (url) => {
    try {
      const r = await fetchOnline(url, { headers: UA });
      if (!r.ok) return;
      const b = Buffer.from(await r.arrayBuffer()), s = nativeImage.createFromBuffer(b).getSize();
      if (s.width) cands.push({ b, w: s.width, ht: s.height });
    } catch {}
  };
  try {
    for (const rel of (await queued(() => releasesOf(artist, album)) || []).slice(0, 3)) await grab(`https://coverartarchive.org/release/${rel.id}/front`);
  } catch {}
  try {
    const r = await dqueued(() => fetchOnline('https://api.deezer.com/search/album?limit=5&q=' + encodeURIComponent(`${artist} ${album}`), { headers: UA }));
    if (r.ok) {
      const a = ((await r.json()).data || []).find((x) => norm(x.title).includes(norm(album)) && norm(x.artist?.name || '') === norm(artist));
      if (a && (a.cover_xl || a.cover_big)) await grab(a.cover_xl || a.cover_big);
    }
  } catch {}
  return cands.sort((x, y) => y.w * y.ht - x.w * x.ht)[0] || null;
}
ipcMain.handle('coverMeta', async (_e, p, a, al) => { const c = await curCover(p, a, al); return { w: c.w, h: c.ht }; });
ipcMain.handle('coverUpgrade', async (_e, p, a, al) => {
  const c = await curCover(p, a, al), b = await bestCover(a, al);
  if (b && b.w * b.ht > c.w * c.ht * 1.15) {
    clearCustom(c.hash); fs.writeFileSync(path.join(CDIR(), c.hash + '.custom.jpg'), b.b);
    return { status: 'better', w: b.w, h: b.ht, ow: c.w, oh: c.ht };
  }
  return { status: c.w ? 'same' : 'none', ow: c.w, oh: c.ht };
});
ipcMain.handle('coverUpscale', async (_e, p, a, al) => {
  const c = await curCover(p, a, al);
  if (!c.img || c.img.isEmpty()) return false;
  clearCustom(c.hash);
  fs.writeFileSync(path.join(CDIR(), c.hash + '.custom.jpg'), c.img.resize({ width: 1000, quality: 'best' }).toJPEG(92));
  return true;
});
ipcMain.handle('coverPick', async (_e, p, a, al) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Imagens', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
  if (r.canceled || !r.filePaths[0]) return false;
  const h = ckey(p, a, al), ext = path.extname(r.filePaths[0]).toLowerCase();
  fs.mkdirSync(CDIR(), { recursive: true }); clearCustom(h);
  fs.copyFileSync(r.filePaths[0], path.join(CDIR(), h + '.custom' + (CEX.includes(ext) ? ext : '.jpg')));
  return true;
});
ipcMain.handle('coverReset', (_e, p, a, al) => { clearCustom(ckey(p, a, al)); return true; });

const REV = () => path.join(app.getPath('userData'), 'reviews.json');
ipcMain.handle('revLoad', () => jsonFiles.read(REV(), {}));
ipcMain.on('revSave', (_e, all) => { jsonFiles.save(REV(), all, 2); });
ipcMain.on('devtools', () => win.webContents.openDevTools({ mode: 'detach' }));

ipcMain.on('fs', (_e, v) => win.setFullScreen(typeof v === 'boolean' ? v : !win.isFullScreen()));
ipcMain.on('open', (_e, u) => { if (/^https:\/\//.test(u)) shell.openExternal(u); });

let tray, quitting = false, bgOn = true;
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
app.on('before-quit', () => { quitting = true; audioEngine.stop(); });
ipcMain.on('bg', (_e, v) => { bgOn = !!v; });
ipcMain.on('quit', () => { quitting = true; app.quit(); });

app.whenReady().then(() => {
  if (!app.hasSingleInstanceLock()) return;
  installAppProtocol();
  try {
    libraryBackup.applyPendingLibrary(app.getPath('userData'), filterPreferences);
  } catch {
    dialog.showErrorBox('Recuperação da biblioteca', 'O Cobre não conseguiu concluir a restauração. Verifique se o disco tem espaço e reabra o aplicativo para continuar.');
    app.quit();
    return;
  }
  return migrateLegacyPreferences().then(() => {
    win = new BrowserWindow({
      width: 1040, height: 700, minWidth: 760, minHeight: 520,
      backgroundColor: themeBackground(), autoHideMenuBar: true, title: 'Cobre', icon: path.join(__dirname, 'icon.ico'),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        backgroundThrottling: false
      }
    });
    restrictWindowNavigation(win, 'index.html');
    win.removeMenu();
    try {
      tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 }));
      tray.setToolTip('Cobre');
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Abrir', click: () => { win.show(); win.focus(); } },
        { label: 'Tocar / pausar', click: () => win.webContents.send('key', 'toggle') },
        { label: 'Próxima', click: () => win.webContents.send('key', 'next') },
        { label: 'Anterior', click: () => win.webContents.send('key', 'prev') },
        { label: 'Conta Cobre…', click: () => { try { require('./cobre-id-main').open(); } catch (e) { console.error('cobre-id', e); } } },
        { type: 'separator' },
        { label: 'Sair do Cobre', click: () => { quitting = true; app.quit(); } }
      ]));
      tray.on('click', () => { if (win.isVisible()) win.hide(); else { win.show(); win.focus(); } });
    } catch {}
    // Com backgroundThrottling desligado (o áudio precisa), a página acha que está sempre visível. O Cobre avisa.
    const tellVisibility = () => { if (!win.isDestroyed()) win.webContents.send('windowSeen', win.isVisible() && !win.isMinimized()); };
    for (const name of ['show', 'hide', 'minimize', 'restore']) win.on(name, tellVisibility);
    win.webContents.on('did-finish-load', tellVisibility);
    win.on('close', (e) => { if (!quitting && bgOn) { e.preventDefault(); win.hide(); } });
    win.loadURL('cobre://app/index.html');
    win.on('enter-full-screen', () => win.webContents.send('fs', true));
    win.on('leave-full-screen', () => win.webContents.send('fs', false));
    // Até a primeira música, as teclas de mídia chegam por aqui. Depois, pelos controles do Windows:
    // com os atalhos registrados, o Windows deixa de mostrar o Cobre neles.
    const keys = { MediaPlayPause: 'toggle', MediaNextTrack: 'next', MediaPreviousTrack: 'prev' };
    for (const [k, v] of Object.entries(keys)) globalShortcut.register(k, () => win.webContents.send('key', v));
    ipcMain.on('media:session', (event) => { if (fromPlayer(event)) for (const k of Object.keys(keys)) globalShortcut.unregister(k); });
  });
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { if (win) app.quit(); });

let cobreFeatures = {}, cobreIdentity = {};
try { cobreIdentity = require('./cobre-id-main').init({ app, ipcMain, BrowserWindow, safeStorage, version: app.getVersion(), fromPlayer, remoteHostActive: () => Boolean(cobreFeatures.isRemoteActive?.()), metadataChanged: installSharedMetadata, remoteIdentityChanged: () => cobreFeatures.refreshDiscovery?.() }) || {}; } catch (e) { console.error('cobre-id', e); }
try {
  cobreFeatures = require('./features-main')({ app, ipcMain, BrowserWindow, dialog, clipboard, nativeImage, screen, path, fs, crypto, mm, pathToFileURL, getWin: () => win, fromPlayer, authorizeHostGrant: (token) => cobreIdentity.validateHostGrant?.(token), hostGrantContext: cobreIdentity.hostGrantContext, H: { fetchOnline, lyricsFor: (track) => lyricsFor(track.path, lyricsMeta(track), preferenceSnapshot.netl !== '0'), applySharedMetadata, curCover, ckey, customOf, clearCustom, CDIR, UA, queued, wait, LIB, mediaUrl } }) || {};
} catch (e) { console.error('features-main', e); }
try { require('./update-main')({ app, ipcMain, getWin: () => win }); } catch (e) { console.error('cobre-updater', e); }



