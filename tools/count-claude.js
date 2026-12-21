#!/usr/bin/env node
'use strict';

// Counts each fixture's English and Laconic text on each Claude model under test with the
// token-counting endpoint of the Claude API, and writes fixtures/counts-claude.json. The endpoint is
// free, but it needs ANTHROPIC_API_KEY. The tokenizers in tools/count.js are not current Claude
// tokenizers; these counts are the exact ones.
//
//   node tools/count-claude.js            write fixtures/counts-claude.json
//   node tools/count-claude.js --check    exit 1 if a fresh count differs from fixtures/counts-claude.json
//   node tools/count-claude.js --models claude-haiku-5-5,claude-sonnet-5-5
//
// The count of a text is the input_tokens of a request whose only message is the text, less the
// input_tokens of a request whose only message is a single full stop, plus 1 for the full stop. This
// removes the tokens the request adds around a message.
//
// The repository does not hold fixtures/counts-claude.json. The eval-e2 workflow creates it on every
// run and uploads it with the results. A copy saved in fixtures/ must be added to fixtures/SHA256SUMS
// with npm run sums:write, or npm run verify fails.
//
// Exit codes: 0 done, 1 counts differ (--check), 2 usage or input error, or no API key.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const PAIRS = path.join(ROOT, 'fixtures', 'pairs.json');
const OUT = path.join(ROOT, 'fixtures', 'counts-claude.json');
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
const BASELINE = '.';
const METHOD = 'input_tokens of a one-message request holding the text, less that of a one-message request holding ".", plus 1';

const baselines = new WeakMap();

async function countRaw(client, model, text) {
  const r = await client.messages.countTokens({ model, messages: [{ role: 'user', content: text }] });
  if (!r || !Number.isInteger(r.input_tokens)) throw new Error(`the token-counting endpoint gave no input_tokens for ${model}`);
  return r.input_tokens;
}

// The token count of one text on one model. The baseline request is counted once per client and model.
async function countText(client, model, text) {
  let perClient = baselines.get(client);
  if (!perClient) baselines.set(client, (perClient = new Map()));
  if (!perClient.has(model)) perClient.set(model, await countRaw(client, model, BASELINE));
  return (await countRaw(client, model, text)) - perClient.get(model) + 1;
}

async function measure(client, pairs, models) {
  const out = {};
  for (const p of pairs) {
    out[p.id] = {};
    for (const m of models) out[p.id][m] = { english: await countText(client, m, p.english), laconic: await countText(client, m, p.laconic) };
  }
  return out;
}

// Differences between two counts files, as strings.
function compare(stored, measured) {
  const problems = [];
  if (stored.pairs_checksum !== measured.pairs_checksum) problems.push(`pairs_checksum: stored ${stored.pairs_checksum}, measured ${measured.pairs_checksum}`);
  const ids = new Set([...Object.keys(stored.pairs || {}), ...Object.keys(measured.pairs || {})]);
  for (const id of [...ids].sort()) {
    for (const m of measured.models) {
      const a = stored.pairs && stored.pairs[id] && stored.pairs[id][m];
      const b = measured.pairs && measured.pairs[id] && measured.pairs[id][m];
      if (JSON.stringify(a) !== JSON.stringify(b)) problems.push(`${id} ${m}: stored ${JSON.stringify(a)}, measured ${JSON.stringify(b)}`);
    }
  }
  return problems;
}

function usage() {
  return [
    'usage: node tools/count-claude.js [--check] [--models <id>[,<id>...]]',
    'Writes fixtures/counts-claude.json, the token count of each fixture on each Claude model, from the',
    'token-counting endpoint. Needs ANTHROPIC_API_KEY. --check compares fresh counts with the file.',
  ].join('\n');
}

async function main(argv = process.argv.slice(2), { client, env = process.env, file = OUT, pairsFile = PAIRS, print = console.log, printErr = console.error } = {}) {
  let check = false;
  let models = MODELS;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') check = true;
    else if (a === '--models') {
      const v = argv[++i];
      if (!v) {
        printErr(usage());
        return 2;
      }
      models = v.split(',').map((x) => x.trim()).filter(Boolean);
      const bad = models.filter((m) => !MODELS.includes(m));
      if (bad.length || !models.length) {
        printErr(`unknown model ${bad.join(', ')}; use ${MODELS.join(', ')}`);
        return 2;
      }
    } else if (a === '-h' || a === '--help') {
      print(usage());
      return 0;
    } else {
      printErr(`unknown argument ${a}\n${usage()}`);
      return 2;
    }
  }
  if (!client && !env.ANTHROPIC_API_KEY) {
    printErr('ANTHROPIC_API_KEY is not set. The token-counting endpoint is free, but it needs an API key. Nothing was written.');
    return 2;
  }
  let pairsBuf;
  let pairs;
  try {
    pairsBuf = fs.readFileSync(pairsFile);
    pairs = JSON.parse(pairsBuf.toString('utf8'));
    if (!Array.isArray(pairs) || !pairs.every((p) => p && typeof p.id === 'string' && typeof p.english === 'string' && typeof p.laconic === 'string')) {
      throw new Error('expected a JSON array of pairs with id, english and laconic');
    }
  } catch (e) {
    printErr(`${pairsFile}: ${e.message}`);
    return 2;
  }
  const c = client || new (require('@anthropic-ai/sdk'))();
  let counts;
  try {
    counts = await measure(c, pairs, models);
  } catch (e) {
    printErr(`token counting failed: ${e && e.status ? `HTTP ${e.status}: ` : ''}${e.message}`);
    return 2;
  }
  const measured = {
    pairs_checksum: crypto.createHash('sha256').update(pairsBuf).digest('hex'),
    method: METHOD,
    models,
    pairs: counts,
  };
  if (check) {
    let stored;
    try {
      stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      printErr(`cannot read ${file}: ${e.message}`);
      return 2;
    }
    const problems = compare(stored, measured);
    if (problems.length) {
      printErr(`Claude token counts differ from ${path.basename(file)}:\n  ${problems.join('\n  ')}`);
      return 1;
    }
    print(`Claude token counts match ${path.basename(file)} (${pairs.length} pairs, ${models.length} models).`);
    return 0;
  }
  fs.writeFileSync(file, JSON.stringify(measured, null, 2) + '\n');
  print(`Wrote ${file} (${pairs.length} pairs, ${models.length} models).`);
  for (const p of pairs) {
    print(`  ${p.id}: ${models.map((m) => `${m} ${counts[p.id][m].english} -> ${counts[p.id][m].laconic}`).join(', ')}`);
  }
  return 0;
}

module.exports = { main, countText, measure, compare, MODELS, METHOD };

if (require.main === module) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(e);
      process.exitCode = 1;
    },
  );
}
