// Ball simulator: picks a delivery using roughly T20-like probabilities.
const TABLE = [
  [30, { runsBat: 0 }],
  [33, { runsBat: 1 }],
  [8, { runsBat: 2 }],
  [1, { runsBat: 3 }],
  [11, { runsBat: 4 }],
  [6, { runsBat: 6 }],
  [3.5, { extraType: 'wide', extraRuns: 1 }],
  [0.8, { extraType: 'noball', extraRuns: 1, runsBat: 1 }],
  [0.7, { extraType: 'legbye', extraRuns: 1 }],
  [0.4, { extraType: 'bye', extraRuns: 1 }],
  [1.8, { wicket: 'caught' }],
  [1.1, { wicket: 'bowled' }],
  [0.6, { wicket: 'lbw' }],
  [0.3, { wicket: 'run out' }],
  [0.2, { wicket: 'stumped' }],
];
const TOTAL = TABLE.reduce((s, [w]) => s + w, 0);

export function randomDelivery(random = Math.random) {
  let r = random() * TOTAL;
  for (const [weight, delivery] of TABLE) {
    r -= weight;
    if (r < 0) return { ...delivery };
  }
  return { runsBat: 0 };
}
