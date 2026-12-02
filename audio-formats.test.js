const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { compatibleFile } = require('cobre-audio');

for (const codec of ['alac','aac']) {
  test('decodes M4A containing ' + codec + ' and reuses the complete track', {skip:process.platform !== 'win32'}, async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(),'cobre-formats-'));
    t.after(() => fs.rm(dir,{recursive:true,force:true}));
    const source = path.join(__dirname,'test','fixtures',codec+'.m4a');
    const [a,b] = await Promise.all([compatibleFile(source,dir),compatibleFile(source,dir)]);
    assert.equal(a,b);
    const { parseFile } = await import('music-metadata');
    const result = (await parseFile(a)).format;
    assert.equal(result.codec, 'FLAC');
    assert.equal(result.sampleRate,44100);
    assert.equal(result.numberOfChannels,2);
    assert.ok(Math.abs(result.duration-2.5)<0.05);
    assert.equal(await compatibleFile(source,dir),a);
  });
}

test('a canceled listener does not interrupt another consumer of the same conversion', { skip: process.platform !== 'win32' }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cobre-cancel-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const source = path.join(__dirname, 'test', 'fixtures', 'alac.m4a');
  const controller = new AbortController();
  const pending = compatibleFile(source, dir, controller.signal, 'ALAC', seconds => {
    if (seconds !== null) controller.abort();
  });
  const progress = [];
  const other = compatibleFile(source, dir, undefined, 'ALAC', seconds => progress.push(seconds));
  await assert.rejects(pending, { name: 'AbortError' });
  const output = await other;
  assert.ok(progress.some(seconds => seconds > 0));
  assert.ok((await fs.stat(output)).size > 0);
  assert.ok((await fs.readdir(dir)).every(name => !name.endsWith('.part')));
});

test('retries after canceling the only caller during conversion', { skip: process.platform !== 'win32' }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cobre-retry-conversion-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const source = path.join(__dirname, 'test', 'fixtures', 'alac.m4a');
  const controller = new AbortController();
  const pending = compatibleFile(source, dir, controller.signal, 'ALAC', () => controller.abort());
  await assert.rejects(pending, { name: 'AbortError' });
  const output = await compatibleFile(source, dir);
  assert.ok((await fs.stat(output)).size > 0);
  assert.ok((await fs.readdir(dir)).every(name => !name.endsWith('.part')));
});

test('converts DSD512 to seekable 24-bit PCM in a supported FLAC rate', { skip: process.platform !== 'win32' }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cobre-dsd-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const rate = 22_579_200;
  const blockSize = 4096;
  const samplesPerChannel = blockSize * 8 * 50;
  const data = Buffer.alloc(samplesPerChannel / 8 * 2, 0x69);
  const header = Buffer.alloc(92);
  header.write('DSD ');
  header.writeBigUInt64LE(28n, 4);
  header.writeBigUInt64LE(BigInt(header.length + data.length), 12);
  header.write('fmt ', 28);
  header.writeBigUInt64LE(52n, 32);
  for (const [offset, value] of [[40, 1], [48, 2], [52, 2], [56, rate], [60, 1], [72, blockSize]]) {
    header.writeUInt32LE(value, offset);
  }
  header.writeBigUInt64LE(BigInt(samplesPerChannel), 64);
  header.write('data', 80);
  header.writeBigUInt64LE(BigInt(data.length + 12), 84);
  const source = path.join(dir, 'sample.dsf');
  await fs.writeFile(source, Buffer.concat([header, data]));
  const output = await compatibleFile(source, path.join(dir, 'cache'));
  const { parseFile } = await import('music-metadata');
  const pcm = (await parseFile(output)).format;
  assert.equal(pcm.codec, 'FLAC');
  assert.equal(pcm.bitsPerSample, 24);
  assert.equal(pcm.sampleRate, 176_400);
  assert.equal(pcm.numberOfChannels, 2);
  assert.ok(Math.abs(pcm.duration - samplesPerChannel / rate) < .01);
});
