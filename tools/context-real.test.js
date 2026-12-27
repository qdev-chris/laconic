'use strict';

// The real files of the reading test, the worked questions of the made-up texts, and the page on which
// a person checks a sample. Every answer key is checked here a second time, by other code than the
// code that made it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const read = require('./eval-read.js');
const page = require('./context/page.js');
const exact = require('./context/exact.js');
const { makeRealTexts, KINDS, CORPUS, lookupsFor } = require('./context/real.js');
const review = require('./context/review-page.js');

const FULL = read.loadTexts('full');
const MADE = FULL.filter((t) => t.set === 'made');
const REAL = FULL.filter((t) => t.set === 'real');
const PRACTICE = read.loadTexts('practice');
const count = (text, part) => text.split(part).length - 1;
// The words that name each attribute in a line, written here a second time.
const NAMES = { build: /build/i, commit: /commit/i, trace: /trace/i, rows: /row count|rows/i, timeout: /timeout/i, size: /size/i, region: /region/, state: /\bstate\b/, priority: /priority/, team: /\bteam\b/ };

test('the corpus is the frozen copy that the texts were cut from', () => {
  const sums = {
    'SPEC.md': '4a69116fbdfa01ee15709b8336e4fa0810cc8a19ae9dee8f085fe8c88716790f',
    'commits.txt': 'd6c61fd381fc2e5801e9c00718d04790a159d3a07613c0718e11e5b291e53282',
    'count.js': 'a3a9343f64d061e7f5ea56d4c0df8d9418992c4bdfcfc5f4fe2d04be5b9d70e9',
    'eval-relay.js': '05cf181d148fc92a2d3243915b9e3caa30a6fa5323e8fb0a1f6539bd9cef7435',
    'evals-README.md': '3642e7dd3b7f8e20c27fb646d5361df79ae0a7ad5877822c327f2ff6ef487c24',
    'lint.js': '37ff0022a6c008715ab76ed5e6e2375baed2d610c4a6879a154bf2e137cbdd7e',
    'package-lock.json': 'b051ccb8dd09fe8253d87620db271e1ded0a865d4a5dec22a04dd7ba0e8b548b',
    'repo-README.md': '2ace1f1ddd102f22113f91f4cf180b48c4690ce9c790d3d293993fcc132fdb56',
  };
  for (const [file, sum] of Object.entries(sums)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(CORPUS, file))).digest('hex'), sum, file);
  assert.deepEqual(fs.readdirSync(CORPUS).sort(), [...Object.keys(sums), 'README.md'].sort());
  // The log holds commit ids, dates, subjects and file names, and no address of a person.
  assert.doesNotMatch(fs.readFileSync(path.join(CORPUS, 'commits.txt'), 'utf8'), /@[\w-]+\.\w|Author|<\w/);
  for (const k of Object.values(KINDS)) for (const f of k.files) assert.ok(f in sums);
});

test('the README of the corpus gives the sizes of the commit log and what it holds of a person', () => {
  const readme = fs.readFileSync(path.join(CORPUS, 'README.md'), 'utf8');
  const log = fs.readFileSync(path.join(CORPUS, 'commits.txt'), 'utf8');
  const about = (n, to) => (Math.round(n / to) * to).toLocaleString('en-US');
  const commits = log.split('\n').filter((l) => /^[0-9a-f]{7,} \d{4}-\d\d-\d\d /.test(l)).length;
  const long = REAL.find((t) => t.source === 'commits.txt' && t.chars === 24000);
  // The file and its long text differ in length: each tab is drawn as 4 spaces, and commits are planted.
  assert.ok(log.includes('\t') && !long.text.includes('\t'));
  assert.ok(readme.includes(`- The log has ${commits} commits and about ${about(log.length, 100)} characters. With its tabs drawn as 4 spaces and ${long.planted.length} planted commits, its long text is the whole log and has about ${about(long.text.length, 1000)} characters, which is shorter than 24,000.`));
  assert.ok(readme.includes(`2 texts of about 6,000 characters and 1 of about ${about(long.text.length, 1000)} |`));
  assert.ok(readme.includes(`The lock file has about ${about(fs.readFileSync(path.join(CORPUS, 'package-lock.json'), 'utf8').length, 100)} characters.`));
  // No author field and no address. The account name of the repo does stand in the merge subjects.
  assert.match(readme, /It holds no author field and no email address\. The account name of the repo is in the subjects of the merge commits\./);
  assert.doesNotMatch(readme, /no author name/);
  const merges = log.split('\n').filter((l) => / Merge pull request #\d+ from [\w-]+\//.test(l));
  assert.ok(merges.length > 0);
  const account = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).repository;
  assert.ok(merges.every((l) => JSON.stringify(account).includes(/ from ([\w-]+)\//.exec(l)[1])), 'a merge subject names another account than the repo');
});

test('there are 12 real texts, 3 of each kind, and the same seed makes the same texts', () => {
  assert.deepEqual(REAL.map((t) => `${t.id} ${t.kind} ${t.chars}`), ['prose', 'code', 'data', 'commits'].flatMap((k, i) => [6000, 6000, 24000].map((c, j) => `R${String(3 * i + j + 1).padStart(2, '0')} ${k} ${c}`)));
  const again = makeRealTexts();
  assert.deepEqual(again.map((t) => [t.text, t.questions, t.list]), REAL.map((t) => [t.text, t.questions, t.list]));
  assert.notEqual(makeRealTexts(5)[0].text, REAL[0].text);
  for (const t of REAL) {
    assert.equal(t.set, 'real');
    assert.equal(t.genre, t.kind);
    // The commit log is shorter than 24,000 characters, so its long text is the whole log.
    assert.ok(t.text.length <= t.chars && t.text.length > (t.id === 'R12' ? 0.85 : 0.95) * t.chars, `${t.id} ${t.text.length}`);
    assert.equal(page.prepare(t.text).text, t.text);
    // About 1 planted value for each 1,000 characters, half of them codes.
    assert.ok(t.planted.length >= 6 && t.planted.length % 2 === 0 && Math.abs(t.planted.length - t.text.length / 1000) < 2.5, `${t.id} ${t.planted.length}`);
  }
});

test('a real text is 1 run of whole lines of its file, with only the planted lines added', () => {
  const runs = {};
  for (const t of REAL) {
    const source = page.prepare(fs.readFileSync(path.join(CORPUS, t.source), 'utf8')).text.replace(/\n+$/, '').split('\n');
    const lines = t.text.split('\n');
    // Walk the text and the file together: a line that is not the next line of the file is planted.
    const first = source.indexOf(lines[0]);
    const starts = source.map((l, i) => i).filter((i) => source[i] === lines[0]);
    const fit = starts.map((start) => {
      let at = start;
      const added = [];
      for (const l of lines) {
        if (source[at] === l) at += 1;
        else added.push(l);
      }
      return { start, end: at, added };
    }).sort((a, b) => a.added.length - b.added.length)[0];
    assert.ok(first >= 0, t.id);
    // Each planted value brings 1 line, or 3 in the commit log, and nothing else is added.
    assert.equal(fit.added.length, t.planted.length * (t.kind === 'commits' ? 3 : t.kind === 'prose' ? 2 : 1), t.id);
    for (const f of t.planted) assert.equal(fit.added.filter((l) => l.includes(f.value) && l.includes(f.unit)).length, 1, `${t.id} ${f.value}`);
    assert.equal(fit.end - fit.start, lines.length - fit.added.length);
    (runs[t.source] = runs[t.source] || []).push({ ...fit, chars: t.chars });
  }
  // The 2 short texts of a kind do not share a line of their file.
  for (const [file, rs] of Object.entries(runs)) {
    const short = rs.filter((r) => r.chars === 6000);
    if (short.length === 2) assert.ok(short[0].end <= short[1].start || short[1].end <= short[0].start, file);
  }
});

test('every planted value is in its text once, and no value is shared between texts or sets', () => {
  const where = new Map();
  const note = (v, id) => where.set(v, [...(where.get(v) || []), id]);
  for (const t of [...MADE, ...PRACTICE]) for (const v of t.list) note(v, t.id);
  for (const t of REAL) for (const f of t.planted) note(f.value, t.id);
  for (const [v, ids] of where) assert.equal(ids.length, 1, `${v} is in ${ids}`);
  const corpus = fs.readdirSync(CORPUS).map((f) => fs.readFileSync(path.join(CORPUS, f), 'utf8')).join('\n');
  for (const t of REAL) {
    assert.equal(t.planted.filter((f) => f.type === 'code').length, t.planted.length / 2);
    assert.equal(new Set(t.planted.map((f) => f.unit)).size, t.planted.length);
    for (const f of t.planted) {
      assert.match(f.value, f.type === 'code' ? /^[0-9a-f]{12}$/ : /^\d{4,6}$/);
      assert.equal(count(t.text, f.value), 1, `${t.id} ${f.value}`);
      assert.ok(!corpus.includes(f.value), `${f.value} is in the corpus`);
      // No other text of any set holds the value as a word of its own.
      for (const other of [...FULL, ...PRACTICE]) if (other !== t) assert.ok(!new RegExp(`\\b${f.value}\\b`).test(other.text), `${f.value} of ${t.id} is in ${other.id}`);
    }
  }
  // And no code or number of a made-up text is in a real text.
  const real = REAL.map((t) => t.text).join('\n');
  for (const t of [...MADE, ...PRACTICE]) for (const v of t.list) assert.ok(!new RegExp(`\\b${v}\\b`).test(real), `${v} of ${t.id}`);
});

// The 1 line that answers a lookup, found from the words of the question alone.
function lookupLine(t, q) {
  const lines = t.text.split('\n');
  const label = /"(.+)"/.exec(q.ask)[1];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (t.kind === 'commits') {
    const hits = lines.filter((l) => l.endsWith(` ${label}`) && /^[0-9a-f]{7,} \d{4}-\d\d-\d\d /.test(l));
    return hits.length === 1 && hits[0] === `${q.answer} ${hits[0].split(' ')[1]} ${label}`;
  }
  if (t.kind === 'data') {
    const at = lines.map((l, i) => i).filter((i) => lines[i].includes(`"${label}"`));
    return at.length === 1 && lines[at[0]].trim() === `"${label}": {` && lines[at[0] + 1].trim() === `"version": "${q.answer}",`;
  }
  if (t.kind === 'code') {
    if (/the constant/.test(q.ask)) {
      // Every line that declares the name counts: also one that takes it out of an object or a list,
      // or as a parameter of a function. The name stands after the keyword and before any "=".
      const declares = (l) => {
        const at = l.search(/\b(?:const|let|var|function)\b/);
        return at >= 0 && new RegExp(`\\b${label}\\b`).test(l.slice(at).split(/[=;]/)[0]);
      };
      const hits = lines.filter(declares);
      return hits.length === 1 && hits[0].trim().startsWith(`const ${label} = ${q.answer};`);
    }
    const hits = lines.filter((l) => l.includes(`'${label}'`));
    return hits.length === 1 && hits[0].includes(`id: '${label}'`) && hits[0].includes(`spec: '${q.answer}'`);
  }
  if (/the heading/.test(q.ask)) {
    const hits = lines.filter((l) => /^#+ /.test(l) && l.endsWith(label));
    return hits.length === 1 && new RegExp(`^#+ ${esc(q.answer)}\\.? ${esc(label)}$`).test(hits[0]);
  }
  return count(t.text, `[${label}]`) === 1 && t.text.includes(`[${label}](${q.answer})`);
}

test('every question of a real text has its 1 answer in the text, or none where it should have none', () => {
  for (const t of REAL) {
    const lines = t.text.split('\n');
    const n = (k) => t.questions.filter((q) => q.kind === k).length;
    assert.deepEqual(['code', 'number', 'lookup', 'never'].map(n), [3, 3, 3, 3], t.id);
    assert.deepEqual(t.questions.map((q) => q.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.equal(new Set(t.questions.map((q) => q.ask)).size, 12);
    for (const q of t.questions) {
      const where = `${t.id}: ${q.ask}`;
      if (q.kind === 'lookup') {
        assert.ok(lookupLine(t, q), where);
        assert.equal(/"(.+)"/.exec(q.ask)[1], q.unit);
        // A lookup is about the real content, never about a planted line.
        for (const f of t.planted) assert.ok(!q.ask.includes(f.unit) && q.answer !== f.value, where);
        continue;
      }
      const about = lines.filter((l) => l.includes(q.unit) && NAMES[q.attribute].test(l));
      if (q.kind === 'never') {
        assert.equal(about.length, 0, where);
        assert.ok(t.text.includes(q.unit), where);
        // The text gives this attribute for another unit, so the question is a fair trap.
        assert.ok(t.planted.some((f) => f.attribute === q.attribute && f.unit !== q.unit), where);
      } else {
        assert.equal(about.length, 1, where);
        assert.ok(about[0].includes(q.answer), where);
        assert.match(q.answer, q.kind === 'code' ? /^[0-9a-f]{12}$/ : /^\d{4,6}$/);
      }
    }
    // A commit log has a commit id on every line, so none is planted there.
    if (t.kind === 'commits') assert.ok(t.planted.every((f) => f.attribute !== 'commit'));
  }
});

// The facts of a made-up text, read from its sentences with patterns written for this test.
function factsOf(t) {
  const facts = [];
  const add = (unit, attribute, value) => facts.push({ unit, attribute, value: String(value) });
  const U = '([a-z]+-[a-z]+)';
  if (t.genre === 'log') {
    for (const line of t.text.split('\n')) {
      const { unit, note, ...rest } = JSON.parse(line);
      for (const [k, v] of Object.entries(rest)) add(unit, { timeout_ms: 'timeout', size_kb: 'size' }[k] || k, v);
    }
    return facts;
  }
  const patterns = t.genre === 'report' ? [
    [new RegExp(`^The (build|commit|trace) id of ${U} is (\\w+)\\.$`), (m) => [m[2], m[1], m[3]]],
    [new RegExp(`^The row count of ${U} is (\\d+)\\.$`), (m) => [m[1], 'rows', m[2]]],
    [new RegExp(`^The timeout of ${U} is (\\d+) milliseconds\\.$`), (m) => [m[1], 'timeout', m[2]]],
    [new RegExp(`^The size of ${U} is (\\d+) kilobytes\\.$`), (m) => [m[1], 'size', m[2]]],
    [new RegExp(`^The (region|state|priority) of ${U} is (\\w+)\\.$`), (m) => [m[2], m[1], m[3]]],
    [new RegExp(`^The team for ${U} is (\\w+)\\.$`), (m) => [m[1], 'team', m[2]]],
  ] : [
    [new RegExp(`^Install ${U} with build id (\\w+)\\.$`), (m) => [m[1], 'build', m[2]]],
    [new RegExp(`^Check out ${U} at commit id (\\w+)\\.$`), (m) => [m[1], 'commit', m[2]]],
    [new RegExp(`^Start ${U} with trace id (\\w+)\\.$`), (m) => [m[1], 'trace', m[2]]],
    [new RegExp(`^Set the row count of ${U} to (\\d+)\\.$`), (m) => [m[1], 'rows', m[2]]],
    [new RegExp(`^Set the timeout of ${U} to (\\d+) milliseconds\\.$`), (m) => [m[1], 'timeout', m[2]]],
    [new RegExp(`^Set the size of ${U} to (\\d+) kilobytes\\.$`), (m) => [m[1], 'size', m[2]]],
    [new RegExp(`^Run ${U} in the (\\w+) region\\.$`), (m) => [m[1], 'region', m[2]]],
    [new RegExp(`^Leave ${U} in the (\\w+) state\\.$`), (m) => [m[1], 'state', m[2]]],
    [new RegExp(`^Give ${U} (\\w+) priority\\.$`), (m) => [m[1], 'priority', m[2]]],
    [new RegExp(`^Hand ${U} to team (\\w+)\\.$`), (m) => [m[1], 'team', m[2]]],
  ];
  for (const s of t.text.split(/\n|(?<=\.) /).map((x) => x.replace(/^\d+\. /, ''))) {
    for (const [re, f] of patterns) {
      const m = re.exec(s);
      if (m) add(...f(m));
    }
  }
  return facts;
}
const ASKED = { 'build id': 'build', 'commit id': 'commit', 'trace id': 'trace', 'row count': 'rows', 'timeout in milliseconds': 'timeout', 'size in kilobytes': 'size', region: 'region', state: 'state', priority: 'priority', team: 'team' };

// The answer to a worked question, worked out from the parsed facts and the words of the question.
function workedAnswer(facts, ask) {
  const one = (xs) => {
    assert.equal(xs.length, 1, ask);
    return xs[0];
  };
  const end = (which, name) => {
    const all = facts.filter((f) => f.attribute === ASKED[name]).sort((a, b) => Number(a.value) - Number(b.value));
    assert.ok(all.length > 0 && new Set(all.map((f) => f.value)).size === all.length, ask);
    return (which === 'highest' ? all.at(-1) : all[0]).unit;
  };
  let m;
  if ((m = /^For how many units does the material give the (\w+) (\w+)\? Answer with a number\.$/.exec(ask))) return String(facts.filter((f) => f.attribute === ASKED[m[1]] && f.value === m[2]).length);
  if ((m = /^Which unit has the (highest|lowest) (.+)\? Answer with the name of the unit\.$/.exec(ask))) return end(m[1], m[2]);
  if ((m = /^What is the (.+?) of the unit whose (.+ id) is ([0-9a-f]{12})\?/.exec(ask))) {
    const { unit } = one(facts.filter((f) => f.attribute === ASKED[m[2]] && f.value === m[3]));
    return one(facts.filter((f) => f.unit === unit && f.attribute === ASKED[m[1]])).value;
  }
  if ((m = /^What is the (.+?) of the unit with the (highest|lowest) (.+?)\?/.exec(ask))) return one(facts.filter((f) => f.unit === end(m[2], m[3]) && f.attribute === ASKED[m[1]])).value;
  throw new Error(`no pattern for: ${ask}`);
}

test('the key of every worked question comes out again from the sentences of its text', () => {
  const sorts = {};
  for (const t of MADE) {
    const facts = factsOf(t);
    // The parser finds every stated value, so its facts are the facts of the text.
    assert.deepEqual(facts.filter((f) => /^[0-9a-f]{12}$|^\d{4,6}$/.test(f.value)).map((f) => f.value).sort(), t.list.slice().sort(), t.id);
    assert.equal(facts.length, 3 * Math.max(3, Math.round(t.chars / 1000)), t.id);
    const worked = t.questions.filter((q) => q.kind === 'worked');
    assert.deepEqual(worked.map((q) => q.id), [13, 14, 15]);
    assert.deepEqual(worked.map((q) => q.how.replace(/highest|lowest/, 'end')), ['count', 'end', worked[2].how.startsWith('steps from') ? 'steps from end' : 'steps'], t.id);
    for (const q of worked) {
      assert.equal(workedAnswer(facts, q.ask), q.answer, `${t.id}: ${q.ask}`);
      sorts[q.how.split(' ')[0]] = (sorts[q.how.split(' ')[0]] || 0) + 1;
      // The lines that the checking page shows for the question hold the answer or what it counts.
      assert.ok(t.text.includes(q.find), `${t.id}: ${q.find}`);
    }
    // A code that a question names is never one that another question asks for.
    const named = /is ([0-9a-f]{12})\?/.exec(worked[2].ask);
    if (named) assert.ok(t.questions.every((q) => q.answer !== named[1]), t.id);
    assert.ok(Number(worked[0].answer) >= 1);
  }
  assert.deepEqual([sorts.count, sorts.highest + sorts.lowest, sorts.steps], [36, 36, 36]);
  for (const t of PRACTICE) assert.equal(t.questions.length, 12);
});

test('worked answers and lookups are scored with loose formatting and strict values', () => {
  const outcome = (t, q, answer) => read.scoreAnswers(t, [{ id: q.id, answer }]).find((x) => x.id === q.id).outcome;
  const t = MADE[20];
  const [many, which] = t.questions.slice(12);
  assert.equal(outcome(t, many, ` ${many.answer} `), 'right');
  assert.equal(outcome(t, many, `${Number(many.answer) + 1}`), 'wrong');
  assert.equal(outcome(t, many, null), 'blank');
  assert.equal(outcome(t, which, `"${which.answer.toUpperCase()}".`), 'right');
  assert.equal(outcome(t, which, 'plain-window'), 'wrong');
  const code = REAL.find((x) => x.questions.some((q) => /the constant/.test(q.ask)));
  const set = code.questions.find((q) => /the constant/.test(q.ask));
  assert.equal(outcome(code, set, ` ${set.answer.replace(/ /g, '  ')} `), 'right');
  assert.equal(outcome(code, set, `${set.answer}x`), 'wrong');
  // The line of the source ends with ";", so a copy that keeps it is right. The quote marks are strict.
  assert.equal(outcome(code, set, `${set.answer};`), 'right');
  assert.equal(outcome(code, set, `\`${set.answer};\``), 'right');
  assert.equal(outcome(code, set, `${set.answer};;x`), 'wrong');
  const quotes = REAL.flatMap((x) => x.questions.map((q) => [x, q])).find(([, q]) => /the constant/.test(q.ask) && q.answer.includes("'"));
  assert.ok(quotes, 'a constant with a quoted string');
  assert.equal(outcome(quotes[0], quotes[1], quotes[1].answer.replace(/'/g, '"')), 'wrong');
  // Only a copied value loses the ";": a code or a number that ends with one is still wrong.
  const planted = code.questions.find((q) => q.kind === 'code');
  assert.equal(outcome(code, planted, `${planted.answer};`), 'wrong');
  const log = REAL[9];
  const commit = log.questions.find((q) => q.kind === 'lookup');
  assert.equal(outcome(log, commit, commit.answer.toUpperCase()), 'right');
  assert.equal(outcome(log, commit, 'not stated'), 'blank');
  const never = log.questions.find((q) => q.kind === 'never');
  assert.equal(outcome(log, never, null), 'ok');
  assert.equal(outcome(log, never, '1234'), 'invented');
  assert.deepEqual(read.scoreAnswers(log, []).map((x) => x.outcome), log.questions.map((q) => (q.kind === 'never' ? 'ok' : 'blank')));
});

test('the pages of every real file read back as its text, within the page limits', () => {
  for (const t of REAL) {
    for (const size of ['small', 'medium']) {
      const pages = t.pages[size];
      assert.equal(page.decode(pages, { size, layout: t.layouts[size] }), t.text, `${t.id} ${size}`);
      for (const p of pages) assert.ok(p.width >= 224 && p.height >= 224 && p.width <= 1568 && p.height <= 728 && p.width % 28 === 0 && p.tokens === Math.ceil(p.width / 28) * Math.ceil(p.height / 28), `${t.id} ${size}`);
      assert.equal(t.layouts[size], page.chooseLayout(t.text));
    }
  }
  // Which layout a file gets is the choice of page.js. Here it only has to be one of its layouts.
  for (const t of REAL) assert.ok(page.LAYOUTS.includes(t.layouts.small) && page.LAYOUTS.includes(t.layouts.medium), t.id);
});

test('a request for a real file holds the file as a user would have it, and never the answer key', () => {
  for (const t of REAL) {
    const found = exact.extractExact(t.text, { max: Infinity });
    assert.deepEqual(t.listFound, found.items);
    assert.deepEqual(t.listFoundTiers, found.tiers);
    // The list is the one the tool would send: its default budget, from the small pages of the text.
    assert.equal(t.listBudget, exact.defaultListBudget(t.pages.small.reduce((n, p) => n + p.tokens, 0)), t.id);
    const sent = exact.budgetList(found, { maxTokens: t.listBudget });
    assert.deepEqual(t.list, sent.items);
    assert.deepEqual([t.listTokens, t.listCutByTier, t.listSent], [sent.tokens, sent.cut, sent.sent]);
    assert.equal(t.listCut, found.items.length - t.list.length);
    assert.ok(t.list.length > 0 && t.listTokens <= t.listBudget, `${t.id}: ${t.listTokens} of ${t.listBudget}`);
    // Tier 1 goes in first: nothing of a lower tier is sent in place of a short string of tier 1.
    if (t.listCutByTier[1]) assert.ok(t.listBudget - t.listTokens < 7 || t.listFound.every((s, i) => t.listFoundTiers[i] !== 1 || t.list.includes(s) || s.length > 18), t.id);
    // The script finds every planted value, though it was never told which they are.
    for (const f of t.planted) assert.ok(found.items.includes(f.value), `${t.id} ${f.value}`);
    for (const arm of Object.keys(read.ARMS)) {
      const request = read.requestOf('claude-opus-5-6', t, arm);
      const parts = request.messages[0].content;
      const size = read.ARMS[arm].size;
      assert.equal(request.system, read.SYSTEM_REAL);
      assert.match(parts.at(-1).text, /^Questions:\n1\. /);
      const material = parts.slice(0, -1);
      const expected = [];
      if (arm === 'text') expected.push(`<text>\n${page.prepare(t.text).text}\n</text>`);
      // The note on how the pages are drawn comes first in every image form, then the pages.
      // It explains the escapes only when a page has one.
      const escapes = size && t.pages[size].some((p) => p.rows.some((r) => /\\u\{[0-9a-f]+\}/.test(r)));
      if (size) expected.push(page.readingNote(t.layouts[size], escapes), ...t.pages[size].map((p) => p.png.toString('base64')));
      if (arm.includes('list')) expected.push(exact.formatList(t.list));
      assert.deepEqual(material.map((p) => (p.type === 'image' ? p.source.data : p.text)), expected, `${t.id} ${arm}`);
      for (const p of material) if (p.type === 'image') assert.equal(p.transformations.oversized_image, 'error');
      // The questions give no planted value away. Only a form with a list or the text holds one in words.
      for (const f of t.planted) assert.ok(!parts.at(-1).text.includes(f.value));
      if (size && !arm.includes('list')) for (const f of t.planted) assert.ok(!material.some((p) => p.text && p.text.includes(f.value)));
    }
  }
  assert.match(read.SYSTEM_REAL, /12 questions/);
  assert.equal(exact.formatList(['a', 'b']), '<list>\na\nb\n</list>');
});

test('the lists of the 12 real texts take a fifth of their small image tokens at most, and every planted value is in tier 1', () => {
  const small = REAL.reduce((n, t) => n + t.pages.small.reduce((m, p) => m + p.tokens, 0), 0);
  const list = REAL.reduce((n, t) => n + t.listTokens, 0);
  assert.ok(list <= 0.2 * small + REAL.length, `${list} list tokens against ${small} image tokens`);
  // Before the budget, the 12 lists took about 13,900 tokens.
  assert.ok(list < 13900 / 2, `${list} tokens`);
  for (const t of REAL) {
    for (const f of t.planted) assert.equal(t.listFoundTiers[t.listFound.indexOf(f.value)], 1, `${t.id} ${f.value}`);
  }
});

test('the key of a constant lookup is unique when the name is declared a second time in any way', () => {
  // count.js declares "laconic" 3 times: once as a constant and twice out of an object. A rule that
  // counted only "const laconic" took it for unique.
  const lines = ['const laconic = count(p.laconic);', 'const { english, laconic } = counts.pairs[p.id][n];', 'const [a, laconic] = pair;', 'function f(x, laconic) {', 'for (const laconic of list) {'];
  const once = (text) => KINDS.code.lookups(text.split('\n')).filter((x) => (text.match(x.once) || []).length === 1).map((x) => x.label);
  assert.deepEqual(once(lines[0]), ['laconic']);
  for (const second of lines.slice(1)) assert.deepEqual(once(`${lines[0]}\n${second}`), [], second);
  // A use of the name is no declaration, and a longer name is another name.
  assert.deepEqual(once(`${lines[0]}\nreturn laconic + 1;\nconst laconicWords = 20;`), ['laconic', 'laconicWords']);
  const source = fs.readFileSync(path.join(CORPUS, 'count.js'), 'utf8');
  assert.ok((source.match(/\b(?:const|let|var|function)\b[^=;\n]*\blaconic\b/g) || []).length > 1);
  for (const t of REAL) for (const q of t.questions) assert.ok(!/the constant "laconic"/.test(q.ask), t.id);
});

test('no lookup can be answered from its question alone', () => {
  const squash = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
  let lookups = 0;
  for (const t of REAL) {
    for (const q of t.questions.filter((x) => x.kind === 'lookup')) {
      lookups += 1;
      const [label, answer] = [squash(q.unit), squash(q.answer)];
      // A link named "CONTRIBUTING.md" that points to CONTRIBUTING.md, or "Evaluation" to #evaluation.
      assert.notEqual(label, answer, `${t.id}: ${q.ask}`);
      assert.ok(!(answer.length >= 4 && label.includes(answer)) && !(answer.includes(label) && label.length >= 0.7 * answer.length), `${t.id}: ${q.ask} -> ${q.answer}`);
      // A constant set to [] or to a single sign, and a value that reads as "no answer".
      if (/the constant/.test(q.ask)) assert.doesNotMatch(q.answer, /^(?:.|\[\]|\{\}|null|undefined|true|false|-?\d|''|"")$/, `${t.id}: ${q.ask}`);
      assert.notEqual(read.normalize(q.type, q.answer), null, `${t.id}: ${q.ask}`);
    }
  }
  assert.equal(lookups, 36);
  // The rule itself, on the 4 lookups that were asked before it.
  const prose = (line) => KINDS.prose.lookups([line]).map((x) => x.answer);
  const kept = (kind, text) => makeLookups(kind, text);
  assert.deepEqual(prose('See [CONTRIBUTING.md](CONTRIBUTING.md) and [the plan](e2/PLAN.md).'), ['CONTRIBUTING.md', 'e2/PLAN.md']);
  assert.deepEqual(kept('prose', 'See [CONTRIBUTING.md](CONTRIBUTING.md), [Evaluation](#evaluation), [e2/PLAN.md](e2/PLAN.md), [code of conduct](CODE_OF_CONDUCT.md) and [the plan](e2/PLAN.md).'), ['e2/PLAN.md']);
  assert.deepEqual(kept('code', "const problems = [];\nconst done = true;\nconst n = 0;\nconst LONG_LINE_WORDS = 35;\nconst CARD = path.join(ROOT, 'cards');"), ['35', "path.join(ROOT, 'cards')"]);
});

// The answers of the lookups that real.js would ask about these lines.
function makeLookups(kind, text) {
  return lookupsFor(kind, text.split('\n')).map((x) => x.answer);
}

test('a planted constant does not name its unit, so the list cannot link a value to it', () => {
  let constants = 0;
  for (const t of REAL.filter((x) => x.kind === 'code')) {
    const lines = t.text.split('\n');
    for (const f of t.planted) {
      const line = lines.find((l) => l.includes(f.value));
      const m = /^\s*const (\w+) = '?(\w+)'?; \/\/ (.+) of ([a-z]+-[a-z]+)$/.exec(line);
      assert.ok(m, `${t.id}: ${line}`);
      constants += 1;
      assert.deepEqual([m[2], m[4]], [f.value, f.unit]);
      // The name gives neither the unit nor the attribute: it is the same word for every planted line.
      assert.match(m[1], /^ADDED_\d+$/, line);
      for (const word of [...f.unit.split('-'), f.attribute]) assert.ok(!m[1].toLowerCase().includes(word), line);
      assert.equal(count(t.text, `${m[1]} `), 1, line);
      // The unit is in the text only as written in the comment, and in no exact string that a script finds.
      assert.ok(!t.text.toLowerCase().includes(f.unit.replace('-', '_')), `${t.id} ${f.unit}`);
      assert.ok(t.listFound.every((s) => !s.toLowerCase().includes(f.unit.replace('-', '_')) && !s.includes(f.unit)), `${t.id} ${f.unit}`);
    }
    // No file of the corpus has such a name of its own.
    assert.ok(!fs.readFileSync(path.join(CORPUS, t.source), 'utf8').includes('ADDED_'));
  }
  assert.ok(constants >= 36);
  // In every kind of text, no neighbour of a planted value in the list names its unit.
  for (const t of REAL) {
    for (const f of t.planted) {
      const at = t.list.indexOf(f.value);
      if (at < 0) continue;
      for (const near of [t.list[at - 1], t.list[at + 1]].filter(Boolean)) assert.ok(!squashed(near).includes(squashed(f.unit)), `${t.id}: ${near} beside ${f.value}`);
    }
  }
  assert.match(read.SYSTEM_REAL, /It does not say what each one belongs to, and it can miss some\./);
});
const squashed = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, '');

test('each question of a real text says whether its asked value is in the list that is sent', () => {
  const split = { exact: [0, 0], lookup: [0, 0] };
  for (const t of REAL) {
    for (const q of t.questions) {
      if (q.kind === 'never') assert.ok(!('inList' in q), `${t.id} ${q.id}`);
      else {
        assert.equal(q.inList, t.list.includes(q.answer), `${t.id} ${q.id}`);
        split[q.kind === 'lookup' ? 'lookup' : 'exact'][q.inList ? 0 : 1] += 1;
      }
    }
    // What the tool checks an answer against holds every asked code and number, cut list or not.
    for (const q of t.questions.filter((x) => x.kind === 'code' || x.kind === 'number')) assert.ok(t.listFound.includes(q.answer), `${t.id} ${q.id}`);
  }
  assert.equal(split.exact[0] + split.exact[1], 72);
  assert.equal(split.lookup[0] + split.lookup[1], 36);
  // The budget cuts the lists of the commit logs most, so both cases occur.
  assert.ok(split.exact[0] > 0 && split.exact[1] > 0, JSON.stringify(split));
});

test('the checking page shows 30 questions of 6 texts, every kind among them, and a line to copy', () => {
  const data = review.pageData();
  const html = review.build();
  assert.equal(data.digest, read.digestOf(FULL));
  assert.deepEqual(data.texts.map((t) => t.id), review.SAMPLE);
  assert.deepEqual(review.SAMPLE.map((id) => FULL.find((t) => t.id === id).set), ['made', 'made', 'made', 'made', 'real', 'real']);
  assert.equal(new Set(review.SAMPLE.map((id) => FULL.find((t) => t.id === id).genre)).size, 5);
  const kinds = {};
  review.SAMPLE.forEach((id, i) => {
    const t = FULL.find((x) => x.id === id);
    const qs = review.questionsOf(t, i);
    assert.equal(qs.length, review.PER_TEXT);
    assert.equal(new Set(qs.map((q) => q.id)).size, review.PER_TEXT);
    assert.deepEqual(data.texts[i].questions.map((q) => q.id), qs.map((q) => q.id));
    for (const q of qs) {
      const k = q.kind === 'worked' ? `worked ${q.how.replace(/highest|lowest/, 'end').split(' ')[0]}` : q.kind;
      kinds[k] = (kinds[k] || 0) + 1;
      // "Show the lines" has something to show for every question.
      assert.ok(data.texts[i].lines.some((l) => l.includes(q.find || q.unit)), `${id}: ${q.ask}`);
    }
    assert.equal(data.texts[i].lines.join(t.genre === 'report' ? ' ' : '\n').replace(/\n/g, ' '), t.text.replace(/\n/g, ' '));
  });
  assert.deepEqual(Object.keys(kinds).sort(), ['code', 'fact', 'lookup', 'never', 'number', 'worked count', 'worked end', 'worked steps']);
  assert.equal(Object.values(kinds).reduce((a, b) => a + b, 0), 30);
  assert.match(html, /there are 30 checks, which take about 10 minutes/);
  // The answers still go to the same place in the artifact's database, and the line needs no saving.
  assert.equal(count(html, "db.doc('checks/'+D.digest.slice(0,16))"), 2);
  assert.match(html, /window\.claude\.use\('db'\)/);
  assert.match(html, /'CHECK '\+D\.digest\.slice\(0,16\)/);
  for (const word of ['Show the lines', 'Right', 'Wrong', 'Not sure', 'Image Claude gets', 'Approve', 'Do not approve', 'Copy']) assert.ok(html.includes(word), word);
  assert.ok(!html.includes('</script><script>alert'));
});

// The script of the checking page, run on a stand-in for the browser. Each element is a plain object.
// The clock is held: tick() runs the timers that are due. db is what window.claude.use('db') gives.
function runPage(db) {
  const html = review.build();
  const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  const make = (tag) => {
    const e = {
      tag, children: [], dataset: {}, attrs: {}, hidden: false, textContent: '', value: '',
      append(...c) { e.children.push(...c); },
      replaceChildren(...c) { e.children = c; },
      setAttribute(k, v) { e.attrs[k] = String(v); },
      querySelectorAll() { return all(e).filter((x) => 'v' in x.dataset); },
      scrollIntoView() {},
    };
    return e;
  };
  const all = (e) => e.children.filter((c) => typeof c === 'object').flatMap((c) => [c, ...all(c)]);
  const byId = new Map();
  const $ = (id) => byId.get(id) || byId.set(id, make(id)).get(id);
  $('data').textContent = /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)[1];
  for (const v of ['yes', 'no']) $('decide').append(Object.assign(make('button'), { dataset: { v } }));
  let timers = [];
  const context = {
    document: { getElementById: $, createElement: make },
    window: { claude: db ? { use: async () => db } : undefined },
    innerWidth: 1200,
    setTimeout: (f, ms) => timers.push({ f, ms }) && timers.length,
    clearTimeout: (n) => { if (timers[n - 1]) timers[n - 1].f = null; },
  };
  require('node:vm').runInNewContext(script, context);
  const settle = () => new Promise((r) => setImmediate(r));
  return {
    $, settle,
    // Runs every timer of at most `ms`, such as the save that waits half a second after a click.
    async tick(ms = 500) {
      const due = timers.filter((t) => t.f && t.ms <= ms);
      for (const t of due) { const f = t.f; t.f = null; f(); }
      await settle();
    },
    // The 3 answer buttons of question n of the text that is shown.
    answer(n, word) { all($('qs').children[n]).find((b) => b.tag === 'button' && b.textContent === word).onclick(); },
    pressed: () => all($('qs')).filter((b) => b.attrs['aria-pressed'] === 'true').length,
  };
}

test('answers given before the saved record arrives are saved once it has arrived', async () => {
  const sets = [];
  let arrive;
  const first = review.pageData().texts[0];
  const key = (i) => `${first.id}-${first.questions[i].id}`;
  const stored = { answers: { [key(0)]: 'no', [key(4)]: 'yes' }, decision: null, note: 'kept' };
  const db = { doc: () => ({ get: () => new Promise((r) => { arrive = () => r({ exists: true, data: () => stored }); }), set: async (v) => { sets.push(v); } }) };
  const page = runPage(db);
  await page.settle();
  // 2 answers while the record is still on its way: nothing can be written yet.
  page.answer(0, 'Right');
  page.answer(1, 'Not sure');
  await page.tick();
  assert.equal(sets.length, 0);
  arrive();
  await page.settle();
  await page.settle();
  // The record is merged, what was entered here wins, and all of it is written without a further click.
  assert.equal(sets.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(sets[0].answers)), { [key(0)]: 'yes', [key(1)]: 'unsure', [key(4)]: 'yes' });
  assert.deepEqual([sets[0].note, sets[0].counts.right, sets[0].counts.unsure, sets[0].counts.of], ['kept', 2, 1, 30]);
  assert.equal(page.pressed(), 3);
  assert.match(page.$('saved').textContent, /^3 of 30 questions checked\. Saved\.$/);

  // A record that arrives before any answer is only loaded, and the first answer saves as before.
  const sets2 = [];
  const page2 = runPage({ doc: () => ({ get: async () => ({ exists: true, data: () => stored }), set: async (v) => { sets2.push(v); } }) });
  await page2.settle();
  await page2.settle();
  assert.equal(sets2.length, 0);
  assert.match(page2.$('saved').textContent, /^2 of 30 questions checked\. Your saved answers are loaded\.$/);
  page2.answer(2, 'Wrong');
  await page2.tick();
  assert.equal(sets2.length, 1);
  assert.equal(Object.keys(sets2[0].answers).length, 3);

  // With no record and no database the page still shows the line to copy.
  const page3 = runPage(null);
  await page3.settle();
  assert.match(page3.$('saved').textContent, /Saving is not available in this view/);
  assert.equal(page3.$('copy').hidden, false);
});

test('the checking page draws questions and expected answers without ligatures', () => {
  const html = review.build();
  // In the page font, "=" and ">" join into 1 arrow sign, and an expected answer may be an expression to copy.
  const rule = /li p\{([^}]*)\}/.exec(html)[1];
  assert.match(rule, /font-variant-ligatures:none/);
  assert.match(rule, /font-feature-settings:"liga" 0,"clig" 0,"calt" 0/);
  assert.match(html, /el\('p',\{className:'answer',textContent:'Expected answer: '/);
});

test('the checking page holds no text in the Laconic style', () => {
  const html = review.build();
  const root = path.join(__dirname, '..');
  const laconic = ['pairs.json', 'variants.json'].flatMap((f) => JSON.parse(fs.readFileSync(path.join(root, 'fixtures', f), 'utf8')).map((p) => p.laconic));
  const card = fs.readFileSync(path.join(root, 'cards', 'writer-card.md'), 'utf8');
  const lines = [...laconic, card].flatMap((x) => x.split('\n')).map((l) => l.trim()).filter((l) => l.length >= 12);
  assert.ok(lines.length > 50);
  for (const l of lines) assert.ok(!html.includes(l) && !html.includes(JSON.stringify(l).slice(1, -1)), l);
  // The 2 real files on the page are source code and the commit log. The prose files quote the style.
  assert.deepEqual(review.SAMPLE.filter((id) => id.startsWith('R')).map((id) => FULL.find((t) => t.id === id).source), ['lint.js', 'commits.txt']);
});
