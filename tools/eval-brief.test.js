'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const B = require('./eval-brief.js');
const e1 = require('./eval-e1.js');

const pairs = JSON.parse(fs.readFileSync(B.FILES.pairs, 'utf8'));
const card = fs.readFileSync(B.FILES.card, 'utf8');
const quiet = { print: () => {}, printErr: () => {} };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'brief-'));

// A stand-in for the Claude client. A text counts 1 token per character. Rewrites have the length that
// size() gives as a share of the original, and the judge finds every atom that keep() lets through.
function fakeClient({ size = () => 0.8, keep = () => true, fail } = {}) {
  const calls = [];
  const prompts = B.systems(card);
  const usage = { input_tokens: 300, output_tokens: 100 };
  const say = (text, stop = 'end_turn') => ({ content: [{ type: 'text', text }], stop_reason: stop, usage });
  return {
    calls,
    messages: {
      async countTokens({ messages }) {
        return { input_tokens: messages[0].content.length + 7 };
      },
      async create(p) {
        calls.push(p);
        const bad = fail && fail(p, calls.length);
        if (bad) return bad;
        const user = p.messages[0].content;
        const arm = Object.keys(prompts).find((a) => prompts[a] === p.system);
        if (arm) {
          const text = /<text>\n([\s\S]*)\n<\/text>/.exec(user)[1];
          return say(`${arm} `.padEnd(Math.round(text.length * size(arm)), 'x'));
        }
        if (p.system === e1.EXPAND_SYSTEM) return say(`Expanded: ${/<text>\n(\w+)/.exec(user)[1]}.`);
        assert.equal(p.system, e1.JUDGE_SYSTEM);
        const from = /Expanded: (\w+)\./.exec(user)[1];
        const ids = [...user.split('Rewritten text:')[0].matchAll(/^(\d+)\. \[/gm)].map((m) => Number(m[1]));
        return say(JSON.stringify({ verdicts: ids.map((id) => ({ id, verdict: keep(from, id) ? 'present' : 'missing', strength: 'none', evidence: '' })), additions: [] }));
      },
    },
  };
}
const read = (dir) => {
  const f = fs.readdirSync(dir).find((x) => x.endsWith('.json'));
  return { name: f, json: JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), md: fs.readFileSync(path.join(dir, f.replace('.json', '.md')), 'utf8') };
};

test('the 2 instructions differ only in their style part', () => {
  const s = B.systems(card);
  assert.equal(s.brief, B.FRAME + B.BRIEF_STYLE);
  assert.ok(s.laconic.startsWith(B.FRAME));
  assert.match(s.laconic, /Write to other agents in Laconic/);
  assert.doesNotMatch(s.brief, /Laconic|key: value|verified/);
});

test('the plan has 120 rewrites and 150 texts to check, and makes whole runs in order', () => {
  const cells = B.planCells(B.MODELS, pairs);
  assert.equal(cells.filter((c) => c.arm !== 'fixture').length, 120);
  assert.equal(cells.length, 150);
  assert.deepEqual(cells.map((c) => c.run), cells.map((c) => c.run).sort());
});

test('a full run measures length and meaning, and the judge never sees a rewrite', async () => {
  const dir = tmp();
  const client = fakeClient({ size: (a) => (a === 'brief' ? 0.8 : 0.6) });
  assert.equal(await B.main(['--max-usd', '5', '--out', dir], { ...quiet, client }), 0);
  assert.equal(client.calls.length, 120 + 150 + 150);
  const { json, md } = read(dir);
  assert.ok(Math.abs(json.analysis.pooled.brief.saved - 0.2) < 0.01);
  assert.ok(Math.abs(json.analysis.gain.laconic - 0.2) < 0.01);
  assert.equal(json.analysis.pooled.brief.share_present, 1);
  assert.equal(json.analysis.pooled.brief.total, 112 * 2 * 3);
  assert.equal(json.analysis.pooled.fixture.total, 112 * 3);
  assert.equal(json.analysis.verdict, 'CONTINUE');
  assert.match(md, /Verdict: CONTINUE/);
  for (const c of client.calls.filter((x) => x.system === e1.JUDGE_SYSTEM)) assert.doesNotMatch(c.messages[0].content, /xxxx/);
});

test('the decision rule', () => {
  const p = (brief, laconic, fixture) => B.verdictOf(Object.fromEntries(Object.entries({ brief, laconic, fixture }).map(([k, [saved, share_present]]) => [k, { saved, share_present }])));
  assert.equal(p([0.2, 0.99], [0.3, 0.99], [0.2, 0.99]), 'CONTINUE');
  assert.equal(p([0.2, 0.99], [0.299, 0.99], [0.27, 0.99]), 'STOP');
  assert.equal(p([0.2, 0.99], [0.4, 0.96], [0.27, 0.99]), 'STOP');
  assert.equal(p([0.2, 0.99], [0.4, 0.97], [0.27, 0.99]), 'CONTINUE');
  assert.equal(p([0.3, 0.95], [0.28, 0.955], [0.265, 0.99]), 'NOT COMPARABLE');
  assert.equal(p([0.16, 0.99], [0.2, 0.99], [0.27, 0.99]), 'SPLIT');
  assert.equal(p([0.3, 0.9], [0.2, 0.99], [0.27, 0.99]), 'NOT COMPARABLE');
  assert.equal(p([0.3, 0.98], [0.2, 0.99], [0.27, 0.99]), 'STOP');
});

test('a lost atom lowers the share of its arm only', async () => {
  const dir = tmp();
  const client = fakeClient({ keep: (from, id) => from !== 'brief' || id !== 1 });
  assert.equal(await B.main(['--out', dir], { ...quiet, client }), 0);
  const { json } = read(dir);
  assert.equal(json.analysis.pooled.brief.present, (112 - 10) * 6);
  assert.equal(json.analysis.pooled.laconic.present, 112 * 6);
  assert.equal(json.analysis.verdict, 'NOT COMPARABLE');
  assert.equal(json.analysis.lost.length, 10);
  assert.deepEqual([json.analysis.lost[0].brief, json.analysis.lost[0].laconic], [6, 0]);
});

test('a cut-off reply is tried once more, and a second failure gives a partial result with no verdict', async () => {
  const cut = { content: [{ type: 'text', text: 'x' }], stop_reason: 'max_tokens', usage: { input_tokens: 1, output_tokens: 1 } };
  const once = tmp();
  assert.equal(await B.main(['--out', once], { ...quiet, client: fakeClient({ fail: (p, n) => n === 1 && cut }) }), 0);
  const always = tmp();
  const client = fakeClient({ fail: (p) => p.model === 'claude-haiku-5-5' && p.messages[0].content.includes('write an essay') && cut });
  assert.equal(await B.main(['--out', always], { ...quiet, client }), 1);
  const { name, json, md } = read(always);
  assert.match(name, /-partial\.json$/);
  assert.equal(json.analysis, null);
  assert.equal(json.cells.length, 150);
  assert.match(md, /gives no verdict/);
  assert.doesNotMatch(md, /Verdict:/);
});

test('a passing API failure is tried again, and keeps the rewrite already made', async () => {
  const dir = tmp();
  const client = fakeClient({ fail: (p, n) => { if (n === 200) throw Object.assign(new Error('overloaded'), { status: 529 }); } });
  assert.equal(await B.main(['--out', dir], { ...quiet, client, sleep: async () => {} }), 0);
  assert.equal(client.calls.length, 420 + 1);
  assert.equal(read(dir).json.meta.retries, 1);
});

test('an API error stops the run and keeps what was paid for', async () => {
  const dir = tmp();
  const client = fakeClient({ fail: (p, n) => { if (n > 40) throw new Error('outage'); } });
  assert.equal(await B.main(['--out', dir], { ...quiet, client }), 1);
  const { json } = read(dir);
  assert.match(json.meta.partialReason, /outage/);
  assert.ok(json.cells.length > 0);
});

test('a dry run calls nothing, and the cap is at most 5 dollars', async () => {
  const client = fakeClient();
  assert.equal(await B.main(['--dry-run'], { ...quiet, client }), 0);
  assert.equal(client.calls.length, 0);
  assert.equal(await B.main(['--max-usd', '6'], { ...quiet, client }), 2);
  assert.equal(await B.main(['--max-usd', '1'], { ...quiet, client }), 3);
  assert.equal(await B.main(['--nope'], { ...quiet, client }), 2);
  assert.equal(client.calls.length, 0);
});
