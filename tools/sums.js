#!/usr/bin/env node
'use strict';
// Writes or checks fixtures/SHA256SUMS. The format matches the sha256sum tool,
// so `cd fixtures && sha256sum -c SHA256SUMS` reads the same file. This tool is
// stricter: it also fails on a fixture file that is not listed, on a duplicate
// entry, and on a malformed line. It covers the files directly in fixtures/,
// not subdirectories or dotfiles.
//
// Usage: node tools/sums.js --check | --write

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'fixtures');
const SUMS = path.join(DIR, 'SHA256SUMS');

const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(DIR, file))).digest('hex');
const fixtureFiles = () => fs.readdirSync(DIR, { withFileTypes: true })
  .filter((e) => e.isFile() && e.name !== 'SHA256SUMS' && !e.name.startsWith('.'))
  .map((e) => e.name)
  .sort();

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

function write() {
  const lines = fixtureFiles().map((f) => `${hash(f)}  ${f}`);
  fs.writeFileSync(SUMS, `${lines.join('\n')}\n`);
  console.log(`Wrote fixtures/SHA256SUMS (${lines.length} files)`);
}

function check() {
  if (!fs.existsSync(SUMS)) {
    console.error('fixtures/SHA256SUMS is missing; run: npm run sums:write');
    return 1;
  }
  const { listed, problems } = parseSums(fs.readFileSync(SUMS, 'utf8'));
  for (const f of fixtureFiles()) {
    if (!listed.has(f)) problems.push(`${f}: not listed in SHA256SUMS`);
    else if (listed.get(f) !== hash(f)) problems.push(`${f}: checksum differs`);
  }
  for (const f of listed.keys()) if (!fs.existsSync(path.join(DIR, f))) problems.push(`${f}: listed but missing`);
  if (problems.length) {
    console.error('Fixture checksums failed:');
    for (const p of problems) console.error(`  ${p}`);
    console.error('If the change is intended, run: npm run counts:write && npm run sums:write');
    return 1;
  }
  console.log(`Fixture checksums OK (${listed.size} files).`);
  return 0;
}

module.exports = { parseSums };

if (require.main === module) {
  const arg = process.argv[2];
  if (process.argv.length === 3 && arg === '--write') write();
  else if (process.argv.length === 3 && arg === '--check') process.exit(check());
  else {
    console.error('usage: node tools/sums.js --check | --write');
    process.exit(2);
  }
}
