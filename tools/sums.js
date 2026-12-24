#!/usr/bin/env node
'use strict';
// Writes or checks fixtures/SHA256SUMS. The format matches the sha256sum tool,
// so `cd fixtures && sha256sum -c SHA256SUMS` reads the same file. This tool is
// stricter: it also fails on a fixture file that is not listed, on a duplicate
// entry, and on a malformed line. It covers the files directly in fixtures/,
// not subdirectories or dotfiles, plus the E2 and relay files in EXTRA. Those are named
// relative to fixtures/ (../evals/e2/tasks.json), so sha256sum -c finds them too.
// The E2 runner reads the line of tasks.json to check that the reviewed task set
// is the one that runs (evals/e2/PLAN.md, owner decision 4).
//
// Usage: node tools/sums.js --check | --write

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'fixtures');
const SUMS = path.join(DIR, 'SHA256SUMS');

// Files outside fixtures/ that the checksums cover, relative to fixtures/. A file here that does not
// exist is skipped by --write and reported by --check only when SHA256SUMS lists it.
const EXTRA = ['../evals/brief/PLAN.md', '../evals/context/PLAN.md', '../evals/e2/PLAN.md', '../evals/e2/author-prompt.md', '../evals/e2/profiles.json', '../evals/e2/tasks.json', '../evals/relay/PLAN.md', '../evals/relay/authoring.md', '../evals/relay/reports.json'];

const hash = (file, dir = DIR) => crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, file))).digest('hex');
// Every file the checksums cover: the files directly in fixtures/, then the EXTRA files that exist.
const fixtureFiles = (dir = DIR, extra = EXTRA) => [
  ...fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name !== 'SHA256SUMS' && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort(),
  ...extra.filter((f) => fs.existsSync(path.join(dir, f))),
];

// Parses sha256sum output: 64 hex digits, a space, a space or "*", then the file name.
function parseSums(text) {
  const listed = new Map();
  const problems = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line) return;
    const m = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(line);
    if (!m) problems.push(`SHA256SUMS line ${i + 1}: not "<sha256>  <file>"`);
    else if (listed.has(m[2])) problems.push(`${m[2]}: listed more than once`);
    else listed.set(m[2], m[1].toLowerCase());
  });
  return { listed, problems };
}

function sumsText(dir = DIR, extra = EXTRA) {
  const lines = fixtureFiles(dir, extra).map((f) => `${hash(f, dir)}  ${f}`);
  return { text: `${lines.join('\n')}\n`, count: lines.length };
}

function write() {
  const { text, count } = sumsText();
  fs.writeFileSync(SUMS, text);
  console.log(`Wrote fixtures/SHA256SUMS (${count} files)`);
}

// The problems of a SHA256SUMS text against the files in dir, as strings.
function problemsOf(text, dir = DIR, extra = EXTRA) {
  const { listed, problems } = parseSums(text);
  for (const f of fixtureFiles(dir, extra)) {
    if (!listed.has(f)) problems.push(`${f}: not listed in SHA256SUMS`);
    else if (listed.get(f) !== hash(f, dir)) problems.push(`${f}: checksum differs`);
  }
  for (const f of listed.keys()) {
    if (f.includes('/') && !extra.includes(f)) problems.push(`${f}: a file outside fixtures/ that is not one of the evaluation files`);
    else if (!fs.existsSync(path.join(dir, f))) problems.push(`${f}: listed but missing`);
  }
  return problems;
}

function check() {
  if (!fs.existsSync(SUMS)) {
    console.error('fixtures/SHA256SUMS is missing; run: npm run sums:write');
    return 1;
  }
  const problems = problemsOf(fs.readFileSync(SUMS, 'utf8'));
  if (problems.length) {
    console.error('Fixture checksums failed:');
    for (const p of problems) console.error(`  ${p}`);
    console.error('If the change is intended, run: npm run counts:write && npm run sums:write');
    return 1;
  }
  console.log(`Fixture checksums OK (${parseSums(fs.readFileSync(SUMS, 'utf8')).listed.size} files).`);
  return 0;
}

module.exports = { parseSums, problemsOf, sumsText, fixtureFiles, EXTRA };

if (require.main === module) {
  const arg = process.argv[2];
  if (process.argv.length === 3 && arg === '--write') write();
  else if (process.argv.length === 3 && arg === '--check') process.exit(check());
  else {
    console.error('usage: node tools/sums.js --check | --write');
    process.exit(2);
  }
}
