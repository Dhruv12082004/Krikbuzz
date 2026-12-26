// Innings summary: highlights are computed from the data; the model only writes the headline.
import { query } from './db.js';
import { publish } from './bus.js';
import { complete, numbersGrounded, parseJson } from './llm.js';
import { oversText } from './engine.js';

export function facts(state, inningsNo, balls) {
  const inn = state.innings[inningsNo - 1];
  const bat = [...inn.batters].sort((a, b) => b.runs - a.runs)[0];
  const bowl = [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const overs = new Map();
  for (const b of balls) overs.set(b.over, (overs.get(b.over) || 0) + b.runs);
  const [bigOver, bigRuns] = [...overs].sort((a, b) => b[1] - a[1])[0];
  return {
    headline: `${inn.battingTeam} finished on ${inn.runs}/${inn.wickets} in ${oversText(inn.legalBalls)} overs.`
      + (inningsNo === 2 && state.result ? ` ${state.result}.` : ''),
    highlights: [
      `${bat.name} top-scored with ${bat.runs} off ${bat.balls} balls.`,
      `${bowl.name} returned ${bowl.wickets}/${bowl.runs} in ${oversText(bowl.balls)} overs.`,
      `Over ${bigOver} was the most expensive, going for ${bigRuns} runs.`,
    ],
  };
}

const SYSTEM = `Write a two-sentence cricket innings summary using only the facts given.
Do not add any number, name or event that is not in the facts. Reply with JSON only: {"summary":"..."}`;

export async function onInningsEnd({ msg, state, inningsEnded }) {
  if (!inningsEnded) return;
  const rows = await query('SELECT data FROM balls WHERE match_id=$1 AND cycle=$2 AND innings=$3 ORDER BY seq',
    [msg.matchId, msg.cycle, inningsEnded]);
  const base = facts(state, inningsEnded, rows.map((r) => r.data));
  const reply = parseJson(await complete(SYSTEM, JSON.stringify(base), { timeoutMs: 8000, maxTokens: 700 }));
  const ai = typeof reply?.summary === 'string' && numbersGrounded(reply.summary, base) ? reply.summary : null;
  const data = { cycle: msg.cycle, innings: inningsEnded, ...base, summary: ai || base.headline, source: ai ? 'ai' : 'template' };
  await query('INSERT INTO summaries VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [msg.matchId, msg.cycle, inningsEnded, JSON.stringify(data)]);
  await publish(msg.matchId, { type: 'summary', ...data });
}
