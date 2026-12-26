import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDelivery, newMatch, nextOver, scoreboard } from '../server/src/engine.js';
import { bucketFor, pointsFor } from '../server/src/scoring.js';

const play = (deliveries, state = newMatch()) => {
  let last;
  for (const d of deliveries) { last = applyDelivery(state, d); state = last.state; }
  return { state, ...last };
};
const dots = (n) => Array(n).fill({ runsBat: 0 });

test('wides and no-balls score but do not count towards the over', () => {
  const { state } = play([{ extraType: 'wide' }, { extraType: 'noball', runsBat: 4 }, { runsBat: 1 }]);
  const s = scoreboard(state);
  assert.equal(s.runs, 7);
  assert.equal(s.overs, '0.1');
  assert.deepEqual(s.thisOver, ['wd', '4nb', '1']);
});

test('byes count for the team but not the batter or bowler', () => {
  const { state } = play([{ extraType: 'bye', extraRuns: 2 }]);
  const inn = state.innings[0];
  assert.equal(inn.runs, 2);
  assert.equal(inn.batters[0].runs, 0);
  assert.equal(inn.bowlers[0].runs, 0);
});

test('strike rotates on odd runs and at the end of the over', () => {
  assert.equal(play([{ runsBat: 1 }]).state.innings[0].striker, 1);
  assert.equal(play(dots(6)).state.innings[0].striker, 1);
  assert.equal(play([...dots(5), { runsBat: 1 }]).state.innings[0].striker, 0);
});

test('run rate uses legal balls', () => {
  assert.equal(scoreboard(play([{ runsBat: 4 }, { runsBat: 6 }, ...dots(7)]).state).runRate, 6.67);
});

test('run outs are not credited to the bowler; no bowled off a wide', () => {
  const inn = play([{ wicket: 'run out' }, { extraType: 'wide', wicket: 'bowled' }]).state.innings[0];
  assert.equal(inn.wickets, 1);
  assert.equal(inn.bowlers[0].wickets, 0);
});

test('ten wickets end the innings, then the second innings starts', () => {
  const first = play(Array(10).fill({ wicket: 'bowled' }));
  assert.equal(first.inningsEnded, 1);
  assert.deepEqual(first.finishedOver, { cycle: 1, innings: 1, over: 2, runs: 0 });
  assert.equal(play([{ runsBat: 1 }], first.state).ball.innings, 2);
});

test('a chase ends the match and the next ball starts a new cycle', () => {
  const chase = play([{ runsBat: 6 }], play(Array(10).fill({ wicket: 'bowled' })).state);
  assert.equal(chase.state.status, 'complete');
  assert.match(chase.state.result, /won by 10 wickets/);
  assert.equal(play([{ runsBat: 0 }], chase.state).ball.cycle, 2);
});

test('the open prediction over is always the next one that has not started', () => {
  assert.deepEqual(nextOver(newMatch()), { cycle: 1, innings: 1, over: 1 });
  assert.equal(nextOver(play(dots(1)).state).over, 2);
  assert.equal(nextOver(play(dots(6)).state).over, 2);
  assert.equal(nextOver(play(dots(7)).state).over, 3);
});

test('a full match never lets a bowler exceed four overs', () => {
  const { state } = play(dots(120));
  assert.ok(state.innings[0].complete);
  assert.ok(state.innings[0].bowlers.every((b) => b.balls <= 24));
});

test('bucket scoring: 10 exact, 3 neighbouring, 0 otherwise', () => {
  assert.deepEqual([0, 5, 6, 10, 11].map(bucketFor), ['0-5', '0-5', '6-10', '6-10', '11+']);
  assert.equal(pointsFor('6-10', 8), 10);
  assert.equal(pointsFor('6-10', 2), 3);
  assert.equal(pointsFor('6-10', 14), 3);
  assert.equal(pointsFor('0-5', 14), 0);
});
