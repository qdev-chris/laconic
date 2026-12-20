#!/usr/bin/env node
'use strict';
// Laconic linter. Checks text against the rules in SPEC.md that a script can test.
//
// Usage:
//   node tools/lint.js [--json] [--strict] [file ...]
//   node tools/lint.js --pairs fixtures/pairs.json [--field laconic] [--strict]
// Reads stdin when no file is given.
//
// Exit codes: 0 clean, 1 errors found (or any warning with --strict), 2 usage error.
//
// Errors are rule breaks a script can be sure of. Warnings are heuristics: read them,
// then fix the line or leave it if the flagged word carries meaning.
// A clean result does not prove a text is lossless. Evaluation E1 tests that.

const fs = require('fs');

const LONG_LINE_WORDS = 35;

const RULES = [
  {
    id: 'L01', severity: 'error', spec: 'Modal ladder',
    message: 'shouted modal or emphasis word; write it in lowercase',
    re: /\b(?:MUST|NEVER|SHOULD|ALWAYS|CRITICAL|IMPORTANT|REQUIRED)\b/g,
  },
  {
    id: 'L02', severity: 'error', spec: 'Symbols',
    message: 'shorthand outside the symbol allowlist; write the whole word',
    re: /(?<![\w/])(?:w\/o|w\/|b\/c)(?![\w/])|(?<=\s)[&+](?=\s)|(?<!\S)@(?!\S)/gi,
  },
  {
    id: 'L03', severity: 'error', spec: 'G7',
    message: 'write "such as" before examples; a list without it is complete',
    re: /\b(?:e\.g\.|i\.e\.|etc\b\.?)/gi,
  },
  {
    id: 'L04', severity: 'warning', spec: 'Drop list: articles',
    message: 'article; drop it unless meaning depends on it',
    re: /\b(?:the|a|an)\b/gi,
  },
  {
    id: 'L05', severity: 'warning', spec: 'Drop list: wrappers and politeness',
    message: 'wrapper or politeness; state the instruction',
    re: /\b(?:I want you to|I need you to|I'd like you to|can you|could you|would you|please|make sure|hi|hello|thanks|thank you)\b/gi,
  },
  {
    id: 'L06', severity: 'warning', spec: 'G12',
    message: 'filler hedge; delete it, or tag the claim verified, assumed, or unknown',
    re: /\b(?:I think|I believe|it seems|basically|actually|just|really|kind of|sort of)\b/gi,
  },
  {
    id: 'L07', severity: 'warning', spec: 'G9',
    message: 'number written as a word; write the numeral',
    re: /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|hundred|thousand)\b/gi,
  },
  {
    id: 'L08', severity: 'warning', spec: 'G10',
    message: 'date not in ISO 8601; write YYYY-MM-DD',
    re: /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?\b/g,
  },
  {
    id: 'L09', severity: 'warning', spec: 'G10',
    message: 'clock time not in ISO 8601; write YYYY-MM-DDTHH:MM with a UTC offset',
    re: /\b\d{1,2}(?::\d{2})?\s?(?:(?:AM|PM)\b|a\.m\.|p\.m\.)/gi,
  },
  {
    id: 'L10', severity: 'warning', spec: 'G8',
    message: 'line starts with a pronoun; repeat the noun it stands for',
    re: /^(?:[\w -]{1,30}:\s*)?(?:it|they|them|this|that|these|those|he|she)\b/i,
    lineStart: true,
  },
];

const LONG_LINE = {
  id: 'L11', severity: 'warning', spec: 'G1',
  message: `line over ${LONG_LINE_WORDS} words; check that it holds 1 instruction or 1 fact`,
};

const blank = (m) => ' '.repeat(m.length);

// Replace verbatim material with spaces so no rule fires inside it and columns stay true:
// backtick spans, double-quoted spans, URLs, and path-like tokens.
function stripVerbatim(line) {
  return line
    .replace(/`[^`]*`/g, blank)
    .replace(/"[^"]*"/g, blank)
    .replace(/\u201c[^\u201d]*\u201d/g, blank)
    .replace(/https?:\/\/\S+/g, blank)
    .replace(/\S*\/\S*/g, (m) => (/^(?:w\/o?|b\/c)[,.;:]?$/i.test(m) ? m : blank(m)));
}

// Replace a leading list marker ("- ", "* ", "1. ") with spaces.
function stripListMarker(line) {
  return line.replace(/^(\s*)(?:[-*]|\d+\.)\s+/, blank);
}

function lintText(text) {
  const findings = [];
  let inFence = false;
  text.split(/\r?\n/).forEach((raw, i) => {
    if (/^\s*```/.test(raw)) { inFence = !inFence; return; }
    if (inFence) return;
    const line = stripListMarker(stripVerbatim(raw));
    for (const rule of RULES) {
      if (rule.lineStart) {
        const m = line.trimStart().match(rule.re);
        if (m) findings.push(finding(rule, i, line.length - line.trimStart().length, m[0]));
        continue;
      }
      for (const m of line.matchAll(rule.re)) findings.push(finding(rule, i, m.index, m[0]));
    }
    const words = line.trim().split(/\s+/).filter(Boolean).length;
    if (words > LONG_LINE_WORDS) findings.push(finding(LONG_LINE, i, 0, `${words} words`));
  });
  return findings.sort((a, b) => a.line - b.line || a.col - b.col);
}

function finding(rule, lineIndex, col, match) {
  return {
    line: lineIndex + 1, col: col + 1, rule: rule.id, severity: rule.severity,
    spec: rule.spec, message: rule.message, match: match.trim(),
  };
}

function usage() {
  console.error([
    'usage: node tools/lint.js [--json] [--strict] [file ...]',
    '       node tools/lint.js --pairs fixtures/pairs.json [--field laconic] [--strict]',
    'Reads stdin when no file is given.',
  ].join('\n'));
}

function main() {
  const opts = { json: false, strict: false, pairs: null, field: 'laconic', files: [] };
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') opts.json = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--pairs') opts.pairs = args[++i];
    else if (a === '--field') opts.field = args[++i];
    else if (a === '-h' || a === '--help') { usage(); process.exit(0); }
    else if (a.startsWith('-')) { usage(); process.exit(2); }
    else opts.files.push(a);
  }
  if ((opts.pairs === undefined) || (opts.field === undefined)) { usage(); process.exit(2); }

  const inputs = [];
  const read = (f) => {
    try { return fs.readFileSync(f, 'utf8'); } catch (e) { console.error(`cannot read ${f}: ${e.code || e.message}`); process.exit(2); }
  };
  if (opts.pairs) {
    for (const p of JSON.parse(read(opts.pairs))) {
      if (typeof p[opts.field] !== 'string') {
        console.error(`${p.id}: no "${opts.field}" field`);
        process.exit(2);
      }
      inputs.push({ source: `${opts.pairs}#${p.id}.${opts.field}`, text: p[opts.field] });
    }
  } else if (opts.files.length) {
    for (const f of opts.files) inputs.push({ source: f, text: read(f) });
  } else {
    inputs.push({ source: '<stdin>', text: fs.readFileSync(0, 'utf8') });
  }

  const results = inputs.map(({ source, text }) => ({ source, findings: lintText(text) }));
  const all = results.flatMap((r) => r.findings);
  const errors = all.filter((f) => f.severity === 'error').length;
  const warnings = all.length - errors;

  if (opts.json) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const r of results) {
      for (const f of r.findings) {
        console.log(`${r.source}:${f.line}:${f.col}  ${f.severity.padEnd(7)}  ${f.rule} (${f.spec})  ${f.message}  [${f.match}]`);
      }
    }
    console.log(`${errors} errors, ${warnings} warnings in ${inputs.length} input${inputs.length === 1 ? '' : 's'}`);
  }
  process.exit(errors > 0 || (opts.strict && warnings > 0) ? 1 : 0);
}

module.exports = { lintText, RULES, LONG_LINE_WORDS };

if (require.main === module) main();
