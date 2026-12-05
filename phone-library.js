'use strict';

const https = require('node:https');
const { isIPv4 } = require('node:net');
const { X509Certificate, randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const tls = require('node:tls');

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

module.exports = { PhoneLibrary };
