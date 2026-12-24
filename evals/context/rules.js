'use strict';

// The decision rules of PLAN.md, and a simulation of how often each outcome comes up.
// It makes no network call. Run: node evals/context/rules.js
//
// The simulation draws every answer on its own. Real errors cluster in a text or a job, so real
// outcomes will vary more than this.

const { mulberry32 } = require('../../tools/e2/stats.js');

// Stage 1. Each value counts items: exact right of 216, facts right of 108, and invented of 108.
const EXTRA = { exact: 4, facts: 4, invented: 4 };
function stage1Verdict(text, image, tokensSaved) {
  if (tokensSaved < 0.4) return 'NOT USABLE';
  const over = [(text.exact - image.exact) / EXTRA.exact, (text.facts - image.facts) / EXTRA.facts, (image.invented - text.invented) / EXTRA.invented];
  const worst = Math.max(...over);
  if (worst <= 1) return 'USABLE';
  return worst <= 2 ? 'UNCLEAR' : 'NOT USABLE';
}

// Stage 2, for 1 model. right counts answers of 120, saved is the share of tokens saved against the
// full history. The first line that fits decides.
const FEWER = 4;
const BETTER = 6;
const ROOM = 0.4;
const SIMPLE = ['compaction', 'notes'];
const CANDIDATES = ['lookup', 'images'];
function stage2Verdict(right, saved) {
  const good = (a) => a in right && right[a] >= right.full - FEWER && saved[a] >= ROOM;
  const simple = SIMPLE.filter(good);
  const best = simple.length ? Math.max(...simple.map((a) => right[a])) + BETTER : -Infinity;
  if (CANDIDATES.some((a) => good(a) && right[a] >= best)) return 'CONTINUE';
  return simple.length ? 'USE WHAT EXISTS' : 'STOP';
}

function main() {
  const rng = mulberry32(1);
  const SIMS = 20000;
  const draw = (n, p) => {
    let k = 0;
    for (let i = 0; i < n; i++) if (rng() < p) k++;
    return k;
  };
  const show = (label, one) => {
    const n = {};
    for (let i = 0; i < SIMS; i++) {
      const v = one();
      n[v] = (n[v] || 0) + 1;
    }
    console.log(`  ${label}: ` + Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${k} ${((100 * x) / SIMS).toFixed(0)}%`).join(', '));
  };
  const reads = (exact, facts, invented) => ({ exact: draw(216, exact), facts: draw(108, facts), invented: draw(108, invented) });
  console.log('Stage 1: true rates of exact strings right, facts right and invented answers');
  show('image as good as text (99%, 97%, 3%)', () => stage1Verdict(reads(0.99, 0.97, 0.03), reads(0.99, 0.97, 0.03), 0.6));
  show('image 5 points worse on exact strings', () => stage1Verdict(reads(0.99, 0.97, 0.03), reads(0.94, 0.97, 0.03), 0.6));
  show('image 10 points worse on exact strings', () => stage1Verdict(reads(0.99, 0.97, 0.03), reads(0.89, 0.97, 0.03), 0.6));
  console.log('Stage 2: true rates of right answers for full history, compaction, notes, and notes with lookup');
  const saved = { compaction: 0.75, notes: 0.95, lookup: 0.78 };
  for (const [f, c, n, l] of [[0.95, 0.95, 0.75, 0.95], [0.95, 0.91, 0.75, 0.95], [0.95, 0.85, 0.75, 0.95], [0.95, 0.75, 0.7, 0.85]]) {
    show([f, c, n, l].map((x) => `${100 * x}%`).join(', '), () => stage2Verdict({ full: draw(120, f), compaction: draw(120, c), notes: draw(120, n), lookup: draw(120, l) }, saved));
  }
}

module.exports = { stage1Verdict, stage2Verdict };
if (require.main === module) main();
