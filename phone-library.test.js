'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { X509Certificate, randomUUID } = require('node:crypto');
const { rootCertificates } = require('node:tls');
const { PhoneLibrary } = require('./cobre-id-client');

test('renew a changed Wi-Fi address only for the same share and pinned certificate', async () => {
  const cert = new X509Certificate(rootCertificates[0]);
  const instance = randomUUID();
  const token = 'a'.repeat(64);
  let grant = { origin: 'https://192.168.1.8:43210', instance, token, cert: cert.raw.toString('base64') };
  let requests = 0;
  const library = new PhoneLibrary(async () => { requests++; return grant; });
  const source = { id: randomUUID(), credential: { origin: 'https://192.168.1.6:31416', instance, token, cert } };
  library.source = source;

  await Promise.all([library.refresh(source), library.refresh(source)]);
  assert.equal(requests, 1);
  assert.equal(source.credential.origin, 'https://192.168.1.8:43210');

  grant = { ...grant, instance: randomUUID(), origin: 'https://192.168.1.9:42100' };
  assert.equal(await library.refresh(source), null);
  grant = { ...grant, instance, cert: new X509Certificate(rootCertificates[1]).raw.toString('base64') };
  assert.equal(await library.refresh(source), null);
  assert.equal(source.credential.origin, 'https://192.168.1.8:43210');

  grant = { ...grant, cert: cert.raw.toString('base64') };
  const renewal = library.refresh(source);
  library.clear();
  assert.equal(await renewal, null);
});
