'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);

module.exports = function setupExclusive({ app, ipcMain, getWin }) {
  let child = null;
  let busy = false;
  let congested = false;
  let epoch = 0;
  let owner = null;
  let binaryReady = null;
  const trusted = (event) => event.sender === getWin()?.webContents &&
    event.senderFrame?.url === 'cobre://app/index.html';
  function executable() {
    if (!binaryReady) binaryReady = prepareExecutable().catch(error => { binaryReady = null; throw error; });
    return binaryReady;
  }
  async function prepareExecutable() {
    if (process.platform !== 'win32') throw Error('O modo exclusivo está disponível no Windows.');
    const payload = require('./exclusive-native');
    const dir = path.join(app.getPath('userData'), 'audio-output');
    const file = path.join(dir, payload.sha256 + '.exe');
    const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
    if (fs.existsSync(file) && hash(await fs.promises.readFile(file)) === payload.sha256) return file;
    const bytes = zlib.gunzipSync(await fs.promises.readFile(path.join(__dirname, payload.file)));
    if (hash(bytes) !== payload.sha256) throw Error('A saída exclusiva falhou na verificação de integridade.');
    await fs.promises.mkdir(dir, { recursive: true });
    const temp = file + '.' + crypto.randomUUID() + '.tmp';
    try {
      await fs.promises.writeFile(temp, bytes, { flag: 'wx' });
      await fs.promises.rename(temp, file);
    } finally { await fs.promises.rm(temp, { force: true }); }
    return file;
  }
  async function devices() {
    const result = await execute(await executable(), ['--list'], { windowsHide: true, timeout: 5000, maxBuffer: 128 * 1024 });
    const list = JSON.parse(result.stdout);
    if (!Array.isArray(list)) throw Error('Não consegui consultar as saídas do Windows.');
    return list.filter(item => typeof item.id === 'string' && typeof item.name === 'string');
  }
  async function stop() {
    epoch++;
    const previous = child;
    child = null;
    congested = false;
    if (!previous) return;
    await new Promise(resolve => {
      const timeout = setTimeout(resolve, 1500);
      previous.once('close', () => { clearTimeout(timeout); resolve(); });
      previous.kill();
    });
  }
  ipcMain.handle('exclusive:list', async event => {
    if (!trusted(event)) return { ok: false, error: 'Pedido de áudio inválido.' };
    try { return { ok: true, devices: await devices() }; }
    catch (error) { return { ok: false, error: error.message }; }
  });
  ipcMain.handle('exclusive:stop', async event => {
    if (!trusted(event)) return { ok: false };
    await stop();
    return { ok: true };
  });
  ipcMain.handle('exclusive:start', async (event, input) => {
    if (!trusted(event) || busy) return { ok: false, error: 'A saída está sendo configurada. Aguarde.' };
    busy = true;
    try {
      await stop();
      const currentEpoch = epoch;
      const rate = Number(input?.rate), id = input?.device || 'default';
      if (!Number.isInteger(rate) || rate < 8000 || rate > 384000) throw Error('Taxa de áudio inválida.');
      if (id !== 'default' && !(await devices()).some(device => device.id === id)) throw Error('O dispositivo escolhido está desconectado.');
      const exe = await executable();
      if (currentEpoch !== epoch) throw Error('Configuração cancelada.');
      const proc = spawn(exe, [String(rate), id], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      child = proc;
      if (owner !== event.sender) {
        owner = event.sender;
        const contents = owner;
        contents.once("destroyed", () => { if (owner === contents) void stop(); });
        contents.on("did-start-navigation", (_event, _url, _sameDocument, mainFrame) => {
          if (owner === contents && mainFrame) void stop();
        });
      }
      proc.stdin.on('error', () => {});
      proc.stdin.on('drain', () => { if (child === proc) congested = false; });
      let diagnostics = '';
      proc.stderr.on('data', bytes => { diagnostics = (diagnostics + bytes).slice(-1024); });
      const info = await new Promise((resolve, reject) => {
        let settled = false, output = '';
        const timeout = setTimeout(() => { reject(Error('O dispositivo não respondeu.')); proc.kill(); }, 8000);
        const fail = () => {
          clearTimeout(timeout);
          const message = 'O Windows não liberou a saída exclusiva. Confira o dispositivo, a taxa e a permissão de modo exclusivo no Windows.' +
            (diagnostics.trim() ? ' (' + diagnostics.trim() + ')' : '');
          if (!settled) {
            settled = true;
            const error = Error(message);
            if (/Formato exclusivo indisponivel nesta taxa|0x88890008\b/i.test(diagnostics)) error.code = 'unsupported_rate';
            reject(error);
          }
          else if (child === proc) getWin()?.webContents.send('exclusive:error', message);
          if (child === proc) child = null;
        };
        proc.once('error', fail);
        proc.once('close', fail);
        proc.stdout.on('data', bytes => {
          output = (output + bytes).slice(-4096);
          if (!output.includes('\n') || settled) return;
          try {
            const ready = JSON.parse(output.trim());
            if (!ready.ready || ready.rate !== rate || ![16,24,32].includes(ready.bits)) throw Error();
            settled = true; clearTimeout(timeout); resolve(ready);
          } catch { clearTimeout(timeout); reject(Error('Resposta inválida da saída exclusiva.')); proc.kill(); }
        });
      });
      if (currentEpoch !== epoch || child !== proc) throw Error('Configuração cancelada.');
      return { ok: true, data: info };
    } catch (error) { await stop(); return { ok: false, error: error.message, code: error.code }; }
    finally { busy = false; }
  });
  ipcMain.on('exclusive:pcm', (event, input) => {
    if (!trusted(event) || !child || congested || !(input instanceof ArrayBuffer) ||
        input.byteLength < 8 || input.byteLength > 32768 || input.byteLength % 8) return;
    congested = !child.stdin.write(Buffer.from(input));
  });
  app.on('before-quit', () => { void stop(); });

};

