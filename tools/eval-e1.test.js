'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const e1 = require('./eval-e1.js');

const SCRIPT = path.join(__dirname, 'eval-e1.js');
const FIXTURES = path.join(__dirname, '..', 'fixtures', 'pairs.json');
const HAIKU = 'claude-haiku-5-5';
const SONNET = 'claude-sonnet-5-5';
const OPUS = 'claude-opus-5-5';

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
const note = (p) => `<note>\n${p.laconic}\n</note>`;
const pairOfNote = (user) => PAIRS.find((p) => user === note(p));
// What the stand-in expander writes: a marker that names the model and the pair, and no Laconic text.
const marker = (model, pair) => `Rewrite by ${model} of pair ${pair.id}.`;

// A stand-in for the SDK client. It answers by the system prompt it is sent and records every request.
function fakeClient({ verdictFor = () => 'present', modalFor = () => 'kept', additions = [], atoms = ATOMS, evidence = 'Rewrite by', usage, onCall } = {}) {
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
          const ids = [...user.matchAll(/^(\d+)\. \[/gm)].map((m) => Number(m[1]));
          return reply(
            JSON.stringify({
              verdicts: ids.map((id) => ({ id, verdict: verdictFor(id, user), modal: modalFor(id, user), evidence })),
              additions,
            }),
          );
        }
        return reply(marker(params.model, pairOfNote(user)));
      },
    },
  };
}

const isExpand = (c) => c.system === e1.EXPAND_SYSTEM;
const isJudge = (c) => c.system.startsWith('You check whether');
const expandsPairB = (p) => isExpand(p) && p.messages[0].content === note(PAIRS[1]);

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
});

test('checkVerdicts needs exactly 1 valid verdict per known atom', () => {
  const atoms = [{ id: 1, kind: 'fact', text: 'a' }, { id: 2, kind: 'fact', text: 'b' }];
  const v = (id, verdict = 'present') => ({ id, verdict, modal: 'kept', evidence: 'e' });
  assert.strictEqual(e1.checkVerdicts({ verdicts: [v(1), v(2, 'missing')] }, atoms)[1].verdict, 'missing');
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1)] }, atoms), /no verdict for atom 2/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), v(1), v(2)] }, atoms), /2 verdicts for atom 1/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), v(2, 'fine')] }, atoms), /not valid/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), v(2), v(7)] }, atoms), /unknown atom 7/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), v('2')] }, atoms), /unknown atom 2/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [null, v(1), v(2)] }, atoms), /malformed verdict/);
  assert.throws(() => e1.checkVerdicts({}, atoms), e1.EvalError);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), { id: 2, verdict: 'present', evidence: 'e' }] }, atoms), /modal verdict for atom 2/);
  assert.throws(() => e1.checkVerdicts({ verdicts: [v(1), { ...v(2), modal: 'weaker' }] }, atoms), /modal verdict for atom 2/);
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

test('checkVerdicts records whether the strength was kept, and not for a missing atom', () => {
  const atoms = [{ id: 1, kind: 'fact', text: 'a' }, { id: 2, kind: 'fact', text: 'b' }, { id: 3, kind: 'fact', text: 'c' }];
  const out = e1.checkVerdicts(
    {
      verdicts: [
        { id: 1, verdict: 'present', modal: 'kept', evidence: 'e' },
        { id: 2, verdict: 'present', modal: 'changed', evidence: 'e' },
        { id: 3, verdict: 'missing', modal: 'changed', evidence: '' },
        { id: 4, verdict: 'changed', modal: 'changed', evidence: 'e' },
      ],
    },
    [...atoms, { id: 4, kind: 'fact', text: 'd' }],
  );
  assert.deepStrictEqual(out.map((a) => a.modal_kept), [true, false, null, false]);
  const s = e1.score(out.map((a) => ({ ...a, kind: 'fact' })));
  assert.strictEqual(s.modal_changes, 2);
});

test('a modal change is counted and does not change the pass bar', () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, kind: 'negation', verdict: 'present', modal_kept: i !== 0 }));
  const s = e1.score(rows);
  assert.deepStrictEqual([s.modal_changes, s.critical_failures, s.pass], [1, 0, true]);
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

test('runE1 reports modal changes, additions, and flagged atoms without failing the model', async () => {
  const atoms = {
    A: [ATOMS.A[0], { kind: 'number', modal: 'none', text: 'retry 3 times', quote: 'Retry three times.' }],
    B: [{ kind: 'fact', modal: 'must', text: 'use the search tool', quote: 'Use the search tool.' }],
  };
  const client = fakeClient({
    atoms,
    verdictFor: (id, user) => (user.includes('pair A') && id === 1 ? 'changed' : 'present'),
    modalFor: (id, user) => (user.includes('pair A') ? 'changed' : 'kept'),
    additions: [{ quote: 'Rewrite by', note: 'a new claim' }, { quote: 'not there', note: '' }, { quote: '', note: 'none' }],
  });
  const out = await run(client, { models: [HAIKU, SONNET] });
  const s = out.summary[HAIKU];
  // A changed atom still gets a strength verdict. The negation is a critical failure, so the model fails.
  assert.deepStrictEqual([s.modal_changes, s.additions, s.critical_failures, s.pass, s.pass_modal_counted], [2, 4, 1, false, false]);
  // The quote check runs against the original inside runE1.
  assert.deepStrictEqual(out.atomsByPair.A[1].flags, ['quote is not in the original']);
  assert.deepStrictEqual(out.atomsByPair.B[0].flags, ['modal is must but the quoted sentence has no such word']);
  assert.deepStrictEqual(out.results[HAIKU].pairs.A.judged.map((a) => a.modal_kept), [false, false]);
  assert.deepStrictEqual(out.results[HAIKU].pairs.A.additions, [
    { quote: 'Rewrite by', note: 'a new claim', quote_found: true },
    { quote: 'not there', note: '', quote_found: false },
  ]);
  // The judge is told each atom's strength.
  const judgeCall = client.calls.find((c) => isJudge(c) && c.messages[0].content.includes('pair A'));
  assert.match(judgeCall.messages[0].content, /^1\. \[negation; must\] never send email$/m);
  assert.match(judgeCall.messages[0].content, /^2\. \[number; no modal\] retry 3 times$/m);
  const report = e1.renderReport(out, META);
  assert.match(report, /\| \`claude-haiku-5-5\` \| 3 \| 2 \(66\.7%\) \| 1 \| 0 \| 1 \| 2 \| 4 \| 0 \| 0 critical; >= 98% all \| no \| no \|/);
  const section = (h) => report.slice(report.indexOf(h), report.indexOf('\n## ', report.indexOf(h) + 4));
  const modal = section('## Modal changes');
  assert.match(modal, /\| \`claude-haiku-5-5\` \| A \| 1 \| negation \| must \| never send email \| Rewrite by \|/);
  assert.match(modal, /\| \`claude-sonnet-5-5\` \| A \| 2 \| number \| no modal \| retry 3 times \| Rewrite by \|/);
  assert.strictEqual(modal.split('\n').filter((l) => l.startsWith('| `claude')).length, 4);
  const added = section('## Possible additions');
  assert.match(added, /\| \`claude-haiku-5-5\` \| A \| Rewrite by \| a new claim \| yes \| \|/);
  assert.match(added, /\| \`claude-sonnet-5-5\` \| B \| not there \| \(none\) \| no \| \|/);
  assert.strictEqual(added.split('\n').filter((l) => l.startsWith('| `claude')).length, 8);
  const flagged = section('## Atoms to check');
  assert.match(flagged, /\| A \| 2 \| number \| no modal \| retry 3 times \| Retry three times\. \| quote is not in the original \| \|/);
  assert.match(flagged, /\| B \| 1 \| fact \| must \| use the search tool \| Use the search tool\. \| modal is must but the quoted sentence has no such word \| \|/);
  // Every changed-strength row and every flagged atom's row is in the human check.
  const check = report.slice(report.indexOf('## Human check'));
  assert.match(check, /These 6 of 6 judgments/);
  assert.match(check, /\| A \| 1 \| negation \| never send email \| changed \| changed \|/);
  assert.match(check, /\| B \| 1 \| fact \| use the search tool \| present \| kept \|/);
});

test('a modal change alone keeps the pass bar and fails the stricter reading', async () => {
  const out = await run(fakeClient({ modalFor: (id, user) => (user.includes('pair B') ? 'changed' : 'kept') }));
  const s = out.summary[HAIKU];
  assert.deepStrictEqual([s.modal_changes, s.pass, s.pass_modal_counted], [1, true, false]);
  assert.match(e1.renderReport(out, META), /\| 0 \| 1 \| 0 \| 0 \| 0 critical; >= 98% all \| yes \| no \|/);
  const clean = await run(fakeClient());
  assert.strictEqual(clean.summary[HAIKU].pass_modal_counted, true);
});

test('a missing atom has no strength verdict and is not listed as a modal change', async () => {
  const out = await run(fakeClient({ verdictFor: (id, user) => (user.includes('pair B') ? 'missing' : 'present'), modalFor: () => 'changed' }));
  assert.strictEqual(out.results[HAIKU].pairs.B.judged[0].modal_kept, null);
  assert.strictEqual(out.summary[HAIKU].modal_changes, 2);
  const report = e1.renderReport(out, META);
  const modal = report.slice(report.indexOf('## Modal changes'), report.indexOf('## Human check'));
  assert.ok(!/\| B \| 1 \|/.test(modal.slice(0, modal.indexOf('\n## ', 4))));
  assert.match(report.slice(report.indexOf('## Human check')), /\| B \| 1 \| fact \| use the search tool \| missing \| n\/a \|/);
});

test('a report made from a result file without strength verdicts says they were not judged', () => {
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'evals', 'results', '2026-12-21-020436Z-e1-claude-sonnet-5-5+claude-haiku-5-5.json'), 'utf8'));
  const report = e1.renderReport(old, { ...old.meta });
  assert.match(report, /\| 101 \(99\.0%\) \| 1 \| 0 \| 0 \| not judged \| not judged \| 0 \| 0 critical; >= 98% all \| yes \| not judged \|/);
  assert.match(report, /These 42 of 204 judgments/);
  assert.match(report.slice(report.indexOf('## Human check')), /\| present \| not judged \|/);
  for (const h of ['## Modal changes', '## Possible additions', '## Atoms to check']) assert.ok(!report.includes(h), h);
});

test('a clean run has no modal, additions, or atom-check section', async () => {
  const report = e1.renderReport(await run(fakeClient()), META);
  for (const h of ['## Modal changes', '## Possible additions', '## Atoms to check']) assert.ok(!report.includes(h), h);
});

test('a judge reply without an additions list is an error for that pair', async () => {
  const client = fakeClient({
    onCall: (p, reply) =>
      isJudge(p) && p.messages[0].content.includes('pair B')
        ? reply(JSON.stringify({ verdicts: [{ id: 1, verdict: 'present', modal: 'kept', evidence: 'Rewrite by' }] }))
        : null,
  });
  const out = await run(client);
  assert.deepStrictEqual(out.results[HAIKU].errors.map((e) => [e.pair, e.step]), [['B', 'judge']]);
  assert.strictEqual(out.summary[HAIKU].pass, false);
});

test('checkVerdicts flags a present verdict whose quote is not in the expansion', () => {
  const atoms = [{ id: 1, kind: 'fact', text: 'a' }];
  const found = (verdict, evidence, expansion) =>
    e1.checkVerdicts({ verdicts: [{ id: 1, verdict, modal: 'kept', evidence }] }, atoms, expansion)[0].evidence_found;
  const text = 'You must never send email, and you should retry 3 times.';
  assert.strictEqual(found('present', 'never send email', text), true);
  assert.strictEqual(found('present', '"Never send  email,"', text), true); // case, quotes, spacing, punctuation
  assert.strictEqual(found('present', 'never send email ... retry 3 times', text), true); // an elided quote
  assert.strictEqual(found('present', 'never send letters', text), false);
  assert.strictEqual(found('present', '', text), false);
  assert.strictEqual(found('missing', '', text), true); // only present verdicts need a quote
  assert.strictEqual(found('present', 'anything', undefined), true); // no expansion given: not checked
});

test('isCopy spots an expansion that repeats the note', () => {
  const laconic = 'never send email to customers\nretry 3 times before failing';
  assert.strictEqual(e1.isCopy(laconic, laconic), true);
  assert.strictEqual(e1.isCopy(laconic, 'Never send email to customers. Retry 3 times before failing.'), true);
  assert.strictEqual(e1.isCopy('write essay', ' Write  Essay '), true);
  assert.strictEqual(e1.isCopy(laconic, 'You must not email customers, and you should try 3 times before you give up.'), false);
  for (const p of JSON.parse(fs.readFileSync(FIXTURES, 'utf8'))) {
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
});

test('runE1 fails a model when the judge marks a critical atom changed', async () => {
  const r = await run(fakeClient({ verdictFor: (id, user) => (user.includes('retry 3 times') && id === 2 ? 'changed' : 'present') }));
  const s = r.summary[HAIKU];
  assert.deepStrictEqual([s.critical_failures, s.pass], [1, false]);
  assert.strictEqual(r.results[HAIKU].pairs.A.score.pass, false);
  assert.strictEqual(r.results[HAIKU].pairs.B.score.pass, true);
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

test('the expander gets only the note and no spec rule; the judge gets the expansion and never the Laconic or English text', async () => {
  const client = fakeClient();
  await run(client);
  const expands = client.calls.filter(isExpand);
  assert.deepStrictEqual(expands.map((c) => c.messages[0].content), PAIRS.map(note));
  for (const c of expands) {
    assert.strictEqual(c.model, HAIKU);
    assert.strictEqual(c.output_config, undefined);
    assert.doesNotMatch(c.system, /Laconic|glue|modal|why:|key: value/);
  }
  const judges = client.calls.filter(isJudge);
  assert.strictEqual(judges.length, 2);
  judges.forEach((c, i) => {
    const content = c.messages[0].content;
    assert.ok(content.endsWith(`Rewritten text:\n${marker(HAIKU, PAIRS[i])}`), content);
    for (const p of PAIRS) {
      assert.ok(!content.includes(p.laconic), 'Laconic text reached the judge');
      assert.ok(!content.includes(p.english), 'English original reached the judge');
    }
  });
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
  assert.match(report, /Incomplete run\.\*\* stopped by an error \(API status 529\): overloaded\. A model with unscored pairs cannot pass/);
  assert.match(report, /incomplete \(0 of 2 pairs\)/);
});

test('a model the API rejects is skipped and the other models still run', async () => {
  for (const status of [400, 403, 404]) {
    const boom = Object.assign(new Error('model not available'), { status });
    const client = fakeClient({ onCall: (p) => { if (isExpand(p) && p.model === HAIKU) throw boom; } });
    const r = await run(client, { models: [HAIKU, SONNET] });
    assert.strictEqual(r.stopped, null, String(status));
    assert.deepStrictEqual(r.results[HAIKU].errors, [{ pair: 'A', step: 'expand', message: `API status ${status}: model not available` }]);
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
      assert.match(res.errors[0].message, /copied the note/);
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
  assert.match(report, /\| `claude-haiku-5-5` \| 3 \| 3 \(100\.0%\) \| 0 \| 0 \| 0 \| 0 \| 0 \| 3 \| 0 critical; >= 98% all \| yes \|/);
  assert.match(report, /These 3 of 3 judgments/);
  assert.match(report, /\| present \| kept \| words that are not in the expansion \| no \| \|/);
});

test('renderReport shows results, failures, errors, the human sample, and the self-judging note', async () => {
  const clean = e1.renderReport(await run(fakeClient()), META);
  assert.match(clean, /\| `claude-haiku-5-5` \| 3 \| 3 \(100\.0%\) \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 \| 0 critical; >= 98% all \| yes \|/);
  assert.match(clean, /The judge marked every atom present\./);
  assert.match(clean, /These 1 of 3 judgments/);
  assert.doesNotMatch(clean, /Incomplete run|Partial run|## Errors|judged its own/);

  const failing = e1.renderReport(await run(fakeClient({ verdictFor: () => 'missing' })), META);
  assert.match(failing, /\| 0 critical; >= 98% all \| no \|/);
  assert.match(failing, /\| `claude-haiku-5-5` \| A \| 1 \| negation \| missing \| never send email \|/);
  assert.match(failing, /These 3 of 3 judgments/);

  const refused = e1.renderReport(await run(fakeClient({ onCall: (p, reply) => (expandsPairB(p) ? reply('', { stop_reason: 'refusal' }) : null) })), META);
  assert.match(refused, /## Errors/);
  assert.match(refused, /\| `claude-haiku-5-5` \| B \| expand \| claude-haiku-5-5 stopped with refusal \|/);
  assert.match(refused, /incomplete \(1 of 2 pairs\)/);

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
  r.results[HAIKU].pairs.A.judged[0].text = 'wrap in <result> tags | a\\|b\nnext line';
  const out = e1.renderReport(r, META);
  const row = out.split('\n').find((l) => l.includes('wrap in'));
  assert.ok(row.includes('wrap in &lt;result&gt; tags \\| a\\\\\\|b next line'), row);
  const columns = (line) => line.replace(/\\\\/g, '').replace(/\\\|/g, '').split('|').length;
  const header = out.split('\n').find((l) => l.startsWith('| Model | Pair | Atom | Kind | Verdict'));
  assert.strictEqual(columns(row), columns(header));
});

test('parseArgs reads options and rejects bad ones', () => {
  const o = e1.parseArgs(['--models', `${HAIKU}, ${SONNET}`, '--judge', 'claude-fable-5-2', '--max-usd', '5', '--only', 'S1,S2', '--dry-run']);
  assert.deepStrictEqual(o.models, [HAIKU, SONNET]);
  assert.deepStrictEqual([o.judge, o.maxUsd, o.dryRun], ['claude-fable-5-2', 5, true]);
  assert.deepStrictEqual(o.only, ['S1', 'S2']);
  assert.deepStrictEqual(e1.parseArgs(['--models', 'x', '--price', 'x=1:2.5']).prices.x, [1, 2.5]);
  assert.deepStrictEqual([e1.parseArgs(['--models', HAIKU]).judge, e1.parseArgs(['--models', HAIKU]).maxUsd], [OPUS, 20]);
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

test('loadPairs reads the fixtures, filters with --only, and rejects a repeated id', () => {
  assert.strictEqual(e1.loadPairs(FIXTURES).length, 10);
  assert.deepStrictEqual(e1.loadPairs(FIXTURES, ['S2', 'M3']).map((p) => p.id), ['S2', 'M3']);
  assert.throws(() => e1.loadPairs(FIXTURES, ['ZZ']), /unknown pair ids: ZZ/);
  assert.throws(() => e1.loadPairs(path.join(__dirname, 'no-such.json')), e1.EvalError);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-'));
  const file = path.join(dir, 'dup.json');
  fs.writeFileSync(file, JSON.stringify([{ id: 'A', english: 'e', laconic: 'l' }, { id: 'A', english: 'f', laconic: 'm' }]));
  assert.throws(() => e1.loadPairs(file), /pair id "A" is used twice/);
});

// main() run in-process with the stand-in client, with console output and the step summary captured.
async function runMain(args, client) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e1-'));
  const summary = path.join(dir, 'summary.md');
  const saved = { log: console.log, error: console.error, env: process.env.GITHUB_STEP_SUMMARY };
  const lines = [];
  console.log = (m) => lines.push(String(m));
  console.error = (m) => lines.push(String(m));
  process.env.GITHUB_STEP_SUMMARY = summary;
  try {
    const code = await e1.main([...args, '--out', dir], { client });
    const files = fs.readdirSync(dir).filter((f) => f !== 'summary.md' && !f.endsWith('pairs.json')).sort();
    return { code, dir, files, lines, summary: fs.existsSync(summary) ? fs.readFileSync(summary, 'utf8') : null };
  } finally {
    console.log = saved.log;
    console.error = saved.error;
    if (saved.env === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = saved.env;
  }
}

// A client for main() on the real fixtures: 1 atom per pair, taken from the pair id.
function fixtureClient({ verdict = () => 'present', usage } = {}) {
  const pairs = JSON.parse(fs.readFileSync(FIXTURES, 'utf8'));
  return fakeClient({
    usage,
    onCall: (p, reply) => {
      const user = p.messages[0].content;
      if (p.system.startsWith('You list')) {
        const pair = pairs.find((x) => user.includes(x.english));
        return reply(JSON.stringify({ atoms: [{ kind: 'number', modal: 'none', text: `content of ${pair.id}`, quote: pair.english.slice(0, 20) }] }));
      }
      if (isJudge(p)) {
        return reply(JSON.stringify({ verdicts: [{ id: 1, verdict: verdict(user), modal: 'kept', evidence: 'An English rewrite' }], additions: [] }));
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
  assert.ok(json.results[SONNET].pairs.S2.expansion.includes(SONNET));
  const md = fs.readFileSync(path.join(r.dir, r.files[1]), 'utf8');
  assert.strictEqual(r.summary, md);
  assert.match(md, /\(matches `fixtures\/SHA256SUMS`\)/);
  assert.doesNotMatch(md, /Partial run|Incomplete run/);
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
  assert.match(r.stdout, /E1 plan: 10 pairs, 2 model\(s\) under test, judge claude-opus-5-5, 50 calls\./);
  assert.match(r.stdout, /Estimated upper cost \$\d+\.\d\d .* The cap, \$20\.00, is the hard limit\./);
});

test('CLI: usage errors exit 2 and --help exits 0', () => {
  const cli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  assert.strictEqual(cli().status, 2);
  assert.strictEqual(cli('--models', HAIKU, '--pairs', 'no-such.json', '--dry-run').status, 2);
  assert.strictEqual(cli('--models', HAIKU, '--only', 'ZZ', '--dry-run').status, 2);
  const help = cli('--help');
  assert.strictEqual(help.status, 0);
  assert.match(help.stdout, /usage: node tools\/eval-e1\.js/);
});
