// End-to-end against a real server, Postgres and a fake OpenAI-compatible LLM.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import WebSocket from 'ws';

const llmCalls = [];
const fake = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const { messages } = JSON.parse(body);
    const [system, user] = messages.map((m) => m.content);
    llmCalls.push(system.slice(0, 30));
    let out = {};
    if (system.startsWith('You moderate')) out = { allowed: !user.includes('idiot') };
    else if (system.startsWith('You are a lively')) out = { lines: JSON.parse(user).map((b) => `${b.bowler} meets ${b.batter}: what a moment!`) };
    else if (system.startsWith('Classify')) out = { intent: user.includes('leading the run chart') ? 'top_scorer' : 'unsupported' };
    else out = { summary: 'Scored 9999 runs.' }; // invented number: must be rejected
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] }));
  });
});
await new Promise((r) => fake.listen(0, r));

Object.assign(process.env, {
  DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/krikbuzz_test',
  SIM_ENABLED: 'false', ADMIN_EMAIL: 'admin@test.dev', ADMIN_PASSWORD: 'admin-pass-1',
  LLM_API_KEY: 'test', LLM_BASE_URL: `http://localhost:${fake.address().port}`, LLM_COMMENTARY_EVERY_MS: '100',
});

const { pool, migrate } = await import('../server/src/db.js');
await migrate();
await pool.query('TRUNCATE users, matches, balls, predictions, chat_messages, commentary_cache, summaries, push_subscriptions CASCADE');
const { start } = await import('../server/src/app.js');

let server, url, admin, fan;
const call = async (path, { body, token, method } = {}) => {
  const res = await fetch(url + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const simulate = (count, extra) => call('/api/matches/demo/simulate', { token: admin, body: { count, ...extra } });
const connect = (query) => {
  const ws = new WebSocket(`${url.replace('http', 'ws')}/ws?matchId=demo${query}`);
  const messages = [];
  ws.on('message', (d) => messages.push(JSON.parse(d)));
  return { ws, messages, balls: () => messages.filter((m) => m.type === 'ball').map((m) => m.seq) };
};
const until = async (check, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

before(async () => {
  server = await start({ port: 0 });
  url = `http://localhost:${server.port}`;
  admin = (await call('/api/auth/login', { body: { email: 'admin@test.dev', password: 'admin-pass-1' } })).body.token;
});
after(async () => { await server.stop(); fake.close(); });

test('health', async () => assert.deepEqual((await call('/api/health')).body, { status: 'ok' }));

test('signup, login and server-side roles', async () => {
  const signup = await call('/api/auth/signup', { body: { email: 'Fan@test.dev', password: 'secret12', name: 'Fan', role: 'admin' } });
  assert.equal(signup.status, 201);
  assert.equal(signup.body.user.role, 'fan');
  fan = signup.body.token;
  assert.equal((await call('/api/auth/signup', { body: { email: 'fan@test.dev', password: 'secret12', name: 'x' } })).status, 409);
  assert.equal((await call('/api/auth/login', { body: { email: 'fan@test.dev', password: 'nope00' } })).status, 401);
  assert.equal((await call('/api/matches/demo/simulate', { token: fan, body: {} })).status, 403);
  assert.equal((await call('/api/matches/demo/simulate', { body: {} })).status, 401);
  assert.equal((await call('/api/matches/demo/chat', { token: `${fan}x`, body: { text: 'hi' } })).status, 401);
});

test('predictions: one per over, locked once it starts, scored after it', async () => {
  const predict = (over, bucket = '6-10') => call('/api/matches/demo/predictions', { token: fan, body: { innings: 1, over, bucket } });
  assert.equal((await predict(1)).status, 201);
  assert.equal((await predict(1, '11+')).status, 409, 'no double prediction');
  await simulate(1);
  assert.equal((await predict(1)).status, 409, 'locked');
  assert.equal((await predict(9)).status, 409, 'only the next over');
  assert.equal((await predict(2, 'lots')).status, 400);
  await simulate(20); // comfortably finishes over 1
  const mine = (await call('/api/matches/demo/predictions/mine', { token: fan })).body.predictions[0];
  assert.equal(mine.status, 'scored');
  const board = (await call('/api/matches/demo/leaderboard')).body.leaderboard;
  assert.equal(board[0].points, mine.points);
});

test('balls since returns every later ball in order', async () => {
  const all = (await call('/api/matches/demo/balls?since=0')).body.balls;
  assert.deepEqual(all.map((b) => b.seq), all.map((_, i) => i + 1));
  assert.equal((await call(`/api/matches/demo/balls?since=${all.length - 3}`)).body.balls.length, 3);
  assert.equal((await call('/api/matches/demo/balls?since=abc')).status, 400);
  assert.equal((await call('/api/matches/none/balls')).status, 404);
});

test('websocket replays missed balls before live ones, with no gaps or repeats', async () => {
  const first = connect('&since=0');
  await until(() => first.messages.length > 5);
  const seen = first.balls().at(-1);
  first.ws.close();
  await simulate(5);
  const writing = simulate(10); // balls arriving while the replay runs
  const again = connect(`&since=${seen}`);
  await writing;
  await until(() => again.balls().at(-1) === seen + 15);
  assert.deepEqual(again.balls(), Array.from({ length: 15 }, (_, i) => seen + 1 + i));
  again.ws.close();
});

test('concurrent admin writes still give unique, gapless seq in order on the socket', async () => {
  const client = connect('');
  await until(() => client.messages.length);
  const from = client.messages[0].lastSeq;
  await Promise.all([simulate(5), simulate(5), simulate(5)]);
  await until(() => client.balls().length === 15);
  assert.deepEqual(client.balls(), Array.from({ length: 15 }, (_, i) => from + 1 + i));
  client.ws.close();
});

test('AI commentary follows the ball and is upgraded by the model', async () => {
  const client = connect('');
  await until(() => client.messages.length);
  await simulate(1);
  await until(() => client.balls().length === 1);
  const [seq] = client.balls();
  const isAi = (m) => m.type === 'commentary' && m.ballSeq === seq && m.source === 'ai';
  await until(() => client.messages.some(isAi));
  const ball = client.messages.findIndex((m) => m.type === 'ball' && m.seq === seq);
  assert.ok(ball < client.messages.findIndex(isAi), 'the ball never waits for commentary');
  client.ws.close();
});

test('chat: delivered live, moderated with 422, limited to 5 per 10 seconds', async () => {
  const client = connect('');
  await until(() => client.messages.length);
  const say = (text) => call('/api/matches/demo/chat', { token: fan, body: { text } });
  assert.equal((await say('come on Falcons')).status, 201);
  await until(() => client.messages.some((m) => m.type === 'chat'));
  assert.equal((await say('you chutiya')).status, 422);
  assert.equal((await say('only an idiot bats like that')).status, 422, 'caught by the model');
  assert.equal((await say('four')).status, 201);
  assert.equal((await say('five')).status, 201);
  assert.equal((await say('six')).status, 429);
  client.ws.close();
});

test('ask answers from data and refuses the rest', async () => {
  const ask = (question) => call('/api/matches/demo/ask', { body: { question } });
  assert.match((await ask('Who is leading the run chart?')).body.answer, /top scorer/);
  assert.match((await ask('Who will win?')).body.answer, /can't answer/);
  assert.match((await ask('What is the meaning of life?')).body.answer, /can't answer/);
});

test('innings end stores a summary and rejects invented numbers', async () => {
  // Bowl in small steps and stop at the first summary, before a new match can start.
  let card = (await call('/api/matches/demo/scorecard')).body;
  for (let i = 0; i < 60 && !card.summaries.length; i++) {
    await simulate(12);
    await new Promise((r) => setTimeout(r, 100));
    card = (await call('/api/matches/demo/scorecard')).body;
  }
  assert.ok(card.summaries.length, 'a summary exists');
  assert.equal(card.summaries[0].highlights.length, 3);
  assert.equal(card.summaries[0].source, 'template');
});

test('push rejects endpoints that are not push services', async () => {
  const res = await call('/api/matches/demo/push', { body: { endpoint: 'https://169.254.169.254/x', keys: { p256dh: 'a', auth: 'b' } } });
  assert.equal(res.status, 400);
});
