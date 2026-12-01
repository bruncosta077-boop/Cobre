const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const source = path.join(root, 'codec-src');
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'cobre-codec-package-'));
const output = path.join(root, 'vendor');
try {
  const binary = fs.readFileSync(process.argv[2]);
  const binarySHA256 = crypto.createHash('sha256').update(binary).digest('hex');
  for (const name of ['COPYING.LGPLv2.1','BUILD.md','index.js']) {
    fs.copyFileSync(path.join(source, name), path.join(stage, name));
  }
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({
    name:'cobre-audio', version:'1.0.1', private:true, main:'index.js', binarySHA256
  }));
  fs.writeFileSync(path.join(stage,'ffmpeg.gz'), zlib.gzipSync(binary,{level:9}));
  fs.mkdirSync(output, {recursive:true});
  const command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  require('node:child_process').execSync(command + ' pack --ignore-scripts --pack-destination "' + output + '"', {cwd:stage,stdio:'inherit'});
} finally { fs.rmSync(stage,{recursive:true,force:true}); }
