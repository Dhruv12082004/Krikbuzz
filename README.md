# Krikbuzz Live

A real-time cricket match centre: live scoreboard, ball-by-ball feed with AI commentary, over predictions,
leaderboard, moderated fan chat and "Ask the match". A built-in simulator keeps match `demo` live forever.
Teams and players are fictional.

**Live link:** _add after deploying_

## Run it
```bash
docker compose up --build          # http://localhost:3000
docker compose --profile scale up --build   # adds a second instance on :3001
```
Without Docker (Node 22 and Postgres needed, Redis optional):
```bash
npm ci && npm run build
cp .env.example .env               # then edit
node --env-file=.env server/src/index.js
```
Set `LLM_API_KEY` (a free Groq key works) to turn on the model. Without it everything still runs:
template commentary, keyword-based Ask, and local-filter moderation only.

## Deploy (Render + Neon, both have free plans)
1. Push this repo to GitHub.
2. Create a Postgres database on Neon and copy its connection string (keep `sslmode=require`).
3. In Render: New, Blueprint, pick the repo. Fill `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `LLM_API_KEY`.
4. Check it: `npm run loadtest -- https://YOUR-APP.onrender.com 50 60`

A free Render service sleeps when idle, so open the link (or use an uptime monitor on `/api/health`) before testing.
Running 24x7 writes about 35,000 balls a day. To fit a small database, only the newest 50,000 are kept
(about 1.4 days), pruned at each innings end. Set `RETAIN_BALLS=0` to keep everything. A database that bills
compute hours will also use them for as long as the simulator runs.

## Architecture
```
simulator (leader only) ─┐
admin /simulate ─────────┴─> record(): one Postgres transaction
                              lock match row → apply rules → insert ball seq+1 → score predictions
                                   │ commit
                                   ├─> bus (Redis pub/sub, or in-process) ─> WebSocket hub on each instance ─> fans
                                   └─> after the fact: commentary, innings summary, wicket push
```
| File in `server/src` | Job |
|---|---|
| `engine.js`, `scoring.js` | Cricket and prediction rules, pure functions |
| `matchService.js` | The single write path and simulator leader election |
| `hub.js` | Fan-out, replay and gap repair |
| `ask.js`, `commentary.js`, `moderation.js`, `summary.js`, `llm.js` | AI features and guardrails |
| `auth.js`, `api.js` | Sessions, roles, REST |

## API
| Route | Auth | Notes |
|---|---|---|
| `GET /api/health` | | |
| `POST /api/auth/signup`, `/login` | | returns `{token, user}` |
| `GET /api/matches`, `/:id`, `/:id/scorecard` | | `score.nextOver` is the over open for predictions |
| `GET /api/matches/:id/balls?since=` | | every retained ball after `since`, up to 5000 per call; `hasMore` says to ask again |
| `POST /api/matches/:id/predictions` | fan | `{innings, over, bucket}`; `over` counts from 1; 409 if locked or repeated |
| `GET /:id/leaderboard`, `/:id/chat` | optional | |
| `POST /:id/chat` | fan | 400 invalid, 422 moderated, 429 over 5 per 10 s |
| `POST /:id/ask` | optional | `{answer, asOfSeq}`; 10 per minute per user or IP |
| `POST /:id/simulate` | admin | `{count: 1-36, wicket?: true}` |

WebSocket `/ws?matchId=demo&since=<seq>`: first `hello`, then every `ball` after `since`, then live.
Without `since` it starts live. Other types: `commentary` (`ballSeq`), `chat`, `leaderboard`, `summary`.

## Design decisions
- **Order and replay.** `seq` is assigned under a row lock, so it has no gaps. Each socket remembers the last
  seq it was sent; a jump (lost pub/sub message, out-of-order publish) is filled from Postgres.
- **Prediction locking.** The same row lock covers predictions, so one cannot slip in after the first ball.
- **Loops.** `seq` rises forever; each new match is a new `cycle`. Scorecard and Ask cover the current cycle,
  the leaderboard accumulates.
- **Commentary** is sent after the ball, never before. The model sees only bowler, batter and outcome; lines
  containing other numbers are dropped. Lines are cached and requests batched to fit free quotas, so some
  balls show a template line (no AI tag), especially on a fresh database.
- **Ask** never lets the model write an answer. It only picks a question type; code computes the reply.
  The cost is a fixed set of question types; anything else is refused.
- **Moderation** is a word filter, then the model. If the model is down, messages that pass the filter are posted.
- **Roles** are read from the database on each request. Admins come only from `ADMIN_EMAIL`.

## Tests
```bash
createdb krikbuzz_test            # the tests empty this database
npm test                          # rules, AI guardrails, and the HTTP/WebSocket contract with a fake LLM
npm run loadtest -- http://localhost:3000 50 60
```

## Bonus features
Offline-capable PWA scorecard, web push on wickets (HTTPS required), voice Ask (browsers with speech recognition).
