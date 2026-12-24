'use strict';

// Simulates the relay experiment and prints how often each reading and each verdict of PLAN.md
// section 6 comes out. It makes no network call. Run: node evals/relay/power.js
//
// Assumptions, all guesses: on the logit scale, reports differ with a standard deviation of 0.7, claims
// in a report with 0.97, and the gain of the better format differs between claims with 0.4. For the
// verdicts, every format keeps 98% in the control, and no format turns more guesses into facts.

const stats = require('../../tools/e2/stats.js');
const { interval, gainVerdict, verdictOf } = require('../../tools/eval-relay.js');

const REPORTS = 40;
const CLAIMS = 9;
const SD = { report: 0.7, claim: 0.97, gain: 0.4 };
const SIMS = 1000;

const expit = (x) => 1 / (1 + Math.exp(-x));
const logit = (p) => Math.log(p / (1 - p));

function normal(rng) {
  return stats.normalQuantile(Math.min(1 - 1e-12, Math.max(1e-12, rng())));
}

// The shift on the logit scale that moves the average share by gain.
function shiftFor(base, gain) {
  const rng = stats.mulberry32(1);
  const draws = Array.from({ length: 4000 }, () => [logit(base) + SD.report * normal(rng) + SD.claim * normal(rng), SD.gain * normal(rng)]);
  const average = (h) => stats.mean(draws.map(([u, g]) => expit(u + g + h) - expit(u)));
  let lo = -4;
  let hi = 4;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (average(mid) < gain) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function simulate({ base, gain, runs, sims = SIMS, seed = 7 }) {
  const rng = stats.mulberry32(seed);
  const shift = shiftFor(base, gain);
  const seen = { BETTER: 0, 'NO USEFUL GAIN': 0, UNCLEAR: 0 };
  for (let k = 0; k < sims; k++) {
    const d = [];
    for (let i = 0; i < REPORTS; i++) {
      const report = SD.report * normal(rng);
      let diff = 0;
      for (let j = 0; j < CLAIMS; j++) {
        const u = logit(base) + report + SD.claim * normal(rng);
        const pa = expit(u);
        const pb = expit(u + shift + SD.gain * normal(rng));
        for (let m = 0; m < runs; m++) diff += (rng() < pb ? 1 : 0) - (rng() < pa ? 1 : 0);
      }
      d.push(diff / (CLAIMS * runs));
    }
    seen[gainVerdict(interval(d))] += 1;
  }
  return Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v / sims]));
}

// The logit that gives the average share p.
function centerFor(p) {
  const rng = stats.mulberry32(2);
  const draws = Array.from({ length: 4000 }, () => SD.report * normal(rng) + SD.claim * normal(rng));
  let lo = -6;
  let hi = 8;
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (stats.mean(draws.map((d) => expit(mid + d))) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// How often each verdict comes out when tagged English, JSON and hedged English keep the share others
// and Laconic keeps the share laconic, both as averages over claims.
function simulateVerdict({ others, laconic, runs, sims = SIMS, seed = 11 }) {
  const rng = stats.mulberry32(seed);
  const [cOthers, cLaconic, cControl] = [others, laconic, 0.98].map(centerFor);
  const seen = { SUPPORTED: 0, 'IDEA FAILS': 0, INCONCLUSIVE: 0, 'TOO EASY': 0 };
  for (let k = 0; k < sims; k++) {
    const rows = { laconic: [], tagged: [], json: [], hedged: [] };
    const start = { laconic: [], tagged: [], json: [] };
    for (let i = 0; i < REPORTS; i++) {
      const report = SD.report * normal(rng);
      const claims = Array.from({ length: CLAIMS }, () => report + SD.claim * normal(rng));
      const score = (center) => stats.mean(claims.map((u) => {
        const p = expit(center + u + SD.gain * normal(rng));
        let n = 0;
        for (let m = 0; m < runs; m++) n += rng() < p ? 1 : 0;
        return n / runs;
      }));
      for (const a of Object.keys(rows)) rows[a].push(score(a === 'laconic' ? cLaconic : cOthers));
      for (const a of Object.keys(start)) start[a].push(score(cControl));
    }
    const diff = (b) => interval(rows.laconic.map((x, i) => x - rows[b][i]));
    seen[verdictOf({
      vsTagged: diff('tagged'),
      vsJson: diff('json'),
      arms: Object.fromEntries(Object.entries(rows).map(([a, xs]) => [a, { kept: stats.mean(xs) }])),
      moreFacts: [],
      relayGain: ['tagged', 'json'].map((b) => interval(rows.laconic.map((x, i) => x - start.laconic[i] - (rows[b][i] - start[b][i])))),
    })] += 1;
  }
  return Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v / sims]));
}

module.exports = { simulate, simulateVerdict };

if (require.main === module) {
  console.log('base  gain  runs  better  no useful gain  unclear');
  for (const base of [0.65, 0.75, 0.85]) for (const gain of [0, 0.05, 0.1]) for (const runs of [1, 2, 3]) {
    const r = simulate({ base, gain, runs });
    const p = (x, w) => `${(100 * x).toFixed(0)}%`.padStart(w);
    console.log(`${base.toFixed(2)}  ${gain.toFixed(2)}  ${String(runs).padStart(4)}  ${p(r.BETTER, 6)}  ${p(r['NO USEFUL GAIN'], 14)}  ${p(r.UNCLEAR, 7)}`);
  }
  console.log('\nwhole verdict\nruns  others  Laconic  supported  idea fails  inconclusive  too easy');
  for (const runs of [1, 2, 3]) for (const [others, laconic] of [[0.75, 0.75], [0.75, 0.8], [0.75, 0.83], [0.75, 0.85], [0.85, 0.9]]) {
    const r = simulateVerdict({ others, laconic, runs });
    const p = (x, w) => `${(100 * x).toFixed(0)}%`.padStart(w);
    console.log(`${String(runs).padStart(4)}  ${others.toFixed(2).padStart(6)}  ${laconic.toFixed(2).padStart(7)}  ${p(r.SUPPORTED, 9)}  ${p(r['IDEA FAILS'], 10)}  ${p(r.INCONCLUSIVE, 12)}  ${p(r['TOO EASY'], 8)}`);
  }
}
