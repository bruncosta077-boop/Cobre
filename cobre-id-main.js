'use strict';
// Conta Cobre no Desktop: login ao abrir o app (se ainda não entrou) + presença em segundo plano.
// Não altera a interface principal.
const path = require('path'), fs = require('fs'), os = require('os');
const { randomUUID } = require('node:crypto');
const { CobreIdClient, PhoneLibrary } = require('./cobre-id-client');

let client = null, win = null, hb = null, promptTimer = null, ctx = null;
let link = { ok: false, text: 'Desconectado' };

function accountOrigin(raw) {
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      !url.search && !url.hash && url.pathname === '/' ? url.origin : '';
  } catch { return ''; }
}

function createRememberedLogin({ file, safeStorage }) {
  const canSave = () => {
    try { return safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text'); }
    catch { return false; }
  };
  const read = () => {
    if (!canSave()) return null;
    try {
      const bytes = fs.readFileSync(file());
      if (bytes.length > 8192) return null;
      const login = JSON.parse(safeStorage.decryptString(bytes));
      return accountOrigin(login?.origin) && typeof login.email === 'string' &&
        typeof login.password === 'string' && login.password.length <= 200 ? login : null;
    } catch { return null; }
  };
  return {
    canSave,
    summary() {
      const login = read();
      return login ? { origin: login.origin, email: login.email } : null;
    },
    password(server, email) {
      const login = read(), origin = accountOrigin(server);
      return login && origin && login.origin === origin && login.email === String(email || '').trim().toLowerCase() ?
        login.password : null;
    },
    save(server, email, password) {
      const origin = accountOrigin(server);
      if (!canSave() || !origin || !email || typeof password !== 'string' || password.length > 200) return false;
      const tmp = file() + '.tmp';
      try {
        fs.writeFileSync(tmp, safeStorage.encryptString(JSON.stringify({
          origin, email: email.trim().toLowerCase(), password,
        })), { mode: 0o600 });
        fs.renameSync(tmp, file());
        return true;
      } catch {
        try { fs.rmSync(tmp, { force: true }); } catch {}
        return false;
      }
    },
    forget() { fs.rmSync(file(), { force: true }); },
  };
}

function init(c) {
  ctx = c;
  const { app, ipcMain } = c;
  const file = () => path.join(app.getPath('userData'), 'cobre-id.json');
  const canEnc = () => { try { return c.safeStorage.isEncryptionAvailable(); } catch { return false; } };
  // O refresh token só é gravado criptografado (DPAPI no Windows). Sem criptografia disponível,
  // a sessão vale até fechar o app — por segurança, nunca em texto puro.
  const store = {
    load() {
      try {
        const o = JSON.parse(fs.readFileSync(file(), 'utf8'));
        if (o.refreshEnc && canEnc()) o.refresh = c.safeStorage.decryptString(Buffer.from(o.refreshEnc, 'base64'));
        delete o.refreshEnc; return o;
      } catch { return null; }
    },
    save(o) {
      const out = { ...o }; delete out.refresh;
      if (o.refresh && canEnc()) out.refreshEnc = c.safeStorage.encryptString(o.refresh).toString('base64');
      const tmp = file() + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(out, null, 2)); fs.renameSync(tmp, file()); // escrita atômica
    },
  };
  const remembered = createRememberedLogin({ file: () => path.join(app.getPath('userData'), 'cobre-login.enc'), safeStorage: c.safeStorage });
  const make = () => { if (!client) client = new CobreIdClient({ store, deviceType: 'desktop', deviceName: os.hostname() }); return client; };
  const push = () => { if (win && !win.isDestroyed()) win.webContents.send('cid:link', link); };
  // Endereço padrão do servidor (quando houver um domínio oficial): arquivo cobre-config.json ao lado do app.
  const defaultServer = () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'cobre-config.json'), 'utf8')).server || ''; } catch { return ''; } };


  let metadataKey = '', metadataRevision = -1, pullingMetadata = false;
  function metadataScope() {
    const info = make().info;
    return info.loggedIn ? JSON.stringify([info.server, info.email, info.deviceId]) : '';
  }
  function updateMetadataScope() {
    const key = metadataScope();
    if (key !== metadataKey) {
      metadataKey = key;
      metadataRevision = -1;
      c.metadataChanged?.(null);
    }
    return key;
  }
  async function pullMetadata() {
    const key = updateMetadataScope();
    if (!key || pullingMetadata || !c.metadataChanged) return;
    pullingMetadata = true;
    try {
      const hostId = make().info.deviceId;
      let page = await make().exchangeLibraryEdits({ hostId, action: 'snapshot', known: metadataRevision });
      if (page.unchanged || key !== metadataScope() || !Number.isSafeInteger(page.revision) || !Array.isArray(page.rows)) return;
      const revision = page.revision, rows = [...page.rows];
      while (page.next) {
        const previous = page.next;
        page = await make().exchangeLibraryEdits({ hostId, action: 'snapshot', revision, after: previous });
        if (key !== metadataScope() || page.revision !== revision || !Array.isArray(page.rows) ||
          !page.rows.length || (page.next && page.next <= previous) || rows.length + page.rows.length > 12500) return;
        rows.push(...page.rows);
      }
      if (key === metadataScope()) {
        metadataRevision = revision;
        c.metadataChanged({ revision, rows });
      }
    } catch (error) {
      if (key === metadataScope() && (error.code === 'unauthorized' || error.code === 'device_revoked')) {
        metadataRevision = -1;
        c.metadataChanged(null);
      }
    } finally { pullingMetadata = false; }
  }

  const beat = async () => {
    if (!client?.loggedIn) { link = { ok: false, text: 'Sem conta conectada' }; return push(); }
    try { await client.presence({ appVersion: ctx.version || '3.1', platform: process.platform, name: os.hostname(), desktopHostActive: Boolean(ctx.remoteHostActive?.()) }); link = { ok: true, text: 'Conectado — este computador aparece online no celular' }; }
    catch (e) { link = { ok: false, text: e.code === 'network' ? 'Sem conexão com o servidor' : e.message }; }
    push();
    void pullMetadata();
  };
  const startBeat = () => { updateMetadataScope(); c.remoteIdentityChanged?.(); stopBeat(); beat(); hb = setInterval(beat, 20000); };
  const stopBeat = () => { if (hb) clearInterval(hb); hb = null; };

  const wrap = (fn) => async (_e, ...a) => { try { return { ok: true, data: await fn(...a) }; } catch (e) { return { ok: false, code: e.code || 'error', error: e.message }; } };
  const phone = new PhoneLibrary((id) => make()._auth('POST', '/v1/mobile-library/grant', { id }));
  const phoneOnly = (fn) => (event, ...args) => c.fromPlayer?.(event)
    ? wrap(fn)(event, ...args) : { ok: false, error: 'Abra Conexões no Cobre Desktop.' };
  ipcMain.handle('cid:phone-sources', phoneOnly(async () => {
    try { return (await make()._auth('GET', '/v1/mobile-library')).sources; }
    catch (error) {
      if (error.status === 404) throw new Error('Atualize o Cobre Server para usar a biblioteca do celular.');
      throw error;
    }
  }));
  ipcMain.handle('cid:phone-library', phoneOnly((id) => phone.open(id)));
  ipcMain.handle('cid:phone-probe', phoneOnly((url) => phone.probe(url)));
  ipcMain.handle('cid:phone-clear', phoneOnly(() => phone.clear()));
  ipcMain.handle('cid:status', wrap(async () => ({ ...make().info, link, defaultServer: defaultServer() })));
  ipcMain.on('cid:open', () => open());
  const accountOnly = (fn) => (event, ...args) => {
    if (!win || win.isDestroyed() || event.sender !== win.webContents ||
        event.senderFrame?.parent || event.senderFrame?.url !== 'cobre://app/account.html') {
      return { ok: false, code: 'forbidden', error: 'Abra a janela Conta Cobre para acessar a senha salva.' };
    }
    return wrap(fn)(event, ...args);
  };
  ipcMain.handle('cid:saved-login', accountOnly(() => ({ available: remembered.canSave(), account: remembered.summary() })));
  ipcMain.handle('cid:saved-password', accountOnly((server, email) => remembered.password(server, email)));
  ipcMain.handle('cid:forget-password', accountOnly(() => remembered.forget()));
  ipcMain.handle('cid:login', accountOnly(async (d) => {
    phone.clear();
    const info = await make().signIn(d);
    let passwordSaveFailed = false;
    if (d.rememberPassword === true) passwordSaveFailed = !remembered.save(info.server, info.email, d.password);
    else { try { remembered.forget(); } catch { passwordSaveFailed = true; } }
    startBeat();
    return { ...info, passwordSaveFailed };
  }));
  ipcMain.handle('cid:logout', wrap(async () => { phone.clear(); stopBeat(); await make().signOut(); updateMetadataScope(); c.remoteIdentityChanged?.(); link = { ok: false, text: 'Sem conta conectada' }; }));
  ipcMain.handle('cid:devices', wrap(() => make().devices()));
  ipcMain.handle('cid:connectCommand', async (event, id, action) => {
    if (!c.fromPlayer?.(event)) {
      return { ok: false, error: 'Abra Conexões no Cobre Desktop.' };
    }
    return wrap(() => make().connectCommand(id, action))(event);
  });
  ipcMain.handle('cid:connectReceiver', async (event, report) => {
    if (!c.fromPlayer?.(event) || !make().loggedIn) return { ok: false, code: 'signed_out' };
    return wrap(async () => ({ ...(await make().exchangeConnect(report)), libraryId: make().info.deviceId }))(event);
  });
  ipcMain.handle('cid:connectHandoff', async (event, deviceId, incoming) => {
    if (!c.fromPlayer?.(event)) return { ok: false, error: 'Abra Conexões no Cobre Desktop.' };
    const own = make().info.deviceId;
    return wrap(() => incoming === true ? make().connectHandoff(deviceId, own) : make().connectHandoff(own, deviceId))(event);
  });
  let collectionId;
  function scopeOfCollection() {
    const info = make().info;
    if (!info.loggedIn || !info.deviceId) return null;
    if (!collectionId) {
      const libraryFile = path.join(app.getPath('userData'), 'collection-id.txt');
      try { collectionId = fs.readFileSync(libraryFile, 'utf8').trim(); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        collectionId = randomUUID();
        fs.writeFileSync(libraryFile, collectionId, { flag: 'wx', mode: 0o600 });
      }
      if (!/^[0-9a-f-]{36}$/.test(collectionId)) throw new Error('Identidade da coleção inválida.');
    }
    return { key: JSON.stringify([info.server, info.email, collectionId]), hostId: info.deviceId };
  }
  ipcMain.handle('cid:collection-scope', (event) => c.fromPlayer?.(event) ? scopeOfCollection() : null);
  ipcMain.handle('cid:collection', async (event, key, body) => {
    if (!c.fromPlayer?.(event)) return { ok: false, code: 'forbidden' };
    const current = scopeOfCollection();
    if (!current || current.key !== key) return { ok: false, code: 'signed_out' };
    return wrap(() => make().exchangeCollection({ ...body, hostId: current.hostId, libraryId: collectionId }))(event);
  });
  ipcMain.handle('cid:hostRequests', wrap(() => make().hostAccessRequests()));
  ipcMain.handle('cid:hostApprove', wrap((requestId) => make().approveHostAccess(requestId)));
  ipcMain.handle('cid:hostDeny', wrap((requestId) => make().denyHostAccess(requestId)));
  ipcMain.handle('cid:remove', wrap((id) => make().removeDevice(id)));
  ipcMain.handle('cid:authorizeDevice', wrap((code) => make().authorizeDevice(code)));
  ipcMain.handle('cid:close', wrap(async () => { if (win && !win.isDestroyed()) win.close(); }));
  ipcMain.handle('cid:never', wrap(async () => { const m = make(); m.s.neverAsk = true; m._save(); if (win && !win.isDestroyed()) win.close(); }));

  app.whenReady().then(() => {
    if (make().loggedIn) return startBeat();
    // Ainda sem conta: pede o login uma vez ao abrir (a menos que o usuário tenha dito "não perguntar mais").
    if (!make().s.neverAsk) promptTimer = setTimeout(open, c.promptDelay ?? 1200);
  });
  app.on('before-quit', () => { phone.clear(); stopBeat(); if (promptTimer) clearTimeout(promptTimer); });
  return {
    validateHostGrant: (grantToken) => make().validateHostGrant(grantToken),
    hostGrantContext: metadataScope,
    readPhoneMedia: (request, url) => phone.fetch(request, url),
    readMetadataArtwork: (edition, hash) => make().exchangeLibraryEdits({ hostId: make().info.deviceId, action: 'artwork', edition, hash }),
  };
}

function open() {
  if (!ctx) return;
  if (win && !win.isDestroyed()) { win.show(); win.focus(); return; }
  win = new ctx.BrowserWindow({
    width: 440, height: 660, minWidth: 380, minHeight: 520, autoHideMenuBar: true, title: 'Conta Cobre',
    backgroundColor: '#121110', icon: path.join(__dirname, 'icon.ico'), center: true,
    webPreferences: { preload: path.join(__dirname, 'account-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
  });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => { try { const target = new URL(url); if (target.protocol !== 'cobre:' || target.hostname !== 'app' || target.pathname !== '/account.html') event.preventDefault(); } catch { event.preventDefault(); } });
  win.webContents.on('will-redirect', (event, url) => { try { const target = new URL(url); if (target.protocol !== 'cobre:' || target.hostname !== 'app' || target.pathname !== '/account.html') event.preventDefault(); } catch { event.preventDefault(); } });
  win.loadURL('cobre://app/account.html');
  win.on('closed', () => { win = null; });
}

module.exports = { init, open, createRememberedLogin };
