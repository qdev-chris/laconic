'use strict';

// The decision rules of PLAN.md, and a simulation of how often each outcome comes up.
// It makes no network call. Run: node evals/context/rules.js
//
// The simulation draws every answer on its own. Real errors cluster in a text or a job, so real
// outcomes will vary more than this.

const { mulberry32 } = require('../../tools/e2/stats.js');

// Stage 1. Each value counts items. In the made-up set: exact right of 216, facts right of 108,
// worked answers right of 108, and invented of 108. A setting may be this many answers worse than text.
const EXTRA = { exact: 4, facts: 4, worked: 4, invented: 4 };
const OF = { exact: 216, facts: 108, worked: 108, invented: 108 };
// No mark is under 3. A mark of 1 in 36 answers is missed by chance too often: with it, a reader as
// good as text passed both sets 60% of the time in the simulation below.
const LEAST = 3;
// The marks of a set with other counts: the same share of its answers, rounded, and at least LEAST. A
// kind that the set does not ask has no mark. The real set has 72, 36 and 36 answers. Its share would
// be 1 for each kind, so each of its marks is 3.
function marksFor(counts) {
  return Object.fromEntries(Object.keys(EXTRA).filter((k) => counts[k] > 0).map((k) => [k, Math.max(LEAST, Math.round((EXTRA[k] * counts[k]) / OF[k]))]));
}
// The verdict of 1 image setting on 1 set of texts. Without marks it is the rule as first written,
// which has no worked answers.
function stage1Verdict(text, image, tokensSaved, marks = { exact: EXTRA.exact, facts: EXTRA.facts, invented: EXTRA.invented }) {
  if (tokensSaved < 0.4) return 'NOT USABLE';
  const over = Object.keys(marks).map((k) => (k === 'invented' ? image[k] - text[k] : text[k] - image[k]) / marks[k]);
  const worst = Math.max(...over);
  if (worst <= 1) return 'USABLE';
  return worst <= 2 ? 'UNCLEAR' : 'NOT USABLE';
}
// A setting over both sets: usable only when it is usable on each, and unclear when no set rules it out.
function stage1Overall(verdicts) {
  if (verdicts.every((v) => v === 'USABLE')) return 'USABLE';
  return verdicts.includes('NOT USABLE') ? 'NOT USABLE' : 'UNCLEAR';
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
  const draw = (n, p, from = rng) => {
    let k = 0;
    for (let i = 0; i < n; i++) if (from() < p) k++;
    return k;
  };
  const rate = (one) => {
    const n = {};
    for (let i = 0; i < SIMS; i++) {
      const v = one();
      n[v] = (n[v] || 0) + 1;
    }
    return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${k} ${((100 * x) / SIMS).toFixed(0)}%`).join(', ');
  };
  const show = (label, one) => console.log(`  ${label}: ${rate(one)}`);
  const MADE = { exact: 216, facts: 108, worked: 108, invented: 108 };
  const REAL = { exact: 72, facts: 36, invented: 36 };
  // rates: the true share of exact strings, facts and worked answers right, and of invented answers.
  // The first rule and stage 2 draw from the first stream, in the order they always had, so their
  // figures in PLAN.md do not move. Everything added on 2026-12-26 draws from a second stream.
  let stream = rng;
  const reads = (n, r) => Object.fromEntries(Object.keys(n).map((k) => [k, draw(n[k], r[k], stream)]));
  const text = { exact: 0.99, facts: 0.97, worked: 0.97, invented: 0.03 };
  const one = (n, r, marks = marksFor(n)) => stage1Verdict(reads(n, text), reads(n, r), 0.6, marks);
  const { worked: _, ...FIRST } = MADE;
  const cases = [['image as good as text', text], ['image 5 points worse on exact strings', { ...text, exact: 0.94 }], ['image 10 points worse on exact strings', { ...text, exact: 0.89 }]];
  const first = cases.map(([, r]) => rate(() => one(FIRST, r)));
  stream = mulberry32(2);
  console.log('Stage 1: true rates for text are 99% of exact strings, 97% of facts and of worked answers right, and 3% invented');
  cases.forEach(([label, r], i) => {
    console.log(` ${label}`);
    console.log(`  the rule as first written, 36 made-up texts with 12 questions: ${first[i]}`);
    show('made-up set, with worked answers', () => one(MADE, r));
    show(`real set, each mark ${LEAST}`, () => one(REAL, r));
    show('both sets', () => stage1Overall([one(MADE, r), one(REAL, r)]));
    for (const m of [1, 2]) show(`both sets, if each mark of the real set were ${m} (not applied)`, () => stage1Overall([one(MADE, r), one(REAL, r, { exact: m, facts: m, invented: m })]));
  });
  stream = rng;
  console.log('Stage 2: true rates of right answers for full history, compaction, notes, and notes with lookup');
  const saved = { compaction: 0.75, notes: 0.95, lookup: 0.78 };
  for (const [f, c, n, l] of [[0.95, 0.95, 0.75, 0.95], [0.95, 0.91, 0.75, 0.95], [0.95, 0.85, 0.75, 0.95], [0.95, 0.75, 0.7, 0.85]]) {
    show([f, c, n, l].map((x) => `${100 * x}%`).join(', '), () => stage2Verdict({ full: draw(120, f), compaction: draw(120, c), notes: draw(120, n), lookup: draw(120, l) }, saved));
  }
}

module.exports = { stage1Verdict, stage1Overall, marksFor, stage2Verdict };
if (require.main === module) main();
