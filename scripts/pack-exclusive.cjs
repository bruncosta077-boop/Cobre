'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const path = require('node:path');
const bytes = fs.readFileSync(process.argv[2]);
const payload = {
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  file: 'exclusive-output.gz',
};
fs.writeFileSync(path.join(__dirname, '..', 'exclusive-output.gz'), zlib.gzipSync(bytes, { level: 9 }));
fs.writeFileSync(path.join(__dirname, '..', 'exclusive-native.js'),
  "'use strict';\nmodule.exports = " + JSON.stringify(payload) + ';\n');

