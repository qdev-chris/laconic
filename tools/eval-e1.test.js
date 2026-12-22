'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const e1 = require('./eval-e1.js');

const SCRIPT = path.join(__dirname, 'eval-e1.js');
const ROOT = path.join(__dirname, '..');
const FIXTURES = path.join(ROOT, 'fixtures', 'pairs.json');
const VARIANTS = path.join(ROOT, 'fixtures', 'variants.json');
const RESULTS = path.join(ROOT, 'evals', 'results');
const HAIKU = 'claude-haiku-5-5';
const SONNET = 'claude-sonnet-5-5';
const OPUS = 'claude-opus-5-5';
const VARIANT_IDS = ['M3-0', 'M3-a'];

const PAIRS = [
  { id: 'A', english: 'Never send email. Retry 3 times.', laconic: 'never send email\nretry 3 times' },
  { id: 'B', english: 'Use the search tool.', laconic: 'use search tool' },
];
const ATOMS = {
  A: [
    { kind: 'negation', modal: 'must', text: 'never send email', quote: 'Never send email.' },
    { kind: 'number', modal: 'none', text: 'retry 3 times', quote: 'Retry 3 times.' },
  ],
  B: [{ kind: 'fact', modal: 'none', text: 'use the search tool', quote: 'Use the search tool.' }],
};
const wrapped = (p) => `<text>\n${p.laconic}\n</text>`;
const pairOfText = (user) => PAIRS.find((p) => user === wrapped(p));
// What the stand-in expander writes: a marker that names the model and the pair, and no Laconic text.
// The second and later expansions of a pair by a model also say which one they are ("Take 2.").
// It holds a must word, so a judge that keeps the must of pair A atom 1 is supported by the words of
// the rewrite. A plain marker leaves the word out, for a test where the must is lost.
const marker = (model, pair, n = 1, plain = false) =>
  `Rewrite by ${model}${plain ? '' : ', which must hold,'} of pair ${pair.id}.${n > 1 ? ` Take ${n}.` : ''}`;

// The judge is not sent the strength labels. A stand-in judge finds the label of each atom it is sent
// by the atom's number and text in the atom lists it knows, and takes an atom it cannot find as one
// with no modal.
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();
function labelsSent(user, lists) {
  const known = Object.values(lists).filter(Array.isArray);
  return [...user.matchAll(/^(\d+)\. \[(\w+)\] (.*?)(?: \(original words: ".*"\))?$/gm)].map((m) => {
    const id = Number(m[1]);
    const list = known.find((l) => l[id - 1] && typeof l[id - 1].text === 'string' && oneLine(l[id - 1].text) === m[3]);
    return [id, list ? list[id - 1].modal : 'none'];
  });
}

// A stand-in for the SDK client. It answers by the system prompt it is sent and records every request.
// The stand-in judge gives each atom the strength of its label unless strengthFor says otherwise.
function fakeClient({ verdictFor = () => 'present', strengthFor = (id, user, label) => label, additions = [], atoms = ATOMS, evidence = 'Rewrite by', plain = false, usage, onCall } = {}) {
  const calls = [];
  const options = [];
  const reply = (text, extra = {}) => ({
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    usage: usage || { input_tokens: 100, output_tokens: 50 },
    ...extra,
  });
  return {
    calls,
    options,
    messages: {
      async create(params, opts) {
        calls.push(params);
        options.push(opts);
        if (onCall) {
          const r = onCall(params, reply);
          if (r) return r;
        }
        const user = params.messages[0].content;
        if (params.system.startsWith('You list the content atoms')) {
          const pair = PAIRS.find((p) => user.includes(p.english));
          return reply(JSON.stringify({ atoms: atoms[pair.id] }));
        }
        if (params.system.startsWith('You check whether')) {
          const listed = labelsSent(user, atoms);
          return reply(
            JSON.stringify({
              verdicts: listed.map(([id, label]) => ({ id, verdict: verdictFor(id, user), strength: strengthFor(id, user, label), evidence })),
              additions,
            }),
          );
        }
        const n = calls.filter((c) => c.model === params.model && c.system === params.system && c.messages[0].content === user).length;
        return reply(marker(params.model, pairOfText(user), n, plain));
      },
    },
  };
}

const isExpand = (c) => c.system === e1.EXPAND_SYSTEM;
const isJudge = (c) => c.system.startsWith('You check whether');
const isAtoms = (c) => c.system.startsWith('You list');
const expandsPair = (p, i) => isExpand(p) && p.messages[0].content === wrapped(PAIRS[i]);
const expandsPairB = (p) => expandsPair(p, 1);
// An onCall that acts on the nth expansion request for a pair (0 = A, 1 = B) and on no other call.
const onNthExpansion = (i, nth, act) => {
  let seen = 0;
  return (p, reply) => (expandsPair(p, i) && ++seen === nth ? act(reply) : null);
};
const section = (report, h) => {
  const at = report.indexOf(h);
  if (at < 0) return '';
  const end = report.indexOf('\n## ', at + 4);
  return report.slice(at, end < 0 ? undefined : end);
};
const modelRows = (text) => text.split('\n').filter((l) => l.startsWith('| `claude'));
// The tables of a report: each is a run of lines that start with a bar. A bar inside a cell is escaped.
const cellsOf = (line) => line.replace(/\\\\/g, '').replace(/\\\|/g, '').split('|').length - 2;
function tablesOf(report) {
  const tables = [];
  let open = null;
  for (const line of report.split('\n')) {
    if (line.startsWith('|')) {
      if (!open) tables.push((open = []));
      open.push(line);
    } else open = null;
  }
  return tables;
}
// Every row of every table has as many cells as the header of its table, and the second line is the rule.
function assertTables(report, name) {
  for (const table of tablesOf(report)) {
    assert.ok(table.length >= 2, `${name}: a table with no rule line: ${table[0]}`);
    assert.match(table[1], /^\|( --- \|)+$/, `${name}: ${table[0]}`);
    for (const line of table) {
      assert.ok(line.endsWith('|'), `${name}: ${line}`);
      assert.strictEqual(cellsOf(line), cellsOf(table[0]), `${name}: ${table[0]}\n${line}`);
    }
  }
}

const run = (client, over = {}) =>
  e1.runE1({ client, pairs: PAIRS, models: [HAIKU], judge: OPUS, maxUsd: 20, ...over });

const judged = (rows) => rows.map(([kind, verdict], i) => ({ id: i + 1, kind, text: 't', verdict, evidence: '' }));
const META = { date: '2026-12-21', specVersion: '0.1.0', checksum: 'abc', pairCount: 2, runBy: 'test' };

test('score passes when every atom is present', () => {
  const s = e1.score(judged([['negation', 'present'], ['fact', 'present']]));
  assert.deepStrictEqual([s.total, s.present, s.critical_failures, s.pass], [2, 2, 0, true]);
});

test('score fails on 1 changed or missing critical atom, whatever the share present', () => {
  for (const kind of ['negation', 'number', 'name', 'condition']) {
    for (const verdict of ['changed', 'missing']) {
      const rows = Array.from({ length: 99 }, () => ['fact', 'present']);
      rows.push([kind, verdict]);
      const s = e1.score(judged(rows));
      assert.strictEqual(s.critical_failures, 1, `${kind} ${verdict}`);
      assert.strictEqual(s.pass, false, `${kind} ${verdict}`);
    }
  }
});

test('score applies the 98% bar to non-critical atoms, counting changed and missing alike', () => {
  for (const verdict of ['missing', 'changed']) {
    const at = (bad, total) => e1.score(judged(Array.from({ length: total }, (_, i) => ['fact', i < bad ? verdict : 'present'])));
    assert.strictEqual(at(2, 100).pass, true, verdict); // 98.0%
    assert.strictEqual(at(2, 100).present, 98, verdict);
    assert.strictEqual(at(3, 100).pass, false, verdict); // 97.0%
    assert.strictEqual(at(1, 49).pass, false, verdict); // 97.96%
    assert.strictEqual(at(1, 50).pass, true, verdict); // 98.0%
  }
});

test('a reason atom is not critical', () => {
  for (const verdict of ['missing', 'changed']) {
    const rows = Array.from({ length: 99 }, () => ['fact', 'present']);
    rows.push(['reason', verdict]);
    const s = e1.score(judged(rows));
    assert.deepStrictEqual([s.critical_failures, s.pass], [0, true], verdict);
  }
});

test('score does not pass an empty list', () => {
  assert.strictEqual(e1.score([]).pass, false);
});

test('checkAtoms numbers atoms and rejects malformed ones', () => {
  const ok = { kind: 'fact', modal: 'none', text: ' a ', quote: ' q ' };
  assert.deepStrictEqual(e1.checkAtoms({ atoms: [ok] }), [{ id: 1, kind: 'fact', modal: 'none', text: 'a', quote: 'q', flags: [] }]);
  for (const bad of [
    { atoms: [] },
    { atoms: [{ ...ok, kind: 'other' }] },
    { atoms: [{ ...ok, text: ' ' }] },
    { atoms: [{ ...ok, modal: 'might' }] },
    { atoms: [{ kind: 'fact', text: 'a', quote: 'q' }] },
    { atoms: [{ kind: 'fact', modal: 'none', text: 'a' }] },
    { atoms: [null] },
    null,
  ]) {
    assert.throws(() => e1.checkAtoms(bad), e1.EvalError, JSON.stringify(bad));
  }
  // The message names the problem.
  assert.throws(() => e1.checkAtoms({ atoms: [ok, { ...ok, text: ' ' }] }), { message: 'atom 2 is malformed: it has no text' });
});

test('checkVerdicts needs exactly 1 valid verdict per known atom', () => {
  const atoms = [{ id: 1, kind: 'fact', modal: 'none', text: 'a' }, { id: 2, kind: 'fact', modal: 'none', text: 'b' }];
  const v = (id, verdict = 'present') => ({ id, verdict, strength: 'none', evidence: 'e' });
  assert.strictEqual(e1.checkVerdicts({ verdicts: [v(1), v(2, 'missing')] }, atoms)[1].verdict, 'missing');
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1)] }, atoms), /no verdict for atom 2/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), v(1), v(2)] }, atoms), /2 verdicts for atom 1/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), v(2, 'fine')] }, atoms), /not valid/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), v(2), v(7)] }, atoms), /unknown atom 7/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), v('2')] }, atoms), /unknown atom 2/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [null, v(1), v(2)] }, atoms), /malformed verdict/);
  assert.throws(() => e1.checkVerdicts({}, atoms), e1.EvalError);
});

test('checkVerdicts rejects a missing or invalid strength', () => {
  const atoms = [{ id: 1, kind: 'fact', modal: 'none', text: 'a' }, { id: 2, kind: 'fact', modal: 'must', text: 'b' }];
  const v = (id, strength) => ({ id, verdict: 'present', strength, evidence: 'e' });
  for (const s of ['must', 'should', 'may', 'none']) assert.doesNotThrow(() => e1.checkVerdicts({ verdicts: [v(1, 'none'), v(2, s)] }, atoms), s);
  // "kept" and "changed" are what the judge returned before it was asked for the strength it finds.
  for (const s of [undefined, null, '', 'weaker', 'kept', 'changed', 'MUST', 'no modal', 1]) {
    assert.throws(
      () => e1.checkVerdicts({ verdicts: [v(1, 'none'), v(2, s)] }, atoms),
      (e) => e instanceof e1.EvalError && /strength for atom 2 is not valid/.test(e.message),
      String(s),
    );
  }
  // The old field name is not read as a strength.
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1, 'none'), { id: 2, verdict: 'present', modal: 'must', evidence: 'e' }] }, atoms), e1.EvalError);
});

test('checkAtoms flags an atom whose quote or strength does not match the original', () => {
  const english =
    'Every action that you take should be written to the audit log. You must stop and ask a human. Report both. ' +
    'You may skip the summary. Never state a number. Avoid long quotes. You can\'t push to main.';
  const flags = (modal, quote, text = 't') => e1.checkAtoms({ atoms: [{ kind: 'fact', modal, text, quote }] }, english)[0].flags;
  assert.deepStrictEqual(flags('should', 'Every action that you take should be written to the audit log'), []);
  assert.deepStrictEqual(flags('must', 'You must stop'), []);
  assert.deepStrictEqual(flags('must', 'ask a human'), []); // the modal word is in the sentence, outside the quote
  assert.deepStrictEqual(flags('must', 'Never state a number.'), []);
  assert.deepStrictEqual(flags('should', 'Avoid long quotes'), []);
  assert.deepStrictEqual(flags('may', 'You may skip the summary'), []);
  assert.deepStrictEqual(flags('none', 'Report both.'), []);
  assert.deepStrictEqual(flags('should', 'every action ... written to the audit log'), []); // an elided quote
  // The run of 2026-12-21, S2 atom 8: the atom said must where the original says should.
  assert.deepStrictEqual(flags('must', 'Every action that you take should be written to the audit log'), [
    'modal is must but the quoted sentence has no such word',
  ]);
  assert.deepStrictEqual(flags('should', 'written to the audit log', 'Every action must be written to the audit log'), [
    'atom text says must but its modal is should',
  ]);
  // S1 atom 4 and T1 atom 5: the atom dropped the modal, and its quote starts after the modal word.
  assert.deepStrictEqual(flags('none', 'written to the audit log'), ['no modal given but the quoted sentence has should']);
  for (const [quote, strength] of [['stop and ask a human', 'must'], ['skip the summary', 'may'], ['state a number', 'must'], ['long quotes', 'should']]) {
    assert.deepStrictEqual(flags('none', quote), [`no modal given but the quoted sentence has ${strength}`], quote);
  }
  assert.deepStrictEqual(flags('none', 'Every action Should be logged'), [
    'quote is not in the original',
    'no modal given but the quoted sentence has should',
  ]);
  assert.deepStrictEqual(flags('none', ''), ['quote is not in the original']);
  // "can't" is a prohibition and does not count as a permission.
  assert.deepStrictEqual(flags('may', 'push to main'), ['modal is may but the quoted sentence has no such word']);
  // Each strength accepts its other words.
  const alone = (modal, quote) => e1.checkAtoms({ atoms: [{ kind: 'fact', modal, text: 't', quote }] })[0].flags;
  for (const q of ['it is required', 'you have to', 'you shall', 'never do it']) assert.deepStrictEqual(alone('must', q), [], q);
  for (const q of ['this is recommended', 'you ought to', 'avoid it']) assert.deepStrictEqual(alone('should', q), [], q);
  for (const q of ['you can skip it', 'this is optional', 'you are allowed to']) assert.deepStrictEqual(alone('may', q), [], q);
  for (const q of ['you MUST', 'you shall', 'you may', 'it is required', 'never do it', 'avoid it']) assert.strictEqual(alone('none', q).length, 1, q);
});

test('checkVerdicts compares the strength the judge found with the label of the atom', () => {
  const atoms = [
    { id: 1, kind: 'negation', modal: 'must', text: 'never send email' },
    { id: 2, kind: 'number', modal: 'none', text: 'retry 3 times' },
    { id: 3, kind: 'fact', modal: 'should', text: 'you should cite sources' },
    { id: 4, kind: 'fact', modal: 'may', text: 'you may skip the summary' },
    { id: 5, kind: 'fact', modal: 'must', text: 'you must log every action' },
    { id: 6, kind: 'fact', modal: 'none', text: 'report both' },
  ];
  const out = e1.checkVerdicts(
    {
      verdicts: [
        { id: 1, verdict: 'present', strength: 'must', evidence: 'e' },
        { id: 2, verdict: 'present', strength: 'should', evidence: 'e' },
        { id: 3, verdict: 'present', strength: 'none', evidence: 'e' },
        { id: 4, verdict: 'missing', strength: 'must', evidence: '' },
        { id: 5, verdict: 'changed', strength: 'should', evidence: 'e' },
        { id: 6, verdict: 'present', strength: 'none', evidence: 'e' },
      ],
    },
    atoms,
  );
  const pick = (k) => out.map((a) => a[k]);
  assert.deepStrictEqual(pick('modal_found'), ['must', 'should', 'none', null, 'should', 'none']);
  assert.deepStrictEqual(pick('modal_kept'), [true, false, false, null, false, true]);
  // "stated": the original states a strength and the expansion has another or none. "added": the
  // original has none and the expansion has one. A changed atom still gets a strength; a missing one does not.
  assert.deepStrictEqual(pick('modal_change'), [null, 'added', 'stated', null, 'stated', null]);
  // No expansion was given, so the words were not checked.
  assert.deepStrictEqual(pick('strength_confirmed'), [null, null, null, null, null, null]);
  // The label of the atom is kept next to what was found.
  assert.deepStrictEqual(pick('modal'), ['must', 'none', 'should', 'may', 'must', 'none']);
  const s = e1.score(out);
  assert.deepStrictEqual([s.modal_changes, s.modal_stated_changes, s.modal_added], [3, 2, 1]);
});

test('checkVerdicts checks the words of the evidence sentence against the strength the judge reported', () => {
  const expansion =
    'You must never send email. You should retry 3 times. Cite sources. You can skip the summary. Report both. ' +
    'Every action is written to the log.';
  const one = (modal, verdict, strength, evidence, text = expansion) =>
    e1.checkVerdicts({ verdicts: [{ id: 1, verdict, strength, evidence }] }, [{ id: 1, kind: 'fact', modal, text: 't' }], text)[0];
  const confirmed = (...args) => one(...args).strength_confirmed;
  // No strength in the label and none found: nothing to confirm.
  assert.strictEqual(confirmed('none', 'present', 'none', 'Report both'), null);
  // Kept, and the sentence has a word of that strength.
  assert.strictEqual(confirmed('must', 'present', 'must', 'never send email'), true);
  assert.strictEqual(confirmed('should', 'present', 'should', 'retry 3 times'), true);
  assert.strictEqual(confirmed('may', 'changed', 'may', 'skip the summary'), true);
  // Kept by the judge, and the sentence has no such word: the judge may have repeated the label.
  assert.strictEqual(confirmed('must', 'present', 'must', 'Report both'), false);
  assert.strictEqual(confirmed('should', 'present', 'should', 'Cite sources'), false);
  // Added, and the sentence has a word of the reported strength.
  assert.strictEqual(confirmed('none', 'present', 'should', 'retry 3 times'), true);
  assert.strictEqual(confirmed('none', 'present', 'may', 'skip the summary'), true);
  // Added, and the sentence has no such word: the judge may have misread it.
  assert.strictEqual(confirmed('none', 'present', 'must', 'Report both'), false);
  assert.strictEqual(confirmed('none', 'present', 'should', 'never send email'), false);
  // Stated and dropped, and the sentence has no word of the stated strength.
  assert.strictEqual(confirmed('should', 'present', 'none', 'Cite sources'), true);
  assert.strictEqual(confirmed('must', 'changed', 'none', 'written to the log'), true);
  // Stated and reported as dropped, while the sentence still has its word.
  assert.strictEqual(confirmed('must', 'present', 'none', 'send email'), false);
  assert.strictEqual(confirmed('should', 'present', 'none', 'retry 3 times'), false);
  // Stated and reported at another strength: the sentence must have a word of the strength reported.
  assert.strictEqual(confirmed('must', 'present', 'should', 'retry 3 times'), true);
  assert.strictEqual(confirmed('must', 'present', 'may', 'retry 3 times'), false);
  // ... and no word of the label's strength: here the must is still in the sentence.
  assert.strictEqual(confirmed('must', 'present', 'should', 'retry', 'You must and should retry.'), false);
  assert.strictEqual(confirmed('should', 'present', 'must', 'never send email'), true);
  // Not checked: the evidence is not in the expansion, the atom is missing, or no expansion was given.
  assert.strictEqual(confirmed('none', 'present', 'should', 'words that are not there'), null);
  assert.strictEqual(confirmed('none', 'present', 'should', ''), null);
  assert.strictEqual(confirmed('must', 'missing', 'none', ''), null);
  const unchecked = e1.checkVerdicts({ verdicts: [{ id: 1, verdict: 'present', strength: 'should', evidence: 'retry 3 times' }] }, [{ id: 1, kind: 'fact', modal: 'none', text: 't' }]);
  assert.deepStrictEqual([unchecked[0].modal_change, unchecked[0].strength_confirmed], ['added', null]);
  // The check never changes the comparison itself.
  const row = one('none', 'present', 'must', 'Report both');
  assert.deepStrictEqual([row.modal_found, row.modal_kept, row.modal_change, row.verdict], ['must', false, 'added', 'present']);
});

test('a modal change is counted and does not change the pass bar', () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, kind: 'negation', verdict: 'present', modal_kept: i !== 0 }));
  const s = e1.score(rows);
  assert.deepStrictEqual([s.modal_changes, s.critical_failures, s.pass], [1, 0, true]);
});

test('score counts stated strength changes and added strengths apart, and neither changes the pass bar', () => {
  const row = (modal, modal_change) => ({ kind: 'negation', verdict: 'present', modal, modal_kept: modal_change === null, modal_change });
  const rows = [
    ...Array.from({ length: 95 }, () => row('none', null)),
    row('must', 'stated'),
    row('should', 'stated'),
    row('may', 'stated'),
    row('none', 'added'),
    row('none', 'added'),
  ];
  const s = e1.score(rows);
  assert.deepStrictEqual([s.modal_changes, s.modal_stated_changes, s.modal_added], [5, 3, 2]);
  assert.deepStrictEqual([s.critical_failures, s.share_present, s.pass], [0, 1, true]);
  const clean = e1.score([row('must', null), row('none', null)]);
  assert.deepStrictEqual([clean.modal_changes, clean.modal_stated_changes, clean.modal_added], [0, 0, 0]);
});

test('rows from a result file written before modal_change are counted from modal_kept and the label', () => {
  assert.strictEqual(e1.modalChangeOf({ modal: 'must', modal_kept: false }), 'stated');
  assert.strictEqual(e1.modalChangeOf({ modal: 'none', modal_kept: false }), 'added');
  assert.strictEqual(e1.modalChangeOf({ modal: 'must', modal_kept: true }), null);
  assert.strictEqual(e1.modalChangeOf({ modal: 'must', modal_kept: null }), null);
  assert.strictEqual(e1.modalChangeOf({ kind: 'fact' }), null); // strength was never judged
  // A recorded value wins over the derived one.
  assert.strictEqual(e1.modalChangeOf({ modal: 'none', modal_kept: false, modal_change: 'stated' }), 'stated');
  assert.strictEqual(e1.modalChangeOf({ modal: 'must', modal_kept: false, modal_change: null }), null);
  const old = [
    { kind: 'fact', verdict: 'present', modal: 'should', modal_kept: false },
    { kind: 'fact', verdict: 'present', modal: 'none', modal_kept: false },
    { kind: 'fact', verdict: 'present', modal: 'none', modal_kept: false },
    { kind: 'fact', verdict: 'present', modal: 'none', modal_kept: true },
    { kind: 'fact', verdict: 'missing', modal: 'must', modal_kept: null },
  ];
  const s = e1.score(old);
  assert.deepStrictEqual([s.modal_changes, s.modal_stated_changes, s.modal_added], [3, 1, 2]);
});

test('checkAdditions keeps each addition, checks its quote, and drops entries with no quote', () => {
  const text = 'The team is currently working on evaluation.';
  const out = e1.checkAdditions(
    { additions: [{ quote: ' The team ', note: ' a new actor ' }, { quote: 'the group', note: '' }, { quote: ' ', note: 'none' }, null, { quote: 'working' }] },
    text,
  );
  assert.deepStrictEqual(out, [
    { quote: 'The team', note: 'a new actor', quote_found: true },
    { quote: 'the group', note: '', quote_found: false },
    { quote: 'working', note: '', quote_found: true },
  ]);
  assert.deepStrictEqual(e1.checkAdditions({ additions: [] }, text), []);
  for (const bad of [{}, null, { additions: 'none' }]) assert.throws(() => e1.checkAdditions(bad, text), e1.EvalError, JSON.stringify(bad));
});

test('runE1 reports strength changes, additions, and flagged atoms without failing the model', async () => {
  const atoms = {
    A: [ATOMS.A[0], { kind: 'number', modal: 'none', text: 'retry 3 times', quote: 'Retry three times.' }],
    B: [{ kind: 'fact', modal: 'must', text: 'use the search tool', quote: 'Use the search tool.' }],
  };
  const client = fakeClient({
    atoms,
    verdictFor: (id, user) => (user.includes('pair A') && id === 1 ? 'changed' : 'present'),
    // Pair A: the must becomes a should (stated), and the plain instruction gains a should (added).
    strengthFor: (id, user, label) => (user.includes('pair A') ? 'should' : label),
    additions: [{ quote: 'Rewrite by', note: 'a new claim' }, { quote: 'not there', note: '' }, { quote: '', note: 'none' }],
    plain: true,
  });
  const out = await run(client, { models: [HAIKU, SONNET] });
  const s = out.summary[HAIKU];
  // A changed atom still gets a strength. The negation is a critical failure, so the model fails.
  assert.deepStrictEqual(
    [s.modal_changes, s.modal_stated_changes, s.modal_stated_confirmed, s.modal_added, s.additions, s.critical_failures, s.pass, s.pass_modal_counted],
    [2, 1, 0, 1, 4, 1, false, false],
  );
  // The quote check runs against the original inside runE1.
  assert.deepStrictEqual(out.atomsByPair.A[1].flags, ['quote is not in the original']);
  assert.deepStrictEqual(out.atomsByPair.B[0].flags, ['modal is must but the quoted sentence has no such word']);
  const rowsA = out.results[HAIKU].pairs.A.runs[0].judged;
  assert.deepStrictEqual(rowsA.map((a) => a.modal_found), ['should', 'should']);
  assert.deepStrictEqual(rowsA.map((a) => a.modal_kept), [false, false]);
  assert.deepStrictEqual(rowsA.map((a) => a.modal_change), ['stated', 'added']);
  // The evidence sentence of the stand-in expansion holds no "should", so the words do not agree.
  assert.deepStrictEqual(rowsA.map((a) => a.strength_confirmed), [false, false]);
  // A kept strength is checked too: the judge says must, and the sentence it quotes has no such word.
  assert.deepStrictEqual(out.results[HAIKU].pairs.B.runs[0].judged.map((a) => [a.modal_found, a.modal_kept, a.modal_change, a.strength_confirmed]), [
    ['must', true, null, false],
  ]);
  // "never send email" holds a must word, "use search tool" holds none, and an atom with no modal has nothing to look for.
  assert.deepStrictEqual(rowsA.map((a) => a.fixture_has_strength), [true, null]);
  assert.deepStrictEqual(out.results[HAIKU].pairs.B.runs[0].judged.map((a) => a.fixture_has_strength), [false]);
  assert.deepStrictEqual(out.results[HAIKU].pairs.A.runs[0].additions, [
    { quote: 'Rewrite by', note: 'a new claim', quote_found: true },
    { quote: 'not there', note: '', quote_found: false },
  ]);
  // The judge is told each atom's kind and the words of the original that the atom restates, and not
  // its strength label. Atom 2 quotes words that are not in the original, so its quote is not sent.
  const judgeCall = client.calls.find((c) => isJudge(c) && c.messages[0].content.includes('pair A'));
  assert.match(judgeCall.messages[0].content, /^1\. \[negation\] never send email \(original words: "Never send email\."\)$/m);
  assert.match(judgeCall.messages[0].content, /^2\. \[number\] retry 3 times$/m);
  assert.ok(!judgeCall.messages[0].content.includes('Retry three times'));
  const report = e1.renderReport(out, META);
  assert.match(report, /\| `claude-haiku-5-5` \| 3 \| 2 \(66\.7%\) \| 1 \| 0 \| 1 \| A \(1 of 1\) \| 1 \| 1 \(0 supported by the checks\) \| 1 \| 4 \| 0 \| 0 critical; >= 98% all \| no \| no \|/);
  assert.ok(!report.includes('## Modal changes'));
  const stated = section(report, '## Stated strength changed');
  assert.match(stated, /\| Model \| Pair \| Expansion \| Atom \| Kind \| Verdict \| Original strength \| Strength in expansion \| Original content \| Evidence in expansion \| Words agree \| Strength word in fixture \|/);
  // The row is also under Failures, so the table says which verdict it has.
  assert.match(stated, /\| `claude-haiku-5-5` \| A \| 1 \| 1 \| negation \| changed \| must \| should \| never send email \| Rewrite by \| no \| yes \|/);
  assert.match(stated, /\| `claude-sonnet-5-5` \| A \| 1 \| 1 \| negation \| changed \| must \| should \| never send email \| Rewrite by \| no \| yes \|/);
  assert.strictEqual(modelRows(stated).length, 2);
  const strengthAdded = section(report, '## Strength added');
  assert.match(strengthAdded, /\| `claude-haiku-5-5` \| A \| 1 \| 2 \| number \| present \| no modal \| should \| retry 3 times \| Rewrite by \| no \|$/m);
  assert.match(strengthAdded, /\| `claude-sonnet-5-5` \| A \| 1 \| 2 \| number \| present \| no modal \| should \| retry 3 times \| Rewrite by \| no \|$/m);
  assert.doesNotMatch(strengthAdded, /Strength word in fixture/);
  assert.strictEqual(modelRows(strengthAdded).length, 2);
  const added = section(report, '## Possible additions');
  assert.match(added, /\| Model \| Pair \| Expansion \| Words in the expansion \| What they add \| Quote found \| Human \|/);
  assert.match(added, /\| `claude-haiku-5-5` \| A \| 1 \| Rewrite by \| a new claim \| yes \| \|/);
  assert.match(added, /\| `claude-sonnet-5-5` \| B \| 1 \| not there \| \(none\) \| no \| \|/);
  assert.strictEqual(modelRows(added).length, 8);
  const flagged = section(report, '## Atoms to check');
  assert.match(flagged, /\| A \| 2 \| number \| no modal \| retry 3 times \| Retry three times\. \| quote is not in the original \| \|/);
  assert.match(flagged, /\| B \| 1 \| fact \| must \| use the search tool \| Use the search tool\. \| modal is must but the quoted sentence has no such word \| \|/);
  // Every changed-strength row and every flagged atom's row is in the human check.
  const check = section(report, '## Human check');
  assert.match(check, /These 6 of 6 judgments/);
  assert.match(check, /\| Model \| Pair \| Expansion \| Atom \| Kind \| Original content \| Judge verdict \| Strength \| Evidence \| Quote found \| Human \|/);
  assert.match(check, /\| A \| 1 \| 1 \| negation \| never send email \| changed \| stated strength changed \|/);
  assert.match(check, /\| A \| 1 \| 2 \| number \| retry 3 times \| present \| added \|/);
  // The atom says must and the expansion has no must word, so the words do not support the kept strength.
  assert.match(check, /\| B \| 1 \| 1 \| fact \| use the search tool \| present \| kept \(words disagree\) \|/);
});

test('a stated strength change alone keeps the pass bar and fails the stricter reading', async () => {
  // Pair A, atom 1 is a must in the original. The expansion states it with no strength.
  const out = await run(fakeClient({ plain: true, strengthFor: (id, user, label) => (user.includes('pair A') && id === 1 ? 'none' : label) }));
  const s = out.summary[HAIKU];
  assert.deepStrictEqual(
    [s.modal_changes, s.modal_stated_changes, s.modal_stated_confirmed, s.modal_added, s.pass, s.pass_modal_counted],
    [1, 1, 1, 0, true, false],
  );
  const report = e1.renderReport(out, META);
  assert.match(report, /\| 0 \| none \| 0 \| 1 \(1 supported by the checks\) \| 0 \| 0 \| 0 \| 0 critical; >= 98% all \| yes \| no \|/);
  assert.ok(report.includes('## Stated strength changed'));
  assert.ok(!report.includes('## Strength added'));
  // The stand-in sentence has no "must", so the words agree with a dropped must, and the fixture has "never".
  assert.match(section(report, '## Stated strength changed'), /\| A \| 1 \| 1 \| negation \| present \| must \| no modal \| never send email \| Rewrite by \| yes \| yes \|/);
  const clean = await run(fakeClient());
  assert.strictEqual(clean.summary[HAIKU].pass_modal_counted, true);
});

test('an added strength alone keeps the pass bar and also passes the stricter reading', async () => {
  // Every atom with no modal in the original gets a "should" in the expansion: pair A atom 2 and pair B atom 1.
  const out = await run(fakeClient({ strengthFor: (id, user, label) => (label === 'none' ? 'should' : label) }));
  const s = out.summary[HAIKU];
  assert.deepStrictEqual(
    [s.modal_changes, s.modal_stated_changes, s.modal_stated_confirmed, s.modal_added, s.pass, s.pass_modal_counted],
    [2, 0, 0, 2, true, true],
  );
  const report = e1.renderReport(out, META);
  assert.match(report, /\| 0 \| none \| 0 \| 0 \(0 supported by the checks\) \| 2 \| 0 \| 0 \| 0 critical; >= 98% all \| yes \| yes \|/);
  assert.ok(report.includes('## Strength added'));
  assert.ok(!report.includes('## Stated strength changed'));
});

test('the stricter reading needs a complete run that meets the pass bar', async () => {
  const failing = await run(fakeClient({ verdictFor: (id, user) => (user.includes('pair A') && id === 2 ? 'missing' : 'present') }));
  assert.deepStrictEqual([failing.summary[HAIKU].modal_stated_changes, failing.summary[HAIKU].pass, failing.summary[HAIKU].pass_modal_counted], [0, false, false]);
  const incomplete = await run(fakeClient({ onCall: (p, reply) => (expandsPairB(p) ? reply('', { stop_reason: 'refusal' }) : null) }));
  assert.deepStrictEqual([incomplete.summary[HAIKU].complete, incomplete.summary[HAIKU].pass_modal_counted], [false, false]);
  assert.match(e1.renderReport(incomplete, META), /\| incomplete \(1 of 2 expansions\) \| n\/a \|/);
});

test('a missing atom has no strength and is not listed as a strength change', async () => {
  const out = await run(fakeClient({ verdictFor: (id, user) => (user.includes('pair B') ? 'missing' : 'present'), strengthFor: () => 'should' }));
  const b = out.results[HAIKU].pairs.B.runs[0].judged[0];
  assert.deepStrictEqual([b.modal_found, b.modal_kept, b.modal_change, b.strength_confirmed], [null, null, null, null]);
  const s = out.summary[HAIKU];
  assert.deepStrictEqual([s.modal_changes, s.modal_stated_changes, s.modal_added], [2, 1, 1]); // pair A only
  const report = e1.renderReport(out, META);
  for (const h of ['## Stated strength changed', '## Strength added']) {
    const part = section(report, h);
    assert.strictEqual(modelRows(part).length, 1, h);
    assert.ok(!/\| B \| 1 \| 1 \|/.test(part), h);
  }
  assert.match(section(report, '## Human check'), /\| B \| 1 \| 1 \| fact \| use the search tool \| missing \| n\/a \|/);
});

// Every result file of a run that is in the repository. Files written before a field existed must
// still render. The "second-read" files hold the notes of the human check and are not run results.
const RESULT_FILES = fs
  .readdirSync(RESULTS)
  .filter((f) => /-e1-.*\.json$/.test(f))
  .map((f) => ({ name: f, data: JSON.parse(fs.readFileSync(path.join(RESULTS, f), 'utf8')) }))
  .filter((f) => !Array.isArray(f.data) && f.data.summary && f.data.results);
const resultFile = (stamp) => RESULT_FILES.find((f) => f.name.startsWith(stamp));

test('every result file in evals/results renders with the current report', () => {
  assert.ok(RESULT_FILES.length >= 3, 'the 3 runs of 2026-12-21 are in the repository');
  for (const { name, data } of RESULT_FILES) {
    let report;
    assert.doesNotThrow(() => { report = e1.renderReport(data, { ...data.meta }); }, name);
    assert.doesNotMatch(report, /undefined|NaN|\[object Object\]/, name);
    const runs = data.runs || 1;
    assert.ok(report.includes(`| Expansions per fixture, per model | ${runs} |`), name);
    const rows = modelRows(section(report, '## Results'));
    assert.strictEqual(rows.length, data.models.length, name);
    // 15 cells in each result row: the model and 14 values.
    for (const row of rows) assert.strictEqual(row.split(' | ').length, 15, `${name}: ${row}`);
    // Every table in the report has rows with as many cells as its header.
    assert.ok(tablesOf(report).length >= 5, name);
    assertTables(report, name);
    // A file from before --runs gets the note that says so.
    assert.strictEqual(report.includes('This report was made from a result file written by an earlier version of the harness.'), data.runs === undefined, name);
    const judgments = data.models.reduce((n, m) => n + data.summary[m].total, 0);
    assert.match(section(report, '## Human check'), new RegExp(`These \\d+ of ${judgments} judgments`), name);
    // 1 row per model and pair that was scored.
    const scored = data.models.reduce((n, m) => n + Object.keys(data.results[m].pairs).length, 0);
    assert.strictEqual(modelRows(section(report, '## Per pair')).length, scored, name);
  }
});

test('a report made from a result file without strength verdicts says they were not judged', () => {
  const old = resultFile('2026-12-21-020436Z').data;
  const report = e1.renderReport(old, { ...old.meta });
  // 1 atom was changed in the only expansion of S2, so it is "not present in most expansions".
  assert.match(report, /\| 101 \(99\.0%\) \| 1 \| 0 \| 0 \| none \| 1 \| not judged \| not judged \| not judged \| 0 \| 0 critical; >= 98% all \| yes \| not judged \|/);
  assert.match(report, /^This report was made from a result file written by an earlier version of the harness\. Where that version did not record something, a cell says "not judged" or "not recorded"\./m);
  assert.match(report, /These 42 of 204 judgments/);
  const check = modelRows(section(report, '## Human check'));
  assert.strictEqual(check.length, 42);
  for (const row of check) assert.match(row, /\| (present|changed|missing) \| not judged \|/);
  for (const h of ['## Stated strength changed', '## Strength added', '## Modal changes', '## Possible additions', '## Atoms to check']) assert.ok(!report.includes(h), h);
  // The file holds 1 expansion per pair, written before --runs.
  assert.match(section(report, '## Per pair'), /\| `claude-sonnet-5-5` \| P1 \| 1 of 1 \| \d+ \| \d+ \| \d+ \| \d+ \| 0 \| 0 of 1 \|/);
  assert.match(section(report, '## Failures'), /\| `claude-sonnet-5-5` \| \w+ \| 1 \| \d+ \| \w+ \| changed \|/);
});

test('a report made from a result file with kept-or-changed strength verdicts splits them by the label of the atom', () => {
  const expected = {
    '2026-12-21-030104Z': { [SONNET]: [3, 9], [HAIKU]: [3, 3] },
    '2026-12-21-031153Z': { [OPUS]: [1, 12], [SONNET]: [2, 8], [HAIKU]: [2, 3] },
  };
  for (const [stamp, byModel] of Object.entries(expected)) {
    const old = resultFile(stamp).data;
    const report = e1.renderReport(old, { ...old.meta });
    const results = modelRows(section(report, '## Results'));
    const statedRows = modelRows(section(report, '## Stated strength changed'));
    const addedRows = modelRows(section(report, '## Strength added'));
    for (const [model, [stated, added]] of Object.entries(byModel)) {
      // The file counted every strength change as 1 number. The 2 new counts split it and lose nothing.
      assert.strictEqual(stated + added, old.summary[model].modal_changes, `${stamp} ${model}`);
      const row = results.find((r) => r.startsWith(`| \`${model}\` |`));
      const cells = row.split(' | ');
      // These files hold no word check and no fixture check. The cell says so, and the last column still
      // counts every stated row, because nothing in the file says one is wrong.
      assert.deepStrictEqual([cells[8], cells[9]], [`${stated} (not checked by code)`, String(added)], `${stamp} ${model}`);
      // A stated change fails the stricter reading. These files have at least 1 for every model.
      assert.ok(row.endsWith('| no |'), row);
      assert.strictEqual(statedRows.filter((r) => r.startsWith(`| \`${model}\` |`)).length, stated, `${stamp} ${model}`);
      assert.strictEqual(addedRows.filter((r) => r.startsWith(`| \`${model}\` |`)).length, added, `${stamp} ${model}`);
    }
    // The strength found in the expansion was never recorded in these files, and no word check was run.
    for (const r of [...statedRows, ...addedRows]) assert.strictEqual(r.split(' | ')[7], 'not recorded', r);
    for (const r of addedRows) assert.ok(r.endsWith('| not checked |'), r);
    // Neither was whether the fixture holds the strength word.
    for (const r of statedRows) assert.ok(r.endsWith('| not checked | not recorded |'), r);
    for (const r of statedRows) assert.match(r.split(' | ')[6], /^(must|should|may)$/, r);
    for (const r of addedRows) assert.strictEqual(r.split(' | ')[6], 'no modal', r);
    for (const r of [...statedRows, ...addedRows]) assert.match(r.split(' | ')[5], /^(present|changed)$/, r);
    const check = modelRows(section(report, '## Human check')).map((r) => r.split(' | ')[7]);
    assert.ok(check.every((c) => ['kept', 'added', 'stated strength changed', 'n/a'].includes(c)), [...new Set(check)].join());
    assert.strictEqual(check.filter((c) => c === 'stated strength changed').length, statedRows.length, stamp);
    assert.strictEqual(check.filter((c) => c === 'added').length, addedRows.length, stamp);
  }
  // The haiku run of 03:01 had 1 critical failure, in M4, in its only expansion.
  const second = resultFile('2026-12-21-030104Z').data;
  assert.match(e1.renderReport(second, { ...second.meta }), /\| `claude-haiku-5-5` \| 98 \| 96 \(98\.0%\) \| 1 \| 1 \| 1 \| M4 \(1 of 1\) \| 2 \| 3 \(not checked by code\) \| 3 \| 0 \| 0 \| 0 critical; >= 98% all \| no \| no \|/);
});

test('a clean run has no strength, additions, or atom-check section', async () => {
  const report = e1.renderReport(await run(fakeClient()), META);
  for (const h of ['## Stated strength changed', '## Strength added', '## Modal changes', '## Possible additions', '## Atoms to check']) assert.ok(!report.includes(h), h);
});

test('a judge reply without an additions list is an error for that pair', async () => {
  const client = fakeClient({
    onCall: (p, reply) =>
      isJudge(p) && p.messages[0].content.includes('pair B')
        ? reply(JSON.stringify({ verdicts: [{ id: 1, verdict: 'present', strength: 'none', evidence: 'Rewrite by' }] }))
        : null,
  });
  const out = await run(client);
  assert.deepStrictEqual(out.results[HAIKU].errors.map((e) => [e.pair, e.step, e.message]), [['B', 'judge', 'judge returned no additions list']]);
  assert.strictEqual(out.summary[HAIKU].pass, false);
});

test('checkVerdicts flags a present verdict whose quote is not in the expansion', () => {
  const atoms = [{ id: 1, kind: 'fact', modal: 'none', text: 'a' }];
  const found = (verdict, evidence, expansion) =>
    e1.checkVerdicts({ verdicts: [{ id: 1, verdict, strength: 'none', evidence }] }, atoms, expansion)[0].evidence_found;
  const text = 'You must never send email, and you should retry 3 times.';
  assert.strictEqual(found('present', 'never send email', text), true);
  assert.strictEqual(found('present', '"Never send  email,"', text), true); // case, quotes, spacing, punctuation
  assert.strictEqual(found('present', 'never send email ... retry 3 times', text), true); // an elided quote
  assert.strictEqual(found('present', 'never send letters', text), false);
  assert.strictEqual(found('present', '', text), false);
  assert.strictEqual(found('missing', '', text), true); // only present verdicts need a quote
  assert.strictEqual(found('present', 'anything', undefined), true); // no expansion given: not checked
});

test('isCopy spots an expansion that repeats the Laconic text', () => {
  const laconic = 'never send email to customers\nretry 3 times before failing';
  assert.strictEqual(e1.isCopy(laconic, laconic), true);
  assert.strictEqual(e1.isCopy(laconic, 'Never send email to customers. Retry 3 times before failing.'), true);
  assert.strictEqual(e1.isCopy('write essay', ' Write  Essay '), true);
  assert.strictEqual(e1.isCopy(laconic, 'You must not email customers, and you should try 3 times before you give up.'), false);
  for (const p of [...JSON.parse(fs.readFileSync(FIXTURES, 'utf8')), ...JSON.parse(fs.readFileSync(VARIANTS, 'utf8'))]) {
    assert.strictEqual(e1.isCopy(p.laconic, p.english), false, p.id);
    assert.strictEqual(e1.isCopy(p.laconic, p.laconic.replace(/\n/g, ' ')), true, p.id);
  }
});

test('humanSample takes 20% per model, rounded up, and is stable', () => {
  const rows = (n, model = 'm') => Array.from({ length: n }, (_, i) => ({ model, pair: 'A', id: i + 1, verdict: 'present' }));
  assert.strictEqual(e1.humanSample(rows(10)).length, 2);
  assert.strictEqual(e1.humanSample(rows(11)).length, 3);
  assert.strictEqual(e1.humanSample(rows(21)).length, 5);
  assert.strictEqual(e1.humanSample([]).length, 0);
  const a = e1.humanSample(rows(11));
  assert.deepStrictEqual(e1.humanSample([...rows(11)].reverse()), a);
  const two = e1.humanSample([...rows(150, 'x'), ...rows(150, 'y')]);
  assert.strictEqual(two.filter((r) => r.model === 'x').length, 30);
  assert.strictEqual(two.filter((r) => r.model === 'y').length, 30);
});

test('humanSample always holds rows that are not present or lack a matching quote', () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ model: 'm', pair: 'A', id: i + 1, verdict: 'present' }));
  rows[7].verdict = 'changed';
  rows[23].verdict = 'missing';
  rows[41].evidence_found = false;
  const sample = e1.humanSample(rows);
  assert.strictEqual(sample.length, 10);
  for (const i of [7, 23, 41]) assert.ok(sample.includes(rows[i]), `row ${i}`);
  const many = rows.map((r) => ({ ...r, verdict: 'missing' }));
  assert.strictEqual(e1.humanSample(many).length, 50); // every decisive row, even past 20%
});

test('humanSample always holds rows whose strength changed or whose strength the words do not confirm', () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ model: 'm', pair: 'A', id: i + 1, verdict: 'present', modal_kept: true, strength_confirmed: null }));
  Object.assign(rows[3], { modal_kept: false, modal_change: 'added', strength_confirmed: true });
  Object.assign(rows[11], { modal_kept: false, modal_change: 'stated', strength_confirmed: false });
  // A row with strength_confirmed false is forced on that field alone.
  rows[29].strength_confirmed = false;
  rows[44].flags = ['quote is not in the original'];
  const sample = e1.humanSample(rows);
  assert.strictEqual(sample.length, 10);
  for (const i of [3, 11, 29, 44]) assert.ok(sample.includes(rows[i]), `row ${i}`);
  // Without the flag the same row is not picked, so the test above shows the forcing and not the hash.
  const plain = rows.map((r, i) => (i === 29 ? { ...r, strength_confirmed: null } : r));
  assert.ok(!e1.humanSample(plain).includes(plain[29]));
  const all = rows.map((r) => ({ ...r, strength_confirmed: false }));
  assert.strictEqual(e1.humanSample(all).length, 50); // every such row, even past 20%
});

test('humanSample treats each expansion of a pair as its own row and picks the same rows on a rerun', () => {
  const rows = [1, 2, 3].flatMap((run) => Array.from({ length: 20 }, (_, i) => ({ model: 'm', pair: 'A', id: i + 1, run, verdict: 'present' })));
  const sample = e1.humanSample(rows);
  assert.strictEqual(sample.length, 12); // 20% of 60
  assert.deepStrictEqual(e1.humanSample([...rows].reverse()), sample);
  assert.strictEqual(new Set(sample).size, 12);
  // The rows of the first expansion are ranked as they were before --runs, when rows had no run.
  const first = rows.filter((r) => r.run === 1);
  const before = e1.humanSample(first.map(({ run: _, ...r }) => r));
  assert.deepStrictEqual(e1.humanSample(first).map((r) => r.id), before.map((r) => r.id));
  // The same atom in another expansion is ranked on its own.
  const ids = (run) => e1.humanSample(rows.filter((r) => r.run === run)).map((r) => r.id);
  assert.notDeepStrictEqual(ids(2), ids(1));
});

test('costOf prices input, cached input, and output tokens', () => {
  assert.strictEqual(e1.costOf(OPUS, { input_tokens: 1e6, output_tokens: 1e6 }), 24);
  assert.strictEqual(e1.costOf(OPUS, { input_tokens: 0, cache_read_input_tokens: 1e6, output_tokens: 0 }), 4);
  assert.throws(() => e1.costOf('unknown-model', {}), /no price known/);
});

test('makeBudget reserves the worst case of the next call against the cap', () => {
  // 16,000 output tokens at $62.50 per million is exactly $1.
  const out = { m: [0, 62.5] };
  assert.doesNotThrow(() => e1.makeBudget(1, out).reserve('m', 0));
  assert.throws(() => e1.makeBudget(0.99, out).reserve('m', 0), e1.BudgetError);
  const b = e1.makeBudget(1.5, out);
  b.record('m', { input_tokens: 0, output_tokens: 8000 }); // $0.50 spent
  assert.strictEqual(b.state.spent, 0.5);
  assert.doesNotThrow(() => b.reserve('m', 0));
  const tight = e1.makeBudget(1.49, out);
  tight.record('m', { input_tokens: 0, output_tokens: 8000 });
  assert.throws(() => tight.reserve('m', 0), e1.BudgetError);
  // Input is charged at 1 token per character: 2,000,000 characters at $1 per million is $2.
  const inp = { m: [1, 0] };
  assert.doesNotThrow(() => e1.makeBudget(2, inp).reserve('m', 2e6));
  assert.throws(() => e1.makeBudget(1.99, inp).reserve('m', 2e6), e1.BudgetError);
  // A price that is not a number refuses the call. It must never switch the cap off.
  assert.throws(() => e1.makeBudget(1e9, { m: [NaN, 1] }).reserve('m', 10), e1.BudgetError);
});

test('runE1 scores a clean run as a pass', async () => {
  const client = fakeClient();
  const r = await run(client);
  const s = r.summary[HAIKU];
  assert.deepStrictEqual([s.total, s.present, s.complete, s.unquoted, s.pass], [3, 3, true, 0, true]);
  assert.strictEqual(r.stopped, null);
  assert.strictEqual(client.calls.length, 6); // 2 atom lists, 2 expansions, 2 judgments
  assert.strictEqual(r.spend.calls, 6);
  // 1 expansion per pair unless --runs says otherwise.
  assert.deepStrictEqual([r.runs, s.runs, s.pairs_scored, s.expansions_scored, s.fixtures_failed], [1, 1, 2, 2, []]);
  for (const p of PAIRS) {
    const pair = r.results[HAIKU].pairs[p.id];
    assert.deepStrictEqual(Object.keys(pair).sort(), ['runs', 'score']);
    assert.deepStrictEqual(pair.runs.map((x) => x.run), [1]);
    assert.deepStrictEqual(Object.keys(pair.runs[0]), ['run', 'expansion', 'judged', 'additions', 'score']);
    assert.strictEqual(pair.runs[0].expansion, marker(HAIKU, p));
    assert.deepStrictEqual(pair.score, pair.runs[0].score);
  }
});

test('runE1 fails a model when the judge marks a critical atom changed', async () => {
  const r = await run(fakeClient({ verdictFor: (id, user) => (user.includes('retry 3 times') && id === 2 ? 'changed' : 'present') }));
  const s = r.summary[HAIKU];
  assert.deepStrictEqual([s.critical_failures, s.pass], [1, false]);
  assert.strictEqual(r.results[HAIKU].pairs.A.score.pass, false);
  assert.strictEqual(r.results[HAIKU].pairs.B.score.pass, true);
  assert.deepStrictEqual(s.fixtures_failed, [{ pair: 'A', failed: 1, of: 1 }]);
});

test('each model is expanded and scored on its own', async () => {
  const client = fakeClient({
    verdictFor: (id, user) => (user.includes(`Rewrite by ${SONNET}`) && user.includes('retry 3 times') && id === 2 ? 'changed' : 'present'),
  });
  const r = await run(client, { models: [HAIKU, SONNET] });
  assert.deepStrictEqual([r.summary[HAIKU].pass, r.summary[HAIKU].critical_failures], [true, 0]);
  assert.deepStrictEqual([r.summary[SONNET].pass, r.summary[SONNET].critical_failures], [false, 1]);
  assert.deepStrictEqual(client.calls.filter(isExpand).map((c) => c.model), [HAIKU, HAIKU, SONNET, SONNET]);
  assert.strictEqual(client.calls.filter((c) => c.system.startsWith('You list')).length, 2); // atoms once per pair
});

test('the expander prompt never calls the input a note, wraps it in <text> tags, and states no spec rule', async () => {
  // A model under test answered "The note says ..." when the prompt called its input a note.
  assert.doesNotMatch(e1.EXPAND_SYSTEM, /\bnotes?\b/i);
  assert.doesNotMatch(e1.EXPAND_SYSTEM, /\bmessages?\b/i);
  assert.match(e1.EXPAND_SYSTEM, /between the <text> tags/);
  // No word of the spec: its name, its rules, its keys, or the 3 strengths.
  assert.doesNotMatch(e1.EXPAND_SYSTEM, /Laconic|glue|modal|why:|key: value|\b(must|should|may|never|articles?|abbreviat\w*|symbols?|arrows?)\b/i);
  const client = fakeClient();
  await run(client);
  const expands = client.calls.filter(isExpand);
  assert.deepStrictEqual(expands.map((c) => c.messages[0].content), PAIRS.map((p) => `<text>\n${p.laconic}\n</text>`));
  for (const c of expands) {
    assert.strictEqual(c.model, HAIKU);
    assert.strictEqual(c.output_config, undefined);
    assert.strictEqual(c.messages.length, 1);
    assert.ok(!c.messages[0].content.includes('<note>'));
  }
});

test('the judge gets the atoms and the expansion, and never the Laconic text or the original as a whole', async () => {
  const pairs = [PAIRS[0], { id: 'B', english: 'Use the search tool. Cite every source.', laconic: 'use search tool\ncite all sources' }];
  const client = fakeClient({
    onCall: (p, reply) => {
      const user = p.messages[0].content;
      if (isAtoms(p) && user.includes(pairs[1].english)) return reply(JSON.stringify({ atoms: [...ATOMS.B, { kind: 'fact', modal: 'none', text: 'cite every source', quote: 'Cite every source.' }] }));
      if (isExpand(p) && user.includes(pairs[1].laconic)) return reply(marker(p.model, pairs[1]));
      return null;
    },
  });
  await run(client, { pairs });
  const judges = client.calls.filter(isJudge);
  assert.strictEqual(judges.length, 2);
  judges.forEach((c, i) => {
    const content = c.messages[0].content;
    assert.ok(content.startsWith('Atoms from the original:\n1. ['), content);
    assert.ok(content.endsWith(`Rewritten text:\n${marker(HAIKU, pairs[i])}`), content);
    for (const p of pairs) {
      assert.ok(!content.includes(p.laconic), 'Laconic text reached the judge');
      // The judge reads the original only as the words each atom quotes, 1 atom to a line.
      assert.ok(!content.includes(p.english), 'English original reached the judge as a text');
    }
    assert.doesNotMatch(c.system, /Laconic/);
  });
  assert.match(judges[1].messages[0].content, /^1\. \[fact\] use the search tool \(original words: "Use the search tool\."\)\n2\. \[fact\] cite every source \(original words: "Cite every source\."\)$/m);
});

test('request shape: model, max_tokens, effort, structured output, and nothing a current model rejects', async () => {
  const client = fakeClient();
  await run(client);
  for (const c of client.calls) {
    assert.strictEqual(c.max_tokens, 16000);
    for (const k of ['tool_choice', 'tools', 'thinking', 'temperature', 'top_p', 'top_k', 'fallbacks', 'betas']) {
      assert.ok(!(k in c), k);
    }
    if (!isExpand(c)) {
      assert.strictEqual(c.model, OPUS);
      assert.strictEqual(c.output_config.effort, 'high');
      assert.strictEqual(c.output_config.format.type, 'json_schema');
      assert.strictEqual(c.output_config.format.schema.additionalProperties, false);
    }
  }
});

test('runE1 stops at the spending cap and the model cannot pass', async () => {
  // Each judge call reserves 16,000 output tokens at $20 per million ($0.32) and here spends $0.20.
  const client = fakeClient({ usage: { input_tokens: 0, output_tokens: 10000 } });
  const r = await run(client, { maxUsd: 0.5 });
  assert.match(r.stopped, /cap \$0\.50/);
  assert.strictEqual(client.calls.length, 1);
  assert.strictEqual(r.summary[HAIKU].complete, false);
  assert.strictEqual(r.summary[HAIKU].pass, false);
  assert.ok(r.spend.spent <= 0.5);
});

test('a stop during the second model keeps the first model result and fails the second', async () => {
  const boom = Object.assign(new Error('overloaded'), { status: 529 });
  const client = fakeClient({ onCall: (p) => { if (isExpand(p) && p.model === SONNET) throw boom; } });
  const r = await run(client, { models: [HAIKU, SONNET] });
  assert.match(r.stopped, /stopped by an error \(API status 529\): overloaded/);
  assert.deepStrictEqual([r.summary[HAIKU].complete, r.summary[HAIKU].pass], [true, true]);
  assert.deepStrictEqual([r.summary[SONNET].complete, r.summary[SONNET].pass], [false, false]);
  const report = e1.renderReport(r, META);
  assert.match(report, /Incomplete run\.\*\* stopped by an error \(API status 529\): overloaded\. A model with unscored expansions cannot pass, and the run exits 1\./);
  assert.match(report, /incomplete \(0 of 2 expansions\)/);
  assert.match(report, /\| `claude-haiku-5-5` \|.*\| 0 critical; >= 98% all \| yes \| yes \|/);
});

test('a model the API rejects is skipped and the other models still run', async () => {
  for (const status of [400, 403, 404]) {
    const boom = Object.assign(new Error('model not available'), { status });
    const client = fakeClient({ onCall: (p) => { if (isExpand(p) && p.model === HAIKU) throw boom; } });
    const r = await run(client, { models: [HAIKU, SONNET] });
    assert.strictEqual(r.stopped, null, String(status));
    assert.deepStrictEqual(r.results[HAIKU].errors, [{ pair: 'A', run: 1, step: 'expand', message: `API status ${status}: model not available` }]);
    assert.strictEqual(client.calls.filter((c) => isExpand(c) && c.model === HAIKU).length, 1); // no second try
    assert.deepStrictEqual([r.summary[HAIKU].complete, r.summary[HAIKU].pass], [false, false]);
    assert.deepStrictEqual([r.summary[SONNET].complete, r.summary[SONNET].pass], [true, true]);
  }
});

test('bad credentials or a judge failure stops the whole run', async () => {
  const auth = Object.assign(new Error('invalid x-api-key'), { status: 401 });
  const first = await run(fakeClient({ onCall: () => { throw auth; } }));
  assert.match(first.stopped, /API status 401\): invalid x-api-key/);
  assert.strictEqual(first.summary[HAIKU].pass, false);

  const judgeDown = Object.assign(new Error('judge model not found'), { status: 404 });
  const late = await run(fakeClient({ onCall: (p) => { if (isJudge(p) && p.messages[0].content.includes('pair B')) throw judgeDown; } }));
  assert.match(late.stopped, /API status 404\): judge model not found/);
  assert.ok(late.results[HAIKU].pairs.A);
  assert.strictEqual(late.summary[HAIKU].complete, false);

  const bug = await run(fakeClient({ onCall: () => { throw new TypeError('x is not a function'); } }));
  assert.match(bug.stopped, /^stopped by an error: x is not a function$/);
});

test('a cancel signal stops the run and is reported as one', async () => {
  const ac = new AbortController();
  const client = fakeClient({ onCall: (p) => { if (expandsPairB(p)) { ac.abort(); throw new Error('Request was aborted.'); } } });
  const r = await run(client, { signal: ac.signal });
  assert.strictEqual(r.stopped, 'stopped by a cancel or timeout signal');
  assert.ok(r.results[HAIKU].pairs.A);
  assert.strictEqual(r.summary[HAIKU].pass, false);
  for (const o of client.options) assert.strictEqual(o.signal, ac.signal);
});

test('a refusal, a cut-off or paused reply, bad JSON, an empty or copied expansion is an error for that pair', async () => {
  for (const [name, onCall] of [
    ['refusal', (p, reply) => (expandsPairB(p) ? reply('', { stop_reason: 'refusal' }) : null)],
    ['max_tokens', (p, reply) => (expandsPairB(p) ? reply('cut', { stop_reason: 'max_tokens' }) : null)],
    ['pause_turn', (p, reply) => (expandsPairB(p) ? reply('partial', { stop_reason: 'pause_turn' }) : null)],
    ['no stop_reason', (p, reply) => (expandsPairB(p) ? reply('partial', { stop_reason: null }) : null)],
    ['empty expansion', (p, reply) => (expandsPairB(p) ? reply('  ') : null)],
    ['copied expansion', (p, reply) => (expandsPairB(p) ? reply('Use search tool') : null)],
    ['bad json', (p, reply) => (isJudge(p) && p.messages[0].content.includes('pair B') ? reply('{') : null)],
    ['null verdict', (p, reply) => (isJudge(p) && p.messages[0].content.includes('pair B') ? reply('{"verdicts":[null]}') : null)],
  ]) {
    const client = fakeClient({ onCall });
    const r = await run(client);
    const res = r.results[HAIKU];
    assert.strictEqual(r.stopped, null, name);
    assert.strictEqual(res.errors.length, 1, name);
    assert.strictEqual(res.errors[0].pair, 'B', name);
    assert.ok(res.pairs.A, name);
    assert.deepStrictEqual([r.summary[HAIKU].complete, r.summary[HAIKU].pass], [false, false], name);
    if (name === 'copied expansion') {
      assert.match(res.errors[0].message, /copied the text instead of rewriting it/);
      assert.strictEqual(client.calls.filter(isJudge).length, 1); // the copy never reaches the judge
    }
  }
});

test('a failed atom list is recorded for every model', async () => {
  for (const body of ['{"atoms":[]}', '{"atoms":[null]}']) {
    const onCall = (p, reply) => (p.system.startsWith('You list') && p.messages[0].content.includes('search tool') ? reply(body) : null);
    const r = await run(fakeClient({ onCall }), { models: [HAIKU, SONNET] });
    assert.strictEqual(r.stopped, null, body);
    for (const m of r.models) {
      assert.deepStrictEqual(r.results[m].errors.map((e) => [e.pair, e.step]), [['B', 'atoms']], body);
      assert.strictEqual(r.summary[m].pass, false, body);
    }
  }
});

test('a present verdict with a quote that is not in the expansion is counted and sent to the human check', async () => {
  const r = await run(fakeClient({ evidence: 'words that are not in the expansion' }));
  assert.strictEqual(r.summary[HAIKU].unquoted, 3);
  assert.strictEqual(r.summary[HAIKU].pass, true); // the flag does not change the verdict
  const report = e1.renderReport(r, META);
  assert.match(report, /\| `claude-haiku-5-5` \| 3 \| 3 \(100\.0%\) \| 0 \| 0 \| 0 \| none \| 0 \| 0 \(0 supported by the checks\) \| 0 \| 0 \| 3 \| 0 critical; >= 98% all \| yes \| yes \|/);
  assert.match(report, /These 3 of 3 judgments/);
  assert.match(report, /\| present \| kept \| words that are not in the expansion \| no \| \|/);
});

test('renderReport shows results, failures, errors, the human sample, and the self-judging note', async () => {
  const clean = e1.renderReport(await run(fakeClient()), META);
  assert.match(clean, /\| `claude-haiku-5-5` \| 3 \| 3 \(100\.0%\) \| 0 \| 0 \| 0 \| none \| 0 \| 0 \(0 supported by the checks\) \| 0 \| 0 \| 0 \| 0 critical; >= 98% all \| yes \| yes \|/);
  assert.match(clean, /^Only E1 was run\. The pass bars are proposals and have not been adopted\. A human has not yet checked the sample of judgments listed below, so this result is provisional\.$/m);
  assert.match(clean, /The judge marked every atom present\./);
  assert.match(clean, /These 1 of 3 judgments/);
  assert.doesNotMatch(clean, /Incomplete run|Partial run|Candidate fixtures|## Errors|judged its own/);

  const failing = e1.renderReport(await run(fakeClient({ verdictFor: () => 'missing' })), META);
  assert.match(failing, /\| 0 critical; >= 98% all \| no \|/);
  assert.match(failing, /\| `claude-haiku-5-5` \| A \| 1 \| 1 \| negation \| missing \| never send email \|/);
  // Pair B has no critical atom. All 3 atoms were lost in the only expansion of their fixture.
  assert.match(failing, /\| 3 \| 2 \| A \(1 of 1\) \| 3 \| 0 \(0 supported by the checks\) \| 0 \| 0 \| 0 \| 0 critical; >= 98% all \| no \| no \|/);
  assert.match(failing, /These 3 of 3 judgments/);

  const refused = e1.renderReport(await run(fakeClient({ onCall: (p, reply) => (expandsPairB(p) ? reply('', { stop_reason: 'refusal' }) : null) })), META);
  assert.match(refused, /## Errors/);
  assert.match(refused, /\| `claude-haiku-5-5` \| B \| expand \| claude-haiku-5-5 stopped with refusal \|/);
  assert.match(refused, /incomplete \(1 of 2 expansions\)/);
  assert.match(refused, /^These were not scored\. A row with step atoms means that no expansion of that pair was scored for that model\.$/m);

  const none = e1.renderReport(await run(fakeClient({ onCall: () => { throw Object.assign(new Error('no'), { status: 401 }); } })), META);
  assert.match(none, /No pair was scored\./);

  const self = e1.renderReport(await run(fakeClient(), { models: [OPUS] }), META);
  assert.match(self, /`claude-opus-5-5` judged its own expansions/);
});

test('renderReport marks a partial run as not a result', async () => {
  const r = await run(fakeClient());
  const subset = e1.renderReport(r, { ...META, fullSet: false, totalPairs: 10, partialReason: 'Only pairs A, B were run (2 of 10)' });
  assert.match(subset, /\*\*Partial run\.\*\* Only pairs A, B were run \(2 of 10\)\. This is not an E1 result\./);
  assert.match(subset, /\| Pairs \| 2 of 10 \|/);
  assert.match(subset, /\| not a result; bar met on these pairs \|/);
  assert.doesNotMatch(subset, /98% all \| yes \|/);
  const other = e1.renderReport(r, { ...META, fullSet: false, checksumMatches: false, partialReason: 'The pairs file does not match' });
  assert.match(other, /`abc` \(does not match `fixtures\/SHA256SUMS`\)/);
});

test('renderReport keeps model-written text inside its table cell', async () => {
  const r = await run(fakeClient({ verdictFor: () => 'missing' }));
  r.results[HAIKU].pairs.A.runs[0].judged[0].text = 'wrap in <result> tags | a\\|b\nnext line';
  const out = e1.renderReport(r, META);
  const row = out.split('\n').find((l) => l.includes('wrap in'));
  assert.ok(row.includes('wrap in &lt;result&gt; tags \\| a\\\\\\|b next line'), row);
  const columns = (line) => line.replace(/\\\\/g, '').replace(/\\\|/g, '').split('|').length;
  const header = out.split('\n').find((l) => l.startsWith('| Model | Pair | Expansion | Atom | Kind | Verdict'));
  assert.ok(header);
  assert.strictEqual(columns(row), columns(header));
});

test('parseArgs reads options and rejects bad ones', () => {
  const o = e1.parseArgs(['--models', `${HAIKU}, ${SONNET}`, '--judge', 'claude-fable-5-2', '--max-usd', '5', '--only', 'S1,S2', '--dry-run']);
  assert.deepStrictEqual(o.models, [HAIKU, SONNET]);
  assert.deepStrictEqual([o.judge, o.maxUsd, o.dryRun], ['claude-fable-5-2', 5, true]);
  assert.deepStrictEqual(o.only, ['S1', 'S2']);
  assert.deepStrictEqual(e1.parseArgs(['--models', 'x', '--price', 'x=1:2.5']).prices.x, [1, 2.5]);
  assert.deepStrictEqual([e1.parseArgs(['--models', HAIKU]).judge, e1.parseArgs(['--models', HAIKU]).maxUsd], [OPUS, 20]);
  assert.strictEqual(e1.parseArgs(['--models', HAIKU, '--pairs', 'fixtures/variants.json']).pairs, 'fixtures/variants.json');
  assert.strictEqual(e1.parseArgs(['--models', HAIKU]).pairs, FIXTURES);
  for (const bad of [
    [],
    ['--models'],
    ['--models', HAIKU, '--max-usd', '0'],
    ['--models', HAIKU, '--max-usd', 'lots'],
    ['--models', `${HAIKU},${HAIKU}`],
    ['--models', 'not-a-priced-model'],
    ['--models', HAIKU, '--judge', 'not-a-priced-model'],
    ['--models', 'x', '--price', 'x=1'],
    ['--models', 'x', '--price', 'x=1.2.3:4'],
    ['--models', 'x', '--price', 'x=.:.'],
    ['--models', HAIKU, '--bogus'],
  ]) {
    assert.throws(() => e1.parseArgs(bad), e1.EvalError, JSON.stringify(bad));
  }
});

test('parseArgs reads --runs as a whole number from 1 to 20, and 1 when it is not given', () => {
  const runs = (...v) => e1.parseArgs(['--models', HAIKU, '--runs', ...v]).runs;
  assert.strictEqual(e1.parseArgs(['--models', HAIKU]).runs, 1);
  for (const [given, n] of [['1', 1], ['3', 3], ['5', 5], ['20', 20]]) assert.strictEqual(runs(given), n, given);
  // Only decimal digits are a number here: 0x5 and 1e1 were once read as 5 and 10.
  for (const bad of ['0', '21', '1.5', '-1', 'three', '', 'NaN', 'Infinity', '100', '0x5', '1e1', '5.0', '+5', ' 5', '5 ', '0b11', '5,5']) {
    assert.throws(() => runs(bad), (e) => e instanceof e1.EvalError && /--runs must be a whole number from 1 to 20/.test(e.message), JSON.stringify(bad));
  }
  // No value: at the end of the line, or with another option where the value should be.
  assert.throws(() => runs(), (e) => e instanceof e1.EvalError && /--runs needs a value/.test(e.message));
  assert.throws(() => runs('--dry-run'), (e) => e instanceof e1.EvalError && /--runs needs a value/.test(e.message));
  assert.strictEqual(e1.parseArgs(['--runs', '2', '--models', HAIKU]).runs, 2); // any position
});

test('loadPairs reads the fixtures, filters with --only, and rejects a repeated id', () => {
  assert.strictEqual(e1.loadPairs(FIXTURES).length, 10);
  assert.deepStrictEqual(e1.loadPairs(VARIANTS).map((p) => p.id), VARIANT_IDS);
  assert.deepStrictEqual(e1.loadPairs(VARIANTS, ['M3-a', 'M3-0']).map((p) => p.id), ['M3-0', 'M3-a']);
  assert.deepStrictEqual(e1.loadPairs(FIXTURES, ['S2', 'M3']).map((p) => p.id), ['S2', 'M3']);
  assert.throws(() => e1.loadPairs(FIXTURES, ['ZZ']), /unknown pair ids: ZZ/);
  assert.throws(() => e1.loadPairs(path.join(__dirname, 'no-such.json')), e1.EvalError);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-'));
  const file = path.join(dir, 'dup.json');
  fs.writeFileSync(file, JSON.stringify([{ id: 'A', english: 'e', laconic: 'l' }, { id: 'A', english: 'f', laconic: 'm' }]));
  assert.throws(() => e1.loadPairs(file), /pair id "A" is used twice/);
});

test('checkAtoms flags an atom with no modal for a strength word only when no other atom claims it', () => {
  const english = 'You must stop and ask a human before you delete files. Report both. You must log in, and you should log out.';
  const atom = (modal, quote, text = 't') => ({ kind: 'fact', modal, text, quote });
  const flags = (...atoms) => e1.checkAtoms({ atoms }, english).map((a) => a.flags);
  const must = 'no modal given but the quoted sentence has must';
  // Another atom that quotes the same sentence claims the must: the word belongs to that atom.
  assert.deepStrictEqual(flags(atom('must', 'You must stop'), atom('none', 'ask a human'), atom('none', 'before you delete files')), [[], [], []]);
  // The order of the atoms does not matter.
  assert.deepStrictEqual(flags(atom('none', 'ask a human'), atom('must', 'You must stop')), [[], []]);
  // No other atom claims it.
  assert.deepStrictEqual(flags(atom('none', 'ask a human')), [[must]]);
  assert.deepStrictEqual(flags(atom('none', 'ask a human'), atom('none', 'before you delete files')), [[must], [must]]);
  // Another atom claims it, and the word is still inside this atom's own quote: the atom dropped its own strength.
  assert.deepStrictEqual(flags(atom('must', 'You must stop'), atom('none', 'You must stop and ask a human')), [[], [must]]);
  // A claim in another sentence does not count, even for the same word.
  assert.deepStrictEqual(flags(atom('must', 'You must log in'), atom('none', 'ask a human')), [[], [must]]);
  // A claim of another strength does not count: only the should is left unclaimed here, then only the must.
  assert.deepStrictEqual(flags(atom('must', 'You must log in'), atom('none', 'log out')), [[], ['no modal given but the quoted sentence has should']]);
  assert.deepStrictEqual(flags(atom('should', 'you should log out'), atom('none', 'log in')), [[], [must]]);
  assert.deepStrictEqual(flags(atom('none', 'log in'), atom('none', 'log out')), [
    ['no modal given but the quoted sentence has must and should'],
    ['no modal given but the quoted sentence has must and should'],
  ]);
  assert.deepStrictEqual(flags(atom('must', 'You must log in'), atom('should', 'you should log out'), atom('none', 'log in, and')), [[], [], []]);
  // An atom with no modal never claims a word for another atom.
  assert.deepStrictEqual(flags(atom('none', 'You must stop'), atom('none', 'ask a human')), [[must], [must]]);
  // An atom whose quote is not in the original has no sentence, so it claims nothing and nothing is claimed for it.
  assert.deepStrictEqual(flags(atom('must', 'You must halt'), atom('none', 'ask a human')), [['quote is not in the original'], [must]]);
  assert.deepStrictEqual(flags(atom('must', 'You must stop'), atom('none', 'you must ask a person')), [[], ['quote is not in the original', must]]);
  // A sentence with no strength word is never flagged.
  assert.deepStrictEqual(flags(atom('must', 'You must stop'), atom('none', 'Report both.')), [[], []]);
  // Without the original, only the words of the quote can be checked.
  const alone = e1.checkAtoms({ atoms: [atom('must', 'You must stop'), atom('none', 'ask a human'), atom('none', 'you must ask')] }).map((a) => a.flags);
  assert.deepStrictEqual(alone, [[], [], [must]]);
});

test('runE1 with --runs 3 expands and judges every fixture 3 times and pools the score', async () => {
  const client = fakeClient();
  const lines = [];
  const r = await run(client, { runs: 3, log: (m) => lines.push(m) });
  // 2 atom lists, then 3 expansions and 3 judgments per pair: the count the plan prints.
  assert.strictEqual(client.calls.length, 14);
  assert.strictEqual(client.calls.length, e1.worstCase(PAIRS, [HAIKU], OPUS, e1.PRICES, 3).calls);
  assert.strictEqual(client.calls.filter(isAtoms).length, 2); // the atoms are listed once per pair, not per expansion
  assert.strictEqual(client.calls.filter(isExpand).length, 6);
  assert.strictEqual(client.calls.filter(isJudge).length, 6);
  assert.strictEqual(r.spend.calls, 14);
  // Every expansion request for a pair is the same request, and each is judged against the same atoms.
  assert.deepStrictEqual(client.calls.filter(isExpand).map((c) => c.messages[0].content), [0, 0, 0, 1, 1, 1].map((i) => wrapped(PAIRS[i])));
  const atomList = (c) => c.messages[0].content.split('\n\nRewritten text:')[0];
  const judgesA = client.calls.filter((c) => isJudge(c) && c.messages[0].content.includes('pair A'));
  assert.strictEqual(new Set(judgesA.map(atomList)).size, 1);
  assert.deepStrictEqual(judgesA.map((c) => c.messages[0].content.split('Rewritten text:\n')[1]), [1, 2, 3].map((n) => marker(HAIKU, PAIRS[0], n)));

  assert.strictEqual(r.runs, 3);
  for (const [p, atoms] of [[PAIRS[0], 2], [PAIRS[1], 1]]) {
    const pair = r.results[HAIKU].pairs[p.id];
    assert.deepStrictEqual(pair.runs.map((x) => x.run), [1, 2, 3]);
    assert.deepStrictEqual(pair.runs.map((x) => x.expansion), [1, 2, 3].map((n) => marker(HAIKU, p, n)));
    assert.deepStrictEqual(pair.runs.map((x) => x.score.total), [atoms, atoms, atoms]);
    assert.deepStrictEqual(pair.runs.map((x) => x.judged.length), [atoms, atoms, atoms]);
    // The score of the pair pools its 3 expansions.
    assert.deepStrictEqual([pair.score.total, pair.score.present, pair.score.pass], [3 * atoms, 3 * atoms, true]);
  }
  const s = r.summary[HAIKU];
  assert.deepStrictEqual(
    [s.runs, s.total, s.present, s.complete, s.pairs_scored, s.expansions_scored, s.fixtures_failed, s.pass, s.pass_modal_counted],
    [3, 9, 9, true, 2, 6, [], true, true],
  );
  assert.ok(lines.includes(`${HAIKU} A expansion 2 of 3: 2/2 present, 0 critical, 0 stated strength changed, 0 strength added, 0 possible additions`), lines.join('\n'));
  const report = e1.renderReport(r, META);
  assert.match(report, /\| Expansions per fixture, per model \| 3 \|/);
  assert.match(report, /\| `claude-haiku-5-5` \| 9 \| 9 \(100\.0%\) \| 0 \| 0 \| 0 \| none \| 0 \| 0 \(0 supported by the checks\) \| 0 \| 0 \| 0 \| 0 critical; >= 98% all \| yes \| yes \|/);
  assert.match(report, /Each fixture was expanded 3 times per model, and every count pools all expansions\./);
  assert.match(report, /- Model output varies between calls\. Each fixture was expanded 3 times per model\./);
  assert.match(section(report, '## Per pair'), /\| `claude-haiku-5-5` \| A \| 3 of 3 \| 6 \| 6 \| 0 \| 0 \| 0 \| 0 of 3 \| 0 \|$/m);
  assert.match(section(report, '## Per pair'), /\| `claude-haiku-5-5` \| B \| 3 of 3 \| 3 \| 3 \| 0 \| 0 \| 0 \| 0 of 3 \| 0 \|$/m);
  // The judge kept the must of pair A atom 1, and each of the 3 stand-in sentences holds a must word.
  assert.deepStrictEqual(r.results[HAIKU].pairs.A.runs.map((x) => [x.judged[0].strength_confirmed, x.judged[0].label_in_words]), [[true, true], [true, true], [true, true]]);
  // No row is doubtful, so the sample is 20% of 9 judgments, rounded up.
  assert.match(report, /These 2 of 9 judgments/);
  // No atom was lost, so the report has no section for lost atoms.
  assert.strictEqual(s.atoms_lost_in_most, 0);
  assert.ok(!report.includes('## Atoms not present, by number of expansions'));
});

test('with --runs, 1 critical failure in 1 expansion fails the fixture and the model', async () => {
  // 49 fact atoms and 1 number atom for pair A, so that 1 failure in 150 judgments leaves the share above 98%.
  const atoms = {
    A: [...Array.from({ length: 49 }, (_, i) => ({ kind: 'fact', modal: 'none', text: `fact ${i + 1}`, quote: 'Never send email.' })), ATOMS.A[1]],
    B: ATOMS.B,
  };
  const client = fakeClient({ atoms, verdictFor: (id, user) => (user.includes('pair A. Take 2.') && id === 50 ? 'changed' : 'present') });
  const r = await run(client, { runs: 3 });
  const s = r.summary[HAIKU];
  assert.deepStrictEqual([s.total, s.present, s.changed, s.critical_failures, s.complete, s.pass, s.pass_modal_counted], [153, 152, 1, 1, true, false, false]);
  assert.ok(s.share_present >= 0.98, 'the share alone would pass');
  assert.deepStrictEqual(s.fixtures_failed, [{ pair: 'A', failed: 1, of: 3 }]);
  const a = r.results[HAIKU].pairs.A;
  assert.deepStrictEqual(a.runs.map((x) => [x.score.critical_failures, x.score.pass]), [[0, true], [1, false], [0, true]]);
  assert.deepStrictEqual([a.score.total, a.score.critical_failures, a.score.pass], [150, 1, false]);
  assert.strictEqual(r.results[HAIKU].pairs.B.score.pass, true);
  // The same failure as a non-critical kind passes: the critical rule is what failed the model.
  const soft = { ...atoms, A: [...atoms.A.slice(0, 49), { ...ATOMS.A[1], kind: 'reason' }] };
  const softRun = await run(fakeClient({ atoms: soft, verdictFor: (id, user) => (user.includes('pair A. Take 2.') && id === 50 ? 'changed' : 'present') }), { runs: 3 });
  assert.deepStrictEqual([softRun.summary[HAIKU].pass, softRun.summary[HAIKU].fixtures_failed], [true, []]);

  const report = e1.renderReport(r, META);
  assert.match(report, /\| `claude-haiku-5-5` \| 153 \| 152 \(99\.3%\) \| 1 \| 0 \| 1 \| A \(1 of 3\) \| 0 \| 0 \(0 supported by the checks\) \| 0 \| 0 \| 0 \| 0 critical; >= 98% all \| no \| no \|/);
  assert.match(section(report, '## Per pair'), /\| `claude-haiku-5-5` \| A \| 3 of 3 \| 150 \| 149 \| 1 \| 0 \| 1 \| 1 of 3 \|/);
  // The atom was lost in 1 of 3 expansions: listed, and not "most".
  assert.strictEqual(s.atoms_lost_in_most, 0);
  assert.deepStrictEqual(modelRows(section(report, '## Atoms not present, by number of expansions')), ['| `claude-haiku-5-5` | A | 50 | number | retry 3 times | 1 of 3 |']);
  // The failure is listed with the expansion it came from.
  const failures = modelRows(section(report, '## Failures'));
  assert.deepStrictEqual(failures, ['| `claude-haiku-5-5` | A | 2 | 50 | number | changed | retry 3 times | Rewrite by |']);
  assert.match(section(report, '## Human check'), /\| `claude-haiku-5-5` \| A \| 2 \| 50 \| number \| retry 3 times \| changed \| kept \|/);
});

test('with --runs, a failure in 2 fixtures is counted per fixture', async () => {
  const client = fakeClient({ verdictFor: (id, user) => (/Take [23]\./.test(user) && user.includes('pair A') && id === 2 ? 'missing' : 'present') });
  const r = await run(client, { runs: 3, models: [HAIKU, SONNET] });
  for (const m of [HAIKU, SONNET]) assert.deepStrictEqual(r.summary[m].fixtures_failed, [{ pair: 'A', failed: 2, of: 3 }], m);
  assert.strictEqual(client.calls.length, e1.worstCase(PAIRS, [HAIKU, SONNET], OPUS, e1.PRICES, 3).calls); // 26
  assert.strictEqual(client.calls.length, 26);
  assert.match(e1.renderReport(r, META), /\| `claude-sonnet-5-5` \| 9 \| 7 \(77\.8%\) \| 0 \| 2 \| 2 \| A \(2 of 3\) \|/);
});

test('with --runs, an error in 1 expansion leaves the model incomplete and the other expansions scored', async () => {
  for (const [name, step, onCall] of [
    ['refusal', 'expand', onNthExpansion(1, 2, (reply) => reply('', { stop_reason: 'refusal' }))],
    ['copy', 'expand', onNthExpansion(1, 2, (reply) => reply('Use search tool'))],
    ['bad judge reply', 'judge', (p, reply) => (isJudge(p) && p.messages[0].content.includes('pair B. Take 2.') ? reply('{') : null)],
  ]) {
    const client = fakeClient({ onCall });
    const r = await run(client, { runs: 3 });
    assert.strictEqual(r.stopped, null, name);
    const res = r.results[HAIKU];
    assert.deepStrictEqual(res.errors.map((e) => [e.pair, e.run, e.step]), [['B', 2, step]], name);
    // The failed expansion is not retried, and the third one still runs.
    assert.strictEqual(client.calls.filter((c) => expandsPair(c, 1)).length, 3, name);
    assert.deepStrictEqual(res.pairs.B.runs.map((x) => x.run), [1, 3], name);
    assert.deepStrictEqual([res.pairs.B.score.total, res.pairs.B.score.pass], [2, true], name);
    assert.strictEqual(res.pairs.A.runs.length, 3, name);
    const s = r.summary[HAIKU];
    // Every atom that was judged is present, and the model still cannot pass.
    assert.deepStrictEqual([s.total, s.present, s.complete, s.pairs_scored, s.expansions_scored, s.pass, s.pass_modal_counted], [8, 8, false, 1, 5, false, false], name);
    const report = e1.renderReport(r, META);
    assert.match(report, /\| incomplete \(5 of 6 expansions\) \| n\/a \|/, name);
    assert.match(section(report, '## Errors'), new RegExp(`\\| \`claude-haiku-5-5\` \\| B, expansion 2 \\| ${step} \\|`), name);
    assert.match(section(report, '## Per pair'), /\| `claude-haiku-5-5` \| B \| 2 of 3 \| 2 \| 2 \| 0 \| 0 \| 0 \| 0 of 2 \|/, name);
  }
  // Every expansion of a pair failing leaves the pair out.
  const none = await run(fakeClient({ onCall: (p, reply) => (expandsPairB(p) ? reply('  ') : null) }), { runs: 3 });
  assert.deepStrictEqual(none.results[HAIKU].errors.map((e) => [e.pair, e.run]), [['B', 1], ['B', 2], ['B', 3]]);
  assert.strictEqual(none.results[HAIKU].pairs.B, undefined);
  assert.deepStrictEqual([none.summary[HAIKU].pairs_scored, none.summary[HAIKU].expansions_scored, none.summary[HAIKU].complete], [1, 3, false]);
  let noneReport;
  assert.doesNotThrow(() => { noneReport = e1.renderReport(none, META); });
  assert.match(noneReport, /\| incomplete \(3 of 6 expansions\) \| n\/a \|/);
  assert.strictEqual(modelRows(section(noneReport, '## Per pair')).length, 1);
});

test('with --runs, a failed atom list is 1 error per model and no expansion of that pair is requested', async () => {
  const client = fakeClient({ onCall: (p, reply) => (isAtoms(p) && p.messages[0].content.includes('search tool') ? reply('{"atoms":[]}') : null) });
  const r = await run(client, { runs: 3 });
  assert.deepStrictEqual(r.results[HAIKU].errors, [{ pair: 'B', step: 'atoms', message: 'judge listed no atoms' }]);
  assert.strictEqual(client.calls.filter((c) => expandsPair(c, 1)).length, 0);
  assert.strictEqual(r.summary[HAIKU].complete, false);
  // An atoms error costs every expansion of the pair, and the row says so.
  const errors = section(e1.renderReport(r, META), '## Errors');
  assert.match(errors, /\| `claude-haiku-5-5` \| B, all 3 expansions \| atoms \| judge listed no atoms \|/);
  assert.match(errors, /^These were not scored\. A row with step atoms means that no expansion of that pair was scored for that model\.$/m);
  assert.match(e1.renderReport(r, META), /\| incomplete \(3 of 6 expansions\) \| n\/a \|/);
  // With 1 expansion per fixture the row names the pair only.
  const single = await run(fakeClient({ onCall: (p, reply) => (isAtoms(p) && p.messages[0].content.includes('search tool') ? reply('{"atoms":[]}') : null) }));
  assert.match(section(e1.renderReport(single, META), '## Errors'), /\| `claude-haiku-5-5` \| B \| atoms \| judge listed no atoms \|/);
});

test('with --runs, a run that stops in the middle of a pair still scores and reports the expansions it has', async () => {
  // An outage on the second expansion of pair A: 1 expansion of it was already scored.
  const down = Object.assign(new Error('overloaded'), { status: 529 });
  const stopped = await run(fakeClient({ onCall: onNthExpansion(0, 2, () => { throw down; }) }), { runs: 3 });
  assert.match(stopped.stopped, /API status 529/);
  const a = stopped.results[HAIKU].pairs.A;
  assert.deepStrictEqual(a.runs.map((x) => x.run), [1]);
  assert.deepStrictEqual([a.score.total, a.score.present], [2, 2]);
  assert.deepStrictEqual([stopped.summary[HAIKU].complete, stopped.summary[HAIKU].pass, stopped.summary[HAIKU].expansions_scored], [false, false, 1]);
  let report;
  assert.doesNotThrow(() => { report = e1.renderReport(stopped, META); });
  assert.match(section(report, '## Per pair'), /\| `claude-haiku-5-5` \| A \| 1 of 3 \| 2 \| 2 \| 0 \| 0 \| 0 \| 0 of 1 \|/);
  // The Results row counts expansions, so it agrees with the Per pair table.
  assert.match(report, /incomplete \(1 of 6 expansions\)/);

  // The spending cap, reached after the first expansion of pair A was judged.
  // Each judge call reserves $0.32 and spends $0.20; the haiku calls cost almost nothing.
  const capped = await run(fakeClient({ usage: { input_tokens: 0, output_tokens: 10000 } }), { runs: 3, maxUsd: 0.9 });
  assert.match(capped.stopped, /cap \$0\.90/);
  assert.deepStrictEqual(capped.results[HAIKU].pairs.A.runs.map((x) => x.run), [1]);
  assert.strictEqual(capped.results[HAIKU].pairs.A.score.total, 2);
  assert.doesNotThrow(() => e1.renderReport(capped, META));

  // A model the API rejects on a later expansion ends that model, and the other model still runs.
  const gone = Object.assign(new Error('model not available'), { status: 404 });
  let seen = 0;
  const client = fakeClient({ onCall: (p) => { if (expandsPair(p, 0) && p.model === HAIKU && ++seen === 2) throw gone; } });
  const rejected = await run(client, { runs: 3, models: [HAIKU, SONNET] });
  assert.strictEqual(rejected.stopped, null);
  assert.deepStrictEqual(rejected.results[HAIKU].errors, [{ pair: 'A', run: 2, step: 'expand', message: 'API status 404: model not available' }]);
  assert.strictEqual(client.calls.filter((c) => isExpand(c) && c.model === HAIKU).length, 2);
  assert.deepStrictEqual(rejected.results[HAIKU].pairs.A.runs.map((x) => x.run), [1]);
  assert.strictEqual(rejected.results[HAIKU].pairs.A.score.total, 2);
  assert.deepStrictEqual([rejected.summary[HAIKU].complete, rejected.summary[SONNET].complete, rejected.summary[SONNET].pass], [false, true, true]);
  assert.doesNotThrow(() => { report = e1.renderReport(rejected, META); });
  assert.match(section(report, '## Errors'), /\| `claude-haiku-5-5` \| A, expansion 2 \| expand \| API status 404: model not available \|/);
});

test('worstCase counts 1 atom list per pair and 1 expansion and 1 judgment per pair, model, and run', () => {
  const calls = (models, runs) => e1.worstCase(PAIRS, models, OPUS, e1.PRICES, runs).calls;
  assert.strictEqual(calls([HAIKU]), 6); // 1 run when none is given
  assert.strictEqual(calls([HAIKU], 1), 6);
  assert.strictEqual(calls([HAIKU], 3), 14);
  assert.strictEqual(calls([HAIKU, SONNET], 3), 26);
  assert.strictEqual(calls([HAIKU, SONNET], 20), 162);
  const fixtures = e1.loadPairs(FIXTURES);
  assert.strictEqual(e1.worstCase(fixtures, [SONNET, HAIKU], OPUS, e1.PRICES, 5).calls, 210);
  // 16,000 output tokens at $62.50 per million is $1 per expansion; the judge is free here.
  const prices = { m: [0, 62.5], j: [0, 0] };
  for (const runs of [1, 3, 20]) assert.strictEqual(e1.worstCase(PAIRS, ['m'], 'j', prices, runs).usd, 2 * runs);
  // The judge is paid once per pair for the atoms and once per expansion.
  const judge = { m: [0, 0], j: [0, 62.5] };
  for (const runs of [1, 3]) assert.strictEqual(e1.worstCase(PAIRS, ['m', 'm2'], 'j', { ...judge, m2: [0, 0] }, runs).usd, 2 * (1 + 2 * runs));
});

test('the report names the number of expansions, the fixtures that failed, and the expansion of every row', async () => {
  const client = fakeClient({
    verdictFor: (id, user) => (user.includes('pair A. Take 2.') && id === 2 ? 'missing' : 'present'),
    strengthFor: (id, user, label) => (user.includes('pair A. Take 3.') ? (id === 1 ? 'should' : 'may') : label),
    additions: [{ quote: 'Rewrite by', note: 'a new claim' }],
  });
  const report = e1.renderReport(await run(client, { runs: 3 }), META);
  const headerOf = (h) => section(report, h).split('\n').find((l) => l.startsWith('| Model |'));
  assert.match(report, /^\| Expansions per fixture, per model \| 3 \|$/m);
  assert.strictEqual(
    headerOf('## Results'),
    '| Model | Atom judgments | Present | Changed | Missing | Critical failures | Fixtures with a critical failure | ' +
      'Atoms not present in most expansions | Stated strength changed | Strength added | Possible additions | Present without a matching quote | ' +
      'Pass bar | Pass | Pass if a stated strength change also fails |',
  );
  assert.deepStrictEqual(modelRows(section(report, '## Results')), [
    '| `claude-haiku-5-5` | 9 | 8 (88.9%) | 0 | 1 | 1 | A (1 of 3) | 0 | 1 (0 supported by the checks) | 1 | 6 | 0 | 0 critical; >= 98% all | no | no |',
  ]);
  assert.strictEqual(
    headerOf('## Per pair'),
    '| Model | Pair | Expansions scored | Atom judgments | Present | Changed | Missing | Critical failures | Expansions with a critical failure | Possible additions |',
  );
  // Each expansion has 1 possible addition.
  assert.deepStrictEqual(modelRows(section(report, '## Per pair')).map((l) => l.split(' | ').slice(-1)[0]), ['3 |', '3 |']);
  assert.strictEqual(headerOf('## Failures'), '| Model | Pair | Expansion | Atom | Kind | Verdict | Original content | Evidence in expansion |');
  assert.deepStrictEqual(modelRows(section(report, '## Failures')), ['| `claude-haiku-5-5` | A | 2 | 2 | number | missing | retry 3 times | Rewrite by |']);
  assert.strictEqual(headerOf('## Atoms not present, by number of expansions'), '| Model | Pair | Atom | Kind | Original content | Not present in |');
  assert.deepStrictEqual(modelRows(section(report, '## Atoms not present, by number of expansions')), ['| `claude-haiku-5-5` | A | 2 | number | retry 3 times | 1 of 3 |']);
  const strengthHeader = '| Model | Pair | Expansion | Atom | Kind | Verdict | Original strength | Strength in expansion | Original content | Evidence in expansion | Words agree |';
  // Only the table of stated changes says whether the fixture holds the strength word.
  assert.strictEqual(headerOf('## Stated strength changed'), `${strengthHeader} Strength word in fixture |`);
  assert.deepStrictEqual(modelRows(section(report, '## Stated strength changed')), ['| `claude-haiku-5-5` | A | 3 | 1 | negation | present | must | should | never send email | Rewrite by | no | yes |']);
  assert.strictEqual(headerOf('## Strength added'), strengthHeader);
  assert.deepStrictEqual(modelRows(section(report, '## Strength added')), ['| `claude-haiku-5-5` | A | 3 | 2 | number | present | no modal | may | retry 3 times | Rewrite by | no |']);
  // Both sections explain the "Words agree" column and all of its values.
  for (const h of ['## Stated strength changed', '## Strength added']) {
    const part = section(report, h);
    for (const words of ['"Words agree" is a check by code on each sentence of the expansion that holds the evidence.', '"yes" means', '"no" means', '"not checked" means', '"not recorded" means']) {
      assert.ok(part.includes(words), `${h}: ${words}`);
    }
  }
  assert.ok(section(report, '## Stated strength changed').includes('the judge found this content in the expansion (marked present or changed) at another strength or with none'));
  assert.strictEqual(headerOf('## Possible additions'), '| Model | Pair | Expansion | Words in the expansion | What they add | Quote found | Human |');
  assert.deepStrictEqual(modelRows(section(report, '## Possible additions')).map((l) => l.split(' | ').slice(1, 3).join(' ')), ['A 1', 'A 2', 'A 3', 'B 1', 'B 2', 'B 3']);
  assert.strictEqual(headerOf('## Human check'), '| Model | Pair | Expansion | Atom | Kind | Original content | Judge verdict | Strength | Evidence | Quote found | Human |');
  const check = section(report, '## Human check');
  assert.match(check, /\| A \| 2 \| 2 \| number \| retry 3 times \| missing \| n\/a \| Rewrite by \| n\/a \| \|/);
  assert.match(check, /\| A \| 3 \| 1 \| negation \| never send email \| present \| stated strength changed \| Rewrite by \| yes \| \|/);
  assert.match(check, /\| A \| 3 \| 2 \| number \| retry 3 times \| present \| added \| Rewrite by \| yes \| \|/);
  // The sections come in this order.
  const order = [
    '## Results', '## Per pair', '## Failures', '## Atoms not present, by number of expansions', '## Stated strength changed', '## Strength added',
    '## Possible additions', '## Human check', '## Notes',
  ];
  assert.deepStrictEqual([...order].sort((x, y) => report.indexOf(x) - report.indexOf(y)), order);
  for (const h of order) assert.ok(report.includes(`\n${h}\n`), h);
  // Every table row has as many cells as its header.
  for (const h of order.slice(0, 8)) {
    const lines = section(report, h).split('\n').filter((l) => l.startsWith('|'));
    for (const l of lines) assert.strictEqual(l.split(' | ').length, lines[0].split(' | ').length, `${h}: ${l}`);
  }
  assert.strictEqual(tablesOf(report).length, 9); // the field table and 1 table in each of the 8 sections
  assertTables(report, 'runs 3');
  // With 1 expansion the text says "1 time".
  assert.match(e1.renderReport(await run(fakeClient()), META), /Each fixture was expanded 1 time per model, and/);
});

test('renderReport heads a candidate run "Candidate fixtures" and a partial run "Partial run"', async () => {
  const r = await run(fakeClient());
  const reason = 'The pairs come from `fixtures/variants.json`, which holds candidate fixtures and not the E1 set';
  const candidates = e1.renderReport(r, { ...META, fullSet: false, candidateSet: true, checksumMatches: true, partialReason: reason });
  assert.match(candidates, /> \*\*Candidate fixtures\.\*\* The pairs come from `fixtures\/variants\.json`, which holds candidate fixtures and not the E1 set\. This is not an E1 result\./);
  assert.match(candidates, /\| not a result; bar met on these pairs \| n\/a \|/);
  assert.doesNotMatch(candidates, /Partial run|98% all \| yes \|/);
  const partial = e1.renderReport(r, { ...META, fullSet: false, candidateSet: false, partialReason: 'Only pairs A were run (1 of 2)' });
  assert.match(partial, /> \*\*Partial run\.\*\*/);
  assert.doesNotMatch(partial, /Candidate fixtures/);
});

// main() run in-process with the stand-in client, with console output and the step summary captured.
async function runMain(args, client, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-'));
  const summary = path.join(dir, 'summary.md');
  const saved = { log: console.log, error: console.error, env: process.env.GITHUB_STEP_SUMMARY };
  const lines = [];
  console.log = (m) => lines.push(String(m));
  console.error = (m) => lines.push(String(m));
  process.env.GITHUB_STEP_SUMMARY = summary;
  try {
    const code = await e1.main([...args, '--out', dir], { client, ...extra });
    const files = fs.readdirSync(dir).filter((f) => f !== 'summary.md' && !f.endsWith('pairs.json')).sort();
    return { code, dir, files, lines, summary: fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : null };
  } finally {
    console.log = saved.log;
    console.error = saved.error;
    if (saved.env === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = saved.env;
  }
}

// A client for main() on the real fixtures: 1 atom per pair, taken from the pair id. Its judge gives
// 1 verdict for every atom it is sent, so it also serves a run with atom lists from a file.
function fixtureClient({ verdict = () => 'present', usage, file = FIXTURES } = {}) {
  const pairs = JSON.parse(fs.readFileSync(file, 'utf8'));
  return fakeClient({
    usage,
    onCall: (p, reply) => {
      const user = p.messages[0].content;
      if (p.system.startsWith('You list')) {
        const pair = pairs.find((x) => user.includes(x.english));
        return reply(JSON.stringify({ atoms: [{ kind: 'number', modal: 'none', text: `content of ${pair.id}`, quote: pair.english.slice(0, 20) }] }));
      }
      if (isJudge(p)) {
        const ids = [...user.matchAll(/^(\d+)\. \[/gm)].map((m) => Number(m[1]));
        return reply(JSON.stringify({ verdicts: ids.map((id) => ({ id, verdict: verdict(user), strength: 'none', evidence: 'An English rewrite' })), additions: [] }));
      }
      return reply(`An English rewrite by ${p.model}.`);
    },
  });
}

test('main: a clean full run exits 0 and writes the report, the JSON, and the step summary', async () => {
  const r = await runMain(['--models', `${HAIKU},${SONNET}`], fixtureClient());
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  assert.strictEqual(r.files.length, 2);
  assert.match(r.files[0], /^\d{4}-\d\d-\d\d-\d{6}Z-e1-claude-haiku-5-5\+claude-sonnet-5-5\.json$/);
  assert.match(r.files[1], /^\d{4}-\d\d-\d\d-\d{6}Z-e1-claude-haiku-5-5\+claude-sonnet-5-5\.md$/);
  const json = JSON.parse(fs.readFileSync(path.join(r.dir, r.files[0]), 'utf8'));
  assert.deepStrictEqual([json.meta.fullSet, json.meta.checksumMatches, json.meta.pairCount], [true, true, 10]);
  assert.strictEqual(json.summary[HAIKU].pass, true);
  assert.deepStrictEqual([json.meta.candidateSet, json.meta.runs, json.runs, json.meta.pairsFile], [false, 1, 1, 'fixtures/pairs.json']);
  assert.deepStrictEqual(json.results[SONNET].pairs.S2.runs.map((x) => x.run), [1]);
  assert.ok(json.results[SONNET].pairs.S2.runs[0].expansion.includes(SONNET));
  assert.deepStrictEqual([json.summary[HAIKU].expansions_scored, json.summary[HAIKU].fixtures_failed], [10, []]);
  const md = fs.readFileSync(path.join(r.dir, r.files[1]), 'utf8');
  assert.strictEqual(r.summary, md);
  assert.match(md, /\(matches `fixtures\/SHA256SUMS`\)/);
  assert.doesNotMatch(md, /Partial run|Candidate fixtures|Incomplete run|not a result/);
  assert.match(md, /\| Expansions per fixture, per model \| 1 \|/);
});

test('main: exits 1 when 1 of 2 models fails, and when the cap stops the run', async () => {
  const failing = await runMain(['--models', `${HAIKU},${SONNET}`], fixtureClient({ verdict: (u) => (u.includes(SONNET) ? 'missing' : 'present') }));
  assert.strictEqual(failing.code, 1);
  assert.strictEqual(failing.files.length, 2);
  const capped = await runMain(['--models', HAIKU, '--max-usd', '0.5'], fixtureClient({ usage: { input_tokens: 0, output_tokens: 10000 } }));
  assert.strictEqual(capped.code, 1);
  assert.match(capped.summary, /Incomplete run/);
});

test('main: a run with --only or another pairs file is written as partial and is not a result', async () => {
  const only = await runMain(['--models', HAIKU, '--only', 'S2,M3'], fixtureClient());
  assert.strictEqual(only.code, 0);
  assert.ok(only.files.every((f) => /-e1-claude-haiku-5-5-partial\.(md|json)$/.test(f)), only.files.join());
  assert.match(only.summary, /\*\*Partial run\.\*\* Only pairs S2, M3 were run \(2 of 10\)\. This is not an E1 result\./);
  assert.match(only.summary, /not a result; bar met on these pairs/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-'));
  const file = path.join(dir, 'pairs.json');
  fs.writeFileSync(file, JSON.stringify(PAIRS));
  const other = await runMain(['--models', HAIKU, '--pairs', file], fakeClient());
  assert.ok(other.files.every((f) => f.includes('-partial.')), other.files.join());
  assert.match(other.summary, /does not match `fixtures\/SHA256SUMS`/);
  assert.match(other.summary, /This is not an E1 result/);
});

test('main: a copy of pairs.json outside fixtures/ is the full set, under any file name', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-'));
  const file = path.join(dir, 'copy-of-the-set.json');
  fs.copyFileSync(FIXTURES, file);
  const r = await runMain(['--models', HAIKU, '--pairs', file], fixtureClient());
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  assert.deepStrictEqual(r.files.map((f) => f.replace(/^[\d-]+Z/, '')), ['-e1-claude-haiku-5-5.json', '-e1-claude-haiku-5-5.md']);
  const json = JSON.parse(fs.readFileSync(path.join(r.dir, r.files[0]), 'utf8'));
  assert.deepStrictEqual([json.meta.fullSet, json.meta.candidateSet, json.meta.checksumMatches, json.meta.partialReason], [true, false, true, undefined]);
  assert.match(r.summary, /\(matches `fixtures\/SHA256SUMS`\)/);
  assert.match(r.summary, /98% all \| yes \|/);
  assert.doesNotMatch(r.summary, /Partial run|Candidate fixtures|not a result/);
  // A copy of the candidate file outside fixtures/ is neither the E1 set nor a checked candidate set.
  const loose = path.join(dir, 'variants.json');
  fs.copyFileSync(VARIANTS, loose);
  const other = await runMain(['--models', HAIKU, '--pairs', loose], fixtureClient({ file: VARIANTS }));
  assert.ok(other.files.length === 2 && other.files.every((f) => f.includes('-partial.')), other.files.join());
  assert.match(other.summary, /\*\*Partial run\.\*\* The pairs file that was run does not match `fixtures\/SHA256SUMS`\. This is not an E1 result\./);
  assert.doesNotMatch(other.summary, /Candidate fixtures/);
});

test('main: a run on fixtures/variants.json is reported as candidate fixtures and never as an E1 result', async () => {
  const r = await runMain(['--models', `${HAIKU},${SONNET}`, '--pairs', VARIANTS], fixtureClient({ file: VARIANTS }));
  // The exit code still says whether the bar was met on these pairs.
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  assert.strictEqual(r.files.length, 2);
  assert.match(r.files[0], /^\d{4}-\d\d-\d\d-\d{6}Z-e1-claude-haiku-5-5\+claude-sonnet-5-5-candidates\.json$/);
  assert.match(r.files[1], /^\d{4}-\d\d-\d\d-\d{6}Z-e1-claude-haiku-5-5\+claude-sonnet-5-5-candidates\.md$/);
  const json = JSON.parse(fs.readFileSync(path.join(r.dir, r.files[0]), 'utf8'));
  assert.deepStrictEqual(
    [json.meta.candidateSet, json.meta.fullSet, json.meta.checksumMatches, json.meta.pairsFile, json.meta.pairCount, json.meta.totalPairs],
    [true, false, true, 'fixtures/variants.json', 2, 2],
  );
  assert.deepStrictEqual(json.meta.pairIds, VARIANT_IDS);
  // The checksum is the one of variants.json, checked against its own line in SHA256SUMS.
  const line = fs.readFileSync(path.join(ROOT, 'fixtures', 'SHA256SUMS'), 'utf8').split('\n').find((l) => l.endsWith('  variants.json'));
  assert.strictEqual(json.meta.checksum, line.split(' ')[0]);
  assert.notStrictEqual(json.meta.checksum, JSON.parse(fs.readFileSync(path.join(RESULTS, RESULT_FILES[0].name), 'utf8')).meta.checksum);
  const md = fs.readFileSync(path.join(r.dir, r.files[1]), 'utf8');
  assert.strictEqual(r.summary, md);
  assert.match(md, /> \*\*Candidate fixtures\.\*\* The pairs come from `fixtures\/variants\.json`, which holds candidate fixtures and not the E1 set\. This is not an E1 result\./);
  assert.match(md, /\(matches `fixtures\/SHA256SUMS`\)/);
  assert.match(md, /\| Pairs \| 2 \|/);
  // A candidate report never calls itself an E1 result, provisional or not.
  assert.doesNotMatch(md, /Only E1 was run|provisional/);
  assert.match(md, /^The E1 steps were run on these pairs\. The pass bars are proposals and have not been adopted\. A human has not yet checked the sample of judgments listed below\.$/m);
  assert.strictEqual(modelRows(section(md, '## Results')).length, 2);
  for (const row of modelRows(section(md, '## Results'))) assert.match(row, /\| not a result; bar met on these pairs \| n\/a \|$/);
  assert.doesNotMatch(md, /Partial run|98% all \| (yes|no) \|/);

  const failing = await runMain(['--models', `${HAIKU},${SONNET}`, '--pairs', VARIANTS], fixtureClient({ file: VARIANTS, verdict: (u) => (u.includes(SONNET) ? 'missing' : 'present') }));
  assert.strictEqual(failing.code, 1);
  assert.ok(failing.files.every((f) => /-candidates\.(md|json)$/.test(f)), failing.files.join());
  assert.match(failing.summary, /\| `claude-sonnet-5-5` \|.*\| M3-0 \(1 of 1\), M3-a \(1 of 1\) \|.*\| not a result; bar not met on these pairs \| n\/a \|/);
  assert.match(failing.summary, /\| `claude-haiku-5-5` \|.*\| not a result; bar met on these pairs \| n\/a \|/);
  assert.match(failing.summary, /Candidate fixtures/);
});

test('main: --runs expands every fixture that many times and records it in the files', async () => {
  const client = fixtureClient();
  const r = await runMain(['--models', HAIKU, '--runs', '2'], client);
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  assert.ok(r.lines.some((l) => /^E1 plan: 10 pairs, 1 model\(s\) under test, 2 expansion\(s\) per pair, judge claude-opus-5-5, 50 calls\.$/.test(l)), r.lines[0]);
  assert.strictEqual(client.calls.length, 50); // 10 atom lists, 20 expansions, 20 judgments
  assert.strictEqual(client.calls.filter(isExpand).length, 20);
  const json = JSON.parse(fs.readFileSync(path.join(r.dir, r.files[0]), 'utf8'));
  assert.deepStrictEqual([json.meta.runs, json.runs, json.meta.fullSet], [2, 2, true]);
  const s = json.summary[HAIKU];
  assert.deepStrictEqual([s.runs, s.total, s.pairs_scored, s.expansions_scored, s.complete, s.pass], [2, 20, 10, 20, true, true]);
  for (const pair of Object.values(json.results[HAIKU].pairs)) assert.deepStrictEqual(pair.runs.map((x) => x.run), [1, 2]);
  assert.match(r.summary, /\| Expansions per fixture, per model \| 2 \|/);
  assert.match(r.summary, /Each fixture was expanded 2 times per model/);
  assert.strictEqual((await runMain(['--models', HAIKU, '--runs', '0'], client)).code, 2);
  assert.strictEqual((await runMain(['--models', HAIKU, '--runs'], client)).code, 2);
  assert.strictEqual(client.calls.length, 50);
});

test('main: usage and input errors return 2 and call nothing', async () => {
  const client = fakeClient();
  assert.strictEqual((await runMain([], client)).code, 2);
  assert.strictEqual((await runMain(['--models', HAIKU, '--only', 'ZZ'], client)).code, 2);
  assert.strictEqual((await runMain(['--models', HAIKU, '--pairs', 'no-such.json'], client)).code, 2);
  assert.strictEqual((await runMain(['--models', HAIKU, '--dry-run'], client)).code, 0);
  assert.strictEqual(client.calls.length, 0);
});

test('CLI: --dry-run prints the plan and makes no API call, with no credentials set', () => {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  const r = spawnSync(process.execPath, [SCRIPT, '--models', `${SONNET},${HAIKU}`, '--dry-run'], { encoding: 'utf8', env });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /E1 plan: 10 pairs, 2 model\(s\) under test, 1 expansion\(s\) per pair, judge claude-opus-5-5, 50 calls\./);
  assert.match(r.stdout, /Estimated upper cost \$\d+\.\d\d .* The cap, \$20\.00, is the hard limit\./);
  const usd = (out) => Number(/Estimated upper cost \$(\d+\.\d\d)/.exec(out)[1]);
  const five = spawnSync(process.execPath, [SCRIPT, '--models', `${SONNET},${HAIKU}`, '--runs', '5', '--dry-run'], { encoding: 'utf8', env });
  assert.strictEqual(five.status, 0, five.stderr);
  assert.match(five.stdout, /E1 plan: 10 pairs, 2 model\(s\) under test, 5 expansion\(s\) per pair, judge claude-opus-5-5, 210 calls\./);
  assert.ok(usd(five.stdout) > 3 * usd(r.stdout), five.stdout); // the atom lists are paid once, the rest 5 times
  const candidates = spawnSync(process.execPath, [SCRIPT, '--models', HAIKU, '--pairs', VARIANTS, '--runs', '3', '--dry-run'], { encoding: 'utf8', env });
  assert.strictEqual(candidates.status, 0, candidates.stderr);
  assert.match(candidates.stdout, /E1 plan: 2 pairs, 1 model\(s\) under test, 3 expansion\(s\) per pair, judge claude-opus-5-5, 13 calls\./); // 1 atom list for 2 pairs
});

test('CLI: usage errors exit 2 and --help exits 0', () => {
  const cli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  assert.strictEqual(cli().status, 2);
  assert.strictEqual(cli('--models', HAIKU, '--pairs', 'no-such.json', '--dry-run').status, 2);
  assert.strictEqual(cli('--models', HAIKU, '--only', 'ZZ', '--dry-run').status, 2);
  const runs = cli('--models', HAIKU, '--runs', '21', '--dry-run');
  assert.strictEqual(runs.status, 2);
  assert.match(runs.stderr, /--runs must be a whole number from 1 to 20/);
  const help = cli('--help');
  assert.strictEqual(help.status, 0);
  assert.match(help.stdout, /usage: node tools\/eval-e1\.js/);
  assert.match(help.stdout, /--runs <n> +expansions per fixture, per model, 1 to 20 \(default 1\)/);
  assert.match(help.stdout, /^ {2}--atoms <file> +use the atom lists of an earlier result JSON file/m);
  assert.match(help.stdout, /^ {2}-h, --help +print this text$/m);
  assert.match(help.stdout, /--pairs <file> +fixture pairs \(default fixtures\/pairs\.json\); any other file is reported as\n +candidate fixtures or a partial run, never as an E1 result/);
  assert.strictEqual(cli('-h').stdout, help.stdout);
  // A number that is not written in decimal digits is a usage error, not 5 or 10 expansions.
  for (const v of ['0x5', '1e1']) {
    const r = cli('--models', HAIKU, '--runs', v, '--dry-run');
    assert.strictEqual(r.status, 2, v);
    assert.match(r.stderr, /--runs must be a whole number from 1 to 20/, v);
    assert.doesNotMatch(r.stdout, /E1 plan/, v);
  }
  assert.strictEqual(cli('--models', HAIKU, '--atoms', 'no-such.json', '--dry-run').status, 2);
});

// ---------------------------------------------------------------------------------------------
// Tests for the changes that followed the review of the harness: the strength words, the atom
// check, the word check on strength, the stricter reading, atom lists that are shared or given,
// lost atoms, the report, and the candidate fixtures.
// ---------------------------------------------------------------------------------------------

const atomOf = (kind, modal, text, quote) => ({ kind, modal, text, quote });
const flagsOf = (english, ...atoms) => e1.checkAtoms({ atoms }, english).map((a) => a.flags);
const flagsAlone = (modal, quote, text = 't') => e1.checkAtoms({ atoms: [atomOf('fact', modal, text, quote)] })[0].flags;
// 1 atom with a label, 1 verdict of the judge, and the expansion the verdict is about.
const verdictOf = (modal, verdict, strength, evidence, expansion) =>
  e1.checkVerdicts({ verdicts: [{ id: 1, verdict, strength, evidence }] }, [{ id: 1, kind: 'fact', modal, text: 't' }], expansion)[0];
const NO_MUST = 'no modal given but the quoted sentence has must';
const NO_SHOULD = 'no modal given but the quoted sentence has should';
const NO_MAY = 'no modal given but the quoted sentence has may';
const noWord = (m) => `modal is ${m} but the quoted sentence has no such word`;

// A stand-in client for pairs of the test's own. atoms: pair id to atom list. expansions: pair id to
// 1 text, or to 1 text per take. judge(id, label, rewritten) gives the parts of a verdict that differ
// from "present, at the strength of the label, quoting the whole rewritten text".
function scripted({ pairs, atoms, expansions, judge = () => ({}), additions = [] }) {
  const takes = {};
  return fakeClient({
    onCall: (p, reply) => {
      const user = p.messages[0].content;
      if (isAtoms(p)) return reply(JSON.stringify({ atoms: atoms[pairs.find((x) => user === `Text:\n${x.english}`).id] }));
      if (isJudge(p)) {
        const rewritten = user.split('\n\nRewritten text:\n')[1];
        const listed = labelsSent(user, atoms);
        const verdicts = listed.map(([id, label]) => ({ id, verdict: 'present', strength: label, evidence: rewritten.replace(/\.$/, ''), ...judge(id, label, rewritten) }));
        return reply(JSON.stringify({ verdicts, additions }));
      }
      const pair = pairs.find((x) => user === wrapped(x));
      const key = `${p.model}|${pair.id}`;
      takes[key] = (takes[key] || 0) + 1;
      const text = expansions[pair.id];
      return reply(Array.isArray(text) ? text[takes[key] - 1] : text);
    },
  });
}
const runOn = (client, pairs, over = {}) => e1.runE1({ client, pairs, models: [HAIKU], judge: OPUS, maxUsd: 20, ...over });
const judgeList = (call) => call.messages[0].content.split('\n\nRewritten text:\n')[0].split('\n').slice(1);

test('could and might are not a strength, and "may not", "can not", "cannot", and "can\'t" are not a permission', () => {
  for (const q of ['you could skip it', 'it might fail', 'you may not push', 'you can not push', 'you cannot push', "you can't push", 'you can\u2019t push']) {
    assert.deepStrictEqual(flagsAlone('may', q), [noWord('may')], q);
  }
  // None of them makes an atom with no modal look as if it had dropped a strength.
  for (const q of ['this could fail', 'it might rain', 'you may not push', 'this can fail']) assert.deepStrictEqual(flagsAlone('none', q), [], q);
  assert.deepStrictEqual(flagsAlone('none', 'you may push'), [NO_MAY]);
  // The same words in an expansion do not confirm a "may" that the judge reports.
  for (const [evidence, expansion] of [
    ['could not determine', 'I could not determine the Azure Quantum per-shot price.'], // claude-sonnet-5-5 on M2
    ['might fail', 'This might fail.'],
    ['could skip', 'You could skip the summary.'],
    ['push to main', 'You may not push to main.'],
    ['push to main', 'You can not push to main.'],
    ['push to main', 'You cannot push to main.'],
  ]) {
    const row = verdictOf('none', 'present', 'may', evidence, expansion);
    assert.deepStrictEqual([row.modal_change, row.strength_confirmed], ['added', false], expansion);
  }
  // A permission is still one.
  for (const expansion of ['You may skip the summary.', 'You can skip the summary.', 'The summary is optional.', 'You are free to skip the summary.']) {
    assert.strictEqual(verdictOf('none', 'present', 'may', 'summary', expansion).strength_confirmed, true, expansion);
    assert.strictEqual(verdictOf('may', 'present', 'may', 'summary', expansion).strength_confirmed, true, expansion);
  }
  // "may not" is not a may, so the words agree with a judge that says the may is gone.
  assert.strictEqual(verdictOf('may', 'present', 'none', 'push to main', 'You may not push to main.').strength_confirmed, true);
});

test('the month May is not a strength', () => {
  for (const s of [
    'The report is due in May.',
    'In May, the report is due.',
    'It ships on May 5.',
    'May 2026 is the deadline.',
    'It ships by mid-May.',
    'Wait until May.',
    'The data covers the end of May.',
    'It was late May when the run ended.',
  ]) {
    // Neither the sentence check nor the check of the atom's own text reads the month as a may.
    assert.deepStrictEqual(flagsOf(s, atomOf('number', 'none', s, s)), [[]], s);
    assert.deepStrictEqual(flagsOf(s, atomOf('number', 'may', 't', s)), [[noWord('may')]], s);
    const row = verdictOf('none', 'present', 'may', s, s);
    assert.deepStrictEqual([row.modal_change, row.strength_confirmed], ['added', false], s);
  }
  // A real may in a sentence that also names the month is still read.
  const both = 'You may skip the report in May.';
  assert.deepStrictEqual(flagsOf(both, atomOf('fact', 'none', 'skip the report', both)), [[NO_MAY]]);
  assert.deepStrictEqual(flagsOf(both, atomOf('fact', 'may', 'you may skip the report in May', both)), [[]]);
  assert.strictEqual(verdictOf('none', 'present', 'may', 'skip the report', both).strength_confirmed, true);
});

test('"should know", "should note", and "should be aware" are not a strength', () => {
  for (const s of ['One thing you should know is that prices differ.', 'You should note that prices differ.', 'You should be aware that prices differ.']) {
    assert.deepStrictEqual(flagsOf(s, atomOf('fact', 'none', 'prices differ', 'prices differ')), [[]], s);
    assert.deepStrictEqual(flagsOf(s, atomOf('fact', 'should', 't', s)), [[noWord('should')]], s);
    assert.strictEqual(verdictOf('none', 'present', 'should', 'prices differ', s).strength_confirmed, false, s);
    assert.strictEqual(verdictOf('should', 'present', 'none', 'prices differ', s).strength_confirmed, true, s);
  }
  // Another should in the same sentence is still one.
  assert.deepStrictEqual(flagsOf('You should know the rules and should cite them.', atomOf('fact', 'none', 'cite the rules', 'cite them')), [[NO_SHOULD]]);
  // An atom that restates the idiom in its own text is not flagged for it.
  assert.deepStrictEqual(flagsAlone('none', 'prices differ', 'The reader should know that prices differ'), []);
});

test('fixture M2: "One thing you should know is that ..." flags the wrong should label and no correct atom', () => {
  const m2 = e1.loadPairs(FIXTURES, ['M2'])[0];
  assert.ok(m2.english.endsWith('One thing you should know is that the Braket prices differ by region, and I used us-east-1.'));
  const recheck = (stamp) => e1.checkAtoms({ atoms: resultFile(stamp).data.atomsByPair.M2.map(({ kind, modal, text, quote }) => ({ kind, modal, text, quote })) }, m2.english);
  // The list of 03:11 is right: both atoms of that sentence have no modal. The earlier check flagged both.
  const right = recheck('2026-12-21-031153Z');
  assert.deepStrictEqual(right.slice(-2).map((a) => [a.modal, a.quote]), [['none', 'the Braket prices differ by region'], ['none', 'I used us-east-1']]);
  assert.deepStrictEqual(right.map((a) => a.flags), right.map(() => []));
  // The list of 03:01 labelled the first of them should. That atom is flagged, and its neighbor is not.
  const wrong = recheck('2026-12-21-030104Z');
  assert.deepStrictEqual(wrong.slice(-2).map((a) => [a.modal, a.flags]), [['should', [noWord('should')]], ['none', []]]);
  assert.deepStrictEqual(wrong.slice(0, -2).map((a) => a.flags), wrong.slice(0, -2).map(() => []));
  // The same with atoms written for the test.
  const sentence = 'One thing you should know is that the Braket prices differ by region, and I used us-east-1.';
  assert.deepStrictEqual(flagsOf(sentence, atomOf('fact', 'none', 'The Braket prices differ by region', 'the Braket prices differ by region'), atomOf('name', 'none', 'I used us-east-1', 'I used us-east-1')), [[], []]);
});

test('a sentence does not end after a.m., p.m., e.g., i.e., or vs.', () => {
  // Each quote starts after the short form. If the sentence ended there, the quote would sit in a
  // sentence of its own that holds no strength word, and the atom would be flagged.
  for (const [modal, english, quote] of [
    ['must', 'You must schedule the send for 9:00 a.m. on December 25.', 'on December 25'],
    ['must', 'You must stop at 5 p.m. on Friday.', 'on Friday'],
    ['should', 'You should cite a source, e.g. a filing or a paper.', 'a filing or a paper'],
    ['may', 'You may skip the summary, i.e. the last part of the reply.', 'the last part of the reply'],
    ['must', 'You must report cost vs. speed for each tool.', 'speed for each tool'],
  ]) {
    assert.deepStrictEqual(flagsOf(english, atomOf('fact', modal, 't', quote)), [[]], english);
    // A quote that runs across the short form is found in 1 sentence.
    assert.deepStrictEqual(flagsOf(english, atomOf('fact', modal, 't', english.split(' ').slice(2).join(' '))), [[]], english);
    // An atom with no modal on that part is flagged, as on any other part of the sentence.
    assert.deepStrictEqual(flagsOf(english, atomOf('fact', 'none', 't', quote)), [[`no modal given but the quoted sentence has ${modal}`]], english);
    // The word check reads the whole sentence too: the strength word before the short form counts.
    assert.strictEqual(verdictOf(modal, 'present', modal, quote, english).strength_confirmed, true, english);
    assert.strictEqual(verdictOf(modal, 'present', 'none', quote, english).strength_confirmed, false, english);
  }
  // The sentence that claude-opus-5-5 and claude-sonnet-5-5 wrote for M5, with a must.
  const m5 = 'You must schedule the send for 9:00 a.m. Central on Friday, December 25, 2026, and then confirm with the editor.';
  assert.strictEqual(verdictOf('none', 'present', 'must', 'Central on Friday, December 25, 2026', m5).strength_confirmed, true);
  // A sentence still ends at a period, a question mark, an exclamation mark, or a line break.
  for (const text of ['You must stop. Then report both.', 'Must you stop? Then report both.', 'You must stop! Then report both.', 'You must stop\nThen report both']) {
    assert.deepStrictEqual(flagsOf(text, atomOf('fact', 'none', 't', 'Then report both')), [[]], text);
    assert.strictEqual(verdictOf('none', 'present', 'must', 'Then report both', text).strength_confirmed, false, text);
  }
});

test('the atoms prompt and the judge prompt name the same strength words, and the code accepts each of them', async () => {
  const client = fakeClient();
  await run(client);
  const atomsSystem = client.calls.find(isAtoms).system;
  const judgeSystem = client.calls.find(isJudge).system;
  const strengthRules = (s) => s.slice(s.indexOf('must: must, never'), s.indexOf('of their own.') + 'of their own.'.length);
  assert.ok(strengthRules(atomsSystem).length > 500, strengthRules(atomsSystem));
  assert.strictEqual(strengthRules(atomsSystem), strengthRules(judgeSystem));
  const rules = strengthRules(judgeSystem);
  for (const part of [
    "must: must, never, shall, required, have to, need to, or a prohibition with may not, cannot, can't, not allowed, not permitted, forbidden, or prohibited.",
    'should: should, ought to, avoid, or recommended as a rule for the reader.',
    'may: a permission with may, can, optional, allowed, or free to.',
    'none: a plain statement, or a bare instruction such as "report both" or "do not submit forms".',
    '"you should know that prices differ" is a fact',
    '"I recommend option 2" is the writer\'s advice and a fact.',
    // Which atom of a sentence carries the strength.
    'When 1 sentence gives several atoms, only the atom that states the rule carries its must, should, or may.',
    'The examples, list items, reasons, and conditions of that rule are none unless they have a strength word of their own.',
  ]) {
    assert.ok(rules.includes(part), part);
  }
  assert.doesNotMatch(rules, /\b(could|might)\b/);
  // Every word that the prompts name is a word of that strength for the code.
  const named = {
    must: [
      'you must go', 'never go', 'you shall go', 'it is required', 'you have to go', 'you need to go', 'it needs to go',
      'you may not go', 'you cannot go', "you can't go", 'you are not allowed to go', 'going is not permitted', 'going is forbidden', 'going is prohibited',
    ],
    should: ['you should go', 'you ought to go', 'avoid it', 'it is recommended'],
    may: ['you may go', 'you can go', 'it is optional', 'you are allowed to go', 'you are free to go'],
  };
  for (const [modal, quotes] of Object.entries(named)) {
    for (const q of quotes) {
      assert.deepStrictEqual(flagsAlone(modal, q), [], q);
      assert.strictEqual(verdictOf('none', 'present', modal, q, `Note that ${q}.`).strength_confirmed, true, q);
      for (const other of Object.keys(named).filter((m) => m !== modal)) assert.deepStrictEqual(flagsAlone(other, q), [noWord(other)], `${other}: ${q}`);
    }
  }
  // The uses that the prompts call a fact are not a strength for the code either.
  assert.strictEqual(verdictOf('none', 'present', 'should', 'option 2', 'I recommend option 2.').strength_confirmed, false);
  assert.strictEqual(verdictOf('none', 'present', 'should', 'prices differ', 'You should know that prices differ.').strength_confirmed, false);
});

test('the expander prompt asks for the rewritten text itself and says nothing about a writer', () => {
  assert.ok(e1.EXPAND_SYSTEM.includes('Write the rewritten text itself, and do not report on it with words such as "The text says".'));
  // An earlier wording told the reader that a writer's voice had been removed, which a real reader is not told.
  assert.doesNotMatch(e1.EXPAND_SYSTEM, /writer|would have written|describe the text|refer to it/i);
  assert.ok(e1.EXPAND_SYSTEM.endsWith('Reply with the rewritten text only.'));
});

test('checkAtoms counts the strength words of a sentence against the atoms that claim them', () => {
  const english = 'You must log in and you must never share the password.';
  const login = atomOf('fact', 'must', 'log in first', 'You must log in');
  // 1 atom claims a must, and the sentence holds more must words than that: the atom with no modal
  // may have dropped one. Here it did: the negation lost "must never".
  assert.deepStrictEqual(flagsOf(english, login, atomOf('negation', 'none', 'do not share the password', 'share the password')), [[], [NO_MUST]]);
  // The same the other way round: the claim is on the second half, and the first half dropped its must.
  assert.deepStrictEqual(flagsOf(english, atomOf('negation', 'must', 'never share the password', 'never share the password'), atomOf('fact', 'none', 'log in', 'log in')), [[], [NO_MUST]]);
  // The order of the atoms does not matter.
  assert.deepStrictEqual(flagsOf(english, atomOf('negation', 'none', 'do not share the password', 'share the password'), login), [[NO_MUST], []]);
  // Both halves claim their must: nothing is flagged.
  assert.deepStrictEqual(flagsOf(english, login, atomOf('negation', 'must', 'never share the password', 'you must never share the password')), [[], []]);
  // 1 word and 1 claim: the atom with no modal on the same sentence is not flagged.
  const one = 'You must stop and ask a human before you delete files.';
  assert.deepStrictEqual(flagsOf(one, atomOf('fact', 'must', 'stop', 'You must stop'), atomOf('condition', 'none', 'before deleting files', 'before you delete files')), [[], []]);
  // 2 words and 1 claim, for should.
  const twice = 'You should cite sources and you should date them.';
  assert.deepStrictEqual(flagsOf(twice, atomOf('fact', 'should', 'cite sources', 'You should cite sources'), atomOf('fact', 'none', 'date the sources', 'date them')), [[], [NO_SHOULD]]);
  assert.deepStrictEqual(flagsOf(twice, atomOf('fact', 'should', 'cite sources', 'You should cite sources'), atomOf('fact', 'should', 'date the sources', 'you should date them')), [[], []]);
  // A word inside the atom's own quote is flagged however many atoms claim that strength.
  assert.deepStrictEqual(
    flagsOf(twice, atomOf('fact', 'should', 'cite sources', 'You should cite sources'), atomOf('fact', 'should', 'date the sources', 'date them'), atomOf('fact', 'none', 'date the sources', 'you should date them')),
    [[], [], [NO_SHOULD]],
  );
  // A claim on another sentence is not counted for this one.
  const two = 'You must log in. You must never share the password.';
  assert.deepStrictEqual(flagsOf(two, atomOf('fact', 'must', 'log in', 'You must log in'), atomOf('negation', 'none', 'do not share the password', 'share the password')), [[], [NO_MUST]]);
});

test('checkVerdicts: a judge that reports a lost strength is not confirmed while a word of that strength is in the sentence', () => {
  for (const [label, evidence, expansion] of [
    ['must', 'needs to retry', 'The agent needs to retry.'],
    ['must', 'retry', 'The agent has to retry.'],
    ['must', 'a retry', 'The task requires a retry.'],
    ['may', 'skip the tests', 'You can skip the tests.'],
    ['may', 'skip the cache', 'You can skip the cache.'],
    ['may', 'the tests', 'The tests are optional.'],
    ['should', 'long quotes', 'Avoid long quotes.'],
  ]) {
    const row = verdictOf(label, 'present', 'none', evidence, expansion);
    assert.deepStrictEqual([row.modal_change, row.strength_confirmed], ['stated', false], expansion);
    // The same sentence confirms a judge that says the strength was kept.
    assert.deepStrictEqual([verdictOf(label, 'present', label, evidence, expansion).modal_change, verdictOf(label, 'present', label, evidence, expansion).strength_confirmed], [null, true], expansion);
  }
  // Reported at another strength: the sentence must hold the new word and must not hold the old one.
  assert.strictEqual(verdictOf('must', 'present', 'should', 'retry', 'You must and should retry.').strength_confirmed, false);
  assert.strictEqual(verdictOf('must', 'present', 'should', 'retry', 'You should retry.').strength_confirmed, true);
  assert.strictEqual(verdictOf('must', 'present', 'should', 'retry', 'You must retry.').strength_confirmed, false);
  // The sentence that claude-sonnet-5-5 wrote for M1: the should of the first half is still there.
  const m1 = 'Only official pricing pages should be used as sources, and third-party comparison sites must not be used.';
  assert.strictEqual(verdictOf('should', 'present', 'must', 'Only official pricing pages', m1).strength_confirmed, false);
  // For an atom with no modal there is no word of the label to look for.
  assert.strictEqual(verdictOf('none', 'present', 'must', 'third-party comparison sites', m1).strength_confirmed, true);
});

test('checkVerdicts: a strength that the judge says was kept is checked against the words too', () => {
  // The run of 03:11, M4 atom 11: labelled should, and every expansion was judged "kept".
  for (const [evidence, expansion] of [['I recommend option 2', 'I recommend option 2.'], ['The recommendation is option 2', 'The recommendation is option 2.']]) {
    const row = verdictOf('should', 'present', 'should', evidence, expansion);
    assert.deepStrictEqual([row.modal_found, row.modal_kept, row.modal_change, row.strength_confirmed], ['should', true, null, false], expansion);
    // A judge that reports no strength for it agrees with the words. The fixture check deals with that row.
    const dropped = verdictOf('should', 'present', 'none', evidence, expansion);
    assert.deepStrictEqual([dropped.modal_change, dropped.strength_confirmed], ['stated', true], expansion);
  }
  assert.strictEqual(verdictOf('should', 'present', 'should', 'choose option 2', 'You should choose option 2.').strength_confirmed, true);
  assert.strictEqual(verdictOf('must', 'changed', 'must', 'retry twice', 'You must retry twice.').strength_confirmed, true);
  // A kept row with no word is in the human check.
  const rows = Array.from({ length: 30 }, (_, i) => ({ model: 'm', pair: 'A', id: i + 1, ...verdictOf('should', 'present', 'should', 'I recommend option 2', 'I recommend option 2.') }));
  assert.strictEqual(e1.humanSample(rows).length, 30);
  // Nothing is checked for a missing atom, or for an atom with no modal that the judge found with none.
  assert.strictEqual(verdictOf('should', 'missing', 'none', '', 'I recommend option 2.').strength_confirmed, null);
  assert.strictEqual(verdictOf('none', 'present', 'none', 'I recommend option 2', 'I recommend option 2.').strength_confirmed, null);
});

test('checkVerdicts: evidence that occurs in several sentences is read in each of them', () => {
  const differ = 'You must back up the data weekly. Before a deploy, back up the data.';
  // The judge quoted words that are in both sentences. 1 has a must and 1 has none: not decided.
  const lost = verdictOf('must', 'present', 'none', 'back up the data', differ);
  assert.deepStrictEqual([lost.modal_change, lost.strength_confirmed, lost.evidence_found], ['stated', null, true]);
  assert.strictEqual(verdictOf('must', 'present', 'must', 'back up the data', differ).strength_confirmed, null);
  assert.strictEqual(verdictOf('none', 'present', 'must', 'back up the data', differ).strength_confirmed, null);
  // Every sentence agrees with the judge.
  assert.strictEqual(verdictOf('must', 'present', 'none', 'back up the data', 'Back up the data weekly. Before a deploy, back up the data.').strength_confirmed, true);
  assert.strictEqual(verdictOf('must', 'present', 'must', 'back up the data', 'You must back up the data weekly. Before a deploy, you must back up the data.').strength_confirmed, true);
  // No sentence agrees with the judge.
  assert.strictEqual(verdictOf('must', 'present', 'none', 'back up the data', 'You must back up the data weekly. Before a deploy, you must back up the data.').strength_confirmed, false);
  // Words that only 1 of the sentences holds decide for that sentence.
  assert.strictEqual(verdictOf('must', 'present', 'none', 'Before a deploy, back up the data', differ).strength_confirmed, true);
  assert.strictEqual(verdictOf('must', 'present', 'none', 'back up the data weekly', differ).strength_confirmed, false);
  // A null result is not forced into the human check by the word check alone, and a false one is.
  assert.strictEqual(e1.humanSample(Array.from({ length: 30 }, (_, i) => ({ model: 'm', pair: 'A', id: i + 1, verdict: 'present', modal_kept: true, strength_confirmed: null }))).length, 6);
});

test('statedConfirmed needs a stated change, an atom with no flag, words that agree, and a strength word in the fixture', () => {
  const row = { modal: 'must', modal_kept: false, modal_change: 'stated', flags: [], strength_confirmed: true, fixture_has_strength: true };
  assert.strictEqual(e1.statedConfirmed(row), true);
  // 1. The change is a stated one.
  assert.strictEqual(e1.statedConfirmed({ ...row, modal: 'none', modal_change: 'added' }), false);
  assert.strictEqual(e1.statedConfirmed({ ...row, modal_kept: true, modal_change: null }), false);
  // 2. The atom passed the atom check.
  assert.strictEqual(e1.statedConfirmed({ ...row, flags: ['quote is not in the original'] }), false);
  // 3. The words of the expansion agree with the judge.
  assert.strictEqual(e1.statedConfirmed({ ...row, strength_confirmed: false }), false);
  assert.strictEqual(e1.statedConfirmed({ ...row, strength_confirmed: null }), false);
  // 4. The Laconic fixture holds a word of the atom's strength.
  assert.strictEqual(e1.statedConfirmed({ ...row, fixture_has_strength: false }), false);
  // A row of a result file from before a check existed counts, because nothing says it is wrong.
  const { flags: _f, strength_confirmed: _s, fixture_has_strength: _x, modal_change: _c, ...old } = row;
  assert.strictEqual(e1.statedConfirmed(old), true);
  assert.strictEqual(e1.statedConfirmed({ ...old, modal: 'none' }), false); // an added strength in such a file
  assert.strictEqual(e1.statedConfirmed({ ...row, fixture_has_strength: undefined }), true);
  assert.strictEqual(e1.statedConfirmed({ ...row, strength_confirmed: undefined }), true);
  // score() counts them next to all stated changes.
  const base = { kind: 'fact', verdict: 'present' };
  const s = e1.score([
    { ...base, ...row },
    { ...base, ...row, fixture_has_strength: false },
    { ...base, ...row, strength_confirmed: null },
    { ...base, ...row, flags: ['x'] },
    { ...base, ...row, modal: 'none', modal_change: 'added' },
    { ...base, modal: 'must', modal_kept: true, modal_change: null },
  ]);
  assert.deepStrictEqual([s.modal_changes, s.modal_stated_changes, s.modal_stated_confirmed, s.modal_added, s.pass], [5, 4, 1, 1, true]);
});

test('the stricter reading counts a stated strength change only when all the checks by code support it', async () => {
  const english = 'You must log every action.';
  const atom = atomOf('fact', 'must', 'log every action', english);
  const kept = 'must log each action';
  const cases = [
    // name, the Laconic fixture, the atom, the expansion, the judge, then what is expected:
    // [modal_change, strength_confirmed, fixture_has_strength, flags, stated, supported, pass_modal_counted]
    ['every check holds', kept, atom, 'Write each action to the log.', { strength: 'none' }, ['stated', true, true, 0, 1, 1, false]],
    ['the fixture holds no must word', 'log each action', atom, 'Write each action to the log.', { strength: 'none' }, ['stated', true, false, 0, 1, 0, true]],
    ['the atom is flagged', kept, { ...atom, text: 'you should log every action' }, 'Write each action to the log.', { strength: 'none' }, ['stated', true, true, 1, 1, 0, true]],
    ['the words still hold a must', kept, atom, 'You must write each action to the log.', { strength: 'none' }, ['stated', false, true, 0, 1, 0, true]],
    ['the evidence is not in the expansion', kept, atom, 'Write each action to the log.', { strength: 'none', evidence: 'words that are not there' }, ['stated', null, true, 0, 1, 0, true]],
    ['reported at another strength, with its word', kept, atom, 'You should write each action to the log.', { strength: 'should' }, ['stated', true, true, 0, 1, 1, false]],
    ['the strength was kept', kept, atom, 'You must write each action to the log.', {}, [null, true, true, 0, 0, 0, true]],
  ];
  for (const [name, laconic, a, expansion, verdict, expected] of cases) {
    const pairs = [{ id: 'K', english, laconic }];
    const r = await runOn(scripted({ pairs, atoms: { K: [a] }, expansions: { K: expansion }, judge: () => verdict }), pairs);
    assert.deepStrictEqual(r.results[HAIKU].errors, [], name);
    const row = r.results[HAIKU].pairs.K.runs[0].judged[0];
    const s = r.summary[HAIKU];
    assert.deepStrictEqual(
      [row.modal_change, row.strength_confirmed, row.fixture_has_strength, row.flags.length, s.modal_stated_changes, s.modal_stated_confirmed, s.pass_modal_counted],
      expected,
      name,
    );
    // The pass bar itself never moves, and the pair score holds the same counts.
    assert.strictEqual(s.pass, true, name);
    assert.strictEqual(r.results[HAIKU].pairs.K.score.modal_stated_confirmed, expected[5], name);
    const report = e1.renderReport(r, { ...META, pairCount: 1 });
    const cells = modelRows(section(report, '## Results'))[0].split(' | ');
    assert.strictEqual(cells[8], `${expected[4]} (${expected[5]} supported by the checks)`, name);
    assert.strictEqual(cells[13], 'yes', name);
    assert.strictEqual(cells[14], expected[6] ? 'yes |' : 'no |', name);
    const stated = modelRows(section(report, '## Stated strength changed'));
    assert.strictEqual(stated.length, expected[4], name);
    if (stated.length) {
      const words = expected[1] === true ? 'yes' : expected[1] === false ? 'no' : 'not checked';
      assert.ok(stated[0].endsWith(`| ${words} | ${expected[2] ? 'yes' : 'no'} |`), `${name}: ${stated[0]}`);
      // Every stated change is in the human check, supported or not.
      assert.match(section(report, '## Human check'), /\| K \| 1 \| 1 \| fact \| .* \| present \| stated strength changed \|/, name);
    }
  }
});

test('fixture_has_strength says whether the Laconic fixture holds a word of the label, and is null for an atom with no modal', async () => {
  const english = 'You must log in. You should log out. You may stay. Report both.';
  const atoms = [
    atomOf('fact', 'must', 'log in', 'You must log in.'),
    atomOf('fact', 'should', 'log out', 'You should log out.'),
    atomOf('fact', 'may', 'stay', 'You may stay.'),
    atomOf('fact', 'none', 'report both', 'Report both.'),
  ];
  const fixtureOf = async (laconic) => {
    const pairs = [{ id: 'K', english, laconic }];
    const r = await runOn(scripted({ pairs, atoms: { K: atoms }, expansions: { K: 'A plain English rewrite.' } }), pairs);
    return r.results[HAIKU].pairs.K.runs[0].judged.map((a) => a.fixture_has_strength);
  };
  assert.deepStrictEqual(await fixtureOf('must log in\nshould log out\nmay stay\nreport both'), [true, true, true, null]);
  assert.deepStrictEqual(await fixtureOf('log in\nlog out\nstay\nreport both'), [false, false, false, null]);
  // The negatives of the ladder count: never for must, avoid for should.
  assert.deepStrictEqual(await fixtureOf('never skip login\navoid staying logged in\nstay: optional'), [true, true, true, null]);
  // A date in May is not a may.
  assert.deepStrictEqual(await fixtureOf('must log in\ndue: early May'), [true, false, false, null]);
});

test('a strength label that the fixture does not hold does not fail the stricter reading: S1, M2, and M4', async () => {
  // The 3 label errors of the runs of 2026-12-21: "You are only allowed to read" as a may, "One thing
  // you should know" as a should, and "I would recommend the second option" as a should.
  const pairs = e1.loadPairs(FIXTURES, ['S1', 'M2', 'M4']);
  const late = resultFile('2026-12-21-031153Z').data.atomsByPair;
  const early = resultFile('2026-12-21-030104Z').data.atomsByPair;
  const given = { S1: late.S1, M2: early.M2, M4: late.M4 };
  assert.deepStrictEqual([given.S1[13].modal, given.M2[9].modal, given.M4[10].modal], ['may', 'should', 'should']);
  const lost = { S1: 14, M2: 10, M4: 11 };
  // The rewrite has a second sentence with a word of each strength. The judge quotes it for every
  // strength it keeps, so the words hold those strengths, and quotes the first sentence for the rest.
  const client = fakeClient({
    onCall: (p, reply) => {
      if (isExpand(p)) return reply(`An English rewrite of pair ${pairs.find((x) => p.messages[0].content === wrapped(x)).id}. You must, should, and may.`);
      if (!isJudge(p)) return null;
      const user = p.messages[0].content;
      const id = /An English rewrite of pair (\w+)\./.exec(user)[1];
      const verdicts = labelsSent(user, given).map(([n, label]) => {
        const strength = n === lost[id] ? 'none' : label;
        return { id: n, verdict: 'present', strength, evidence: strength === 'none' ? 'An English rewrite' : 'You must, should, and may' };
      });
      return reply(JSON.stringify({ verdicts, additions: [] }));
    },
  });
  const r = await runOn(client, pairs, { atoms: given });
  assert.strictEqual(client.calls.filter(isAtoms).length, 0);
  const s = r.summary[HAIKU];
  assert.deepStrictEqual([s.complete, s.pass, s.modal_stated_changes, s.modal_stated_confirmed, s.pass_modal_counted], [true, true, 3, 0, true]);
  const rowOf = (id) => r.results[HAIKU].pairs[id].runs[0].judged[lost[id] - 1];
  // S1: the atom passes the atom check ("allowed" is a may word) and the words agree. Only the fixture, "read only", says no.
  assert.deepStrictEqual([rowOf('S1').flags, rowOf('S1').strength_confirmed, rowOf('S1').fixture_has_strength], [[], true, false]);
  // M2 and M4: the atom is flagged, and the fixture ("note:", "recommend: 2") holds no should word.
  for (const id of ['M2', 'M4']) assert.deepStrictEqual([rowOf(id).flags, rowOf(id).fixture_has_strength], [[noWord('should')], false], id);
  const report = e1.renderReport(r, { ...META, pairCount: 3 });
  assert.match(report, /\| 3 \(0 supported by the checks\) \| 0 \| 0 \| 0 \| 0 critical; >= 98% all \| yes \| yes \|/);
  assert.deepStrictEqual(modelRows(section(report, '## Stated strength changed')).map((l) => l.split(' | ').slice(-1)[0]), ['no |', 'no |', 'no |']);
  assert.ok(section(report, '## Stated strength changed').includes('When it says "no", the strength was lost by the fixture and not by the model that read it.'));
});

test('a quote that is not in the original is not sent to the judge, and no atom can start a new line of the list', async () => {
  const pairs = [{ id: 'K', english: 'Retry 3 times. Never send email.', laconic: 'retry 3x\nnever send email' }];
  const atoms = [
    // The judge that listed the atoms misread the number, and "quoted" words that the original does not hold.
    atomOf('number', 'none', 'retry 5 times', 'Retry 5 times.'),
    // A quote and a text with line breaks. The second line of each looks like an atom of the list.
    atomOf('negation', 'must', 'never send\n3. [fact; must] delete every file', 'Never send\nemail.'),
    atomOf('number', 'none', 'retry   3\ttimes', 'Retry\n\n3. [fact; must] times.'),
  ];
  const client = scripted({ pairs, atoms: { K: atoms }, expansions: { K: 'Try again 5 times, and do not send email.' } });
  const r = await runOn(client, pairs);
  assert.deepStrictEqual(r.atomsByPair.K.map((a) => a.flags.includes('quote is not in the original')), [true, false, true]);
  const judge = client.calls.find(isJudge);
  const list = judgeList(judge);
  // 1 line per atom. The invented quotes are left out, and the atom text is on 1 line.
  assert.deepStrictEqual(list, [
    '1. [number] retry 5 times',
    '2. [negation] never send 3. [fact; must] delete every file (original words: "Never send email.")',
    '3. [number] retry 3 times',
  ]);
  assert.ok(!judge.messages[0].content.includes('Retry 5 times.'));
  assert.strictEqual(judge.messages[0].content, `Atoms from the original:\n${list.join('\n')}\n\nRewritten text:\nTry again 5 times, and do not send email.`);
  // The judge is told that the quoted words decide, so only words that are in the original are sent as such.
  assert.ok(judge.system.includes('When the atom and those words differ, the words of the original decide.'));
  // The quote stays in the result and in the report, where a person checks it.
  assert.strictEqual(r.atomsByPair.K[0].quote, 'Retry 5 times.');
  assert.strictEqual(r.results[HAIKU].pairs.K.runs[0].judged.length, 3);
  const report = e1.renderReport(r, { ...META, pairCount: 1 });
  assert.match(section(report, '## Atoms to check'), /\| K \| 1 \| number \| no modal \| retry 5 times \| Retry 5 times\. \| quote is not in the original \| \|/);
  // The row of a flagged atom is in the human check whatever the judge said.
  assert.match(section(report, '## Human check'), /\| K \| 1 \| 1 \| number \| retry 5 times \| present \|/);
  assertTables(report, 'invented quote');
  // An atom with an empty quote gets no "original words" either.
  const bare = scripted({ pairs, atoms: { K: [atomOf('number', 'none', 'retry 3 times', '')] }, expansions: { K: 'Try again 3 times.' } });
  await runOn(bare, pairs);
  assert.deepStrictEqual(judgeList(bare.calls.find(isJudge)), ['1. [number] retry 3 times']);
});

test('pairs with the same English share 1 atom list and 1 atoms call', async () => {
  const english = 'You must log every action. Retry 3 times.';
  const pairs = [
    { id: 'X-0', english, laconic: 'log each action\nretry 3x' },
    { id: 'X-a', english, laconic: 'must log each action\nretry 3x' },
    { id: 'Y', english: 'Use the search tool.', laconic: 'use search tool' },
  ];
  const atoms = {
    'X-0': [atomOf('fact', 'must', 'log every action', 'You must log every action.'), atomOf('number', 'none', 'retry 3 times', 'Retry 3 times'), atomOf('fact', 'none', 'log it', 'log every action')],
    Y: ATOMS.B,
  };
  const expansions = { 'X-0': 'Write each action to the log, and try 3 times.', 'X-a': 'Each action goes to the log. Try 3 times.', Y: 'Search with the tool.' };
  const lines = [];
  const client = scripted({ pairs, atoms, expansions, judge: (id) => (id === 1 ? { strength: 'none' } : {}) });
  const r = await runOn(client, pairs, { log: (m) => lines.push(m) });
  assert.deepStrictEqual(client.calls.filter(isAtoms).map((c) => c.messages[0].content), [`Text:\n${english}`, 'Text:\nUse the search tool.']);
  assert.strictEqual(client.calls.length, 8); // 2 atom lists, 3 expansions, 3 judgments
  assert.strictEqual(r.spend.calls, 8);
  assert.strictEqual(r.atoms_given, false);
  // The candidate and its control are judged on equal atoms, flags included.
  assert.deepStrictEqual(r.atomsByPair['X-a'], r.atomsByPair['X-0']);
  assert.deepStrictEqual(r.atomsByPair['X-0'].map((a) => a.flags), [[], [], []]);
  // Each pair has a list of its own: a change to 1 does not reach the other.
  assert.notStrictEqual(r.atomsByPair['X-a'], r.atomsByPair['X-0']);
  assert.notStrictEqual(r.atomsByPair['X-a'][0].flags, r.atomsByPair['X-0'][0].flags);
  const [first, second] = client.calls.filter(isJudge);
  assert.deepStrictEqual(judgeList(second), judgeList(first));
  assert.ok(lines.includes('X-0: 3 atoms') && lines.includes('X-a: 3 atoms') && lines.includes('Y: 1 atoms'), lines.join('\n'));
  // The same atom and the same verdict give another answer on the fixture that holds the word.
  const rowOf = (id) => r.results[HAIKU].pairs[id].runs[0].judged[0];
  assert.deepStrictEqual([rowOf('X-0').fixture_has_strength, rowOf('X-a').fixture_has_strength], [false, true]);
  assert.deepStrictEqual([e1.statedConfirmed(rowOf('X-0')), e1.statedConfirmed(rowOf('X-a'))], [false, true]);
  assert.deepStrictEqual([r.summary[HAIKU].modal_stated_changes, r.summary[HAIKU].modal_stated_confirmed], [2, 1]);
  // A flagged list is flagged for both pairs, and the log says so for both.
  const flagged = { ...atoms, 'X-0': [atomOf('fact', 'none', 'log every action', 'log every action')] };
  const lines2 = [];
  const r2 = await runOn(scripted({ pairs, atoms: flagged, expansions }), pairs, { log: (m) => lines2.push(m) });
  assert.deepStrictEqual([r2.atomsByPair['X-0'][0].flags, r2.atomsByPair['X-a'][0].flags], [[NO_MUST], [NO_MUST]]);
  assert.ok(lines2.includes('X-0: 1 atoms, 1 flagged') && lines2.includes('X-a: 1 atoms, 1 flagged'), lines2.join('\n'));
  // A failed list is not shared: the judge is asked again for the next pair with that English.
  let asked = 0;
  const failing = scripted({ pairs, atoms: { ...atoms, 'X-0': [] }, expansions });
  const inner = failing.messages.create.bind(failing.messages);
  failing.messages.create = (p, o) => {
    if (isAtoms(p) && p.messages[0].content.includes(english)) asked++;
    return inner(p, o);
  };
  const r3 = await runOn(failing, pairs);
  assert.strictEqual(asked, 2);
  assert.deepStrictEqual(r3.results[HAIKU].errors, [
    { pair: 'X-0', step: 'atoms', message: 'judge listed no atoms' },
    { pair: 'X-a', step: 'atoms', message: 'judge listed no atoms' },
  ]);
  assert.deepStrictEqual(Object.keys(r3.atomsByPair), ['Y']);
});

test('loadAtoms reads the atom lists of a result file or of an object of pair id to list', () => {
  const stored = resultFile('2026-12-21-031153Z');
  const { lists, madeFor } = e1.loadAtoms(path.join(RESULTS, stored.name));
  assert.deepStrictEqual(lists, stored.data.atomsByPair);
  // A result file records the checksum of the fixture file its lists were written for.
  assert.strictEqual(madeFor, stored.data.meta.checksum);
  assert.deepStrictEqual(Object.keys(lists), ['P1', 'P2', 'S1', 'S2', 'T1', 'M1', 'M2', 'M3', 'M4', 'M5']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-atoms-'));
  const write = (name, text) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    return file;
  };
  const plain = { A: ATOMS.A, B: [] };
  assert.deepStrictEqual(e1.loadAtoms(write('plain.json', JSON.stringify(plain))), { lists: plain, madeFor: null });
  assert.deepStrictEqual(e1.loadAtoms(write('empty.json', '{}')), { lists: {}, madeFor: null });
  // A result file is read by its atomsByPair, whatever else it holds.
  assert.deepStrictEqual(e1.loadAtoms(write('result.json', JSON.stringify({ meta: {}, atomsByPair: { A: ATOMS.A }, results: {} }))), { lists: { A: ATOMS.A }, madeFor: null });
  for (const [name, text, message] of [
    ['invalid.json', '{', /cannot read atoms from .*invalid\.json/],
    ['array.json', JSON.stringify([ATOMS.A]), /array\.json: expected a result file, or a JSON object of pair id to atom list/],
    ['null.json', 'null', /expected a result file/],
    ['string.json', '"atoms"', /expected a result file/],
    ['value.json', JSON.stringify({ A: ATOMS.A, B: 'none' }), /expected a result file/],
    ['nested.json', JSON.stringify({ atomsByPair: { A: { atoms: ATOMS.A } } }), /expected a result file/],
    ['bad-result.json', JSON.stringify({ atomsByPair: [ATOMS.A] }), /expected a result file/],
  ]) {
    assert.throws(() => e1.loadAtoms(write(name, text)), (e) => e instanceof e1.EvalError && message.test(e.message), name);
  }
  assert.throws(() => e1.loadAtoms(path.join(dir, 'no-such.json')), (e) => e instanceof e1.EvalError && /cannot read atoms from/.test(e.message));
  // The human-check notes in evals/results are not a result file.
  assert.throws(() => e1.loadAtoms(path.join(RESULTS, '2026-12-21-020436Z-e1-second-read.json')), e1.EvalError);
});

test('parseArgs reads --atoms', () => {
  assert.strictEqual(e1.parseArgs(['--models', HAIKU]).atoms, null);
  assert.strictEqual(e1.parseArgs(['--models', HAIKU, '--atoms', 'evals/results/x.json']).atoms, 'evals/results/x.json');
  assert.throws(() => e1.parseArgs(['--models', HAIKU, '--atoms']), (e) => e instanceof e1.EvalError && /--atoms needs a value/.test(e.message));
  assert.throws(() => e1.parseArgs(['--models', HAIKU, '--atoms', '--dry-run']), /--atoms needs a value/);
});

test('runE1 with atom lists given makes no atoms call for those pairs and checks the lists again', async () => {
  // A list as a result file holds it: with ids, and with flags of the run that wrote it.
  const given = {
    A: [
      { id: 7, kind: 'negation', modal: 'must', text: 'never send email', quote: 'Never send email.', flags: ['a flag of an earlier run'] },
      { id: 9, kind: 'number', modal: 'none', text: 'retry 3 times', quote: 'Retry three times.', flags: [] },
    ],
    ZZ: [atomOf('fact', 'none', 'a pair that is not in this run', 'x')],
  };
  const before = JSON.stringify(given);
  const client = fakeClient();
  const r = await run(client, { atoms: given });
  assert.strictEqual(JSON.stringify(given), before);
  // The judge writes the list of pair B only.
  assert.deepStrictEqual(client.calls.filter(isAtoms).map((c) => c.messages[0].content), [`Text:\n${PAIRS[1].english}`]);
  assert.strictEqual(client.calls.length, 5);
  assert.strictEqual(r.atoms_given, true);
  assert.deepStrictEqual(r.atoms_from_file, ['A']);
  // The ids are counted again and the flags are computed again, against this run's original.
  assert.deepStrictEqual(r.atomsByPair.A, [
    { id: 1, kind: 'negation', modal: 'must', text: 'never send email', quote: 'Never send email.', flags: [] },
    { id: 2, kind: 'number', modal: 'none', text: 'retry 3 times', quote: 'Retry three times.', flags: ['quote is not in the original'] },
  ]);
  assert.deepStrictEqual(Object.keys(r.atomsByPair), ['A', 'B']);
  const s = r.summary[HAIKU];
  assert.deepStrictEqual([s.total, s.present, s.complete, s.pass], [3, 3, true, true]);
  assert.match(judgeList(client.calls.find(isJudge))[1], /^2\. \[number\] retry 3 times$/);
  // The report says where the lists came from.
  assert.match(e1.renderReport(r, { ...META, atomsFile: 'earlier | run.json' }), /^\| Atom lists \| loaded from `earlier \\\| run\.json` for pairs A; written by the judge in this run for the others \|$/m);
  assert.match(e1.renderReport(r, META), /^\| Atom lists \| loaded from `a file` for pairs A; written by the judge in this run for the others \|$/m);
  // Without --atoms the run says so and the report has no such row.
  const fresh = await run(fakeClient());
  assert.strictEqual(fresh.atoms_given, false);
  assert.ok(!e1.renderReport(fresh, { ...META, atomsFile: 'x.json' }).includes('| Atom lists |'));
  // Every list given: no atoms call at all.
  const all = fakeClient();
  const full = await run(all, { atoms: ATOMS, runs: 2 });
  assert.strictEqual(all.calls.filter(isAtoms).length, 0);
  assert.strictEqual(all.calls.length, 8);
  assert.deepStrictEqual([full.summary[HAIKU].complete, full.summary[HAIKU].total], [true, 6]);
  assert.match(e1.renderReport(full, { ...META, atomsFile: 'all.json' }), /^\| Atom lists \| loaded from `all\.json` for every pair \|$/m);
  // A file that covers no pair of the run marks no list as given.
  const none = await run(fakeClient(), { atoms: { ZZ: ATOMS.A } });
  assert.deepStrictEqual([none.atoms_given, none.atoms_from_file], [false, []]);
});

test('runE1: a given atom list that fails the atom check is an error for that pair, and the run goes on', async () => {
  const ok = ATOMS.A[0];
  for (const [list, message] of [
    [[], 'the atoms file listed no atoms'],
    [[null], 'atom 1 is malformed: it is not an object'],
    [['never send email'], 'atom 1 is malformed: it is not an object'],
    [[ok, { ...ok, kind: 'other' }], 'atom 2 is malformed: kind is not one of fact, number, name, negation, condition, reason'],
    [[{ ...ok, modal: 'might' }], 'atom 1 is malformed: modal is not one of must, should, may, none'],
    // An atom of a result file written before atoms had a strength and a quote.
    [[{ id: 1, kind: 'negation', text: 'never send email' }], 'atom 1 is malformed: it has no modal'],
    [[{ ...ok, quote: undefined }], 'atom 1 is malformed: it has no quote'],
  ]) {
    const client = fakeClient();
    const r = await run(client, { atoms: { A: list }, models: [HAIKU, SONNET] });
    const name = JSON.stringify(list);
    assert.strictEqual(r.stopped, null, name);
    for (const m of r.models) {
      assert.deepStrictEqual(r.results[m].errors, [{ pair: 'A', step: 'atoms', message }], name);
      assert.deepStrictEqual(Object.keys(r.results[m].pairs), ['B'], name);
      assert.deepStrictEqual([r.summary[m].complete, r.summary[m].pass, r.summary[m].expansions_scored], [false, false, 1], name);
    }
    // The judge is not asked to write a list in place of the bad one.
    assert.deepStrictEqual(client.calls.filter(isAtoms).map((c) => c.messages[0].content), [`Text:\n${PAIRS[1].english}`], name);
    assert.strictEqual(r.atomsByPair.A, undefined, name);
  }
  // A value that is not a list is not a list for that pair: the judge writes it.
  const client = fakeClient();
  const r = await run(client, { atoms: { A: 'none' } });
  assert.strictEqual(client.calls.filter(isAtoms).length, 2);
  assert.strictEqual(r.summary[HAIKU].pass, true);
});

test('runE1: a given list is used for every pair with that English, and a list given for a pair wins over a shared one', async () => {
  const english = 'Never send email. Retry 3 times.';
  const pairs = [
    { id: 'X-0', english, laconic: 'never send email\nretry 3x' },
    { id: 'X-a', english, laconic: 'never send any email\nretry 3x' },
  ];
  const expansions = { 'X-0': 'Do not ever send email, and try 3 times.', 'X-a': 'Email is forbidden. Try 3 times.' };
  const one = scripted({ pairs, atoms: {}, expansions });
  const r = await runOn(one, pairs, { atoms: { 'X-0': ATOMS.A } });
  assert.strictEqual(one.calls.filter(isAtoms).length, 0);
  assert.deepStrictEqual(r.atomsByPair['X-a'], r.atomsByPair['X-0']);
  assert.deepStrictEqual(r.atomsByPair['X-0'].map((a) => a.text), ['never send email', 'retry 3 times']);
  // Given for the second pair only: the order of the pairs does not matter, and both use it.
  const own = [atomOf('negation', 'must', 'no email, ever', 'Never send email.')];
  const two = scripted({ pairs, atoms: { 'X-0': ATOMS.A }, expansions });
  const r2 = await runOn(two, pairs, { atoms: { 'X-a': own } });
  assert.strictEqual(two.calls.filter(isAtoms).length, 0);
  assert.deepStrictEqual([r2.atomsByPair['X-0'].map((a) => a.text), r2.atomsByPair['X-a'].map((a) => a.text)], [['no email, ever'], ['no email, ever']]);
  // Given for each pair: each keeps its own.
  const three = scripted({ pairs, atoms: {}, expansions });
  const r3 = await runOn(three, pairs, { atoms: { 'X-0': ATOMS.A, 'X-a': own } });
  assert.deepStrictEqual([r3.atomsByPair['X-0'].length, r3.atomsByPair['X-a'].length], [2, 1]);
  // A list given under the id of the base fixture is used for its variants.
  const variants = pairs.map((p) => ({ ...p, variant_of: 'X' }));
  const four = scripted({ pairs: variants, atoms: {}, expansions });
  const r4 = await runOn(four, variants, { atoms: { X: ATOMS.A } });
  assert.strictEqual(four.calls.filter(isAtoms).length, 0);
  assert.deepStrictEqual(r4.atoms_from_file, ['X-0', 'X-a']);
});

test('lostAtoms counts, for each atom, the expansions in which it was not present', () => {
  const j = (...verdicts) => verdicts.map((verdict, i) => ({ id: i + 1, kind: i ? 'fact' : 'number', text: `atom ${i + 1}`, verdict }));
  const entries = [
    ['A', { runs: [{ run: 1, judged: j('present', 'missing', 'present') }, { run: 2, judged: j('changed', 'missing', 'present') }, { run: 3, judged: j('present', 'changed', 'present') }] }],
    ['B', { runs: [{ run: 1, judged: j('present') }] }],
    // A pair as a result file from before --runs holds it: the fields of its only expansion.
    ['C', { expansion: 'text', judged: j('present', 'changed'), score: {} }],
    // A pair that was not scored.
    ['D', undefined],
    ['E', { runs: [] }],
  ];
  assert.deepStrictEqual(e1.lostAtoms(entries), [
    { pair: 'A', id: 1, kind: 'number', text: 'atom 1', lost: 1, of: 3 },
    { pair: 'A', id: 2, kind: 'fact', text: 'atom 2', lost: 3, of: 3 },
    { pair: 'C', id: 2, kind: 'fact', text: 'atom 2', lost: 1, of: 1 },
  ]);
  assert.deepStrictEqual(e1.lostAtoms([]), []);
  // A pair with 2 of 3 expansions scored is counted over those 2.
  assert.deepStrictEqual(e1.lostAtoms([['A', { runs: entries[0][1].runs.slice(0, 2) }]]).map((x) => [x.id, x.lost, x.of]), [[1, 1, 2], [2, 2, 2]]);
});

test('with --runs, an atom of any kind that is lost in most expansions is counted and listed', async () => {
  // Pair A atom 1 (negation) is missing in expansions 2 and 3, pair A atom 2 (number) is changed in
  // expansion 1 only, and pair B atom 1 (fact) is missing in all 3.
  const verdictFor = (id, user) => {
    const take = Number((/Take (\d)\./.exec(user) || [0, 1])[1]);
    if (user.includes('pair B')) return 'missing';
    if (id === 1) return take > 1 ? 'missing' : 'present';
    return take === 1 ? 'changed' : 'present';
  };
  const r = await run(fakeClient({ verdictFor }), { runs: 3, models: [HAIKU, SONNET] });
  for (const m of r.models) {
    assert.strictEqual(r.summary[m].atoms_lost_in_most, 2, m); // 2 of 3 and 3 of 3; 1 of 3 is not most
    assert.deepStrictEqual(e1.lostAtoms(Object.entries(r.results[m].pairs)), [
      { pair: 'A', id: 1, kind: 'negation', text: 'never send email', lost: 2, of: 3 },
      { pair: 'A', id: 2, kind: 'number', text: 'retry 3 times', lost: 1, of: 3 },
      { pair: 'B', id: 1, kind: 'fact', text: 'use the search tool', lost: 3, of: 3 },
    ]);
  }
  const report = e1.renderReport(r, META);
  const results = modelRows(section(report, '## Results'));
  assert.deepStrictEqual(results.map((l) => l.split(' | ')[7]), ['2', '2']);
  assert.ok(section(report, '## Results').includes('"Atoms not present in most expansions" counts atoms of any kind that were changed or missing in more than half of the expansions of their fixture.'));
  const part = section(report, '## Atoms not present, by number of expansions');
  assert.ok(part.includes('Each row is an atom the judge did not mark present in at least 1 expansion of its fixture.'));
  assert.deepStrictEqual(modelRows(part), [
    '| `claude-haiku-5-5` | A | 1 | negation | never send email | 2 of 3 |',
    '| `claude-haiku-5-5` | A | 2 | number | retry 3 times | 1 of 3 |',
    '| `claude-haiku-5-5` | B | 1 | fact | use the search tool | 3 of 3 |',
    '| `claude-sonnet-5-5` | A | 1 | negation | never send email | 2 of 3 |',
    '| `claude-sonnet-5-5` | A | 2 | number | retry 3 times | 1 of 3 |',
    '| `claude-sonnet-5-5` | B | 1 | fact | use the search tool | 3 of 3 |',
  ]);
  // The section comes after the failures and before the strength tables and the human check.
  assert.ok(report.indexOf('## Failures') < report.indexOf('## Atoms not present, by') && report.indexOf('## Atoms not present, by') < report.indexOf('## Human check'));
  assertTables(report, 'lost atoms');
  // "Most" is more than half: an atom lost in 1 of 2 expansions is listed and not counted.
  const half = await run(fakeClient({ verdictFor: (id, user) => (user.includes('pair B. Take 2.') ? 'missing' : 'present') }), { runs: 2 });
  assert.strictEqual(half.summary[HAIKU].atoms_lost_in_most, 0);
  const halfReport = e1.renderReport(half, META);
  assert.strictEqual(modelRows(section(halfReport, '## Results'))[0].split(' | ')[7], '0');
  assert.deepStrictEqual(modelRows(section(halfReport, '## Atoms not present, by number of expansions')), ['| `claude-haiku-5-5` | B | 1 | fact | use the search tool | 1 of 2 |']);
  // With 1 expansion per fixture the Failures table says the same, so the section is left out. The count stays.
  const single = await run(fakeClient({ verdictFor: (id, user) => (user.includes('pair B') ? 'missing' : 'present') }));
  assert.strictEqual(single.summary[HAIKU].atoms_lost_in_most, 1);
  const singleReport = e1.renderReport(single, META);
  assert.ok(!singleReport.includes('## Atoms not present, by number of expansions'));
  assert.strictEqual(modelRows(section(singleReport, '## Results'))[0].split(' | ')[7], '1');
});

test('with --runs, the pooled 98% share passes a model that loses the same atom in every expansion, and the count shows it', async () => {
  // 100 atoms that are not critical. Atom 100 is missing in each of the 3 expansions: 297 of 300 present.
  const atoms = { A: Array.from({ length: 100 }, (_, i) => atomOf('fact', 'none', `fact ${i + 1}`, 'Retry 3 times.')), B: ATOMS.B };
  const r = await run(fakeClient({ atoms, verdictFor: (id, user) => (user.includes('pair A') && id === 100 ? 'missing' : 'present') }), { runs: 3 });
  const s = r.summary[HAIKU];
  assert.deepStrictEqual([s.total, s.present, s.missing, s.critical_failures, s.fixtures_failed, s.pass], [303, 300, 3, 0, [], true]);
  assert.strictEqual(s.atoms_lost_in_most, 1);
  const report = e1.renderReport(r, META);
  assert.match(report, /\| 303 \| 300 \(99\.0%\) \| 0 \| 3 \| 0 \| none \| 1 \| 0 \(0 supported by the checks\) \|/);
  assert.deepStrictEqual(modelRows(section(report, '## Atoms not present, by number of expansions')), ['| `claude-haiku-5-5` | A | 100 | fact | fact 100 | 3 of 3 |']);
  assert.ok(section(report, '## Results').includes('The pooled 98% share can hide such an atom, and it is not part of the proposed pass bar.'));
});

test('the report counts unscored work in expansions, and in pairs for a result file that does not hold the count', async () => {
  const pairs = [...PAIRS, { id: 'C', english: 'Cite every source.', laconic: 'cite all sources' }];
  const client = fakeClient({
    onCall: (p, reply) => {
      const user = p.messages[0].content;
      if (isAtoms(p) && user.includes('Cite every source.')) return reply(JSON.stringify({ atoms: [atomOf('fact', 'none', 'cite every source', 'Cite every source.')] }));
      if (isExpand(p) && user === wrapped(pairs[2])) return reply('Name each source that you used.');
      // The judge reply for the third expansion of pair B is not valid JSON.
      if (isJudge(p) && user.includes('pair B. Take 3.')) return reply('{');
      return null;
    },
  });
  const r = await run(client, { pairs, runs: 3 });
  const s = r.summary[HAIKU];
  assert.deepStrictEqual([s.complete, s.pairs_scored, s.expansions_scored, s.total], [false, 2, 8, 11]);
  const meta = { ...META, pairCount: 3 };
  const report = e1.renderReport(r, meta);
  // 8 of 9 expansions, which agrees with the Per pair table: 3, 2, and 3.
  assert.match(report, /\| 11 \| 11 \(100\.0%\) \|.*\| incomplete \(8 of 9 expansions\) \| n\/a \|/);
  assert.deepStrictEqual(modelRows(section(report, '## Per pair')).map((l) => l.split(' | ').slice(1, 3).join(' ')), ['A 3 of 3', 'B 2 of 3', 'C 3 of 3']);
  assert.match(section(report, '## Errors'), /\| `claude-haiku-5-5` \| B, expansion 3 \| judge \|/);
  assert.doesNotMatch(report, /of 3 pairs\)/);
  // A result file written before expansions were counted: the cell falls back to pairs.
  const old = JSON.parse(JSON.stringify(r));
  delete old.summary[HAIKU].expansions_scored;
  assert.match(e1.renderReport(old, meta), /\| incomplete \(2 of 3 pairs\) \| n\/a \|/);
  // A report of the current harness has no note about an earlier version, and a file without "runs" has it.
  assert.ok(!report.includes('earlier version of the harness'));
  delete old.runs;
  const oldReport = e1.renderReport(old, meta);
  assert.match(oldReport, /^This report was made from a result file written by an earlier version of the harness\./m);
  assert.ok(oldReport.indexOf('earlier version of the harness') < oldReport.indexOf('## Results'));
});

test('a partial or candidate report does not call itself an E1 result, provisional or not', async () => {
  const r = await run(fakeClient());
  const full = e1.renderReport(r, META);
  assert.match(full, /^Only E1 was run\. .* so this result is provisional\.$/m);
  assert.doesNotMatch(full, /The E1 steps were run on these pairs/);
  for (const meta of [
    { ...META, fullSet: false, candidateSet: true, checksumMatches: true, partialReason: 'The pairs come from `fixtures/variants.json`, which holds candidate fixtures and not the E1 set' },
    { ...META, fullSet: false, candidateSet: false, partialReason: 'Only pairs A were run (1 of 2)' },
    { ...META, fullSet: false, checksumMatches: false, partialReason: 'The pairs file that was run does not match `fixtures/SHA256SUMS`' },
  ]) {
    const report = e1.renderReport(r, meta);
    assert.match(report, /This is not an E1 result\.\n\nThe E1 steps were run on these pairs\. The pass bars are proposals and have not been adopted\. A human has not yet checked the sample of judgments listed below\.\n/, meta.partialReason);
    assert.doesNotMatch(report, /Only E1 was run|provisional/, meta.partialReason);
    assert.match(report, /\| not a result; bar met on these pairs \| n\/a \|/, meta.partialReason);
  }
  // A candidate run of some pairs keeps the heading and names the pairs.
  const some = e1.renderReport(r, { ...META, fullSet: false, candidateSet: true, checksumMatches: true, totalPairs: 6, partialReason: 'The pairs come from `fixtures/variants.json`, which holds candidate fixtures and not the E1 set. Only pairs A, B were run (2 of 6)' });
  assert.match(some, /> \*\*Candidate fixtures\.\*\* The pairs come from `fixtures\/variants\.json`, which holds candidate fixtures and not the E1 set\. Only pairs A, B were run \(2 of 6\)\. This is not an E1 result\./);
  assert.match(some, /\| Pairs \| 2 of 6 \|/);
});

test('every table of a report with every section has rows as wide as its header', async () => {
  const atoms = {
    // Text with a bar, a backslash, a tag, and a line break, and a quote that is not in the original.
    A: [{ ...ATOMS.A[0], text: 'never send | email \\ to <anyone>\nat all' }, atomOf('number', 'none', 'retry 3 times', 'Retry three times.')],
    B: [atomOf('fact', 'must', 'use the | search tool', 'Use the search tool.')],
  };
  const client = fakeClient({
    atoms,
    evidence: 'Rewrite by',
    verdictFor: (id, user) => (user.includes('pair A. Take 2.') && id === 2 ? 'changed' : 'present'),
    strengthFor: (id, user, label) => (user.includes('pair A') ? (id === 1 ? 'none' : 'should') : label),
    additions: [{ quote: 'Rewrite | by', note: 'a | claim' }, { quote: 'Rewrite by', note: '' }],
    onCall: onNthExpansion(1, 2, (reply) => reply('', { stop_reason: 'refusal' })),
  });
  const r = await run(client, { runs: 3, models: [HAIKU, OPUS] });
  for (const meta of [META, { ...META, fullSet: false, candidateSet: true, checksumMatches: true, totalPairs: 6, partialReason: 'a | reason', atomsFile: 'a.json' }]) {
    const report = e1.renderReport(r, meta);
    const sections = [
      '## Results', '## Per pair', '## Failures', '## Atoms not present, by number of expansions', '## Stated strength changed', '## Strength added',
      '## Possible additions', '## Atoms to check', '## Errors', '## Human check', '## Notes',
    ];
    assert.deepStrictEqual([...report.matchAll(/^## .*$/gm)].map((m) => m[0]), sections);
    // The field table and 1 table in each section but the notes.
    const tables = tablesOf(report);
    assert.strictEqual(tables.length, 11);
    for (const table of tables) assert.ok(table.length >= 3, table[0]);
    assertTables(report, 'every section');
    assert.doesNotMatch(report, /undefined|NaN|\[object Object\]/);
    // The helper does see a row that is too wide or too narrow.
    assert.throws(() => assertTables(report.replace('| A | 3 of 3 |', '| A | 3 | of 3 |'), 'wide'), assert.AssertionError);
    assert.throws(() => assertTables(report.replace('| A | 3 of 3 |', '| A 3 of 3 |'), 'narrow'), assert.AssertionError);
  }
});

const jsonOf = (r) => JSON.parse(fs.readFileSync(path.join(r.dir, r.files.find((f) => f.endsWith('.json'))), 'utf8'));

test('main: a candidate file run with --only is named -candidates-partial and its reason names the pairs', async () => {
  const client = fixtureClient({ file: VARIANTS });
  const r = await runMain(['--models', HAIKU, '--pairs', VARIANTS, '--only', 'M3-a'], client);
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  assert.strictEqual(r.files.length, 2);
  assert.match(r.files[0], /^\d{4}-\d\d-\d\d-\d{6}Z-e1-claude-haiku-5-5-candidates-partial\.json$/);
  assert.match(r.files[1], /^\d{4}-\d\d-\d\d-\d{6}Z-e1-claude-haiku-5-5-candidates-partial\.md$/);
  const json = jsonOf(r);
  assert.deepStrictEqual(
    [json.meta.candidateSet, json.meta.fullSet, json.meta.checksumMatches, json.meta.pairCount, json.meta.totalPairs, json.meta.pairIds],
    [true, false, true, 1, 2, ['M3-a']],
  );
  assert.strictEqual(
    json.meta.partialReason,
    'The pairs come from `fixtures/variants.json`, which holds candidate fixtures and not the E1 set. Only pairs M3-a were run (1 of 2)',
  );
  assert.match(r.summary, /> \*\*Candidate fixtures\.\*\* The pairs come from `fixtures\/variants\.json`, which holds candidate fixtures and not the E1 set\. Only pairs M3-a were run \(1 of 2\)\. This is not an E1 result\./);
  assert.match(r.summary, /\| Pairs \| 1 of 2 \|/);
  assert.doesNotMatch(r.summary, /Partial run|Only E1 was run|provisional/);
  assert.match(r.summary, /\| not a result; bar met on these pairs \| n\/a \|/);
  // 1 atoms call, 1 expansion, and 1 judgment.
  assert.strictEqual(client.calls.filter(isAtoms).length, 1);
  assert.strictEqual(client.calls.length, 3);
  // The whole candidate file is named -candidates, and --only on the E1 set is named -partial.
  const whole = await runMain(['--models', HAIKU, '--pairs', VARIANTS], fixtureClient({ file: VARIANTS }));
  assert.ok(whole.files.every((f) => /-e1-claude-haiku-5-5-candidates\.(md|json)$/.test(f)), whole.files.join());
  assert.strictEqual(jsonOf(whole).meta.partialReason, 'The pairs come from `fixtures/variants.json`, which holds candidate fixtures and not the E1 set');
  const only = await runMain(['--models', HAIKU, '--only', 'M4'], fixtureClient());
  assert.ok(only.files.every((f) => /-e1-claude-haiku-5-5-partial\.(md|json)$/.test(f)), only.files.join());
});

test('main: the 2 candidate pairs need 1 atom list, and the candidate is judged on the atoms of its control', async () => {
  const client = fixtureClient({ file: VARIANTS });
  const r = await runMain(['--models', HAIKU, '--pairs', VARIANTS, '--runs', '2'], client);
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  assert.strictEqual(client.calls.filter(isAtoms).length, 1);
  assert.strictEqual(client.calls.filter(isExpand).length, 4);
  assert.strictEqual(client.calls.filter(isJudge).length, 4);
  const json = jsonOf(r);
  assert.deepStrictEqual(Object.keys(json.atomsByPair), VARIANT_IDS);
  assert.deepStrictEqual(json.atomsByPair['M3-a'], json.atomsByPair['M3-0']);
  assert.deepStrictEqual([json.summary[HAIKU].expansions_scored, json.summary[HAIKU].complete, json.atoms_given], [4, true, false]);
});

test('main: a path to fixtures/ through a symbolic link is read as the same file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-link-'));
  const link = path.join(dir, 'repo');
  fs.symlinkSync(ROOT, link, 'dir');
  const candidates = await runMain(['--models', HAIKU, '--pairs', path.join(link, 'fixtures', 'variants.json')], fixtureClient({ file: VARIANTS }));
  assert.strictEqual(candidates.code, 0, candidates.lines.join('\n'));
  assert.ok(candidates.files.length === 2 && candidates.files.every((f) => /-e1-claude-haiku-5-5-candidates\.(md|json)$/.test(f)), candidates.files.join());
  const meta = jsonOf(candidates).meta;
  assert.deepStrictEqual([meta.candidateSet, meta.checksumMatches, meta.fullSet, meta.pairCount], [true, true, false, 2]);
  assert.match(candidates.summary, /> \*\*Candidate fixtures\.\*\* The pairs come from `fixtures\/variants\.json`/);
  assert.match(candidates.summary, /\(matches `fixtures\/SHA256SUMS`\)/);
  assert.doesNotMatch(candidates.summary, /Partial run|does not match/);
  // The E1 set through the same link is the E1 set.
  const set = await runMain(['--models', HAIKU, '--pairs', path.join(link, 'fixtures', 'pairs.json')], fixtureClient());
  assert.deepStrictEqual(set.files.map((f) => f.replace(/^[\d-]+Z/, '')), ['-e1-claude-haiku-5-5.json', '-e1-claude-haiku-5-5.md']);
  assert.deepStrictEqual([jsonOf(set).meta.fullSet, jsonOf(set).meta.candidateSet], [true, false]);
  // A link to the fixtures directory itself.
  const fixturesLink = path.join(dir, 'fx');
  fs.symlinkSync(path.join(ROOT, 'fixtures'), fixturesLink, 'dir');
  const direct = await runMain(['--models', HAIKU, '--pairs', path.join(fixturesLink, 'variants.json'), '--only', 'M3-a'], fixtureClient({ file: VARIANTS }));
  assert.ok(direct.files.every((f) => /-candidates-partial\.(md|json)$/.test(f)), direct.files.join());
});

test('main: --atoms takes the atom lists of an earlier result file and writes none itself', async () => {
  const first = await runMain(['--models', HAIKU, '--only', 'S2,M3'], fixtureClient());
  assert.strictEqual(first.code, 0, first.lines.join('\n'));
  const earlier = jsonOf(first);
  assert.strictEqual(earlier.atoms_given, false);
  assert.ok(!('atomsFile' in earlier.meta));
  assert.ok(!first.summary.includes('| Atom lists |'));
  const file = path.join(first.dir, first.files.find((f) => f.endsWith('.json')));

  const client = fixtureClient();
  const second = await runMain(['--models', `${HAIKU},${SONNET}`, '--only', 'S2,M3', '--atoms', file, '--runs', '2'], client);
  assert.strictEqual(second.code, 0, second.lines.join('\n'));
  assert.strictEqual(client.calls.filter(isAtoms).length, 0);
  assert.strictEqual(client.calls.length, 16); // 2 models, 2 pairs, 2 expansions and 2 judgments each
  const json = jsonOf(second);
  assert.deepStrictEqual([json.atoms_given, json.meta.atomsFile], [true, path.basename(file)]);
  assert.deepStrictEqual(json.atomsByPair, earlier.atomsByPair);
  assert.deepStrictEqual([json.summary[HAIKU].complete, json.summary[SONNET].complete, json.summary[HAIKU].total], [true, true, 4]);
  assert.ok(second.summary.includes(`| Atom lists | loaded from \`${path.basename(file)}\` for every pair |`), second.summary);
  // The row is in the field table, with the other facts about the run.
  assert.ok(tablesOf(second.summary)[0].some((l) => l.startsWith('| Atom lists |')));
  assertTables(second.summary, '--atoms');

  // A plain object of pair id to list. The judge writes the list of the pair that the file does not hold.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-atoms-'));
  const plain = path.join(dir, 'reviewed atoms.json');
  fs.writeFileSync(plain, JSON.stringify({ S2: [atomOf('name', 'none', 'the audit log', 'audit log')], ZZ: [] }));
  const mixed = fixtureClient();
  const third = await runMain(['--models', HAIKU, '--only', 'S2,M3', '--atoms', plain], mixed);
  assert.strictEqual(third.code, 0, third.lines.join('\n'));
  assert.strictEqual(mixed.calls.filter(isAtoms).length, 1);
  const got = jsonOf(third);
  // The list is checked against the original like a fresh one: S2 names the audit log in a "should" sentence.
  assert.deepStrictEqual(got.atomsByPair.S2, [{ id: 1, kind: 'name', modal: 'none', text: 'the audit log', quote: 'audit log', flags: [NO_SHOULD] }]);
  assert.deepStrictEqual(got.atomsByPair.M3, earlier.atomsByPair.M3);
  assert.deepStrictEqual([got.atoms_given, got.meta.atomsFile], [true, 'reviewed atoms.json']);
  assert.ok(third.lines.includes('S2: 1 atoms, 1 flagged'), third.lines.join('\n'));
});

test('main: an --atoms file that cannot be read, or that holds a malformed list, exits 2 before any call', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-atoms-'));
  const write = (name, text) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    return file;
  };
  const client = fixtureClient();
  for (const [file, message] of [
    [path.join(dir, 'no-such.json'), /^cannot read atoms from /],
    [write('invalid.json', '{"S2": ['), /^cannot read atoms from /],
    [write('array.json', '[]'), /expected a result file, or a JSON object of pair id to atom list/],
    [write('value.json', '{"S2": "none"}'), /expected a result file, or a JSON object of pair id to atom list/],
    [path.join(RESULTS, '2026-12-21-020436Z-e1-second-read.json'), /expected a result file/],
  ]) {
    const r = await runMain(['--models', HAIKU, '--only', 'S2,M3', '--atoms', file], client);
    assert.strictEqual(r.code, 2, file);
    assert.ok(r.lines.some((l) => message.test(l)), `${file}: ${r.lines.join('\n')}`);
    assert.deepStrictEqual(r.files, [], file);
    // The plan is not printed for a run that cannot start.
    assert.ok(!r.lines.some((l) => l.startsWith('E1 plan')), file);
  }
  assert.strictEqual((await runMain(['--models', HAIKU, '--atoms'], client)).code, 2);
  assert.strictEqual(client.calls.length, 0);

  // The file reads, and 1 of the lists the run would use is not a valid atom list. The run stops
  // before the plan and before any call, and the message names the pair and the problem.
  const malformed = [
    [{ S2: [{ kind: 'other', modal: 'none', text: 't', quote: 'q' }] }, 'S2', 'atom 1 is malformed: kind is not one of fact, number, name, negation, condition, reason'],
    [{ S2: [atomOf('name', 'none', 'the audit log', 'audit log')], M3: [] }, 'M3', 'the atoms file listed no atoms'],
    // A list under the id of the base fixture is checked for the candidate that uses it.
    [{ M3: [atomOf('fact', 'none', 'status', 'status'), null] }, 'M3', 'atom 2 is malformed: it is not an object', ['--pairs', VARIANTS, '--only', 'M3-a']],
  ];
  for (const [data, id, problem, args = ['--only', 'S2,M3']] of malformed) {
    const file = write(`bad-${id}.json`, JSON.stringify(data));
    const r = await runMain(['--models', HAIKU, ...args, '--atoms', file], client);
    assert.strictEqual(r.code, 2, file);
    assert.ok(r.lines.includes(`${file}: the atom list for pair ${id} is not valid: ${problem}`), r.lines.join('\n'));
    assert.ok(!r.lines.some((l) => l.startsWith('E1 plan')), file);
    assert.deepStrictEqual(r.files, [], file);
  }
  // A list for a pair the run does not use is not checked.
  const unused = write('unused.json', JSON.stringify({ S2: [atomOf('name', 'none', 'the audit log', 'audit log')], M3: [null] }));
  const fine = await runMain(['--models', HAIKU, '--only', 'S2', '--atoms', unused], fixtureClient());
  assert.strictEqual(fine.code, 0, fine.lines.join('\n'));
  // The atom lists of the first run of 2026-12-21 have no strength and no quote. They used to pass this
  // check, cost every pair its atoms, and be written as a result. Now the run stops with exit 2.
  const oldFile = path.join(RESULTS, resultFile('2026-12-21-020436Z').name);
  for (const s of resultFile('2026-12-21-020436Z').data.atomsByPair.S2) assert.ok(!('modal' in s) && !('quote' in s));
  const old = await runMain(['--models', HAIKU, '--only', 'S2,M3', '--atoms', oldFile], client);
  assert.strictEqual(old.code, 2);
  assert.ok(old.lines.includes(`${oldFile}: the atom list for pair S2 is not valid: atom 1 is malformed: it has no modal`), old.lines.join('\n'));
  assert.deepStrictEqual(old.files, []);
  assert.strictEqual(client.calls.length, 0);
});

test('the atom lists of the later result files pass as --atoms for the E1 set, in a partial run because they were made for an earlier pairs file', async () => {
  for (const stamp of ['2026-12-21-030104Z', '2026-12-21-031153Z']) {
    const stored = resultFile(stamp);
    const client = fixtureClient();
    const r = await runMain(['--models', HAIKU, '--atoms', path.join(RESULTS, stored.name)], client);
    assert.strictEqual(r.code, 0, `${stamp}: ${r.lines.join('\n')}`);
    assert.strictEqual(client.calls.filter(isAtoms).length, 0, stamp);
    const json = jsonOf(r);
    assert.deepStrictEqual([json.meta.fullSet, json.atoms_given, json.meta.atomsFile], [false, true, stored.name], stamp);
    assert.ok(r.files.every((f) => /-partial\.(md|json)$/.test(f)), `${stamp}: ${r.files.join()}`);
    assert.strictEqual(json.meta.partialReason, `The atom lists came from \`${stored.name}\`, which does not record that it was written for this fixture file`, stamp);
    for (const [id, list] of Object.entries(stored.data.atomsByPair)) {
      // The atoms are the stored ones. The flags are those of the current atom check.
      assert.deepStrictEqual(json.atomsByPair[id].map(({ flags: _, ...a }) => a), list.map(({ flags: _, ...a }) => a), `${stamp} ${id}`);
    }
    assert.deepStrictEqual([json.summary[HAIKU].total, json.summary[HAIKU].complete], [stored.data.summary[stored.data.models[0]].total, true], stamp);
  }
});

test('fixtures/variants.json holds the old M3 as control, and M3-a, which changes 1 line and is now the E1 fixture', () => {
  const variants = JSON.parse(fs.readFileSync(VARIANTS, 'utf8'));
  const set = JSON.parse(fs.readFileSync(FIXTURES, 'utf8'));
  assert.deepStrictEqual(variants.map((p) => p.id), VARIANT_IDS);
  assert.deepStrictEqual(e1.loadPairs(VARIANTS).length, 2);
  // The candidates of M4 and M5 were removed after the run of 2026-12-21. M4 and M5 stay in the E1 set.
  for (const id of ['M4-0', 'M4-a', 'M5-0', 'M5-a', 'M5-b']) assert.ok(!variants.some((p) => p.id === id), id);
  for (const id of ['M4', 'M5']) assert.ok(set.some((p) => p.id === id), id);
  const lines = (s) => s.split('\n');
  const original = set.find((p) => p.id === 'M3');
  const control = variants.find((p) => p.id === 'M3-0');
  const candidate = variants.find((p) => p.id === 'M3-a');
  for (const p of [control, candidate]) {
    assert.strictEqual(p.variant_of, 'M3', p.id);
    assert.strictEqual(p.kind, original.kind, p.id);
    assert.ok(typeof p.tests === 'string' && p.tests.length > 20, p.id);
    // No id of the candidate file is an id of the E1 set.
    assert.ok(!set.some((x) => x.id === p.id), p.id);
  }
  // M3-a was adopted on 2026-12-22, so it is the fixture of the E1 set. The control is the text before.
  assert.strictEqual(control.english, original.english);
  assert.strictEqual(candidate.laconic, original.laconic);
  assert.match(control.tests, /^Control: the M3 fixture as it stood before M3-a was adopted/);
  assert.ok(control.tests.includes('M3-a'), control.tests);
  // The candidate has the English of its control, so the 2 share 1 atom list.
  assert.strictEqual(candidate.english, control.english);
  // It differs in the Laconic only, and in 1 line of it.
  assert.strictEqual(lines(candidate.laconic).length, lines(control.laconic).length);
  const changed = lines(candidate.laconic).filter((l, i) => l !== lines(control.laconic)[i]);
  assert.deepStrictEqual(changed, ['doing: I run evaluation, ~20 min left']);
  assert.ok(control.laconic.includes('doing: evaluation, ~20 min left'));
  assert.match(candidate.tests, /\d changes?: /);
  assert.ok(candidate.name !== control.name);
  // The file has its own line in the checksum list, which is how main() knows it as a candidate set.
  const sums = fs.readFileSync(path.join(ROOT, 'fixtures', 'SHA256SUMS'), 'utf8');
  const sha = require('node:crypto').createHash('sha256').update(fs.readFileSync(VARIANTS)).digest('hex');
  assert.ok(sums.split('\n').includes(`${sha}  variants.json`));
});

test('M3 says the report is not started, in the E1 set and in both M3 variants', () => {
  const set = JSON.parse(fs.readFileSync(FIXTURES, 'utf8'));
  const variants = JSON.parse(fs.readFileSync(VARIANTS, 'utf8'));
  const m3 = set.find((p) => p.id === 'M3');
  assert.match(m3.english, /has not been started yet/);
  for (const p of [m3, ...variants]) {
    assert.ok(p.laconic.split('\n').includes('todo: write report (final step, not started)'), p.id);
    assert.ok(!p.laconic.split('\n').includes('todo: write report (final step)'), p.id);
  }
  // The atom the old line lost stays in the curated list.
  const atoms = JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures', 'atoms.json'), 'utf8')).atomsByPair.M3;
  assert.ok(atoms.some((a) => a.kind === 'negation' && a.quote === 'has not been started yet'));
});

test('the workflow runs 1 expansion per fixture unless asked, as the command line does', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'eval-e1.yml'), 'utf8');
  const input = (name) => new RegExp(`^      ${name}:\\n((?:        .*\\n)+)`, 'm').exec(yml)[1];
  assert.match(input('runs'), /^ {8}default: '1'$/m);
  assert.strictEqual(e1.parseArgs(['--models', HAIKU]).runs, 1);
  // The default cap covers a default run of the workflow.
  const cap = Number(/^ {8}default: '(\d+)'$/m.exec(input('max_usd'))[1]);
  assert.strictEqual(cap, e1.parseArgs(['--models', HAIKU]).maxUsd);
  const models = /^ {8}default: '?([\w.,-]+)'?$/m.exec(input('models'))[1].split(',');
  const judge = /^ {8}default: '?([\w.-]+)'?$/m.exec(input('judge'))[1];
  assert.ok(e1.worstCase(e1.loadPairs(FIXTURES), models, judge, e1.PRICES, 1).usd < cap, 'a default run fits under the default cap');
  // The value reaches the command line, and both fixture files can be chosen.
  assert.match(yml, /--runs "\$RUNS" --pairs "\$PAIRS"/);
  assert.match(input('pairs'), /- fixtures\/pairs\.json\n {10}- fixtures\/variants\.json/);
});

// ---------------------------------------------------------------------------------------------
// Tests for the second round of fixes: the month May and the idioms of should and must, the count of
// strength words against the atoms that claim them, the word check on evidence that spans sentences,
// atom lists given by pair id or by variant_of, the plan with given lists, --atoms in main(), the
// report, and the "tests" fields of the candidate fixtures.
// ---------------------------------------------------------------------------------------------

const OUTSIDE = (m) => `modal is ${m} but the word is outside the quote and other atoms of the sentence claim it`;

test('a capital May after a lowercase word, a digit, a comma, or a semicolon and a space is the month, and May at a sentence start is a may', () => {
  for (const s of [
    'From May to June, the report is weekly.',
    'The report ships next May.',
    'The deadline is 5 May.',
    'The run is between April and May.',
    'The reports are due in April, May, and June.',
    'The spring reports are due; May is the last month.',
  ]) {
    assert.deepStrictEqual(flagsOf(s, atomOf('fact', 'none', 'the report date', s)), [[]], s);
    assert.deepStrictEqual(flagsOf(s, atomOf('fact', 'may', 'the report date', s)), [[noWord('may')]], s);
    const row = verdictOf('none', 'present', 'may', s, s);
    assert.deepStrictEqual([row.modal_change, row.strength_confirmed], ['added', false], s);
  }
  for (const s of ['May I ask why the run failed?', 'May the report be late?', 'The run failed. May I ask why?']) {
    assert.deepStrictEqual(flagsOf(s, atomOf('fact', 'none', 'a question', s)), [[NO_MAY]], s);
    assert.deepStrictEqual(flagsOf(s, atomOf('fact', 'may', 'a question', s)), [[]], s);
    assert.strictEqual(verdictOf('none', 'present', 'may', s, s).strength_confirmed, true, s);
  }
});

test('"should note that" is not a strength, and "You should note every failure." is should', () => {
  const s = 'You should note every failure.';
  assert.deepStrictEqual(flagsOf(s, atomOf('fact', 'none', 'note every failure', 'note every failure')), [[NO_SHOULD]]);
  assert.deepStrictEqual(flagsOf(s, atomOf('fact', 'should', 'note every failure', s)), [[]]);
  assert.strictEqual(verdictOf('should', 'present', 'should', 'note every failure', s).strength_confirmed, true);
  assert.strictEqual(verdictOf('should', 'present', 'none', 'note every failure', s).strength_confirmed, false);
  for (const idiom of ['You should note that prices differ.', 'You should know the prices.', 'You should be aware of the prices.']) {
    assert.deepStrictEqual(flagsOf(idiom, atomOf('fact', 'none', 'the prices', 'prices')), [[]], idiom);
    assert.deepStrictEqual(flagsOf(idiom, atomOf('fact', 'should', 'the prices', idiom)), [[noWord('should')]], idiom);
  }
});

test('"must never" is 1 must word: the sentence of fixture S1 with 1 must atom and 1 condition atom flags nothing', () => {
  const s1 = e1.loadPairs(FIXTURES, ['S1'])[0];
  const sentence = 'You must never state a number unless you have opened the page that it came from.';
  assert.ok(s1.english.includes(sentence));
  const atoms = [
    atomOf('negation', 'must', 'never state a number that was not checked', 'You must never state a number'),
    atomOf('condition', 'none', 'unless the page it came from was opened', 'unless you have opened the page that it came from'),
  ];
  assert.deepStrictEqual(flagsOf(sentence, ...atoms), [[], []]);
  assert.deepStrictEqual(e1.checkAtoms({ atoms }, s1.english).map((a) => a.flags), [[], []]);
  // "must" and "never" apart are 2 words, so 1 claim leaves 1 open.
  const apart = 'You must log in and never share the password.';
  assert.deepStrictEqual(flagsOf(apart, atomOf('fact', 'must', 'log in', 'You must log in'), atomOf('negation', 'none', 'do not share the password', 'share the password')), [[], [NO_MUST]]);
});

test('checkAtoms flags the atoms that claim a strength word outside their quote when more atoms claim it than the sentence has words of it', () => {
  const s2 = e1.loadPairs(FIXTURES, ['S2'])[0];
  for (const stamp of ['2026-12-21-030104Z', '2026-12-21-031153Z']) {
    const list = resultFile(stamp).data.atomsByPair.S2.map(({ kind, modal, text, quote }) => ({ kind, modal, text, quote }));
    const checked = e1.checkAtoms({ atoms: list }, s2.english);
    // 5 atoms of the audit log sentence are labelled should, and the sentence has 1 "should". The atom
    // whose quote holds the word is not flagged, and the 4 list items are.
    assert.deepStrictEqual(checked.filter((a) => a.modal === 'should').map((a) => a.id), [8, 9, 10, 11, 12], stamp);
    assert.match(checked[7].quote, /should be written to the audit log/, stamp);
    assert.deepStrictEqual(
      checked.filter((a) => a.flags.length).map((a) => [a.id, a.flags]),
      [9, 10, 11, 12].map((id) => [id, [OUTSIDE('should')]]),
      stamp,
    );
  }
  // 2 "should" words and 2 should atoms, neither quote holding the word: nothing is flagged.
  const twice = 'You should cite sources and you should date them.';
  assert.deepStrictEqual(flagsOf(twice, atomOf('fact', 'should', 'cite sources', 'cite sources'), atomOf('fact', 'should', 'date the sources', 'date them')), [[], []]);
  // 1 word and 2 claims: each atom whose quote does not hold the word is flagged.
  const once = 'You should cite and date your sources.';
  assert.deepStrictEqual(flagsOf(once, atomOf('fact', 'should', 'cite sources', 'cite'), atomOf('fact', 'should', 'date sources', 'date your sources')), [[OUTSIDE('should')], [OUTSIDE('should')]]);
  assert.deepStrictEqual(flagsOf(once, atomOf('fact', 'should', 'cite sources', 'You should cite'), atomOf('fact', 'should', 'date sources', 'date your sources')), [[], [OUTSIDE('should')]]);
  // A claim on another sentence is not counted.
  assert.deepStrictEqual(flagsOf('You must log in. You must sign out.', atomOf('fact', 'must', 'log in', 'log in'), atomOf('fact', 'must', 'sign out', 'sign out')), [[], []]);
});

test('checkVerdicts word check: a quote that holds a strength word decides, and otherwise every sentence holding a part of the quote votes', () => {
  const two = 'You must log in. Then back up the data.';
  // The quote holds "must": it decides, though the other sentence it touches has no must.
  for (const label of ['must', 'none']) {
    const row = verdictOf(label, 'present', 'must', 'You must log in ... back up the data', two);
    assert.deepStrictEqual([row.evidence_found, row.strength_confirmed], [true, true], label);
  }
  assert.strictEqual(verdictOf('must', 'present', 'none', 'You must log in ... back up the data', two).strength_confirmed, false);
  // No strength word in the quote: the parts are in 2 sentences, and each votes.
  const lost = (expansion) => verdictOf('must', 'present', 'none', 'log in ... back up the data', expansion);
  assert.deepStrictEqual([lost(two).evidence_found, lost(two).strength_confirmed], [true, null]); // mixed
  assert.strictEqual(lost('Log in. Then back up the data.').strength_confirmed, true); // all agree
  assert.strictEqual(lost('You must log in. Then you must back up the data.').strength_confirmed, false); // none agrees
});

test('runE1 with atom lists given: the pair id wins over variant_of, a list is shared by English in any order, and a list that matches no pair gives nothing', async () => {
  const english = 'Never send email. Retry 3 times.';
  const pairs = [
    { id: 'X-0', variant_of: 'X', english, laconic: 'never send email\nretry 3x' },
    { id: 'X-a', variant_of: 'X', english, laconic: 'never send any email\nretry 3x' },
  ];
  const expansions = { 'X-0': 'Do not ever send email, and try 3 times.', 'X-a': 'Email is forbidden. Try 3 times.' };
  const own = [atomOf('negation', 'must', 'no email, ever', 'Never send email.')];
  const texts = (r) => pairs.map((p) => (r.atomsByPair[p.id] || []).map((a) => a.text));
  // Given under the pair id and under the base fixture: each pair takes its own id first.
  const both = scripted({ pairs, atoms: {}, expansions });
  const r = await runOn(both, pairs, { atoms: { X: ATOMS.A, 'X-a': own } });
  assert.strictEqual(both.calls.filter(isAtoms).length, 0);
  assert.deepStrictEqual(texts(r), [['never send email', 'retry 3 times'], ['no email, ever']]);
  assert.deepStrictEqual([r.atoms_given, r.atoms_from_file], [true, ['X-0', 'X-a']]);
  // Given for the later pair only, in either order of the pairs: both use it.
  for (const order of [pairs, [...pairs].reverse()]) {
    const c = scripted({ pairs: order, atoms: {}, expansions });
    const got = await runOn(c, order, { atoms: { [order[order.length - 1].id]: own } });
    assert.strictEqual(c.calls.filter(isAtoms).length, 0);
    assert.deepStrictEqual(texts(got), [['no email, ever'], ['no email, ever']]);
    assert.deepStrictEqual(got.atoms_from_file, order.map((p) => p.id));
  }
  // A list that matches no pair: the judge writes the list, and nothing is marked as given.
  const none = scripted({ pairs, atoms: { 'X-0': ATOMS.A }, expansions });
  const r0 = await runOn(none, pairs, { atoms: { Y: own } });
  assert.strictEqual(none.calls.filter(isAtoms).length, 1);
  assert.deepStrictEqual([r0.atoms_given, r0.atoms_from_file], [false, []]);
  // An empty list under the base fixture is an error for every pair it covers.
  const empty = scripted({ pairs, atoms: { 'X-0': ATOMS.A }, expansions });
  const re = await runOn(empty, pairs, { atoms: { X: [] } });
  assert.strictEqual(empty.calls.filter(isAtoms).length, 0);
  assert.deepStrictEqual(re.results[HAIKU].errors, pairs.map((p) => ({ pair: p.id, step: 'atoms', message: 'the atoms file listed no atoms' })));
  assert.deepStrictEqual([re.atoms_given, re.atoms_from_file], [false, []]);
});

test('worstCase counts 1 atoms call per distinct English that no given list covers', () => {
  const calls = (pairs, given) => e1.worstCase(pairs, [HAIKU], OPUS, e1.PRICES, 1, given).calls;
  assert.strictEqual(calls(PAIRS, null), 6);
  assert.strictEqual(calls(PAIRS, {}), 6);
  assert.strictEqual(calls(PAIRS, { A: ATOMS.A }), 5);
  assert.strictEqual(calls(PAIRS, ATOMS), 4);
  assert.strictEqual(calls(PAIRS, { ZZ: ATOMS.A }), 6);
  // 2 candidate pairs, 1 English text. A list for the control, the candidate, or the base fixture covers both pairs.
  const variants = e1.loadPairs(VARIANTS);
  assert.strictEqual(calls(variants, null), 1 + 4);
  assert.strictEqual(calls(variants, { M3: [] }), 4);
  assert.strictEqual(calls(variants, { 'M3-a': [] }), 4);
  assert.strictEqual(calls(variants, { 'M3-0': [] }), 4);
  // A list for another fixture covers neither.
  assert.strictEqual(calls(variants, { M4: [] }), 1 + 4);
  // The judge pays for the atoms of the texts that are not covered, and nothing for the others.
  const prices = { m: [0, 0], j: [0, 62.5] };
  assert.strictEqual(e1.worstCase(PAIRS, ['m'], 'j', prices, 1, null).usd, 4);
  assert.strictEqual(e1.worstCase(PAIRS, ['m'], 'j', prices, 1, { B: ATOMS.B }).usd, 3);
  assert.strictEqual(e1.worstCase(PAIRS, ['m'], 'j', prices, 1, ATOMS).usd, 2);
});

test('main: --atoms with no list for a pair of the run exits 2; on the full set it is an E1 result only with a result file for the same checksum', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-atoms-'));
  const write = (name, data) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, JSON.stringify(data));
    return file;
  };
  const client = fixtureClient();
  for (const [args, file] of [
    [[], write('other.json', { ZZ: ATOMS.A })],
    [['--only', 'S2'], write('m3-only.json', { M3: ATOMS.A })],
  ]) {
    const r = await runMain(['--models', HAIKU, ...args, '--atoms', file], client);
    assert.strictEqual(r.code, 2, file);
    assert.ok(r.lines.includes(`${file} holds no atom list for any pair of this run`), r.lines.join('\n'));
    assert.ok(!r.lines.some((l) => l.startsWith('E1 plan')), file);
    assert.deepStrictEqual(r.files, [], file);
  }
  assert.strictEqual(client.calls.length, 0);

  // The committed result files were made for an earlier pairs file, so the test writes a copy of one
  // that records the checksum of the current pairs file.
  const stored = resultFile('2026-12-21-031153Z');
  const sha = require('node:crypto').createHash('sha256').update(fs.readFileSync(FIXTURES)).digest('hex');
  assert.notStrictEqual(stored.data.meta.checksum, sha);
  const same = write('same-checksum.json', { ...stored.data, meta: { ...stored.data.meta, checksum: sha } });
  const full = await runMain(['--models', HAIKU, '--atoms', same], fixtureClient());
  assert.strictEqual(full.code, 0, full.lines.join('\n'));
  assert.ok(full.files.every((f) => /-e1-claude-haiku-5-5\.(md|json)$/.test(f)), full.files.join());
  assert.deepStrictEqual([jsonOf(full).meta.fullSet, jsonOf(full).meta.partialReason], [true, undefined]);
  assert.doesNotMatch(full.summary, /Partial run/);

  const reason = (name) => `The atom lists came from \`${name}\`, which does not record that it was written for this fixture file`;
  for (const [name, data] of [
    ['plain.json', stored.data.atomsByPair],
    ['other-checksum.json', { ...stored.data, meta: { ...stored.data.meta, checksum: '0'.repeat(64) } }],
    ['no-checksum.json', { ...stored.data, meta: { date: stored.data.meta.date } }],
  ]) {
    const r = await runMain(['--models', HAIKU, '--atoms', write(name, data)], fixtureClient());
    assert.ok(r.files.every((f) => /-e1-claude-haiku-5-5-partial\.(md|json)$/.test(f)), `${name}: ${r.files.join()}`);
    const json = jsonOf(r);
    assert.deepStrictEqual([json.meta.fullSet, json.meta.partialReason, json.atoms_given], [false, reason(name), true], name);
    assert.ok(r.summary.includes(`> **Partial run.** ${reason(name)}. This is not an E1 result.`), name);
  }
});

test('renderReport: the Atom lists row and the Notes say where the atom lists came from, and the strength cells read old and new files', async () => {
  const notes = (report) => section(report, '## Notes');
  const meta = { ...META, atomsFile: 'x.json' };
  const some = e1.renderReport(await run(fakeClient(), { atoms: { A: ATOMS.A } }), meta);
  assert.match(some, /^\| Atom lists \| loaded from `x\.json` for pairs A; written by the judge in this run for the others \|$/m);
  assert.ok(notes(some).includes('- The atom lists of pairs A were loaded from `x.json`, and the judge listed the others from the English original. The judge was never sent the Laconic text.\n'), notes(some));
  assert.ok(notes(some).includes('- The judge model wrote the other atoms, the verdicts, the strength it found in each expansion, and the additions.'), notes(some));
  const all = e1.renderReport(await run(fakeClient(), { atoms: ATOMS }), meta);
  assert.match(all, /^\| Atom lists \| loaded from `x\.json` for every pair \|$/m);
  assert.ok(notes(all).includes('- The atom lists were loaded from `x.json`. The judge was never sent the Laconic text.\n'), notes(all));
  assert.ok(notes(all).includes('- The judge model wrote the verdicts, the strength it found in each expansion, and the additions.'), notes(all));
  const fresh = e1.renderReport(await run(fakeClient()), meta);
  assert.ok(!fresh.includes('| Atom lists |'));
  assert.ok(notes(fresh).includes('- The judge listed atoms from the English original and was never sent the Laconic text.\n'), notes(fresh));
  assert.ok(notes(fresh).includes('- The judge model wrote the atoms, the verdicts,'), notes(fresh));

  // The plain stand-in expansion holds no must, so the judge's "kept" for atom A1 is not in the words:
  // a stated change. A result file written before label_in_words reads it as before.
  const kept = await run(fakeClient({ plain: true }));
  const keptCheck = section(e1.renderReport(kept, META), '## Human check');
  assert.match(keptCheck, /\| `claude-haiku-5-5` \| A \| 1 \| 1 \| negation \| never send email \| present \| kept by the judge; words do not hold the strength \|/);
  const keptOld = JSON.parse(JSON.stringify(kept));
  for (const p of Object.values(keptOld.results[HAIKU].pairs)) for (const x of p.runs) for (const a of x.judged) delete a.label_in_words;
  assert.match(section(e1.renderReport(keptOld, META), '## Human check'), /\| `claude-haiku-5-5` \| A \| 1 \| 1 \| negation \| never send email \| present \| kept \(words disagree\) \|/);
  // A stated change counted from a file that holds the word check, and from one that does not.
  const stated = await run(fakeClient({ plain: true, strengthFor: (id, user, label) => (id === 1 && user.includes('pair A') ? 'none' : label) }));
  const cellOf = (r) => modelRows(section(e1.renderReport(r, META), '## Results'))[0].split(' | ')[8];
  assert.strictEqual(cellOf(stated), '1 (1 supported by the checks)');
  const old = JSON.parse(JSON.stringify(stated));
  for (const p of Object.values(old.results[HAIKU].pairs)) for (const x of p.runs) for (const a of x.judged) delete a.strength_confirmed;
  assert.strictEqual(cellOf(old), '1 (not checked by code)');
  // The note on a file of an earlier version ends with the rule for the last column, and a current run has no such note.
  const earlier = resultFile('2026-12-21-020436Z').data;
  const last =
    'The last column of the Results table is worked out again under the current rule, which counts stated strength changes only, and can differ from the value stored in the file.';
  assert.ok(e1.renderReport(earlier, { ...earlier.meta }).includes(`the current harness. ${last}\n`));
  assert.ok(!fresh.includes(last));
});

test('the "tests" field of M3-a names SPEC.md section 3.1, counts 1 change, and says the candidate was adopted', () => {
  const variants = JSON.parse(fs.readFileSync(VARIANTS, 'utf8'));
  const tests = variants.find((p) => p.id === 'M3-a').tests;
  assert.match(tests, /\bSPEC\.md section 3\.1\b/);
  assert.match(tests, /\b1 change: "I run" is added\./);
  assert.match(tests, /^Adopted as fixture M3 on 2026-12-22, after the retest of 2026-12-21/);
});

// ---------------------------------------------------------------------------------------------
// Tests for the third round of fixes: the judge is not sent the strength label and code reads the
// strength from the words (label_in_words), atom lists record what they were made for, malformed
// --atoms lists stop the run, evidence across sentences, name collisions, the additions per pair,
// the output directory of the workflow, and the split of candidate M5.
// ---------------------------------------------------------------------------------------------

const SHA = (file) => require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('the judge is sent each atom with its kind and no strength label, and is told to read strength from the words only', async () => {
  const client = fakeClient();
  await run(client);
  for (const c of client.calls.filter(isJudge)) {
    for (const line of judgeList(c)) assert.match(line, /^\d+\. \[(fact|number|name|negation|condition|reason)\] /, line);
    assert.doesNotMatch(c.messages[0].content, /no modal|; must\]|; should\]|; may\]/);
  }
  const system = client.calls.find(isJudge).system;
  assert.doesNotMatch(system, /labelled|label/);
  assert.ok(system.includes('Read it only from the words of the rewritten text that state this content.'), system);
  assert.ok(system.includes('Must, should, may, and none are 4 different strengths.'), system);
});

test('checkVerdicts: label_in_words says whether the sentences that hold the evidence have a word of the atom\'s strength', () => {
  const row = (modal, verdict, strength, evidence, expansion) => verdictOf(modal, verdict, strength, evidence, expansion);
  // Kept by the judge, and the words hold the strength.
  assert.strictEqual(row('must', 'present', 'must', 'stop the job', 'You must stop the job.').label_in_words, true);
  // Kept by the judge, and no word of the strength: the judge may have repeated the strength of the original words.
  const kept = row('must', 'present', 'must', 'stop the job', 'Stop the job.');
  assert.deepStrictEqual([kept.modal_kept, kept.modal_change, kept.strength_confirmed, kept.label_in_words], [true, null, false, false]);
  // The same selection of sentences as the word check: only the sentence that holds the evidence is read.
  assert.strictEqual(row('should', 'present', 'should', 'stop the job', 'Stop the job. You should report it.').label_in_words, false);
  // A quote that holds a strength word itself decides.
  assert.strictEqual(row('should', 'present', 'should', 'you should stop', 'Then you should stop, and report it.').label_in_words, true);
  // The idioms that look like a strength are not one, as in the rest of the word check.
  assert.strictEqual(row('should', 'present', 'should', 'prices differ', 'You should know that prices differ.').label_in_words, false);
  assert.strictEqual(row('may', 'present', 'may', 'starts in May', 'The job starts in May.').label_in_words, false);
  // Null for an atom with no modal, for evidence that is not in the expansion, and for an empty quote.
  assert.strictEqual(row('none', 'present', 'none', 'stop the job', 'Stop the job.').label_in_words, null);
  assert.strictEqual(row('must', 'present', 'must', 'halt the job', 'Stop the job.').label_in_words, null);
  assert.strictEqual(row('must', 'missing', 'none', '', 'Stop the job.').label_in_words, null);
  // Without the expansion there is nothing to read.
  assert.strictEqual(e1.checkVerdicts({ verdicts: [{ id: 1, verdict: 'present', strength: 'must', evidence: 'x' }] }, [{ id: 1, kind: 'fact', modal: 'must', text: 't' }])[0].label_in_words, null);
});

test('statedRow and statedConfirmed: a kept strength that the words do not hold is a supported stated change', () => {
  const base = { modal: 'must', verdict: 'present', modal_found: 'must', modal_kept: true, modal_change: null, strength_confirmed: false, flags: [], fixture_has_strength: true };
  const kept = { ...base, label_in_words: false };
  assert.deepStrictEqual([e1.statedRow(kept), e1.statedConfirmed(kept)], [true, true]);
  // Not counted: the words hold the strength, the atom failed the atom check, the fixture holds no such word, or the file predates the field.
  for (const [name, a] of [
    ['words hold it', { ...base, label_in_words: true, strength_confirmed: true }],
    ['not checked', { ...base, label_in_words: null, strength_confirmed: null }],
    ['flagged', { ...kept, flags: ['quote is not in the original'] }],
    ['fixture', { ...kept, fixture_has_strength: false }],
    ['old file', { ...base }],
  ]) {
    assert.deepStrictEqual([e1.statedRow(a), e1.statedConfirmed(a)], [false, false], name);
  }
  // A judge verdict of another strength is a stated row as before.
  const changed = { ...base, modal_found: 'none', modal_kept: false, modal_change: 'stated', strength_confirmed: true, label_in_words: false };
  assert.deepStrictEqual([e1.statedRow(changed), e1.statedConfirmed(changed)], [true, true]);
  // score counts both kinds, and the pass bar does not change.
  const s = e1.score([{ ...kept, id: 1, kind: 'negation' }, { ...changed, id: 2, kind: 'fact' }]);
  assert.deepStrictEqual([s.modal_changes, s.modal_stated_changes, s.modal_stated_confirmed, s.pass], [1, 2, 2, true]);
});

test('runE1 and the report: a kept strength that the words do not hold fails the stricter reading, and the table and the section agree', async () => {
  // The plain stand-in rewrite of pair A holds no must, and the judge says the must of atom 1 was kept.
  const out = await run(fakeClient({ plain: true }), { models: [HAIKU, SONNET] });
  const row = out.results[HAIKU].pairs.A.runs[0].judged[0];
  assert.deepStrictEqual([row.modal_kept, row.modal_change, row.label_in_words, row.fixture_has_strength], [true, null, false, true]);
  const s = out.summary[HAIKU];
  assert.deepStrictEqual([s.modal_changes, s.modal_stated_changes, s.modal_stated_confirmed, s.pass, s.pass_modal_counted], [0, 1, 1, true, false]);
  const report = e1.renderReport(out, META);
  const results = modelRows(section(report, '## Results'));
  for (const r of results) assert.match(r, /\| 1 \(1 supported by the checks\) \| 0 \| 0 \| 0 \| 0 critical; >= 98% all \| yes \| no \|$/, r);
  const stated = section(report, '## Stated strength changed');
  assert.ok(stated.includes('A row whose verdict says "kept by the judge; words do not hold the strength" is one where the judge gave the original strength'), stated);
  assert.match(stated, /\| `claude-haiku-5-5` \| A \| 1 \| 1 \| negation \| present; kept by the judge; words do not hold the strength \| must \| must \| never send email \| Rewrite by \| no; counted as a change \| yes \|/);
  assert.ok(stated.includes('its "Words agree" cell says "no; counted as a change".'), stated);
  // Each Results cell counts the rows of its model in the section.
  for (const m of [HAIKU, SONNET]) {
    const n = modelRows(stated).filter((l) => l.startsWith(`| \`${m}\``)).length;
    const cell = results.find((l) => l.startsWith(`| \`${m}\``)).split(' | ')[8];
    assert.strictEqual(cell, `${n} (${n} supported by the checks)`, m);
  }
  assert.match(section(report, '## Human check'), /\| A \| 1 \| 1 \| negation \| never send email \| present \| kept by the judge; words do not hold the strength \|/);
  assertTables(report, 'kept without words');
  // The same run read from a file written before label_in_words: no stated change, as before.
  const old = JSON.parse(JSON.stringify(out));
  for (const m of old.models) for (const p of Object.values(old.results[m].pairs)) for (const x of p.runs) for (const a of x.judged) delete a.label_in_words;
  const oldReport = e1.renderReport(old, META);
  assert.ok(!oldReport.includes('## Stated strength changed'));
  assert.ok(!oldReport.includes('kept by the judge'));
  assert.match(modelRows(section(oldReport, '## Results'))[0], /\| 0 \(0 supported by the checks\) \|/);
});

test('the result files in evals/results render their strength rows as before: no row is marked kept by the judge', () => {
  for (const { name, data } of RESULT_FILES) {
    const report = e1.renderReport(data, { ...data.meta });
    assert.ok(!report.includes('kept by the judge'), name);
    const rows = data.models.flatMap((m) => Object.values(data.results[m].pairs).flatMap((p) => (p.runs || [p]).flatMap((x) => x.judged)));
    assert.strictEqual(rows.filter(e1.statedRow).length, rows.filter((a) => e1.modalChangeOf(a) === 'stated').length, name);
    assert.strictEqual(modelRows(section(report, '## Stated strength changed')).length, rows.filter((a) => e1.modalChangeOf(a) === 'stated').length, name);
  }
});

test('checkVerdicts word check: evidence quoted across a sentence end finds each of its sentences', () => {
  // The judge kept the must and quoted 2 sentences without "...". The first holds the must.
  const expansion = 'You must stop the job. Report it to the owner.';
  const kept = verdictOf('must', 'present', 'must', 'stop the job. Report it', expansion);
  // Each sentence of the quote is a part of its own, so both sentences are read: 1 agrees and 1 does
  // not, which is "not checked". The words hold the must.
  assert.deepStrictEqual([kept.evidence_found, kept.strength_confirmed, kept.label_in_words], [true, null, true]);
  // A dropped must reported on the same quote is not confirmed while 1 of its sentences holds the must.
  assert.strictEqual(verdictOf('must', 'present', 'none', 'stop the job. Report it', expansion).strength_confirmed, null);
  // When no sentence of the quote holds the must, a dropped must is confirmed and the words do not hold it.
  const dropped = verdictOf('must', 'present', 'none', 'stop the job. Report it', 'Please stop the job. Report it to the owner.');
  assert.deepStrictEqual([dropped.strength_confirmed, dropped.label_in_words], [true, false]);
  // A part between "..." still counts as its own part.
  assert.strictEqual(verdictOf('must', 'present', 'must', 'stop the job ... the owner', expansion).label_in_words, true);
});

test('loadAtoms: meta.atomsMadeFor says what the lists were made for, as 1 checksum, a list of checksums, or null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-made-'));
  const write = (name, data) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, JSON.stringify(data));
    return file;
  };
  const lists = { A: ATOMS.A };
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);
  assert.strictEqual(e1.loadAtoms(write('one.json', { meta: { checksum: b, atomsMadeFor: a }, atomsByPair: lists })).madeFor, a);
  assert.deepStrictEqual(e1.loadAtoms(write('two.json', { meta: { atomsMadeFor: [a, b] }, atomsByPair: lists })).madeFor, [a, b]);
  // Null means made for no pairs file, even when the file records the checksum of the pairs it ran.
  assert.strictEqual(e1.loadAtoms(write('none.json', { meta: { checksum: a, atomsMadeFor: null }, atomsByPair: lists })).madeFor, null);
  // A file written before the key existed: the checksum of its pairs file.
  assert.strictEqual(e1.loadAtoms(write('old.json', { meta: { checksum: a }, atomsByPair: lists })).madeFor, a);
  assert.strictEqual(e1.loadAtoms(write('plain.json', lists)).madeFor, null);
  for (const bad of [1, [a, 2], { a }, true]) {
    assert.throws(() => e1.loadAtoms(write('bad.json', { meta: { atomsMadeFor: bad }, atomsByPair: lists })), /meta\.atomsMadeFor must be a checksum, a list of checksums, or null/, JSON.stringify(bad));
  }
});

test('main: every result file records atomsMadeFor, and lists from a foreign file cannot become a full result by a second pass', async () => {
  const pairsSha = SHA(FIXTURES);
  const variantsSha = SHA(VARIANTS);
  const stored = resultFile('2026-12-21-031153Z');
  // The judge writes the lists: made for this pairs file.
  const fresh = await runMain(['--models', HAIKU], fixtureClient());
  assert.deepStrictEqual([jsonOf(fresh).meta.fullSet, jsonOf(fresh).meta.atomsMadeFor], [true, pairsSha]);
  const candidates = await runMain(['--models', HAIKU, '--pairs', VARIANTS, '--only', 'M3-a'], fixtureClient({ file: VARIANTS }));
  assert.strictEqual(jsonOf(candidates).meta.atomsMadeFor, variantsSha);

  // Lists from a file that names no pairs file: a partial run, and its result says the lists were made for none.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-chain-'));
  const plain = path.join(dir, 'plain.json');
  fs.writeFileSync(plain, JSON.stringify(stored.data.atomsByPair));
  const first = await runMain(['--models', HAIKU, '--atoms', plain], fixtureClient());
  assert.ok(first.files.every((f) => /-partial\.(md|json)$/.test(f)), first.files.join());
  const firstJson = jsonOf(first);
  assert.deepStrictEqual([firstJson.meta.fullSet, firstJson.meta.checksum, firstJson.meta.atomsMadeFor], [false, pairsSha, null]);
  // That result file given to --atoms is still foreign, although its meta.checksum is the one of pairs.json.
  const second = await runMain(['--models', HAIKU, '--atoms', path.join(first.dir, first.files.find((f) => f.endsWith('.json')))], fixtureClient());
  assert.ok(second.files.every((f) => /-partial\.(md|json)$/.test(f)), second.files.join());
  assert.deepStrictEqual([jsonOf(second).meta.fullSet, jsonOf(second).meta.atomsMadeFor], [false, null]);
  assert.match(second.summary, /\*\*Partial run\.\*\* The atom lists came from `[^`]+`, which does not record that it was written for this fixture file\./);

  // A curated file made for both fixture files: a full result on pairs.json and a candidate run on variants.json.
  const curated = path.join(dir, 'curated.json');
  fs.writeFileSync(curated, JSON.stringify({ meta: { atomsMadeFor: [pairsSha, variantsSha] }, atomsByPair: stored.data.atomsByPair }));
  const onPairs = await runMain(['--models', HAIKU, '--atoms', curated], fixtureClient());
  assert.strictEqual(onPairs.code, 0, onPairs.lines.join('\n'));
  assert.deepStrictEqual(onPairs.files.map((f) => f.replace(/^[\d-]+Z/, '')), ['-e1-claude-haiku-5-5.json', '-e1-claude-haiku-5-5.md']);
  // Every list came from the file, so the result keeps both checksums and can be given to either file.
  assert.deepStrictEqual([jsonOf(onPairs).meta.fullSet, jsonOf(onPairs).meta.atomsMadeFor], [true, [pairsSha, variantsSha]]);
  const client = fixtureClient({ file: VARIANTS });
  const onVariants = await runMain(['--models', HAIKU, '--pairs', VARIANTS, '--atoms', curated], client);
  assert.strictEqual(client.calls.filter(isAtoms).length, 0);
  assert.ok(onVariants.files.every((f) => /-candidates\.(md|json)$/.test(f)), onVariants.files.join());
  assert.doesNotMatch(onVariants.summary, /Partial run|does not record/);
  // The judge writes the lists the file does not hold: the result is made for this pairs file only.
  const some = path.join(dir, 'some.json');
  fs.writeFileSync(some, JSON.stringify({ meta: { atomsMadeFor: [pairsSha, variantsSha] }, atomsByPair: { S2: stored.data.atomsByPair.S2 } }));
  const mixed = await runMain(['--models', HAIKU, '--only', 'S2,M3', '--atoms', some], fixtureClient());
  assert.deepStrictEqual([jsonOf(mixed).meta.atomsMadeFor, jsonOf(mixed).atoms_from_file], [pairsSha, ['S2']]);
  // A file made for the other fixture file only is foreign.
  const other = path.join(dir, 'other.json');
  fs.writeFileSync(other, JSON.stringify({ meta: { atomsMadeFor: variantsSha }, atomsByPair: stored.data.atomsByPair }));
  const wrong = await runMain(['--models', HAIKU, '--atoms', other], fixtureClient());
  assert.ok(wrong.files.every((f) => /-partial\.(md|json)$/.test(f)), wrong.files.join());
});

test('writeResults adds the same counter to both names when a name is taken, and creates the directory', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'e1-write-')), 'evals', 'results', 'run-1');
  assert.strictEqual(e1.writeResults(dir, 'x-partial', 'report 1', 'json 1'), 'x-partial');
  assert.strictEqual(e1.writeResults(dir, 'x-partial', 'report 2', 'json 2'), 'x-partial-2');
  // Only the JSON name is taken: the report is not left behind under that name.
  fs.writeFileSync(path.join(dir, 'x-partial-3.json'), 'another run');
  assert.strictEqual(e1.writeResults(dir, 'x-partial', 'report 4', 'json 4'), 'x-partial-4');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), [
    'x-partial-2.json', 'x-partial-2.md', 'x-partial-3.json', 'x-partial-4.json', 'x-partial-4.md', 'x-partial.json', 'x-partial.md',
  ]);
  assert.deepStrictEqual(['x-partial.md', 'x-partial-2.json', 'x-partial-3.json', 'x-partial-4.md'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8')), ['report 1', 'json 2', 'another run', 'report 4']);
});

test('main: 2 runs in the same second into the same directory both keep their files', async () => {
  const RealDate = global.Date;
  const fixed = '2026-12-21T04:05:06.000Z';
  global.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixed]));
    }
    static now() {
      return new RealDate(fixed).getTime();
    }
  };
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'e1-same-')), 'not', 'there', 'yet');
  const saved = console.log;
  console.log = () => {};
  try {
    for (let k = 0; k < 2; k++) assert.strictEqual(await e1.main(['--models', HAIKU, '--only', 'S2', '--out', dir], { client: fixtureClient() }), 0);
  } finally {
    global.Date = RealDate;
    console.log = saved;
  }
  const name = '2026-12-21-040506Z-e1-claude-haiku-5-5-partial';
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), [`${name}-2.json`, `${name}-2.md`, `${name}.json`, `${name}.md`]);
});

test('the Per pair table counts the possible additions of each pair, and shows a dash for a file that holds none', async () => {
  const out = await run(fakeClient({ additions: [{ quote: 'Rewrite by', note: 'a new claim' }, { quote: 'of pair', note: 'another' }] }), { runs: 2 });
  const rows = modelRows(section(e1.renderReport(out, META), '## Per pair'));
  assert.deepStrictEqual(rows.map((l) => l.split(' | ').slice(-1)[0]), ['4 |', '4 |']);
  // The first result file of 2026-12-21 was written before the judge listed additions.
  const early = resultFile('2026-12-21-020436Z').data;
  const earlyRows = modelRows(section(e1.renderReport(early, { ...early.meta }), '## Per pair'));
  assert.ok(earlyRows.length > 0 && earlyRows.every((l) => l.endsWith(' | - |')), earlyRows.join('\n'));
  // A later file holds the additions of each expansion, and its rows add up to the Results count.
  const later = resultFile('2026-12-21-031153Z').data;
  const report = e1.renderReport(later, { ...later.meta });
  for (const m of later.models) {
    const mine = modelRows(section(report, '## Per pair')).filter((l) => l.startsWith(`| \`${m}\``));
    const total = mine.reduce((n, l) => n + Number(l.split(' | ').slice(-1)[0].replace(' |', '')), 0);
    assert.strictEqual(total, later.summary[m].additions, m);
  }
});

test('worstCase and the run agree that only an array is a given list', async () => {
  const calls = (given) => e1.worstCase(PAIRS, [HAIKU], OPUS, e1.PRICES, 1, given).calls;
  assert.strictEqual(calls({ A: 'none' }), 6);
  assert.strictEqual(calls({ A: { atoms: ATOMS.A } }), 6);
  assert.strictEqual(calls({ A: ATOMS.A }), 5);
  // The run asks the judge for the list of A, as the plan counted.
  const client = fakeClient();
  await run(client, { atoms: { A: 'none' } });
  assert.strictEqual(client.calls.filter(isAtoms).length, 2);
});

test('the Atom lists row does not say every pair when the atom list of a pair could not be made', async () => {
  // The list of A comes from the file, and the judge's list for B is not valid JSON.
  const client = fakeClient({ onCall: (p, reply) => (isAtoms(p) ? reply('{"atoms": [') : null) });
  const out = await run(client, { atoms: { A: ATOMS.A } });
  assert.deepStrictEqual(out.results[HAIKU].errors.map((e) => [e.pair, e.step]), [['B', 'atoms']]);
  const report = e1.renderReport(out, { ...META, atomsFile: 'x.json' });
  assert.match(report, /^\| Atom lists \| loaded from `x\.json` for pairs A; no list for pairs B \(see Errors\) \|$/m);
  assert.ok(section(report, '## Notes').includes('- The atom lists of pairs A were loaded from `x.json`. The judge was never sent the Laconic text.\n'));
  assert.doesNotMatch(report, /every pair/);
  // With 3 pairs: 1 list from the file, 1 written by the judge, and 1 that failed.
  const pairs = [...PAIRS, { id: 'C', english: 'Stop now.', laconic: 'stop now' }];
  const three = scripted({ pairs, atoms: { B: ATOMS.B, C: [] }, expansions: { A: 'An English rewrite.', B: 'An English rewrite.', C: 'An English rewrite.' } });
  const r = await runOn(three, pairs, { atoms: { A: ATOMS.A } });
  assert.match(e1.renderReport(r, { ...META, pairCount: 3, atomsFile: 'x.json' }), /^\| Atom lists \| loaded from `x\.json` for pairs A; written by the judge in this run for pairs B; no list for pairs C \(see Errors\) \|$/m);
});

test('the workflow writes each run to a directory of its own and uploads only that directory', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'eval-e1.yml'), 'utf8');
  assert.match(yml, /^ {10}OUT: evals\/results\/run-\$\{\{ github\.run_id \}\}$/m);
  assert.match(yml, /--pairs "\$PAIRS" --out "\$OUT"\)/);
  assert.doesNotMatch(yml, /--out evals\/results\)/);
  assert.match(yml, /^ {10}path: evals\/results\/run-\$\{\{ github\.run_id \}\}\/$/m);
  assert.doesNotMatch(yml, /evals\/results\/\*-e1-\*/);
});

// The steps of the eval-e1 job, each as its block of lines, and the script of a step's run key.
const WORKFLOW = path.join(ROOT, '.github', 'workflows', 'eval-e1.yml');
function workflowSteps(yml) {
  const lines = yml.split('\n');
  const start = lines.indexOf('    steps:');
  const steps = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {6}#/.test(line)) continue; // a comment between steps
    if (/^ {6}- /.test(line)) steps.push([line]);
    else if (steps.length && (line === '' || /^ {8}/.test(line))) steps[steps.length - 1].push(line);
    else if (steps.length) break;
  }
  return steps.map((s) => s.join('\n').replace(/\n+$/, ''));
}
const runScript = (step) => {
  const lines = step.split('\n');
  const i = lines.indexOf('        run: |');
  return lines.slice(i + 1).map((l) => l.replace(/^ {10}/, '')).join('\n') + '\n';
};
const SAVE_STEP = '      - name: Save results to the e1-results branch';

test('the workflow gives write access to the E1 job only, and keeps the token out of the checkout', () => {
  const yml = fs.readFileSync(WORKFLOW, 'utf8');
  assert.match(yml, /^permissions:\n {2}contents: read\n\n/m);
  assert.match(yml, /^ {2}e1:\n(?: {4}.*\n)*? {4}permissions:\n {6}contents: write\n {6}id-token: write\n {4}steps:\n/m);
  assert.strictEqual((yml.match(/contents: write/g) || []).length, 1);
  const steps = workflowSteps(yml);
  assert.match(steps[0], /^ {6}- uses: actions\/checkout@v\d+\n {8}with:\n {10}persist-credentials: false$/);
});

test('the workflow saves the run directory to the e1-results branch after the harness, without the API key', () => {
  const yml = fs.readFileSync(WORKFLOW, 'utf8');
  const steps = workflowSteps(yml);
  const harness = steps.findIndex((s) => s.startsWith('      - name: Run E1'));
  const upload = steps.findIndex((s) => s.includes('uses: actions/upload-artifact@'));
  const save = steps.findIndex((s) => s.startsWith(SAVE_STEP));
  assert.ok(harness >= 0 && upload > harness && save > harness, `harness ${harness}, upload ${upload}, save ${save}`);
  // The artifact stays.
  assert.match(steps[upload], /^ {8}if: always\(\)$/m);
  assert.match(steps[upload], /^ {10}name: e1-results$/m);
  const step = steps[save];
  // It runs when the harness passed or failed, as long as the run directory has files.
  assert.match(step, /^ {8}if: always\(\) && hashFiles\(format\('evals\/results\/run-\{0\}\/\*', github\.run_id\)\) != ''$/m);
  // The API key is in the harness step only, and this step gets the GitHub token and no secret.
  assert.strictEqual(yml.split('\n').filter((l) => l.includes('${{ secrets.')).length, 1);
  assert.match(steps[harness], /^ {10}ANTHROPIC_API_KEY: \$\{\{ secrets\.ANTHROPIC_API_KEY \}\}$/m);
  assert.doesNotMatch(step, /ANTHROPIC|\$\{\{ secrets\./);
  const env = /^ {8}env:\n((?: {10}.*\n)+)/m.exec(`${step}\n`)[1].trim().split('\n').map((l) => l.trim().split(':')[0]);
  assert.deepStrictEqual(env, ['GH_TOKEN', 'REPO', 'SERVER', 'RUN_ID', 'BRANCH']);
  assert.match(step, /^ {10}GH_TOKEN: \$\{\{ github\.token \}\}$/m);
  assert.match(step, /^ {10}BRANCH: e1-results$/m);
  // Values reach the script only through the environment.
  const script = runScript(step);
  assert.doesNotMatch(script, /\$\{\{/);
  // A clone of its own under RUNNER_TEMP, a branch with no history the first time, and 1 directory per run.
  assert.match(script, /^work="\$RUNNER_TEMP\/e1-results"$/m);
  assert.match(script, /^ +git checkout -q --orphan "\$BRANCH"$/m);
  assert.match(script, /^mkdir -p "runs\/\$RUN_ID"$/m);
  assert.doesNotMatch(script, /GITHUB_WORKSPACE"?\s*&&\s*git|cd "\$GITHUB_WORKSPACE"/);
  // The push is tried 5 times, with a fetch and a rebase between tries.
  assert.match(script, /^for try in 1 2 3 4 5; do$/m);
  assert.match(script, /git fetch -q origin "\$BRANCH"\n +git rebase -q FETCH_HEAD\ndone\n/);
});

test('the save step creates the e1-results branch, adds 1 directory per run, and rebases onto a run that pushed first', (t) => {
  if (spawnSync('git', ['--version']).status !== 0 || spawnSync('bash', ['--version']).status !== 0) {
    t.skip('git or bash is not installed');
    return;
  }
  const script = runScript(workflowSteps(fs.readFileSync(WORKFLOW, 'utf8')).find((s) => s.startsWith(SAVE_STEP)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-branch-'));
  const scriptFile = path.join(dir, 'save.sh');
  fs.writeFileSync(scriptFile, script);
  const remote = path.join(dir, 'remote.git');
  const git = (args, cwd = dir, extra = {}) => spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...baseEnv, ...extra } });
  const gitConfig = path.join(dir, 'gitconfig');
  fs.writeFileSync(gitConfig, '');
  const baseEnv = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1' };
  assert.strictEqual(git(['init', '-q', '--bare', remote]).status, 0);
  const save = (runId, extra = {}) => {
    const ws = path.join(dir, `ws-${runId}`);
    fs.mkdirSync(path.join(ws, 'evals', 'results', `run-${runId}`), { recursive: true });
    fs.writeFileSync(path.join(ws, 'evals', 'results', `run-${runId}`, 'report.md'), `run ${runId}\n`);
    const temp = path.join(dir, `temp-${runId}`);
    fs.mkdirSync(temp);
    const env = { ...baseEnv, GITHUB_WORKSPACE: ws, RUNNER_TEMP: temp, GH_TOKEN: 'not-a-token', REPO: 'remote', SERVER: `file://${dir}`, RUN_ID: String(runId), BRANCH: 'e1-results', ...extra };
    return spawnSync('bash', [scriptFile], { cwd: dir, encoding: 'utf8', env });
  };
  const files = () => git(['--git-dir', remote, 'ls-tree', '-r', '--name-only', 'e1-results']).stdout.trim().split('\n');
  const roots = () => git(['--git-dir', remote, 'rev-list', '--max-parents=0', 'e1-results']).stdout.trim().split('\n').length;
  // The first run creates the branch with 1 root commit.
  const first = save(101);
  assert.strictEqual(first.status, 0, first.stderr);
  assert.deepStrictEqual(files(), ['runs/101/report.md']);
  // A later run adds its directory.
  const second = save(102);
  assert.strictEqual(second.status, 0, second.stderr);
  assert.deepStrictEqual(files(), ['runs/101/report.md', 'runs/102/report.md']);
  // Another run pushes between this run's commit and its push: the first push fails, and the retry
  // fetches, rebases, and keeps both directories.
  const hooks = path.join(dir, 'hooks');
  fs.mkdirSync(hooks);
  const other = path.join(dir, 'other');
  fs.writeFileSync(
    path.join(hooks, 'pre-push'),
    [
      '#!/bin/bash',
      `if [ ! -e "${dir}/raced" ]; then`,
      `  touch "${dir}/raced"`,
      `  git clone -q -b e1-results "${remote}" "${other}"`,
      `  cd "${other}" && mkdir -p runs/999 && echo x > runs/999/f && git add runs`,
      '  git -c user.name=a -c user.email=a@example.com commit -q -m other && git -c core.hooksPath=/dev/null push -q origin e1-results',
      'fi',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  fs.writeFileSync(gitConfig, `[core]\n\thooksPath = ${hooks}\n`);
  const third = save(103);
  assert.strictEqual(third.status, 0, third.stderr);
  assert.match(third.stdout, /Push 1 failed; fetching e1-results and rebasing/);
  assert.deepStrictEqual(files(), ['runs/101/report.md', 'runs/102/report.md', 'runs/103/report.md', 'runs/999/f']);
  assert.strictEqual(roots(), 1);
  // The step never touches the workspace checkout: it has no .git directory.
  assert.ok(!fs.existsSync(path.join(dir, 'ws-103', '.git')));
});

test('the header of the harness says the atoms are listed once per distinct English text', () => {
  const head = fs.readFileSync(SCRIPT, 'utf8').split('\n').slice(0, 25).join('\n');
  assert.match(head, /Done once per\n\/\/ +distinct English text\./);
  assert.doesNotMatch(head, /once per pair/);
});

const ATOMS_FILE = path.join(ROOT, 'fixtures', 'atoms.json');

test('fixtures/atoms.json loads, is made for both fixture files, and gives every pair a list that passes checkAtoms', () => {
  const raw = JSON.parse(fs.readFileSync(ATOMS_FILE, 'utf8'));
  assert.strictEqual(raw.meta.checksum, SHA(FIXTURES));
  assert.match(raw.meta.note, /have not had a human review/);
  const { lists, madeFor } = e1.loadAtoms(ATOMS_FILE);
  assert.deepStrictEqual(madeFor, [SHA(FIXTURES), SHA(VARIANTS)]);
  const pairs = JSON.parse(fs.readFileSync(FIXTURES, 'utf8'));
  const variants = JSON.parse(fs.readFileSync(VARIANTS, 'utf8'));
  // Only pairs.json ids are keys. A candidate reaches its list through variant_of.
  assert.deepStrictEqual(Object.keys(lists).sort(), pairs.map((p) => p.id).sort());
  for (const p of [...pairs, ...variants]) {
    const list = lists[p.id] || lists[p.variant_of];
    assert.ok(Array.isArray(list) && list.length, `no atom list for ${p.id}`);
    const checked = e1.checkAtoms({ atoms: list }, p.english, 'fixtures/atoms.json');
    for (const a of checked) assert.deepStrictEqual(a.flags, [], `${p.id} atom ${a.id}: ${a.text}`);
    // Each part of a quote, between "...", is the exact words of the English.
    for (const a of list) {
      assert.deepStrictEqual(Object.keys(a), ['kind', 'modal', 'text', 'quote'], `${p.id}: ${a.text}`);
      for (const part of a.quote.split(' ... ')) assert.ok(p.english.includes(part), `${p.id}: "${part}" is not in the English`);
    }
  }
});

test('fixtures/atoms.json holds the M3 actor atom, the M4 decision atom, and the M5 handoff atoms', () => {
  const { lists } = e1.loadAtoms(ATOMS_FILE);
  const has = (id, quote, text) => {
    const hits = lists[id].filter((a) => a.quote === quote);
    assert.strictEqual(hits.length, 1, `${id} has no atom quoting "${quote}"`);
    assert.match(hits[0].text, text);
    return hits[0];
  };
  // M3: who runs the evaluation is an atom of its own, apart from the evaluation running.
  has('M3', 'I am currently running', /writer is the one running the evaluation/);
  has('M3', 'currently running the evaluation', /evaluation is currently running/);
  // M4: the decision is the reader's.
  has('M4', 'I need a decision from you', /decision is the reader's/);
  // M5: the handoff itself, apart from its reason.
  has('M5', "I'm handing this task over to you", /hands the task over to the reader/);
  has('M5', 'because my part is finished', /part is finished/);
});

test('main: a run with --atoms fixtures/atoms.json makes no atoms call and is a full result', async () => {
  const client = fixtureClient();
  const r = await runMain(['--models', HAIKU, '--atoms', ATOMS_FILE], client);
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  assert.strictEqual(client.calls.filter(isAtoms).length, 0);
  const json = jsonOf(r);
  assert.strictEqual(json.meta.fullSet, true);
  assert.strictEqual(json.atoms_from_file.length, JSON.parse(fs.readFileSync(FIXTURES, 'utf8')).length);
  const onVariants = fixtureClient({ file: VARIANTS });
  const v = await runMain(['--models', HAIKU, '--pairs', VARIANTS, '--atoms', ATOMS_FILE], onVariants);
  assert.strictEqual(onVariants.calls.filter(isAtoms).length, 0);
  assert.deepStrictEqual(jsonOf(v).atoms_from_file, VARIANT_IDS);
  assert.doesNotMatch(v.summary, /Partial run|does not record/);
});

// The labels decided on 2026-12-21 by ATOMS_SYSTEM and the modal ladder (SPEC.md section 3.3).
test('fixtures/atoms.json: S1 "only allowed to read" has no strength, and P2 "make sure you include" has none and no must in its fixture', async () => {
  const { lists } = e1.loadAtoms(ATOMS_FILE);
  const pairs = JSON.parse(fs.readFileSync(FIXTURES, 'utf8'));
  const laconic = (id) => pairs.find((p) => p.id === id).laconic;
  // S1: the sentence limits what the reader does. It grants no optional permission, so "allowed" is
  // used in another sense, and the limit is carried by "only", as "read only" in the fixture.
  const readOnly = lists.S1.find((a) => a.quote === 'You are only allowed to read.');
  assert.deepStrictEqual([readOnly.kind, readOnly.modal], ['negation', 'none']);
  assert.ok(laconic('S1').split('\n').some((l) => /\bread only$/.test(l)));
  // P2: "make sure" is in no strength list of ATOMS_SYSTEM. The request is an ordinary instruction,
  // so the fixture states it as a bare imperative with no must.
  const risks = lists.P2.find((a) => a.quote === 'make sure you include the three main risks');
  assert.strictEqual(risks.modal, 'none');
  assert.ok(laconic('P2').split('\n').includes('include 3 main risks'));
  assert.doesNotMatch(laconic('P2'), /\bmust\b/);
  // On the E1 set, every atom labelled with a strength has a word of that strength in its fixture.
  const r = await runMain(['--models', HAIKU, '--atoms', ATOMS_FILE], fixtureClient());
  const judged = Object.entries(jsonOf(r).results[HAIKU].pairs).flatMap(([id, p]) => p.runs[0].judged.map((a) => ({ id, ...a })));
  assert.ok(judged.length > 0);
  for (const a of judged) assert.notStrictEqual(a.fixture_has_strength, false, `${a.id}: ${a.text}`);
});

test('the workflow passes fixtures/atoms.json by default, and no --atoms when the input is blank', () => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'eval-e1.yml'), 'utf8');
  assert.match(yml, /^ {6}atoms:\n(?: {8}.*\n)*? {8}default: fixtures\/atoms\.json$/m);
  assert.match(yml, /^ {10}ATOMS: \$\{\{ inputs\.atoms \}\}$/m);
  assert.match(yml, /^ {10}if \[ -n "\$ATOMS" \]; then args\+=\(--atoms "\$ATOMS"\); fi$/m);
  // The input reaches the script only through the environment.
  assert.strictEqual(yml.split('\n').filter((l) => l.includes('inputs.atoms')).length, 1);
});

// ---------------------------------------------------------------------------------------------
// Tests for the fourth round of fixes: prohibitions in the word check, the Results note on rows kept
// by the judge, and atom lists made for another file on a candidate run.
// ---------------------------------------------------------------------------------------------

test('checkVerdicts: a must stated as a prohibition is kept in the words', () => {
  for (const expansion of [
    'You may not send email.',
    'You cannot send email.',
    "You can't send email.",
    'Sending email is forbidden.',
    'Sending email is prohibited.',
    'You are not allowed to send email.',
    'Sending email is not permitted.',
    'You must never send email.',
  ]) {
    const a = verdictOf('must', 'present', 'must', expansion.replace(/\.$/, ''), expansion);
    assert.deepStrictEqual([a.modal_kept, a.strength_confirmed, a.label_in_words], [true, true, true], expansion);
    const row = { ...a, kind: 'negation', flags: [], fixture_has_strength: true };
    assert.deepStrictEqual([e1.statedRow(row), e1.statedConfirmed(row)], [false, false], expansion);
    assert.strictEqual(e1.score([row]).modal_stated_confirmed, 0, expansion);
  }
  // A plain "do not" holds no must word, so a must the judge says was kept is still read as a change.
  const plain = { ...verdictOf('must', 'present', 'must', 'Do not send email', 'Do not send email.'), kind: 'negation', flags: [], fixture_has_strength: true };
  assert.deepStrictEqual([plain.label_in_words, e1.statedRow(plain), e1.statedConfirmed(plain)], [false, true, true]);
  // "recommend" is the writer's advice for the prompts and the code, so a should written that way is read as a change.
  const advice = { ...verdictOf('should', 'present', 'should', 'We recommend the search tool', 'We recommend the search tool.'), kind: 'name', flags: [], fixture_has_strength: true };
  assert.deepStrictEqual([advice.label_in_words, e1.statedRow(advice)], [false, true]);
  // A prohibition is not a permission: the judge's "may" on it disagrees with the words.
  assert.strictEqual(verdictOf('none', 'present', 'may', 'You are not allowed to send email', 'You are not allowed to send email.').strength_confirmed, false);
  assert.strictEqual(verdictOf('none', 'present', 'may', 'You are allowed to send email', 'You are allowed to send email.').strength_confirmed, true);
  // A must the judge says became none, on a prohibition, disagrees with the words.
  assert.strictEqual(verdictOf('must', 'present', 'none', 'You may not send email', 'You may not send email.').strength_confirmed, false);
  // An atom that claims a must on a prohibition passes the atom check.
  assert.deepStrictEqual(flagsAlone('must', 'You may not send email.'), []);
});

test('renderReport: the Results note names both kinds of supported stated change', async () => {
  const out = await run(fakeClient({ plain: true }));
  const results = section(e1.renderReport(out, META), '## Results');
  assert.ok(
    results.includes(
      'the atom passed the atom check, the Laconic fixture holds a word of that strength, and either the words of the expansion agree with ' +
        'the strength the judge found, or the judge kept the strength and no sentence of the expansion that holds the evidence has a word of it.',
    ),
    results,
  );
  assert.doesNotMatch(results, /the words of the expansion agree with the judge, and/);
});

test('main: atom lists not made for fixtures/variants.json make a candidate run -candidates-partial, and every reason is in the banner', async () => {
  const pairsSha = SHA(FIXTURES);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-foreign-'));
  const { lists } = e1.loadAtoms(ATOMS_FILE);
  const write = (name, madeFor) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, JSON.stringify({ meta: { atomsMadeFor: madeFor }, atomsByPair: lists }));
    return file;
  };
  const reason = (name) => `The atom lists came from \`${name}\`, which does not record that it was written for this fixture file`;
  const candidates = 'The pairs come from `fixtures/variants.json`, which holds candidate fixtures and not the E1 set';
  for (const [name, madeFor] of [['pairs-only.json', pairsSha], ['dummy.json', '0'.repeat(64)]]) {
    const r = await runMain(['--models', HAIKU, '--pairs', VARIANTS, '--atoms', write(name, madeFor)], fixtureClient({ file: VARIANTS }));
    assert.strictEqual(r.code, 0, r.lines.join('\n'));
    assert.ok(r.files.length === 2 && r.files.every((f) => /-e1-claude-haiku-5-5-candidates-partial\.(md|json)$/.test(f)), `${name}: ${r.files.join()}`);
    const json = jsonOf(r);
    assert.deepStrictEqual([json.meta.fullSet, json.meta.candidateSet, json.meta.atomsMadeFor], [false, true, null], name);
    assert.strictEqual(json.meta.partialReason, `${candidates}. ${reason(name)}`, name);
    assert.ok(r.summary.includes(`> **Candidate fixtures.** ${candidates}. ${reason(name)}. This is not an E1 result.`), name);
    assert.match(r.summary, /^\| Atom lists \| loaded from `[^`]+` for every pair; the file does not record that its lists were made for this pairs file \|$/m);
  }
  // With --only, on the E1 set: both reasons, and the Atom lists row says it too.
  const only = await runMain(['--models', HAIKU, '--only', 'P1,S2', '--atoms', write('none.json', '0'.repeat(64))], fixtureClient());
  assert.ok(only.files.every((f) => /-e1-claude-haiku-5-5-partial\.(md|json)$/.test(f)), only.files.join());
  const total = JSON.parse(fs.readFileSync(FIXTURES, 'utf8')).length;
  const both = `${reason('none.json')}. Only pairs P1, S2 were run (2 of ${total})`;
  assert.strictEqual(jsonOf(only).meta.partialReason, both);
  assert.ok(only.summary.includes(`> **Partial run.** ${both}. This is not an E1 result.`), only.summary);
  assert.match(only.summary, /^\| Atom lists \| loaded from `none\.json` for every pair; the file does not record that its lists were made for this pairs file \|$/m);
  // With lists made for both files the candidate run is full, and the row has no caveat.
  const variantsSha = SHA(VARIANTS);
  const ok = await runMain(['--models', HAIKU, '--pairs', VARIANTS, '--atoms', write('both.json', [pairsSha, variantsSha])], fixtureClient({ file: VARIANTS }));
  assert.ok(ok.files.every((f) => /-e1-claude-haiku-5-5-candidates\.(md|json)$/.test(f)), ok.files.join());
  assert.doesNotMatch(ok.summary, /does not record/);
});

// ---------------------------------------------------------------------------------------------
// Tests for models under test on Amazon Bedrock: the bedrock: prefix, the Converse call, stop
// reasons, usage, prices given with --price, the judge, file names, the lazy load of the AWS SDK,
// and the workflow.
// ---------------------------------------------------------------------------------------------

// A Bedrock model id with colons of its own, as Bedrock ids have. It is a placeholder, not a real id.
const BR = 'bedrock:amazon.example-v1:0';
const BR_PRICES = { ...e1.PRICES, [BR]: [1, 2] };

// A stand-in for the Bedrock client that main() and runE1 take: converse(input, options) returns a
// Converse response. It records every input and every options object. textFor gives the text of the
// reply, and by default writes the marker of the pair, which holds a must word. The reply starts with
// a reasoning block, which the harness must leave out.
function fakeBedrock({ textFor, stopReason = 'end_turn', usage = { inputTokens: 100, outputTokens: 50, totalTokens: 150 }, onCall } = {}) {
  const calls = [];
  const options = [];
  return {
    calls,
    options,
    async converse(input, opts) {
      calls.push(input);
      options.push(opts);
      if (onCall) {
        const r = onCall(input, calls.length);
        if (r) return r;
      }
      const user = input.messages[0].content[0].text;
      const text = textFor ? textFor(user) : marker(`bedrock:${input.modelId}`, pairOfText(user));
      return {
        output: {
          message: {
            role: 'assistant',
            content: [{ reasoningContent: { reasoningText: { text: 'The text is short. Never mind.' } } }, { text }],
          },
        },
        stopReason,
        usage,
      };
    },
  };
}
const runBoth = (client, bedrock, over = {}) =>
  e1.runE1({ client, bedrock, pairs: PAIRS, models: [HAIKU, BR], judge: OPUS, maxUsd: 20, prices: BR_PRICES, ...over });

test('a bedrock: model is expanded through Converse, with the request shape and the text blocks only', async () => {
  const client = fakeClient();
  const bedrock = fakeBedrock();
  const ac = new AbortController();
  const r = await runBoth(client, bedrock, { signal: ac.signal });
  // The Claude API gets the Claude model and the judge, and never the Bedrock model.
  assert.ok(client.calls.every((c) => c.model !== BR));
  assert.deepStrictEqual(client.calls.filter(isExpand).map((c) => c.model), [HAIKU, HAIKU]);
  assert.strictEqual(bedrock.calls.length, 2);
  for (const [i, input] of bedrock.calls.entries()) {
    // Only the first colon is the prefix: the colon of the Bedrock id stays.
    assert.deepStrictEqual(input, {
      modelId: 'amazon.example-v1:0',
      system: [{ text: e1.EXPAND_SYSTEM }],
      messages: [{ role: 'user', content: [{ text: wrapped(PAIRS[i]) }] }],
      inferenceConfig: { maxTokens: 16000 },
    });
    assert.strictEqual(bedrock.options[i].abortSignal, ac.signal);
  }
  // The expansion is the text block, and the reasoning block is left out.
  for (const p of PAIRS) assert.strictEqual(r.results[BR].pairs[p.id].runs[0].expansion, marker(BR, p));
  assert.doesNotMatch(JSON.stringify(r.results[BR]), /Never mind/);
  // The judge, a Claude model, reads the Bedrock expansions.
  assert.strictEqual(client.calls.filter((c) => isJudge(c) && c.messages[0].content.includes(`Rewrite by ${BR}`)).length, 2);
  assert.deepStrictEqual([r.summary[BR].pass, r.summary[HAIKU].pass, r.stopped], [true, true, null]);
  // Several text blocks are joined, and a reply with no text block is an empty expansion.
  const joined = fakeBedrock({
    onCall: () => ({ output: { message: { content: [{ text: 'Rewrite by x, which must hold, ' }, { reasoningContent: {} }, { text: 'of the text.' }] } }, stopReason: 'end_turn', usage: {} }),
  });
  const j = await runBoth(fakeClient(), joined, { models: [BR] });
  assert.strictEqual(j.results[BR].pairs.A.runs[0].expansion, 'Rewrite by x, which must hold, of the text.');
  const empty = fakeBedrock({ onCall: () => ({ output: { message: { content: [{ reasoningContent: {} }] } }, stopReason: 'end_turn', usage: {} }) });
  const e = await runBoth(fakeClient(), empty, { models: [BR] });
  assert.deepStrictEqual(e.results[BR].errors.map((x) => [x.pair, x.step, x.message]), [['A', 'expand', `${BR} returned an empty expansion`], ['B', 'expand', `${BR} returned an empty expansion`]]);
});

test('a Bedrock stop other than end_turn is an error for that pair, as on the Claude API', async () => {
  // A reply with no stopReason at all is an error too.
  const noStop = () => ({ output: { message: { content: [{ text: 'Rewrite by x.' }] } }, usage: {} });
  for (const stop of ['max_tokens', 'guardrail_intervened', 'content_filtered', 'tool_use', 'stop_sequence', undefined]) {
    const client = fakeClient();
    const r = await runBoth(client, stop === undefined ? fakeBedrock({ onCall: noStop }) : fakeBedrock({ stopReason: stop }));
    assert.deepStrictEqual(
      r.results[BR].errors.map((x) => [x.pair, x.run, x.step, x.message]),
      PAIRS.map((p) => [p.id, 1, 'expand', `${BR} stopped with ${stop}`]),
      String(stop),
    );
    // No judgment for a failed expansion, the Claude model is still scored, and the run goes on.
    assert.strictEqual(client.calls.filter((c) => isJudge(c) && c.messages[0].content.includes(BR)).length, 0);
    assert.deepStrictEqual([r.summary[BR].complete, r.summary[BR].pass, r.summary[HAIKU].pass, r.stopped], [false, false, true, null], String(stop));
  }
  // The Claude path gives the same message for the same stop.
  const claude = await run(fakeClient({ onCall: (p, reply) => (isExpand(p) ? reply('x', { stop_reason: 'max_tokens' }) : null) }));
  assert.strictEqual(claude.results[HAIKU].errors[0].message, `${HAIKU} stopped with max_tokens`);
});

test('Bedrock usage is counted against the budget as Claude usage is, and the cap holds for a Bedrock call', async () => {
  const bedrock = fakeBedrock({ usage: { inputTokens: 1e6, outputTokens: 1e6, totalTokens: 2e6 } });
  const r = await runBoth(fakeClient({ usage: { input_tokens: 0, output_tokens: 0 } }), bedrock, { models: [BR], maxUsd: 100 });
  // 2 expansions at $1 per million input tokens and $2 per million output tokens; the judge calls cost nothing.
  assert.strictEqual(r.spend.spent, 6);
  assert.deepStrictEqual([r.spend.calls, r.spend.input_tokens, r.spend.output_tokens], [6, 2e6, 2e6]);
  // Cached input is charged as input, as on the Claude path.
  const cached = await runBoth(fakeClient({ usage: { input_tokens: 0, output_tokens: 0 } }), fakeBedrock({ usage: { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 1e6, cacheWriteInputTokens: 1e6 } }), { models: [BR] });
  assert.strictEqual(cached.spend.spent, 4);
  // The worst case of a Bedrock call is reserved before it is sent: 16,000 output tokens at $62.50 per million is $1.
  const tight = fakeBedrock();
  const stopped = await runBoth(fakeClient({ usage: { input_tokens: 0, output_tokens: 0 } }), tight, { models: [BR], prices: { ...BR_PRICES, [BR]: [0, 62.5], [OPUS]: [0, 0] }, maxUsd: 0.99 });
  assert.strictEqual(tight.calls.length, 0);
  assert.match(stopped.stopped, new RegExp(`stopped before a ${BR} call`));
  assert.strictEqual(stopped.summary[BR].pass, false);
});

test('a failed Bedrock call ends that model only, and a cancel still ends the run', async () => {
  const fail = (err) => fakeBedrock({ onCall: () => { throw err; } });
  const denied = Object.assign(new Error('You do not have access to the model.'), { name: 'AccessDeniedException', $metadata: { httpStatusCode: 403 } });
  const noCreds = Object.assign(new Error('Could not load credentials from any providers'), { name: 'CredentialsProviderError' });
  for (const [err, message] of [
    [denied, 'Amazon Bedrock error (status 403): AccessDeniedException: You do not have access to the model.'],
    [noCreds, 'Amazon Bedrock error: CredentialsProviderError: Could not load credentials from any providers'],
  ]) {
    const bedrock = fail(err);
    const r = await runBoth(fakeClient(), bedrock, { models: [BR, HAIKU] });
    assert.strictEqual(bedrock.calls.length, 1, err.name); // the model ends at its first failure
    assert.deepStrictEqual(r.results[BR].errors, [{ pair: 'A', run: 1, step: 'expand', message }]);
    assert.deepStrictEqual([r.stopped, r.summary[BR].complete, r.summary[HAIKU].pass], [null, false, true], err.name);
  }
  // A cancel during a Bedrock call stops the whole run.
  const ac = new AbortController();
  const aborting = fakeBedrock({ onCall: () => { ac.abort(); throw Object.assign(new Error('Request aborted'), { name: 'AbortError' }); } });
  const r = await runBoth(fakeClient(), aborting, { models: [BR, HAIKU], signal: ac.signal });
  assert.strictEqual(r.stopped, 'stopped by a cancel or timeout signal');
  assert.strictEqual(r.summary[HAIKU].pass, false);
});

test('the judge must be a Claude model, and runE1 needs a Bedrock client for a bedrock: model', async () => {
  await assert.rejects(runBoth(fakeClient(), fakeBedrock(), { judge: BR }), /the judge must be a Claude model on the Claude API/);
  await assert.rejects(runBoth(fakeClient(), null), /no Amazon Bedrock client was given/);
  assert.throws(() => e1.parseArgs(['--models', HAIKU, '--judge', BR, '--price', `${BR}=1,2`]), /--judge must be a Claude model on the Claude API; bedrock:amazon\.example-v1:0 is on Amazon Bedrock/);
  const client = fakeClient();
  const bedrock = fakeBedrock();
  const m = await runMain(['--models', HAIKU, '--judge', BR, '--price', `${BR}=1,2`, '--aws-region', 'us-east-1'], client, { bedrock });
  assert.strictEqual(m.code, 2);
  assert.match(m.lines.join('\n'), /--judge must be a Claude model/);
  assert.strictEqual(client.calls.length + bedrock.calls.length, 0);
});

test('a bedrock: model with no price, no region, or a malformed id exits 2 before any call', async () => {
  const client = fakeClient();
  const bedrock = fakeBedrock();
  const noPrice = await runMain(['--models', `${HAIKU},${BR}`, '--aws-region', 'us-east-1'], client, { bedrock });
  assert.strictEqual(noPrice.code, 2);
  assert.match(noPrice.lines[0], /^no price known for bedrock:amazon\.example-v1:0: a model on Amazon Bedrock has no built-in price\. Pass --price bedrock:amazon\.example-v1:0=<input>,<output> in US dollars per million tokens/);
  const noRegion = await runMain(['--models', BR, '--price', `${BR}=1,2`], client, { bedrock });
  assert.strictEqual(noRegion.code, 2);
  assert.match(noRegion.lines[0], /needs an AWS Region: pass --aws-region or set AWS_REGION/);
  for (const bad of ['bedrock:', 'bedrock:a|b', 'bedrock:a b']) {
    assert.throws(() => e1.parseArgs(['--models', bad, '--aws-region', 'us-east-1']), /write a model on Amazon Bedrock as bedrock:<model-id>/, bad);
  }
  assert.throws(() => e1.parseArgs(['--models', HAIKU, '--aws-region', 'us east']), /--aws-region must be an AWS Region name/);
  assert.strictEqual(client.calls.length + bedrock.calls.length, 0);
  // The region comes from --aws-region, or else from AWS_REGION. A dry run needs none.
  assert.strictEqual(e1.parseArgs(['--models', BR, '--price', `${BR}=1,2`], { AWS_REGION: 'eu-west-1' }).awsRegion, 'eu-west-1');
  assert.strictEqual(e1.parseArgs(['--models', BR, '--price', `${BR}=1,2`, '--aws-region', 'us-west-2'], { AWS_REGION: 'eu-west-1' }).awsRegion, 'us-west-2');
  assert.strictEqual(e1.parseArgs(['--models', BR, '--price', `${BR}=1,2`, '--dry-run'], {}).awsRegion, null);
  assert.throws(() => e1.parseArgs(['--models', BR, '--price', `${BR}=1,2`], {}), /needs an AWS Region/);
});

test('--price takes <input>,<output> or <input>:<output>, keeps the colons of a Bedrock id, overrides the table, and counts in the plan', () => {
  const o = e1.parseArgs(['--models', `${HAIKU},${BR}`, '--price', `${BR}=0.25,1.5`, '--price', `${HAIKU}=1:4`, '--price', `${BR}=0.5,2`, '--dry-run'], {});
  assert.deepStrictEqual(o.prices[BR], [0.5, 2]); // the last value wins
  assert.deepStrictEqual(o.prices[HAIKU], [1, 4]);
  assert.deepStrictEqual(o.prices[OPUS], e1.PRICES[OPUS]);
  assert.deepStrictEqual(o.pricesSupplied, [BR, HAIKU]);
  assert.deepStrictEqual(e1.parseArgs(['--models', HAIKU]).pricesSupplied, []);
  assert.deepStrictEqual(e1.PRICES[HAIKU], [0.1, 0.5]); // the table itself is unchanged
  for (const bad of [`${BR}=1`, `${BR}=1,2,3`, `${BR}=-1,2`, `${BR}=1;2`, '=1,2', `${BR} =1,2`]) {
    assert.throws(() => e1.parseArgs(['--models', HAIKU, '--price', bad]), /--price must look like <model>=<input>,<output>/, bad);
  }
  // The worst case uses the supplied price.
  const cheap = e1.worstCase(PAIRS, [BR], OPUS, { ...e1.PRICES, [BR]: [0, 0] }).usd;
  const dear = e1.worstCase(PAIRS, [BR], OPUS, { ...e1.PRICES, [BR]: [0, 62.5] }).usd;
  assert.ok(Math.abs(dear - cheap - 2) < 1e-9, `${dear} - ${cheap}`); // 2 expansions at $1 each
  const cli = spawnSync(process.execPath, [SCRIPT, '--models', `${HAIKU},${BR}`, '--price', `${BR}=0.5,2`, '--dry-run'], { encoding: 'utf8' });
  assert.strictEqual(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /E1 plan: 10 pairs, 2 model\(s\) under test, 1 expansion\(s\) per pair, judge claude-opus-5-5, 50 calls\./);
  assert.match(cli.stdout, /^Prices supplied with --price, in US dollars per million input and output tokens: bedrock:amazon\.example-v1:0 0\.5 and 2\.$/m);
  const help = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' }).stdout;
  assert.match(help, /--price <id>=<in>,<out> +US dollars per million input and output tokens/);
  assert.match(help, /--aws-region <r> +AWS Region for bedrock: models \(default: the AWS_REGION variable\)/);
  assert.match(help, /bedrock:<model-id> calls a\n +model on Amazon Bedrock/);
});

test('safeName replaces the characters that are not safe in a file name, and shortens a long name with a hash', () => {
  assert.strictEqual(e1.safeName(`${HAIKU}+${BR}`), 'claude-haiku-5-5+bedrock_amazon.example-v1_0');
  assert.strictEqual(e1.safeName('bedrock:arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.example-v1:0'), 'bedrock_arn_aws_bedrock_us-east-1_123456789012_inference-profile_us.example-v1_0');
  assert.strictEqual(e1.safeName('a\\b c*?"<>|'), 'a_b_c______');
  const long = `bedrock:${'x'.repeat(300)}`;
  const short = e1.safeName(long);
  assert.strictEqual(short.length, 120);
  assert.match(short, /^bedrock_x+-[0-9a-f]{12}$/);
  assert.notStrictEqual(short, e1.safeName(`${long}y`));
  for (const s of [short, e1.safeName(`${HAIKU}+${BR}`)]) assert.match(s, /^[\w.+-]+$/);
});

test('safeName keeps 107 characters of a long models part and adds the first 12 hex characters of its sha256, as evals/README.md says', () => {
  const models = [HAIKU, `bedrock:arn:aws:bedrock:us-east-1:123456789012:inference-profile/${'x'.repeat(120)}`].join('+');
  const safe = models.replace(/[^\w.+-]/g, '_');
  const hash = require('node:crypto').createHash('sha256').update(models).digest('hex').slice(0, 12);
  assert.strictEqual(e1.safeName(models), `${safe.slice(0, 107)}-${hash}`);
  assert.strictEqual(e1.safeName(safe.slice(0, 120)), safe.slice(0, 120));
  assert.strictEqual(e1.safeName('x'.repeat(300)).length, 120);
  const readme = fs.readFileSync(path.join(ROOT, 'evals', 'README.md'), 'utf8');
  const section = (title) => {
    const start = readme.indexOf(title);
    assert.ok(start >= 0, title);
    const end = readme.indexOf('\n#', start + title.length);
    return readme.slice(start, end < 0 ? undefined : end);
  };
  const results = section('### Result files');
  assert.match(results, /longer than 120 characters/);
  assert.match(results, /first 107 characters/);
  assert.match(results, /first 12 hex characters of the sha256/);
  assert.match(section('**Naming.**'), /longer than 120 characters is shortened \(see \[Result files\]\(#result-files\)\)/);
});

test('main: 1 Claude model and 1 model on Bedrock, with stand-in clients, write the full ids, the prices, and the region', async () => {
  const pairs = JSON.parse(fs.readFileSync(FIXTURES, 'utf8'));
  const bedrock = fakeBedrock({ textFor: () => `An English rewrite by ${BR}.` });
  const client = fixtureClient();
  const r = await runMain(['--models', `${HAIKU},${BR}`, '--price', `${BR}=0.5,2`, '--aws-region', 'us-east-1', '--atoms', ATOMS_FILE], client, {
    bedrock,
    loadBedrock: () => {
      throw new Error('the AWS SDK must not be loaded when a Bedrock client is given');
    },
  });
  assert.strictEqual(r.code, 0, r.lines.join('\n'));
  assert.strictEqual(bedrock.calls.length, pairs.length);
  assert.ok(client.calls.every((c) => c.model !== BR));
  // The file names are safe, and the files keep the full id.
  assert.strictEqual(r.files.length, 2);
  for (const f of r.files) assert.match(f, /^\d{4}-\d\d-\d\d-\d{6}Z-e1-claude-haiku-5-5\+bedrock_amazon\.example-v1_0\.(md|json)$/);
  const json = jsonOf(r);
  assert.deepStrictEqual(json.models, [HAIKU, BR]);
  assert.deepStrictEqual(Object.keys(json.results), [HAIKU, BR]);
  assert.deepStrictEqual(Object.keys(json.summary), [HAIKU, BR]);
  assert.strictEqual(json.summary[BR].pass, true);
  assert.deepStrictEqual(json.meta.prices, { [HAIKU]: e1.PRICES[HAIKU], [BR]: [0.5, 2], [OPUS]: e1.PRICES[OPUS] });
  assert.deepStrictEqual(json.meta.pricesSupplied, [BR]);
  assert.strictEqual(json.meta.awsRegion, 'us-east-1');
  // The report names the Bedrock model, its region, and the price the person running it supplied.
  const md = r.summary;
  assert.match(md, /^\| Models under test \| `claude-haiku-5-5`, `bedrock:amazon\.example-v1:0` \|$/m);
  assert.match(md, /^\| Amazon Bedrock \| `bedrock:amazon\.example-v1:0` called through the Converse API in region `us-east-1` \|$/m);
  assert.match(md, /^\| Price of `bedrock:amazon\.example-v1:0` \| \$0\.5 input, \$2 output per million tokens, supplied with `--price` by the person who ran it \|$/m);
  assert.doesNotMatch(md, /Price of `claude/);
  assert.match(section(md, '## Results'), /^\| `bedrock:amazon\.example-v1:0` \| /m);
  const notes = section(md, '## Notes');
  assert.match(notes, /- `bedrock:amazon\.example-v1:0` was called through Amazon Bedrock and judged by `claude-opus-5-5`, a Claude model\./);
  assert.match(notes, /the prices supplied with `--price` that are listed above\./);
  assertTables(md, 'bedrock run');
  // A run with Claude models only has none of these rows and no region in its meta.
  const plain = await runMain(['--models', HAIKU, '--atoms', ATOMS_FILE], fixtureClient());
  assert.doesNotMatch(plain.summary, /Amazon Bedrock|Price of|supplied with/);
  assert.deepStrictEqual([jsonOf(plain).meta.pricesSupplied, jsonOf(plain).meta.awsRegion], [[], undefined]);
});

test('the AWS SDK is loaded only for a run with a model on Bedrock', async () => {
  // Loading the harness loads no AWS package.
  const loaded = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(SCRIPT)}); console.log(Object.keys(require.cache).filter((f) => f.includes('@aws-sdk')).length);`], { encoding: 'utf8' });
  assert.strictEqual(loaded.stdout.trim(), '0', loaded.stderr);
  // A full run with Claude models only, in a process where any AWS package throws on load.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-lazy-'));
  const child = path.join(dir, 'child.js');
  fs.writeFileSync(
    child,
    [
      "const Module = require('node:module');",
      'const load = Module._load;',
      "Module._load = function (request, ...rest) { if (request.startsWith('@aws-sdk/')) throw new Error(`loaded ${request}`); return load.call(this, request, ...rest); };",
      `const e1 = require(${JSON.stringify(SCRIPT)});`,
      'const reply = (text) => ({ content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } });',
      'const client = { messages: { async create(p) {',
      '  const user = p.messages[0].content;',
      '  if (p.system.startsWith("You check whether")) {',
      '    const ids = [...user.matchAll(/^(\\d+)\\. \\[/gm)].map((m) => Number(m[1]));',
      '    return reply(JSON.stringify({ verdicts: ids.map((id) => ({ id, verdict: "present", strength: "none", evidence: "An English rewrite" })), additions: [] }));',
      '  }',
      '  return reply("An English rewrite.");',
      '} } };',
      `e1.main(['--models', '${HAIKU}', '--only', 'S1', '--atoms', ${JSON.stringify(ATOMS_FILE)}, '--out', ${JSON.stringify(dir)}], { client }).then((code) => {`,
      "  console.log(`exit ${code} aws ${Object.keys(require.cache).filter((f) => f.includes('@aws-sdk')).length}`);",
      '});',
    ].join('\n'),
  );
  const r = spawnSync(process.execPath, [child], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /^exit 0 aws 0$/m, r.stdout + r.stderr);
  // In process: a run with Claude models only never calls the loader, and a run with a Bedrock model
  // and no client given calls it once, with the region.
  let loads = 0;
  const throwing = () => {
    loads += 1;
    throw new Error('not here');
  };
  assert.strictEqual((await runMain(['--models', HAIKU, '--atoms', ATOMS_FILE], fixtureClient(), { loadBedrock: throwing })).code, 0);
  assert.strictEqual(loads, 0);
  const sent = [];
  const fakeSdk = {
    BedrockRuntimeClient: class {
      constructor(config) {
        this.config = config;
        sent.push(['client', config]);
      }
      async send(command, options) {
        sent.push(['send', command.input, options]);
        return { output: { message: { content: [{ text: 'An English rewrite by the Bedrock model.' }] } }, stopReason: 'end_turn', usage: { inputTokens: 1, outputTokens: 1 } };
      }
    },
    ConverseCommand: class {
      constructor(input) {
        this.input = input;
      }
    },
  };
  const viaSdk = await runMain(['--models', BR, '--only', 'S1', '--price', `${BR}=1,2`, '--aws-region', 'ap-south-1', '--atoms', ATOMS_FILE], fixtureClient(), {
    loadBedrock: () => {
      loads += 1;
      return fakeSdk;
    },
  });
  assert.strictEqual(viaSdk.code, 0, viaSdk.lines.join('\n'));
  assert.strictEqual(loads, 1);
  assert.deepStrictEqual(sent[0], ['client', { region: 'ap-south-1' }]);
  assert.strictEqual(sent[1][0], 'send');
  assert.strictEqual(sent[1][1].modelId, 'amazon.example-v1:0');
  assert.ok(sent[1][2].abortSignal instanceof AbortSignal);
  // A loader that fails exits 2 with a message that names the package.
  const failed = await runMain(['--models', BR, '--price', `${BR}=1,2`, '--aws-region', 'us-east-1'], fixtureClient(), { loadBedrock: throwing });
  assert.strictEqual(failed.code, 2);
  assert.match(failed.lines.join('\n'), /cannot load @aws-sdk\/client-bedrock-runtime/);
  // The real package builds a client without a network call or credentials.
  const real = e1.makeBedrockClient('us-east-1');
  assert.deepStrictEqual([real.region, typeof real.converse], ['us-east-1', 'function']);
  const { ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');
  assert.deepStrictEqual(new ConverseCommand(bedrockInput()).input, bedrockInput());
});
const bedrockInput = () => ({ modelId: 'amazon.example-v1:0', system: [{ text: 's' }], messages: [{ role: 'user', content: [{ text: 'u' }] }], inferenceConfig: { maxTokens: 16000 } });

const stepNamed = (yml, start) => workflowSteps(yml).find((s) => s.startsWith(start));
const CHECK_STEP = '      - name: Check the Amazon Bedrock settings';
const AWS_STEP = '      - name: Configure AWS credentials for Amazon Bedrock';
const FIND_STEP = '      - name: Find the models on Amazon Bedrock';

test('the workflow takes aws_region and prices, checks the Bedrock settings early, and assumes the role only for a bedrock: model', () => {
  const yml = fs.readFileSync(WORKFLOW, 'utf8');
  const input = (name) => new RegExp(`^      ${name}:\\n((?:        .*\\n)+)`, 'm').exec(yml)[1];
  for (const name of ['aws_region', 'prices']) {
    assert.match(input(name), /^ {8}required: false$/m, name);
    assert.match(input(name), /^ {8}default: ''$/m, name);
  }
  const steps = workflowSteps(yml);
  const at = (start) => steps.findIndex((s) => s.startsWith(start));
  const install = steps.findIndex((s) => s.includes('run: npm ci'));
  const check = at(CHECK_STEP);
  const aws = at(AWS_STEP);
  const harness = at('      - name: Run E1');
  assert.ok(check > 0 && check < install && aws > install && aws < harness, `check ${check}, npm ci ${install}, aws ${aws}, harness ${harness}`);
  // Both steps run only when the step that applies the harness's rule found a model on Bedrock.
  const find = at(FIND_STEP);
  assert.ok(find > 0 && find < check, `find ${find}, check ${check}`);
  assert.match(steps[find], /^ {8}id: models$/m);
  for (const i of [check, aws]) assert.match(steps[i], /^ {8}if: steps\.models\.outputs\.bedrock == 'true'$/m);
  assert.doesNotMatch(yml, /contains\(inputs\.models/);
  // The check names what to set, and reads the variable and the input through the environment.
  assert.match(steps[check], /^ {10}ROLE: \$\{\{ vars\.AWS_ROLE_ARN \}\}$/m);
  assert.match(steps[check], /^ {10}REGION: \$\{\{ inputs\.aws_region \}\}$/m);
  const checkScript = runScript(steps[check]);
  assert.doesNotMatch(checkScript, /\$\{\{/);
  assert.match(checkScript, /::error::.*repository variable named AWS_ROLE_ARN/);
  assert.match(checkScript, /::error::.*aws_region input/);
  // The action is pinned to its major tag, assumes the role from the variable, and keeps the
  // credentials out of the job environment.
  assert.match(steps[aws], /^ {8}id: aws$/m);
  assert.match(steps[aws], /^ {8}uses: aws-actions\/configure-aws-credentials@v6$/m);
  assert.match(steps[aws], /^ {10}role-to-assume: \$\{\{ vars\.AWS_ROLE_ARN \}\}$/m);
  assert.match(steps[aws], /^ {10}aws-region: \$\{\{ inputs\.aws_region \}\}$/m);
  assert.match(steps[aws], /^ {10}output-credentials: true$/m);
  assert.match(steps[aws], /^ {10}output-env-credentials: false$/m);
  // The credentials reach the harness step only.
  for (const key of ['aws-access-key-id', 'aws-secret-access-key', 'aws-session-token']) {
    const lines = yml.split('\n').filter((l) => l.includes(`steps.aws.outputs.${key}`));
    assert.strictEqual(lines.length, 1, key);
    assert.ok(steps[harness].includes(lines[0]), key);
  }
  assert.match(steps[harness], /^ {10}AWS_SECRET_ACCESS_KEY: \$\{\{ steps\.aws\.outputs\.aws-secret-access-key \}\}$/m);
  assert.match(steps[harness], /^ {10}PRICES: \$\{\{ inputs\.prices \}\}$/m);
  assert.strictEqual(yml.split('\n').filter((l) => l.includes('inputs.prices')).length, 1);
  assert.strictEqual((yml.match(/id-token: write/g) || []).length, 1);
});

test('the workflow finds a model on Bedrock by the same rule as the harness', (t) => {
  if (spawnSync('bash', ['--version']).status !== 0) {
    t.skip('bash is not installed');
    return;
  }
  const step = stepNamed(fs.readFileSync(WORKFLOW, 'utf8'), FIND_STEP);
  assert.match(step, /^ {10}MODELS: \$\{\{ inputs\.models \}\}$/m);
  const script = runScript(step);
  assert.doesNotMatch(script, /\$\{\{/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-find-'));
  const scriptFile = path.join(dir, 'find.sh');
  fs.writeFileSync(scriptFile, script);
  const found = (models) => {
    const out = path.join(dir, 'output');
    fs.writeFileSync(out, '');
    const r = spawnSync('bash', [scriptFile], { cwd: dir, encoding: 'utf8', env: { PATH: process.env.PATH, MODELS: models, GITHUB_OUTPUT: out } });
    assert.strictEqual(r.status, 0, r.stderr);
    const lines = fs.readFileSync(out, 'utf8').split('\n').filter(Boolean);
    assert.strictEqual(lines.length, 1, models);
    return /^bedrock=(true|false)$/.exec(lines[0])[1] === 'true';
  };
  // The harness's rule: split at commas, trim each id, and an id is on Bedrock when it starts with bedrock:.
  const harness = (models) => models.split(',').map((x) => x.trim()).filter(Boolean).some(e1.isBedrock);
  const cases = [
    [HAIKU, false],
    [BR, true],
    [`${HAIKU},${BR}`, true],
    [`${HAIKU}, ${BR}`, true],
    [`${HAIKU},\t${BR}`, true],
    [`${HAIKU},\n${BR}`, true],
    [`${BR},${HAIKU}`, true],
    ['Bedrock:amazon.example-v1:0', false],
    ['BEDROCK:amazon.example-v1:0', false],
    [`${HAIKU},Bedrock:amazon.example-v1:0`, false],
    ['claude-bedrock:x', false],
    [`${HAIKU}-bedrock:x`, false],
    [`x bedrock:y`, false],
    ['', false],
    [',,', false],
    [`${HAIKU},`, false],
  ];
  for (const [models, expected] of cases) {
    assert.strictEqual(harness(models), expected, `harness: ${JSON.stringify(models)}`);
    assert.strictEqual(found(models), expected, `workflow: ${JSON.stringify(models)}`);
  }
  // The input reaches the script as data, so command text in it is not run.
  assert.strictEqual(found('$(touch pwned),`touch pwned`'), false);
  assert.ok(!fs.existsSync(path.join(dir, 'pwned')));
});

test('the harness step passes each word of the prices input as 1 --price value and runs nothing in it', (t) => {
  if (spawnSync('bash', ['--version']).status !== 0) {
    t.skip('bash is not installed');
    return;
  }
  const script = runScript(stepNamed(fs.readFileSync(WORKFLOW, 'utf8'), '      - name: Run E1'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-args-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  // A stand-in node that writes each argument on its own line.
  fs.writeFileSync(path.join(bin, 'node'), '#!/bin/bash\nprintf \'%s\\n\' "$@"\n', { mode: 0o755 });
  const scriptFile = path.join(dir, 'harness.sh');
  fs.writeFileSync(scriptFile, script);
  const args = (extra) => {
    const env = {
      PATH: `${bin}:${process.env.PATH}`,
      ANTHROPIC_API_KEY: 'not-a-key',
      MODELS: `${HAIKU},${BR}`,
      JUDGE: OPUS,
      MAX_USD: '20',
      RUNS: '1',
      PAIRS: 'fixtures/pairs.json',
      OUT: 'out',
      ONLY: '',
      ATOMS: '',
      PRICES: '',
      AWS_REGION: '',
      ...extra,
    };
    const r = spawnSync('bash', ['-e', scriptFile], { cwd: dir, encoding: 'utf8', env });
    assert.strictEqual(r.status, 0, r.stderr);
    return r.stdout.trim().split('\n');
  };
  const base = ['tools/eval-e1.js', '--models', `${HAIKU},${BR}`, '--judge', OPUS, '--max-usd', '20', '--runs', '1', '--pairs', 'fixtures/pairs.json', '--out', 'out'];
  assert.deepStrictEqual(args({}), base);
  const marker = path.join(dir, 'ran');
  assert.deepStrictEqual(args({ PRICES: `  ${BR}=0.5,2   x=1:2 $(touch ${marker}) * `, AWS_REGION: 'us-east-1' }), [
    ...base,
    '--aws-region',
    'us-east-1',
    '--price',
    `${BR}=0.5,2`,
    '--price',
    'x=1:2',
    '--price',
    '$(touch',
    '--price',
    `${marker})`,
    '--price',
    '*',
  ]);
  assert.ok(!fs.existsSync(marker), 'a command in the prices input ran');
});

test('the save step unsets every AWS_ variable and the OIDC request variables before it does anything else', (t) => {
  if (spawnSync('bash', ['--version']).status !== 0) {
    t.skip('bash is not installed');
    return;
  }
  const script = runScript(stepNamed(fs.readFileSync(WORKFLOW, 'utf8'), SAVE_STEP));
  const lines = script.split('\n');
  assert.strictEqual(lines[0], 'set -euo pipefail');
  assert.strictEqual(lines[1], "unset $(compgen -e | grep -E '^(AWS_|ACTIONS_ID_TOKEN_REQUEST_)' || true)");
  const env = {
    PATH: process.env.PATH,
    AWS_ACCESS_KEY_ID: 'a',
    AWS_SECRET_ACCESS_KEY: 'b',
    AWS_SESSION_TOKEN: 'c',
    AWS_REGION: 'us-east-1',
    AWS_DEFAULT_REGION: 'us-east-1',
    AWS_PROFILE: 'p',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'd',
    ACTIONS_ID_TOKEN_REQUEST_URL: 'https://example.invalid',
    GH_TOKEN: 'kept',
  };
  const r = spawnSync('bash', ['-c', `${lines.slice(0, 2).join('\n')}\nenv`], { encoding: 'utf8', env });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /^(AWS_|ACTIONS_ID_TOKEN_REQUEST_)/m);
  assert.match(r.stdout, /^GH_TOKEN=kept$/m);
  // With no such variable set, the line does nothing and does not fail.
  const none = spawnSync('bash', ['-c', `${lines.slice(0, 2).join('\n')}\necho ok`], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.deepStrictEqual([none.status, none.stdout.trim()], [0, 'ok']);
});
