// One line per ball. The template line is ready instantly; the AI line replaces it.
// AI lines are written from (batter, bowler, outcome) only, so they are safe to cache
// and reuse, which is what makes a 24x7 demo fit inside a free LLM quota.
import { config } from './config.js';
import { query } from './db.js';
import { publish, redis } from './bus.js';
import { complete, llmEnabled, numbersGrounded, parseJson } from './llm.js';
import { watchers } from './hub.js';

export function outcome(b) {
  if (b.wicket) return `OUT, ${b.wicket}`;
  if (b.extraType === 'wide') return 'wide';
  if (b.extraType === 'noball') return `no-ball plus ${b.runsBat} off the bat`;
  if (b.extraType) return `${b.extraRuns} ${b.extraType === 'bye' ? 'bye' : 'leg bye'}`;
  if (b.runsBat === 4) return 'FOUR';
  if (b.runsBat === 6) return 'SIX';
  return b.runsBat === 0 ? 'no run' : `${b.runsBat} run${b.runsBat > 1 ? 's' : ''}`;
}

export function templateLine(b) {
  const lead = `${b.bowler} to ${b.batter}`;
  if (b.wicket === 'run out') return `${lead}, OUT! ${b.batter} is run out.`;
  if (b.wicket) return `${lead}, OUT! ${b.batter} is ${b.wicket}.`;
  if (b.runsBat === 4 && !b.extraType) return `${lead}, FOUR! Finds the rope.`;
  if (b.runsBat === 6 && !b.extraType) return `${lead}, SIX! All the way over the boundary.`;
  return `${lead}, ${outcome(b)}.`;
}

export const cacheKey = (b) => [b.bowler, b.batter, outcome(b)].join('|');

const SYSTEM = `You are a lively TV cricket commentator. For each delivery write ONE line of at most 20 words.
Use only the bowler, batter and outcome given. Never mention scores, totals, milestones, overs, fielders,
field positions or past events. Do not write any number that is not in the outcome.
Reply with JSON only: {"lines":["...", "..."]} in the same order as the input.`;

const pending = new Map(); // key -> { ball, seqs: [{matchId, seq}] }
let used = { day: '', count: 0 };
let timer;

async function apply(matchId, seq, text, source) {
  await query('UPDATE balls SET commentary=$3, commentary_source=$4 WHERE match_id=$1 AND seq=$2', [matchId, seq, text, source]);
  await publish(matchId, { type: 'commentary', ballSeq: seq, text, source });
}

export async function onNewBall({ msg }) {
  const key = cacheKey(msg);
  const [hit] = await query('SELECT text FROM commentary_cache WHERE key=$1', [key]);
  if (hit) return apply(msg.matchId, msg.seq, hit.text, 'ai');
  await apply(msg.matchId, msg.seq, templateLine(msg), 'template');
  // Only spend quota when somebody is watching. With several instances the fans may be
  // connected elsewhere, so assume they are.
  if (llmEnabled() && (watchers(msg.matchId) > 0 || redis())) {
    const entry = pending.get(key) || { ball: msg, targets: [] };
    entry.targets.push({ matchId: msg.matchId, seq: msg.seq });
    pending.set(key, entry);
    if (pending.size > 24) pending.delete(pending.keys().next().value);
  }
}

export async function flush() {
  const day = new Date().toISOString().slice(0, 10);
  if (used.day !== day) used = { day, count: 0 };
  if (!pending.size || used.count >= config.llm.commentaryPerDay) return;
  const batch = [...pending.entries()].slice(0, 8);
  batch.forEach(([k]) => pending.delete(k));
  used.count += 1;
  const input = batch.map(([, { ball }]) => ({ bowler: ball.bowler, batter: ball.batter, outcome: outcome(ball) }));
  const reply = parseJson(await complete(SYSTEM, JSON.stringify(input), { priority: 'low', timeoutMs: 8000, maxTokens: 1200 }));
  if (!Array.isArray(reply?.lines) || reply.lines.length !== batch.length) return;
  for (const [i, [key, { targets }]] of batch.entries()) {
    const line = String(reply.lines[i]).trim();
    if (!line || line.length > 200 || !numbersGrounded(line, input[i])) continue;
    await query('INSERT INTO commentary_cache VALUES ($1,$2) ON CONFLICT DO NOTHING', [key, line]);
    for (const t of targets) await apply(t.matchId, t.seq, line, 'ai');
  }
}

export function startCommentary() {
  timer = setInterval(() => flush().catch((e) => console.error('commentary:', e.message)), config.llm.commentaryEveryMs);
  return () => { clearInterval(timer); pending.clear(); };
}
