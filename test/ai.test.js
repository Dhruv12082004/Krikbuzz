import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDelivery, newMatch } from '../server/src/engine.js';
import { answer, REFUSAL, ruleIntent } from '../server/src/ask.js';
import { localVerdict } from '../server/src/moderation.js';
import { numbersGrounded } from '../server/src/llm.js';

let state = newMatch();
const balls = [];
for (const d of [{ runsBat: 4 }, { runsBat: 6 }, { runsBat: 1 }, { wicket: 'bowled' }, { extraType: 'wide' }, { runsBat: 0 }, { runsBat: 2 }]) {
  const out = applyDelivery(state, d);
  state = out.state;
  balls.push(out.ball);
}
const ask = (q) => answer(ruleIntent(q), state, balls);

test('answers come from the data', () => {
  assert.match(ask('Who is the top scorer?'), /Aarav Rathore \(11 runs off 3 balls\)/);
  assert.match(ask('What is the score?'), /14\/1 in 1\.0 overs/);
  assert.match(ask('How many sixes?'), /^1 six hit/);
  assert.match(ask('What happened in the last over?'), /14 runs, 1 wicket/);
  assert.match(ask('How many runs has Rathore scored?'), /Aarav Rathore has 11 runs/);
});

test('refuses what the data cannot answer', () => {
  for (const q of ['Who will win?', "What is Rathore's career average?", 'How is the pitch?', 'Tell me a joke', 'Top scorer in IPL history?']) {
    assert.equal(ask(q), REFUSAL, q);
  }
  assert.match(ask('What is the score in the second innings?'), /not started/);
});

test('local moderation blocks disguised abuse and leaves cricket talk alone', () => {
  for (const bad of ['you are a chutiya', 'f u c k this', 'fuuuuck', 'sh1t umpire', 'go die', 'kill yourself']) assert.equal(localVerdict(bad), false, bad);
  for (const ok of ['what a SIX!', 'That was a killer yorker', 'Scunthorpe fans here', 'need 10 off 6', 'bowler is rubbish today']) assert.equal(localVerdict(ok), true, ok);
});

test('AI lines with made-up numbers are rejected', () => {
  assert.equal(numbersGrounded('Rathore takes 2 runs', { outcome: '2 runs' }), true);
  assert.equal(numbersGrounded('That is his 50!', { outcome: '2 runs' }), false);
});
