#!/usr/bin/env node
'use strict';
// Writes or checks fixtures/SHA256SUMS. The format matches the sha256sum tool,
// so `cd fixtures && sha256sum -c SHA256SUMS` gives the same answer.
//
// Usage: node tools/sums.js --check | --write

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'fixtures');
const SUMS = path.join(DIR, 'SHA256SUMS');

const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(DIR, file))).digest('hex');
const fixtureFiles = () => fs.readdirSync(DIR).filter((f) => f !== 'SHA256SUMS' && !f.startsWith('.')).sort();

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
  const listed = new Map(
    fs.readFileSync(SUMS, 'utf8').trim().split('\n').map((line) => {
      const [sum, file] = line.split(/\s+\*?/);
      return [file, sum];
    }),
  );
  const problems = [];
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

const arg = process.argv[2];
if (arg === '--write') write();
else if (arg === '--check') process.exit(check());
else {
  console.error('usage: node tools/sums.js --check | --write');
  process.exit(2);
}
