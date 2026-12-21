'use strict';

// Statistics for evaluations E2 and E3, per evals/e2/PLAN.md. The functions are pure. They read no
// clock, and every random draw comes from a seeded mulberry32 generator.
//
// E2 verdict (owner decision 1). For each task i, d_i = p_iL - p_iE, where p is the task's success
// share over its runs in the Laconic (L) and English (E) arms. With n tasks:
//   L = d_bar - t(0.975, n-1) * s_d / sqrt(n),  U = d_bar + t(0.975, n-1) * s_d / sqrt(n)
//   PASS if L > -0.02, FAIL if U < -0.02, INCONCLUSIVE otherwise. worse is set when U < 0.
// L > -0.02 is a one-sided test at alpha 0.025 against H0: delta <= -0.02. The margin and the
// confidence level are fixed here and take no options, because the plan forbids changing them after
// data is seen. INCONCLUSIVE is not a pass.
//
// E3 bars (owner decision 2) use the upper bound of a paired, seeded bootstrap CI of a ratio
// Laconic/English. Each bar ends as pass, fail or not_shown.

const MARGIN = 0.02;
const CONF = 0.95;
const Z_ALPHA = 1.96;
const Z_POWER = 0.84;
const SIZE_INFLATION = 1.2;
const DEFAULT_RESAMPLES = 10000;
const DEFAULT_SEED = 20261221;
// Relative tolerance under which a bootstrap replicate ties the estimate (see bootstrap).
const TIE_TOLERANCE = 1e-9;

// E3 bars (owner decision 2). The cost bar, on dollars per completed task, passes when the upper bound
// is below 1.00. The output bar, on billed receiver output, passes when the upper bound is at or below
// 1.05.
const E3_BARS = Object.freeze({
  cost: Object.freeze({ threshold: 1.0, inclusive: false }),
  output: Object.freeze({ threshold: 1.05, inclusive: true }),
});

// mulberry32, a 32-bit seeded generator. Returns a function that gives floats in [0, 1).
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Distributions ----

// log Gamma by the Lanczos approximation (g = 7, 9 terms), accurate to about 1e-15.
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];
function logGamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  let s = LANCZOS[0];
  for (let i = 1; i < 9; i++) s += LANCZOS[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(s);
}

// Continued fraction for the incomplete beta function (modified Lentz), as in Numerical Recipes.
function betaCF(a, b, x) {
  const TINY = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < TINY) d = TINY;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 500; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}

// Regularized incomplete beta I_x(a, b).
function incBeta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (front * betaCF(a, b, x)) / a;
  return 1 - (front * betaCF(b, a, 1 - x)) / b;
}

// Complementary error function, accurate to about 1e-15. Below 2.5 it uses the series
// erf(x) = 2/sqrt(pi) * exp(-x^2) * sum 2^n x^(2n+1) / (1*3*...*(2n+1)), whose terms are all positive.
// From 2.5 up it uses the continued fraction
// erfc(x) = exp(-x^2)/sqrt(pi) * 1/(x + (1/2)/(x + 1/(x + (3/2)/(x + 2/(x + ...))))).
function erfc(x) {
  if (x < 0) return 2 - erfc(-x);
  if (x < 2.5) {
    let term = x;
    let sum = x;
    for (let n = 1; n < 200; n++) {
      term *= (2 * x * x) / (2 * n + 1);
      sum += term;
      if (term < sum * 1e-17) break;
    }
    return 1 - (2 / Math.sqrt(Math.PI)) * Math.exp(-x * x) * sum;
  }
  let f = 0;
  for (let k = 120; k >= 1; k--) f = k / 2 / (x + f);
  return Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f);
}

// Standard normal CDF, Phi(x).
function normalCdf(x) {
  return 0.5 * erfc(-x / Math.SQRT2);
}

// Standard normal quantile, by Acklam's algorithm (relative error about 1.15e-9).
function normalQuantile(p) {
  if (!(p > 0 && p < 1)) {
    if (p === 0) return -Infinity;
    if (p === 1) return Infinity;
    throw new RangeError(`normalQuantile needs 0 <= p <= 1, got ${p}`);
  }
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

// Student t CDF with df degrees of freedom (df may be fractional, as Satterthwaite df are).
function tCdf(t, df) {
  if (!(df > 0)) throw new RangeError(`tCdf needs df > 0, got ${df}`);
  if (t === Infinity) return 1;
  if (t === -Infinity) return 0;
  const tail = 0.5 * incBeta(df / (df + t * t), df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}

// Student t quantile, by bisection on tCdf to about 1e-12.
function tQuantile(p, df) {
  if (!(p > 0 && p < 1)) throw new RangeError(`tQuantile needs 0 < p < 1, got ${p}`);
  if (!(df > 0)) throw new RangeError(`tQuantile needs df > 0, got ${df}`);
  if (p === 0.5) return 0;
  if (p < 0.5) return -tQuantile(1 - p, df);
  let lo = 0;
  let hi = 2;
  while (tCdf(hi, df) < p) {
    lo = hi;
    hi *= 2;
    if (hi > 1e12) return Infinity;
  }
  for (let i = 0; i < 200 && hi - lo > 1e-12 * Math.max(1, hi); i++) {
    const mid = (lo + hi) / 2;
    if (tCdf(mid, df) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---- Helpers ----

function mean(xs) {
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

// Sample standard deviation (n - 1 in the denominator).
function sd(xs) {
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) * (x - m);
  return Math.sqrt(s / (xs.length - 1));
}

function checkShares(name, xs) {
  if (!Array.isArray(xs) && !ArrayBuffer.isView(xs)) throw new TypeError(`${name} must be an array`);
  for (const x of xs) {
    if (typeof x !== 'number' || !(x >= 0 && x <= 1)) throw new RangeError(`${name} holds ${x}, which is not a share in [0, 1]`);
  }
}

function diffs(laconic, english) {
  checkShares('laconic', laconic);
  checkShares('english', english);
  if (laconic.length !== english.length) throw new RangeError(`laconic has ${laconic.length} tasks and english ${english.length}`);
  return Array.from(laconic, (x, i) => x - english[i]);
}

// The E2 verdict for a lower and an upper bound.
function verdictOf(L, U) {
  if (L > -MARGIN) return 'PASS';
  if (U < -MARGIN) return 'FAIL';
  return 'INCONCLUSIVE';
}

// t-interval of the mean of d with df degrees of freedom and standard error se.
function interval(estimate, se, df) {
  const t_crit = tQuantile(1 - (1 - CONF) / 2, df);
  const L = estimate - t_crit * se;
  const U = estimate + t_crit * se;
  return { estimate, se, df, t_crit, L, U, verdict: verdictOf(L, U), worse: U < 0 };
}

// ---- E2 primary test ----

// Paired t-interval verdict. laconic[i] and english[i] are task i's success shares in each arm.
function tVerdict(laconic, english) {
  const d = diffs(laconic, english);
  const n = d.length;
  if (n < 2) throw new RangeError('tVerdict needs at least 2 tasks');
  const d_bar = mean(d);
  const s_d = sd(d);
  const r = interval(d_bar, s_d / Math.sqrt(n), n - 1);
  return { n, d_bar, s_d, ...r, margin: MARGIN, conf: CONF };
}

// ---- Bootstrap ----

// Quantile of sorted values with linear interpolation (Hyndman and Fan type 7). When a neighbour is
// not finite, the higher order statistic is taken.
function quantileSorted(sorted, p) {
  const n = sorted.length;
  const h = (n - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(h);
  const frac = h - lo;
  if (frac === 0 || lo + 1 >= n) return sorted[lo];
  const a = sorted[lo];
  const b = sorted[lo + 1];
  if (a === b) return a;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return b;
  return a + frac * (b - a);
}

// Bootstrap CI of stat over n units resampled with replacement. stat(indices) returns a number for a
// list of unit indices. method is "bca" (bias-corrected and accelerated, the default) or "percentile".
// BCa falls back to percentile when its corrections are not finite, and says so in method_used.
function bootstrap(n, stat, opts = {}) {
  const resamples = opts.resamples ?? DEFAULT_RESAMPLES;
  const seed = opts.seed ?? DEFAULT_SEED;
  const conf = opts.conf ?? CONF;
  const method = opts.method ?? 'bca';
  if (!(Number.isInteger(n) && n >= 2)) throw new RangeError('bootstrap needs at least 2 units');
  if (!(Number.isInteger(resamples) && resamples >= 100)) throw new RangeError('bootstrap needs at least 100 resamples');
  if (method !== 'bca' && method !== 'percentile') throw new RangeError(`unknown bootstrap method ${method}`);
  const all = Int32Array.from({ length: n }, (_, i) => i);
  const estimate = stat(all);
  const rng = mulberry32(seed);
  const reps = new Float64Array(resamples);
  const idx = new Int32Array(n);
  for (let b = 0; b < resamples; b++) {
    for (let i = 0; i < n; i++) idx[i] = Math.floor(rng() * n);
    reps[b] = stat(idx);
  }
  reps.sort();
  let invalid = 0;
  for (const r of reps) if (Number.isNaN(r)) invalid++;
  const alpha = (1 - conf) / 2;
  const out = { estimate, resamples, seed, conf, invalid };
  const percentile = () => ({ ...out, lower: quantileSorted(reps, alpha), upper: quantileSorted(reps, 1 - alpha), method_used: 'percentile' });
  if (method === 'percentile') return percentile();

  // A replicate within TIE_TOLERANCE of the estimate counts as a tie. The estimate and each replicate
  // add the same values in a different order, so a replicate that equals the estimate exactly can
  // differ from it in the last bits. Exact comparison would let rounding decide whether it counts as
  // below or above, and that would bias z0. Task differences are multiples of 1/3, so such ties are
  // common.
  const tol = TIE_TOLERANCE * Math.max(1, Math.abs(estimate));
  let below = 0;
  let ties = 0;
  for (const r of reps) {
    if (Math.abs(r - estimate) <= tol) ties++;
    else if (r < estimate) below++;
  }
  const share = Math.min(1 - 0.5 / resamples, Math.max(0.5 / resamples, (below + 0.5 * ties) / resamples));
  const z0 = normalQuantile(share);
  const jack = new Float64Array(n);
  const rest = new Int32Array(n - 1);
  for (let i = 0; i < n; i++) {
    for (let j = 0, k = 0; j < n; j++) if (j !== i) rest[k++] = j;
    jack[i] = stat(rest);
  }
  const jm = mean(jack);
  let num = 0;
  let den = 0;
  for (const v of jack) {
    num += (jm - v) ** 3;
    den += (jm - v) ** 2;
  }
  const a = den > 0 ? num / (6 * den ** 1.5) : 0;
  const zl = normalQuantile(alpha);
  const zu = -zl;
  const a1 = normalCdf(z0 + (z0 + zl) / (1 - a * (z0 + zl)));
  const a2 = normalCdf(z0 + (z0 + zu) / (1 - a * (z0 + zu)));
  if (![z0, a, a1, a2].every(Number.isFinite)) return percentile();
  return { ...out, lower: quantileSorted(reps, a1), upper: quantileSorted(reps, a2), z0, a, method_used: 'bca' };
}

// Paired BCa bootstrap of the mean task difference, resampling tasks. Same verdict rule as tVerdict.
function bcaPaired(laconic, english, opts = {}) {
  const d = Float64Array.from(diffs(laconic, english));
  const stat = (idx) => {
    let s = 0;
    for (let i = 0; i < idx.length; i++) s += d[idx[i]];
    return s / idx.length;
  };
  const r = bootstrap(d.length, stat, { ...opts, conf: CONF, method: 'bca' });
  return { n: d.length, d_bar: r.estimate, L: r.lower, U: r.upper, verdict: verdictOf(r.lower, r.upper), worse: r.upper < 0, ...r };
}

// The t-interval and the BCa bootstrap side by side. agree is false when their verdicts or worse flags
// differ, which the report must flag.
function crossCheck(laconic, english, opts = {}) {
  const t = tVerdict(laconic, english);
  const boot = bcaPaired(laconic, english, opts);
  return { t, bootstrap: boot, agree: t.verdict === boot.verdict && t.worse === boot.worse };
}

// ---- Fixture-level sensitivity analyses ----

function groupBy(fixtures, n) {
  if (!Array.isArray(fixtures) || fixtures.length !== n) throw new RangeError(`fixtures must list one fixture for each of the ${n} tasks`);
  const groups = new Map();
  fixtures.forEach((f, i) => {
    if (typeof f !== 'string' || f === '') throw new TypeError(`task ${i + 1} has no fixture`);
    if (!groups.has(f)) groups.set(f, []);
    groups.get(f).push(i);
  });
  return groups;
}

// CR2 cluster-robust CI of the mean task difference, clustered by fixture, with Bell-McCaffrey
// Satterthwaite df under a working model of independent, equal-variance errors.
// For an intercept-only model the CR2 adjustment has a closed form. With n tasks, cluster g of size
// n_g and residual sum S_g:  V = (1/n^2) * sum_g S_g^2 / (1 - n_g/n).
// The df are (tr B)^2 / tr(B^2), where B_gh = c_g c_h (delta_gh n_g - n_g n_h / n) / n^2 and
// c_g = (1 - n_g/n)^(-1/2). With one task per fixture this gives the paired t-interval exactly. With
// equal fixture sizes it gives the t-interval of the fixture means with G - 1 df.
function cr2(laconic, english, fixtures) {
  const d = diffs(laconic, english);
  const n = d.length;
  const groups = [...groupBy(fixtures, n).entries()];
  const G = groups.length;
  if (G < 2) throw new RangeError('cr2 needs at least 2 fixtures');
  const mu = mean(d);
  const sizes = groups.map(([, ix]) => ix.length);
  const sums = groups.map(([, ix]) => ix.reduce((s, i) => s + (d[i] - mu), 0));
  const c = sizes.map((ng) => 1 / Math.sqrt(1 - ng / n));
  let v = 0;
  for (let g = 0; g < G; g++) v += (c[g] * sums[g]) ** 2;
  v /= n * n;
  let tr = 0;
  let tr2 = 0;
  for (let g = 0; g < G; g++) {
    for (let h = 0; h < G; h++) {
      const bgh = (c[g] * c[h] * ((g === h ? sizes[g] : 0) - (sizes[g] * sizes[h]) / n)) / (n * n);
      if (g === h) tr += bgh;
      tr2 += bgh * bgh;
    }
  }
  const df = (tr * tr) / tr2;
  return { n, G, ...interval(mu, Math.sqrt(v), df) };
}

// The paired t-interval verdict with each fixture left out in turn.
function leaveOneFixtureOut(laconic, english, fixtures) {
  diffs(laconic, english);
  const groups = groupBy(fixtures, laconic.length);
  return [...groups.keys()].map((f) => {
    const keep = fixtures.map((x, i) => (x === f ? -1 : i)).filter((i) => i >= 0);
    if (keep.length < 2) return { fixture: f, n: keep.length, verdict: null, detail: 'fewer than 2 tasks left' };
    return { fixture: f, ...tVerdict(keep.map((i) => laconic[i]), keep.map((i) => english[i])) };
  });
}

// Weights each fixture equally, with the t-interval over the fixtures' mean differences and G - 1 df.
function fixtureEqualWeight(laconic, english, fixtures) {
  const d = diffs(laconic, english);
  const groups = [...groupBy(fixtures, d.length).values()];
  if (groups.length < 2) throw new RangeError('fixtureEqualWeight needs at least 2 fixtures');
  const means = groups.map((ix) => mean(ix.map((i) => d[i])));
  return { G: means.length, ...interval(mean(means), sd(means) / Math.sqrt(means.length), means.length - 1) };
}

// ---- E3 ratio bootstrap ----

function ratioParts(name, xs) {
  if (!Array.isArray(xs) || xs.length === 0) throw new TypeError(`${name} must be a non-empty array`);
  const num = new Float64Array(xs.length);
  const den = new Float64Array(xs.length);
  xs.forEach((x, i) => {
    if (typeof x === 'number') {
      num[i] = x;
      den[i] = 1;
    } else if (x && typeof x.num === 'number' && typeof x.den === 'number') {
      num[i] = x.num;
      den[i] = x.den;
    } else {
      throw new TypeError(`${name}[${i}] must be a number or { num, den }`);
    }
    if (!(num[i] >= 0 && den[i] >= 0) || !Number.isFinite(num[i]) || !Number.isFinite(den[i])) {
      throw new RangeError(`${name}[${i}] must be finite and not negative`);
    }
  });
  return { num, den };
}

// Outcome of an E3 bar for a CI and a threshold. With inclusive false the bar passes when upper <
// threshold and fails when lower >= threshold. With inclusive true it passes when upper <= threshold
// and fails when lower > threshold. Anything else, or a bound that is not a number, is not_shown.
function barOutcome(lower, upper, threshold, inclusive) {
  if (Number.isNaN(lower) || Number.isNaN(upper)) return 'not_shown';
  if (inclusive ? upper <= threshold : upper < threshold) return 'pass';
  if (inclusive ? lower > threshold : lower >= threshold) return 'fail';
  return 'not_shown';
}

// Paired bootstrap of the ratio Laconic/English, resampling tasks. Each element of laconic and english
// is one task's value in that arm, as a number or as { num, den }. With numbers the ratio is
// sum(laconic) / sum(english). With { num, den } it is (sum num_L / sum den_L) / (sum num_E / sum den_E),
// which gives dollars per completed task when num is dollars and den is successes.
// opts: threshold (required), inclusive (default false), resamples, seed, method ("bca" default). The
// CI is always 95%.
function ratioBootstrap(laconic, english, opts = {}) {
  const { threshold, inclusive = false } = opts;
  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) throw new TypeError('ratioBootstrap needs a numeric threshold');
  const L = ratioParts('laconic', laconic);
  const E = ratioParts('english', english);
  if (L.num.length !== E.num.length) throw new RangeError(`laconic has ${L.num.length} tasks and english ${E.num.length}`);
  const stat = (idx) => {
    let ln = 0;
    let ld = 0;
    let en = 0;
    let ed = 0;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      ln += L.num[i];
      ld += L.den[i];
      en += E.num[i];
      ed += E.den[i];
    }
    return ln / ld / (en / ed);
  };
  const r = bootstrap(L.num.length, stat, { ...opts, conf: CONF });
  const point = r.estimate;
  // An infinite ratio means the Laconic arm completed no task while the English arm completed some,
  // so the Laconic cost per success is unbounded and the bar fails. A ratio that is not a number
  // (neither arm completed a task) is not_shown.
  const outcome = point === Infinity ? 'fail' : Number.isFinite(point) ? barOutcome(r.lower, r.upper, threshold, inclusive) : 'not_shown';
  return { point, lower: r.lower, upper: r.upper, outcome, threshold, inclusive, n: L.num.length, resamples: r.resamples, seed: r.seed, invalid: r.invalid, method_used: r.method_used };
}

// ---- Power and sizing ----

// P(PASS) when the true difference is 0: Phi(0.02 * sqrt(n) / sigma - 1.96).
function powerPass(n, sigma) {
  if (!(n > 0 && sigma > 0)) throw new RangeError('powerPass needs n > 0 and sigma > 0');
  return normalCdf((MARGIN * Math.sqrt(n)) / sigma - Z_ALPHA);
}

// Pre-registered sizing rule: n = ((1.96 + 0.84) * sigma / 0.02)^2 * 1.2, rounded up.
function sizeN(sigma) {
  if (!(sigma > 0)) throw new RangeError('sizeN needs sigma > 0');
  const n = ((Z_ALPHA + Z_POWER) * sigma / MARGIN) ** 2 * SIZE_INFLATION;
  return Math.ceil(n - 1e-9);
}

module.exports = {
  tVerdict,
  verdictOf,
  bcaPaired,
  crossCheck,
  cr2,
  leaveOneFixtureOut,
  fixtureEqualWeight,
  ratioBootstrap,
  barOutcome,
  bootstrap,
  powerPass,
  sizeN,
  mulberry32,
  normalCdf,
  normalQuantile,
  tCdf,
  tQuantile,
  incBeta,
  logGamma,
  mean,
  sd,
  quantileSorted,
  MARGIN,
  CONF,
  E3_BARS,
  DEFAULT_RESAMPLES,
  DEFAULT_SEED,
  TIE_TOLERANCE,
};
