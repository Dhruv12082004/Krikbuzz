// The realtime check: N fans, every ball to every fan within a second, then reconnect replay.
// Usage: node scripts/loadtest.js https://your-app.example.com [clients] [seconds]
import WebSocket from 'ws';

const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const count = Number(process.argv[3] || 50);
const seconds = Number(process.argv[4] || 30);
const wsUrl = (since) => `${base.replace(/^http/, 'ws')}/ws?matchId=demo${since === undefined ? '' : `&since=${since}`}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fan(since) {
  const got = new Map(); // seq -> { at, ts }
  const order = [];
  const ws = new WebSocket(wsUrl(since));
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type !== 'ball') return;
    order.push(m.seq);
    got.set(m.seq, { at: Date.now(), ts: m.ts });
  });
  return { ws, got, order, open: new Promise((res, rej) => ws.once('open', res).once('error', rej)) };
}

const contiguous = (order) => order.every((s, i) => i === 0 || s === order[i - 1] + 1);

const fans = Array.from({ length: count }, () => fan());
await Promise.all(fans.map((f) => f.open));
await sleep(seconds * 1000);
fans.forEach((f) => f.ws.close());

const all = fans.map((f) => f.order);
const from = Math.max(...all.map((o) => o[0]));
const to = Math.min(...all.map((o) => o.at(-1)));
let missing = 0;
let spread = 0;
let latency = 0;
for (let seq = from; seq <= to; seq++) {
  const hits = fans.map((f) => f.got.get(seq)).filter(Boolean);
  missing += count - hits.length;
  spread = Math.max(spread, Math.max(...hits.map((h) => h.at)) - Math.min(...hits.map((h) => h.at)));
  latency = Math.max(latency, ...hits.map((h) => h.at - h.ts));
}

const last = to;
await sleep(8000); // offline for a few balls
const back = fan(last);
await back.open;
await sleep(4000);
back.ws.close();
const replayOk = back.order[0] === last + 1 && back.order.length >= 2 && contiguous(back.order);

const balls = to - from + 1;
console.log(`clients: ${count}, balls compared: ${balls}`);
console.log(`missing deliveries: ${missing}`);
console.log(`in order, no gaps: ${all.every(contiguous)}`);
console.log(`max spread between first and last fan: ${spread} ms`);
console.log(`max server-to-fan time: ${latency} ms (needs synced clocks if the server is remote)`);
console.log(`reconnect replay from seq ${last}: ${replayOk ? 'ok' : 'FAILED'} (${back.order.length} balls)`);
process.exit(balls > 0 && !missing && all.every(contiguous) && spread < 1000 && replayOk ? 0 : 1);
