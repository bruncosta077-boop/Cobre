const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { loudnessTags, createLoudnessStore, createScrobbleQueue, scrobbleResult, createFolderWatch } = require('./track-ids');
const { copyGroups, integratedLoudness, levelGain } = require('./desktop-library-api');

function meter(sampleRate, channels) {
  let Meter; const energies = []; let peak = 0;
  class AudioWorkletProcessor { constructor() { this.port = { postMessage: (data) => { energies.push(...data.energies); peak = data.peak; } }; } }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'exclusive-worklet.js'), 'utf8'),
    { sampleRate, AudioWorkletProcessor, Float64Array, Float32Array, registerProcessor: (name, type) => { if (name === 'cobre-loudness') Meter = type; } });
  const node = new Meter();
  for (let i = 0; i + 128 <= channels[0].length; i += 128) node.process([channels.map((data) => data.subarray(i, i + 128))]);
  return { lufs: integratedLoudness(energies), peak, seconds: energies.length / 10 };
}
const tone = (rate, seconds, level, hertz = 997) => Float32Array.from({ length: rate * seconds }, (_, i) => level * Math.sin(2 * Math.PI * hertz * i / rate));

test('medição segue a referência da BS.1770 em várias taxas', () => {
  for (const rate of [44100, 48000, 96000, 192000]) {
    const full = tone(rate, 6, 10 ** (-23 / 20)); // EBU 3341: senoide estéreo de -23 dBFS mede -23 LUFS
    const { lufs, peak } = meter(rate, [full, full]);
    assert.ok(Math.abs(lufs + 23) < 0.1, `${rate}: ${lufs}`);
    assert.ok(Math.abs(peak - 10 ** (-23 / 20)) < 0.001);
  }
});
test('silêncio e trechos muito baixos não puxam a média', () => {
  const loud = tone(48000, 6, 0.1), quiet = tone(48000, 12, 0.0001), all = new Float32Array(loud.length + quiet.length + 48000 * 5);
  all.set(loud); all.set(quiet, loud.length);
  assert.ok(Math.abs(meter(48000, [all, all]).lufs - meter(48000, [loud, loud]).lufs) < 0.3);
  assert.equal(integratedLoudness([]), null);
  assert.equal(meter(48000, [new Float32Array(96000), new Float32Array(96000)]).lufs, null);
});
test('ganho respeita o modo e nunca passa do pico', () => {
  const info = { track: -8, trackPeak: 1, album: -6, albumPeak: 1 };
  assert.equal(levelGain(info, 'off'), 1);
  assert.equal(levelGain(null, 'track'), 1);
  assert.ok(Math.abs(levelGain(info, 'track') - 10 ** (-8 / 20)) < 1e-9);
  assert.ok(Math.abs(levelGain(info, 'album') - 10 ** (-6 / 20)) < 1e-9);
  assert.ok(Math.abs(levelGain({ track: -8, album: null }, 'album') - 10 ** (-8 / 20)) < 1e-9);
  assert.equal(levelGain({ track: 6, trackPeak: 0.8 }, 'track'), 1.25);
  assert.equal(levelGain({ track: 6, trackPeak: null }, 'track'), 1);
  assert.ok(Math.abs(levelGain({ guess: -6 }, 'track') - 10 ** (-6 / 20)) < 1e-9);
});
test('lê as marcas de volume de cada formato', () => {
  assert.deepEqual(loudnessTags({ vorbis: [{ id: 'REPLAYGAIN_TRACK_GAIN', value: '-8.24 dB' }, { id: 'REPLAYGAIN_TRACK_PEAK', value: '0.988' }] }), { track: -8.24, trackPeak: 0.988, album: null, albumPeak: null });
  assert.equal(loudnessTags({ 'ID3v2.3': [{ id: 'TXXX:replaygain_album_gain', value: '+1,5 dB' }] }).album, 1.5);
  assert.equal(loudnessTags({ iTunes: [{ id: '----:com.apple.iTunes:replaygain_track_gain', value: '-6.5' }] }).track, -6.5);
  assert.equal(loudnessTags({ vorbis: [{ id: 'R128_TRACK_GAIN', value: '-2560' }] }).track, -5);
  assert.equal(loudnessTags({ vorbis: [{ id: 'REPLAYGAIN_TRACK_GAIN', value: 'lixo' }] }), null);
  assert.equal(loudnessTags(undefined), null);
});
test('medição vale só para o mesmo arquivo e a mais completa vence', () => {
  let saved = {};
  const store = createLoudnessStore({ load: () => saved, save: (rows) => { saved = rows; }, dirname: path.posix.dirname });
  const stat = { mtimeMs: 10, size: 5 };
  assert.equal(store.guess('/a/1.mp3'), -6);
  assert.ok(store.set('/a/1.mp3', stat, { gain: -9, peak: 1, heard: 0.6 }));
  assert.ok(store.set('/a/1.mp3', stat, { gain: -10, peak: 1, heard: 1 }));
  assert.equal(store.set('/a/1.mp3', stat, { gain: -2, peak: 1, heard: 0.6 }), false);
  assert.equal(store.get('/a/1.mp3', stat).track, -10);
  assert.equal(store.get('/a/1.mp3', { mtimeMs: 11.5, size: 5 }), null);
  assert.equal(store.guess('/a/2.mp3'), -10);
  assert.equal(store.set('/a/3.mp3', stat, { gain: NaN, peak: 1, heard: 1 }), false);
  assert.equal(createLoudnessStore({ load: () => [], save() {}, dirname: path.dirname }).get('/x', stat), null);
});

function queue(send, start = 2_000_000_000_000) {
  const state = { rows: [], now: start };
  return { state, q: createScrobbleQueue({ load: () => state.rows, save: (rows) => { state.rows = rows; }, send, now: () => state.now }) };
}
const play = (n) => ({ artist: 'A', track: 'T' + n, album: '', ts: 1_999_999_000 + n });
test('Last.fm: sem internet guarda, e depois envia uma vez só', async () => {
  let online = false; const sent = [];
  const { state, q } = queue(async (rows) => { if (!online) return 'retry'; sent.push(...rows); return 'ok'; });
  for (let i = 0; i < 120; i++) q.add('eu', play(i));
  assert.equal(await q.flush('eu'), 'retry'); assert.equal(q.pending('eu'), 120);
  online = true;
  const [a, b] = [q.flush('eu'), q.flush('eu')]; await Promise.all([a, b]);
  assert.equal(sent.length, 120); assert.equal(new Set(sent.map((row) => row.track)).size, 120); assert.equal(state.rows.length, 0);
});
test('Last.fm: audição feita durante o envio não se perde', async () => {
  let q; const box = queue(async (rows) => { if (rows[0].track === 'T1') q.add('eu', play(2)); return 'ok'; }); q = box.q;
  q.add('eu', play(1)); await q.flush('eu');
  assert.equal(q.pending('eu'), 0); // a segunda também foi enviada na sequência
});
test('Last.fm: recusada não prende as outras; conta e prazo respeitados', async () => {
  const sent = [];
  const { state, q } = queue(async (rows) => { if (rows.some((row) => row.track === 'T2')) return 'refused'; sent.push(...rows); return 'ok'; });
  for (let i = 1; i <= 3; i++) q.add('eu', play(i));
  q.add('outra', play(9));
  await q.flush('eu');
  assert.deepEqual(sent.map((row) => row.track), ['T1', 'T3']);
  assert.deepEqual([q.pending('eu'), q.pending('outra')], [0, 1]);
  state.now += 15 * 86_400_000;
  assert.equal(q.pending('outra'), 0);
  assert.equal(q.add('eu', { artist: '', track: 'x', ts: 1 }), false);
});
test('Last.fm: respostas', () => {
  assert.equal(scrobbleResult({ scrobbles: {} }), 'ok');
  assert.deepEqual([11, 16, 29, 9, 6].map((error) => scrobbleResult({ error })), ['retry', 'retry', 'retry', 'session', 'refused']);
  assert.equal(scrobbleResult(null), 'retry');
});

test('pasta: avisa uma vez depois da cópia e ignora o que não é música', async () => {
  const seen = []; let emit, closed = 0;
  const watch = createFolderWatch({ watch: (_dir, _options, listener) => { emit = listener; return { on() {}, close() { closed++; } }; },
    isAudio: (extension) => extension === '.mp3', notify: (dir) => seen.push(dir), quietMs: 30, limitMs: 200 });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  watch.follow('/m'); watch.follow('/m');
  emit('change', 'capa.jpg'); emit('change', 'a.lrc'); await wait(60); assert.equal(seen.length, 0);
  for (let i = 0; i < 5; i++) { emit('rename', `d/${i}.mp3`); await wait(8); }
  await wait(70); assert.deepEqual(seen, ['/m']);
  emit('rename', 'Álbum novo'); await wait(60); assert.equal(seen.length, 2);
  emit('change', 'b.mp3'); watch.enable(false); await wait(60); assert.equal(seen.length, 2); assert.equal(closed, 1); assert.equal(watch.active, false);
  watch.enable(true); assert.equal(watch.active, true); watch.follow('/n'); assert.equal(closed, 2); watch.stop();
});
test('pasta: sistema sem suporte não derruba o aplicativo', () => {
  const watch = createFolderWatch({ watch: () => { throw new Error('sem suporte'); }, isAudio: () => true, notify() {} });
  watch.follow('/x'); assert.equal(watch.active, false);
});
test('pasta: detecta um arquivo de verdade', { timeout: 8000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cobre-pasta-'));
  const watch = createFolderWatch({ watch: fs.watch, isAudio: (extension) => extension === '.mp3', notify: () => done(), quietMs: 100 });
  let done; const changed = new Promise((resolve) => { done = resolve; });
  watch.follow(dir);
  await new Promise((resolve) => setTimeout(resolve, 300));
  fs.writeFileSync(path.join(dir, 'nova.mp3'), 'x');
  await changed; watch.stop(); fs.rmSync(dir, { recursive: true, force: true });
});

test('repetidas: mesmo disco e duração, com o melhor arquivo primeiro', () => {
  const song = (path, more = {}) => ({ path, title: 'Ação', artist: 'Banda', album: 'Disco', no: 1, disc: 0, dur: 200, spec: '320 kbps', ...more });
  const groups = copyGroups([song('a.mp3'), song('b.flac', { title: 'ACAO', hi: true, bits: 16, sr: 44100, spec: '16 bit · 44.1 kHz', dur: 201 }),
    song('c.mp3', { album: 'Coletânea' }), song('d.mp3', { dur: 260 }), song('e.mp3', { spec: '128 kbps' }), song('f.mp3', { phoneTrack: true }),
    song('g.mp3', { title: '' }), song('h.mp3', { title: 'Ação (ao vivo)' }), song('i.mp3', { disc: 2 })]);
  assert.deepEqual(groups.map((group) => group.map((track) => track.path)), [['b.flac', 'a.mp3', 'e.mp3']]);
});
