import { redis } from './bus.js';

const hits = new Map();

/** Sliding window. Returns true if this attempt is allowed. Shared across instances with Redis. */
export async function allow(key, limit, windowMs, now = Date.now()) {
  const r = redis();
  if (r) {
    // One atomic script so parallel requests cannot slip past the limit.
    const script = `redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, ARGV[1] - ARGV[2])
      if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
      redis.call('ZADD', KEYS[1], ARGV[1], ARGV[4])
      redis.call('PEXPIRE', KEYS[1], ARGV[2])
      return 1`;
    return (await r.eval(script, 1, `rl:${key}`, now, windowMs, limit, `${now}-${Math.random()}`)) === 1;
  }
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  const ok = recent.length < limit;
  if (ok) recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return ok;
}
