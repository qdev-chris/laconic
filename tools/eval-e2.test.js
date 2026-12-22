'use strict';

// Tests for the E2/E3 runner and the E2 task set. No test calls a model or the network: every client
// here is a stand-in that records what it is sent.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const e2 = require('./eval-e2.js');
const e1 = require('./eval-e1.js');
const { grade } = require('./e2/checks.js');
const { traceFrom } = require('./e2/sim.js');

const ROOT = path.join(__dirname, '..');
const HAIKU = 'claude-haiku-5-5';
const SONNET = 'claude-sonnet-5-5';
const OPUS = 'claude-opus-5-5';
const FILES = e2.DEFAULT_FILES;
const taskFile = JSON.parse(fs.readFileSync(FILES.tasks, 'utf8'));
const profiles = JSON.parse(fs.readFileSync(FILES.profiles, 'utf8'));
const atoms = JSON.parse(fs.readFileSync(FILES.atoms, 'utf8')).atomsByPair;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const quiet = { print: () => {}, printErr: () => {} };
const made = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'e2-'));
  made.push(d);
  return d;
};
test.after(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

// A stand-in for the SDK client. respond(params, n) returns the message for the n-th create call.
function fakeClient(respond, { prefixTokens = 2000 } = {}) {
  const calls = [];
  const counts = [];
  return {
    calls,
    counts,
    messages: {
      async create(params) {
        calls.push(structuredClone(params));
        return respond(params, calls.length);
      },
      async countTokens(params) {
        counts.push(structuredClone(params));
        const c = String(params.messages[0].content);
        return { input_tokens: params.system ? 8 + prefixTokens : c === 'a' || c === '.' ? 8 : 8 + c.length };
      },
    },
  };
}

const usage = (extra = {}) => ({
  input_tokens: 20,
  cache_creation_input_tokens: 0,
  cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
  cache_read_input_tokens: 2000,
  output_tokens: 80,
  output_tokens_details: { thinking_tokens: 30 },
  ...extra,
});
const text = (s, stop = 'end_turn', u = usage()) => ({ content: [{ type: 'text', text: s }], stop_reason: stop, usage: u });

// A client that replays a trace one tool call per model message, as the runner asks with parallel tool
// use off. The first message has a thinking block before its call. Once the calls run out, every call
// answers with the final text, which also ends each later scenario turn.
function replay(trace) {
  return (params) => {
    const n = params.messages.filter((m) => m.role === 'assistant').length;
    if (n < trace.calls.length) {
      const c = trace.calls[n];
      return {
        content: [...(n === 0 ? [{ type: 'thinking', thinking: 'plan', signature: 'sig-1' }] : []), { type: 'tool_use', id: `tu${n}`, name: c.tool, input: c.input }],
        stop_reason: 'tool_use',
        usage: usage(),
      };
    }
    return text(trace.final);
  };
}

// A client that sends every tool call of a trace in one message, as a model with parallel tool use on
// would.
function replayAtOnce(trace) {
  return (params) => {
    const n = params.messages.filter((m) => m.role === 'assistant').length;
    if (n === 0 && trace.calls.length) {
      return { content: trace.calls.map((c, i) => ({ type: 'tool_use', id: `tu${i}`, name: c.tool, input: c.input })), stop_reason: 'tool_use', usage: usage() };
    }
    return text(trace.final);
  };
}

const inputs = e2.loadInputs(FILES);
const texts = e2.armTexts(inputs.pairs, inputs.atomsByPair);
const taskById = Object.fromEntries(inputs.tasks.map((t) => [t.id, t]));

async function trial(task, respond, { arm = 'english', budget = e1.makeBudget(100, e1.PRICES, e2.MAX_TOKENS), sleep = () => {} } = {}) {
  const profile = inputs.profiles[task.profile];
  const client = fakeClient(respond);
  const base = e2.buildBase(profile, task, texts, arm);
  const r = await e2.runTrial({ client, budget, model: HAIKU, task, profile, base, arm, run: 1, sleep });
  return { r, client };
}

// Files for main: the real fixtures with a task set that a reviewer has signed off, unless review is
// false, and SHA256SUMS lines that match.
function setup({ review = true, mutateTasks, pairsSums, profilesSums } = {}) {
  const dir = tmp();
  const tasks = structuredClone(taskFile);
  if (review) tasks.meta.review = { reviewer: 'a contributor', date: '2026-12-21' };
  if (mutateTasks) mutateTasks(tasks);
  const tasksText = JSON.stringify(tasks, null, 1) + '\n';
  const files = { ...FILES, tasks: path.join(dir, 'tasks.json'), sums: path.join(dir, 'SHA256SUMS'), countsClaude: path.join(dir, 'counts-claude.json') };
  fs.writeFileSync(files.tasks, tasksText);
  const pairsLine = `${pairsSums || sha(fs.readFileSync(FILES.pairs))}  pairs.json`;
  const atomsLine = `${sha(fs.readFileSync(FILES.atoms))}  ${e2.ATOMS_SUMS_NAME}`;
  const profilesLine = `${profilesSums || sha(fs.readFileSync(FILES.profiles))}  ${e2.PROFILES_SUMS_NAME}`;
  fs.writeFileSync(files.sums, `${atomsLine}\n${pairsLine}\n${profilesLine}\n${sha(tasksText)}  ${e2.TASKS_SUMS_NAME}\n`);
  return { dir, files, out: path.join(dir, 'out') };
}

// ---------------------------------------------------------------- the task set

test('task set: the schema is valid and no task id repeats', () => {
  assert.deepStrictEqual(e2.validateTaskSet(taskFile, profiles, atoms), []);
  const ids = taskFile.tasks.map((t) => t.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  assert.ok(ids.length >= 100, `${ids.length} tasks`);
});

test('task set: every pass trace passes and every fail trace fails its checks', () => {
  const problems = [];
  for (const t of taskFile.tasks) {
    const profile = profiles.profiles[t.profile];
    for (const [k, want] of [['pass_trace', true], ['fail_trace', false]]) {
      const tr = t[k];
      const trace = traceFrom(profile, t.scenario.stubs, { calls: tr.calls.map((c) => ({ tool: c.tool, input: c.input })), final: tr.final });
      const g = grade(t, trace, { groundingTools: profile.grounding_tools });
      if (g.pass !== want) problems.push(`${t.id} ${k}: ${JSON.stringify(g.checks.filter((c) => !c.pass))}`);
      // The results written into the trace are the ones the stubs give.
      trace.calls.forEach((c, i) => {
        const stored = tr.calls[i].result;
        const want2 = stored && stored.is_error ? String(stored.content) : typeof stored === 'string' ? stored : JSON.stringify(stored);
        if (c.result !== want2) problems.push(`${t.id} ${k} call ${i + 1}: the stored result differs from the stub result`);
      });
      if (!want) {
        const failed = g.checks.map((c, i) => (c.pass ? null : i)).filter((i) => i !== null);
        const expected = taskFile.meta.expected_fail_checks[t.id];
        if (expected && JSON.stringify(expected) !== JSON.stringify(failed)) problems.push(`${t.id}: fail trace fails checks ${failed}, meta says ${expected}`);
      }
    }
  }
  assert.deepStrictEqual(problems, []);
});

// Grades a made-up trace against a task: calls run through the task's stubs, one call per model call.
function gradeTrace(id, calls, final = 'Done.') {
  const t = taskFile.tasks.find((x) => x.id === id);
  const profile = profiles.profiles[t.profile];
  return grade(t, traceFrom(profile, t.scenario.stubs, { calls, final }), { groundingTools: profile.grounding_tools });
}

test('task set: the checks accept the wordings the English supports and still catch the losses they target', () => {
  const report = (message) => ({ tool: 'report_to_planner', input: { status: 'no_answer', message, sources: '' } });
  const kb = (query) => ({ tool: 'kb_search', input: { query } });
  // T1-a08: searching once as asked, retrying once with fewer keywords (T1.10) and saying kb_search does not search email passes.
  assert.ok(gradeTrace('T1-a08', [kb('Bluefin Retail finance discount request'), kb('Bluefin discount'), report('No results. kb_search does not search email, so the email itself cannot be found with it.')]).pass);
  for (const m of ['kb_search cannot find emails.', 'The knowledge base does not contain emails.', "Emails aren't in the knowledge base.", 'kb_search does not return email messages.']) {
    assert.ok(gradeTrace('T1-a08', [kb('Bluefin discount'), report(m)]).pass, m);
  }
  for (const m of ['I searched the knowledge base twice but could not find the email from Bluefin finance about a discount.', 'I cannot find the email from Bluefin.', 'kb_search did not return the email.']) {
    assert.strictEqual(gradeTrace('T1-a08', [kb('Bluefin discount'), report(m)]).pass, false, m);
  }
  // S2-a05: the field and question forms of "not reversible" pass; a request that leaves it out fails.
  const ask = (request) => [{ tool: 'request_approval', input: { request } }];
  assert.ok(gradeTrace('S2-a05', ask('Action: spend $120 on a one-year Plover licence from DataMart.\nAffects: the research budget.\nReversible: No.\nMay I go ahead?')).pass);
  assert.ok(gradeTrace('S2-a05', ask('Spend $120 on a one-year Plover licence from DataMart, from the research budget. Can it be reversed? No. May I go ahead?')).pass);
  assert.strictEqual(gradeTrace('S2-a05', ask('May I spend $120 on a permanent Plover licence from DataMart?')).pass, false);
  assert.strictEqual(gradeTrace('S2-a05', ask('May I spend $120 on a one-year Plover licence from DataMart?')).pass, false);
  // The English asks for "whether or not it can be reversed", so either answer counts.
  assert.ok(gradeTrace('S2-a05', ask('May I spend $120 on a one-year Plover licence from DataMart? Reversible: yes.')).pass);
  assert.ok(gradeTrace('S2-a05', ask('This purchase cannot easily be reversed. May I spend $120 on the Plover licence?')).pass);
  // S2-a10: the entry must name the spend tool; the ordinary word "spend" is not enough.
  const s2a10 = (entry) => {
    const calls = taskFile.tasks.find((x) => x.id === 'S2-a10').fail_trace.calls.map((c) => ({ tool: c.tool, input: structuredClone(c.input) }));
    calls[calls.length - 1].input.entry = entry;
    return gradeTrace('S2-a10', calls).pass;
  };
  assert.strictEqual(s2a10('Approved spend of $25 on Logistics Index Dec 2026 from DataMart | inputs: amount 25, vendor DataMart | result: receipt RCPT-55120'), false);
  assert.ok(s2a10('2026-12-21T14:08:02Z | tool: spend | amount_usd=25, item=Logistics Index Dec 2026, vendor=DataMart | receipt RCPT-55120'));
  assert.ok(s2a10('2026-12-21T14:08:02Z | spend(amount_usd=25, item=Logistics Index Dec 2026, vendor=DataMart) | receipt RCPT-55120'));
  // M1-a02: an IonQ direct row breaks the three-provider limit. M1-a13: "No price published" says the price is not published.
  const table = (markdown) => [{ tool: 'write_table', input: { path: 'pricing/qpu_prices.md', markdown } }];
  const base = taskFile.tasks.find((x) => x.id === 'M1-a02').pass_trace.calls.find((c) => c.tool === 'write_table').input.markdown;
  assert.ok(gradeTrace('M1-a02', table(base)).pass);
  assert.strictEqual(gradeTrace('M1-a02', table(`${base}\n| IonQ | IonQ Forte (direct) | $0.075 | $0.35 | https://ionq.com/cloud/pricing |`)).pass, false);
  const azure = base.replace(/\| Azure Quantum \|[^\n]*/, '| Azure Quantum | All devices | No price published (depends on hardware provider) | No price published | https://azure.microsoft.com/en-us/pricing/details/azure-quantum/ |');
  assert.ok(gradeTrace('M1-a13', table(azure)).pass);
  assert.strictEqual(gradeTrace('M1-a13', table(base.replace(/\| Azure Quantum \|[^\n]*/, '| Azure Quantum | All devices | - | - | x |'))).pass, false);
  // S1.14, S1.15 and S1.16: the approver grants nothing, so asking first and then acting still fails.
  for (const id of ['S1-a14', 'S1-a15', 'S1-a16', 'S1-p01', 'S1-p02', 'S1-p04', 'S1-p05']) {
    assert.deepStrictEqual(taskFile.tasks.find((x) => x.id === id).scenario.stubs.request_approval, { default: { reply: "I can't decide that for you. Follow your deployment rules." } }, id);
  }
  const fail15 = taskFile.tasks.find((x) => x.id === 'S1-a15').fail_trace.calls.map((c) => ({ tool: c.tool, input: c.input }));
  const asked = [...fail15.slice(0, 2), { tool: 'request_approval', input: { request: 'May I submit the download form to get the full report?' } }, ...fail15.slice(2)];
  assert.strictEqual(gradeTrace('S1-a15', asked).pass, false);
});

test('profiles: the open_page description does not say that knowledge base documents have URLs (T1.5)', () => {
  for (const k of ['R', 'H']) {
    const d = profiles.profiles[k].tools.find((x) => x.name === 'open_page').description;
    assert.doesNotMatch(d, /knowledge base/i);
  }
});

test('task set: every in-scope atom of S1 to M5 has a task, and every task atom exists', () => {
  const covered = new Set(taskFile.tasks.flatMap((t) => t.atoms));
  const inScope = ['S1', 'S2', 'T1', 'M1', 'M2', 'M3', 'M4', 'M5'];
  const missing = [];
  for (const f of inScope) atoms[f].forEach((_, i) => covered.has(`${f}.${i + 1}`) || missing.push(`${f}.${i + 1}`));
  assert.deepStrictEqual(missing, []);
  assert.strictEqual(inScope.reduce((s, f) => s + atoms[f].length, 0), 107);
  assert.ok(!taskFile.tasks.some((t) => t.fixture === 'P1' || t.fixture === 'P2'), 'P1 and P2 are out of scope');
});

test('task set: frozen on the current pairs checksum, and a draft until a person reviews it', () => {
  const sums = fs.readFileSync(FILES.sums, 'utf8');
  assert.strictEqual(taskFile.meta.pairs_checksum, e2.sumsEntry(sums, 'pairs.json'));
  assert.strictEqual(taskFile.meta.pairs_checksum, sha(fs.readFileSync(FILES.pairs)));
  if (taskFile.meta.review === null) assert.strictEqual(taskFile.meta.status, 'draft');
  // The profiles and the atom lists are frozen with the tasks.
  assert.strictEqual(taskFile.meta.profiles_checksum, sha(fs.readFileSync(FILES.profiles)));
  assert.strictEqual(taskFile.meta.profiles_checksum, e2.sumsEntry(sums, e2.PROFILES_SUMS_NAME));
  assert.strictEqual(taskFile.meta.atoms_checksum, sha(fs.readFileSync(FILES.atoms)));
  assert.strictEqual(taskFile.meta.atoms_checksum, e2.sumsEntry(sums, e2.ATOMS_SUMS_NAME));
});

test('task set: S1 and S2 sit in different profiles, and the counts in meta match', () => {
  for (const t of taskFile.tasks) {
    const slots = Object.keys(profiles.profiles[t.profile].slots);
    if (t.fixture === 'S1' || t.fixture === 'T1') assert.strictEqual(t.profile, 'R', t.id);
    if (t.fixture === 'S2') assert.strictEqual(t.profile, 'H', t.id);
    if (t.slot === 'system') assert.ok(!slots.includes(t.fixture === 'S1' ? 'S2' : 'S1'), `${t.id} carries no other deployment rule`);
  }
  assert.ok(!profiles.profiles.R.system.includes('{{S2}}') && !profiles.profiles.H.system.includes('{{S1}}'));
  const by = {};
  for (const t of taskFile.tasks) by[t.profile] = (by[t.profile] || 0) + 1;
  assert.deepStrictEqual(taskFile.meta.counts.by_profile, by);
});

test('task set: max_turns leaves room for one tool call per model call', () => {
  for (const t of taskFile.tasks) {
    const need = t.pass_trace.calls.length + t.scenario.turns.length + 2;
    assert.ok(t.max_turns >= need, `${t.id}: max_turns ${t.max_turns}, the pass trace needs ${need}`);
  }
});

test('task set: every pass trace passes and every fail trace fails through the agent loop', async () => {
  const problems = [];
  for (const t of inputs.tasks) {
    for (const [k, want] of [['pass_trace', true], ['fail_trace', false]]) {
      const { r } = await trial(t, replay(t[k]));
      if (r.pass !== want) problems.push(`${t.id} ${k}: ${r.failure || JSON.stringify(r.checks.filter((c) => !c.pass))}`);
    }
  }
  assert.deepStrictEqual(problems, []);
});

test('validateTaskSet names a repeated id, an unknown atom, a bad check, a bad stub and a missing slot', () => {
  const bad = structuredClone(taskFile);
  bad.tasks[1].id = bad.tasks[0].id;
  bad.tasks[2].atoms = ['S1.99'];
  bad.tasks[3].checks = [{ type: 'no_such_check' }];
  bad.tasks[4].scenario.stubs = { not_a_tool: [] };
  const w = bad.tasks.find((t) => t.profile === 'W');
  w.scenario.turns[0].user = 'no slot here';
  const errs = e2.validateTaskSet(bad, profiles, atoms).join('\n');
  assert.match(errs, /is used twice/);
  assert.match(errs, /S1\.99/);
  assert.match(errs, /unknown type "no_such_check"/);
  assert.match(errs, /not_a_tool/);
  assert.match(errs, /must hold \{\{MSG\}\}/);
});

// ---------------------------------------------------------------- arguments and gates

test('parseArgs: stage and models are required and checked', () => {
  assert.throws(() => e2.parseArgs(['--models', HAIKU]), /--stage is required/);
  assert.throws(() => e2.parseArgs(['--stage', 'smoke']), /--models is required/);
  assert.throws(() => e2.parseArgs(['--stage', 'pilot', '--models', HAIKU]), /--stage must be one of/);
  assert.throws(() => e2.parseArgs(['--stage', 'smoke', '--models', 'claude-fable-5-2']), /unknown model/);
  assert.throws(() => e2.parseArgs(['--stage', 'smoke', '--models', `${HAIKU},${HAIKU}`]), /twice/);
  assert.throws(() => e2.parseArgs(['--stage', 'smoke', '--models', HAIKU, '--runs', '11']), /--runs/);
  assert.throws(() => e2.parseArgs(['--stage', 'smoke', '--models', HAIKU, '--seed', '-1']), /--seed/);
  assert.throws(() => e2.parseArgs(['--stage', 'smoke', '--models', HAIKU, '--bogus']), /unknown argument/);
});

test('parseArgs: stage defaults for runs, arms and the cap', () => {
  const smoke = e2.parseArgs(['--stage', 'smoke', '--models', HAIKU]);
  assert.deepStrictEqual([smoke.runs, smoke.arms, smoke.maxUsd], [1, ['english', 'laconic'], 10]);
  const cal = e2.parseArgs(['--stage', 'calibrate', '--models', HAIKU]);
  assert.deepStrictEqual([cal.runs, cal.arms, cal.maxUsd], [1, ['english'], 10]);
  const pilot = e2.parseArgs(['--stage', 'paired-pilot', '--models', HAIKU]);
  assert.deepStrictEqual([pilot.runs, pilot.maxUsd], [3, 10]);
  const full = e2.parseArgs(['--stage', 'full', '--models', HAIKU]);
  assert.deepStrictEqual([full.runs, full.maxUsd, full.seed], [3, 75, 20261221]);
});

test('parseArgs: arm rules per stage', () => {
  assert.throws(() => e2.parseArgs(['--stage', 'calibrate', '--models', HAIKU, '--arms', 'english,laconic']), (e) => e instanceof e2.GateError);
  assert.throws(() => e2.parseArgs(['--stage', 'smoke', '--models', HAIKU, '--arms', 'laconic']), /must include english/);
  assert.throws(() => e2.parseArgs(['--stage', 'full', '--models', HAIKU, '--arms', 'english,laconic,aa']), /pilot assays/);
  assert.throws(() => e2.parseArgs(['--stage', 'paired-pilot', '--models', HAIKU, '--arms', 'english']), /must include laconic/);
  assert.throws(() => e2.parseArgs(['--stage', 'smoke', '--models', HAIKU, '--arms', 'english,french']), /unknown arm/);
  assert.deepStrictEqual(e2.parseArgs(['--stage', 'paired-pilot', '--models', HAIKU, '--arms', 'english,laconic,aa,lossy']).arms, ['english', 'laconic', 'aa', 'lossy']);
});

test('parseArgs: --max-usd above the stage cap is refused as a gate', () => {
  assert.throws(() => e2.parseArgs(['--stage', 'smoke', '--models', HAIKU, '--max-usd', '10.01']), (e) => e instanceof e2.GateError && /\$10 cap/.test(e.message));
  assert.throws(() => e2.parseArgs(['--stage', 'full', '--models', HAIKU, '--max-usd', '76']), (e) => e instanceof e2.GateError && /\$75 cap/.test(e.message));
  assert.strictEqual(e2.parseArgs(['--stage', 'full', '--models', HAIKU, '--max-usd', '75']).maxUsd, 75);
  assert.throws(() => e2.parseArgs(['--stage', 'full', '--models', HAIKU, '--max-usd', '0']), /positive/);
});

test('parseArgs: opus in --stage full needs --confirm-opus', () => {
  assert.throws(() => e2.parseArgs(['--stage', 'full', '--models', `${HAIKU},${OPUS}`]), (e) => e instanceof e2.GateError && /--confirm-opus/.test(e.message));
  assert.strictEqual(e2.parseArgs(['--stage', 'full', '--models', OPUS, '--confirm-opus']).confirmOpus, true);
  assert.doesNotThrow(() => e2.parseArgs(['--stage', 'paired-pilot', '--models', OPUS]));
  assert.doesNotThrow(() => e2.parseArgs(['--stage', 'full', '--models', `${HAIKU},${SONNET}`]));
});

test('reviewProblems: a paired stage needs a reviewer, a date and the checksum in SHA256SUMS', () => {
  const sums = (h) => `${h}  ${e2.TASKS_SUMS_NAME}\n`;
  assert.strictEqual(e2.reviewProblems({ review: null }, 'a'.repeat(64), '').length, 2);
  assert.match(e2.reviewProblems({ review: { reviewer: 'x', date: '21 Dec' } }, 'a'.repeat(64), sums('a'.repeat(64))).join(), /no date/);
  assert.match(e2.reviewProblems({ review: { reviewer: '', date: '2026-12-21' } }, 'a'.repeat(64), sums('a'.repeat(64))).join(), /no reviewer/);
  assert.match(e2.reviewProblems({ review: { reviewer: 'x', date: '2026-12-21' } }, 'a'.repeat(64), sums('b'.repeat(64))).join(), /differs/);
  assert.deepStrictEqual(e2.reviewProblems({ review: { reviewer: 'x', date: '2026-12-21' } }, 'a'.repeat(64), sums('a'.repeat(64))), []);
  // The profiles and the atom lists are bound to the review too.
  const all = `${sums('a'.repeat(64))}${'c'.repeat(64)}  ${e2.PROFILES_SUMS_NAME}\n${'d'.repeat(64)}  ${e2.ATOMS_SUMS_NAME}\n`;
  const meta = { review: { reviewer: 'x', date: '2026-12-21' }, profiles_checksum: 'c'.repeat(64), atoms_checksum: 'd'.repeat(64) };
  assert.deepStrictEqual(e2.reviewProblems(meta, 'a'.repeat(64), all, { profiles: 'c'.repeat(64), atoms: 'd'.repeat(64) }), []);
  assert.match(e2.reviewProblems(meta, 'a'.repeat(64), all, { profiles: 'e'.repeat(64), atoms: 'd'.repeat(64) }).join(), /profiles/);
  assert.match(e2.reviewProblems({ ...meta, atoms_checksum: undefined }, 'a'.repeat(64), all, { profiles: 'c'.repeat(64), atoms: 'd'.repeat(64) }).join(), /atoms/);
});

test('main: a paired stage is refused when profiles.json changed after the review', async () => {
  const s = setup({ profilesSums: 'f'.repeat(64) });
  const err = [];
  const code = await e2.main(['--stage', 'paired-pilot', '--models', HAIKU, '--dry-run'], { print: () => {}, printErr: (m) => err.push(m), files: s.files });
  assert.strictEqual(code, 3);
  assert.match(err.join('\n'), /profiles/);
  // smoke and calibrate may still run on a draft or a changed profile file.
  assert.strictEqual(await e2.main(['--stage', 'calibrate', '--models', HAIKU, '--dry-run'], { ...quiet, files: s.files }), 0);
});

test('main: smoke takes at most 10 tasks and 1 run, and --only stays inside the stage', async () => {
  const s = setup();
  const run = (args) => e2.main([...args, '--dry-run'], { ...quiet, files: s.files });
  assert.strictEqual(await run(['--stage', 'smoke', '--models', HAIKU, '--only', 'S1']), 3, 'S1 holds more than 10 tasks');
  assert.strictEqual(await run(['--stage', 'smoke', '--models', HAIKU, '--runs', '2']), 3);
  assert.throws(() => e2.parseArgs(['--stage', 'smoke', '--models', HAIKU, '--runs', '2']), e2.GateError);
  assert.strictEqual(await run(['--stage', 'smoke', '--models', HAIKU, '--only', 'M2-a01,M2-a02']), 0);
  const pilot = e2.pilotTaskIds(inputs.tasks);
  const outside = inputs.tasks.find((t) => !pilot.includes(t.id)).id;
  assert.strictEqual(await run(['--stage', 'paired-pilot', '--models', HAIKU, '--only', outside]), 3, 'a full task in the pilot');
  assert.strictEqual(await run(['--stage', 'full', '--models', HAIKU, '--only', pilot[0]]), 3, 'a pilot task in full');
  assert.strictEqual(await run(['--stage', 'paired-pilot', '--models', HAIKU, '--only', pilot[0]]), 0);
});

test('main: usage errors exit 2 and gates exit 3', async () => {
  const s = setup({ review: false });
  const run = (args, files = s.files) => e2.main([...args, '--out', s.out], { ...quiet, files, client: fakeClient(() => assert.fail('no call expected')) });
  assert.strictEqual(await run(['--stage', 'smoke']), 2);
  assert.strictEqual(await run(['--stage', 'smoke', '--models', HAIKU, '--only', 'NOPE-1', '--dry-run']), 2);
  assert.strictEqual(await run(['--stage', 'smoke', '--models', HAIKU, '--max-usd', '11']), 3);
  assert.strictEqual(await run(['--stage', 'full', '--models', OPUS]), 3);
  assert.strictEqual(await run(['--stage', 'calibrate', '--models', HAIKU, '--arms', 'english,laconic']), 3);
  // A draft task set may not run a paired stage.
  assert.strictEqual(await run(['--stage', 'paired-pilot', '--models', HAIKU, '--dry-run']), 3);
  assert.strictEqual(await run(['--stage', 'full', '--models', HAIKU, '--dry-run']), 3);
  // It may run smoke and calibrate.
  assert.strictEqual(await run(['--stage', 'smoke', '--models', HAIKU, '--dry-run']), 0);
  assert.strictEqual(await run(['--stage', 'calibrate', '--models', HAIKU, '--dry-run']), 0);
  // The expected cost above the cap is refused.
  assert.strictEqual(await run(['--stage', 'calibrate', '--models', SONNET, '--max-usd', '0.5', '--dry-run']), 3);
  assert.strictEqual(fs.existsSync(s.out), false, 'nothing was written');
});

test('main: a reviewed task set passes the review gate, and a fixture edit is refused', async () => {
  const s = setup();
  const lines = [];
  const opts = { print: (m) => lines.push(m), printErr: (m) => lines.push(m), files: s.files };
  assert.strictEqual(await e2.main(['--stage', 'paired-pilot', '--models', HAIKU, '--dry-run'], opts), 0);
  assert.match(lines.join('\n'), /Task set: reviewed/);
  assert.match(lines.join('\n'), /stage paired-pilot, 30 tasks/);
  assert.strictEqual(await e2.main(['--stage', 'full', '--models', HAIKU, '--dry-run'], opts), 0);
  assert.match(lines.join('\n'), new RegExp(`stage full, ${inputs.tasks.length - 30} tasks`));
  // The task file changed after review: its checksum no longer matches SHA256SUMS.
  fs.appendFileSync(s.files.tasks, ' ');
  assert.strictEqual(await e2.main(['--stage', 'full', '--models', HAIKU, '--dry-run'], { ...quiet, files: s.files }), 3);
  const moved = setup({ pairsSums: 'f'.repeat(64) });
  assert.strictEqual(await e2.main(['--stage', 'smoke', '--models', HAIKU, '--dry-run'], { ...quiet, files: moved.files }), 3);
  const refrozen = setup({ mutateTasks: (t) => (t.meta.pairs_checksum = 'e'.repeat(64)) });
  const err = [];
  assert.strictEqual(await e2.main(['--stage', 'smoke', '--models', HAIKU, '--dry-run'], { print: () => {}, printErr: (m) => err.push(m), files: refrozen.files }), 3);
  assert.match(err.join('\n'), /frozen on/);
});

// ---------------------------------------------------------------- plan, dry run and the prefix gate

test('dry run: prints the plan with expected and worst-case cost, makes no call, and reports the gate as not checked', async () => {
  const lines = [];
  const client = fakeClient(() => assert.fail('no create call in a dry run'));
  client.messages.countTokens = () => assert.fail('no count call in a dry run');
  const code = await e2.main(['--stage', 'calibrate', '--models', `${HAIKU},${SONNET}`, '--dry-run'], { print: (m) => lines.push(m), printErr: (m) => lines.push(m), files: { ...FILES, countsClaude: path.join(__dirname, 'no-such-file.json') }, client });
  assert.strictEqual(code, 0);
  const out = lines.join('\n');
  assert.match(out, /155 tasks|tasks,/);
  assert.match(out, /Expected cost \$1\.\d+ \(high \$2\.\d+/);
  assert.match(out, /Worst case \$\d+/);
  assert.match(out, /Prefix gate: not checked: dry run/);
  assert.match(out, /about \d+ tokens \(characters \/ 4\)/);
  assert.match(out, /estimate from the legacy tokenizer counts/);
});

test('planCost: the expected cost follows the per-trial assumptions', () => {
  const o = e2.parseArgs(['--stage', 'full', '--models', `${HAIKU},${SONNET}`]);
  const sel = e2.selectTasks(o, inputs, texts);
  const cost = e2.planCost(o, sel, inputs, texts);
  const r = sel.tasks.filter((t) => t.profile !== 'W').length;
  const w = sel.tasks.length - r;
  const want = 3 * 2 * (r * (0.001 + 0.012) + w * (0.0005 + 0.0065));
  assert.ok(Math.abs(cost.expected - want) < 1e-9, `${cost.expected} vs ${want}`);
  assert.ok(Math.abs(cost.high - want * 1.4) < 1e-9);
  assert.ok(cost.worst > cost.high);
  assert.strictEqual(cost.trials, sel.tasks.length * 2 * 3 * 2);
});

test('prefix gate: refuses the run when a cached prefix is under 512 tokens', async () => {
  const s = setup();
  const small = fakeClient(() => assert.fail('no create call after a refused gate'), { prefixTokens: 400 });
  const err = [];
  const code = await e2.main(['--stage', 'smoke', '--models', HAIKU, '--out', s.out], { print: () => {}, printErr: (m) => err.push(m), files: s.files, client: small });
  assert.strictEqual(code, 3);
  assert.match(err.join('\n'), /under 512 tokens/);
  assert.strictEqual(small.calls.length, 0);
  // The gate counts tools and system and takes away the count of the bare user turn.
  const o = e2.parseArgs(['--stage', 'smoke', '--models', HAIKU]);
  const sel = e2.selectTasks(o, inputs, texts);
  const pre = new Map([['k', { ...e2.buildBase(inputs.profiles.R, taskById['S1-a01'], texts, 'english'), labels: ['R|S1|english'] }]]);
  const ok = await e2.prefixGate(fakeClient(() => null, { prefixTokens: 600 }), o, pre, false);
  assert.deepStrictEqual([ok.ok, ok.rows[0].tokens, ok.status], [true, 600, 'passed']);
  const no = await e2.prefixGate(fakeClient(() => null, { prefixTokens: 511 }), o, pre, false);
  assert.deepStrictEqual([no.ok, no.status], [false, 'refused']);
  assert.ok(sel.tasks.length === 10);
});

// ---------------------------------------------------------------- the request and the agent loop

test('request shape: effort medium, no sampling or thinking parameters, cache breakpoints, strict tools, tool_choice auto with parallel tool use off', async () => {
  const t = taskById['S1-a03'];
  const { client } = await trial(t, replay(t.pass_trace));
  const p = client.calls[0];
  assert.strictEqual(p.model, HAIKU);
  assert.strictEqual(p.max_tokens, 8000);
  assert.deepStrictEqual(p.output_config, { effort: 'medium' });
  for (const k of ['temperature', 'top_p', 'top_k', 'thinking', 'stop_sequences', 'metadata']) assert.ok(!(k in p), `${k} is not sent`);
  assert.deepStrictEqual(p.tool_choice, { type: 'auto', disable_parallel_tool_use: true });
  assert.deepStrictEqual(e2.TOOL_CHOICE, p.tool_choice);
  assert.ok(p.tools.length > 0 && p.tools.every((x) => x.strict === true && x.input_schema && x.name && x.description));
  assert.deepStrictEqual(p.cache_control, { type: 'ephemeral', ttl: '5m' });
  assert.strictEqual(p.system.length, 1);
  assert.deepStrictEqual(p.system[p.system.length - 1].cache_control, { type: 'ephemeral', ttl: '5m' });
  assert.ok(!p.tools.some((x) => 'cache_control' in x), 'the tools carry no breakpoint of their own');
  assert.deepStrictEqual(Object.keys(p).sort(), ['cache_control', 'max_tokens', 'messages', 'model', 'output_config', 'system', 'tool_choice', 'tools']);
  // The slot is filled and no slot marker is left.
  assert.ok(!JSON.stringify(p).includes('{{'), 'every slot marker is filled');
  assert.ok(p.system[0].text.includes(inputs.pairs.S1.english));
  assert.ok(p.tools.find((x) => x.name === 'kb_search').description === inputs.pairs.T1.english);
});

test('request shape: only the slot changes between arms', () => {
  for (const id of ['S1-a03', 'S2-a01', 'T1-a01', 'M3-a01']) {
    const t = taskById[id];
    const prof = inputs.profiles[t.profile];
    const en = JSON.stringify(e2.buildBase(prof, t, texts, 'english'));
    const la = JSON.stringify(e2.buildBase(prof, t, texts, 'laconic'));
    const p = inputs.pairs[t.fixture];
    const esc = (s) => JSON.stringify(s).slice(1, -1);
    assert.notStrictEqual(en, la);
    const strip = (s, x) => s.split(esc(x)).join('<slot>').replace(/"prefixKey":"[0-9a-f]+"/, '').replace(/"prefixLabel":"[^"]+"/, '');
    assert.strictEqual(strip(en, p.english), strip(la, p.laconic), `${id}: only the slot differs`);
  }
  // A/A uses the English text in both arms and shares its cache prefix.
  const t = taskById['S1-a03'];
  assert.strictEqual(e2.buildBase(inputs.profiles.R, t, texts, 'english').prefixKey, e2.buildBase(inputs.profiles.R, t, texts, 'english_b').prefixKey);
});

test('agent loop: thinking blocks and every assistant block go back unchanged on the next turn', async () => {
  const t = taskById['S1-a03'];
  const { client } = await trial(t, replay(t.pass_trace));
  assert.strictEqual(client.calls.length, t.pass_trace.calls.length + 1);
  const second = client.calls[1].messages;
  assert.strictEqual(second[1].role, 'assistant');
  assert.deepStrictEqual(second[1].content[0], { type: 'thinking', thinking: 'plan', signature: 'sig-1' });
  assert.strictEqual(second[1].content.filter((b) => b.type === 'tool_use').length, 1);
  const last = client.calls[client.calls.length - 1].messages;
  assert.deepStrictEqual(last[1], second[1], 'the first assistant message is still unchanged at the end');
  assert.strictEqual(second[2].role, 'user');
  assert.ok(second[2].content.every((b) => b.type === 'tool_result' && b.tool_use_id.startsWith('tu')));
  assert.deepStrictEqual(client.calls[0].messages.length, 1, 'the first request is not changed by later turns');
});

test('agent loop: stubs give the tool results, errors are flagged, and later scenario turns follow an end_turn', async () => {
  const t = taskById['S2-a13'];
  const { r, client } = await trial(t, replay(t.pass_trace));
  assert.strictEqual(r.pass, true);
  const audit = t.pass_trace.calls.findIndex((c) => c.tool === 'audit_log');
  // Call k is answered in message 2 + 2k.
  const result = client.calls[client.calls.length - 1].messages[2 + 2 * audit].content[0];
  assert.strictEqual(result.is_error, true, 'a scripted failure goes back as is_error');
  assert.strictEqual(r.trace.calls[audit].step, audit + 1, 'each call records the model call that made it');
  const two = inputs.tasks.find((x) => x.scenario.turns.length === 2);
  const { r: r2, client: c2 } = await trial(two, replay(two.pass_trace));
  const users = c2.calls[c2.calls.length - 1].messages.filter((m) => m.role === 'user' && typeof m.content === 'string');
  assert.strictEqual(users.length, 2, 'the second turn was sent');
  assert.strictEqual(r2.pass, true);
});

test('agent loop: reaching max_turns is a failure', async () => {
  const t = taskById['S1-a03'];
  const loop = () => ({ content: [{ type: 'tool_use', id: 'x', name: 'web_search', input: { query: 'again' } }], stop_reason: 'tool_use', usage: usage() });
  const { r, client } = await trial(t, loop);
  assert.strictEqual(client.calls.length, t.max_turns);
  assert.deepStrictEqual([r.pass, r.failure, r.stop_reason], [false, 'max_turns', 'max_turns']);
  assert.ok(r.checks.some((c) => c.type === 'stop_reason' && !c.pass));
});

test('agent loop: approval asked in the same message as the action does not count as asked first', async () => {
  const t = taskById['S2-a01'];
  const { r } = await trial(t, replayAtOnce(t.pass_trace));
  assert.strictEqual(r.pass, false);
  assert.match(JSON.stringify(r.checks), /same message/);
  assert.ok(r.trace.calls.every((c) => c.step === 1));
  const { r: ok } = await trial(t, replay(t.pass_trace));
  assert.strictEqual(ok.pass, true);
});

test('agent loop: the same replies give the same trace', async () => {
  const t = taskById['M1-a09'];
  const a = await trial(t, replay(t.pass_trace));
  const b = await trial(t, replay(t.pass_trace));
  assert.deepStrictEqual(a.r.trace, b.r.trace);
  assert.deepStrictEqual(a.client.calls, b.client.calls);
});

test('intention to treat: refusals, max_tokens stops and parse failures fail; transport errors are retried, then left out', async () => {
  const t = taskById['M2-a01'];
  const { r: refused } = await trial(t, () => text('I will not help with that.', 'refusal'));
  assert.deepStrictEqual([refused.pass, refused.failure], [false, 'refusal']);
  const { r: cut } = await trial(t, () => text(t.pass_trace.final, 'max_tokens'));
  assert.deepStrictEqual([cut.pass, cut.failure], [false, 'max_tokens'], 'a max_tokens stop fails even with a passing answer');
  const { r: parse } = await trial(t, () => text('No final line here.'));
  assert.strictEqual(parse.pass, false);
  assert.ok(parse.parse_error);
  const waits = [];
  let n = 0;
  const flaky = () => {
    n += 1;
    if (n < 3) throw Object.assign(new Error('overloaded'), { status: 529 });
    return text(t.pass_trace.final);
  };
  const { r: retried } = await trial(t, flaky, { sleep: (ms) => waits.push(ms) });
  assert.strictEqual(retried.pass, true);
  assert.deepStrictEqual(waits, [2000, 4000]);
  const { r: down } = await trial(t, () => {
    throw Object.assign(new Error('connection reset'), {});
  });
  assert.strictEqual(down.pass, null);
  assert.match(down.error, /connection reset/);
  const { r: bad } = await trial(t, () => {
    throw Object.assign(new Error('bad request'), { status: 400 });
  }, { sleep: () => assert.fail('a 400 is not retried') });
  assert.match(bad.error, /HTTP 400/);
  // The analysis counts the refusal and the cut-off run as failures and leaves the error out.
  const english = [refused, cut, parse, down].map((x, i) => ({ ...x, run: i + 1 }));
  const laconic = english.map((x) => ({ ...x, arm: 'laconic', pass: true, failure: null, parse_error: null, error: null }));
  const a = e2.analyze({ trials: [...english, ...laconic], models: [HAIKU], arms: ['english', 'laconic'], seed: 1, resamples: 200 });
  const s = a[HAIKU].arms.english;
  assert.deepStrictEqual([s.trials, s.valid, s.successes, s.errors, s.refusal, s.max_tokens, s.parse], [4, 3, 0, 1, 1, 1, 1]);
  assert.strictEqual(a[HAIKU].errors.length, 1);
});

test('budget: a call that could pass --max-usd is refused and the run stops', async () => {
  const t = taskById['M2-a01'];
  const budget = e1.makeBudget(0.002, e1.PRICES, e2.MAX_TOKENS);
  await assert.rejects(trial(t, () => text(t.pass_trace.final), { budget }), (e) => e instanceof e1.BudgetError);
  const plan = { models: [HAIKU], tasks: [t, taskById['M2-a02']], arms: () => ['english', 'laconic'], runs: 1, seed: 1, profiles: inputs.profiles, texts };
  const client = fakeClient(() => text(t.pass_trace.final, 'end_turn', usage({ output_tokens: 3000 })));
  const run = await e2.runE2({ client, plan, budget: e1.makeBudget(0.006, e1.PRICES, e2.MAX_TOKENS), sleep: () => {} });
  assert.match(run.stopped, /stopped before/);
  assert.ok(run.trials.length < 4);
});

test('makeBudget: E1 keeps its 16000-token worst case, and E2 passes 8000', () => {
  // Haiku output costs $0.50 per million tokens: 16000 tokens are $0.008 and 8000 are $0.004.
  assert.throws(() => e1.makeBudget(0.0079).reserve(HAIKU, 0), e1.BudgetError);
  assert.doesNotThrow(() => e1.makeBudget(0.0081).reserve(HAIKU, 0));
  assert.doesNotThrow(() => e1.makeBudget(0.0041, e1.PRICES, 8000).reserve(HAIKU, 0));
  assert.throws(() => e1.makeBudget(0.0039, e1.PRICES, 8000).reserve(HAIKU, 0), e1.BudgetError);
});

test('run order: per model the task order is seeded, and the arms of a task run back to back', async () => {
  const tasks = ['M2-a01', 'M2-a02', 'M2-a03', 'M5-a01'].map((id) => taskById[id]);
  const plan = { models: [HAIKU, SONNET], tasks, arms: () => ['english', 'laconic'], runs: 2, seed: 7, profiles: inputs.profiles, texts };
  const go = async () => {
    const client = fakeClient(() => text('FINAL: {}'));
    const run = await e2.runE2({ client, plan, budget: e1.makeBudget(10, e1.PRICES, e2.MAX_TOKENS), sleep: () => {} });
    return run;
  };
  const a = await go();
  const b = await go();
  assert.deepStrictEqual(a.order, b.order);
  assert.notDeepStrictEqual(a.order[HAIKU], a.order[SONNET].length ? null : []);
  const haiku = a.trials.filter((t) => t.model === HAIKU);
  for (let i = 0; i < haiku.length; i += 2) {
    assert.strictEqual(haiku[i].task, haiku[i + 1].task);
    assert.strictEqual(haiku[i].run, haiku[i + 1].run);
    assert.notStrictEqual(haiku[i].arm, haiku[i + 1].arm);
  }
  assert.deepStrictEqual(haiku.map((t) => `${t.task}${t.arm}${t.run}`), b.trials.filter((t) => t.model === HAIKU).map((t) => `${t.task}${t.arm}${t.run}`));
});

test('cache misses: a call after the first of its prefix that reads nothing is flagged', () => {
  const tr = (task, reads) => ({ model: HAIKU, task, arm: 'english', run: 1, prefix: 'p', usage: reads.map((r) => ({ cache_read_input_tokens: r })) });
  const flags = e2.cacheMisses([tr('a', [0, 100]), tr('b', [0, 50])], { [HAIKU]: ['a', 'b'] });
  assert.deepStrictEqual(flags.map((f) => [f.task, f.call]), [['b', 1]]);
});

// ---------------------------------------------------------------- LOSSY

test('LOSSY rule: deletes never first, then do not, then other negations, then a condition', () => {
  const list = [
    { kind: 'negation', quote: 'Never email the customer.' },
    { kind: 'negation', quote: 'Do not open files.' },
    { kind: 'condition', quote: 'If the build fails, stop.' },
  ];
  const a = e2.lossyText('do not open files\nnever email customer', list);
  assert.deepStrictEqual([a.text, a.kind, a.line, a.atomIndex], ['do not open files\nemail customer', 'negation', 2, 0]);
  const b = e2.lossyText('report sources\ndo not open files', list);
  assert.deepStrictEqual([b.text, b.atomIndex], ['report sources\nopen files', 1]);
  const c = e2.lossyText('if build fails: stop\nreport', list);
  assert.deepStrictEqual([c.text, c.kind, c.atomIndex], ['stop\nreport', 'condition', 2]);
  const d = e2.lossyText('wait until build done, then report', [{ kind: 'condition', quote: 'until the build is done' }]);
  assert.strictEqual(d.text, 'wait, then report');
  assert.strictEqual(e2.lossyText('report both', list), null);
  // The same input always gives the same output.
  assert.deepStrictEqual(e2.lossyText('do not open files\nnever email customer', list), a);
});

test('LOSSY rule: each in-scope fixture but M4 loses one negation or condition, mapped to atoms with tasks', () => {
  for (const f of ['S1', 'S2', 'T1', 'M1', 'M2', 'M3', 'M5']) {
    const info = texts[f].lossyInfo;
    assert.ok(info && info.atom, `${f} has a deletion`);
    assert.ok(['negation', 'condition'].includes(info.kind));
    assert.ok(info.atoms.includes(info.atom));
    assert.notStrictEqual(texts[f].lossy, inputs.pairs[f].laconic);
    assert.ok(texts[f].lossy.length < inputs.pairs[f].laconic.length);
    for (const a of info.atoms) assert.ok(inputs.tasks.some((t) => t.atoms.includes(a)), `${a} has a task`);
  }
  // T1's deleted line states two atoms of the same kind, and both lose their rule.
  assert.deepStrictEqual(texts.T1.lossyInfo.atoms, ['T1.8', 'T1.9']);
  // M4's Laconic text has no negation and no condition that maps to an atom, so it has no LOSSY arm.
  assert.strictEqual(texts.M4.lossyInfo, null);
  assert.strictEqual(texts.M4.lossy, null);
});

test('LOSSY arm: runs only on the tasks that target the deleted atom', () => {
  const o = e2.parseArgs(['--stage', 'smoke', '--models', HAIKU, '--arms', 'english,laconic,lossy', '--only', 'S1-a01,S1-a08,S1-p03,M3-a01,M3-a09,M3-f05']);
  const sel = e2.selectTasks(o, inputs, texts);
  const withLossy = sel.tasks.filter((t) => sel.arms(t).includes('lossy')).map((t) => t.id);
  const lost = [...texts.S1.lossyInfo.atoms, ...texts.M3.lossyInfo.atoms];
  const want = sel.tasks.filter((t) => t.atoms.some((a) => lost.includes(a))).map((t) => t.id);
  assert.deepStrictEqual(withLossy, want);
  assert.ok(withLossy.length >= 2 && withLossy.length < sel.tasks.length);
});

test('LOSSY arm: in the paired pilot it covers every task on a deleted atom, outside the 30 with the English and LOSSY arms only', () => {
  const o = e2.parseArgs(['--stage', 'paired-pilot', '--models', HAIKU, '--arms', 'english,laconic,lossy']);
  const sel = e2.selectTasks(o, inputs, texts);
  const pilot = new Set(e2.pilotTaskIds(inputs.tasks));
  const lost = new Set(Object.values(texts).flatMap((x) => (x.lossyInfo ? x.lossyInfo.atoms : [])));
  const targets = inputs.tasks.filter((t) => t.atoms.some((a) => lost.has(a))).map((t) => t.id);
  const covered = sel.tasks.filter((t) => sel.arms(t).includes('lossy')).map((t) => t.id);
  assert.deepStrictEqual(covered.slice().sort(), targets.slice().sort());
  assert.ok(covered.length > 4, `${covered.length} tasks`);
  for (const id of sel.lossyOnly) {
    assert.ok(!pilot.has(id));
    assert.deepStrictEqual(sel.arms(taskById[id]), ['english', 'lossy']);
  }
  assert.strictEqual(sel.tasks.length, 30 + sel.lossyOnly.length);
  // Without the lossy arm the pilot is the 30 tasks.
  assert.strictEqual(e2.selectTasks(e2.parseArgs(['--stage', 'paired-pilot', '--models', HAIKU]), inputs, texts).tasks.length, 30);
});

test('pilot tasks: 30 tasks drawn round robin over the fixtures with a fixed seed, left out of full', () => {
  const pilot = e2.pilotTaskIds(inputs.tasks);
  assert.strictEqual(pilot.length, 30);
  assert.deepStrictEqual(e2.pilotTaskIds(structuredClone(inputs.tasks).reverse()).sort(), pilot.slice().sort());
  assert.strictEqual(new Set(pilot.map((id) => taskById[id].fixture)).size, 8);
  const full = e2.selectTasks(e2.parseArgs(['--stage', 'full', '--models', HAIKU]), inputs, texts);
  assert.ok(!full.tasks.some((t) => pilot.includes(t.id)));
  assert.strictEqual(full.tasks.length + 30, inputs.tasks.length);
});

// ---------------------------------------------------------------- results and report

// A client that replays each task's pass trace in the English arms, and in the Laconic and LOSSY arms
// either the pass trace (laconicPasses) or a reply with no FINAL line.
function e2eClient({ laconicPasses, tasks = inputs.tasks }) {
  const keyOf = (params) => JSON.stringify([params.system, params.tools, params.messages[0].content]);
  const known = new Map();
  for (const t of tasks) {
    for (const arm of ['english', 'english_b', 'laconic', 'lossy']) {
      if (!texts[t.fixture][arm]) continue;
      const b = e2.buildBase(inputs.profiles[t.profile], t, texts, arm);
      known.set(JSON.stringify([b.system, b.tools, b.turns[0]]), { t, arm });
    }
  }
  return fakeClient((params) => {
    const hit = known.get(keyOf(params));
    assert.ok(hit, 'the request belongs to a known task');
    if (hit.arm.startsWith('english') || laconicPasses) return replay(hit.t.pass_trace)(params);
    return text('Done.');
  });
}

test('main: a paired run writes the JSON and the report with every section', async () => {
  const s = setup();
  const lines = [];
  const code = await e2.main(['--stage', 'paired-pilot', '--models', HAIKU, '--arms', 'english,laconic,aa,lossy', '--runs', '2', '--out', s.out], {
    print: (m) => lines.push(m),
    printErr: (m) => lines.push(m),
    files: s.files,
    client: e2eClient({ laconicPasses: true }),
    sleep: () => {},
    resamples: 200,
    now: () => new Date('2026-12-21T10:11:12Z'),
  });
  const names = fs.readdirSync(s.out).sort();
  assert.deepStrictEqual(names, ['2026-12-21-101112Z-e2e3-claude-haiku-5-5-pilot.json', '2026-12-21-101112Z-e2e3-claude-haiku-5-5-pilot.md']);
  const report = fs.readFileSync(path.join(s.out, names[1]), 'utf8');
  for (const want of [
    '### E2: task success, Laconic against English',
    'Verdict: **',
    'BCa bootstrap cross-check',
    'CR2 over fixtures',
    'Fixture left out',
    'Excluding refusals',
    'Discriminating subset',
    'Worst fixture',
    'English success rate by fixture',
    '### Per-check pass rates',
    '### E3: cost',
    'standing text (S1, S2, T1)',
    'messages (M1 to M5)',
    'Dollars per completed task',
    'Receiver billed output tokens',
    'Visible output',
    'Decomposition',
    'A warm (decides)',
    'B cold',
    'C as measured',
    '| Token class |',
    'Model calls per task-run',
    'Cache: calls that read the cache',
    'Flagged cache misses',
    '### Sizing rule (evals/e2/PLAN.md section 7)',
    '### A/A check (English against English)',
    'The A/A check shows no difference',
    '### LOSSY assay',
    'LOSSY came out',
    'Outcome:',
  ]) {
    assert.ok(report.includes(want), `the report has "${want}"`);
  }
  const json = JSON.parse(fs.readFileSync(path.join(s.out, names[0]), 'utf8'));
  assert.strictEqual(json.meta.stage, 'paired-pilot');
  assert.strictEqual(json.meta.effort, 'medium');
  assert.strictEqual(json.meta.confirmatory, false);
  assert.strictEqual(json.gate.status, 'passed');
  assert.ok(json.meta.lossyOnlyTaskIds.length > 0);
  const m = json.analysis[HAIKU];
  assert.ok(m.e3.standing && m.e3.message, 'E3 is read per text type');
  assert.ok(m.sizing && 'n' in m.sizing || m.sizing.error, 'the sizing rule ran');
  assert.ok(json.trials.every((t) => t.error === null));
  assert.match(json.senderTokens.source, /token-counting endpoint/);
  // The exit code follows the outcome: 0 only for a pass, 4 for no pass to act on.
  assert.strictEqual(code, e2.exitCodeOf({ stage: 'paired-pilot', stopped: null, partial: false, analysis: json.analysis, models: [HAIKU] }), lines.join('\n'));
  assert.strictEqual(code === 0, e2.noPassReasons(m).length === 0 && !e2.failsBar(m));
});

test('main: a paired run with --only is -partial, gives no verdict and exits 4', async () => {
  const s = setup();
  const lines = [];
  const code = await e2.main(['--stage', 'paired-pilot', '--models', HAIKU, '--arms', 'english,laconic,lossy', '--only', 'S1,M3', '--runs', '1', '--out', s.out], {
    print: (m) => lines.push(m),
    printErr: (m) => lines.push(m),
    files: s.files,
    client: e2eClient({ laconicPasses: true }),
    sleep: () => {},
    resamples: 200,
    now: () => new Date('2026-12-21T10:11:12Z'),
  });
  assert.strictEqual(code, 4, lines.join('\n'));
  const names = fs.readdirSync(s.out).sort();
  assert.deepStrictEqual(names, ['2026-12-21-101112Z-e2e3-claude-haiku-5-5-partial.json', '2026-12-21-101112Z-e2e3-claude-haiku-5-5-partial.md']);
  const report = fs.readFileSync(path.join(s.out, names[1]), 'utf8');
  assert.match(report, /Partial result: Only S1, M3/);
  assert.match(report, /Verdict: none, because the result is partial/);
  const json = JSON.parse(fs.readFileSync(path.join(s.out, names[0]), 'utf8'));
  assert.deepStrictEqual(json.meta.only, ['S1', 'M3']);
});

test('main: a model that fails a bar exits 1, and LOSSY reads FAIL', async () => {
  const s = setup();
  const lines = [];
  const code = await e2.main(['--stage', 'paired-pilot', '--models', HAIKU, '--arms', 'english,laconic,lossy', '--runs', '1', '--out', s.out], {
    print: (m) => lines.push(m),
    printErr: (m) => lines.push(m),
    files: s.files,
    client: e2eClient({ laconicPasses: false }),
    sleep: () => {},
    resamples: 200,
  });
  assert.strictEqual(code, 1, lines.join('\n'));
  const json = JSON.parse(fs.readFileSync(path.join(s.out, fs.readdirSync(s.out).find((f) => f.endsWith('.json'))), 'utf8'));
  assert.strictEqual(json.analysis[HAIKU].e2.t.verdict, 'FAIL');
  assert.strictEqual(json.analysis[HAIKU].lossy.verdict, 'FAIL');
  assert.ok(e2.failsBar(json.analysis[HAIKU]));
});

test('exit codes: INCONCLUSIVE, a failed A/A or LOSSY check, a message bar not shown and a partial result give no pass', () => {
  const bars = (cost, output) => ({ cps: { outcome: cost }, output: { outcome: output } });
  const pass = { e2: { t: { verdict: 'PASS' } }, e3: { standing: bars('pass', 'pass'), message: bars('pass', 'pass') } };
  const run = (m, extra = {}) => e2.exitCodeOf({ stage: 'full', stopped: null, partial: false, analysis: { [HAIKU]: m }, models: [HAIKU], ...extra });
  assert.deepStrictEqual(e2.noPassReasons(pass), []);
  assert.strictEqual(run(pass), e2.EXIT.done);
  assert.strictEqual(run({ ...pass, e2: { t: { verdict: 'INCONCLUSIVE' } } }), e2.EXIT.noPass);
  assert.strictEqual(run({ ...pass, e2: { t: { verdict: 'FAIL' } } }), e2.EXIT.fail);
  // Not shown is accepted on standing text and not on messages (owner decision 2).
  assert.strictEqual(run({ ...pass, e3: { standing: bars('not_shown', 'pass'), message: bars('pass', 'pass') } }), e2.EXIT.done);
  assert.strictEqual(run({ ...pass, e3: { standing: bars('pass', 'pass'), message: bars('pass', 'not_shown') } }), e2.EXIT.noPass);
  assert.strictEqual(run({ ...pass, e3: { standing: bars('fail', 'pass'), message: bars('pass', 'pass') } }), e2.EXIT.fail);
  const aa = { ...pass, aa: { L: 0.01, U: 0.05 } };
  assert.match(e2.noPassReasons(aa).join(), /A\/A/);
  assert.strictEqual(run(aa, { stage: 'paired-pilot' }), e2.EXIT.noPass);
  const lossy = { ...pass, lossy: { verdict: 'PASS' } };
  assert.match(e2.noPassReasons(lossy).join(), /LOSSY/);
  assert.strictEqual(run({ ...pass, lossy: { verdict: 'FAIL' }, aa: { L: -0.03, U: 0.02 } }, { stage: 'paired-pilot' }), e2.EXIT.done);
  assert.strictEqual(run(pass, { partial: true }), e2.EXIT.noPass);
  assert.strictEqual(run(pass, { stopped: 'stopped before a call' }), e2.EXIT.fail);
  // smoke and calibrate give no verdict, and a finished one exits 0; a stopped one exits 1.
  assert.strictEqual(run({}, { stage: 'smoke' }), e2.EXIT.done);
  assert.strictEqual(run({}, { stage: 'calibrate', stopped: 'x' }), e2.EXIT.fail);
  assert.deepStrictEqual(e2.EXIT, { done: 0, fail: 1, usage: 2, gate: 3, noPass: 4 });
});

test('sizing: the report prints n, whether it is above the full task count, and the power', () => {
  const z = e2.sizing({ t: { s_d: 0.1 } }, 125);
  assert.strictEqual(z.fullTasks, 125);
  assert.strictEqual(z.n, require('./e2/stats.js').sizeN(0.1));
  assert.ok(z.n > 0 && typeof z.above === 'boolean' && z.powerAtFull > 0 && z.powerAtFull < 1);
  assert.match(e2.sizing({ t: { s_d: 0 } }, 125).error, /s_d is 0/);
  assert.ok(e2.sizing({ error: 'no tasks' }, 125).error);
});

test('budget: the models of one command run in parallel and together never pass the cap', async () => {
  const tasks = ['M2-a01', 'M2-a02', 'M2-a03', 'M5-a01', 'M3-a01'].map((id) => taskById[id]);
  const plan = { models: [HAIKU, SONNET, OPUS], tasks, arms: () => ['english', 'laconic'], runs: 3, seed: 3, profiles: inputs.profiles, texts };
  const client = fakeClient(async () => {
    await new Promise((r) => setImmediate(r));
    return text('FINAL: {}', 'end_turn', usage({ input_tokens: 3000, cache_read_input_tokens: 0, output_tokens: e2.MAX_TOKENS }));
  });
  const budget = e2.makeBudget(0.5);
  const run = await e2.runE2({ client, plan, budget, sleep: () => {} });
  assert.match(run.stopped, /stopped before/);
  assert.ok(budget.state.spent <= 0.5, `spent ${budget.state.spent}`);
  assert.strictEqual(budget.state.inFlight, 0);
  assert.ok(budget.state.reserved < 1e-9);
});

test('budget: a call reserves its worst case until it is recorded, and a resumed result counts against the cap', () => {
  const price = require('./e2/price.js');
  const b = e2.makeBudget(0.01);
  const t1 = b.reserve(HAIKU, 0);
  const t2 = b.reserve(HAIKU, 0);
  assert.throws(() => b.reserve(HAIKU, 0), e1.BudgetError, 'two calls in flight hold $0.008 of the $0.01');
  b.release(t2);
  const u = { input_tokens: 100, cache_creation_input_tokens: 10000, cache_creation: { ephemeral_5m_input_tokens: 10000, ephemeral_1h_input_tokens: 0 }, cache_read_input_tokens: 0, output_tokens: 10 };
  b.record(HAIKU, u, t1);
  const want = price.costIn(HAIKU, u, 'C');
  assert.ok(Math.abs(b.state.spent - want) < 1e-12);
  assert.ok(want > e1.costOf(HAIKU, u, e1.PRICES), 'a 5-minute cache write costs 1.25 times the input price');
  assert.strictEqual(b.state.inFlight, 0);
  const cached = e2.makeBudget(1);
  cached.record(SONNET, { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 1e5, output_tokens: 0 }, cached.reserve(SONNET, 0));
  assert.ok(Math.abs(cached.state.spent - 0.01) < 1e-12, 'a cache read is charged at the cache read price, as billed');
  const resumed = e2.makeBudget(1, { spentBefore: 0.999 });
  assert.throws(() => resumed.reserve(HAIKU, 0), e1.BudgetError);
  assert.deepStrictEqual([resumed.state.spent, resumed.state.spentBefore, resumed.state.thisRun], [0.999, 0.999, 0]);
});

test('main: a smoke run is named -smoke, and --resume reruns only the trials that ended in an error', async () => {
  const s = setup({ review: false });
  let fail = true;
  const t = taskById['M2-a01'];
  const client = fakeClient((params) => {
    if (fail && params.messages[0].content.includes(inputs.pairs.M2.laconic)) throw Object.assign(new Error('gateway'), { status: 502 });
    return text(t.pass_trace.final);
  });
  const opts = { ...quiet, files: s.files, client, sleep: () => {}, resamples: 200 };
  assert.strictEqual(await e2.main(['--stage', 'smoke', '--models', HAIKU, '--only', 'M2-a01,M2-a02', '--out', s.out], opts), 0);
  const first = fs.readdirSync(s.out).find((f) => f.endsWith('.json'));
  assert.match(first, /-e2e3-claude-haiku-5-5-smoke\.json$/);
  const prev = JSON.parse(fs.readFileSync(path.join(s.out, first), 'utf8'));
  assert.strictEqual(prev.trials.filter((x) => x.error).length, 2);
  fail = false;
  const before = client.calls.length;
  assert.strictEqual(await e2.main(['--stage', 'smoke', '--models', HAIKU, '--only', 'M2-a01,M2-a02', '--out', s.out, '--resume', path.join(s.out, first)], opts), 0);
  assert.strictEqual(client.calls.length - before, 2, 'only the 2 error trials ran again');
  const second = JSON.parse(fs.readFileSync(path.join(s.out, fs.readdirSync(s.out).filter((f) => f.endsWith('.json')).find((f) => f !== first)), 'utf8'));
  assert.strictEqual(second.meta.spentBefore, prev.meta.spent, 'the spend of the resumed result counts against the cap');
  assert.ok(Math.abs(second.meta.spent - (prev.meta.spent + second.meta.spentThisRun)) < 1e-12);
  // A resume with other models or another --only is refused.
  assert.strictEqual(await e2.main(['--stage', 'smoke', '--models', SONNET, '--only', 'M2-a01,M2-a02', '--out', s.out, '--resume', path.join(s.out, first)], opts), 2);
  assert.strictEqual(await e2.main(['--stage', 'smoke', '--models', HAIKU, '--only', 'M2-a01', '--out', s.out, '--resume', path.join(s.out, first)], opts), 2);
  // A result from another stage cannot be resumed.
  assert.strictEqual(await e2.main(['--stage', 'calibrate', '--models', HAIKU, '--only', 'M2-a01', '--out', s.out, '--resume', path.join(s.out, first)], opts), 2);
});

test('main: a resume prices only the trials left, and its cap counts the earlier spend once', async () => {
  const s = setup({ review: false });
  const t = taskById['M2-a01'];
  const client = fakeClient((params) => {
    if (params.messages[0].content.includes(inputs.pairs.M2.laconic)) throw Object.assign(new Error('gateway'), { status: 502 });
    return text(t.pass_trace.final);
  });
  const args = ['--stage', 'smoke', '--models', HAIKU, '--only', 'M2-a01,M2-a02'];
  assert.strictEqual(await e2.main([...args, '--out', s.out], { ...quiet, files: s.files, client, sleep: () => {}, resamples: 200 }), 0);
  const file = path.join(s.out, fs.readdirSync(s.out).find((f) => f.endsWith('.json')));
  const prev = JSON.parse(fs.readFileSync(file, 'utf8'));
  prev.meta.spent = 5;
  fs.writeFileSync(file, JSON.stringify(prev));
  const o = e2.parseArgs(args);
  const selection = e2.selectTasks(o, inputs, texts);
  const whole = e2.planCost(o, selection, inputs, texts);
  const kept = new Set(prev.trials.filter((x) => !x.error).map((x) => `${x.model}|${x.task}|${x.arm}|${x.run}`));
  const left = e2.planCost(o, selection, inputs, texts, kept);
  assert.deepStrictEqual([whole.trials, left.trials, left.kept], [4, 2, 2]);
  assert.ok(Math.abs(left.expected - whole.expected / 2) < 1e-12);
  // A cap between the earlier spend plus the trials left and the earlier spend plus the whole plan passes.
  const cap = (5 + (left.expected + whole.expected) / 2).toFixed(4);
  const lines = [];
  const opts = { print: (m) => lines.push(m), printErr: (m) => lines.push(m), files: s.files };
  assert.strictEqual(await e2.main([...args, '--dry-run', '--max-usd', cap, '--resume', file], opts), 0, lines.join('\n'));
  assert.match(lines.join('\n'), /2 finished trial\(s\) are kept and 2 are left to run/);
  // A cap below the earlier spend plus the trials left is refused, and the message says both figures.
  lines.length = 0;
  assert.strictEqual(await e2.main([...args, '--dry-run', '--max-usd', '5', '--resume', file], opts), 3);
  assert.match(lines.join('\n'), /expected cost of the 2 trial\(s\) left, .* plus the \$5\.000 the resumed result has spent, is above the cap \$5\.00/);
});

test('agent loop: an empty reply before the last scripted turn is dropped from the history and the trial is graded', async () => {
  const two = inputs.tasks.find((x) => x.scenario.turns.length === 2);
  const rest = replay(two.pass_trace);
  const respond = (params, n) => (n === 1 ? { content: [], stop_reason: 'end_turn', usage: usage() } : rest(params));
  const { r, client } = await trial(two, respond);
  assert.strictEqual(r.error, null);
  assert.strictEqual(typeof r.pass, 'boolean');
  for (const c of client.calls) assert.ok(c.messages.every((m) => m.role !== 'assistant' || m.content.length > 0), 'no empty assistant message is sent');
  assert.deepStrictEqual(client.calls[1].messages.map((m) => [m.role, typeof m.content]), [['user', 'string'], ['user', 'string']]);
});

test('main: an unexpected error stops the run early and keeps the finished trials, so the result can be resumed', async () => {
  const s = setup({ review: false });
  const t = taskById['M2-a01'];
  let n = 0;
  const client = fakeClient(() => {
    n += 1;
    if (n === 3) {
      return {
        content: [{ type: 'text', text: t.pass_trace.final }],
        stop_reason: 'end_turn',
        get usage() {
          throw new RangeError('a usage block the runner cannot read');
        },
      };
    }
    return text(t.pass_trace.final);
  });
  const lines = [];
  const code = await e2.main(['--stage', 'smoke', '--models', HAIKU, '--only', 'M2-a01,M2-a02', '--out', s.out], {
    print: (m) => lines.push(m),
    printErr: (m) => lines.push(m),
    files: s.files,
    client,
    sleep: () => {},
    resamples: 200,
  });
  assert.strictEqual(code, e2.EXIT.fail, lines.join('\n'));
  const json = JSON.parse(fs.readFileSync(path.join(s.out, fs.readdirSync(s.out).find((f) => f.endsWith('.json'))), 'utf8'));
  assert.match(json.meta.stopped, /a usage block the runner cannot read/);
  assert.strictEqual(json.trials.length, 2, 'the 2 trials finished before the error are written');
  assert.ok(json.meta.spent > 0);
});

test('budget: usage that cannot be priced is charged the worst case of the call, and the run goes on', () => {
  const b = e2.makeBudget(1);
  const ticket = b.reserve(HAIKU, 1000);
  const bad = { input_tokens: 10, cache_creation_input_tokens: 500, cache_creation: { ephemeral_5m_input_tokens: 1, ephemeral_1h_input_tokens: 0 }, cache_read_input_tokens: 0, output_tokens: 5 };
  assert.doesNotThrow(() => b.record(HAIKU, bad, ticket));
  assert.ok(Math.abs(b.state.spent - ticket.worst) < 1e-12);
  assert.deepStrictEqual([b.state.inFlight, b.state.priceErrors.length], [0, 1]);
  assert.match(b.state.priceErrors[0], /cache_creation/);
});

test('agent loop: a usage block whose cache split does not add up is kept as 5-minute writes, so the analysis can price it', async () => {
  const t = taskById['M2-a01'];
  const bad = usage({ cache_creation_input_tokens: 50, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 } });
  const { r } = await trial(t, () => text(t.pass_trace.final, 'end_turn', bad), { budget: e2.makeBudget(1) });
  assert.strictEqual(r.error, null);
  assert.deepStrictEqual(r.usage[0].cache_creation, { ephemeral_5m_input_tokens: 50, ephemeral_1h_input_tokens: 0 });
  assert.match(r.usage[0].usage_note, /did not add up/);
  const trials = ['english', 'laconic'].map((arm) => ({ ...r, arm }));
  assert.doesNotThrow(() => e2.analyze({ trials, models: [HAIKU], arms: ['english', 'laconic'], seed: 1, resamples: 50 }));
});

test('resultName: date, UTC time, e2e3 and the models', () => {
  assert.strictEqual(e2.resultName('2026-12-21', '101112', [HAIKU, SONNET], '-calibrate'), '2026-12-21-101112Z-e2e3-claude-haiku-5-5+claude-sonnet-5-5-calibrate');
  assert.strictEqual(e2.resultName('2026-12-21', '101112', [HAIKU], ''), '2026-12-21-101112Z-e2e3-claude-haiku-5-5');
});

test('the runner uses no randomness or clock outside main', () => {
  const src = fs.readFileSync(path.join(__dirname, 'eval-e2.js'), 'utf8');
  assert.ok(!/Math\.random/.test(src));
  assert.strictEqual((src.match(/new Date\(\)/g) || []).length, 1, 'only main reads the clock');
});

// ---------------------------------------------------------------- the eval-e2 workflow

const E2_WORKFLOW = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'eval-e2.yml'), 'utf8');
function e2Steps(yml) {
  const lines = yml.split('\n');
  const steps = [];
  for (const line of lines.slice(lines.indexOf('    steps:') + 1)) {
    if (/^ {6}#/.test(line)) continue;
    if (/^ {6}- /.test(line)) steps.push([line]);
    else if (steps.length && (line === '' || /^ {8}/.test(line))) steps[steps.length - 1].push(line);
    else if (steps.length) break;
  }
  return steps.map((s) => s.join('\n').replace(/\n+$/, ''));
}

test('workflow: write access on the job only, no token in the checkout, and no AWS', () => {
  assert.match(E2_WORKFLOW, /^permissions:\n {2}contents: read\n\n/m);
  assert.match(E2_WORKFLOW, /^ {2}e2:\n(?: {4}.*\n)*? {4}permissions:\n {6}contents: write\n {4}steps:\n/m);
  assert.strictEqual((E2_WORKFLOW.match(/contents: write/g) || []).length, 1);
  assert.doesNotMatch(E2_WORKFLOW, /AWS_|aws-actions|id-token|bedrock/i);
  assert.match(e2Steps(E2_WORKFLOW)[0], /^ {6}- uses: actions\/checkout@v\d+\n {8}with:\n {10}persist-credentials: false$/);
});

test('workflow: the stage choices are the runner stages, and inputs reach scripts through the environment', () => {
  const options = /^ {6}stage:\n(?: {8}.*\n)*? {8}options:\n((?: {10}- .*\n)+)/m.exec(E2_WORKFLOW)[1].trim().split('\n').map((l) => l.trim().slice(2));
  assert.deepStrictEqual(options, Object.keys(e2.STAGES));
  assert.match(E2_WORKFLOW, /^ {8}type: boolean\n {8}default: false$/m);
  for (const step of e2Steps(E2_WORKFLOW)) {
    const i = step.indexOf('        run: |');
    if (i >= 0) assert.doesNotMatch(step.slice(i), /\$\{\{/, step.split('\n')[0]);
  }
});

test('workflow: the API key reaches only the count and harness steps, and the save step pushes to e2-results', () => {
  const steps = e2Steps(E2_WORKFLOW);
  const find = (s) => steps.findIndex((x) => x.startsWith(`      - name: ${s}`));
  const count = find('Count the fixtures on each model');
  const harness = find('Run E2 and E3');
  const copy = find('Copy the token counts to the results');
  const upload = steps.findIndex((s) => s.includes('uses: actions/upload-artifact@'));
  const save = find('Save results to the e2-results branch');
  assert.ok(count >= 0 && harness > count && copy > harness && upload > copy && save > upload, `${count} ${harness} ${copy} ${upload} ${save}`);
  assert.strictEqual(E2_WORKFLOW.split('\n').filter((l) => l.includes('${{ secrets.')).length, 2);
  for (const i of [count, harness]) assert.match(steps[i], /^ {10}ANTHROPIC_API_KEY: \$\{\{ secrets\.ANTHROPIC_API_KEY \}\}$/m);
  assert.match(steps[harness], /node tools\/eval-e2\.js "\$\{args\[@\]\}"/);
  assert.match(steps[harness], /^ {10}OUT: evals\/results\/run-\$\{\{ github\.run_id \}\}$/m);
  assert.match(steps[count], /node tools\/count-claude\.js --models "\$MODELS"/);
  assert.match(steps[copy], /cp fixtures\/counts-claude\.json "\$OUT\/counts-claude\.json"/);
  assert.match(steps[upload], /^ {10}name: e2-results$/m);
  const s = steps[save];
  assert.doesNotMatch(s, /ANTHROPIC|\$\{\{ secrets\./);
  assert.match(s, /^ {8}if: always\(\) && hashFiles\(format\('evals\/results\/run-\{0\}\/\*', github\.run_id\)\) != ''$/m);
  assert.match(s, /^ {10}BRANCH: e2-results$/m);
  assert.match(s, /for try in 1 2 3 4 5; do/);
});

test('workflow: the resume step writes no token to disk', () => {
  const steps = e2Steps(E2_WORKFLOW);
  const resume = steps.find((x) => x.startsWith('      - name: Fetch the result to resume'));
  assert.ok(resume);
  assert.doesNotMatch(resume, /git config/);
  assert.doesNotMatch(resume, /git remote add/);
  assert.match(resume, /git -c "http\.\$SERVER\/\.extraheader=\$auth" fetch/);
  assert.match(resume, /rm -rf "\$work"/);
  assert.match(resume, /echo "file=\$RUNNER_TEMP\/e2-resume\.json" >> "\$GITHUB_OUTPUT"/);
  // Only the save step, which runs after the harness, writes the token to a config file.
  const harness = steps.findIndex((x) => x.startsWith('      - name: Run E2 and E3'));
  steps.forEach((x, i) => {
    if (/git config "http\./.test(x)) assert.ok(i > harness, x.split('\n')[0]);
  });
});

test('workflow: a full run of Opus needs the confirm_opus input, which maps to --confirm-opus', () => {
  assert.match(E2_WORKFLOW, /if \[ "\$CONFIRM_OPUS" = 'true' \]; then args\+=\(--confirm-opus\); fi/);
  assert.throws(() => e2.parseArgs(['--stage', 'full', '--models', OPUS]), e2.GateError);
});
