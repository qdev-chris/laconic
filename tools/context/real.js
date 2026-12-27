'use strict';

// Builds the 12 real texts of stage 1 of evals/context/PLAN.md: 4 kinds of file from this repo, each
// as 2 texts of about 6,000 characters and 1 of about 24,000. The files are frozen copies in evals/context/corpus/. A text is a run of whole lines
// of 1 file, with fresh values planted in lines that fit the kind. No model writes any of it.
//
// A text has 12 questions: 3 planted codes, 3 planted numbers, 3 lookups in the real content, and 3
// things that the text never states. The key of a lookup is certain because the label it asks about
// occurs once in the text and the answer stands beside it. A lookup whose answer the question gives
// away is not asked.

const fs = require('node:fs');
const path = require('node:path');
const { mulberry32 } = require('../e2/stats.js');
const { makeTexts, ATTRIBUTES, SAY, UNITS, pick, shuffle, valueOf } = require('./texts.js');
const { prepare, render } = require('./page.js');
const { extractExact, budgetList, defaultListBudget, countTiers } = require('./exact.js');

const CORPUS = path.join(__dirname, '..', '..', 'evals', 'context', 'corpus');
const SEED = 20261226;
const REAL_LENGTHS = [6000, 6000, 24000]; // the texts of 1 kind
const PER_KIND = 3;
const PLANTABLE = Object.keys(ATTRIBUTES).filter((a) => ATTRIBUTES[a].type !== 'fact');
const COMMIT = /^([0-9a-f]{7,12}) (\d{4}-\d\d-\d\d) (.+)$/;
// A field of the JSON logs is named like this in the made-up texts too.
const keyOf = (a) => ({ timeout: 'timeout_ms', size: 'size_kb' }[a] || a);
const quoted = (a, v) => (ATTRIBUTES[a].type === 'number' ? v : `"${v}"`);

// For each kind: the file of each of its 3 texts, where a text may start, where a planted line may go, how a
// planted value is written, and the lookups that the real lines offer.
const KINDS = {
  prose: {
    name: 'Prose',
    files: ['SPEC.md', 'repo-README.md', 'evals-README.md'],
    starts: (l) => /^#/.test(l),
    // Between 2 paragraphs, as a paragraph of its own.
    fits: (lines, i) => lines[i] === '' && i > 0 && lines[i - 1] !== '',
    plant: (f) => ['', SAY.report[f.attribute](f.unit, f.value)],
    lookups(lines) {
      const out = [];
      for (const l of lines) {
        const h = /^#{1,6} (\d+(?:\.\d+)*)\.? (\S.*)$/.exec(l);
        if (h) out.push({ label: h[2], answer: h[1], ask: `What is the number of the section with the heading "${h[2]}"?`, once: new RegExp(`^#+ .*${escape(h[2])}$`, 'gm') });
        for (const m of l.matchAll(/\[([^\]\[]{3,60})\]\(([^)\s]+)\)/g)) out.push({ label: m[1], answer: m[2], ask: `What address does the link with the text "${m[1]}" point to?`, once: new RegExp(escape(`[${m[1]}]`), 'g') });
      }
      return out;
    },
  },
  code: {
    name: 'Source code',
    files: ['lint.js', 'count.js', 'eval-relay.js'],
    starts: (l) => /^(?:const|function|async function|\/\/) /.test(l),
    // Before a statement, at its depth, and never inside a comment block or a literal of many lines.
    fits: (lines, i) => /^\s*(?:const|let|function|async function|if|for|return) /.test(lines[i]) && /^$|[;{}]$/.test(lines[i - 1] || ''),
    // The name of the constant says nothing. The unit and the attribute are in the comment only, which
    // the list of exact strings does not carry, so the list cannot link a value to what it belongs to.
    plant: (f, next, id, n) => [`${/^\s*/.exec(next)[0]}const ${PLANTED_NAME}${n} = ${quoted(f.attribute, f.value).replace(/"/g, "'")}; // ${ATTRIBUTES[f.attribute].ask} of ${f.unit}`],
    lookups(lines) {
      const out = [];
      for (const l of lines) {
        // A constant that is set once, on 1 line, to a short expression. Every declaration of the name
        // counts, also one that takes the name out of an object or a list, or as a parameter.
        const c = /^\s*const (\w+) = ([^`{}]{1,48});(?:\s*\/\/.*)?$/.exec(l);
        if (c && !TRIVIAL.test(c[2])) out.push({ label: c[1], answer: c[2], ask: `In the code, what is the constant "${c[1]}" set to? Copy the expression exactly.`, once: new RegExp(`\\b(?:const|let|var|function)\\b[^=;\\n]*\\b${c[1]}\\b`, 'g') });
        const r = /\bid: '(\w+)',.*\bspec: '([^'\\]{1,40})'/.exec(l);
        if (r) out.push({ label: r[1], answer: r[2], ask: `In the code, what is the spec of the rule with the id "${r[1]}"?`, once: new RegExp(`'${r[1]}'`, 'g') });
        const p = /^\s*(\w+): (\d[\d_.]*|'[^'\\]{1,40}'),(?:\s*\/\/.*)?$/.exec(l);
        if (p) out.push({ label: p[1], answer: p[2].replace(/^'|'$/g, ''), ask: `In the code, what value does the property "${p[1]}" have?`, once: new RegExp(`\\b${p[1]}\\b`, 'g') });
      }
      return out;
    },
  },
  data: {
    name: 'Structured data',
    files: ['package-lock.json', 'package-lock.json', 'package-lock.json'],
    starts: () => true,
    // Before a field with a plain value, at its depth, so the planted field reads as its neighbour.
    fits: (lines, i) => /^\s+"[^"]+": (?:"[^"]*"|\d+|true|false),?$/.test(lines[i]),
    plant: (f, next) => [`${/^\s*/.exec(next)[0]}"${f.unit}.${keyOf(f.attribute)}": ${quoted(f.attribute, f.value)},`],
    lookups(lines) {
      const out = [];
      lines.forEach((l, i) => {
        const p = /^\s*"(node_modules\/[^"]+)": \{$/.exec(l);
        const v = p && /^\s*"version": "([^"]+)",?$/.exec(lines[i + 1] || '');
        if (v) out.push({ label: p[1], answer: v[1], ask: `What version does the file give for "${p[1]}"?`, once: new RegExp(escape(`"${p[1]}"`), 'g') });
      });
      return out;
    },
  },
  commits: {
    name: 'Commit log',
    files: ['commits.txt', 'commits.txt', 'commits.txt'],
    starts: (l) => COMMIT.test(l),
    // Every line of a commit log has a commit id of its own, so a planted one would have 2 answers.
    skip: ['commit'],
    fits: (lines, i) => COMMIT.test(lines[i]),
    // A commit of its own, with the date of the next one and a made-up id that no real commit has.
    plant: (f, next, id) => [`${id} ${COMMIT.exec(next)[2]} Record ${ATTRIBUTES[f.attribute].ask} ${f.value} for ${f.unit}`, '', `1    0    notes/${f.unit}.md`],
    lookups(lines) {
      return lines.map((l) => COMMIT.exec(l)).filter(Boolean).map((m) => ({ label: m[3], answer: m[1], type: 'code', ask: `What is the commit id of the commit with the subject "${m[3]}"?`, once: new RegExp(`^[0-9a-f]+ \\S+ ${escape(m[3])}$`, 'gm') }));
    },
  },
};

// An expression that a reader could name without the text, or that reads as "no answer".
const TRIVIAL = /^(?:.|\[\]|\{\}|null|undefined|true|false|-?\d|''|""|new (?:Map|Set)\(\))$/;
// The constant of a planted line is named with this and its place among the planted lines.
const PLANTED_NAME = 'ADDED_';
// True when the question gives the answer away: apart from capitals and signs, the label of a lookup
// is its answer, holds it, or is most of it. A link named "Evaluation" that points to "#evaluation" is
// such a one, and so is "code of conduct" for "CODE_OF_CONDUCT.md".
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
function givenAway(label, answer) {
  const [l, a] = [squash(label), squash(answer)];
  return a === l || (a.length >= 4 && l.includes(a)) || (a.includes(l) && l.length >= 0.7 * a.length);
}

function escape(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
const count = (text, re) => (text.match(re) || []).length;
// Every file of the corpus as 1 string, read once.
let corpusText = null;
const corpus = () => (corpusText = corpusText || fs.readdirSync(CORPUS).sort().map((f) => fs.readFileSync(path.join(CORPUS, f), 'utf8')).join('\n'));

// The runs of whole lines of about `budget` characters that a text may be, in a seeded order. A file
// shorter than the budget gives 1 run, the whole file. taken holds the runs that earlier texts took
// from this file. The runs that stay clear of them come first.
function runs(rng, lines, budget, starts, taken) {
  const runFrom = (start) => {
    let end = start;
    for (let n = -1; end < lines.length && n + lines[end].length + 1 <= budget; end++) n += lines[end].length + 1;
    return [start, end];
  };
  const all = lines.map((l, i) => i).filter((i) => starts(lines[i])).map(runFrom);
  const full = shuffle(rng, all.filter(([, end], i) => end < lines.length || i === 0));
  const clear = ([a, b]) => taken.every(([c, d]) => b <= c || a >= d);
  return [...full.filter(clear), ...full.filter((r) => !clear(r))];
}

// The lookups that some lines of a kind offer. A lookup counts only when its label is in the whole text
// once and the question does not give its answer away.
function lookupsFor(kind, lines, whole = lines.join('\n')) {
  const found = KINDS[kind].lookups(lines).filter((x) => count(whole, x.once) === 1 && /^[\x20-\x7e]+$/.test(x.label + x.answer) && !x.label.includes('"') && !givenAway(x.label, x.answer));
  return found.filter((x, i) => found.findIndex((y) => y.label === x.label) === i);
}

function makeRealText(rng, used, taken, { id, kind, chars, file }) {
  const k = KINDS[kind];
  const source = prepare(fs.readFileSync(path.join(CORPUS, file), 'utf8')).text.replace(/\n+$/, '').split('\n');
  if (source.some((l) => l.includes(PLANTED_NAME))) throw new Error(`${id}: ${file} holds the name of a planted constant`);
  const total = source.join('\n').length;
  // About 1 planted value per 1,000 characters, half of them codes, and at least 3 of each.
  const half = Math.max(PER_KIND, Math.round(Math.min(chars, total) / 2000));
  const units = shuffle(rng, UNITS).slice(0, 2 * half);
  const fresh = (attribute) => {
    // A planted value must not occur in any file of the corpus, also not inside a longer string.
    for (;;) {
      const v = valueOf(rng, attribute, used);
      if (!corpus().includes(v)) return v;
    }
  };
  const facts = units.map((unit, i) => {
    const attribute = pick(rng, PLANTABLE.filter((a) => ATTRIBUTES[a].type === (i < half ? 'code' : 'number') && !(k.skip || []).includes(a)));
    return { unit, attribute, type: ATTRIBUTES[attribute].type, value: fresh(attribute) };
  });
  const ids = facts.map(() => {
    for (;;) {
      const v = Array.from({ length: 7 }, () => pick(rng, [...'0123456789abcdef'])).join('');
      if (used.has(v) || corpus().includes(v)) continue;
      used.add(v);
      return v;
    }
  });
  // The planted lines are sized first, so that the text with them stays within its length.
  const sample = facts.map((f, i) => k.plant(f, source.find((l, j) => k.fits(source, j)), ids[i], facts.length).join('\n').length + 1);
  // The first run with 3 lookups is taken.
  const lookupsOf = (lines, whole) => lookupsFor(kind, lines, whole);
  const run = runs(rng, source, chars - sample.reduce((a, b) => a + b, 0) - 12 * facts.length, k.starts, taken).find(([a, b]) => lookupsOf(source.slice(a, b)).length >= PER_KIND);
  if (!run) throw new Error(`${id}: no part of ${file} offers ${PER_KIND} lookups`);
  taken.push(run);
  const lines = source.slice(...run);
  const places = shuffle(rng, lines.map((l, i) => i).filter((i) => i > 0 && k.fits(lines, i))).slice(0, facts.length).sort((a, b) => a - b);
  if (places.length < facts.length) throw new Error(`${id}: ${file} has ${places.length} places for ${facts.length} planted lines`);
  const order = shuffle(rng, facts.map((f, i) => i));
  const out = [];
  // The same lines with every planted line left empty, to find the lookups in.
  const real = [];
  lines.forEach((l, i) => {
    const at = places.indexOf(i);
    const added = at >= 0 ? k.plant(facts[order[at]], l, ids[order[at]], at + 1) : [];
    out.push(...added, l);
    real.push(...added.map(() => ''), l);
  });
  const text = out.join('\n');
  if (prepare(text).text !== text) throw new Error(`${id}: the text is not in its prepared form`);

  // Only a real line can be a lookup, and its label must still be in the text once after the planting.
  // A planted line may stand between a label and its answer. Then the lookup is not asked.
  const chosen = shuffle(rng, lookupsOf(real, text)).slice(0, PER_KIND);
  if (chosen.length < PER_KIND) throw new Error(`${id}: ${file} offers ${chosen.length} lookups`);
  const questions = [];
  for (const type of ['code', 'number']) {
    for (const f of shuffle(rng, facts.filter((x) => x.type === type)).slice(0, PER_KIND)) questions.push({ kind: type, type, unit: f.unit, attribute: f.attribute, answer: f.value, ask: askOf(f) });
  }
  for (const x of chosen) questions.push({ kind: 'lookup', type: x.type || 'text', unit: x.label, attribute: null, answer: x.answer, ask: x.ask });
  // Never stated, as in the made-up texts: the unit is in the text, and the text gives the attribute
  // for another unit. Every planted unit has 1 attribute, so any other attribute is a fair trap.
  const stated = [...new Set(facts.map((f) => f.attribute))];
  const traps = shuffle(rng, facts.flatMap((f) => stated.filter((a) => a !== f.attribute).map((attribute) => ({ unit: f.unit, attribute }))));
  for (const t of traps.filter((x, i) => traps.findIndex((y) => y.unit === x.unit) === i).slice(0, PER_KIND)) questions.push({ kind: 'never', type: ATTRIBUTES[t.attribute].type, ...t, answer: null, ask: askOf(t) });
  // What a user of the list would get for this file: the strings a script finds, not the answer key,
  // cut to the budget that tools/context/pack.js gives a list by default. The budget comes from the
  // small pages of the text, so every form with a list sends the same list.
  const exact = extractExact(text, { max: Infinity });
  const listBudget = defaultListBudget(render(text, { size: 'small', layout: 'auto' }).tokens);
  const sent = budgetList(exact, { maxTokens: listBudget });
  // The budget cuts the list, so it holds the asked value of some questions and not of others. Each
  // question that has an answer says which, and the report counts the 2 cases apart.
  for (const q of questions) if (q.kind !== 'never') q.inList = sent.items.includes(q.answer);
  return {
    id, set: 'real', kind, genre: kind, chars, source: file, text,
    list: sent.items, listTokens: sent.tokens, listBudget,
    // listCut counts the strings found and not sent, and listCutByTier splits it by tier.
    listCut: exact.items.length - sent.items.length, listCutByTier: sent.cut, listSent: sent.sent,
    // Every string found, with its tier: what a check of an answer runs against.
    listFound: exact.items, listFoundTiers: exact.tiers,
    planted: facts,
    questions: shuffle(rng, questions).map((q, i) => ({ id: i + 1, ...q })),
  };
}

const askOf = ({ unit, attribute }) => `What is the ${ATTRIBUTES[attribute].ask} of ${unit}?`;

// Every code and number of the made-up texts, so that no planted value repeats one.
function madeUpValues() {
  return new Set(['full', 'practice'].flatMap((s) => makeTexts(s)).flatMap((t) => t.list));
}

// The 12 real texts: each kind twice at about 6,000 characters and once at about 24,000. The 2 short
// texts of a kind never share a line. The long text shares lines with them where 1 file serves all 3.
function makeRealTexts(seed = SEED) {
  const rng = mulberry32(seed);
  const used = madeUpValues();
  const cells = Object.keys(KINDS).flatMap((kind) => REAL_LENGTHS.map((chars, i) => ({ kind, chars, file: KINDS[kind].files[i] })));
  const taken = new Map(cells.map((c) => [c.file, []]));
  return cells.map((c, i) => makeRealText(rng, used, c.chars === REAL_LENGTHS.at(-1) ? [] : taken.get(c.file), { id: `R${String(i + 1).padStart(2, '0')}`, ...c }));
}

module.exports = { makeRealTexts, lookupsFor, KINDS, REAL_LENGTHS, SEED, CORPUS };
