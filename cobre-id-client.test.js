'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CobreIdClient } = require('./cobre-id-client');

test('Cobre ID Desktop aceita HTTP via Tailscale e recusa HTTP público', async () => {
  const make = () => new CobreIdClient({
    store: { load: () => null, save: () => {} },
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ accessToken: 'a', refreshToken: 'r', expiresIn: 300, device: { id: '123e4567-e89b-42d3-a456-426614174000' } }) }),
  });
  await make().signIn({ server: 'http://100.90.80.70:8080', email: 'a@b.co', password: 'senha-forte-1' });
  await make().signIn({ server: 'https://accounts.example.com', email: 'a@b.co', password: 'senha-forte-1' });
  await assert.rejects(make().signIn({ server: 'http://accounts.example.com', email: 'a@b.co', password: 'senha-forte-1' }), { code: 'insecure_server' });
});

test('Cobre ID Desktop lista, aprova e recusa pedidos vinculados ao próprio host', async () => {
  const calls = [];
  let state = null;
  const client = new CobreIdClient({
    store: { load: () => state, save: (value) => { state = structuredClone(value); } },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const result = url.endsWith('/v1/login')
        ? { accessToken: 'desktop-access-token', refreshToken: 'desktop-refresh-token', expiresIn: 300, device: { id: '123e4567-e89b-42d3-a456-426614174000' }, user: { email: 'desktop@cobre.test' } }
        : url.endsWith('/access-requests') ? { requests: [{ requestId: '123e4567-e89b-42d3-a456-426614174001', clientName: 'Celular' }] }
          : { status: 'approved' };
      return { ok: true, status: 200, json: async () => result };
    },
  });
  await client.signIn({ server: 'http://127.0.0.1:8080', email: 'desktop@cobre.test', password: 'senha-forte-1' });
  const requests = await client.hostAccessRequests();
  assert.equal(requests[0].clientName, 'Celular');
  await client.approveHostAccess(requests[0].requestId);
  await client.denyHostAccess(requests[0].requestId);
  assert.equal(calls[1].url, 'http://127.0.0.1:8080/v1/hosts/123e4567-e89b-42d3-a456-426614174000/access-requests');
  assert.equal(calls[2].url.endsWith('/123e4567-e89b-42d3-a456-426614174001/approve'), true);
  assert.equal(calls[3].url.endsWith('/123e4567-e89b-42d3-a456-426614174001/deny'), true);
  assert.equal(calls[2].options.headers.Authorization, 'Bearer desktop-access-token');
});

test('Desktop inicia a Conta Cobre e registra os pontos de entrada para parear aparelhos', async () => {
  const handlers = new Map();
  const ipcMain = {
    handle(name, handler) {
      assert.equal(handlers.has(name), false, name);
      handlers.set(name, handler);
    },
    on() {},
  };
  // A janela e os temporizadores só iniciam depois que o Electron termina de abrir.
  const app = { whenReady: () => new Promise(() => {}), on() {} };
  const { init } = require('./cobre-id-main');
  const identity = init({ app, ipcMain });
  assert.equal(typeof identity.validateHostGrant, 'function');
  for (const name of ['status', 'login', 'devices', 'hostRequests', 'hostApprove', 'hostDeny', 'authorizeDevice']) {
    assert.equal(typeof handlers.get('cid:' + name), 'function', name);
  }
  assert.equal((await handlers.get('cid:status')(null)).data.loggedIn, false);
  assert.deepEqual(await handlers.get('cid:saved-password')(null, 'http://127.0.0.1:8080', 'listener@cobre.test'),
    { ok: false, code: 'forbidden', error: 'Abra a janela Conta Cobre para acessar a senha salva.' });
});

test('saved passwords require OS encryption and are scoped to the authenticated account and origin', (t) => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
  const { createRememberedLogin } = require('./cobre-id-main');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cobre-login-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = () => path.join(dir, 'credential.enc');
  let encryptedValue, enabled = true;
  const protectedBytes = Buffer.from('fixture-protected-by-os');
  const safeStorage = {
    isEncryptionAvailable: () => enabled,
    encryptString: (value) => { encryptedValue = value; return protectedBytes; },
    decryptString: (value) => { assert.deepEqual(value, protectedBytes); return encryptedValue; },
  };
  const login = createRememberedLogin({ file, safeStorage });
  const origin = 'http://127.0.0.1:8080';
  assert.equal(login.summary(), null);
  assert.equal(login.save(origin, 'Example@cobre.test', 'fixture-password'), true);
  assert.deepEqual(fs.readFileSync(file()), protectedBytes);
  assert.deepEqual(login.summary(), { origin, email: 'example@cobre.test' });
  assert.equal(login.password(origin, 'example@cobre.test'), 'fixture-password');
  assert.equal(login.password(origin, 'guest@cobre.test'), null);
  assert.equal(login.password('http://127.0.0.1:9999', 'example@cobre.test'), null);
  assert.equal(login.password(origin + '/anything', 'example@cobre.test'), null);
  enabled = false;
  assert.equal(login.password(origin, 'example@cobre.test'), null);
  assert.equal(login.save(origin, 'example@cobre.test', 'replacement'), false);
  enabled = true;
  login.forget();
  assert.equal(login.summary(), null);
});

test('late unauthorized responses reuse an access token already refreshed by another request', async () => {
  let refreshes = 0;
  let releaseSecond;
  const secondOldResponse = new Promise(resolve => { releaseSecond = resolve; });
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const unauthorized = () => reply(401, { error: 'unauthorized' });
  const client = new CobreIdClient({
    store: { load: () => ({ server: 'http://127.0.0.1:8080', refresh: 'old' }), save: () => {} },
    fetchImpl: async (url, options) => {
      if (url.endsWith('/refresh')) {
        refreshes++;
        return reply(200, { accessToken: 'active', refreshToken: 'new', expiresIn: 300, device: { id: 'pc' } });
      }
      if (options.headers.Authorization === 'Bearer stale') {
        if (url.endsWith('/devices')) return unauthorized();
        await secondOldResponse;
        return unauthorized();
      }
      return reply(200, { devices: [] });
    },
  });
  client.access = 'stale';
  client.accessExp = Date.now() + 60000;
  const a = client.devices(), b = client.presence();
  await a;
  releaseSecond();
  await b;
  assert.equal(refreshes, 1);
});
