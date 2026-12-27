#!/usr/bin/env node
'use strict';

// Packs a document for a Claude model: dense image pages with a list of its exact strings when that
// saves room, the plain text when it does not. See evals/context/USE.md.
//
//   node tools/pack.js FILE [--model M] [--size small|medium] [--no-list] [--list-budget N|all]
//                      [--layout auto|flow|lines|mixed] [--goal room|cost] [--cached] [--calls N]
//                      [--out DIR] [--json] [--force]
//
// FILE "-" or no FILE reads stdin. Without --out nothing is written, and the report is printed.
// With --out the directory gets page-001.png and so on, list.txt, message.json and report.json. Page
// files of an earlier run in that directory are removed first, so the pages there are those of
// message.json and no others.
// Exit codes: 0 the image form, 1 the text form (not worth it, or refused), 2 a usage or input
// error. An input that is empty or holds only spaces and line breaks is an input error.
// It makes no network call and loads no network client.

const fs = require('node:fs');
const path = require('node:path');
const { pack } = require('./context/pack.js');
const { formatList } = require('./context/exact.js');

const usage = (prog) => [
  `usage: ${prog} FILE [--model M] [--size small|medium] [--no-list] [--list-budget N|all]`,
  `       ${' '.repeat(prog.length)} [--layout auto|flow|lines|mixed] [--goal room|cost] [--cached] [--calls N]`,
  `       ${' '.repeat(prog.length)} [--out DIR] [--json] [--force]`,
  'Turns a document into Claude message content: image pages with a list of exact strings, or the text',
  'when images are not worth it. FILE "-" or no FILE reads stdin. --out DIR writes the pages, list.txt,',
  'message.json and report.json, and removes the page files of an earlier run there. --list-budget is the',
  'most tokens the list may take: a fifth of the image tokens by default, "all" for every string found.',
  'Exit codes: 0 image form, 1 text form, 2 usage or input error.',
].join('\n');

class UsageError extends Error {}

const VALUES = { '--model': 'model', '--size': 'size', '--list-budget': 'listBudget', '--layout': 'layout', '--goal': 'goal', '--calls': 'calls', '--out': 'out' };
const FLAGS = { '--cached': ['cached', true], '--force': ['force', true], '--json': ['json', true], '--no-list': ['list', false], '--help': ['help', true], '-h': ['help', true] };

function parseArgs(args) {
  const o = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    // Own keys only: a file may be named constructor.
    if (Object.hasOwn(VALUES, a)) {
      if (args[i + 1] === undefined) throw new UsageError(`${a} needs a value`);
      o[VALUES[a]] = args[++i];
    } else if (Object.hasOwn(FLAGS, a)) o[FLAGS[a][0]] = FLAGS[a][1];
    else if (a !== '-' && a.startsWith('-')) throw new UsageError(`unknown argument ${a}`);
    else if (o.file !== undefined) throw new UsageError('give 1 file');
    else o.file = a;
  }
  if (o.calls !== undefined) {
    if (!/^[1-9]\d*$/.test(o.calls)) throw new UsageError('--calls is a whole number of 1 or more');
    o.calls = Number(o.calls);
  }
  if (o.listBudget !== undefined && o.listBudget !== 'all') {
    if (!/^\d+$/.test(o.listBudget)) throw new UsageError('--list-budget is a whole number of tokens of 0 or more, or "all"');
    o.listBudget = Number(o.listBudget);
  }
  return o;
}

function readInput(file) {
  const stdin = file === undefined || file === '-';
  const name = stdin ? 'stdin' : file;
  if (stdin && process.stdin.isTTY) throw new UsageError('give a file, or send the text on stdin');
  let text;
  try {
    text = fs.readFileSync(stdin ? 0 : file, 'utf8');
  } catch (e) {
    throw new UsageError(`cannot read ${name}: ${e.message}`);
  }
  if (text.includes('\0')) throw new UsageError(`${name} is not a text file`);
  // An empty text block is no message content, so there is nothing to hand back as the text form.
  if (text.trim() === '') throw new UsageError(`${name} is empty`);
  return text;
}

const n = (x) => x.toLocaleString('en-US');
// Dollars, with enough digits to tell a small sum from nothing.
function usd(x) {
  if (x === 0) return '$0';
  if (Math.abs(x) < 0.0001) return 'under $0.0001';
  return `$${x.toFixed(Math.abs(x) >= 1 ? 2 : Math.abs(x) >= 0.01 ? 3 : 4)}`;
}
const range = (r, f = n) => (r.low === r.high ? f(r.low) : `${f(r.low)} to ${f(r.high)}`);
const count = (k, word) => `${n(k)} ${word}${k === 1 ? '' : 's'}`;

// The list as it goes out, and how many exact strings were found in the document.
function listLine(r) {
  const found = r.exactItems.length;
  if (!r.list) return found ? `no list (${count(found, 'exact string')} found)` : 'no exact strings found';
  return r.listItems.length === found ? `list of ${count(found, 'exact string')}` : `list of ${n(r.listItems.length)} of the ${count(found, 'exact string')} found`;
}

function headline(r) {
  const images = `${count(r.pages, 'image')}${r.list ? ' and a list' : ''}`;
  if (r.form === 'text') return `${r.verdict}: send this document as text.`;
  return r.forced ? `${r.verdict}, but forced: this document goes as ${images}.` : `${r.verdict}: send this document as ${images}.`;
}

function moneyLines(r) {
  const m = r.money;
  if (!m) return [`Money: no price is stored for ${r.model}.`];
  const out = [`Money for the input of 1 call: ${usd(m.perCallUncached.image)} as images against ${range(m.perCallUncached.text, usd)} as text. Read from a cache: ${usd(m.perCallCached.image)} against ${range(m.perCallCached.text, usd)}.`];
  if (m.overCalls.calls > 1) out.push(`Over ${m.overCalls.calls} calls${m.overCalls.cached ? ' with a cache' : ''}: ${usd(m.overCalls.image)} as images against ${range(m.overCalls.text, usd)} as text.`);
  const measured = m.measuredExtraOutputTokens === null
    ? 'How much more this model writes from images was not measured for this form.'
    : `In the trial the model wrote ${m.measuredExtraOutputTokens} more a call from this form than from text.`;
  out.push(`Output: ${range(m.breakEvenExtraOutputTokens)} more output tokens a call would spend the saving${r.cached ? ' of a cached call' : ''}. ${measured}`);
  return out;
}

// The report in plain lines, for a reader who does not know the terms. The evidence line is last.
function lines(r) {
  const changed = r.changes.reduce((a, c) => a + c.count, 0);
  return [
    headline(r),
    `Why: ${r.reason}.`,
    `Settings: ${r.model}, ${r.size} print, ${r.layout} layout, ${listLine(r)}.`,
    `Tokens as images: ${n(r.sentTokens)} (${n(r.imageTokens)} for ${count(r.pages, 'page')}, exact; about ${n(r.listTokens)} for the list and ${n(r.noteTokens)} for the note).`,
    `Tokens as text: about ${range(r.textTokens)}, an estimate from ${count(r.characters, 'character')}.`,
    r.savedPercent.high > 0
      ? `Saving: ${range(r.savedPercent, (x) => `${x}%`)} of the input tokens, so ${range(r.windowRoom, String)} times as much text fits in the window.`
      : 'Saving: none. The image form takes more tokens than the text.',
    ...moneyLines(r),
    `Check: ${r.roundTrip ? 'the pages read back to the text exactly' : 'the pages do not read back to the text'}. ${count(changed, 'character')} replaced by a plain form, ${r.escapes.count} drawn as an escape.`,
    ...r.warnings.map((w) => `Warning: ${w}`),
    r.evidence.line,
  ];
}

// The PNG pages of a content array.
const pagesOf = (content) => content.filter((b) => b.type === 'image').map((b) => Buffer.from(b.source.data, 'base64'));
// The name of a page file, and no other file: page-001.png, page-1000.png.
const PAGE_FILE = /^page-\d{3,}\.png$/;

// Writes the files of 1 run. Page files of an earlier run are removed first: a shorter document, or
// one that goes as text, would otherwise leave pages of another document beside its message.json.
function writeOut(dir, content, report) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) if (PAGE_FILE.test(name)) fs.rmSync(path.join(dir, name));
  pagesOf(content).forEach((png, i) => fs.writeFileSync(path.join(dir, `page-${String(i + 1).padStart(3, '0')}.png`), png));
  fs.writeFileSync(path.join(dir, 'list.txt'), `${formatList(report.listItems)}\n`);
  fs.writeFileSync(path.join(dir, 'message.json'), `${JSON.stringify(content, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
}

// Returns the exit code.
function main(args = process.argv.slice(2), prog = 'node tools/pack.js') {
  let o;
  let result;
  try {
    o = parseArgs(args);
    if (o.help) {
      console.log(usage(prog));
      return 0;
    }
    const { file, out, json, help, ...options } = o;
    const text = readInput(file);
    try {
      result = pack(text, options);
    } catch (e) {
      throw new UsageError(e.message); // pack() throws only on a bad option
    }
    if (out) {
      try {
        writeOut(out, result.content, result.report);
      } catch (e) {
        throw new UsageError(`cannot write to ${out}: ${e.message}`);
      }
    }
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(e.message);
    console.error(usage(prog));
    return 2;
  }
  const { report } = result;
  if (o.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(lines(report).join('\n'));
    if (o.out) console.log(`Wrote ${report.form === 'image' ? `${count(report.pages, 'page')}, ` : ''}list.txt, message.json and report.json to ${o.out}`);
  }
  return report.form === 'image' ? 0 : 1;
}

module.exports = { main, parseArgs, lines, pagesOf, writeOut };
if (require.main === module) process.exitCode = main();
