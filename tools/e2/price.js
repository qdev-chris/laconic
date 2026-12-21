'use strict';

// Dollar cost of a call from its usage block, for evaluation E3 (evals/e2/PLAN.md).
//
// Prices are [input, cache read, output] in USD per million tokens. The input and output prices are the
// same as PRICES in tools/eval-e1.js. Cache read prices come from the Claude pricing docs, checked on
// 2026-12-21. Recheck all of them before relying on the dollar figures. A cache write costs 1.25 times
// the input price with a 5-minute lifetime and 2 times with a 1-hour lifetime. Thinking tokens are
// billed as output.
//
// A usage block is the one the Messages API returns for each call:
//   { input_tokens, cache_creation_input_tokens,
//     cache_creation: { ephemeral_5m_input_tokens, ephemeral_1h_input_tokens },
//     cache_read_input_tokens, output_tokens }
// When cache_creation is absent, cache_creation_input_tokens are priced as 5-minute writes. When both
// are present they must agree, or costDetailed throws, because a usage log that disagrees with itself
// cannot be priced.
//
// Each call is priced in 3 regimes:
//   A warm      cache writes repriced as cache reads. This regime decides the E3 verdict (owner
//               decision 2), because a deployed prompt is written to the cache once and read many times.
//   B cold      every input token at the input price, as if nothing were cached. This equals costOf in
//               tools/eval-e1.js.
//   C measured  each token class at its own price, as billed.

const PRICES = Object.freeze({
  'claude-opus-5-5': Object.freeze([4, 0.2, 20]),
  'claude-sonnet-5-5': Object.freeze([2, 0.1, 10]),
  'claude-haiku-5-5': Object.freeze([0.1, 0.01, 0.5]),
});
const WRITE_5M = 1.25;
const WRITE_1H = 2;
const REGIMES = Object.freeze(['A', 'B', 'C']);
const VERDICT_REGIME = 'A';
const CLASSES = Object.freeze(['fresh', 'write_5m', 'write_1h', 'read', 'output']);

function priceOf(model, prices = PRICES) {
  const p = Object.prototype.hasOwnProperty.call(prices, model) ? prices[model] : undefined;
  if (!p) throw new Error(`no price for model ${model}`);
  return p;
}

function count(usage, key, v) {
  const n = v === undefined || v === null ? 0 : v;
  if (!Number.isFinite(n) || n < 0) throw new RangeError(`usage ${key} is ${v}, which is not a token count`);
  return n;
}

// The token count of each class in a usage block.
function tokenClasses(usage) {
  const u = usage || {};
  const fresh = count(u, 'input_tokens', u.input_tokens);
  const read = count(u, 'cache_read_input_tokens', u.cache_read_input_tokens);
  const output = count(u, 'output_tokens', u.output_tokens);
  const total = count(u, 'cache_creation_input_tokens', u.cache_creation_input_tokens);
  let write_5m = total;
  let write_1h = 0;
  if (u.cache_creation) {
    write_5m = count(u, 'cache_creation.ephemeral_5m_input_tokens', u.cache_creation.ephemeral_5m_input_tokens);
    write_1h = count(u, 'cache_creation.ephemeral_1h_input_tokens', u.cache_creation.ephemeral_1h_input_tokens);
    if (u.cache_creation_input_tokens !== undefined && u.cache_creation_input_tokens !== null && write_5m + write_1h !== total) {
      throw new RangeError(`cache_creation splits into ${write_5m} + ${write_1h} tokens, but cache_creation_input_tokens is ${total}`);
    }
  }
  return { fresh, write_5m, write_1h, read, output };
}

// The USD per token of each class in a regime.
function ratesOf(model, regime, prices = PRICES) {
  const [inp, cr, out] = priceOf(model, prices).map((x) => x / 1e6);
  if (regime === 'A') return { fresh: inp, write_5m: cr, write_1h: cr, read: cr, output: out };
  if (regime === 'B') return { fresh: inp, write_5m: inp, write_1h: inp, read: inp, output: out };
  if (regime === 'C') return { fresh: inp, write_5m: inp * WRITE_5M, write_1h: inp * WRITE_1H, read: cr, output: out };
  throw new Error(`unknown regime ${regime}`);
}

function priceTokens(model, tokens, regime, prices) {
  const rates = ratesOf(model, regime, prices);
  const by_class = {};
  let usd = 0;
  for (const k of CLASSES) {
    by_class[k] = tokens[k] * rates[k];
    usd += by_class[k];
  }
  return { usd, by_class };
}

// The cost of one call: { model, tokens, A, B, C }, where each regime is { usd, by_class }.
function costDetailed(model, usage, prices = PRICES) {
  priceOf(model, prices);
  const tokens = tokenClasses(usage);
  const out = { model, tokens };
  for (const r of REGIMES) out[r] = priceTokens(model, tokens, r, prices);
  return out;
}

// The cost of one call in one regime, in USD.
function costIn(model, usage, regime = VERDICT_REGIME, prices = PRICES) {
  return priceTokens(model, tokenClasses(usage), regime, prices).usd;
}

// The summed cost of many calls by one model, in the same shape as costDetailed, plus calls.
function costOfCalls(model, usages, prices = PRICES) {
  priceOf(model, prices);
  const tokens = { fresh: 0, write_5m: 0, write_1h: 0, read: 0, output: 0 };
  for (const u of usages) {
    const t = tokenClasses(u);
    for (const k of CLASSES) tokens[k] += t[k];
  }
  const out = { model, calls: usages.length, tokens };
  for (const r of REGIMES) out[r] = priceTokens(model, tokens, r, prices);
  return out;
}

// The cost of a message the sender did not generate in this run. Its tokens (count_tokens of the
// fixture text) are priced at the model's output rate, as if that model had written them, and tagged
// computed so a report can keep them apart from measured usage. The figure is the same in every regime.
function computedSenderCost(model, tokens, prices = PRICES) {
  const out = priceOf(model, prices)[2];
  const n = count({}, 'tokens', tokens);
  return { model, tokens: n, usd: (n * out) / 1e6, source: 'computed' };
}

module.exports = {
  costDetailed,
  costIn,
  costOfCalls,
  computedSenderCost,
  tokenClasses,
  ratesOf,
  priceOf,
  PRICES,
  WRITE_5M,
  WRITE_1H,
  REGIMES,
  VERDICT_REGIME,
  CLASSES,
};
