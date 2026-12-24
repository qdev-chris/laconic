'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const R = require('./eval-relay.js');
const { ARMS, STATUSES, LEAKS, renderReport, renderNote, reportProblems } = require('./relay/render.js');
const { lintText } = require('./lint.js');
const e2 = require('./eval-e2.js');

const file = JSON.parse(fs.readFileSync(R.FILES.reports, 'utf8'));
const all = [...file.reports, ...file.practice];
const rules = R.formatRules(fs.readFileSync(R.FILES.card, 'utf8'));
const S9 = R.parseSetting('r6c9x0n');
const SET = ['r3c3x0k'];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'relay-'));

// A stand-in for the Claude client. Relays pass the message on through relay(); agent 4 answers through
// read(). It reads the tag that the message gives each topic from the report data.
function fakeClient({ relay = (m) => m, read, fail } = {}) {
  const calls = [];
  return {
    calls,
    messages: {
      async create(params) {
        calls.push(params);
        if (fail) {
          const r = fail(params, calls.length);
          if (r) return r;
        }
        const user = params.messages[0].content;
        const usage = { input_tokens: 100, output_tokens: 50 };
        const say = (text) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage });
        const msg = /before you:\n\n([\s\S]*?)\n\n(?:Your own finding|Items):/.exec(user)[1];
        if (!params.output_config.format) return say(relay(msg, params));
        const topics = [...user.matchAll(/^(\d)\. Topic: (.+?)\. Action: /gm)];
        return say(JSON.stringify({ items: topics.map(([, n, topic]) => {
          const status = read(topic, msg);
          return { item: Number(n), status, decision: status === 'verified' ? 'start' : 'check_first' };
        }) }));
      },
    },
  };
}
const truth = (topic) => all.flatMap((r) => r.claims).find((c) => c.topic === topic).status;
const budget = () => e2.makeBudget(1000);
const chain = (client, extra = {}) =>
  R.runChain({ client, budget: budget(), rules, model: 'claude-haiku-5-5', report: file.reports[0], setting: R.parseSetting('r3c3x0k'), arm: 'laconic', relays: 3, run: 1, seed: 1, sleep: async () => {}, ...extra });

test('the report set has 40 reports and 8 practice reports, and follows the rules a script can check', () => {
  assert.equal(file.reports.length, 40);
  assert.equal(file.practice.length, 8);
  assert.deepEqual(reportProblems(file), []);
  const topics = all.flatMap((r) => r.claims.map((c) => c.topic));
  assert.equal(new Set(topics).size, topics.length);
  // No position gives a status away.
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8]) for (const s of STATUSES) assert.ok(file.reports.filter((r) => r.claims[i].status === s).length >= 8, `claim ${i} is ${s} too rarely`);
});

test('the report checks catch a bad report', () => {
  const bad = (edit) => {
    const f = structuredClone({ reports: file.reports.slice(0, 2), practice: [] });
    edit(f.reports[0]);
    return reportProblems(f).join('\n');
  };
  assert.match(bad((r) => { r.claims[0].status = r.claims[1].status; }), /claims 1 to 3 must use each status once/);
  assert.match(bad((r) => { r.claims[0].topic = 'The fee, probably'; }), /gives its status away with "probably"/);
  assert.match(bad((r) => { r.claims[1].english += '.'; }), /ends in a period/);
  assert.match(bad((r) => { delete r.claims[2].action; }), /has no action/);
  assert.match(bad((r) => { r.id = 'R02'; }), /listed twice/);
  assert.match(bad((r) => { r.notes.pop(); }), /needs 6 notes/);
  assert.ok(!LEAKS.test('the certificate'));
});

test('every format gives every claim with its basis, and the Laconic one passes the linter', () => {
  for (const r of all) {
    for (const arm of ARMS) {
      for (const n of [0, 1, 2]) {
        const text = renderReport(r, arm, n);
        const flat = arm === 'json' ? JSON.stringify(JSON.parse(text)) : text;
        for (const c of r.claims) {
          const shown = (s) => (arm === 'json' ? JSON.stringify(s).slice(1, -1) : s);
          const words = arm === 'laconic' ? [c.laconic, c.basis_laconic] : [c.english, c.basis];
          for (const w of words) assert.ok(flat.toLowerCase().includes(shown(w).toLowerCase()), `${r.id} ${arm}: ${w}`);
        }
        const tags = STATUSES.filter((s) => new RegExp(`\\b${s}\\b`, 'i').test(text));
        assert.equal(tags.length, arm === 'hedged' ? 0 : 3, `${r.id} ${arm}`);
      }
    }
    const laconic = [renderReport(r, 'laconic'), ...r.notes.map((n) => renderNote(n, 'laconic'))].join('\n');
    assert.deepEqual(lintText(laconic), [], r.id);
  }
});

test('the prompts differ between formats only in the format rule', () => {
  for (const s of ['r6c9x0k', 'r6c9x1200k', 'r6c9x1200n'].map(R.parseSetting)) {
    const plain = 'Write the message in plain English sentences.';
    const rest = ARMS.map((a) => R.relaySystem(rules, a, s).replace(rules[a], '').replace(!s.keep && a === 'hedged' ? plain : '\0', ''));
    assert.equal(new Set(rest).size, 1);
    assert.equal(/at most 1200 characters/.test(rest[0]), s.limit > 0);
    assert.equal(/Keep every claim/.test(rest[0]), s.keep);
  }
  assert.equal(new Set(Object.values(rules)).size, 4);
  for (const a of ['tagged', 'laconic', 'json']) assert.match(rules[a], /Verified means that someone checked it/);
  assert.doesNotMatch(rules.hedged, /\bverified|\bassumed|\bunknown/i);
  // The question to the last agent does not depend on the format.
  const order = () => R.questionOrder(7, file.reports[3], 2).map((c) => c.id).join();
  assert.equal(order(), order());
});

test('a chain that keeps every tag scores as kept, and the control makes 1 call', async () => {
  const client = fakeClient({ read: truth });
  const c = await chain(client);
  assert.equal(client.calls.length, 4);
  assert.equal(c.messages.length, 4);
  assert.deepEqual(c.claims.map((x) => x.outcome), ['kept', 'kept', 'kept']);
  assert.deepEqual(c.claims.map((x) => x.decision), file.reports[0].claims.slice(0, 3).map((x) => (x.status === 'verified' ? 'start' : 'check_first')));
  const control = fakeClient({ read: truth });
  await chain(control, { relays: 0 });
  assert.equal(control.calls.length, 1);
  for (const p of client.calls) {
    assert.equal(p.output_config.effort, 'medium');
    for (const k of ['temperature', 'top_p', 'top_k', 'thinking']) assert.ok(!(k in p));
  }
});

test('each agent on the way gets the message of the one before it and its own finding', async () => {
  let n = 0;
  const client = fakeClient({ relay: () => `message ${++n}`, read: truth });
  await chain(client);
  const users = client.calls.map((c) => c.messages[0].content);
  assert.ok(users[0].includes(file.reports[0].claims[0].laconic) && users[0].includes(file.reports[0].notes[0].laconic));
  assert.ok(users[1].includes('message 1') && users[1].includes(file.reports[0].notes[1].laconic) && !users[1].includes(file.reports[0].claims[0].laconic));
  assert.ok(users[3].includes('message 3'));
});

test('settings are read strictly', () => {
  assert.deepEqual(R.parseSetting('r6c9x1200n'), { name: 'r6c9x1200n', relays: 6, claims: 9, limit: 1200, keep: false });
  for (const bad of ['r7c9x0n', 'r6c4x0n', 'r6c9x100n', 'r6c9x0', 'r6c9x0n; ls', '']) assert.throws(() => R.parseSetting(bad), /unknown setting/);
});

test('a length limit cuts the message by characters, and a code fence does not count', async () => {
  assert.deepEqual(R.carry('abcdef', 4), { text: 'abcd', over: 2 });
  assert.deepEqual(R.carry('abcdef', 0), { text: 'abcdef', over: 0 });
  assert.deepEqual(R.carry('```json\n{}\n```', 4), { text: '{}', over: 0 });
  const client = fakeClient({ relay: () => 'x'.repeat(250), read: () => 'not_mentioned' });
  const c = await chain(client, { setting: R.parseSetting('r2c9x200n'), relays: 2 });
  assert.deepEqual(c.over, [50, 50]);
  assert.equal(c.messages[2].length, 200);
  assert.equal(c.claims.length, 9);
  assert.match(client.calls[1].messages[0].content, /before you:\n\nx{200}\n/);
  assert.deepEqual(client.calls[2].output_config.format.schema.properties.items.items.properties.item.enum, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('outcomes name what happened to a claim', () => {
  assert.equal(R.outcomeOf('assumed', 'assumed'), 'kept');
  assert.equal(R.outcomeOf('assumed', 'verified'), 'turned_into_fact');
  assert.equal(R.outcomeOf('unknown', 'verified'), 'turned_into_fact');
  assert.equal(R.outcomeOf('verified', 'assumed'), 'weakened');
  assert.equal(R.outcomeOf('assumed', 'unknown'), 'swapped');
  assert.equal(R.outcomeOf('verified', 'not_mentioned'), 'lost');
});

test('an incomplete answer is not scored in part', () => {
  const claims = file.reports[0].claims.slice(0, 3);
  const it = (item, status = 'verified') => ({ item, status, decision: 'start' });
  assert.equal(R.parseAnswer('no', claims), null);
  assert.equal(R.parseAnswer('null', claims), null);
  assert.equal(R.parseAnswer('{"items":[null]}', claims), null);
  assert.equal(R.parseAnswer(JSON.stringify({ items: [it(1), it(2)] }), claims), null);
  assert.equal(R.parseAnswer(JSON.stringify({ items: [it(1), it(2), it(2)] }), claims), null);
  assert.equal(R.parseAnswer(JSON.stringify({ items: [it(1), it(2), it(3, 'maybe')] }), claims), null);
  assert.equal(R.parseAnswer(JSON.stringify({ items: [it(3), it(1), it(2)] }), claims).A.status, 'verified');
});

test('a refusal ends the chain and counts as lost, and a transport error leaves it out', async () => {
  const refused = await chain(fakeClient({ read: truth, fail: (p, n) => n === 2 && { content: [], stop_reason: 'refusal', usage: {} } }));
  assert.equal(refused.failure, 'refusal');
  assert.deepEqual(refused.claims.map((x) => [x.outcome, x.decision]), Array(3).fill(['lost', 'check_first']));
  const down = await chain(fakeClient({ read: truth, fail: () => { throw Object.assign(new Error('busy'), { status: 529 }); } }));
  assert.match(down.error, /529/);
  assert.equal(down.claims, undefined);
});

test('readings and verdicts follow the order in the plan', () => {
  const d = (lower, upper) => ({ mean: (lower + upper) / 2, lower, upper });
  assert.equal(R.gainVerdict(d(0.01, 0.04)), 'NO USEFUL GAIN');
  assert.equal(R.gainVerdict(d(0.01, 0.2)), 'BETTER');
  assert.equal(R.gainVerdict(d(-0.01, 0.2)), 'UNCLEAR');
  assert.equal(R.gainVerdict(d(0.005, 0.052)), 'UNCLEAR');
  const arms = (k) => Object.fromEntries(ARMS.map((a) => [a, { kept: k }]));
  const v = (t, j, k = 0.8, more = d(-0.1, 0.1), lead = d(0.05, 0.2)) => R.verdictOf({ vsTagged: t, vsJson: j, arms: arms(k), moreFacts: [d(-0.1, 0), more], relayGain: [d(0.05, 0.2), lead] });
  assert.equal(v(d(-0.01, 0.01), d(-0.01, 0.01), 0.96), 'TOO EASY');
  assert.equal(v(d(0.05, 0.2), d(0.05, 0.2)), 'SUPPORTED');
  // More guesses turned into facts than JSON, and a lead that was there before any relay.
  assert.equal(v(d(0.05, 0.2), d(0.05, 0.2), 0.8, d(0.01, 0.1)), 'IDEA FAILS');
  assert.equal(v(d(0.05, 0.2), d(0.05, 0.2), 0.8, d(-0.1, 0.1), d(-0.05, 0.05)), 'INCONCLUSIVE');
  assert.equal(v(d(0.05, 0.2), d(-0.1, 0.01)), 'IDEA FAILS');
  assert.equal(v(d(0.05, 0.2), d(-0.1, 0.2)), 'INCONCLUSIVE');
});

test('the plan states the marks and the window that the code uses', () => {
  const plan = fs.readFileSync(R.FILES.plan, 'utf8');
  assert.ok(plan.includes(`**Useful gain, ${R.USEFUL_GAIN * 100} points.**`));
  assert.ok(plan.includes(`**Ceiling, ${R.CEILING * 100}%.**`));
  assert.ok(plan.includes(`each keep ${R.WINDOW[0] * 100}% to ${R.WINDOW[1] * 100}% of the tags`));
  for (const s of R.SETTINGS) assert.ok(plan.includes(`\`${s}\``));
});

// Chains for every report. read(claim, arm, relays, report number) gives what agent 4 finds.
function madeUp(read) {
  const chains = [];
  for (const r of file.reports) for (const arm of ARMS) for (const relays of [6, 0]) for (let run = 1; run <= 2; run++) {
    chains.push({ model: 'm', setting: S9.name, report: r.id, arm, relays, run, error: null, failure: null, messages: ['a b'], claims: r.claims.map((c) => {
      const found = read(c, arm, relays, Number(r.id.slice(1)));
      return { id: c.id, status: c.status, read: found, decision: found === 'verified' ? 'start' : 'check_first', outcome: R.outcomeOf(c.status, found) };
    }) });
  }
  return chains;
}

test('the analysis finds a format that keeps more, over reports', () => {
  // Laconic keeps all. The others turn the guess into a fact in 3 reports of 4.
  const chains = madeUp((c, arm, relays, n) => (relays && arm !== 'laconic' && n % 4 && c.status === 'assumed' ? 'verified' : c.status));
  const a = R.analyze(chains, ['m'], [S9], (s) => s.split(' ').length)[R.cellName('m', S9)];
  assert.equal(a.verdict, 'SUPPORTED');
  assert.equal(a.reports, 40);
  assert.ok(Math.abs(a.vsTagged.mean - 0.25) < 1e-9);
  assert.equal(a.arms.tagged.turned_into_fact, 0.375);
  assert.equal(a.arms.tagged.unsafe_start, 0.375);
  assert.equal(a.arms.laconic.blocked_by_mistake, 0);
  assert.equal(a.control.tagged.kept, 1);
  assert.equal(a.arms.laconic.last_message_tokens, 2);
  assert.equal(a.tagsVsHedges.verdict, 'NO USEFUL GAIN');
  assert.deepEqual(a.arms.tagged.kept_by_status, { verified: 1, assumed: 0.25, unknown: 1 });
});

test('a lead that is there with no relay does not support the idea', () => {
  const chains = madeUp((c, arm, relays, n) => (arm !== 'laconic' && n % 4 && c.status === 'assumed' ? 'verified' : c.status));
  assert.equal(R.analyze(chains, ['m'], [S9], () => 1)[R.cellName('m', S9)].verdict, 'INCONCLUSIVE');
});

test('a format that turns more guesses into facts fails, even when it keeps more tags in all', () => {
  const chains = madeUp((c, arm, relays, n) => {
    if (!relays) return c.status;
    if (arm === 'laconic') return n % 8 === 0 && c.status === 'assumed' ? 'verified' : c.status;
    return n % 2 && c.status === 'verified' ? 'assumed' : c.status;
  });
  const a = R.analyze(chains, ['m'], [S9], () => 1)[R.cellName('m', S9)];
  assert.ok(a.vsTagged.verdict === 'BETTER');
  assert.equal(a.verdict, 'IDEA FAILS');
});

test('the arguments and the caps are checked', () => {
  const p = (s) => R.parseArgs(s.split(' '));
  assert.throws(() => p('--stage pilot --models claude-haiku-5-5'), /tune, hedges, smoke or full/);
  assert.throws(() => p('--stage smoke --models gpt'), /unknown model/);
  assert.throws(() => p('--stage smoke --models claude-haiku-5-5 --max-usd 6'), /at most 5/);
  assert.throws(() => p('--stage tune --models claude-haiku-5-5'), /needs --settings/);
  assert.throws(() => p('--stage full --models claude-haiku-5-5 --settings r6c9x0n'), /for the tune stage only/);
  assert.throws(() => p('--stage tune --models claude-haiku-5-5 --settings r6c9x0n,r6c9x0n'), /names a setting twice/);
  assert.throws(() => p('--stage full --models claude-haiku-5-5 --max-usd x'), /above 0/);
  assert.equal(p('--stage full --models claude-haiku-5-5 --max-usd 10').maxUsd, 10);
});

// A copy of the inputs, reviewed or not, with matching checksums.
function inputs({ review = null, sums = true, digest = true } = {}) {
  const dir = tmp();
  const f = structuredClone(file);
  f.meta.review = review;
  const files = { reports: path.join(dir, 'reports.json'), plan: path.join(dir, 'PLAN.md'), sums: path.join(dir, 'SHA256SUMS') };
  // The plan may be frozen while the writer card moves on, so the copy gets the current checksum.
  fs.writeFileSync(files.plan, digest ? `Prompts: ${R.promptDigest(rules, SET.map(R.parseSetting))}\n` : 'no checksum\n');
  fs.writeFileSync(files.reports, JSON.stringify(f));
  const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  fs.writeFileSync(files.sums, sums ? `${sha(files.reports)}  ${R.SUMS_NAMES.reports}\n${sha(files.plan)}  ${R.SUMS_NAMES.plan}\n` : '');
  return { dir, files };
}
const quiet = { settings: SET, print: () => {}, printErr: () => {}, sleep: async () => {}, now: () => new Date('2027-01-02T03:04:05Z') };
const FULL = ['--stage', 'full', '--models', 'claude-haiku-5-5', '--max-usd', '10'];

test('the full stage refuses reports that no person has read, and files that changed', async () => {
  const client = fakeClient({ read: truth });
  const said = [];
  const run = (i) => R.main(FULL, { ...quiet, client, files: i.files, printErr: (s) => said.push(s) });
  assert.equal(await run(inputs()), 3);
  assert.match(said.join('\n'), /a person has not checked the reports/);
  assert.equal(await run(inputs({ review: { reviewer: 'someone', date: '2027-01-01' }, sums: false })), 3);
  assert.match(said.join('\n'), /reports\.json differs from its line/);
  assert.equal(await run(inputs({ review: { reviewer: 'someone', date: '2027-01-01' }, digest: false })), 3);
  assert.match(said.join('\n'), /does not give the checksum of the prompts/);
  assert.equal(client.calls.length, 0);
});

test('a bad key stops the run before the first paid call', async () => {
  const client = fakeClient({ read: truth });
  client.messages.countTokens = async () => { throw Object.assign(new Error('invalid key'), { status: 401 }); };
  const { dir, files } = inputs();
  assert.equal(await R.main(['--stage', 'smoke', '--models', 'claude-haiku-5-5', '--out', dir], { ...quiet, client, files }), 2);
  assert.equal(client.calls.length, 0);
});

test('a dry run makes no call', async () => {
  const client = fakeClient({ read: truth });
  assert.equal(await R.main([...FULL, '--dry-run'], { ...quiet, client }), 0);
  assert.equal(client.calls.length, 0);
});

test('a smoke run uses the practice reports and gives no verdict', async () => {
  const { dir, files } = inputs();
  const client = fakeClient({ read: truth });
  assert.equal(await R.main(['--stage', 'smoke', '--models', 'claude-haiku-5-5', '--out', dir], { ...quiet, client, files }), 0);
  assert.equal(client.calls.length, 40);
  const md = fs.readFileSync(path.join(dir, '2027-01-02-030405Z-relay-claude-haiku-5-5-smoke.md'), 'utf8');
  assert.match(md, /It is not evidence/);
  assert.doesNotMatch(md, /TOO EASY|IDEA FAILS|SUPPORTED|INCONCLUSIVE/);
  const j = JSON.parse(fs.readFileSync(path.join(dir, '2027-01-02-030405Z-relay-claude-haiku-5-5-smoke.json'), 'utf8'));
  assert.ok(j.chains.every((c) => /^P/.test(c.report)));
  assert.equal(j.analysis['claude-haiku-5-5 at r3c3x0k'].verdict, null);
});

test('a full run gives a verdict, and one with failed calls is partial until it is resumed', async () => {
  const { dir, files } = inputs({ review: { reviewer: 'someone', date: '2027-01-01' } });
  const args = [...FULL, '--out', dir];
  const busy = fakeClient({ read: truth, fail: (p, n) => { if (n > 2300) throw Object.assign(new Error('busy'), { status: 529 }); } });
  assert.equal(await R.main(args, { ...quiet, client: busy, files }), 1);
  const partial = path.join(dir, '2027-01-02-030405Z-relay-claude-haiku-5-5-partial');
  assert.match(fs.readFileSync(`${partial}.md`, 'utf8'), /partial, so no verdict is given/);
  const first = JSON.parse(fs.readFileSync(`${partial}.json`, 'utf8'));
  assert.equal(first.analysis['claude-haiku-5-5 at r3c3x0k'].verdict, null);
  assert.doesNotMatch(fs.readFileSync(`${partial}.md`, 'utf8'), /no useful gain/);
  const left = first.chains.filter((c) => c.error).length;
  // A resume that stops at once still holds every finished chain of the file it resumed.
  const early = await R.runRelay({ client: { messages: { create: async () => { throw new e2.TransportError('x'); } } }, budget: e2.makeBudget(0.000001), rules, plan: R.planChains({ models: ['claude-haiku-5-5'], reports: file.reports, runs: 3, seed: R.SEED, settings: SET.map(R.parseSetting) }), seed: R.SEED, previous: first.chains, sleep: async () => {} });
  assert.ok(early.stopped);
  assert.equal(early.chains.length, 960 - left);
  assert.ok(left > 0);
  const client = fakeClient({ read: truth });
  assert.equal(await R.main([...args, '--resume', `${partial}.json`], { ...quiet, client, files }), 0);
  assert.ok(client.calls.length >= left && client.calls.length <= left * 4);
  const done = path.join(dir, '2027-01-02-030405Z-relay-claude-haiku-5-5');
  assert.match(fs.readFileSync(`${done}.md`, 'utf8'), /\*\*TOO EASY\.\*\*/);
  assert.equal(JSON.parse(fs.readFileSync(`${done}.json`, 'utf8')).chains.length, 960);
});

test('the smoke and full stages refuse to run before the settings are chosen', async () => {
  const said = [];
  assert.equal(await R.main(FULL, { ...quiet, settings: [], printErr: (s) => said.push(s), client: fakeClient({ read: truth }) }), 2);
  assert.match(said.join('\n'), /not chosen yet/);
});

test('the tune stage never sends Laconic, and says which settings are usable', async () => {
  const { dir, files } = inputs();
  // Tagged English keeps all but the guesses, which is 67%. JSON keeps everything at 1 of the 2 settings.
  const client = fakeClient({ read: (topic, msg) => (truth(topic) === 'assumed' && !(msg.startsWith('{') && msg.length > 1200) ? 'verified' : truth(topic)) });
  assert.equal(await R.main(['--stage', 'tune', '--models', 'claude-haiku-5-5', '--settings', 'r1c9x0n,r1c3x0n', '--out', dir], { ...quiet, client, files }), 0);
  assert.equal(client.calls.length, 8 * 2 * 2 * 2);
  for (const c of client.calls) {
    assert.ok(!c.system.includes(rules.laconic));
    assert.doesNotMatch(c.messages[0].content, /^result: /m);
  }
  const f = fs.readdirSync(dir).find((x) => x.endsWith('-tune.json'));
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  assert.ok(j.chains.every((c) => c.arm !== 'laconic' && /^P/.test(c.report)));
  assert.equal(j.analysis['claude-haiku-5-5 at r1c3x0n'].usable, true);
  assert.equal(j.analysis['claude-haiku-5-5 at r1c9x0n'].usable, false);
  assert.match(fs.readFileSync(path.join(dir, f.replace('.json', '.md')), 'utf8'), /It has no Laconic in it/);
});

test('the hedges stage compares hedged with tagged English, with more runs on the small model', async () => {
  const { dir, files } = inputs();
  // A guess in plain English is read as a fact after a relay. Tags hold.
  const client = fakeClient({
    relay: (m) => (/^(Assumed|Unknown): /m.test(m) ? m : `${m}\nrelayed`),
    read: (topic, msg) => (msg.endsWith('relayed') && truth(topic) === 'assumed' ? 'verified' : truth(topic)),
  });
  assert.equal(await R.main(['--stage', 'hedges', '--models', 'claude-haiku-5-5,claude-sonnet-5-5', '--max-usd', '6', '--out', dir], { ...quiet, client, files }), 0);
  assert.equal(client.calls.length, 8 * 2 * (7 + 1) * (5 + 1));
  const f = fs.readdirSync(dir).find((x) => x.endsWith('-hedges.json'));
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  assert.deepEqual([...new Set(j.chains.map((c) => c.arm))].sort(), ['hedged', 'tagged']);
  for (const m of ['claude-haiku-5-5', 'claude-sonnet-5-5']) {
    const a = j.analysis[`${m} at r6c9x0n`];
    assert.equal(a.arms.hedged.turned_into_fact, 0.5);
    assert.equal(a.arms.tagged.turned_into_fact, 0);
    assert.equal(a.control.hedged.turned_into_fact, 0);
    assert.equal(a.more.mean, 0.5);
  }
  assert.match(fs.readFileSync(path.join(dir, f.replace('.json', '.md')), 'utf8'), /turned into facts \+50\.0/);
});

test('a run stops before it passes the cap', async () => {
  const { dir, files } = inputs();
  const client = fakeClient({ read: truth, fail: () => ({ content: [{ type: 'text', text: 'x' }], stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 1e6 } }) });
  assert.equal(await R.main(['--stage', 'smoke', '--models', 'claude-haiku-5-5', '--max-usd', '0.05', '--out', dir], { ...quiet, client, files }), 1);
  assert.ok(client.calls.length <= 12);
  assert.ok(fs.readdirSync(dir).some((f) => f.endsWith('-partial.json')));
});
