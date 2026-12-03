'use strict';

const { open } = require('node:fs/promises');
const { pipeline } = require('node:stream/promises');

/** Parse a single RFC 7233 byte range. Returns null for an invalid/unsatisfiable range. */
function parseByteRange(header, size) {
  if (!Number.isSafeInteger(size) || size < 0) return null;
  if (header == null || header === '') {
    return { start: 0, end: size - 1, length: size, partial: false };
  }
  if (size === 0 || typeof header !== 'string' || header.includes(',')) return null;

  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;

  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    start = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return null;
    end = Math.min(end, size - 1);
  }

  return { start, end, length: end - start + 1, partial: true };
}


/** Open before sending headers so transient access errors can be retried by the player. */
async function sendAudioRange(req, res, file, metadata) {
  let source;
  try {
    source = await open(file, 'r');
    if (res.destroyed) return;
    const stat = await source.stat();
    if (!stat.isFile()) {
      res.writeHead(404, { 'Cache-Control': 'no-store' });
      return res.end();
    }
    const { size } = stat;
    const range = parseByteRange(req.headers.range, size);
    if (!range) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (res.destroyed) return;
    const headers = { ...metadata, 'Accept-Ranges': 'bytes', 'Content-Length': range.length, 'Cache-Control': 'no-store' };
    if (range.partial) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`;
    res.writeHead(range.partial ? 206 : 200, headers);
    if (req.method === 'HEAD' || range.length === 0) return res.end();
    await pipeline(source.createReadStream({ start: range.start, end: range.end }), res);
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) return res.destroy();
    const unavailable = error.code === 'ENOENT' || error.code === 'ENOTDIR';
    res.writeHead(unavailable ? 404 : 503, {
      'Cache-Control': 'no-store', ...(!unavailable ? { 'Retry-After': '2' } : {}),
    });
    res.end();
  } finally {
    await source?.close().catch(() => {});
  }
}

module.exports = parseByteRange;
module.exports.sendAudioRange = sendAudioRange;
