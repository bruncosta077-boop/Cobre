'use strict';

const https = require('node:https');
const { isIPv4 } = require('node:net');
const { X509Certificate, randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const tls = require('node:tls');

// Cliente do Cobre ID (Node puro, sem Electron) — testável isoladamente.
// A persistência é injetada: store = { load(): obj|null, save(obj) }.
class CobreIdError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

class CobreIdClient {
  constructor({ store, deviceType = 'desktop', deviceName = 'Computador', fetchImpl = globalThis.fetch }) {
    this.store = store; this.deviceType = deviceType; this.deviceName = deviceName; this.fetch = fetchImpl;
    this.s = store.load() || {};           // { server, email, deviceId, refresh }
    this.access = null; this.accessExp = 0; // só em memória
    this._refreshing = null;
  }
  get loggedIn() { return !!this.s.refresh; }
  get info() { return { loggedIn: this.loggedIn, email: this.s.email || '', server: this.s.server || '', deviceId: this.s.deviceId || '' }; }
  _save() { this.store.save(this.s); }

  _normalizeServer(raw) {
    const value = String(raw || '').trim().replace(/\/+$/, '');
    let url;
    try { url = new URL(value); } catch { throw new CobreIdError(0, 'bad_server', 'Informe um endereço válido do Cobre Server.'); }
    const host = url.hostname.toLowerCase();
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) {
      throw new CobreIdError(0, 'bad_server', 'Use somente o endereço base do Cobre Server.');
    }
    if (url.protocol === 'http:' && !isPrivateOrTailnetHost(host)) {
      throw new CobreIdError(0, 'insecure_server', 'Por segurança, HTTP só é aceito na rede local ou VPN Tailscale. Use HTTPS em servidor público.');
    }
    return value;
  }

  async _raw(method, path, body, token, server = this.s.server) {
    if (!server) throw new CobreIdError(0, 'no_server', 'Informe o endereço do servidor.');
    let r;
    try {
      r = await this.fetch(server + path, {
        method, redirect: 'error', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
      });
    } catch { throw new CobreIdError(0, 'network', 'Sem conexão com o servidor do Cobre.'); }
    let j = {}; try { j = await r.json(); } catch {}
    if (!r.ok) throw new CobreIdError(r.status, j.error || 'http_' + r.status, j.message || 'Erro ' + r.status);
    return j;
  }

  _adopt(j) {
    this.access = j.accessToken; this.accessExp = Date.now() + (j.expiresIn - 15) * 1000;
    this.s.refresh = j.refreshToken; this.s.deviceId = j.device.id; if (j.user?.email) this.s.email = j.user.email;
    this._save(); // refresh rotativo: precisa ser gravado ANTES de qualquer outro uso
  }

  async signIn({ server, email, password, create }) {
    const target = this._normalizeServer(server || this.s.server);
    const sameAccount = target === this.s.server && String(email || '').trim().toLowerCase() === (this.s.email || '').toLowerCase();
    const j = await this._raw('POST', create ? '/v1/register' : '/v1/login', {
      email, password, device: { id: sameAccount ? this.s.deviceId || undefined : undefined, name: this.deviceName, type: this.deviceType },
    }, undefined, target);
    this.s.server = target;
    this._adopt(j);
    return this.info;
  }

  async _ensureAccess() {
    if (this.access && Date.now() < this.accessExp) return this.access;
    if (!this.s.refresh) throw new CobreIdError(401, 'signed_out', 'Entre na sua conta Cobre.');
    if (!this._refreshing) {
      this._refreshing = (async () => {
        try { this._adopt(await this._raw('POST', '/v1/refresh', { refreshToken: this.s.refresh })); }
        catch (e) {
          if (e.status === 401) { this._clearSession(); }  // sessão morreu de verdade
          throw e;                                          // erro de rede NÃO desloga
        } finally { this._refreshing = null; }
      })();
    }
    await this._refreshing;
    return this.access;
  }
  _clearSession() { this.access = null; delete this.s.refresh; this._save(); }

  async _auth(method, path, body) {
    const token = await this._ensureAccess();
    try { return await this._raw(method, path, body, token); }
    catch (e) {
      if (e.status === 401 && e.code === 'unauthorized' && this.s.refresh) {
        if (this.access === token) this.access = null;
        return this._raw(method, path, body, await this._ensureAccess());
      }
      if (e.code === 'device_revoked') this._clearSession();
      throw e;
    }
  }

  exchangeConnect(body) {
    return this._auth('POST', '/v1/connect/receiver', body);
  }
  exchangeLibraryEdits(body) {
    return this._auth('POST', '/v1/library-edits', body);
  }

  exchangeCollection(body) {
    return this._auth('POST', '/v1/collection', body);
  }
  connectHandoff(from, to) {
    return this._auth('POST', '/v1/connect/handoff', { from, to });
  }

  devices() { return this._auth('GET', '/v1/devices').then((j) => j.devices); }
  connectCommand(deviceId, action) {
    if (typeof deviceId !== 'string' || !/^[a-f0-9-]{36}$/.test(deviceId) ||
        !['play', 'pause', 'previous', 'next'].includes(action)) {
      throw new CobreIdError(400, 'bad_command', 'Comando ou aparelho inválido.');
    }
    return this._auth('POST', '/v1/connect/command', { deviceId, action });
  }
  removeDevice(id) { return this._auth('DELETE', '/v1/devices/' + id); }
  authorizeDevice(userCode) { return this._auth('POST', '/v1/device/authorize', { userCode, approve: true }); }
  presence(meta = {}) { return this._auth('POST', '/v1/presence', { meta }); }
  hostAccessRequests() {
    if (!this.s.deviceId) throw new CobreIdError(401, 'signed_out', 'Entre na sua conta Cobre.');
    return this._auth('GET', `/v1/hosts/${encodeURIComponent(this.s.deviceId)}/access-requests`).then((j) => j.requests || []);
  }
  approveHostAccess(requestId) {
    if (!this.s.deviceId || !/^[0-9a-f-]{36}$/i.test(String(requestId || ''))) throw new CobreIdError(400, 'bad_request', 'Solicitação inválida.');
    return this._auth('POST', `/v1/hosts/${encodeURIComponent(this.s.deviceId)}/access-requests/${encodeURIComponent(requestId)}/approve`, {});
  }
  denyHostAccess(requestId) {
    if (!this.s.deviceId || !/^[0-9a-f-]{36}$/i.test(String(requestId || ''))) throw new CobreIdError(400, 'bad_request', 'Solicitação inválida.');
    return this._auth('POST', `/v1/hosts/${encodeURIComponent(this.s.deviceId)}/access-requests/${encodeURIComponent(requestId)}/deny`, {});
  }
  validateHostGrant(grantToken) {
    if (typeof grantToken !== 'string' || grantToken.length > 4096) throw new CobreIdError(401, 'invalid_host_grant', 'Permissão do aparelho inválida.');
    return this._auth('POST', '/v1/hosts/access-grants/validate', { grantToken });
  }
  async signOut() {
    try { await this._auth('POST', '/v1/logout', {}); } catch {}
    this.access = null; delete this.s.refresh; delete this.s.deviceId; this._save();
  }
}

function isPrivateOrTailnetHost(host) {
  if (host === 'localhost' || host === '::1') return true;
  if (host.endsWith('.ts.net') && host.split('.').length >= 4) return true;
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts;
  return a === 10 || a === 127 || (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

// Biblioteca autorizada pelo Cobre ID, com mídia direta do celular.
const idPattern = /^[0-9a-f-]{36}$/;
const trackPattern = /^[0-9a-f]{64}$/;
const route = /^\/phone-media\/([0-9a-f-]{36})\/([0-9a-f]{64})\/(cover|stream)$/;

function credentialOf(data) {
  const address = new URL(data.origin);
  const [a, b] = address.hostname.split('.').map(Number);
  if (address.protocol !== 'https:' || address.origin !== data.origin || !address.port ||
      !isIPv4(address.hostname) || !(a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) ||
      !trackPattern.test(data.token) || !idPattern.test(data.instance) || !/^[A-Za-z0-9+/=]{200,4096}$/.test(data.cert)) {
    throw new Error('O Cobre Server retornou um compartilhamento inválido.');
  }
  const cert = new X509Certificate(Buffer.from(data.cert, 'base64'));
  return { ...data, cert };
}

function requestPhone(credential, path, method, range, signal) {
  return new Promise((resolve, reject) => {
    const agent = new https.Agent();
    agent.createConnection = (options, ready) => {
      // The Cobre ID grant pins the exact peer certificate. Do not hand the socket to
      // HTTP until TLS proves possession of that certificate's private key.
      const socket = tls.connect({
        host: options.host, port: options.port, minVersion: 'TLSv1.2',
        rejectUnauthorized: false,
      });
      const timeout = setTimeout(() => socket.destroy(new Error('O celular demorou para negociar HTTPS.')), 8_000);
      const abort = () => socket.destroy(signal.reason);
      const cleanup = () => { clearTimeout(timeout); signal.removeEventListener('abort', abort); };
      const onError = (error) => { cleanup(); ready(error); };
      socket.once('error', onError);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      socket.once('secureConnect', () => {
        const raw = socket.getPeerCertificate().raw;
        if (!raw?.equals(credential.cert.raw)) {
          socket.destroy(new Error('O certificado do celular mudou.'));
          return;
        }
        cleanup();
        socket.removeListener('error', onError);
        ready(null, socket);
      });
    };
    const request = https.request(credential.origin + path, {
      method, signal, agent,
      headers: { Authorization: 'Bearer ' + credential.token, ...(range ? { Range: range } : {}) },
    }, resolve);
    request.setTimeout(8_000, () => request.destroy(new Error('O celular demorou para responder. Confira o Wi-Fi.')));
    request.on('error', reject);
    request.end();
  });
}

async function catalogPage(response) {
  if (response.statusCode !== 200) {
    response.destroy();
    throw new Error('O celular não liberou a biblioteca. Confira o compartilhamento em Conexões.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response) {
    bytes += chunk.length;
    if (bytes > 2 * 1024 * 1024) throw new Error('O celular enviou uma página de biblioteca grande demais.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const textField = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
const numberField = value => Number.isFinite(value) && value >= 0 ? value : 0;

class PhoneLibrary {
  constructor(grant) {
    this.grant = grant;
    this.clear();
  }

  clear() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.source = null;
  }

  async open(id) {
    if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('Celular inválido.');
    const controller = this.controller;
    const credential = credentialOf(await this.grant(id));
    const key = randomUUID();
    const ids = new Set();
    const tracks = [];
    let offset = 0;
    do {
      const response = await requestPhone(credential, `/v1/library?offset=${offset}`, 'GET', null, controller.signal);
      const page = await catalogPage(response);
      if (!Array.isArray(page.tracks) || page.tracks.length > 250 ||
          (page.next !== null && (page.next !== offset + page.tracks.length || page.next <= offset || page.next > 100000))) {
        throw new Error('O formato da biblioteca do celular não é compatível.');
      }
      for (const track of page.tracks) {
        if (!trackPattern.test(track?.id) || !trackPattern.test(track?.albumId) || ids.has(track.id)) continue;
        ids.add(track.id);
        const base = `cobre://app/phone-media/${key}/${track.id}`;
        tracks.push({
          phoneTrack: true, path: `phone:${id}:${track.id}`, url: base + '/stream', coverUrl: base + '/cover',
          albumEditionId: track.albumId, title: textField(track.title, 512) || 'Sem título',
          artist: textField(track.artist, 256), album: textField(track.album, 512), albumArtist: textField(track.albumArtist, 256),
          no: numberField(track.no), disc: numberField(track.disc), year: numberField(track.year), dur: numberField(track.dur),
          fmt: textField(track.fmt, 10) || 'Áudio', spec: '', genre: '', coverRevision: credential.instance,
        });
      }
      offset = page.next;
    } while (offset !== null);
    controller.signal.throwIfAborted();
    this.clear();
    this.source = { id, key, credential, ids };
    return tracks;
  }

  mediaTarget(url) {
    const match = route.exec(url.pathname);
    const source = this.source;
    if (url.protocol !== 'cobre:' || url.hostname !== 'app' || !match || url.search ||
        !source || source.key !== match[1] || !source.ids.has(match[2])) return null;
    return { source, path: `/v1/tracks/${match[2]}/${match[3]}`, asset: match[3] };
  }

  async refresh(source) {
    source.refresh ??= this.grant(source.id).then(credentialOf).finally(() => { source.refresh = null; });
    const renewed = await source.refresh;
    if (this.source !== source || renewed.instance !== source.credential.instance ||
        !renewed.cert.raw.equals(source.credential.cert.raw)) return null;
    source.credential = renewed;
    return renewed;
  }

  async probe(raw) {
    const target = typeof raw === 'string' && URL.canParse(raw) ? this.mediaTarget(new URL(raw)) : null;
    if (!target || target.asset !== 'stream') return 'closed';
    const { source, path } = target;
    const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(5500)]);
    try {
      const renewed = await this.refresh(source);
      if (!renewed || signal.aborted) return 'closed';
      const response = await requestPhone(renewed, path, 'HEAD', null, signal);
      response.resume();
      if (response.statusCode === 200 && /^audio\/[a-z0-9.+-]+$/i.test(response.headers['content-type'] || '')) return 'ready';
      if ([404, 415].includes(response.statusCode)) return 'closed';
      return 'waiting';
    } catch (error) {
      if (this.source !== source || ['device_revoked', 'signed_out'].includes(error.code)) return 'closed';
      return 'waiting';
    }
  }

  async fetch(request, url) {
    const target = this.mediaTarget(url);
    const notFound = () => new Response(null, { status: 404 });
    if (!target) return notFound();
    const { source, path, asset } = target;
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
    const signal = AbortSignal.any([request.signal, this.controller.signal]);
    const range = asset === 'stream' ? request.headers.get('range') : null;
    let upstream;
    try {
      upstream = await requestPhone(source.credential, path, request.method, range, signal);
      if (upstream.statusCode === 401) {
        upstream.destroy();
        const renewed = await this.refresh(source);
        if (!renewed) return notFound();
        upstream = await requestPhone(renewed, path, request.method, range, signal);
      }
      const status = upstream.statusCode;
      const type = upstream.headers['content-type'] || '';
      const validType = asset === 'cover' ? type === 'image/jpeg' : /^audio\/[a-zA-Z0-9.+-]+$/.test(type);
      if ((status === 200 || status === 206) && validType) {
        const headers = new Headers({ 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        for (const name of ['content-length', 'content-range', 'accept-ranges']) {
          if (typeof upstream.headers[name] === 'string') headers.set(name, upstream.headers[name]);
        }
        return new Response(request.method === 'HEAD' ? null : Readable.toWeb(upstream), { status, headers });
      }
      const contentRange = upstream.headers['content-range'];
      upstream.destroy();
      if (status === 416 && /^bytes \*\/\d+$/.test(contentRange)) {
        return new Response(null, { status, headers: { 'Content-Range': contentRange } });
      }
      return notFound();
    } catch {
      upstream?.destroy();
      return new Response(null, { status: 503 });
    }
  }
}

module.exports = { CobreIdClient, CobreIdError, PhoneLibrary };
