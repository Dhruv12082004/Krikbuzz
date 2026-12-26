// Pub/sub between instances. Redis when REDIS_URL is set, in-process otherwise.
import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { config } from './config.js';

const CHANNEL = 'krikbuzz';
const local = new EventEmitter();
let pub;
let sub;

export const redis = () => pub;

export async function startBus() {
  if (!config.redisUrl) return;
  pub = new Redis(config.redisUrl);
  sub = new Redis(config.redisUrl);
  for (const c of [pub, sub]) c.on('error', (e) => console.error('redis:', e.message));
  sub.on('message', (_c, raw) => local.emit('msg', JSON.parse(raw)));
  await sub.subscribe(CHANNEL);
}

export async function publish(matchId, message) {
  const envelope = { matchId, message };
  if (!pub) return void local.emit('msg', envelope);
  try {
    await pub.publish(CHANNEL, JSON.stringify(envelope));
  } catch (e) {
    console.error('redis publish failed:', e.message);
    local.emit('msg', envelope); // this instance's fans still get it
  }
}

export const onMessage = (fn) => local.on('msg', ({ matchId, message }) => fn(matchId, message));

export async function stopBus() {
  local.removeAllListeners();
  await Promise.allSettled([pub?.quit(), sub?.quit()]);
}
