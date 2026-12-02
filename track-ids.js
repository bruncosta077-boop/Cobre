'use strict';
const fs = require('node:fs');
const path = require('node:path');

const MAX_ID = 0x7fffffff;
const keyFor = file => path.normalize(file);
const fileKey = stat => stat?.ino && stat.birthtimeMs > 0
  ? [stat.dev, stat.ino, stat.birthtimeNs].join(':') : '';

function createTrackIds(file, readLegacyTracks) {
  let entries;
  let next;
  function persist(updated, sequence) {
    const temporary = file() + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify({ next: sequence, entries: [...updated] }), { mode: 0o600 });
      fs.renameSync(temporary, file());
    } finally { fs.rmSync(temporary, { force: true }); }
    entries = updated;
    next = sequence;
  }

  function load() {
    if (entries) return;
    let saved;
    try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!saved) {
      const legacy = readLegacyTracks();
      const initial = new Map();
      legacy.forEach((track, id) => {
        if (typeof track.path === 'string' && !initial.has(keyFor(track.path))) {
          initial.set(keyFor(track.path), { id, identity: track.identity || '' });
        }
      });
      persist(initial, legacy.length);
      return;
    }
    const restored = new Map(saved.entries);
    const unique = new Set();
    const limit = saved.next;
    if (!Number.isInteger(limit) || limit < 0 || limit > MAX_ID + 1) throw Error('Registro de faixas inválido');
    for (const [name, entry] of restored) {
      if (typeof name !== 'string' || !Number.isInteger(entry.id) || entry.id < 0 || entry.id >= limit || unique.has(entry.id)) {
        throw Error('Identificador de faixa inválido');
      }
      unique.add(entry.id);
    }
    entries = restored;
    next = limit;
  }

  return function assign(tracks) {
    load();
    let updated = entries;
    let sequence = next;
    const put = (name, entry, from) => {
      if (updated === entries) updated = new Map(entries);
      if (from) updated.delete(from);
      updated.set(name, entry);
    };
    const names = new Set(tracks.map(track => keyFor(track.path)));
    const counts = new Map();
    for (const { identity } of tracks) {
      if (identity) counts.set(identity, (counts.get(identity) || 0) + 1);
    }
    const byIdentity = new Map();
    for (const [name, entry] of entries) {
      if (entry.identity && counts.get(entry.identity) === 1) {
        byIdentity.set(entry.identity, byIdentity.has(entry.identity) ? null : name);
      }
    }
    const result = tracks.map(track => {
      const name = keyFor(track.path);
      let record = updated.get(name);
      if (!record) {
        const oldName = byIdentity.get(track.identity);
        if (oldName && !names.has(oldName) && updated.has(oldName) && !fs.existsSync(oldName)) {
          record = updated.get(oldName);
          put(name, record, oldName);
        } else {
          if (sequence > MAX_ID) throw Error('Limite de identificadores da biblioteca atingido');
          record = { id: sequence++, identity: track.identity || '' };
          put(name, record);
        }
      } else if (track.identity && track.identity !== record.identity) {
        record = { ...record, identity: track.identity };
        put(name, record);
      }
      return { ...track, id: record.id };
    });
    if (updated !== entries) persist(updated, sequence);
    return result;
  };
}

module.exports = { createTrackIds, fileKey };
