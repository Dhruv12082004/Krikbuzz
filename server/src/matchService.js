// The only writer of balls. Every delivery goes through record().
import { pool, query, tx } from './db.js';
import { applyDelivery, newMatch, scoreboard } from './engine.js';
import { pointsFor } from './scoring.js';
import { publish } from './bus.js';
import { config } from './config.js';

export const DEMO_ID = 'demo';
const listeners = [];
export const onBall = (fn) => listeners.push(fn);

export async function ensureDemo() {
  await query(
    'INSERT INTO matches (id, title, state) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING',
    [DEMO_ID, 'Jaipur Falcons vs Mumbai Mariners · T20', JSON.stringify(newMatch())],
  );
}

export const toMessage = (row) => ({
  type: 'ball',
  seq: row.seq,
  matchId: row.match_id,
  ...row.data,
  commentary: row.commentary,
  commentarySource: row.commentary_source,
});

export async function getMatch(id) {
  const [m] = await query('SELECT id, title, state, last_seq FROM matches WHERE id=$1', [id]);
  return m || null;
}

export async function ballsSince(matchId, since, limit = 5000) {
  const rows = await query(
    'SELECT * FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq LIMIT $3',
    [matchId, since, limit],
  );
  return rows.map(toMessage);
}

/**
 * Append one delivery. The row lock on the match serialises writers, so seq has no
 * gaps even with several instances, and predictions lock against the same row.
 */
export async function record(matchId, delivery) {
  const out = await tx(async (c) => {
    const { rows: [m] } = await c.query('SELECT state, last_seq FROM matches WHERE id=$1 FOR UPDATE', [matchId]);
    if (!m) return null;
    const { state, ball, finishedOver, inningsEnded } = applyDelivery(m.state, delivery);
    const seq = m.last_seq + 1;
    const data = { ...ball, score: scoreboard(state), ts: Date.now() };
    await c.query(
      'INSERT INTO balls (match_id, seq, cycle, innings, over_no, data) VALUES ($1,$2,$3,$4,$5,$6)',
      [matchId, seq, ball.cycle, ball.innings, ball.over, JSON.stringify(data)],
    );
    await c.query('UPDATE matches SET state=$2, last_seq=$3 WHERE id=$1', [matchId, JSON.stringify(state), seq]);

    let scored = false;
    if (finishedOver) {
      const { rows } = await c.query(
        `SELECT id, bucket FROM predictions
         WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND over_no=$4 AND status='open'`,
        [matchId, finishedOver.cycle, finishedOver.innings, finishedOver.over],
      );
      if (rows.length) {
        await c.query(
          `UPDATE predictions p SET status='scored', over_runs=$3, points=v.points
           FROM unnest($1::int[], $2::int[]) AS v(id, points) WHERE p.id=v.id`,
          [rows.map((r) => r.id), rows.map((r) => pointsFor(r.bucket, finishedOver.runs)), finishedOver.runs],
        );
        scored = true;
      }
    }
    if (inningsEnded) {
      if (config.retainBalls > 0) {
        await c.query('DELETE FROM balls WHERE match_id=$1 AND seq<=$2', [matchId, seq - config.retainBalls]);
      }
      // Overs that will now never be bowled.
      await c.query(
        `UPDATE predictions SET status='void', points=0
         WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND status='open'`,
        [matchId, ball.cycle, inningsEnded],
      );
    }
    const msg = toMessage({ seq, match_id: matchId, data, commentary: null, commentary_source: null });
    return { msg, state, finishedOver, inningsEnded, scored };
  });
  if (!out) return null;

  await publish(matchId, out.msg);
  if (out.scored) await publish(matchId, { type: 'leaderboard' });
  for (const fn of listeners) {
    Promise.resolve().then(() => fn(out)).catch((e) => console.error('ball listener:', e.message));
  }
  return out.msg;
}

/**
 * Run the simulator on exactly one instance: whoever holds the advisory lock.
 * If that instance dies, Postgres frees the lock and another takes over.
 */
export function startSimulator(intervalMs, nextDelivery) {
  let leader = null;
  let busy = false;
  let stopped = false;
  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      if (!leader) {
        const client = await pool.connect();
        const { rows } = await client.query('SELECT pg_try_advisory_lock(727002) AS ok');
        if (!rows[0].ok) return void client.release();
        leader = client;
        client.on('error', () => { leader = null; client.release(true); });
      }
      await record(DEMO_ID, nextDelivery());
    } catch (e) {
      console.error('simulator:', e.message);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  return async () => {
    stopped = true;
    clearInterval(timer);
    while (busy) await new Promise((r) => setTimeout(r, 20));
    leader?.release(true);
  };
}
