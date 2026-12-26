// WebSocket fan-out with replay. Each socket tracks the last seq it was sent,
// so it receives every ball exactly once and in order, whatever the bus does.
import { WebSocketServer } from 'ws';
import { onMessage } from './bus.js';
import { ballsSince, getMatch } from './matchService.js';
import { scoreboard } from './engine.js';

const rooms = new Map();
export const watchers = (matchId) => rooms.get(matchId)?.size || 0;

const send = (ws, data) => {
  if (ws.readyState !== ws.OPEN) return;
  if (ws.bufferedAmount > 4_000_000) return ws.terminate(); // too slow: it will reconnect and replay
  ws.send(data);
};

async function catchUp(ws) {
  while (ws.readyState === ws.OPEN) {
    const balls = await ballsSince(ws.matchId, ws.lastSeq, 500);
    for (const b of balls) {
      // Pace long replays so a big backlog is not mistaken for a slow client.
      while (ws.readyState === ws.OPEN && ws.bufferedAmount > 1_000_000) await new Promise((r) => setTimeout(r, 20));
      send(ws, JSON.stringify(b));
      ws.lastSeq = b.seq;
    }
    if (balls.length < 500) return;
  }
}

/** Serialise everything for one socket so replay always finishes before live balls. */
const enqueue = (ws, job) => {
  ws.queue = ws.queue.then(job).catch((e) => {
    console.error('ws:', e.message);
    ws.close(1011, 'retry');
  });
};

function broadcast(matchId, message) {
  const room = rooms.get(matchId);
  if (!room) return;
  const raw = JSON.stringify(message);
  for (const ws of room) {
    if (message.type !== 'ball') {
      enqueue(ws, () => send(ws, raw));
      continue;
    }
    enqueue(ws, async () => {
      if (message.seq <= ws.lastSeq) return; // already sent during replay
      if (message.seq > ws.lastSeq + 1) return catchUp(ws); // gap: read from the database
      send(ws, raw);
      ws.lastSeq = message.seq;
    });
  }
}

export function attachHub(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });
  onMessage(broadcast);

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x');
    const matchId = url.searchParams.get('matchId');
    const sinceRaw = url.searchParams.get('since');
    ws.alive = true;
    ws.on('pong', () => (ws.alive = true));
    ws.on('error', () => {});
    ws.matchId = matchId;
    ws.lastSeq = 0;
    let release;
    ws.queue = new Promise((r) => (release = r));

    // Join the room before reading, so no ball can fall between replay and live.
    if (!rooms.has(matchId)) rooms.set(matchId, new Set());
    rooms.get(matchId).add(ws);
    ws.on('close', () => {
      rooms.get(matchId)?.delete(ws);
      if (!rooms.get(matchId)?.size) rooms.delete(matchId);
    });

    enqueue(ws, async () => {
      const match = await getMatch(matchId || '');
      if (!match) return ws.close(4004, 'unknown match');
      const since = Number(sinceRaw);
      const valid = sinceRaw !== null && Number.isInteger(since) && since >= 0;
      ws.lastSeq = valid ? Math.min(since, match.last_seq) : match.last_seq;
      send(ws, JSON.stringify({ type: 'hello', lastSeq: match.last_seq, score: scoreboard(match.state) }));
      await catchUp(ws);
    });
    release();
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 25000);
  wss.on('close', () => clearInterval(heartbeat));
  return wss;
}
