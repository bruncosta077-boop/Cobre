'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const fs = require('node:fs');

test('exclusive binary matches the packaged digest and targets Windows x64', () => {
  const payload = require('./exclusive-native');
  const bytes = zlib.gunzipSync(fs.readFileSync(require.resolve('./' + payload.file)));
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), payload.sha256);
  assert.equal(bytes.subarray(0, 2).toString(), 'MZ');
  const pe = bytes.readUInt32LE(0x3c);
  assert.equal(bytes.readUInt16LE(pe + 4), 0x8664);
});

test('exclusive PCM transport preserves stereo channel order in bounded packets', () => {
  let Processor;
  const packets = [];
  class Base {
    constructor() { this.port = { postMessage: bytes => packets.push(bytes) }; }
  }
  vm.runInNewContext(fs.readFileSync(require.resolve('./exclusive-worklet'), 'utf8'), {
    AudioWorkletProcessor: Base,
    registerProcessor: (_name, value) => { Processor = value; },
    Float32Array,
  });
  const processor = new Processor();
  for (let i = 0; i < 17; i++) {
    processor.process([[new Float32Array(128).fill(.25), new Float32Array(128).fill(-.5)]]);
  }
  assert.equal(packets.length, 1);
  const frames = new Float32Array(packets[0]);
  assert.equal(frames.length, 4096);
  for (let i = 0; i < frames.length; i += 2) {
    assert.equal(frames[i], .25);
    assert.equal(frames[i + 1], -.5);
  }
});

test('exclusive controls reject IPC from other windows or frames', async () => {
  const handlers = new Map();
  const owner = {};
  require('./exclusive-main')({
    app: { on() {} },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler), on() {} },
    getWin: () => ({ webContents: owner }),
  });
  for (const name of ['exclusive:list', 'exclusive:start', 'exclusive:stop']) {
    assert.equal((await handlers.get(name)({ sender: {}, senderFrame: { url: 'cobre://app/index.html' } })).ok, false);
    assert.equal((await handlers.get(name)({ sender: owner, senderFrame: { url: 'https://example.com' } })).ok, false);
  }
});

