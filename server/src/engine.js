// Pure cricket scoring rules. No I/O, so every rule is unit testable.
import { TEAMS, BOWLING_ORDER } from './teams.js';

export const OVERS = 20;
const BOWLER_WICKETS = new Set(['bowled', 'caught', 'lbw', 'stumped']);

const newBatter = (name) => ({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null });
const newBowler = (name) => ({ name, balls: 0, runs: 0, wickets: 0 });

function newInnings(number, battingIdx) {
  const batting = TEAMS[battingIdx];
  return {
    number,
    battingTeam: batting.name,
    bowlingTeam: TEAMS[1 - battingIdx].name,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    batters: [newBatter(batting.players[0]), newBatter(batting.players[1])],
    striker: 0,
    nonStriker: 1,
    bowlers: [],
    currentOver: null, // { over, runs, balls: ['1','W',...], legal }
    complete: false,
  };
}

export function newMatch(cycle = 1) {
  return { cycle, innings: [newInnings(1, 0)], status: 'live', result: null };
}

export const oversText = (legalBalls) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
export const runRate = (runs, legalBalls) =>
  legalBalls ? Math.round((runs * 600) / legalBalls) / 100 : 0;

export const currentInnings = (state) => state.innings[state.innings.length - 1];

export function bowlerFor(innings, over) {
  const team = TEAMS.find((t) => t.name === innings.bowlingTeam);
  return team.players[BOWLING_ORDER[over - 1]];
}

/** The next over that has not started yet: the only one open for predictions. */
export function nextOver(state) {
  const inn = currentInnings(state);
  if (state.status === 'complete') return { cycle: state.cycle + 1, innings: 1, over: 1 };
  const started = inn.currentOver ? inn.currentOver.over : Math.floor(inn.legalBalls / 6);
  if (started < OVERS) return { cycle: state.cycle, innings: inn.number, over: started + 1 };
  if (inn.number === 1) return { cycle: state.cycle, innings: 2, over: 1 };
  return { cycle: state.cycle + 1, innings: 1, over: 1 };
}

const symbol = (d) => {
  if (d.wicket) return 'W';
  if (d.extraType === 'wide') return `${d.extraRuns > 1 ? d.extraRuns : ''}wd`;
  if (d.extraType === 'noball') return `${d.runsBat || ''}nb`;
  if (d.extraType === 'bye') return `${d.extraRuns}b`;
  if (d.extraType === 'legbye') return `${d.extraRuns}lb`;
  return String(d.runsBat);
};

/**
 * Apply one delivery: { runsBat, extraType, extraRuns, wicket }.
 * Returns the new state plus everything derived about that ball.
 * A finished match starts the next cycle, so the demo loops forever.
 */
export function applyDelivery(prev, d) {
  const state = prev.status === 'complete' ? newMatch(prev.cycle + 1) : structuredClone(prev);
  let inn = currentInnings(state);
  if (inn.complete) {
    inn = newInnings(2, 1);
    state.innings.push(inn);
  }

  const overNo = Math.floor(inn.legalBalls / 6) + 1;
  if (!inn.currentOver || inn.currentOver.over !== overNo) {
    inn.currentOver = { over: overNo, runs: 0, legal: 0, balls: [] };
  }
  const bowlerName = bowlerFor(inn, overNo);
  let bowler = inn.bowlers.find((b) => b.name === bowlerName);
  if (!bowler) inn.bowlers.push((bowler = newBowler(bowlerName)));

  const extraType = d.extraType || null;
  const extraRuns = extraType ? d.extraRuns ?? 1 : 0;
  const runsBat = extraType === 'wide' || extraType === 'bye' || extraType === 'legbye' ? 0 : d.runsBat || 0;
  const legal = extraType !== 'wide' && extraType !== 'noball';
  // Keep impossible dismissals out: only a run out can happen off a wide or no-ball.
  const wicket = d.wicket && (legal || d.wicket === 'run out') ? d.wicket : null;
  const total = runsBat + extraRuns;
  const striker = inn.batters[inn.striker];
  const strikerName = striker.name;
  const nonStrikerName = inn.batters[inn.nonStriker].name;

  inn.runs += total;
  inn.extras += extraRuns;
  striker.runs += runsBat;
  if (extraType !== 'wide') striker.balls += 1;
  if (runsBat === 4) striker.fours += 1;
  if (runsBat === 6) striker.sixes += 1;
  if (extraType !== 'bye' && extraType !== 'legbye') bowler.runs += total;
  if (legal) {
    inn.legalBalls += 1;
    bowler.balls += 1;
    inn.currentOver.legal += 1;
  }
  inn.currentOver.runs += total;
  const sym = symbol({ runsBat, extraType, extraRuns, wicket });
  inn.currentOver.balls.push(sym);

  // Runs physically run decide who is on strike (the 1-run penalty is not run).
  const ran = extraType === 'wide' || extraType === 'noball' ? runsBat + extraRuns - 1 : total;
  if (ran % 2 === 1 && ran < 6) [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];

  if (wicket) {
    inn.wickets += 1;
    if (BOWLER_WICKETS.has(wicket)) bowler.wickets += 1;
    striker.out = BOWLER_WICKETS.has(wicket) ? `${wicket} b ${bowlerName}` : wicket;
    const outIdx = inn.batters.indexOf(striker);
    if (inn.wickets < 10) {
      const team = TEAMS.find((t) => t.name === inn.battingTeam);
      inn.batters.push(newBatter(team.players[inn.batters.length]));
      const incoming = inn.batters.length - 1;
      if (inn.striker === outIdx) inn.striker = incoming;
      else inn.nonStriker = incoming;
    }
  }

  const overComplete = legal && inn.legalBalls % 6 === 0;
  if (overComplete) [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];

  const target = inn.number === 2 ? state.innings[0].runs + 1 : null;
  const chased = target !== null && inn.runs >= target;
  inn.complete = inn.wickets >= 10 || inn.legalBalls >= OVERS * 6 || chased;
  const overFinished = overComplete || inn.complete;
  const finishedOver = overFinished
    ? { cycle: state.cycle, innings: inn.number, over: overNo, runs: inn.currentOver.runs }
    : null;

  if (inn.complete && inn.number === 2) {
    state.status = 'complete';
    const first = state.innings[0];
    if (chased) state.result = `${inn.battingTeam} won by ${10 - inn.wickets} wickets`;
    else if (inn.runs === first.runs) state.result = 'Match tied';
    else state.result = `${first.battingTeam} won by ${first.runs - inn.runs} runs`;
  }

  const legalInOver = inn.currentOver.legal;
  const ball = {
    cycle: state.cycle,
    innings: inn.number,
    over: overNo,
    ball: legalInOver,
    label: `${overNo - 1}.${legalInOver}`,
    batter: strikerName,
    nonStriker: nonStrikerName,
    bowler: bowlerName,
    runsBat,
    extraType,
    extraRuns,
    runs: total,
    legal,
    wicket,
    symbol: sym,
  };
  if (overFinished) inn.currentOver = null;
  return { state, ball, finishedOver, inningsEnded: inn.complete ? inn.number : null };
}

/** Compact score snapshot sent with every ball. */
export function scoreboard(state) {
  const inn = currentInnings(state);
  const target = inn.number === 2 ? state.innings[0].runs + 1 : null;
  const ballsLeft = OVERS * 6 - inn.legalBalls;
  const need = target === null ? null : Math.max(target - inn.runs, 0);
  const bowlerName = inn.currentOver ? bowlerFor(inn, inn.currentOver.over) : inn.bowlers.at(-1)?.name;
  return {
    cycle: state.cycle,
    status: state.status,
    result: state.result,
    innings: inn.number,
    battingTeam: inn.battingTeam,
    bowlingTeam: inn.bowlingTeam,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: oversText(inn.legalBalls),
    legalBalls: inn.legalBalls,
    runRate: runRate(inn.runs, inn.legalBalls),
    target,
    need,
    ballsLeft,
    requiredRate: need && ballsLeft && !inn.complete ? runRate(need, ballsLeft) : null,
    firstInnings:
      inn.number === 2
        ? { team: state.innings[0].battingTeam, runs: state.innings[0].runs, wickets: state.innings[0].wickets }
        : null,
    batters: inn.complete
      ? []
      : [inn.striker, inn.nonStriker].map((i, k) => ({ ...inn.batters[i], onStrike: k === 0 })),
    bowler: inn.bowlers.find((b) => b.name === bowlerName) || null,
    thisOver: inn.currentOver ? inn.currentOver.balls : [],
    nextOver: nextOver(state),
  };
}
