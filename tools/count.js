#!/usr/bin/env node
'use strict';
// Token counter for the Laconic fixtures.
//
// Usage:
//   node tools/count.js            print per-pair counts and totals on 3 tokenizers
//   node tools/count.js --check    exit 1 if any count differs from fixtures/counts.json
//   node tools/count.js --write    regenerate fixtures/counts.json
//   node tools/count.js --words    print the whole-word vs abbreviation comparison
//
// None of these tokenizers is a current Claude tokenizer. For exact counts on a
// Claude model, use the token-counting endpoint of the Claude API.

const fs = require('fs');
const path = require('path');
const o200k = require('gpt-tokenizer/encoding/o200k_base');
const cl100k = require('gpt-tokenizer/encoding/cl100k_base');
const { countTokens: anthropicLegacy } = require('@anthropic-ai/tokenizer');

const ROOT = path.join(__dirname, '..');
const PAIRS = path.join(ROOT, 'fixtures', 'pairs.json');
const COUNTS = path.join(ROOT, 'fixtures', 'counts.json');
const WORDS = path.join(ROOT, 'fixtures', 'abbreviations.json');

const TOKENIZERS = {
  o200k_base: (s) => o200k.encode(s).length,
  cl100k_base: (s) => cl100k.encode(s).length,
  anthropic_legacy: (s) => anthropicLegacy(s),
};

const load = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const saved = (a, b) => `${((100 * (a - b)) / a).toFixed(1)}%`;
const version = (pkg) => load(require.resolve(`${pkg}/package.json`)).version;

function measure() {
  const pairs = load(PAIRS);
  const counts = {
    tokenizer_packages: {
      'gpt-tokenizer': version('gpt-tokenizer'),
      '@anthropic-ai/tokenizer': version('@anthropic-ai/tokenizer'),
    },
    pairs: {},
    totals: {},
  };
  for (const name of Object.keys(TOKENIZERS)) counts.totals[name] = { english: 0, laconic: 0 };
  for (const p of pairs) {
    counts.pairs[p.id] = {};
    for (const [name, count] of Object.entries(TOKENIZERS)) {
      const english = count(p.english);
      const laconic = count(p.laconic);
      counts.pairs[p.id][name] = { english, laconic };
      counts.totals[name].english += english;
      counts.totals[name].laconic += laconic;
    }
  }
  return { pairs, counts };
}

function print({ pairs, counts }) {
  const names = Object.keys(TOKENIZERS);
  console.log(`| ID | Type | Name | ${names.join(' | ')} |`);
  console.log(`| --- | --- | --- | ${names.map(() => '---').join(' | ')} |`);
  for (const p of pairs) {
    const cells = names.map((n) => {
      const { english, laconic } = counts.pairs[p.id][n];
      return `${english} > ${laconic} (${saved(english, laconic)})`;
    });
    console.log(`| ${p.id} | ${p.kind} | ${p.name} | ${cells.join(' | ')} |`);
  }
  const totals = names.map((n) => {
    const { english, laconic } = counts.totals[n];
    return `${english} > ${laconic} (${saved(english, laconic)})`;
  });
  console.log(`| Total | | | ${totals.join(' | ')} |`);
}

function check({ counts }) {
  if (!fs.existsSync(COUNTS)) {
    console.error('fixtures/counts.json is missing; run: npm run counts:write');
    return 1;
  }
  const stored = load(COUNTS);
  const problems = [];
  const ids = new Set([...Object.keys(stored.pairs), ...Object.keys(counts.pairs)]);
  for (const id of ids) {
    for (const name of Object.keys(TOKENIZERS)) {
      const a = JSON.stringify(stored.pairs[id] && stored.pairs[id][name]);
      const b = JSON.stringify(counts.pairs[id] && counts.pairs[id][name]);
      if (a !== b) problems.push(`${id} ${name}: stored ${a}, measured ${b}`);
    }
  }
  for (const [pkg, v] of Object.entries(counts.tokenizer_packages)) {
    if (stored.tokenizer_packages[pkg] !== v) problems.push(`${pkg}: stored ${stored.tokenizer_packages[pkg]}, installed ${v}`);
  }
  if (problems.length) {
    console.error('Token counts differ from fixtures/counts.json:');
    for (const line of problems) console.error(`  ${line}`);
    console.error('If the change is intended, run: npm run counts:write && npm run sums:write');
    return 1;
  }
  console.log(`Token counts match fixtures/counts.json (${ids.size} pairs, ${Object.keys(TOKENIZERS).length} tokenizers).`);
  return 0;
}

function words() {
  const { words: list, messages } = load(WORDS);
  const pairs = Object.fromEntries(load(PAIRS).map((p) => [p.id, p]));
  const names = Object.keys(TOKENIZERS);
  console.log('Tokens for each word with a leading space:');
  console.log(`| Word | Abbreviation | ${names.map((n) => `${n} word > abbreviation`).join(' | ')} |`);
  console.log(`| --- | --- | ${names.map(() => '---').join(' | ')} |`);
  for (const [word, abbr] of list) {
    const cells = names.map((n) => `${TOKENIZERS[n](` ${word}`)} > ${TOKENIZERS[n](` ${abbr}`)}`);
    console.log(`| ${word} | ${abbr} | ${cells.join(' | ')} |`);
  }
  console.log('\nWhole messages:');
  for (const m of messages) {
    const p = pairs[m.id];
    for (const n of names) {
      console.log(`${m.id} ${n}: English ${TOKENIZERS[n](p.english)}, Laconic ${TOKENIZERS[n](p.laconic)}, fully abbreviated ${TOKENIZERS[n](m.abbreviated)}`);
    }
  }
}

function main() {
  const arg = process.argv[2];
  if (arg === '--words') return words();
  const result = measure();
  if (arg === '--write') {
    fs.writeFileSync(COUNTS, `${JSON.stringify(result.counts, null, 2)}\n`);
    console.log('Wrote fixtures/counts.json');
    return;
  }
  if (arg === '--check') process.exit(check(result));
  if (arg && arg !== '--print') {
    console.error('usage: node tools/count.js [--check | --write | --words]');
    process.exit(2);
  }
  print(result);
}

main();
