// Cobre 3.0 (processo principal): capas melhores, descobrir, Last.fm, IA, mini player, acesso remoto
const http = require('http'), os = require('os');
const Bonjour = require('bonjour-service');
const QRCode = require('qrcode');
const { createDesktopPairingUri } = require('./desktop-pairing-qr');
const { createDiscoveryService, findTailscaleIPv4 } = require('./desktop-discovery');
const { sendAudioRange } = require('./byte-range');
const { createHostGrantAuthorizer } = require('./host-grant-access');
const { jsonFiles, createScrobbleQueue, scrobbleResult } = require('./track-ids');
const { foldName, matchingReleaseGroup, topGenre, smartPlaylistState, publicLibraryPlaylists, serializeLibraryCatalog, catalogChanges, matchesCatalogRevision, desktopAudioHeaders, albumRepair: repair } = require('./desktop-library-api');
module.exports = function (X) {
  const { app, ipcMain, BrowserWindow, dialog, clipboard, nativeImage, screen, path, fs, crypto, mm, pathToFileURL, getWin, fromPlayer, H } = X;
  const { fetchOnline, curCover, ckey, customOf, clearCustom, CDIR, UA, queued, wait, LIB } = H;
  const ud = (f) => path.join(app.getPath('userData'), f);
  const readJ = (f, d) => jsonFiles.read(ud(f), d);
  const writeJ = (f, v) => jsonFiles.save(ud(f), v, 2);
  const mkq = (ms) => { let ch = Promise.resolve(); return (fn) => { const p = ch.then(fn); ch = p.catch(() => {}).then(() => wait(ms)); return p; }; };
  const norm2 = (s) => foldName(String(s || '').toLowerCase().normalize('NFD').replace(/[\(\[].*?[\)\]]/g, '').replace(/\b(deluxe|remaster(ed)?|edition|expanded|anniversary|version|bonus|special)\b.*$/, '')) || foldName(s);
  const cl = (s) => String(s || '').replace(/["\\]/g, '');
  const send = (ch, ...a) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, ...a); };
  const authorizeHostGrant = createHostGrantAuthorizer({ context: X.hostGrantContext, validate: (token) => {
    if (typeof X.authorizeHostGrant !== 'function') throw new Error('Cobre ID authorization is unavailable');
    return X.authorizeHostGrant(token);
  }, ttlMs: 5_000 });

  // ---------- configurações simples
  ipcMain.handle('settingsGet', () => { const s = readJ('settings.json', {}); return { hasAiKey: !!s.aiKey, aiModel: s.aiModel || '' }; });
  ipcMain.handle('settingsSet', (_e, patch) => { writeJ('settings.json', { ...readJ('settings.json', {}), ...patch }); return true; });

  // ---------- capas: fontes confiáveis (Cover Art Archive e Apple Music), com correspondência estrita
  const iq = mkq(3200);
  const ahash = (img) => {
    const bm = img.resize({ width: 8, height: 8, quality: 'good' }).toBitmap(), g = [];
    for (let i = 0; i < 64; i++) g.push(0.299 * bm[i * 4 + 2] + 0.587 * bm[i * 4 + 1] + 0.114 * bm[i * 4]);
    const mean = g.reduce((s, v) => s + v, 0) / 64;
    return g.map((v) => (v > mean ? 1 : 0));
  };
  const hdist = (a, b) => a.reduce((s, v, i) => s + (v !== b[i] ? 1 : 0), 0);
  async function findCovers(artist, album, full) {
    const out = [], na = norm2(album), nr = norm2(artist);
    const grab = async (url, src) => {
      try {
        const r = await fetchOnline(url, { headers: UA });
        if (!r.ok) return;
        const b = Buffer.from(await r.arrayBuffer()), img = nativeImage.createFromBuffer(b), s = img.getSize();
        if (s.width && Math.abs(s.width - s.height) / Math.max(s.width, s.height) < 0.03) {
          const h = ahash(img);
          if (!out.some((o) => o.w === s.width && hdist(o.h, h) < 4)) out.push({ b, w: s.width, ht: s.height, src, h });
        }
      } catch {}
    };
    try {
      const qs = encodeURIComponent(`release:"${cl(album)}" AND artist:"${cl(artist)}"`);
      const res = await queued(() => fetchOnline(`https://musicbrainz.org/ws/2/release/?query=${qs}&limit=8&fmt=json`, { headers: UA }));
      if (res.ok) {
        const rels = ((await res.json()).releases || []).filter((r) => norm2(r.title) === na && (r['artist-credit'] || []).some((a) => norm2(a.name || (a.artist && a.artist.name)) === nr)).slice(0, full ? 4 : 2);
        for (const rel of rels) await grab(`https://coverartarchive.org/release/${rel.id}/front`, 'Cover Art Archive');
      }
    } catch {}
    for (const cc of full ? ['us', 'br'] : ['us']) {
      try {
        const r = await iq(() => fetchOnline(`https://itunes.apple.com/search?entity=album&limit=10&country=${cc}&term=` + encodeURIComponent(`${artist} ${album}`), { headers: UA }));
        if (!r.ok) continue;
        const a = ((await r.json()).results || []).find((x) => norm2(x.collectionName) === na && norm2(x.artistName) === nr);
        if (a && a.artworkUrl100) await grab(a.artworkUrl100.replace(/\/\d+x\d+bb\./, '/1400x1400bb.'), 'Apple Music (' + cc.toUpperCase() + ')');
      } catch {}
    }
    return out.sort((x, y) => y.w * y.ht - x.w * x.ht);
  }
  const pending = new Map();
  const writeCustom = (hash, buf, auto) => { clearCustom(hash); fs.writeFileSync(path.join(CDIR(), hash + '.custom.jpg'), buf); if (auto) fs.writeFileSync(path.join(CDIR(), hash + '.auto'), ''); };
  ipcMain.handle('coverFind', async (_e, p, a, al) => {
    const c = await curCover(p, a, al), cands = await findCovers(a, al, true), ch = c.img && !c.img.isEmpty() ? ahash(c.img) : null, list = cands.slice(0, 6);
    if (!list.length) return { status: c.w ? 'same' : 'none', ow: c.w, oh: c.ht };
    pending.set(c.hash, list);
    return {
      status: 'better', ow: c.w, oh: c.ht,
      cands: list.map((x) => { const d = ch ? hdist(ch, x.h) : null; return { w: x.w, h: x.ht, src: x.src, rel: d === null ? '' : d <= 12 ? 'parece a mesma capa' : d <= 22 ? 'parecida' : 'parece diferente', preview: nativeImage.createFromBuffer(x.b).resize({ width: 240 }).toDataURL() }; })
    };
  });
  ipcMain.handle('coverApply', (_e, p, a, al, idx) => { const h = ckey(p, a, al), l = pending.get(h), b = l && l[idx]; if (!b) return false; writeCustom(h, b.b, false); pending.delete(h); return true; });
  ['coverUpgrade', 'coverReset'].forEach((ch) => ipcMain.removeHandler(ch));
  ipcMain.handle('coverUpgrade', async (_e, p, a, al) => {
    const c = await curCover(p, a, al), cands = await findCovers(a, al, false), ch = c.img && !c.img.isEmpty() ? ahash(c.img) : null;
    let pick = null;
    if (ch) pick = cands.find((x) => x.w * x.ht > c.w * c.ht * 1.15 && hdist(ch, x.h) <= 14);
    else { const big = cands[0]; if (big && cands.some((x) => x !== big && x.src !== big.src && hdist(x.h, big.h) <= 10)) pick = big; }
    if (pick) { writeCustom(c.hash, pick.b, true); return { status: 'better', w: pick.w, h: pick.ht, ow: c.w, oh: c.ht }; }
    return { status: cands.length ? 'review' : c.w ? 'same' : 'none', ow: c.w, oh: c.ht };
  });
  ipcMain.handle('coverReset', (_e, p, a, al) => { const h = ckey(p, a, al); clearCustom(h); try { fs.unlinkSync(path.join(CDIR(), h + '.auto')); } catch {} return true; });
  ipcMain.handle('coverResetAll', (_e, mode) => {
    let n = 0;
    try {
      const files = fs.readdirSync(CDIR());
      for (const f of files) {
        if (mode === 'all' && /\.custom\./.test(f)) { fs.unlinkSync(path.join(CDIR(), f)); n++; }
        else if (f.endsWith('.auto')) { const h = f.slice(0, -5); if (mode === 'auto') { clearCustom(h); n++; } fs.unlinkSync(path.join(CDIR(), f)); }
      }
    } catch {}
    return n;
  });
  ipcMain.handle('coverBlob', async (_e, p, a, al) => { const c = await curCover(p, a, al); return c.img && !c.img.isEmpty() ? c.img.resize({ width: 1000 }).toJPEG(92) : null; });
  ipcMain.handle('coverVideo', (_e, p) => {
    try { const d = path.dirname(p), f = fs.readdirSync(d).find((n) => /^(cover|canvas)\.(mp4|webm|m4v|mov)$/i.test(n)); return f ? H.mediaUrl(path.join(d, f)) : null; } catch { return null; }
  });

  // ---------- compartilhar
  ipcMain.handle('copyImage', (_e, buf) => { clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(buf))); return true; });
  ipcMain.handle('saveImage', async (_e, buf, name) => {
    const r = await dialog.showSaveDialog(getWin(), { defaultPath: name || 'cobre.png', filters: [{ name: 'Imagem PNG', extensions: ['png'] }] });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, Buffer.from(buf)); return true;
  });

  // ---------- descobrir (fora da biblioteca) e discografia
  const dzq = mkq(350);
  const dz = async (url) => { const r = await dzq(() => fetchOnline(url, { headers: UA })); return r.ok ? r.json() : null; };
  ipcMain.handle('discoverBlock', (_e, artist) => { const l = readJ('dislikes.json', []); if (!l.includes(artist)) l.push(artist); writeJ('dislikes.json', l); return true; });
  const fam = (s) => { const n = norm2(s); return /metal/.test(n) ? 'metal' : /rock|punk|grunge|altern|indie|hardcore/.test(n) ? 'rock' : /jazz|blues|soul|funk|rnb/.test(n) ? 'jazz' : /electr|dance|techno|house|edm|trance/.test(n) ? 'electro' : /hiphop|rap|trap/.test(n) ? 'hiphop' : /class|opera|orquest/.test(n) ? 'classica' : /folk|country|acoust|singer|songwriter/.test(n) ? 'folk' : /reggae|ska|dub/.test(n) ? 'reggae' : /mpb|samba|bossa|brasil|sertan|pagode|forro/.test(n) ? 'brasil' : /pop/.test(n) ? 'pop' : n; };
  const BADG = /kids|infantil|crianc|children|soundtrack|trilha|film|cinema|game|musical|christmas|natal|karaoke|meditation|relax|sleep/;
  const BADT = /soundtrack|\bost\b|original (motion|cast|score)|karaoke|tribute|lullaby|for kids|musical|greatest hits|best of|collection|compilation|christmas|natal/;
  ipcMain.handle('discover', async (_e, { seeds, genres }) => {
    const key = crypto.createHash('md5').update(seeds.join('|') + '#' + genres.join('|')).digest('hex'), f = 'discover2-' + key + '.json', c = readJ(f, null);
    const bl = new Set(readJ('dislikes.json', [])), done = (items) => items.filter((x) => !bl.has(x.artist));
    if (c && Date.now() - c.t < 2 * 864e5) return done(c.items);
    const want = new Set(genres.map(fam)), lf = readJ('lastfm.json', {}), items = [], seen = new Set();
    for (const s of seeds.slice(0, 6)) {
      try {
        let rel = [];
        if (lf.key) {
          const r = await dzq(() => fetchOnline(`https://ws.audioscrobbler.com/2.0/?method=artist.getsimilar&limit=8&format=json&api_key=${lf.key}&artist=${encodeURIComponent(s)}`, { headers: UA }));
          const j = r.ok ? await r.json() : null;
          rel = ((j && j.similarartists && j.similarartists.artist) || []).filter((a) => +a.match >= 0.35).slice(0, 4).map((a) => ({ name: a.name }));
        }
        if (!rel.length) {
          const sr = await dz('https://api.deezer.com/search/artist?limit=5&q=' + encodeURIComponent(s));
          const a = ((sr && sr.data) || []).find((x) => norm2(x.name) === norm2(s));
          if (!a) continue;
          const r2 = await dz(`https://api.deezer.com/artist/${a.id}/related?limit=6`);
          rel = ((r2 && r2.data) || []).slice(0, 4).map((x) => ({ name: x.name, id: x.id }));
        }
        for (const ra0 of rel) {
          if (bl.has(ra0.name)) continue;
          let id = ra0.id;
          if (!id) { const s2 = await dz('https://api.deezer.com/search/artist?limit=3&q=' + encodeURIComponent(ra0.name)); const f2 = ((s2 && s2.data) || []).find((x) => norm2(x.name) === norm2(ra0.name)); if (!f2) continue; id = f2.id; }
          const al = await dz(`https://api.deezer.com/artist/${id}/albums?limit=8`);
          let n = 0;
          for (const x of ((al && al.data) || []).filter((y) => y.record_type === 'album')) {
            if (n >= 2) break;
            if (BADT.test(String(x.title).toLowerCase())) continue;
            const d = await dz(`https://api.deezer.com/album/${x.id}`), gn = ((d && d.genres && d.genres.data) || []).map((q) => q.name);
            if (gn.some((q) => BADG.test(norm2(q)))) continue;
            if (want.size && !gn.some((q) => want.has(fam(q)))) continue;
            const k = norm2(ra0.name) + '|' + norm2(x.title);
            if (seen.has(k)) continue;
            seen.add(k); n++;
            items.push({ artist: ra0.name, title: x.title, year: (x.release_date || '').slice(0, 4), cover: x.cover_medium || x.cover, why: 'Parecido com ' + s + (gn[0] ? ' · ' + gn[0] : '') });
          }
        }
      } catch {}
    }
    writeJ(f, { t: Date.now(), items });
    return done(items);
  });
  ipcMain.handle('discog', async (_e, artist) => {
    const f = 'discog-' + crypto.createHash('md5').update(norm2(artist)).digest('hex') + '.json', c = readJ(f, null);
    if (c && Date.now() - c.t < 30 * 864e5) return c.items;
    try {
      const r1 = await queued(() => fetchOnline(`https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent('artist:"' + cl(artist) + '"')}&limit=5&fmt=json`, { headers: UA }));
      const a = ((await r1.json()).artists || []).find((x) => norm2(x.name) === norm2(artist));
      if (!a) return [];
      const r2 = await queued(() => fetchOnline(`https://musicbrainz.org/ws/2/release-group?artist=${a.id}&type=album&limit=100&fmt=json`, { headers: UA }));
      const items = ((await r2.json())['release-groups'] || []).filter((g) => !(g['secondary-types'] || []).length)
        .map((g) => ({ title: g.title, year: +(g['first-release-date'] || '').slice(0, 4) || 0, cover: `https://coverartarchive.org/release-group/${g.id}/front-250` }));
      writeJ(f, { t: Date.now(), items });
      return items;
    } catch { return []; }
  });

  // ---------- Last.fm (scrobbling)
  const lfCall = async (params, secret) => {
    const keys = Object.keys(params).sort(), sig = crypto.createHash('md5').update(keys.map((k) => k + params[k]).join('') + secret, 'utf8').digest('hex');
    const r = await fetchOnline('https://ws.audioscrobbler.com/2.0/', { method: 'POST', headers: { 'User-Agent': 'Cobre' }, body: new URLSearchParams({ ...params, api_sig: sig, format: 'json' }) });
    return r.json();
  };
  let lfExpired = false, lfRetry = null, lfWait = 0;
  const scrobbles = createScrobbleQueue({
    load: () => readJ('lastfm-fila.json', []), save: (rows) => jsonFiles.save(ud('lastfm-fila.json'), rows),
    send: async (rows) => {
      const s = readJ('lastfm.json', {});
      if (!s.sk) return 'session';
      const params = { method: 'track.scrobble', api_key: s.key, sk: s.sk };
      rows.forEach((row, i) => { params[`artist[${i}]`] = row.artist; params[`track[${i}]`] = row.track; params[`timestamp[${i}]`] = String(row.ts); if (row.album) params[`album[${i}]`] = row.album; });
      try { return scrobbleResult(await lfCall(params, s.secret)); } catch { return 'retry'; }
    },
  });
  /** Envia o que está guardado. Sem internet, tenta de novo em 1, 2, 4... até 30 minutos. */
  async function sendScrobbles() {
    clearTimeout(lfRetry); lfRetry = null;
    const { sk, user } = readJ('lastfm.json', {});
    if (!sk || !scrobbles.pending(user)) return;
    const result = await scrobbles.flush(user);
    lfExpired = result === 'session';
    if (result !== 'retry') { lfWait = 0; return; }
    lfWait = Math.min(30, lfWait * 2 || 1);
    clearTimeout(lfRetry);
    lfRetry = setTimeout(() => void sendScrobbles(), lfWait * 60_000); lfRetry.unref?.();
  }
  setTimeout(() => void sendScrobbles(), 15_000).unref?.();
  ipcMain.handle('lfStatus', () => { const s = readJ('lastfm.json', {}); return { connected: !!s.sk, user: s.user || '', pending: s.sk ? scrobbles.pending(s.user) : 0, expired: lfExpired }; });
  ipcMain.handle('lfAuth', async (_e, { key, secret, user, pass }) => {
    try {
      const j = await lfCall({ method: 'auth.getMobileSession', api_key: key, username: user, password: pass }, secret);
      if (!j.session) return { ok: false, error: j.message || 'Falha ao conectar' };
      writeJ('lastfm.json', { key, secret, user: j.session.name, sk: j.session.key });
      lfExpired = false; lfWait = 0; void sendScrobbles();
      return { ok: true, user: j.session.name };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });
  ipcMain.handle('lfOff', () => { writeJ('lastfm.json', {}); return true; });
  ipcMain.handle('lfNow', async (_e, t) => { const s = readJ('lastfm.json', {}); if (!s.sk) return false; try { await lfCall({ method: 'track.updateNowPlaying', artist: t.artist, track: t.track, album: t.album || '', api_key: s.key, sk: s.sk }, s.secret); } catch {} return true; });
  ipcMain.handle('lfScrobble', async (_e, t) => { const s = readJ('lastfm.json', {}); if (!s.sk || !scrobbles.add(s.user, t || {})) return false; await sendScrobbles(); return true; });

  // ---------- IA (API da Anthropic, com a chave do usuário)
  ipcMain.handle('aiAsk', async (_e, { prompt, catalog }) => {
    const s = readJ('settings.json', {});
    if (!s.aiKey) return { error: 'Falta a chave de API.' };
    try {
      const r = await fetchOnline('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': s.aiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({
          model: s.aiModel || 'claude-haiku-5-5', max_tokens: 1200,
          system: 'Você é o assistente de um player de música local chamado Cobre. O usuário descreve o que quer ouvir. Escolha de 5 a 12 álbuns da biblioteca fornecida, usando SOMENTE os índices da lista. Responda apenas com JSON válido, sem nada fora dele, neste formato: {"nome":"nome curto da playlist","motivo":"uma frase","albuns":[índices]}.',
          messages: [{ role: 'user', content: `Pedido: ${prompt}\n\nBiblioteca (índice|artista|álbum|ano|gênero|nota|reproduções):\n${catalog.join('\n')}` }]
        })
      });
      const j = await r.json();
      if (!r.ok) return { error: (j.error && j.error.message) || 'Erro ' + r.status };
      return { text: (j.content || []).map((c) => c.text || '').join('') };
    } catch (e) { return { error: String(e.message || e) }; }
  });

  // ---------- mini player
  let mini = null;
  const closeMini = () => { if (mini && !mini.isDestroyed()) mini.close(); };
  ipcMain.handle('miniToggle', () => {
    if (mini && !mini.isDestroyed()) { mini.close(); return false; }
    const wa = screen.getPrimaryDisplay().workArea, W = 244, Hh = 320;
    mini = new BrowserWindow({ width: W, height: Hh, minWidth: 220, minHeight: 270, maxWidth: 460, maxHeight: 620, x: wa.x + wa.width - W - 20, y: wa.y + wa.height - Hh - 20, frame: false, resizable: true, alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#181614', title: 'Cobre', icon: path.join(__dirname, 'icon.ico'), webPreferences: { preload: path.join(__dirname, 'mini-preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, backgroundThrottling: false } });
    mini.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mini.webContents.on('will-navigate', (event, url) => { try { const target = new URL(url); if (target.protocol !== 'cobre:' || target.hostname !== 'app' || target.pathname !== '/mini.html') event.preventDefault(); } catch { event.preventDefault(); } });
    mini.removeMenu(); mini.loadURL('cobre://app/mini.html');
    const w = getWin();
    if (w) { w.on('show', closeMini); w.on('restore', closeMini); }
    mini.on('closed', () => { if (w && !w.isDestroyed()) { w.removeListener('show', closeMini); w.removeListener('restore', closeMini); } mini = null; send('mini', false); });
    send('mini', true);
    return true;
  });
  ipcMain.on('miniState', (_e, s) => { if (mini && !mini.isDestroyed()) mini.webContents.send('state', s); });
  ipcMain.on('miniVolume', (_e, value) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('miniVolume', Math.max(0, Math.min(100, Number(value) || 0))); });
  ipcMain.on('miniResize', (_e, size) => {
    if (!mini || mini.isDestroyed() || !size) return;
    const wa = screen.getDisplayMatching(mini.getBounds()).workArea, b = mini.getBounds();
    const width = Math.max(220, Math.min(460, Math.round(Number(size.width) || b.width)));
    const height = Math.max(270, Math.min(620, Math.round(Number(size.height) || b.height)));
    mini.setBounds({ x: Math.max(wa.x, Math.min(b.x + b.width - width, wa.x + wa.width - width)), y: Math.max(wa.y, Math.min(b.y + b.height - height, wa.y + wa.height - height)), width, height });
  });
  ipcMain.on('miniCmd', (_e, c) => send('key', c));
  ipcMain.on('miniClose', closeMini);
  ipcMain.on('miniShow', () => { const w = getWin(); closeMini(); if (w) { w.show(); w.focus(); } });

  // ---------- acesso remoto (celular e TV pelo navegador)
  const MIME = Object.fromEntries(Object.entries(require('cobre-audio').formats).map(([ext, type]) => ['.' + ext, type]));
  let srv = null, rt, np = {};
  let bonjour = null, discoveryService = null, discoveryRetryTimer = null;
  function stopDiscovery() {
    if (discoveryRetryTimer) { clearTimeout(discoveryRetryTimer); discoveryRetryTimer = null; }
    if (discoveryService) { try { discoveryService.stop(); } catch {} discoveryService = null; }
  }
  function retryDiscovery() {
    if (discoveryRetryTimer || !srv) return;
    discoveryRetryTimer = setTimeout(() => { discoveryRetryTimer = null; refreshDiscovery(); }, 30_000);
  }
  function refreshDiscovery() {
    stopDiscovery();
    if (!srv) return false;
    const hostId = String(readJ('cobre-id.json', {}).deviceId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(hostId)) { retryDiscovery(); return false; }
    try {
      bonjour ||= new Bonjour({ disableIPv6: true }, () => {});
      const service = bonjour.publish(createDiscoveryService(hostId, 8787));
      discoveryService = service;
      service.on('error', () => { if (discoveryService === service) { stopDiscovery(); retryDiscovery(); } });
      return true;
    } catch { stopDiscovery(); retryDiscovery(); return false; }
  }
  ipcMain.on('npState', (_e, s) => { np = s || {}; });
  const rcache = new Map();
  function invalidateMetadata() { rt = null; rcache.clear(); catalogHistory.clear(); }
  const fileRevision = (file) => {
    try {
      const stat = fs.statSync(file, { bigint: true });
      return [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
    } catch (error) { if (error.code !== 'ENOENT') throw error; return ''; }
  };
  const rtracks = () => {
    const stamp = fileRevision(LIB());
    if (rt?.stamp !== stamp) {
      const stored = stamp ? JSON.parse(fs.readFileSync(LIB(), 'utf8')).tracks || [] : [];
      const overrides = readJ('overrides.json', {});
      const tracks = stored.map((t, index) => ({ ...repair.overlayTrackMetadata(
        H.applySharedMetadata ? H.applySharedMetadata({ ...t, id: t.id ?? index }) : t, overrides[t.path]), id: t.id ?? index }));
      rt = { stamp, tracks, byId: new Map(tracks.map(t => [t.id, t])), byPath: new Map(tracks.map(t => [t.path, t.id])) };
    }
    return rt;
  };
  const catalogHistory = new Map();
  function catalogFor(library, includePlaylists) {
    if (!includePlaylists) return library.catalog ??= serializeLibraryCatalog(library.tracks);
    const now = Date.now();
    const stamp = ['playlists.json', 'plays.json', 'reviews.json'].map((name) => fileRevision(ud(name)))
      .concat(Math.floor(now / 60_000)).join('|');
    if (library.playlistCatalog?.stamp !== stamp) {
      const state = smartPlaylistState(readJ('plays.json', []), readJ('reviews.json', {}), now);
      const playlists = publicLibraryPlaylists(readJ('playlists.json', []), library.byPath, { tracks: library.tracks, state });
      const signature = JSON.stringify(playlists);
      if (library.playlistCatalog?.signature === signature) {
        library.playlistCatalog.stamp = stamp;
        return library.playlistCatalog;
      }
      const catalog = serializeLibraryCatalog(library.tracks, playlists);
      library.playlistCatalog = { stamp, signature, ...catalog };
      if (catalog.revision) {
        catalogHistory.delete(catalog.etag);
        catalogHistory.set(catalog.etag, catalog.revision);
        if (catalogHistory.size > 3) catalogHistory.delete(catalogHistory.keys().next().value);
      }
    }
    return library.playlistCatalog;
  }
  async function handle(req, res, token) {
    const u = new URL(req.url, 'http://x'), ck = ((req.headers.cookie || '').match(/ck=([^;]+)/) || [])[1];
    const protectedPath = /^\/v1\/(?:library|now-playing)$/.test(u.pathname) || u.pathname === '/v1/commands' || /^\/v1\/tracks\/\d+\/(?:cover|stream|lyrics)$/.test(u.pathname);
    let grant = null;
    if (protectedPath) {
      const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
      if (!bearer) { res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'WWW-Authenticate': 'Bearer', 'Cache-Control': 'no-store' }); return res.end('{"error":"unauthorized"}'); }
      const requiredScope = u.pathname === '/v1/library' || /\/(?:cover|lyrics)$/.test(u.pathname) ? 'library.read'
        : u.pathname === '/v1/now-playing' ? 'playback.read' : u.pathname === '/v1/commands' ? 'playback.control' : 'stream';
      grant = await authorizeHostGrant(bearer[1], requiredScope);
      if (res.destroyed) return;
      if (!grant.ok) {
        const status = grant.status || 401;
        const error = grant.code || (status === 403 ? 'forbidden' : status === 503 ? 'authorization_unavailable' : 'invalid_host_grant');
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
          ...(status === 503 ? { 'Retry-After': '2' } : {}) });
        return res.end(JSON.stringify({ error }));
      }
      const safeMethod = u.pathname === '/v1/commands' ? req.method === 'POST' : req.method === 'GET' || (req.method === 'HEAD' && /^\/v1\/tracks\/\d+\/(?:cover|stream)$/.test(u.pathname));
      if (!safeMethod) { res.writeHead(405, { Allow: u.pathname === '/v1/commands' ? 'POST' : 'GET, HEAD', 'Cache-Control': 'no-store' }); return res.end(); }
    } else if ((u.searchParams.get('k') || ck) !== token) { res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Acesso negado. Use o endereço completo mostrado no Cobre.'); }
    const hdr = { 'Set-Cookie': `ck=${token}; Path=/; SameSite=Lax` };
    if (u.pathname === '/') { res.writeHead(200, { ...hdr, 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(path.join(__dirname, 'remote.html'))); }
    const library = rtracks();
    const { tracks: T, byId, byPath } = library;
    if (u.pathname === '/v1/library') {
      const includePlaylists = u.searchParams.get('include') === 'playlists';
      const catalog = catalogFor(library, includePlaylists);
      const { etag } = catalog;
      const headers = { ETag: etag, 'Cache-Control': 'private, no-store' };
      if (matchesCatalogRevision(req.headers['if-none-match'], etag)) {
        res.writeHead(304, headers);
        return res.end();
      }
      const base = req.headers['if-none-match'];
      const delta = includePlaylists && req.headers['x-cobre-catalog-delta'] === '1'
        ? catalogChanges(base, catalogHistory.get(base), catalog) : null;
      const body = delta || catalog.body;
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length,
        ...(delta ? { 'X-Cobre-Catalog-Delta': '1' } : {}) });
      return res.end(body);
    }
    if (u.pathname === '/v1/now-playing') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ title: String(np.title || '').slice(0, 512), artist: String(np.artist || '').slice(0, 512),
        album: String(np.album || '').slice(0, 512), playing: np.playing === true,
        positionSeconds: Number.isFinite(np.pos) ? Math.max(0, np.pos) : 0,
        durationSeconds: Number.isFinite(np.dur) ? Math.max(0, np.dur) : 0,
        volume: Number.isFinite(np.vol) ? Math.max(0, Math.min(100, np.vol)) : 0,
        trackId: byPath.get(np.path) ?? -1 }));
    }
    if (u.pathname === '/v1/commands') {
      let raw = '';
      try {
        for await (const chunk of req) {
          raw += chunk.toString('utf8');
          if (Buffer.byteLength(raw) > 4096) { res.writeHead(413, { 'Cache-Control': 'no-store' }); return res.end('{"error":"too_large"}'); }
        }
      } catch { res.writeHead(400); return res.end(); }
      let command;
      try { command = raw ? JSON.parse(raw) : null; } catch { command = null; }
      if (!command || typeof command !== 'object' || Array.isArray(command)) { res.writeHead(400); return res.end('{"error":"bad_json"}'); }
      const action = command.action;
      let payload;
      if (action === 'toggle' || action === 'next' || action === 'previous') payload = { c: action === 'previous' ? 'prev' : action };
      else if (action === 'play' && byId.has(command.trackId)) payload = { c: 'play', paths: [byId.get(command.trackId).path], i: 0 };
      else if (action === 'volume' && Number.isFinite(command.value) && command.value >= 0 && command.value <= 100) payload = { c: 'vol', v: command.value };
      else if (action === 'seek' && Number.isFinite(command.positionSeconds) && command.positionSeconds >= 0 && Number.isFinite(np.dur) && np.dur > 0 && command.positionSeconds <= np.dur) payload = { c: 'seek', v: command.positionSeconds / np.dur * 100 };
      else { res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); return res.end('{"error":"bad_command"}'); }
      send('remoteCmd', payload);
      res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('{"accepted":true}');
    }
    if (u.pathname === '/api/np') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify({ ...np, id: byPath.get(np.path) ?? -1 })); }
    if (u.pathname === '/api/cmd') {
      const ids = (u.searchParams.get('ids') || '').split(',').filter(Boolean).map(Number);
      const selected = +u.searchParams.get('i') || 0;
      const queue = ids.map(id => byId.get(id)?.path);
      if (u.searchParams.get('c') === 'play' && !queue[selected]) { res.writeHead(404); return res.end(); }
      send('remoteCmd', { c: u.searchParams.get('c'), v: u.searchParams.get('v'), i: queue.slice(0, selected).filter(Boolean).length, paths: queue.filter(Boolean) });
      res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{"ok":true}');
    }
    if (u.pathname === '/api/lib') { res.writeHead(200, { ...hdr, 'Content-Type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify(T.map(t => [t.id, t.title, t.artist, t.album, t.year, t.genre, Math.round(t.dur || 0), t.no || 0]))); }
    const m = u.pathname.match(/^\/(cover|stream)\/(\d+)$/);
    const v1 = u.pathname.match(/^\/v1\/tracks\/(\d+)\/(cover|stream|lyrics)$/);
    const kind = m ? m[1] : v1?.[2], trackId = m ? +m[2] : v1 ? +v1[1] : -1, t = byId.get(trackId);
    if (!t) { res.writeHead(404); return res.end(); }
    if (kind === 'lyrics') {
      const found = await H.lyricsFor(t).catch(() => null);
      if (res.destroyed) return;
      if (!found?.text) { res.writeHead(404, { 'Cache-Control': 'no-store' }); return res.end(); }
      const body = Buffer.from(JSON.stringify({ text: found.text.slice(0, 200_000), source: found.source }));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'private, no-store' });
      return res.end(body);
    }
    if (kind === 'cover') {
      const k = JSON.stringify([t.albumEditionId, t.albumArtist || t.artist, t.album, t.album ? '' : t.path, t.coverRevision]);
      let entry = rcache.get(k);
      rcache.delete(k);
      if (!entry || entry.until <= Date.now()) {
        const found = curCover(t.path, t.artist, t.album, t.albumEditionId).then((c) =>
          c.img && !c.img.isEmpty() ? c.img.resize({ width: 320 }).toJPEG(80) : null);
        entry = { found, until: Infinity };
        found.then((bytes) => { entry.until = Date.now() + (bytes ? 5 * 60_000 : 25_000); },
          () => { if (rcache.get(k) === entry) rcache.delete(k); });
      }
      rcache.set(k, entry);
      if (rcache.size > 384) rcache.delete(rcache.keys().next().value);
      const b = await entry.found;
      if (!b) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': v1 ? 'private, max-age=86400' : 'max-age=86400' }); return res.end(b);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
    let file = t.path;
    if (req.headers['x-cobre-audio'] === 'android' && kind === 'stream') {
      const ext = path.extname(file).slice(1).toLowerCase();
      const native = ['mp3','flac','wav','ogg','oga','opus','aac','m4a','m4b'].includes(ext);
      const uncommonMp4 = ['m4a','m4b'].includes(ext) && !/aac/i.test(t.codec || '');
      if (!native || uncommonMp4) {
        const abort = new AbortController();
        res.once('close', () => abort.abort());
        try { file = await require('cobre-audio').compatibleFile(file, ud('decoded-audio'), abort.signal, t.codec); }
        catch (error) {
          if (!res.destroyed) {
            res.writeHead(error.code === 'ENOENT' ? 404 : 415, { 'Cache-Control': 'no-store' });
            res.end();
          }
          return;
        }
      }
    }
    return sendAudioRange(req, res, file, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      ...(v1 && kind === 'stream' ? desktopAudioHeaders(t, file !== t.path) : {}),
    });
  }
  function startRemote() {
    if (srv) return;
    const st = readJ('remote.json', {});
    if (!st.token) { st.token = crypto.randomBytes(9).toString('hex'); }
    st.on = true; writeJ('remote.json', st);
    srv = http.createServer((req, res) => { handle(req, res, st.token).catch(() => { try { res.writeHead(500); res.end(); } catch {} }); });
    srv.on('error', () => { srv = null; stopDiscovery(); });
    srv.on('listening', refreshDiscovery);
    srv.listen(8787, '0.0.0.0');
  }
  function stopRemote() { if (srv) { srv.close(); srv = null; } stopDiscovery(); writeJ('remote.json', { ...readJ('remote.json', {}), on: false }); }
  const lanIp = () => {
    const all = [].concat(...Object.values(os.networkInterfaces())).filter((i) => i.family === 'IPv4' && !i.internal);
    const privateIp = (address) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(address);
    return (all.find((i) => i.address.startsWith('192.168.')) || all.find((i) => i.address.startsWith('10.')) || all.find((i) => /^172\.(1[6-9]|2\d|3[01])\./.test(i.address)) || all.find((i) => privateIp(i.address)) || { address: 'localhost' }).address;
  };
  const pairingPayload = () => {
    const account = readJ('cobre-id.json', {}), host = String(account.deviceId || '');
    if (!srv || !/^[0-9a-f-]{36}$/i.test(host)) throw new Error('Ative o acesso remoto e entre no Cobre ID neste Desktop antes de parear.');
    const address = lanIp();
    if (address === 'localhost') throw new Error('Não encontrei um endereço privado da rede. Confira o Wi-Fi e use a conexão manual.');
    const origin = `http://${address}:8787`, pairing = createDesktopPairingUri(host, origin);
    return { host, origin, expires: pairing.expires, uri: pairing.uri };
  };
  ipcMain.handle('remotePairingQr', async () => {
    const pairing = pairingPayload();
    return { ...pairing, dataUrl: await QRCode.toDataURL(pairing.uri, { width: 260, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#171310', light: '#ffffff' } }) };
  });
  ipcMain.handle('remoteStatus', () => {
    const tailscaleIp = srv ? findTailscaleIPv4(os.networkInterfaces()) : '';
    return { on: !!srv?.listening, accountLinked: !!X.hostGrantContext?.(),
      url: srv?.listening ? `http://${lanIp()}:8787` : '', tailscaleUrl: tailscaleIp ? `http://${tailscaleIp}:8787` : '' };
  });
  ipcMain.handle('remoteSet', (_e, on) => { if (on) startRemote(); else stopRemote(); return true; });
  ipcMain.handle('credits', async (_e, artist, album) => {
    const f = 'credits-' + crypto.createHash('md5').update(norm2(artist) + '|' + norm2(album)).digest('hex') + '.json', c = readJ(f, null);
    if (c && Date.now() - c.t < 30 * 864e5) return c.d;
    try {
      const q = encodeURIComponent(`release:"${cl(album)}" AND artist:"${cl(artist)}"`);
      const r = await queued(() => fetchOnline(`https://musicbrainz.org/ws/2/release/?query=${q}&limit=5&fmt=json`, { headers: UA }));
      const rels = ((await r.json()).releases || []).filter((x) => norm2(x.title) === norm2(album)), rel = rels.find((x) => x.status === 'Official') || rels[0];
      if (!rel) return null;
      const r2 = await queued(() => fetchOnline(`https://musicbrainz.org/ws/2/release/${rel.id}?inc=labels+artist-rels+recordings+recording-level-rels&fmt=json`, { headers: UA }));
      const j = await r2.json(), who = new Map(), prod = new Map();
      const add = (list, map) => (list || []).forEach((x) => { if (!x.artist) return; const role = [x.type, ...(x.attributes || [])].filter(Boolean).join(': '); map.set(x.artist.name, [...(map.get(x.artist.name) || []), role]); });
      add(j.relations, prod);
      (j.media || []).forEach((md) => (md.tracks || []).forEach((tr) => add(tr.recording && tr.recording.relations, who)));
      const list = (mp) => [...mp.entries()].map(([name, roles]) => ({ name, roles: [...new Set(roles)].slice(0, 6) })).slice(0, 40), li = (j['label-info'] || [])[0] || {};
      const d = { date: j.date || '', country: j.country || '', label: (li.label || {}).name || '', catalog: li['catalog-number'] || '', production: list(prod), musicians: list(who) };
      writeJ(f, { t: Date.now(), d });
      return d;
    } catch { return null; }
  });
  const creditDataForRelease = (j) => {
    const who = new Map(), prod = new Map();
    const add = (list, map) => (list || []).forEach((x) => { if (!x.artist) return; const role = [x.type, ...(x.attributes || [])].filter(Boolean).join(': '); map.set(x.artist.name, [...(map.get(x.artist.name) || []), role]); });
    add(j.relations, prod);
    (j.media || []).forEach((md) => (md.tracks || []).forEach((tr) => add(tr.recording && tr.recording.relations, who)));
    const list = (mp) => [...mp.entries()].map(([name, roles]) => ({ name, roles: [...new Set(roles)].slice(0, 6) })).slice(0, 40);
    const li = (j['label-info'] || [])[0] || {}, rg = j['release-group'] || {};
    return {
      id: j.id, title: j.title || '', date: j.date || '', country: j.country || '', status: j.status || '',
      label: (li.label || {}).name || '', catalog: li['catalog-number'] || '', packaging: j.packaging || '',
      format: [...new Set((j.media || []).map((m) => m.format).filter(Boolean))].join(', '),
      trackCount: (j.media || []).reduce((s, m) => s + (m['track-count'] || (m.tracks || []).length), 0),
      firstReleaseDate: rg['first-release-date'] || '', releaseGroup: rg.title || '',
      releaseType: [rg['primary-type'], ...(rg['secondary-types'] || [])].filter(Boolean).join(' · '),
      genres: (rg.genres || j.genres || []).map((x) => x.name).filter(Boolean).slice(0, 5),
      production: list(prod), musicians: list(who)
    };
  };
  const releaseCreditsById = async (id) => {
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return null;
    const f = 'credits-release-' + id + '.json', c = readJ(f, null);
    if (c && Date.now() - c.t < 30 * 864e5) return c.d;
    try {
      const r = await queued(() => fetchOnline('https://musicbrainz.org/ws/2/release/' + id + '?inc=labels+artist-rels+recordings+recording-level-rels+release-groups&fmt=json', { headers: UA }));
      if (!r.ok) return null;
      const d = creditDataForRelease(await r.json());
      writeJ(f, { t: Date.now(), d });
      return d;
    } catch { return null; }
  };
  ipcMain.handle('bookletCredits', (_e, id) => releaseCreditsById(id));
  ipcMain.handle('bookletSearch', async (_e, artist, album, year, trackCount, refresh = false) => {
    const key = crypto.createHash('md5').update(norm2(artist) + '|' + norm2(album) + '|' + (+year || 0) + '|' + (+trackCount || 0)).digest('hex');
    const cacheFile = 'booklet-search-' + key + '.json', cached = readJ(cacheFile, null);
    if (!refresh && cached && Date.now() - cached.t < 7 * 864e5) return cached.items;
    const safeTerm = (s) => String(s || '').replace(/[+\-!(){}\[\]^"~*?:\\/]/g, '\\$&');
    const na = norm2(album), nr = norm2(artist);
    const names = (ac) => (ac || []).map((x) => x.name || (x.artist && x.artist.name) || '').filter(Boolean).join(' ');
    const titleScore = (title) => { const n = norm2(title); return n === na ? 100 : (n && (n.includes(na) || na.includes(n)) ? 65 : 25); };
    const artistScore = (name) => { const n = norm2(name); return n === nr ? 45 : (n && (n.includes(nr) || nr.includes(n) ? 22 : 0)); };
    const scoreItem = (x, group) => {
      const title = x.title || (group && group.title) || '';
      const a = names(x['artist-credit']) || names(group && group['artist-credit']) || artist;
      const ts = titleScore(title), as = artistScore(a);
      if (ts < 50 || as === 0) return 0;
      let s = ts + as;
      const y = +(String(x.date || '').slice(0, 4)) || +(String(group && group['first-release-date'] || '').slice(0, 4)) || 0;
      if (year && y) { const delta = Math.abs(y - year); s += delta === 0 ? 20 : delta <= 2 ? 14 : delta <= 6 ? 7 : 0; }
      const count = +(x['medium-track-count'] || (x.media || []).reduce((n, m) => n + (m['track-count'] || (m.tracks || []).length), 0)) || 0;
      if (trackCount && count) s += count === trackCount ? 16 : Math.abs(count - trackCount) <= 2 ? 8 : 0;
      if (x.status === 'Official') s += 8;
      return s;
    };
    try {
      const releaseQuery = encodeURIComponent('release:"' + safeTerm(album) + '" AND artist:"' + safeTerm(artist) + '"');
      const rr = await queued(() => fetchOnline('https://musicbrainz.org/ws/2/release/?query=' + releaseQuery + '&limit=25&fmt=json', { headers: UA }));
      if (!rr.ok) return null;
      const direct = (await rr.json()).releases || [];
      const groupQuery = encodeURIComponent('releasegroup:"' + safeTerm(album) + '" AND artist:"' + safeTerm(artist) + '"');
      const gr = await queued(() => fetchOnline('https://musicbrainz.org/ws/2/release-group/?query=' + groupQuery + '&limit=5&fmt=json', { headers: UA }));
      if (!gr.ok) return null;
      const groupResults = (await gr.json())['release-groups'] || [];
      const bestGroup = groupResults.map((g) => ({ g, score: scoreItem(g, g) })).sort((a, b) => b.score - a.score)[0];
      let groupData = null, grouped = [];
      if (bestGroup && bestGroup.score >= 50 && bestGroup.g.id) {
        const gd = await queued(() => fetchOnline('https://musicbrainz.org/ws/2/release-group/' + bestGroup.g.id + '?inc=releases+genres&fmt=json', { headers: UA }));
        if (gd.ok) {
          groupData = await gd.json();
          grouped = (groupData.releases || []).map((x) => ({ ...x, _group: groupData }));
        }
      }
      const unique = new Map();
      [...direct, ...grouped].forEach((x) => {
        if (!x.id) return;
        const group = x._group || (x['release-group'] && x['release-group'].id === (groupData && groupData.id) ? groupData : null);
        const score = scoreItem(x, group);
        if (score < 50) return;
        const li = (x['label-info'] || [])[0] || {};
        const candidate = {
          id: x.id, title: x.title || (group && group.title) || album,
          artist: names(x['artist-credit']) || names(group && group['artist-credit']) || artist,
          date: x.date || '', country: x.country || '', status: x.status || '',
          label: (li.label || {}).name || '', catalog: li['catalog-number'] || '',
          format: [...new Set((x.media || []).map((m) => m.format).filter(Boolean))].join(', '),
          trackCount: +(x['medium-track-count'] || (x.media || []).reduce((n, m) => n + (m['track-count'] || (m.tracks || []).length), 0)) || 0,
          firstReleaseDate: (group && group['first-release-date']) || '', releaseGroup: (group && group.title) || '',
          releaseType: group ? [group['primary-type'], ...(group['secondary-types'] || [])].filter(Boolean).join(' · ') : '',
          genres: group ? (group.genres || []).map((v) => v.name).filter(Boolean).slice(0, 5) : [], score
        };
        const old = unique.get(x.id);
        if (!old || candidate.score > old.score) unique.set(x.id, candidate);
      });
      const items = [...unique.values()].sort((a, b) => b.score - a.score || (a.date || '').localeCompare(b.date || '')).slice(0, 16);
      if (items.length) writeJ(cacheFile, { t: Date.now(), items });
      return items;
    } catch { return null; }
  });
  // ---------- ano original e gênero dos álbuns que não têm
  ipcMain.handle('albumFacts', async (event, artist, album) => {
    if (!fromPlayer(event) || typeof artist !== 'string' || typeof album !== 'string' || !artist.trim() || !album.trim()) return null;
    const all = readJ('album-facts.json', {}), key = foldName(artist) + '|' + foldName(album), saved = all[key];
    if (saved && Date.now() - saved.t < (saved.year || saved.genre ? 180 : 30) * 864e5) return saved;
    const ask = (path) => queued(async () => { const r = await fetchOnline('https://musicbrainz.org/ws/2/' + path, { headers: UA }); if (!r.ok) throw Error('MusicBrainz ' + r.status); return r.json(); });
    try {
      const various = /^(?:v[aá]rios|various)/i.test(artist.trim());
      const bare = album.replace(/\s*[([][^\])]*[\])]/g, '').trim() || album;
      const found = await ask('release-group/?query=' + encodeURIComponent(`releasegroup:"${cl(bare)}" AND artist:"${cl(various ? 'Various Artists' : artist)}"`) + '&limit=25&fmt=json');
      const group = matchingReleaseGroup(found['release-groups'], artist, album);
      const facts = { t: Date.now(), year: 0, genre: '' };
      if (group) {
        facts.year = +(group['first-release-date'] || '').slice(0, 4) || 0;
        facts.genre = topGenre((await ask('release-group/' + group.id + '?inc=genres&fmt=json')).genres);
        const owner = group['artist-credit']?.[0]?.artist?.id;
        if (!facts.genre && owner && !various) facts.genre = topGenre((await ask('artist/' + owner + '?inc=genres&fmt=json')).genres);
      }
      writeJ('album-facts.json', { ...readJ('album-facts.json', {}), [key]: facts });
      return facts;
    } catch { return null; }
  });

  // ---------- correção de informações do álbum, faixas bônus
  ipcMain.handle('ovLoad', () => readJ('overrides.json', {}));
  ipcMain.on('ovSave', (_e, v) => { writeJ('overrides.json', v); rt = null; });
  ipcMain.handle('albumRepairCommit', async (event, overrides) => {
    if (!fromPlayer(event) || !overrides || typeof overrides !== 'object' || Array.isArray(overrides)) return false;
    const file = ud('overrides.json');
    const tmp = file + '.' + crypto.randomUUID();
    try {
      await fs.promises.writeFile(tmp, JSON.stringify(overrides, null, 2), { flag: 'wx' });
      await fs.promises.rename(tmp, file);
      rt = null;
      return true;
    } catch {
      return false;
    } finally {
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
    }
  });

  const requestRepairMetadata = (endpoint) => queued(async () => {
    const response = await fetchOnline('https://musicbrainz.org/ws/2/' + endpoint,
      { headers: UA, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw Error('O MusicBrainz está indisponível ou não encontrou esta edição.');
    return response.json();
  });
  const fetchRepairEdition = (id) => requestRepairMetadata('release/' + id + '?inc=artist-credits+recordings+release-groups&fmt=json');
  const repairFiles = (ids) => {
    if (!Array.isArray(ids) || !ids.length || ids.length > 400 || new Set(ids).size !== ids.length) return [];
    const { byId } = rtracks();
    const files = ids.map((id) => byId.get(id));
    return files.every(Boolean) ? files : [];
  };
  ipcMain.handle('albumRepairSearch', async (event, ids, title, artist) => {
    if (!fromPlayer(event) || typeof title !== 'string' || typeof artist !== 'string') return { items: [] };
    const files = repairFiles(ids);
    if (!files.length) return { items: [], error: 'Abra um álbum com até 400 faixas.' };
    const exact = repair.releaseId(title);
    const names = [files[0], files[Math.floor(files.length / 2)], files.at(-1)];
    try {
      if (exact) {
        const edition = repair.editionSummary(await fetchRepairEdition(exact));
        return { items: edition ? [edition] : [] };
      }
      const samples = await Promise.all([...new Set(names)].map(async (file) => {
        try { return { file, tags: (await mm.parseFile(file.path, { skipCovers: true })).common }; }
        catch { return { file, tags: {} }; }
      }));
      const albumIds = [...new Set(samples.map(({ tags }) => repair.id(tags.musicbrainz_albumid)).filter(Boolean))];
      const candidates = new Map();
      let searchUnavailable = false;
      async function searchRows(entity, query, limit) {
        if (searchUnavailable) return [];
        try {
          const result = await requestRepairMetadata(entity + '/?query=' + encodeURIComponent(query) + '&limit=' + limit + '&fmt=json');
          return result[entity === 'release' ? 'releases' : 'recordings'] || [];
        } catch {
          searchUnavailable = true;
          return [];
        }
      }
      function add(row, weight, sample) {
        const edition = repair.editionSummary(row);
        if (!edition) return;
        const previous = candidates.get(edition.id);
        const matches = previous?.matches || new Set();
        if (sample) matches.add(sample);
        const score = weight + (repair.key(edition.title) === repair.key(title) ? 30 : 0) +
          (artist.trim() && repair.key(edition.artist) === repair.key(artist) ? 24 : 0) + (edition.count === files.length ? 15 : 0);
        const best = !previous || score > previous.score || (!previous.edition.count && edition.count) ? edition : previous.edition;
        candidates.set(edition.id, { edition: best, score: Math.max(previous?.score || 0, score), matches });
      }
      if (albumIds.length === 1) {
        const tagged = await fetchRepairEdition(albumIds[0]).catch(() => null);
        if (tagged) add(tagged, 105);
      }
      if (title.trim()) {
        const text = 'release:' + repair.quote(title);
        const query = artist.trim() ? text + ' AND artistname:' + repair.quote(artist) : text;
        for (const row of await searchRows('release', query, 20)) add(row, 25 + (row.score || 0) / 10);
        if (!candidates.size && artist.trim()) {
          for (const row of await searchRows('release', text, 16)) add(row, 18 + (row.score || 0) / 10);
        }
      }
      if (![...candidates.values()].some((candidate) => candidate.score >= 85)) {
        const usedHints = new Set();
        for (const { file, tags } of samples) {
          const recording = repair.id(tags.musicbrainz_recordingid);
          const hint = repair.trackHint(path.basename(file.path, path.extname(file.path))) || repair.trackHint(file.title);
          if ((!recording && hint.length < 4) || usedHints.has(recording || hint)) continue;
          usedHints.add(recording || hint);
          const length = Math.round((file.dur || 0) * 1000);
          const query = recording ? 'rid:' + recording : 'recording:' + repair.quote(hint) +
            (length >= 30_000 ? ' AND dur:[' + (length - 4000) + ' TO ' + (length + 4000) + ']' : '');
          for (const row of await searchRows('recording', query, 10)) {
            if (recording ? repair.id(row.id) !== recording : repair.key(row.title) !== hint &&
                repair.key(row.title) !== repair.trackHint(file.title)) continue;
            if (length && row.length && Math.abs(row.length - length) > 4000) continue;
            for (const release of (row.releases || []).slice(0, 18)) add(release, 16, file.id + 1);
          }
        }
      }
      const items = [...candidates.values()].sort((a, b) => b.score + 28 * b.matches.size - a.score - 28 * a.matches.size)
        .slice(0, 12).map(({ edition, matches }) => ({ ...edition, hints: matches.size }));
      return { items, ...(searchUnavailable && !items.length ? { error: 'O MusicBrainz está temporariamente indisponível.' } : {}) };
    } catch (error) { return { items: [], error: error.message }; }
  });
  ipcMain.handle('albumRepairPreview', async (event, ids, editionId) => {
    const id = repair.id(editionId);
    if (!fromPlayer(event) || !id) return null;
    const files = repairFiles(ids);
    if (!files.length) return null;
    try {
      const data = await fetchRepairEdition(id);
      const edition = repair.editionSummary(data);
      const tracks = repair.editionTracks(data);
      if (!edition || !tracks.length || tracks.length > 500) return null;
      const source = files.map((file) => ({ title: file.title, fileName: path.basename(file.path, path.extname(file.path)),
          lengthMs: Math.round((file.dur || 0) * 1000), disc: file.disc, number: file.no }));
      let assignments = repair.matchEdition(source, tracks);
      const missing = source.map((_, index) => index).filter((index) => !Object.hasOwn(assignments, index)).slice(0, 24);
      for (let offset = 0; offset < missing.length; offset += 4) {
        await Promise.all(missing.slice(offset, offset + 4).map(async (index) => {
          try {
            const tags = (await mm.parseFile(files[index].path, { skipCovers: true })).common;
            source[index].recordingId = repair.id(tags.musicbrainz_recordingid);
          } catch {}
        }));
      }
      if (missing.length) assignments = repair.matchEdition(source, tracks);
      return { edition, tracks, assignments };
    } catch { return null; }
  });
  ipcMain.handle('bonusLoad', () => readJ('bonus.json', {}));
  ipcMain.on('bonusSave', (_e, v) => writeJ('bonus.json', v));
  app.whenReady().then(() => { if (readJ('remote.json', {}).on) startRemote(); });
  app.on('before-quit', () => { stopDiscovery(); if (bonjour) { try { bonjour.destroy(); } catch {} bonjour = null; } });
  return { invalidateMetadata, isRemoteActive: () => Boolean(srv), refreshDiscovery };
};
