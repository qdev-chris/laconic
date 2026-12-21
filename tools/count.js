#!/usr/bin/env node
'use strict';
// Token counter for the Laconic fixtures.
//
// Usage:
//   node tools/count.js            print per-pair counts and totals on 3 tokenizers
//   node tools/count.js --check    exit 1 if any count differs from fixtures/counts.json
//   node tools/count.js --write    regenerate fixtures/counts.json
//   node tools/count.js --words    print the whole-word vs abbreviation comparison and the writer card count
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
const CARD = path.join(ROOT, 'cards', 'writer-card.md');
const USAGE = 'usage: node tools/count.js [--check | --write | --words]';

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
  if (!Array.isArray(pairs)) throw new Error('fixtures/pairs.json: expected a JSON array of pairs');
  pairs.forEach((p, index) => {
    for (const k of ['id', 'kind', 'name', 'english', 'laconic']) {
      if (!p || typeof p[k] !== 'string' || !p[k]) throw new Error(`fixtures/pairs.json: entry ${index + 1}${p && p.id ? ` (${p.id})` : ''}: missing "${k}"`);
    }
    if (counts.pairs[p.id]) throw new Error(`fixtures/pairs.json: duplicate pair id ${p.id}`);
    counts.pairs[p.id] = {};
    for (const [name, count] of Object.entries(TOKENIZERS)) {
      const english = count(p.english);
      const laconic = count(p.laconic);
      counts.pairs[p.id][name] = { english, laconic };
      counts.totals[name].english += english;
      counts.totals[name].laconic += laconic;
    }
  });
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

  // Subtotals the docs quote: by kind, and standing text (system prompts and tool descriptions).
  const groups = {};
  const add = (group, p) => {
    groups[group] = groups[group] || Object.fromEntries(names.map((n) => [n, { english: 0, laconic: 0 }]));
    for (const n of names) {
      groups[group][n].english += counts.pairs[p.id][n].english;
      groups[group][n].laconic += counts.pairs[p.id][n].laconic;
    }
  };
  for (const p of pairs) {
    add(p.kind, p);
    if (p.kind === 'System prompt' || p.kind === 'Tool description') add('Standing text (system prompts and tool descriptions)', p);
  }
  console.log(`\n| Group | ${names.join(' | ')} |`);
  console.log(`| --- | ${names.map(() => '---').join(' | ')} |`);
  for (const [group, t] of Object.entries(groups)) {
    console.log(`| ${group} | ${names.map((n) => `${t[n].english} > ${t[n].laconic} (${saved(t[n].english, t[n].laconic)})`).join(' | ')} |`);
  }
}

// Lists every difference between stored counts and a fresh count, totals included.
function compare(stored, counts) {
  const problems = [];
  const s = stored && typeof stored === 'object' ? stored : {};
  const sPairs = s.pairs || {};
  const sTotals = s.totals || {};
  const sPackages = s.tokenizer_packages || {};
  const ids = new Set([...Object.keys(sPairs), ...Object.keys(counts.pairs)]);
  for (const id of ids) {
    for (const name of Object.keys(counts.totals)) {
      const a = JSON.stringify(sPairs[id] && sPairs[id][name]);
      const b = JSON.stringify(counts.pairs[id] && counts.pairs[id][name]);
      if (a !== b) problems.push(`${id} ${name}: stored ${a}, measured ${b}`);
    }
  }
  for (const name of Object.keys(counts.totals)) {
    const a = JSON.stringify(sTotals[name]);
    const b = JSON.stringify(counts.totals[name]);
    if (a !== b) problems.push(`total ${name}: stored ${a}, measured ${b}`);
  }
  for (const [pkg, v] of Object.entries(counts.tokenizer_packages)) {
    if (sPackages[pkg] !== v) problems.push(`${pkg}: stored ${sPackages[pkg]}, installed ${v}`);
  }
  if (!problems.length && JSON.stringify(s) !== JSON.stringify(counts)) problems.push('fixtures/counts.json has keys a fresh count does not produce');
  return problems;
}

function check({ counts }) {
  if (!fs.existsSync(COUNTS)) {
    console.error('fixtures/counts.json is missing; run: npm run counts:write');
    return 1;
  }
  let stored;
  try { stored = load(COUNTS); } catch (e) {
    console.error('fixtures/counts.json is not valid JSON; run: npm run counts:write');
    return 1;
  }
  const problems = compare(stored, counts);
  if (problems.length) {
    console.error('Token counts differ from fixtures/counts.json:');
    for (const line of problems) console.error(`  ${line}`);
    console.error('If the change is intended, run: npm run counts:write && npm run sums:write');
    return 1;
  }
  console.log(`Token counts match fixtures/counts.json (${Object.keys(counts.pairs).length} pairs, ${Object.keys(TOKENIZERS).length} tokenizers).`);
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
    if (!p) throw new Error(`fixtures/abbreviations.json: message id ${m.id} is not in fixtures/pairs.json`);
    for (const n of names) {
      console.log(`${m.id} ${n}: English ${TOKENIZERS[n](p.english)}, Laconic ${TOKENIZERS[n](p.laconic)}, fully abbreviated ${TOKENIZERS[n](m.abbreviated)}`);
    }
  }

  // The writer card is the first fenced block in cards/writer-card.md.
  const block = /```\n([\s\S]*?)\n```/.exec(fs.readFileSync(CARD, 'utf8'));
  if (!block) throw new Error('cards/writer-card.md: no fenced block found');
  console.log('\nWriter card:');
  for (const n of names) console.log(`${n}: ${TOKENIZERS[n](block[1])}`);
}

function main() {
  const arg = process.argv[2];
  if (process.argv.length > 3 || (arg && !['--check', '--write', '--words'].includes(arg))) {
    console.error(USAGE);
    process.exit(2);
  }
  try {
    if (arg === '--words') return words();
    const result = measure();
    if (arg === '--write') {
      fs.writeFileSync(COUNTS, `${JSON.stringify(result.counts, null, 2)}\n`);
      console.log('Wrote fixtures/counts.json');
      return;
    }
    if (arg === '--check') process.exitCode = check(result);
    else print(result);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

module.exports = { compare };

if (require.main === module) main();
