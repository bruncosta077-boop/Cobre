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
    registerProcessor: (name, value) => { if (name === 'cobre-exclusive-output') Processor = value; },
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
  processor.port.onmessage({ data: false });
  for (let i = 0; i < 16; i++) processor.process([[new Float32Array(128)]]);
  assert.equal(packets.length, 1);
  processor.port.onmessage({ data: true });
  for (let i = 0; i < 16; i++) processor.process([[new Float32Array(128)]]);
  assert.equal(packets.length, 2);
  assert.ok(new Float32Array(packets[1]).every(value => value === 0));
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

test('exclusive switches its engine only when the device accepts a different rate', async () => {
  const openings = [], contextRates = [];
  const createContext = rate => ({
    sampleRate: rate, sinkId: '', destination: {},
    async setSinkId(id) { this.sinkId = id; }, audioWorklet: { async addModule() {} },
  });
  const sandbox = {
    window: {}, localStorage: { exclusive: '1' }, ctx: createContext(44100), sharedSampleRate: 44100,
    document: { addEventListener() {} }, navigator: { mediaDevices: { addEventListener() {} } },
    $: selector => selector === '#wasapi-enabled' ? null : { selectedOptions: [] },
    signalRate: String, toast: assert.fail, decks: [], deckHooks: new Set(), vz: 'cover',
    master: { connect() {}, disconnect() {} },
    replaceAudioContext(rate) {
      if (sandbox.ctx.sampleRate !== rate) { contextRates.push(rate); sandbox.ctx = createContext(rate); }
    },
    AudioWorkletNode: class {
      constructor() { this.port = { close() {}, postMessage() {} }; }
      connect() {}
      disconnect() {}
    },
    api: { ipc: {
      on() {},
      async invoke(name, args) {
        if (name !== 'exclusive:start') return { ok: true, devices: [] };
        openings.push(args.rate);
        return args.rate === 12345 ? { ok: false, code: 'unsupported_rate' } :
          { ok: true, data: { rate: args.rate, bits: 24 } };
      },
    } },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('./exclusive-renderer'), 'utf8'), sandbox);
  const exclusive = sandbox.window.CobreExclusive;
  const active = () => true;
  await exclusive.prepare(44100, active);
  assert.equal(exclusive.needs(44100), false);
  await exclusive.prepare(96000, active);
  assert.equal(exclusive.needs(96000), false);
  await exclusive.prepare(12345, active);
  assert.equal(exclusive.output.rate, 96000);
  assert.equal(exclusive.usingFallback, true);
  assert.equal(exclusive.needs(12345), false);
  exclusive.showRate(96000);
  assert.equal(exclusive.usingFallback, false);
  await exclusive.prepare(48000, () => false);
  assert.deepEqual(contextRates, [96000]);
  assert.deepEqual(openings, [44100, 96000, 12345, 96000]);
});

