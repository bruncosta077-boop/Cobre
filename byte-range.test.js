'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const parseByteRange = require('./byte-range');

test('full response when no range is requested, including empty files', () => {
  assert.deepEqual(parseByteRange(undefined, 10), { start: 0, end: 9, length: 10, partial: false });
  assert.deepEqual(parseByteRange(undefined, 0), { start: 0, end: -1, length: 0, partial: false });
});

test('parses bounded, open-ended and suffix byte ranges', () => {
  assert.deepEqual(parseByteRange('bytes=2-5', 10), { start: 2, end: 5, length: 4, partial: true });
  assert.deepEqual(parseByteRange('bytes=7-', 10), { start: 7, end: 9, length: 3, partial: true });
  assert.deepEqual(parseByteRange('bytes=-4', 10), { start: 6, end: 9, length: 4, partial: true });
  assert.deepEqual(parseByteRange('bytes=0-99', 10), { start: 0, end: 9, length: 10, partial: true });
});

test('rejects malformed, multiple and unsatisfiable byte ranges', () => {
  for (const header of ['bytes=-0', 'bytes=10-', 'bytes=7-2', 'bytes=0-1,4-5', 'items=0-1', 'bytes=-']) {
    assert.equal(parseByteRange(header, 10), null, header);
  }
  assert.equal(parseByteRange('bytes=0-0', 0), null);
  assert.equal(parseByteRange('bytes=0-1', Number.MAX_SAFE_INTEGER + 1), null);
});

test('HTTP resumes the same audio after a connection closes, even with simultaneous HEAD', async (t) => {
  const fs = require('node:fs/promises');
  const http = require('node:http');
  const os = require('node:os');
  const path = require('node:path');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cobre-range-'));
  const audio = Buffer.alloc(2 * 1024 * 1024);
  for (let i = 0; i < audio.length; i++) audio[i] = i % 251;
  const file = path.join(dir, 'fixture.wav');
  await fs.writeFile(file, audio);
  const server = http.createServer((req, res) => parseByteRange.sendAudioRange(
    req, res, req.url === '/audio' ? file : path.join(dir, 'absent.wav'), { 'Content-Type': 'audio/wav' }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const prefix = await new Promise((resolve, reject) => {
    http.get(origin + '/audio', res => {
      res.once('data', chunk => { res.destroy(); resolve(chunk); });
      res.once('error', reject);
    }).once('error', reject);
  });
  const headers = { Range: 'bytes=' + prefix.length + '-' };
  const [head, resumed] = await Promise.all([
    fetch(origin + '/audio', { method: 'HEAD', headers }), fetch(origin + '/audio', { headers }),
  ]);
  assert.equal(head.status, 206);
  assert.equal(head.headers.get('content-length'), String(audio.length - prefix.length));
  assert.equal(resumed.status, 206);
  assert.equal(resumed.headers.get('content-range'), 'bytes ' + prefix.length + '-' + (audio.length - 1) + '/' + audio.length);
  assert.deepEqual(Buffer.concat([prefix, Buffer.from(await resumed.arrayBuffer())]), audio);
  assert.equal((await fetch(origin + '/missing')).status, 404);
  assert.equal((await fetch(origin + '/audio', { headers: { Range: 'bytes=99999999-' } })).status, 416);
});
