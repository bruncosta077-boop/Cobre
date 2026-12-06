'use strict';

const crypto = require('crypto');

function createHostGrantAuthorizer({ validate, context = () => '', ttlMs = 5_000, now = () => Date.now(), maxEntries = 512 }) {
  if (typeof validate !== 'function') throw new TypeError('validate callback is required');
  const cache = new Map();
  const pending = new Map();

  async function validateGrant(token, key) {
    try {
      const result = await validate(token);
      const scopes = Array.isArray(result?.scopes) ? [...new Set(result.scopes.filter((scope) => typeof scope === 'string'))] : [];
      const deadline = Number.isSafeInteger(result?.tokenExpiresAt) ? result.tokenExpiresAt : Infinity;
      if (!result?.active || !scopes.length || deadline <= now()) {
        cache.delete(key);
        return { ok: false, status: 401, code: 'invalid_host_grant' };
      }
      if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
      cache.set(key, { scopes, expiresAt: Math.min(now() + ttlMs, deadline),
        offlineUntil: Number.isFinite(deadline) ? Math.min(now() + 30_000, deadline) : 0 });
      return { ok: true, scopes };
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        cache.delete(key);
        if (error.status === 403) return { ok: false, status: 403, code: 'forbidden' };
        return { ok: false, status: 401, code: error.code === 'host_grant_revoked' ? 'host_grant_revoked' : 'invalid_host_grant' };
      }
      return { ok: false, status: 503, code: error?.code === 'network' ? 'cobre_id_unreachable' : 'cobre_id_unavailable' };
    }
  }

  return async function authorize(token, requiredScope) {
    if (typeof token !== 'string' || token.length < 40 || token.length > 4096) return { ok: false, status: 401 };
    const account = context();
    const key = crypto.createHash('sha256').update(JSON.stringify([account, token])).digest('hex');
    const cached = cache.get(key);
    let result;
    if (cached && cached.expiresAt > now()) {
      result = { ok: true, scopes: cached.scopes };
    } else {
      if (cached && cached.offlineUntil <= now()) cache.delete(key);
      let request = pending.get(key);
      if (!request) {
        if (pending.size >= maxEntries) return { ok: false, status: 503, code: 'authorization_busy' };
        request = validateGrant(token, key).finally(() => pending.delete(key));
        pending.set(key, request);
      }
      result = await request;
      if (context() !== account) return { ok: false, status: 401, code: 'invalid_host_grant' };
      if (!result.ok && result.code === 'cobre_id_unreachable' && cached?.offlineUntil > now() &&
          (requiredScope === 'stream' || requiredScope === 'library.read')) {
        result = { ok: true, scopes: cached.scopes };
      }
    }
    return result.ok && !result.scopes.includes(requiredScope) ? { ok: false, status: 403 } : result;
  };
}

module.exports = { createHostGrantAuthorizer };
