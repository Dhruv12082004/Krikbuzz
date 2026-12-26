import express from 'express';
import { query, tx } from './db.js';
import { login, requireRole, signup, userFromRequest } from './auth.js';
import { HttpError } from './errors.js';
import { ballsSince, getMatch, record } from './matchService.js';
import { nextOver, oversText, runRate, scoreboard } from './engine.js';
import { BUCKETS } from './scoring.js';
import { allow } from './ratelimit.js';
import { isAllowed } from './moderation.js';
import { publish } from './bus.js';
import { answer, classify } from './ask.js';
import { randomDelivery } from './sim.js';
import { subscribe, unsubscribe, vapidPublicKey } from './push.js';

export const api = express.Router();
api.use(express.json({ limit: '10kb' }));

const fan = requireRole('fan', 'admin');
const admin = requireRole('admin');

async function loadMatch(req) {
  const match = await getMatch(req.params.id);
  if (!match) throw new HttpError(404, 'Match not found');
  return match;
}

const summaryOf = (m) => ({
  id: m.id, title: m.title, status: m.state.status, lastSeq: m.last_seq, score: scoreboard(m.state),
});

api.get('/health', (_req, res) => res.json({ status: 'ok' }));
api.post('/auth/signup', async (req, res) => {
  if (!(await allow(`signup:${req.ip}`, 100, 60000))) throw new HttpError(429, 'Too many sign-ups. Wait a minute.');
  res.status(201).json(await signup(req.body));
});
api.post('/auth/login', async (req, res) => res.json(await login(req.body, req.ip)));
api.get('/me', fan, (req, res) => res.json({ user: req.user }));

api.get('/matches', async (_req, res) => {
  const rows = await query('SELECT id, title, state, last_seq FROM matches ORDER BY id');
  res.json({ matches: rows.map(summaryOf) });
});
api.get('/matches/:id', async (req, res) => res.json(summaryOf(await loadMatch(req))));

api.get('/matches/:id/balls', async (req, res) => {
  await loadMatch(req);
  const since = Number(req.query.since ?? 0);
  if (!Number.isInteger(since) || since < 0 || since > 2147483647) throw new HttpError(400, 'since must be a whole number');
  const balls = await ballsSince(req.params.id, since);
  res.json({ balls, hasMore: balls.length === 5000 });
});

api.get('/matches/:id/scorecard', async (req, res) => {
  const match = await loadMatch(req);
  const summaries = await query('SELECT data FROM summaries WHERE match_id=$1 AND cycle=$2 ORDER BY innings',
    [match.id, match.state.cycle]);
  res.json({
    title: match.title,
    result: match.state.result,
    innings: match.state.innings.map((i) => ({
      number: i.number, team: i.battingTeam, runs: i.runs, wickets: i.wickets, extras: i.extras,
      overs: oversText(i.legalBalls), runRate: runRate(i.runs, i.legalBalls),
      batters: i.batters,
      bowlers: i.bowlers.map((b) => ({ name: b.name, overs: oversText(b.balls), runs: b.runs, wickets: b.wickets })),
    })),
    summaries: summaries.map((s) => s.data),
  });
});

api.post('/matches/:id/predictions', fan, async (req, res) => {
  const { innings, over, bucket } = req.body || {};
  if (!Number.isInteger(innings) || !Number.isInteger(over) || !BUCKETS.includes(bucket)) {
    throw new HttpError(400, 'Send innings, over and a bucket of 0-5, 6-10 or 11+');
  }
  const prediction = await tx(async (c) => {
    // FOR SHARE blocks the ball writer until we commit, so an over cannot start mid-check.
    const { rows: [m] } = await c.query('SELECT state FROM matches WHERE id=$1 FOR SHARE', [req.params.id]);
    if (!m) throw new HttpError(404, 'Match not found');
    const next = nextOver(m.state);
    if (innings !== next.innings || over !== next.over) {
      throw new HttpError(409, `That over is locked. Predictions are open for innings ${next.innings}, over ${next.over}.`);
    }
    const { rows: [row] } = await c.query(
      `INSERT INTO predictions (user_id, match_id, cycle, innings, over_no, bucket) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id, match_id, cycle, innings, over_no) DO NOTHING RETURNING id`,
      [req.user.id, req.params.id, next.cycle, innings, over, bucket],
    );
    if (!row) throw new HttpError(409, 'You have already predicted this over');
    return { id: row.id, cycle: next.cycle, innings, over, bucket, status: 'open' };
  });
  res.status(201).json({ prediction });
});

api.get('/matches/:id/predictions/mine', fan, async (req, res) => {
  const rows = await query(
    `SELECT id, cycle, innings, over_no AS over, bucket, status, points, over_runs AS "overRuns"
     FROM predictions WHERE user_id=$1 AND match_id=$2 ORDER BY id DESC LIMIT 20`,
    [req.user.id, req.params.id],
  );
  res.json({ predictions: rows });
});

api.get('/matches/:id/leaderboard', async (req, res) => {
  await loadMatch(req);
  const user = await userFromRequest(req);
  const rows = await query(
    `WITH totals AS (
       SELECT u.id AS "userId", u.name, COALESCE(SUM(p.points),0)::int AS points,
              COUNT(*) FILTER (WHERE p.points=10)::int AS correct, COUNT(*)::int AS predictions
       FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.match_id=$1 GROUP BY u.id
     ), ranked AS (
       SELECT RANK() OVER (ORDER BY points DESC)::int AS rank, * FROM totals
     )
     SELECT * FROM ranked WHERE rank<=20 OR "userId"=$2 ORDER BY rank, name`,
    [req.params.id, user?.id ?? null],
  );
  res.json({ leaderboard: rows });
});

const chatRow = 'c.id, c.text, c.created_at AS "createdAt", u.name, u.id AS "userId"';

api.get('/matches/:id/chat', async (req, res) => {
  await loadMatch(req);
  const rows = await query(
    `SELECT ${chatRow} FROM chat_messages c JOIN users u ON u.id=c.user_id WHERE c.match_id=$1 ORDER BY c.id DESC LIMIT 50`,
    [req.params.id],
  );
  res.json({ messages: rows.reverse() });
});

api.post('/matches/:id/chat', fan, async (req, res) => {
  await loadMatch(req);
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text || text.length > 280) throw new HttpError(400, 'Message must be 1 to 280 characters');
  // Limit first, so spam cannot burn the moderation quota.
  if (!(await allow(`chat:${req.user.id}`, 5, 10000))) {
    res.set('Retry-After', '10');
    throw new HttpError(429, 'Slow down: 5 messages per 10 seconds');
  }
  if (!(await isAllowed(text))) throw new HttpError(422, 'Message blocked by moderation');
  const [row] = await query('INSERT INTO chat_messages (match_id, user_id, text) VALUES ($1,$2,$3) RETURNING id, created_at',
    [req.params.id, req.user.id, text]);
  const message = { id: row.id, text, createdAt: row.created_at, name: req.user.name, userId: req.user.id };
  await publish(req.params.id, { type: 'chat', message });
  res.status(201).json({ message });
});

// Public so the contract works without a token; limited per user or IP.
api.post('/matches/:id/ask', async (req, res) => {
  const match = await loadMatch(req);
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question || question.length > 200) throw new HttpError(400, 'Question must be 1 to 200 characters');
  const user = await userFromRequest(req);
  if (!(await allow(`ask:${user?.id ?? req.ip}`, 10, 60000))) throw new HttpError(429, 'Too many questions. Wait a minute.');
  const intent = await classify(question);
  // Re-read after the model call so the answer reflects the latest ball.
  const fresh = await getMatch(match.id);
  const rows = await query('SELECT data FROM balls WHERE match_id=$1 AND cycle=$2 AND seq<=$3 ORDER BY seq',
    [match.id, fresh.state.cycle, fresh.last_seq]);
  res.json({ answer: answer(intent, fresh.state, rows.map((r) => r.data)), asOfSeq: fresh.last_seq });
});

api.post('/matches/:id/simulate', admin, async (req, res) => {
  await loadMatch(req);
  const { count = 1, wicket } = req.body || {};
  if (!Number.isInteger(count) || count < 1 || count > 36) throw new HttpError(400, 'count must be 1 to 36');
  const balls = [];
  for (let i = 0; i < count; i++) {
    balls.push(await record(req.params.id, wicket === true && i === 0 ? { wicket: 'bowled' } : randomDelivery()));
  }
  res.json({ balls });
});

api.get('/push/key', (_req, res) => res.json({ key: vapidPublicKey() }));
api.post('/matches/:id/push', async (req, res) => {
  await loadMatch(req);
  if (!(await allow(`push:${req.ip}`, 20, 60000))) throw new HttpError(429, 'Too many requests');
  await subscribe(req.params.id, req.body);
  res.status(201).json({ ok: true });
});
api.delete('/push', async (req, res) => {
  await unsubscribe(req.body?.endpoint);
  res.json({ ok: true });
});

api.use((_req, _res) => { throw new HttpError(404, 'Not found'); });

// eslint-disable-next-line no-unused-vars
api.use((err, _req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong' : err.message });
});
