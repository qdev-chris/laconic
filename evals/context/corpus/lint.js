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

// Month names are case-sensitive so the modal `may` never reads as a month.
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';

const RULES = [
  {
    id: 'L01', severity: 'error', spec: 'Modal ladder',
    message: 'shouted modal or emphasis word; write it in lowercase',
    re: /\b(?:MUST|NEVER|SHOULD|AVOID|MAY|ALWAYS|CRITICAL|IMPORTANT|REQUIRED)\b/g,
  },
  {
    id: 'L02', severity: 'error', spec: 'Symbols',
    message: 'shorthand outside the symbol allowlist; write the whole word',
    re: /(?<![\w/])(?:w\/o|w\/|b\/c)(?![\w/])|(?<![^\s(])[&+](?![^\s)])|(?<!\S)@(?!\S)/gi,
  },
  {
    id: 'L03', severity: 'error', spec: 'G7',
    message: 'write "such as" before examples; a list without it is complete',
    re: /\b(?:e\.g\b\.?|i\.e\b\.?|etc\b(?!-)\.?)/gi,
  },
  {
    id: 'L04', severity: 'warning', spec: 'Drop list: articles',
    message: 'article; drop it unless meaning depends on it',
    re: /(?<![\w-])(?:the|an|a(?!\.m\b))(?![\w-])/gi,
  },
  {
    id: 'L05', severity: 'warning', spec: 'Drop list: wrappers and politeness',
    message: 'wrapper or politeness; state the instruction',
    re: /(?<![\w-])(?:I want you to|I need you to|I(?:'|\u2019)d like you to|I would like you to|can you|could you|would you|please|make sure|hi|hello|thanks(?! to\b)|thank you)(?![\w-])/gi,
  },
  {
    id: 'L06', severity: 'warning', spec: 'G12',
    message: 'filler hedge; delete it, or tag the claim verified, assumed, or unknown',
    re: /(?<![\w-])(?:I think|I believe|it seems|basically|actually|just|really|kind of|sort of)(?![\w-])/gi,
  },
  {
    id: 'L07', severity: 'warning', spec: 'G9',
    message: 'number written as a word; write the numeral',
    re: /(?<![\w-]|\bno )(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)(?![\w-])/gi,
  },
  {
    id: 'L08', severity: 'warning', spec: 'G10',
    message: 'date not in ISO 8601; write YYYY-MM-DD',
    re: new RegExp(`\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b`, 'g'),
  },
  {
    id: 'L09', severity: 'warning', spec: 'G10',
    message: 'clock time not in ISO 8601; write YYYY-MM-DDTHH:MM with a UTC offset',
    re: /\b\d{1,2}(?::\d{2})?\s?(?:(?:AM|PM)\b|a\.m\b\.?|p\.m\b\.?)/gi,
  },
  {
    id: 'L10', severity: 'warning', spec: 'G8',
    message: 'line starts with a pronoun; repeat the noun it stands for',
    // Group 1 is an optional leading key, group 2 the pronoun. No /i flag: `IT` and `He` are not pronouns.
    re: /^((?:[\w -]{1,30}:\s*)?)(it|its|they|them|their|this|that|these|those|he|she|It|Its|They|Them|Their|This|That|These|Those|She)\b/,
    lineStart: true,
  },
];

const LONG_LINE = {
  id: 'L11', severity: 'warning', spec: 'G1',
  message: `line over ${LONG_LINE_WORDS} words; check that it holds 1 instruction or 1 fact`,
};

const blank = (m) => ' '.repeat(m.length);

// Replace verbatim material with spaces so no rule fires inside it and columns stay true:
// backtick spans, double-quoted spans, URLs, and path-like tokens (any token holding "/").
// A quoted span must open and close on 1 line.
function stripVerbatim(line) {
  return line
    .replace(/(`+)(?:(?!\1).)*?\1/g, blank)
    .replace(/"[^"]*"/g, blank)
    .replace(/\u201c[^\u201d]*\u201d/g, blank)
    .replace(/https?:\/\/\S+/g, blank)
    .replace(/\S*\/\S*/g, (m) => (/^[(\[]*(?:w\/o?|b\/c)[)\]!?,.;:]*$/i.test(m) ? m : blank(m)));
}

// Replace a leading list marker ("- ", "* ", "+ ", "1. ") with spaces.
function stripListMarker(line) {
  return line.replace(/^(\s*)(?:[-*+]|\d+\.)\s+/, blank);
}

function lintText(text) {
  const findings = [];
  let fence = null; // the marker that opened the current fenced block, or null
  text.split(/\r?\n/).forEach((raw, i) => {
    const fm = raw.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fence) {
      // A fence closes on the same character, at least as long, with nothing after it.
      if (fm && fm[1][0] === fence[0] && fm[1].length >= fence.length && !fm[2].trim()) fence = null;
      return;
    }
    // "```code```" on 1 line is a code span, not the start of a block.
    if (fm && !(fm[1][0] === '`' && fm[2].includes('`'))) { fence = fm[1]; return; }
    const line = stripListMarker(stripVerbatim(raw));
    for (const rule of RULES) {
      if (rule.lineStart) {
        const m = line.trimStart().match(rule.re);
        if (m) findings.push(finding(rule, i, line.length - line.trimStart().length + m[1].length, m[2]));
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

function usage(out = console.error, prog = 'node tools/lint.js') {
  out([
    `usage: ${prog} [--json] [--strict] [file ...]`,
    `       ${prog} --pairs fixtures/pairs.json [--field laconic] [--strict]`,
    'Reads stdin when no file is given.',
  ].join('\n'));
}

// args: the command-line arguments after the program name. prog: the name usage lines show.
function main(args = process.argv.slice(2), prog = undefined) {
  const opts = { json: false, strict: false, pairs: null, field: 'laconic', files: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') opts.json = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--pairs') opts.pairs = args[++i];
    else if (a === '--field') opts.field = args[++i];
    else if (a === '-h' || a === '--help') { usage(console.log, prog); process.exit(0); }
    else if (a.startsWith('-')) { usage(undefined, prog); process.exit(2); }
    else opts.files.push(a);
  }
  if (opts.pairs === undefined || opts.field === undefined) { usage(undefined, prog); process.exit(2); }
  if (opts.pairs !== null && (opts.pairs === '' || opts.files.length)) { usage(undefined, prog); process.exit(2); }

  const inputs = [];
  const read = (f) => {
    try { return fs.readFileSync(f, 'utf8'); } catch (e) { console.error(`cannot read ${f}: ${e.code || e.message}`); process.exit(2); }
  };
  if (opts.pairs !== null) {
    let pairs;
    try { pairs = JSON.parse(read(opts.pairs)); } catch (e) { console.error(`${opts.pairs}: invalid JSON: ${e.message}`); process.exit(2); }
    if (!Array.isArray(pairs) || !pairs.length) { console.error(`${opts.pairs}: expected a JSON array of pairs`); process.exit(2); }
    pairs.forEach((p, index) => {
      const id = p && typeof p.id === 'string' ? p.id : `entry ${index + 1}`;
      if (!p || typeof p[opts.field] !== 'string') {
        console.error(`${opts.pairs}: ${id}: no "${opts.field}" field`);
        process.exit(2);
      }
      inputs.push({ source: `${opts.pairs}#${id}.${opts.field}`, text: p[opts.field] });
    });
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

module.exports = { lintText, RULES, LONG_LINE_WORDS, main };

if (require.main === module) main();
