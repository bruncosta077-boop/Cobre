'use strict';

function normalizeTitle(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s*[([][^\])]*(?:remaster(?:ed)?|radio edit|single version|album version|deluxe edition)[^\])]*[\])]/g, ' ')
    .replace(/\b(feat(?:uring)?|ft)\.?\s+.*$/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function tokenSimilarity(left, right) {
  const a = new Set(normalizeTitle(left).split(/\s+/).filter(Boolean));
  const b = new Set(normalizeTitle(right).split(/\s+/).filter(Boolean));
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared++;
  return (2 * shared) / (a.size + b.size);
}

function scoreLyricsRecord(record, meta) {
  if (!record || typeof record !== 'object') return 0;
  const title = tokenSimilarity(meta.title, record.trackName);
  const artist = tokenSimilarity(meta.artist, record.artistName);
  if (title < 0.55 || artist < 0.4) return 0;

  const albumExpected = normalizeTitle(meta.album);
  const albumFound = normalizeTitle(record.albumName);
  let score = title * 0.58 + artist * 0.34;
  if (albumExpected && albumFound) score += tokenSimilarity(meta.album, record.albumName) * 0.08;
  else if (albumExpected) score += 0.04;

  const expectedDuration = Number(meta.dur);
  const foundDuration = Number(record.duration);
  if (expectedDuration > 0 && foundDuration > 0) {
    const difference = Math.abs(expectedDuration - foundDuration);
    if (difference <= 3) score += 0.04;
    else if (difference <= 12) score += 0.02;
    else if (difference > 45) score -= 0.08;
  }
  if (record.syncedLyrics) score += 0.005;
  return Math.max(0, Math.min(1, score));
}

function selectLyricsRecord(records, meta) {
  if (!Array.isArray(records)) return null;
  let best = null;
  let bestScore = 0.72;
  for (const record of records.slice(0, 20)) {
    if (!record || (!record.instrumental && !record.syncedLyrics && !record.plainLyrics)) continue;
    const score = scoreLyricsRecord(record, meta);
    if (score >= bestScore) {
      best = record;
      bestScore = score;
    }
  }
  return best;
}

function createLyricsLookup({ fetchOnline, userAgent, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (typeof fetchOnline !== 'function') throw new TypeError('fetchOnline is required');
  const headers = { 'User-Agent': String(userAgent || 'Cobre Desktop') };

  return async function lookupLyrics(meta) {
    if (!meta?.title || !meta?.artist) return null;
    let retriedRateLimit = false;
    let hadUsableResponse = false;
    const deadline = Date.now() + 24_000;
    const request = async (url) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return { kind: 'unavailable' };
      let response;
      try { response = await fetchOnline(url, { headers, timeoutMs: Math.min(8000, remaining) }); }
      catch { return { kind: 'unavailable' }; }
      if (response.status === 429 && !retriedRateLimit) {
        retriedRateLimit = true;
        const retryAfter = Number(response.headers?.get?.('retry-after'));
        const delay = Math.max(250, Math.min(3000, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000));
        await wait(Math.min(delay, Math.max(0, deadline - Date.now())));
        const retryBudget = deadline - Date.now();
        if (retryBudget <= 0) return { kind: 'unavailable' };
        try { response = await fetchOnline(url, { headers, timeoutMs: Math.min(8000, retryBudget) }); }
        catch { return { kind: 'unavailable' }; }
      }
      if (response.status === 404) {
        hadUsableResponse = true;
        return { kind: 'missing' };
      }
      if (!response.ok) return { kind: 'unavailable' };
      try {
        const data = await response.json();
        hadUsableResponse = true;
        return { kind: 'ok', data };
      } catch { return { kind: 'unavailable' }; }
    };
    const query = values => new URLSearchParams(values).toString();
    const getLyrics = (records) => {
      const record = selectLyricsRecord(records, meta);
      if (!record) return null;
      if (record.instrumental) return false;
      return record.syncedLyrics || record.plainLyrics || null;
    };

    const exact = await request('https://lrclib.net/api/get?' + query({
      artist_name: meta.artist,
      track_name: meta.title,
      album_name: meta.album || '',
      duration: Math.round(Number(meta.dur) || 0)
    }));
    if (exact.kind === 'ok') {
      const lyrics = getLyrics([exact.data]);
      if (lyrics !== null) return lyrics;
    }

    const structured = await request('https://lrclib.net/api/search?' + query({
      track_name: meta.title,
      artist_name: meta.artist,
      album_name: meta.album || ''
    }));
    if (structured.kind === 'ok') {
      const lyrics = getLyrics(structured.data);
      if (lyrics !== null) return lyrics;
    }

    const broad = await request('https://lrclib.net/api/search?' + query({
      q: [meta.title, meta.artist, meta.album].filter(Boolean).join(' ')
    }));
    if (broad.kind === 'ok') {
      const lyrics = getLyrics(broad.data);
      if (lyrics !== null) return lyrics;
    }
    return hadUsableResponse ? false : null;
  };
}

module.exports = { normalizeTitle, tokenSimilarity, scoreLyricsRecord, selectLyricsRecord, createLyricsLookup };
