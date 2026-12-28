// Redis cache-aside with graceful degradation: if Redis is down every call becomes a miss and the
// caller falls back to MongoDB. Keys are ALWAYS tenant-prefixed: `${tenantId}:...`.
const config = require('../config');
const logger = require('../utils/logger');

let client;
let failedAt = 0;

async function getClient() {
  if (config.isTest && !process.env.REDIS_IN_TESTS) return null;
  if (client?.isReady) return client;
  if (Date.now() - failedAt < 10_000) return null; // back off for 10s after a failure
  try {
    const { createClient } = require('redis');
    client ??= createClient({ url: config.redisUrl, socket: { reconnectStrategy: false, connectTimeout: 800 } });
    client.on('error', () => {});
    if (!client.isOpen) await client.connect();
    return client;
  } catch (e) {
    failedAt = Date.now(); client = undefined;
    logger.warn({ err: e.message }, 'redis unavailable, falling back to MongoDB');
    return null;
  }
}

const key = (tenantId, name) => {
  if (!tenantId) throw new Error('Cache key requires a tenant');
  return `${tenantId}:${name}`;
};

async function cached(tenantId, name, ttlSec, loader) {
  const t0 = process.hrtime.bigint();
  const ms = () => Number(process.hrtime.bigint() - t0) / 1e6;
  const k = key(tenantId, name);
  const c = await getClient();
  if (c) {
    try {
      const hit = await c.get(k);
      if (hit) return { value: JSON.parse(hit), cache: 'hit', ms: ms() };
    } catch { failedAt = Date.now(); }
  }
  const value = await loader();
  if (c) { try { await c.set(k, JSON.stringify(value), { EX: ttlSec }); } catch { failedAt = Date.now(); } }
  return { value, cache: c ? 'miss' : 'bypass', ms: ms() };
}

async function invalidate(tenantId, name) {
  const c = await getClient();
  if (!c) return;
  try { await c.del(key(tenantId, name)); } catch { failedAt = Date.now(); }
}

async function close() { try { await client?.quit(); } catch {} client = undefined; }

module.exports = { cached, invalidate, key, close };
