'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { gunzip } = require('node:zlib');
const { spawn } = require('node:child_process');
const formats = {
  mp3:'audio/mpeg', flac:'audio/flac', wav:'audio/wav', ogg:'audio/ogg', oga:'audio/ogg',
  m4a:'audio/mp4', m4b:'audio/mp4', aac:'audio/aac', opus:'audio/ogg', alac:'audio/mp4',
  aif:'audio/aiff', aiff:'audio/aiff', aifc:'audio/aiff', wma:'audio/x-ms-wma', ape:'audio/ape',
  wv:'audio/wavpack', mqa:'audio/flac', dsd:'application/octet-stream', dsf:'audio/dsf', dff:'audio/dff', caf:'audio/x-caf', tta:'audio/x-tta',
  mpc:'audio/x-musepack', ac3:'audio/ac3', eac3:'audio/eac3', dts:'audio/vnd.dts', mka:'audio/x-matroska',
  amr:'audio/amr', au:'audio/basic', tak:'audio/x-tak', oma:'audio/atrac', mp2:'audio/mpeg',
};
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const jobs = new Map();
const children = new Set();
const engines = new Map();
async function unpack(dir) {
  const expected = require('./package.json').binarySHA256;
  const exe = path.join(dir, 'ffmpeg-' + expected + '.exe');
  if (await fs.readFile(exe).then(data => sha(data) === expected, () => false)) return exe;
  const bytes = await promisify(gunzip)(await fs.readFile(path.join(__dirname, 'ffmpeg.gz')));
  if (sha(bytes) !== expected) throw Error('Falha na integridade do decodificador');
  const tmp = exe + '.' + crypto.randomUUID();
  try { await fs.writeFile(tmp, bytes, { flag: 'wx' }); await fs.rename(tmp, exe); }
  finally { await fs.rm(tmp, { force: true }); }
  return exe;
}
const dsdExtensions = new Set(['.dsd', '.dsf', '.dff']);
function convert(exe, file, output, dsd, signal, onProgress) {
  // DSD256/512 decode to rates outside the FLAC and playback limits.
  const pcm = dsd ? ['-ar', '176400', '-sample_fmt', 's32', '-bits_per_raw_sample', '24'] : [];
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn(exe, ['-nostdin','-v','error','-xerror','-stats','-stats_period','0.25','-protocol_whitelist','file','-i',file,
      '-map','0:a:0','-map_metadata','-1','-vn','-sn','-dn','-threads','2','-c:a','flac',
      ...pcm,'-compression_level','0','-f','flac','-n',output], { windowsHide:true, stdio:['ignore','ignore','pipe'] });
    children.add(child);
    const kill = () => child.kill();
    signal.addEventListener('abort', kill, { once: true });
    const timer = setTimeout(kill, 10 * 60 * 1000);
    let pending = '', failure;
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => {
      pending += chunk;
      const lines = pending.split(/[\r\n]/);
      pending = lines.pop();
      for (const line of lines) {
        const match = /\btime=(\d+):(\d+):(\d+(?:\.\d+)?)(?:\s|$)/.exec(line);
        if (match) onProgress(Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]));
      }
    });
    child.once('error', error => { failure = error; });
    child.once('close', code => {
      clearTimeout(timer);
      children.delete(child);
      signal.removeEventListener('abort', kill);
      if (signal.aborted) reject(signal.reason);
      else if (code === 0) resolve();
      else reject(failure || Error('Não foi possível decodificar a faixa'));
    });
  });
}
async function prune(dir, current) {
  const entries = await fs.readdir(dir);
  const cached = (await Promise.all(entries.filter(name => /^[a-f0-9]{64}\.flac$/.test(name)).map(async name => {
    const file = path.join(dir,name);
    const stat = await fs.stat(file).catch(() => null);
    return stat && { file, bytes: stat.size, time: stat.mtimeMs };
  }))).filter(Boolean).sort((a,b) => b.time-a.time);
  let total = 0;
  for (const entry of cached) {
    total += entry.bytes;
    if (total > 512*1024*1024 && entry.file !== current && !jobs.has(entry.file))
      await fs.unlink(entry.file).catch(() => {});
  }
}
function abortable(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    const cleanup = () => signal.removeEventListener('abort', abort);
    promise.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    if (signal.aborted) abort();
  });
}

function report(progress, seconds) {
  try { progress?.(seconds); } catch {}
}

async function compatibleFile(file, dir, signal, codec, progress) {
  signal?.throwIfAborted();
  const dsd = dsdExtensions.has(path.extname(file).toLowerCase()) || /^DSD\b|^DST\b/i.test(codec || '');
  const stat = await fs.stat(file);
  if (!stat.isFile()) throw Error('Arquivo de áudio indisponível');
  await fs.mkdir(dir, { recursive:true });
  const cacheKey = [file, stat.size, stat.mtimeMs];
  if (dsd) cacheKey.push('dsd-pcm24-176400');
  const id = sha(JSON.stringify(cacheKey));
  const out = path.join(dir,id+'.flac');
  while (true) {
    const cached = await fs.stat(out).then(s => s.size > 0, () => false);
    signal?.throwIfAborted();
    if (cached) return out;
    let job = jobs.get(out);
    if (job?.controller.signal.aborted || (!job && jobs.size >= 2)) {
      report(progress, null);
      const pending = job ? [job.work] : [...jobs.values()].map(item => item.work);
      await abortable(Promise.race(pending).catch(() => {}), signal);
      continue;
    }
    if (!job) {
      const controller = new AbortController();
      job = { controller, listeners: new Set(), subscribers: 0, seconds: null };
      const current = job;
      current.work = (async () => {
        const tmp = out + '.' + crypto.randomUUID() + '.part';
        try {
          if (!engines.has(dir)) engines.set(dir, unpack(dir).catch(error => { engines.delete(dir); throw error; }));
          const exe = await abortable(engines.get(dir), controller.signal);
          await convert(exe, file, tmp, dsd, controller.signal, seconds => {
            current.seconds = seconds;
            for (const listener of current.listeners) report(listener, seconds);
          });
          controller.signal.throwIfAborted();
          await fs.rename(tmp, out);
          await prune(dir, out).catch(() => {});
          return out;
        } finally {
          await fs.rm(tmp, { force: true }).catch(() => {});
          jobs.delete(out);
        }
      })();
      jobs.set(out, current);
    }
    job.subscribers++;
    if (progress) job.listeners.add(progress);
    report(progress, job.seconds);
    try { return await abortable(job.work, signal); }
    finally {
      job.listeners.delete(progress);
      if (--job.subscribers === 0) job.controller.abort();
    }
  }
}
module.exports = { formats, compatibleFile, stop() { for (const child of children) child.kill(); } };
