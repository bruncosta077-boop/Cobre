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
