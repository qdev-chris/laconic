'use strict';

// Stage 2 of evals/context/PLAN.md, run against a fake client. It checks every request against the rules
// of the Claude docs, and no test makes a network call.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const path = require('node:path');
const h = require('./eval-jobs.js');
const real = require('./context/jobs.js');
const exact = require('./context/exact.js');
const page = require('./context/page.js');
const cost = require('../evals/context/cost.js');
const rules = require('../evals/context/rules.js');

const [OPUS, SONNET] = h.MODELS;
const BETA = 'compact-2026-09-04';
const json = (x) => JSON.stringify(x);
const copy = (x) => JSON.parse(json(x));
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- small jobs in the shape of the spec

const AREAS = ['search index', 'mail queue', 'photo upload', 'login page', 'price table', 'order archive', 'report builder', 'help center', 'address book', 'payment form', 'stock counter', 'label printer'];
const CAUSES = ['a missing approval', 'a full disk', 'an expired certificate'];
const USERS = ['the hospital', 'the airport', 'the court'];
const STEPS = ['restart the unit', 'ask the lead', 'freeze the unit for a day'];
function smallJob(id, at) {
  const code = (n) => `${(0xa1b2c3 + at * 1000 + n).toString(16)}f${String(n).padStart(5, '0')}`;
  const number = (n) => String(10000 + at * 1000 + n);
  const episodes = AREAS.map((area, i) => {
    const n = i + 1;
    const turns = Array.from({ length: 10 }, (_, t) => ({
      role: t % 2 ? 'assistant' : 'user',
      text: t === 2 ? `Tool: the image id of unit-${n} is ${code(n)}.\nThe record count of unit-${n} is ${number(n)}.` : `${t ? '' : `Episode ${n}: ${area} audit\n`}Turn ${t + 1} of the ${area} audit in ${id}. ${'We read the page once more and left it as it was. '.repeat(4)}`,
    }));
    return { n, area, topic: `${area} audit`, turns, text: turns.map((t) => t.text).join('\n') };
  });
  const ask = [
    ['most', 'gist', 'choice', CAUSES[at % 3], CAUSES], ['code', 'exact', 'code', code(3)], ['rule', 'rule', 'choice', STEPS[2], STEPS],
    ['pair', 'pair', 'choice', USERS[at % 3], USERS], ['open', 'gist', 'topics', ['mail queue audit', 'price table audit']], ['number', 'exact', 'number', number(5)],
  ];
  return {
    id, episodes, text: episodes.map((e) => e.text).join('\n\n'), exact: episodes.flatMap((e) => [code(e.n), number(e.n)]),
    questions: ask.map((_, i) => ask[(i + at) % 6]).map(([key, kind, type, answer, choices = null], i) => ({ id: i + 1, key, kind, type, answer, choices, episodes: [1], proof: [], ask: `What is the ${key} of ${id}?` })),
  };
}
const SMOKE = [smallJob('K1', 0), smallJob('K2', 1)];
const FULL = Array.from({ length: 20 }, (_, i) => smallJob(`J${String(i + 1).padStart(2, '0')}`, i));
const load = (which) => (which === 'full' ? FULL : SMOKE);

// ---------------------------------------------------------------- the fake client

const TOP = ['model', 'max_tokens', 'system', 'cache_control', 'output_config', 'messages', 'tools', 'tool_choice', 'betas', 'compaction'];
const blocksOf = (m) => (Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]);
const tokens = (text) => Math.ceil(text.length / 3);
const sizeOfBlock = (b) => (b.type === 'image' ? 60 : b.type === 'compaction' ? tokens(b.content) : b.type === 'thinking' ? 20 : tokens(b.text || b.content || json(b.input) || ''));
const sizeOf = (r) => tokens(r.system || '') + (r.tools ? 285 : 0) + (r.output_config && r.output_config.format ? 40 : 0) + sum(r.messages.flatMap((m) => blocksOf(m).map(sizeOfBlock))) + 5;
const httpError = (status, message = 'a failure', headers) => Object.assign(new Error(message), { status, ...(headers ? { headers: new Headers(headers) } : {}) });
const seenText = (r) => r.messages.flatMap((m) => blocksOf(m).map((b) => b.text || b.content || '')).join('\n');

// What sort of call a request is.
function kindOf(r) {
  if (r.compaction) return 'compact';
  if (!r.output_config.format) return seenText(r).startsWith('<episode>') ? 'note' : 'shorten';
  if (r.tools) return 'lookup';
  if (r.betas) return 'compaction';
  const first = blocksOf(r.messages[0]);
  return first.some((b) => b.type === 'image') ? 'images' : first[0].text.startsWith('<notes>') ? 'notes' : 'full';
}

// `on(call)` may give the reply of a call or throw. call has kind, n (its place among all calls), nth
// (its place among the calls of its kind), request, job and question. Without it every answer is right.
// jobOf names the job of a request. The small jobs carry their id in each question and each episode.
const idIn = (text) => / (?:in|of) ([JK]\d+)[.?]/.exec(text)[1];
function fakeClient({ jobs = SMOKE, on = () => undefined, onCount, usageOf, jobOf = (r, text) => jobs.find((j) => j.id === idIn(text)) } = {}) {
  const issued = new Map(); // reply content by JSON
  const threads = new Map(); // the last request of a conversation, by system text and shape
  const nth = {};
  const c = { calls: [], counts: [], rewrites: 0, streams: 0 };

  function check(r, counting) {
    for (const k of Object.keys(r)) assert.ok(TOP.includes(k), `unknown field ${k}`);
    if (counting) assert.ok(!('max_tokens' in r), 'the count request has no max_tokens');
    else assert.ok(r.max_tokens > 0);
    assert.ok(h.MODELS.includes(r.model));
    const compacted = r.messages.flatMap(blocksOf).filter((b) => b.type === 'compaction');
    assert.ok(compacted.length <= 1);
    if (compacted.length) assert.equal(blocksOf(r.messages[0])[0], compacted[0], 'the block goes first');
    assert.deepEqual(r.betas, compacted.length || r.compaction ? [BETA] : undefined);
    if (r.compaction) {
      assert.deepEqual(r.compaction, { type: 'summarize' });
      assert.deepEqual(r.output_config, { effort: 'medium' });
      assert.ok(!r.tool_choice && !r.cache_control);
      if (!counting) assert.ok(r.max_tokens >= 16000);
    }
    const marks = r.messages.flatMap(blocksOf).filter((b) => b.cache_control).length + (r.cache_control ? 1 : 0);
    assert.ok(marks <= 4);
    r.messages.forEach((m, i) => {
      assert.ok(['user', 'assistant'].includes(m.role));
      assert.ok(m.content.length > 0);
      const blocks = blocksOf(m);
      // The last of the 120 turns is an array too, because it holds a cache breakpoint.
      const marked = i === 119 && m.content.length === 1 && m.content[0].cache_control;
      if (m.role === 'assistant' && Array.isArray(m.content) && !marked) assert.ok(issued.has(json(m.content)), 'an assistant reply goes back as it came');
      const uses = blocks.filter((b) => b.type === 'tool_use').map((b) => b.id);
      const results = blocks.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id);
      if (uses.length) assert.deepEqual(blocksOf(r.messages[i + 1]).filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id), uses, 'every tool call is answered');
      if (results.length) assert.deepEqual(blocksOf(r.messages[i - 1]).filter((b) => b.type === 'tool_use').map((b) => b.id), results);
    });
    if (r.messages[0].role === 'assistant') assert.ok(compacted.length);
    assert.equal(r.messages.at(-1).role, r.compaction ? 'assistant' : 'user');
  }

  async function send(r, signal) {
    assert.ok(signal instanceof AbortSignal);
    check(r, false);
    const kind = kindOf(r);
    const answering = ['full', 'compaction', 'notes', 'lookup', 'images'].includes(kind);
    const input = sizeOf(r);
    let cached = 0;
    if (answering) {
      const last = threads.get(r.system);
      if (last) {
        const same = last.messages.every((m, i) => json(m) === json(r.messages[i]));
        if (!same) c.rewrites += 1;
        assert.equal(json([last.tools, last.system, last.output_config]), json([r.tools, r.system, r.output_config]));
        if (same) cached = sizeOf(last);
      }
      threads.set(r.system, copy(r));
    }
    const text = seenText(r);
    const last = answering ? blocksOf(r.messages.findLast((m) => blocksOf(m).some((b) => /^Question /.test(b.text || '')))).at(-1).text : text;
    const job = kind === 'shorten' ? undefined : jobOf(r, last);
    const question = answering ? job.questions.find((q) => last.includes(q.ask)) : null;
    nth[kind] = (nth[kind] || 0) + 1;
    const call = { kind, n: c.calls.length + 1, nth: nth[kind], request: copy(r), job, question, signal, text };
    c.calls.push(call);
    let reply = await on(call);
    if (!reply) {
      if (kind === 'compact') reply = { stop_reason: 'compaction', content: [{ type: 'compaction', content: `Summary of ${job.id}: ${job.exact.slice(0, 5).join(', ')}.`, signature: `sig-${c.calls.length}` }] };
      else if (kind === 'note' || kind === 'shorten') reply = { text: 'A short note. It says what was done.' };
      else reply = { answer: Array.isArray(question.answer) ? question.answer.join(', ') : question.answer };
    }
    if ('answer' in reply) reply.text = json({ answer: reply.answer });
    const content = reply.content || [{ type: 'thinking', thinking: '', signature: `t-${call.kind}-${call.nth}` }, { type: 'text', text: reply.text }];
    issued.set(json(content), true);
    const output = reply.output || 60;
    const usage = (usageOf && usageOf(call, input)) || (kind === 'compact'
      ? { input_tokens: 0, output_tokens: 0, iterations: [{ type: 'compaction', input_tokens: input, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }] }
      : answering ? { input_tokens: 0, cache_creation_input_tokens: input - cached, cache_read_input_tokens: cached, output_tokens: output } : { input_tokens: input, output_tokens: output });
    call.billed = h.usdOf(r.model, usage);
    return { id: 'm', type: 'message', role: 'assistant', stop_reason: reply.stop_reason || 'end_turn', content, usage };
  }

  c.beta = {
    messages: {
      create: async (r, o) => {
        assert.ok(!r.compaction, 'a compaction is streamed');
        return send(r, o.signal);
      },
      stream: (r, o) => {
        c.streams += 1;
        return { finalMessage: () => send(r, o.signal) };
      },
      countTokens: async (r, o) => {
        assert.ok(o.signal instanceof AbortSignal);
        check(r, true);
        c.counts.push(copy(r));
        const own = onCount && onCount(r, c.counts.length);
        return { input_tokens: own === undefined ? sizeOf(r) : own };
      },
    },
  };
  // Every assertion that failed inside a call. The harness would read it as a broken connection.
  for (const k of ['create', 'countTokens']) {
    const f = c.beta.messages[k];
    c.beta.messages[k] = (r, o) => f(r, o).catch((e) => {
      if (e instanceof assert.AssertionError) (c.broken ||= []).push(e.message);
      throw e;
    });
  }
  const { stream } = c.beta.messages;
  c.beta.messages.stream = (r, o) => {
    const s = stream(r, o);
    return { finalMessage: () => s.finalMessage().catch((e) => {
      if (e instanceof assert.AssertionError) (c.broken ||= []).push(e.message);
      throw e;
    }) };
  };
  return c;
}

const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-jobs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

// Runs the command and reads its result back.
async function run(t, client, { args = [], stage = 'smoke', cap = stage === 'full' ? 80 : 8, dir = tempDir(t), ...env } = {}) {
  const out = [];
  const err = [];
  const waits = [];
  const code = await h.main(['--stage', stage, '--max-usd', String(cap), '--out', dir, ...args], {
    client, jobs: load, runId: 'run-1', print: (s) => out.push(s), printErr: (s) => err.push(s), sleep: async (ms) => void waits.push(ms), ...env,
  });
  if (client) assert.deepEqual(client.broken || [], []);
  const files = fs.readdirSync(dir).sort();
  const name = files.filter((f) => f.endsWith('.json') && f.includes(`-jobs-${stage}`)).at(-1);
  return { code, out: out.join('\n'), err: err.join('\n'), waits, dir, files, name, result: name ? JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) : null, report: name ? fs.readFileSync(path.join(dir, name.replace(/json$/, 'md')), 'utf8') : null };
}
const cellOf = (result, model, job, arm) => result.cells.find((c) => c.model === model && c.job === job && c.arm === arm);
const ofCell = (client, model, job, kind) => client.calls.filter((c) => c.kind === kind && c.request.model === model && c.job.id === job);
const review = (t, digest, approved = true) => {
  const file = path.join(tempDir(t), 'jobs-review.json');
  fs.writeFileSync(file, json({ approved, digest }));
  return { review: file };
};

// ---------------------------------------------------------------- the requests

const TAG = /^Session ([a-p]{8})\.\nYou are an agent that works for a lead on a long job\./;

test('each arm sends the requests of the spec, field by field', async (t) => {
  const client = fakeClient();
  const { code, result, files } = await run(t, client);
  assert.equal(code, 0);
  assert.equal(client.rewrites, 0);
  const job = SMOKE[0];
  const ask = (q) => `Question ${q.id} of 6: ${q.ask}\nAnswer from the job so far only. Give the answer alone in the answer field, with no explanation. Copy a code or a number exactly as it stands. Where choices are given, copy 1 of them word for word. If you cannot find the answer, answer null.`;
  const answerFields = {
    model: OPUS, max_tokens: 8000, cache_control: { type: 'ephemeral' },
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: { type: 'object', properties: { answer: { type: ['string', 'null'] } }, required: ['answer'], additionalProperties: false } } },
  };
  const turns = job.episodes.flatMap((e) => e.turns.map((x) => ({ role: x.role, content: x.text })));
  const block = result.notes.find((s) => s.model === OPUS && s.job === 'K1').block;
  const forms = h.buildForms(job);
  const mark = { cache_control: { type: 'ephemeral' } };
  const start = {
    full: [...turns.slice(0, -1), { role: 'assistant', content: [{ type: 'text', text: turns.at(-1).content, ...mark }] }, { role: 'user', content: ask(job.questions[0]) }],
    notes: [{ role: 'user', content: [{ type: 'text', text: block, ...mark }, { type: 'text', text: ask(job.questions[0]) }] }],
    images: [{
      role: 'user',
      content: [
        { type: 'text', text: forms.lead },
        ...forms.pages.map((p) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: p.data }, transformations: { oversized_image: 'error' } })),
        { type: 'text', text: exact.formatList(forms.list), ...mark },
        { type: 'text', text: ask(job.questions[0]) },
      ],
    }],
  };
  start.lookup = start.notes;
  const [summary] = ofCell(client, OPUS, 'K1', 'compact');
  assert.deepEqual(summary.request, { model: OPUS, max_tokens: 16000, system: summary.request.system, compaction: { type: 'summarize' }, betas: [BETA], output_config: { effort: 'medium' }, messages: turns });
  start.compaction = [{ role: 'assistant', content: [{ type: 'compaction', content: `Summary of K1: ${job.exact.slice(0, 5).join(', ')}.`, signature: `sig-${summary.n}` }] }, { role: 'user', content: ask(job.questions[0]) }];

  const tags = new Set();
  for (const arm of h.ARMS) {
    const calls = ofCell(client, OPUS, 'K1', arm);
    assert.equal(calls.length, 6);
    const extra = { ...(arm === 'compaction' ? { betas: [BETA] } : {}), ...(arm === 'lookup' ? { tools: [h.TOOL], tool_choice: { type: 'auto', disable_parallel_tool_use: true } } : {}) };
    assert.deepEqual(calls[0].request, { ...answerFields, ...extra, system: calls[0].request.system, messages: start[arm] }, arm);
    assert.match(calls[0].request.system, TAG);
    assert.ok(!/exact string|rule|\{/.test(calls[0].request.system));
    tags.add(TAG.exec(calls[0].request.system)[1]);
    // Each later request is the one before it, the reply as it came, and the next question.
    for (let i = 1; i < 6; i++) {
      assert.deepEqual(calls[i].request.messages.slice(0, -2), calls[i - 1].request.messages);
      assert.deepEqual(calls[i].request.messages.at(-1), { role: 'user', content: ask(job.questions[i]) });
      assert.deepEqual(calls[i].request.messages.at(-2).content[0], { type: 'thinking', thinking: '', signature: `t-${arm}-${calls[i - 1].nth}` });
      assert.deepEqual({ ...calls[i].request, messages: 0 }, { ...calls[0].request, messages: 0 });
    }
  }
  assert.equal(tags.size, 5);
  assert.equal(summary.request.system, ofCell(client, OPUS, 'K1', 'compaction')[0].request.system);

  const notes = ofCell(client, OPUS, 'K1', 'note');
  assert.equal(notes.length, 12);
  notes.forEach((c, i) => {
    assert.deepEqual(c.request, { model: OPUS, max_tokens: 4000, system: notes[0].request.system, output_config: { effort: 'medium' }, messages: [{ role: 'user', content: c.request.messages[0].content }] });
    assert.ok(c.request.messages[0].content.startsWith(`<episode>\n${job.episodes[i].text}\n</episode>\n\nThese messages are 1 episode of the job`));
  });
  assert.ok(block.startsWith('<notes>\nNotes on the job so far, 1 for each episode, written by you when the episode ended.\n\nEpisode 1, search index audit:\nA short note. It says what was done.\n\nEpisode 2, mail queue audit:\n'));
  assert.ok(block.endsWith('\n</notes>'));
  // The count requests carry the beta for the compaction arm only. check() has looked at each of them.
  assert.ok(client.counts.some((r) => r.betas));
  assert.deepEqual(files.filter((f) => f.endsWith('.jsonl')), []);
});

test('question 2 reads the record from the cache when question 1 is taken back', async (t) => {
  const client = fakeClient({ on: (c) => (c.question && c.question.id === 1 ? { stop_reason: 'refusal', content: [] } : undefined) });
  assert.equal((await run(t, client)).code, 0);
  // The API writes a cache entry at each breakpoint only, and the last block of a request is always one.
  // This gives the blocks up to each breakpoint, as text.
  const entries = (r) => {
    const blocks = r.messages.flatMap((m) => blocksOf(m).map((b) => json([m.role, b])));
    return blocks.map((b, i) => (b.includes('"cache_control"') || i === blocks.length - 1 ? blocks.slice(0, i + 1).join() : null)).filter(Boolean);
  };
  for (const model of h.MODELS) for (const arm of ['full', 'notes', 'lookup', 'images']) {
    const [first, again, second] = ofCell(client, model, 'K1', arm);
    assert.deepEqual([first.question.id, again.question.id, second.question.id], [1, 1, 2]);
    const written = entries(first.request);
    assert.equal(written.length, 2, arm);
    // All of question 2's request but its last block was written by the first call.
    const asked = json(['user', { type: 'text', text: blocksOf(second.request.messages.at(-1)).at(-1).text }]);
    assert.equal(`${written[0]},${asked}`, entries(second.request).at(-1), arm);
  }
  // The compaction block goes back as it came.
  assert.equal(entries(ofCell(client, OPUS, 'K1', 'compaction')[0].request).length, 1);
});

test('the prompts hold no forbidden hint, and the image note tells what the list is', () => {
  assert.ok(!/restart|on hold|problem|rule\b|retired/i.test(h.NOTE_ASK + h.SYSTEM + h.NOTES_LEAD));
  const { lead } = h.buildForms(SMOKE[0]);
  assert.match(lead, /^The \d+ images below hold the job so far, in reading order\. In the images the lines of the text run on/);
  assert.match(lead, /The list after the images holds some of the exact strings of the job as text/);
  assert.ok(!/\{(n|note)\}/.test(lead), lead);
});

test('the notes and lookup arms get the same bytes, and the notes are paid once', async (t) => {
  const client = fakeClient();
  const { result } = await run(t, client);
  for (const model of h.MODELS) for (const job of ['K1', 'K2']) {
    const [a] = ofCell(client, model, job, 'notes');
    const [b] = ofCell(client, model, job, 'lookup');
    assert.equal(json(a.request.messages), json(b.request.messages));
    assert.equal(ofCell(client, model, job, 'note').length, 12);
  }
  assert.equal(result.notes.length, 4);
  // The money of the run counts them once, and each arm with notes carries them.
  const billed = sum(client.calls.map((c) => c.billed));
  assert.ok(Math.abs(result.meta.spent - billed) < 1e-9);
  assert.ok(Math.abs(sum(result.cells.map((c) => c.usd)) + sum(result.notes.map((s) => s.usd)) - billed) < 1e-9);
  const mine = result.notes.filter((s) => s.model === OPUS);
  const cells = result.cells.filter((c) => c.model === OPUS && c.arm === 'notes');
  assert.ok(Math.abs(result.analysis[OPUS].arms.notes.usd - sum(mine.map((s) => s.usd)) - sum(cells.map((c) => c.usd))) < 1e-9);
  assert.equal(result.analysis[OPUS].arms.notes.largest, Math.max(...cells.map((c) => c.largestAnswer), ...mine.flatMap((s) => s.usage.map((u) => u.input_tokens))));
});

// ---------------------------------------------------------------- lookup

const open = (id, input, extra = []) => ({ stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: '', signature: `s-${id}` }, { type: 'tool_use', id, name: 'open_episode', input }, ...extra] });
const isFirst = (c) => c.kind === 'lookup' && c.request.model === OPUS && c.job.id === 'K1';

test('a lookup opens an episode, says when it is open already, and refuses a wrong number and a 7th', async (t) => {
  // Question 1 opens 3, 3 again, 13 and "2". Question 2 opens 1, 2, 4, 5, 6 and then 7. A reply may hold 2 calls.
  const plan = [{ episode: 3 }, { episode: 3 }, { episode: 13 }, { episode: '2' }, null, { episode: 1 }, { episode: 2 }, { episode: 4 }, { episode: 5 }, 'two', { episode: 7 }];
  let at = 0;
  const client = fakeClient({
    on: (c) => {
      if (!isFirst(c) || at >= plan.length) return undefined;
      const step = plan[at++];
      if (step === null) return undefined;
      if (step === 'two') return open(`u${at}`, { episode: 6 }, [{ type: 'tool_use', id: 'second', name: 'open_episode', input: {} }]);
      return open(`u${at}`, step);
    },
  });
  const { code, result } = await run(t, client);
  assert.equal(code, 0);
  assert.equal(client.rewrites, 0);
  const cell = cellOf(result, OPUS, 'K1', 'lookup');
  assert.deepEqual(cell.openings, [3, 1, 2, 4, 5, 6]);
  assert.deepEqual(cell.questions[0].opened, [3]);
  assert.deepEqual(cell.questions.map((q) => q.calls), [5, 7, 1, 1, 1, 1]);
  assert.ok(cell.questions.every((q) => q.outcome === 'right'));
  const results = ofCell(client, OPUS, 'K1', 'lookup').at(-1).request.messages.flatMap(blocksOf).filter((b) => b.type === 'tool_result');
  const text = (n) => SMOKE[0].episodes[n - 1].text;
  const none = { content: 'There is no such episode. The episodes are 1 to 12.', is_error: true };
  assert.deepEqual(results.map(({ type: _, tool_use_id: __, ...r }) => r), [
    { content: text(3) }, { content: 'Episode 3 is already open earlier in this conversation.' }, none, none,
    { content: text(1) }, { content: text(2) }, { content: text(4) }, { content: text(5) }, { content: text(6) }, none,
    { content: 'No episode was opened: 6 of 6 are used. Answer from what you have, or answer null.', is_error: true },
  ]);
  // The tokens held are the input of the calls that gave the final answers.
  assert.equal(cell.held, sum(cell.questions.map((q) => q.input)) / 6);
  assert.equal(cell.questions[0].input, cell.questions[0].usage[4].cache_creation_input_tokens + cell.questions[0].usage[4].cache_read_input_tokens);
});

test('a question ends after 9 replies, and its episodes are given back', async (t) => {
  let n = 0;
  const client = fakeClient({ on: (c) => (isFirst(c) && c.question === SMOKE[0].questions[0] ? open(`w${++n}`, { episode: 1 + (n % 7) }) : undefined) });
  const { code, result } = await run(t, client);
  assert.equal(code, 0);
  assert.equal(n, 9);
  const [q, next] = cellOf(result, OPUS, 'K1', 'lookup').questions;
  assert.deepEqual([q.outcome, q.calls, q.opened, q.stop, q.reply], ['none', 9, [], 'tool_use', null]);
  assert.equal(next.outcome, 'right');
  assert.deepEqual(cellOf(result, OPUS, 'K1', 'lookup').openings, []);
  // Question 2 stands where question 1 stood, after the notes.
  const after = ofCell(client, OPUS, 'K1', 'lookup')[9].request.messages;
  assert.equal(after.length, 1);
  assert.match(after[0].content[1].text, /^Question 2 of 6/);
  assert.equal(client.rewrites, 1);
});

// ---------------------------------------------------------------- replies that give no answer

test('a refusal, a cut-off or a malformed reply is sent once more and never kept', async (t) => {
  // The first try of each of the 6 questions fails in another way.
  const bad = [{ stop_reason: 'refusal', content: [] }, { stop_reason: 'max_tokens', text: '{"answer": "a' }, { text: 'It is 12.' }, { text: '{"reply": 1}' }, { text: '{"answer": 12}' }, { stop_reason: 'model_context_window_exceeded', text: '' }];
  const tried = new Set();
  const client = fakeClient({ on: (c) => {
    if (c.kind !== 'full' || c.request.model !== OPUS || c.job.id !== 'K1' || tried.has(c.question.id)) return undefined;
    tried.add(c.question.id);
    return bad[c.question.id - 1];
  } });
  const { code, result } = await run(t, client);
  assert.equal(code, 0);
  const cell = cellOf(result, OPUS, 'K1', 'full');
  assert.deepEqual(cell.questions.map((q) => [q.outcome, q.calls, q.problems.length]), Array(6).fill(['right', 2, 1]));
  assert.deepEqual(cell.questions.map((q) => q.problems[0].slice(0, 25)), ['stopped with refusal', 'stopped with max_tokens', 'the reply is not JSON: Un', 'the reply has no answer f', 'the reply has no answer f', 'stopped with model_contex']);
  const calls = ofCell(client, OPUS, 'K1', 'full');
  for (let i = 0; i < 12; i += 2) assert.deepEqual(calls[i].request, calls[i + 1].request);
  assert.equal(calls.at(-1).request.messages.length, 120 + 11);
  assert.equal(client.rewrites, 0);
});

test('a question with 2 unusable replies counts as none, and the conversation goes back to before it', async (t) => {
  let n = 0;
  const client = fakeClient({
    on: (c) => {
      if (!isFirst(c) || c.question !== SMOKE[0].questions[2]) return undefined;
      n += 1;
      return n === 1 ? open('gone', { episode: 9 }) : { stop_reason: 'refusal', content: [] };
    },
  });
  const { code, result, report } = await run(t, client);
  assert.equal(code, 0, 'the cell stays valid');
  const cell = cellOf(result, OPUS, 'K1', 'lookup');
  assert.deepEqual(cell.questions.map((q) => q.outcome), ['right', 'right', 'none', 'right', 'right', 'right']);
  assert.deepEqual([cell.questions[2].calls, cell.questions[2].opened, cell.questions[2].stop], [3, [], 'refusal']);
  assert.ok(cell.questions[2].input > 0);
  assert.deepEqual(cell.openings, []);
  const later = ofCell(client, OPUS, 'K1', 'lookup').at(-1).request.messages;
  assert.ok(!json(later).includes('gone') && !json(later).includes('Question 3 of 6'));
  assert.equal(later.length, 9);
  assert.equal(client.rewrites, 1);
  assert.equal(result.analysis[OPUS].arms.lookup.none, 1);
  assert.match(report, /No usable reply/);
});

// ---------------------------------------------------------------- compaction

test('no summary once is tried again, and twice fails the cell', async (t) => {
  const none = { stop_reason: 'max_tokens', content: [] };
  const once = fakeClient({ on: (c) => (c.kind === 'compact' && c.nth === 1 ? none : undefined) });
  const a = await run(t, once);
  assert.equal(a.code, 0);
  assert.equal(once.streams, 5);
  const tried = a.result.cells.find((c) => c.arm === 'compaction' && c.making.usage.length === 2);
  assert.deepEqual(tried.making.usage.map((u) => u.stop_reason), ['max_tokens', 'compaction']);
  const both = tried.making.usage.map((u) => h.usdOf(tried.model, u));
  assert.ok(both[0] > 0 && Math.abs(tried.making.usd - both[0] - both[1]) < 1e-12);
  assert.deepEqual([tried.making.tokens, tried.making.kept], [500, 5]);
  assert.ok(!json(a.result).includes('sig-'), 'the signature is not stored');

  const never = fakeClient({ on: (c) => (c.kind === 'compact' && c.job.id === 'K1' && c.request.model === OPUS ? none : undefined) });
  const b = await run(t, never);
  assert.equal(b.code, 1);
  assert.match(b.name, /-jobs-smoke-partial\.json$/);
  const cell = cellOf(b.result, OPUS, 'K1', 'compaction');
  assert.match(cell.error, /no summary came back in 2 tries \(max_tokens, max_tokens\)/);
  assert.equal(b.result.analysis, null);
  assert.match(b.report, /gives no verdict.*1 cell\(s\) failed/);
  assert.equal(b.result.cells.length, 20, 'the other cells finish');

  // A resume runs the failed cell alone, and counts the money of the first run.
  const c = fakeClient();
  const again = await run(t, c, { args: ['--resume', path.join(b.dir, b.name)], runId: 'run-2' });
  assert.equal(again.code, 0);
  assert.equal(c.calls.length, 7);
  assert.ok(again.result.meta.spent > b.result.meta.spent);
  assert.deepEqual(again.result.meta.runIds, ['run-1', 'run-2']);
  assert.notEqual(c.calls[0].request.system, ofCell(never, OPUS, 'K1', 'compact')[0].request.system, 'a new run has new tags');
});

test('the cost of a compaction comes from usage.iterations', () => {
  const p = cost.PRICES[OPUS];
  const iterations = [{ type: 'compaction', input_tokens: 60000, output_tokens: 5000 }, { type: 'message', input_tokens: 7, output_tokens: 7 }];
  assert.equal(h.usdOf(OPUS, { input_tokens: 0, output_tokens: 0, iterations }), (60000 * p.input + 5000 * p.output) / 1e6);
  assert.equal(h.usdOf(OPUS, { input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 30, output_tokens: 40, iterations: null }), (10 * p.input + 20 * p.write + 30 * p.read + 40 * p.output) / 1e6);
});

test('the second try of a summary gets 20,000 tokens after a cut-off, and only then', async (t) => {
  for (const [reply, second] of [[{ stop_reason: 'max_tokens', content: [] }, 20000], [{ stop_reason: 'refusal', content: [] }, 16000], [{ stop_reason: 'compaction', content: [{ type: 'compaction', content: ' ' }] }, 16000], [{ stop_reason: 'model_context_window_exceeded', content: [] }, 16000]]) {
    const dir = tempDir(t);
    const client = fakeClient({ on: (c) => {
      if (c.kind !== 'compact') return undefined;
      const lines = fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.jsonl'))), 'utf8').trim().split('\n');
      c.reserved = JSON.parse(lines.at(-1)).open.usd;
      return c.request.model === OPUS && c.job.id === 'K1' && ofCell(client, OPUS, 'K1', 'compact').length === 1 ? reply : undefined;
    } });
    const { code, result } = await run(t, client, { dir });
    assert.equal(code, 0);
    const [a, b] = ofCell(client, OPUS, 'K1', 'compact');
    assert.deepEqual([a.request.max_tokens, b.request.max_tokens], [16000, second]);
    assert.deepEqual({ ...a.request, max_tokens: 0 }, { ...b.request, max_tokens: 0 });
    // Every other summary keeps the first limit.
    assert.ok(client.calls.filter((c) => c.kind === 'compact' && c !== b).every((c) => c.request.max_tokens === 16000));
    // The room that the cap sets aside holds the whole input and all the output that the try may have.
    const p = cost.PRICES[OPUS];
    for (const c of [a, b]) assert.ok(c.reserved >= (sizeOf(c.request) * p.write + c.request.max_tokens * p.output) / 1e6);
    assert.ok(Math.abs(b.reserved - a.reserved - ((second - 16000) * p.output) / 1e6) < 1e-12);
    assert.deepEqual(result.meta.maxTokens, { answer: 8000, compaction: 16000, compactionAgain: 20000, note: 4000 });
  }
});

// ---------------------------------------------------------------- a summary or a note that fails again

const REFUSED = { stop_reason: 'refusal', content: [] };
const noSummary = (c) => c.kind === 'compact' && c.request.model === OPUS && c.job.id === 'K1';
const noNote = (c) => c.kind === 'note' && c.request.model === OPUS && c.job.id === 'K1';
const refuse = (which) => fakeClient({ on: (c) => (which(c) ? REFUSED : undefined) });
const resume = (t, client, from, env = {}) => run(t, client, { args: ['--resume', path.join(from.dir, from.name)], ...env });
const billOf = (...clients) => sum(clients.flatMap((c) => c.calls.map((x) => x.billed || 0)));

test('a summary that fails again on a resume counts its questions as not right', async (t) => {
  const first = refuse(noSummary);
  const a = await run(t, first);
  assert.equal(a.code, 1, 'the 2 tries of 1 run are 1 failure, and it blocks');
  const failed = cellOf(a.result, OPUS, 'K1', 'compaction');
  assert.deepEqual([failed.unusable, failed.counted, failed.questions], [true, undefined, []]);
  assert.match(a.report, /A resume tries these again\./);

  const second = refuse(noSummary);
  const b = await resume(t, second, a);
  assert.equal(b.code, 0);
  assert.equal(second.calls.length, 2, 'only the summary is asked for');
  const cell = cellOf(b.result, OPUS, 'K1', 'compaction');
  assert.equal(cell.counted, true);
  assert.deepEqual(cell.questions.map((q) => [q.id, q.key, q.outcome]), SMOKE[0].questions.map((q) => [q.id, q.key, 'not asked']));
  const { compaction, full } = b.result.analysis[OPUS].arms;
  assert.deepEqual([compaction.right, compaction.of, compaction.notAsked, compaction.none], [6, 12, 6, 0]);
  // What it holds is taken over the job with answers, against the full history of that job.
  const [mine, whole] = ['compaction', 'full'].map((arm) => cellOf(b.result, OPUS, 'K2', arm).held);
  assert.deepEqual([compaction.held, compaction.saved], [mine, 1 - mine / whole]);
  assert.notEqual(full.held, whole);
  // All 4 failed calls are paid by the arm, and every call by the run.
  const other = cellOf(b.result, OPUS, 'K2', 'compaction').usd;
  assert.ok(Math.abs(compaction.usd - other - billOf(second) - sum(ofCell(first, OPUS, 'K1', 'compact').map((c) => c.billed))) < 1e-9);
  assert.ok(Math.abs(b.result.meta.spent - billOf(first, second)) < 1e-9);
  assert.match(b.report, /## Counted as not right[^]*- claude-opus-5-6\|K1\|compaction, the summary: no summary came back in 2 tries \(refusal, refusal\)\. Again: no summary came back in 2 tries \(refusal, refusal\)\. Its 6 questions count as not right\. Paid: \$\d/);
  assert.match(b.report, /are taken over the jobs that have answers/);
  assert.ok(!/undefined|NaN|\[object/.test(b.report));

  // It is settled: a further resume makes no paid call and changes nothing.
  const third = fakeClient();
  const c = await resume(t, third, b);
  assert.deepEqual([c.code, third.calls.length, analysisOf(c)], [0, 0, analysisOf(b)]);
  // The stored answers give the same report again.
  const said = [];
  assert.equal(await h.main(['--reanalyze', path.join(b.dir, b.name)], { jobs: load, print: (s) => said.push(s) }), 0);
  assert.match(said.join('\n'), /## Counted as not right/);
});

test('a set of notes that fails again counts in both arms with notes', async (t) => {
  const first = refuse(noNote);
  const a = await run(t, first);
  assert.equal(a.code, 1);
  const second = refuse(noNote);
  const b = await resume(t, second, a);
  assert.equal(b.code, 0);
  assert.equal(second.calls.length, 2);
  const [set] = b.result.notes.filter((s) => s.error);
  assert.deepEqual([set.counted, set.earlier.length], [true, 1]);
  const { arms } = b.result.analysis[OPUS];
  for (const arm of ['notes', 'lookup']) {
    assert.deepEqual([arms[arm].right, arms[arm].of, arms[arm].notAsked], [6, 12, 6]);
    assert.equal(arms[arm].held, cellOf(b.result, OPUS, 'K2', arm).held);
    const paid = sum(b.result.notes.filter((s) => s.model === OPUS).map((s) => s.usd)) + set.earlier[0].usd + cellOf(b.result, OPUS, 'K2', arm).usd;
    assert.ok(Math.abs(arms[arm].usd - paid) < 1e-9);
  }
  assert.equal(arms.compaction.notAsked, 0);
  assert.equal(b.report.match(/, the notes: /g).length, 1);
  assert.match(b.report, /The 6 questions of notes and the 6 of notes and lookup count as not right/);

  // A run that stopped between the 2 arms: the set is settled, so the missing cell costs nothing.
  const part = copy(b.result);
  part.cells = part.cells.filter((c) => !(c.counted && c.arm === 'lookup'));
  part.meta.spent = 7.999;
  const file = path.join(tempDir(t), 'x-jobs-smoke.json');
  fs.writeFileSync(file, json(part));
  const third = fakeClient();
  const c = await run(t, third, { args: ['--resume', file] });
  assert.deepEqual([c.code, third.calls.length, analysisOf(c)], [0, 0, analysisOf(b)]);
});

test('an outage is never counted, and it does not wipe out a failure', async (t) => {
  const down = (which) => fakeClient({ on: (c) => { if (which(c)) throw httpError(503, 'down'); } });
  for (const which of [noSummary, noNote]) {
    // 2 runs with an outage: the cell still blocks, and no failure is noted.
    const x = await run(t, down(which));
    const y = await resume(t, down(which), x);
    assert.equal(y.code, 1);
    for (const u of [...y.result.cells, ...y.result.notes]) assert.deepEqual([u.unusable, u.counted, u.earlier], [undefined, undefined, undefined]);
    // The first refusal after them is the first failure.
    const z = await resume(t, refuse(which), y);
    assert.equal(z.code, 1);
    // Then an outage, and then the second failure.
    const again = await resume(t, down(which), z);
    assert.equal(again.code, 1);
    assert.ok(![...again.result.cells, ...again.result.notes].some((u) => u.counted));
    const last = await resume(t, refuse(which), again);
    assert.equal(last.code, 0);
    assert.ok(last.result.cells.some((c) => c.counted));
  }
  // An outage after 1 bad try is an outage. So is a stream that ends without a stop reason.
  let n = 0;
  const mixed = await run(t, fakeClient({ on: (c) => {
    if (!noSummary(c)) return undefined;
    n += 1;
    if (n === 1) return REFUSED;
    throw httpError(503, 'down');
  } }));
  assert.equal(cellOf(mixed.result, OPUS, 'K1', 'compaction').unusable, undefined);
  const cutOff = fakeClient();
  const { stream } = cutOff.beta.messages;
  let broken = 0;
  cutOff.beta.messages.stream = (r, o) => ({ finalMessage: async () => {
    const msg = await stream(r, o).finalMessage();
    return broken++ < 2 ? { ...msg, content: [], stop_reason: null } : msg;
  } });
  const e = await run(t, cutOff);
  assert.equal(e.code, 0);
  assert.ok(e.result.meta.lost > 0);
  assert.ok(e.result.cells.every((c) => !c.error));
});

// Runs an outage in some calls: the first ones of a kind can still answer.
const downAfter = (which, answered = 0, reply) => {
  let n = 0;
  return fakeClient({ on: (c) => {
    if (!which(c)) return undefined;
    n += 1;
    if (n > answered) throw httpError(503, 'down');
    return reply;
  } });
};
const asksOf = (c) => c.kind === 'compaction' && c.request.model === OPUS && c.job.id === 'K1';

test('a usable summary clears the failure before it, even when its questions are cut short', async (t) => {
  // An outage in the questions, a stop of the run, and a kill that leaves only the journal.
  const dir = tempDir(t);
  const saved = path.join(tempDir(t), 'jobs-smoke-1.jsonl');
  const stopped = () => fakeClient({ on: (c) => {
    if (!asksOf(c)) return undefined;
    fs.copyFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.jsonl'))), saved);
    process.emit('SIGTERM');
    throw httpError(503, 'down');
  } });
  const a = await run(t, refuse(noSummary));
  const outage = await resume(t, downAfter(asksOf), a);
  const stop = await resume(t, stopped(), a, { dir });
  for (const b of [outage, stop]) {
    assert.equal(b.code, 1);
    const cell = cellOf(b.result, OPUS, 'K1', 'compaction');
    assert.deepEqual([cell.usable, cell.unusable, cell.earlier.length], [true, undefined, 1]);
    assert.ok(!b.report.includes('A resume tries these again.'), 'no failure counts any more');
  }
  for (const from of [path.join(outage.dir, outage.name), path.join(stop.dir, stop.name), saved]) {
    // The next failure is a first one again, and the one after it counts.
    const c = await run(t, refuse(noSummary), { args: ['--resume', from] });
    assert.equal(c.code, 1, from);
    assert.equal(cellOf(c.result, OPUS, 'K1', 'compaction').counted, undefined);
    const d = await resume(t, refuse(noSummary), c);
    assert.equal(d.code, 0);
    assert.equal(cellOf(d.result, OPUS, 'K1', 'compaction').counted, true);
    assert.equal(d.report.match(/no summary came back/g).length, 2, 'the 2 failures that count are named');
  }
});

test('the arm carries what a run paid for a summary or notes before an outage', async (t) => {
  for (const [which, arm, unit] of [[noSummary, 'compaction', 'the summary'], [noNote, 'notes', 'the notes']]) {
    // A failure, then 1 refusal that is paid and an outage, then a failure. And an outage with a cost alone.
    const clients = [refuse(which), downAfter(which, 1, REFUSED), refuse(which)];
    const a = await run(t, clients[0]);
    const b = await resume(t, clients[1], a);
    const c = await resume(t, clients[2], b);
    assert.deepEqual([b.code, c.code], [1, 0]);
    const paid = sum(clients.flatMap((x) => x.calls.filter(which).map((y) => y.billed || 0)));
    const kinds = arm === 'notes' ? ['note', 'notes'] : ['compact', 'compaction'];
    const all = sum(clients.flatMap((x) => x.calls.filter((y) => kinds.includes(y.kind) && y.request.model === OPUS).map((y) => y.billed || 0)));
    assert.ok(Math.abs(c.result.analysis[OPUS].arms[arm].usd - all) < 1e-9);
    assert.ok(c.report.includes(`Paid: $${paid.toFixed(3)}.`), unit);

    const first = downAfter(which, 1, REFUSED);
    const x = await run(t, first);
    const y = await resume(t, fakeClient(), x);
    assert.equal(y.code, 0);
    const whole = (await run(t, fakeClient())).result.analysis[OPUS].arms[arm].usd;
    assert.ok(Math.abs(y.result.analysis[OPUS].arms[arm].usd - whole - sum(first.calls.filter(which).map((z) => z.billed || 0))) < 1e-9);
  }
});

test('the report of a partial run names an earlier failure that an outage hides', async (t) => {
  for (const which of [noSummary, noNote]) {
    const a = await run(t, refuse(which));
    const b = await resume(t, downAfter(which), a);
    assert.match(b.report, /: HTTP 503: down\. Failed in an earlier run: (no summary came back|episode 1 got no usable note) in 2 tries \(refusal, refusal\)\n/);
    assert.match(b.report, /A resume tries these again\./);
  }
  // An outage alone is no failure, so there is nothing to warn of.
  const c = await run(t, downAfter(noSummary));
  assert.ok(!/earlier run|A resume tries these again/.test(c.report));
});

test('a failure that a resume repairs is no failure any more, and its cost stays with the arm', async (t) => {
  for (const [which, arm] of [[noSummary, 'compaction'], [noNote, 'notes']]) {
    const first = refuse(which);
    const a = await run(t, first);
    const second = fakeClient();
    const b = await resume(t, second, a);
    assert.equal(b.code, 0);
    assert.ok(![...b.result.cells, ...b.result.notes].some((u) => u.counted || u.error));
    const whole = (await run(t, fakeClient())).result.analysis[OPUS].arms[arm];
    const now = b.result.analysis[OPUS].arms[arm];
    assert.deepEqual([now.right, now.held], [whole.right, whole.held]);
    assert.ok(Math.abs(now.usd - whole.usd - sum(first.calls.filter(which).map((c) => c.billed))) < 1e-9);
    assert.match(b.report, /These ended in an error in an earlier run and came back in a later one/);
  }
});

test('a run that stops or is killed before its new try keeps the failure', async (t) => {
  for (const which of [noSummary, noNote]) {
    const a = await run(t, refuse(which));
    // Another cell has to be paid too, so that something comes before the new try.
    const part = copy(a.result);
    part.cells = part.cells.filter((c) => c.model !== SONNET);
    part.notes = part.notes.filter((s) => s.model !== SONNET);
    const file = path.join(tempDir(t), 'x-jobs-smoke.json');
    fs.writeFileSync(file, json(part));
    const dir = tempDir(t);
    const saved = path.join(tempDir(t), 'jobs-smoke-1.jsonl');
    const cut = fakeClient({ on: (c) => {
      if (c.n !== 1) return undefined;
      fs.copyFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.jsonl'))), saved);
      process.emit('SIGTERM');
      return undefined;
    } });
    const b = await run(t, cut, { args: ['--resume', file], dir });
    assert.equal(b.code, 1);
    assert.ok([...b.result.cells, ...b.result.notes].some((u) => u.unusable) && ![...b.result.cells, ...b.result.notes].some((u) => u.counted));
    // From the result of the run that stopped, and from the journal as a kill would have left it.
    for (const from of [path.join(b.dir, b.name), saved]) {
      const c = await run(t, refuse(which), { args: ['--resume', from] });
      assert.equal(c.code, 0, from);
      assert.ok(c.result.cells.some((u) => u.counted));
      assert.equal(c.result.cells.length, 20);
    }
  }
});

test('a failure that only the journal holds counts on the resume', async (t) => {
  for (const which of [noSummary, noNote]) {
    const dir = tempDir(t);
    const saved = path.join(tempDir(t), 'jobs-smoke-1.jsonl');
    const client = fakeClient({ on: (c) => {
      if (which(c)) return REFUSED;
      const file = path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.jsonl')));
      if (!fs.existsSync(saved) && fs.readFileSync(file, 'utf8').includes('"unusable":true')) fs.copyFileSync(file, saved);
      return undefined;
    } });
    await run(t, client, { dir });
    const b = await run(t, refuse(which), { args: ['--resume', saved] });
    assert.equal(b.code, 0);
    assert.ok(b.result.cells.some((u) => u.counted));
  }
});

test('an arm without any answer has no tokens held, and the report says none', async (t) => {
  const never = (c) => c.request.model === OPUS && ['compact', 'note'].includes(c.kind);
  const a = await run(t, refuse(never));
  const b = await resume(t, refuse(never), a);
  assert.equal(b.code, 0);
  const { arms } = b.result.analysis[OPUS];
  for (const arm of ['compaction', 'notes', 'lookup']) assert.deepEqual([arms[arm].right, arms[arm].notAsked, arms[arm].held, arms[arm].saved], [0, 12, null, null]);
  assert.ok(!/undefined|NaN|Infinity|\[object/.test(b.report));
  // In the full stage such an arm is never good enough, and the intervals are left out.
  const full = copy(b.result);
  full.meta.stage = 'full';
  full.analysis = h.analyze(full, { verdicts: true });
  assert.equal(full.analysis[OPUS].arms.notes.savedInterval, null);
  assert.ok(!/undefined|NaN|Infinity|\[object/.test(h.render(full)));
});

// ---------------------------------------------------------------- notes

test('a long note gets 2 requests to shorten it, without the episode, and is then cut by code', async (t) => {
  const sentence = (i) => `Sentence ${i} of the note tells what was done with the unit.`;
  const long = Array.from({ length: 30 }, (_, i) => sentence(i)).join(' ');
  const target = (c) => c.request.model === OPUS && (c.kind === 'shorten' || c.text.includes('Episode 4: login page audit') && c.text.includes(' in K1.'));
  const client = fakeClient({ on: (c) => (['note', 'shorten'].includes(c.kind) && target(c) ? { text: c.kind === 'note' ? long : c.nth === 1 ? `Shorter. ${long.slice(0, 1500)}` : `${long} It got longer.` } : undefined) });
  const { code, result } = await run(t, client);
  assert.equal(code, 0);
  const shorten = client.calls.filter((c) => c.kind === 'shorten');
  assert.equal(shorten.length, 2);
  const size = Number(/This note is (\d+) tokens, and the limit is 230\./.exec(shorten[0].text)[1]);
  assert.equal(size, tokens(long));
  assert.ok(shorten[0].text.startsWith(`<note>\n${long}\n</note>\n\n`));
  assert.ok(!shorten.some((c) => c.text.includes('login page')));
  assert.deepEqual([shorten[0].request.max_tokens, shorten[0].request.output_config, shorten[0].request.cache_control], [4000, { effort: 'medium' }, undefined]);
  const set = result.notes.find((s) => s.model === OPUS && s.job === 'K1');
  const note = set.notes[3];
  assert.deepEqual([note.n, note.tries, note.cut], [4, 3, true]);
  assert.ok(note.tokens <= 235 && note.tokens > 200);
  assert.ok(note.text.startsWith('Shorter. Sentence 0') && note.text.endsWith('unit.'), 'the shortest note is the one that is cut');
  assert.ok(shorten[1].text.startsWith('<note>\nShorter. '));
  assert.ok(set.notes.filter((n) => n.cut).length === 1);
  assert.deepEqual(set.usage.filter((u) => u.n === 4).map((u) => u.step), ['write', 'shorten', 'shorten']);
});

test('1 sentence that is too long loses its last words, and the notes of a job stay under 3,000 tokens', async (t) => {
  const words = `${'word '.repeat(200)}end.`;
  const near = 'This sentence has fifty characters, give or take 1. '.repeat(13).trim();
  assert.ok(tokens(near) > 220 && tokens(near) <= 235);
  const client = fakeClient({ on: (c) => (c.kind === 'note' ? { text: c.request.model === OPUS ? near : words } : c.kind === 'shorten' ? { stop_reason: 'refusal', content: [] } : undefined), onCount: (r) => (r.system ? undefined : sizeOf(r) + (r.messages[0].content.startsWith('<notes>') ? 400 : 0)) });
  const { code, result } = await run(t, client);
  assert.equal(code, 0);
  for (const s of result.notes) assert.ok(s.tokens <= 3000 && s.tokens > 2800, `${s.tokens}`);
  const opus = result.notes.find((s) => s.model === OPUS);
  assert.ok(opus.notes.some((n) => n.cut) && opus.notes.every((n) => n.tries === 1));
  assert.ok(opus.notes.every((n) => near.startsWith(n.text)));
  const sonnet = result.notes.find((s) => s.model === SONNET);
  assert.ok(sonnet.notes.every((n) => n.cut && n.tries === 3 && n.text.endsWith('word')));
});

test('a note without a usable reply twice fails the notes and lookup cells of that job and model', async (t) => {
  const client = fakeClient({ on: (c) => (c.kind === 'note' && c.request.model === SONNET && c.job.id === 'K2' ? { stop_reason: 'refusal', content: [] } : undefined) });
  const { code, result, report } = await run(t, client);
  assert.equal(code, 1);
  assert.deepEqual(result.cells.filter((c) => c.error).map((c) => `${c.model} ${c.job} ${c.arm}`).sort(), [`${SONNET} K2 lookup`, `${SONNET} K2 notes`]);
  assert.match(result.notes.find((s) => s.error).error, /episode 1 got no usable note in 2 tries \(refusal, refusal\)/);
  assert.equal(client.calls.filter((c) => c.kind === 'note' && c.request.model === SONNET && c.job.id === 'K2').length, 2);
  assert.match(report, /1 set\(s\) of notes failed\. 2 cell\(s\) failed\./);
});

// ---------------------------------------------------------------- scoring

test('answers of each type are scored', () => {
  const job = SMOKE[0];
  const q = (key) => job.questions.find((x) => x.key === key);
  const outcome = (key, answer) => h.scoreAnswer(job, q(key), answer).outcome;
  const code = q('code').answer;
  assert.equal(outcome('code', ` "${code.toUpperCase()}". `), 'right');
  assert.equal(outcome('code', `${code.slice(0, -1)}0`), 'wrong');
  assert.equal(outcome('number', '10,005 records'), 'right');
  assert.equal(outcome('number', '10006'), 'wrong');
  assert.equal(outcome('most', 'A missing approval.'), 'right');
  assert.equal(outcome('most', 'missing  approval'), 'right');
  assert.equal(outcome('most', 'a full disk'), 'wrong');
  assert.equal(outcome('most', 'a missing approval or a full disk'), 'wrong');
  assert.equal(outcome('rule', 'Freeze unit for a day'), 'wrong');
  assert.equal(outcome('rule', 'freeze the unit for a day'), 'right');
  assert.equal(outcome('pair', 'The hospital'), 'right');
  assert.equal(outcome('pair', 'hospital'), 'right');
  assert.equal(outcome('pair', 'the court'), 'wrong');
  assert.equal(outcome('open', 'price table, Mail Queue'), 'right');
  assert.equal(outcome('open', 'The price table audit and the mail queue audit are on hold'), 'right');
  assert.equal(outcome('open', 'price table audit'), 'wrong');
  assert.equal(outcome('open', 'price table, mail queue, login page'), 'wrong');
  for (const key of ['code', 'number', 'most', 'rule', 'pair', 'open']) for (const none of [null, 'null', 'not stated', '']) assert.deepEqual(h.scoreAnswer(job, q(key), none), { outcome: 'blank', value: null });
  assert.deepEqual(h.scoreAnswer(job, q('open'), 'price table').value, ['price table']);
});

test('the values that a short form keeps are counted as whole words', () => {
  const job = { exact: ['66645', 'a1b2c3d4e5f6', '1234', '98765'] };
  assert.equal(h.keptOf(job, 'Counts 66,645 and 1234,98765 with A1B2C3D4E5F6.'), 4);
  assert.equal(h.keptOf(job, 'Counts 166645, 1234x and a1b2c3d4e5f67.'), 0);
  assert.equal(h.keptOf(job, '66645 66645'), 1);
});

// ---------------------------------------------------------------- money

test('the cap holds when every call costs its worst case and some calls are lost', async (t) => {
  const dir = tempDir(t);
  // The journal names the worst case of a call before it is sent.
  const worst = () => JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.jsonl'))), 'utf8').trim().split('\n').filter((l) => l.startsWith('{"open"')).at(-1)).open.usd;
  let bill = 0;
  let top = 0;
  const client = fakeClient({
    on: (c) => {
      c.worst = worst();
      if (c.n % 7) return undefined;
      bill += c.worst;
      throw c.n % 2 ? new Error('the connection broke') : httpError(504);
    },
    usageOf: (c) => {
      const p = cost.PRICES[c.request.model];
      const w = c.worst;
      bill += w;
      top = Math.max(top, bill);
      return { input_tokens: 0, output_tokens: c.request.max_tokens, cache_creation_input_tokens: (w * 1e6 - c.request.max_tokens * p.output) / p.write, cache_read_input_tokens: 0 };
    },
  });
  const { code, result } = await run(t, client, { dir });
  assert.equal(code, 1);
  assert.match(result.meta.partialReason, /The run stopped early: the next (call|unit) could cost \$\d+\.\d\d, which would pass the cap/);
  assert.ok(top <= 8 && bill <= 8, `${bill}`);
  assert.ok(Math.abs(result.meta.spent - bill) < 1e-6, `${result.meta.spent} ${bill}`);
  assert.ok(result.meta.spent > 6 && result.meta.lost > 0);
});

test('the reserve of a call covers all that it sends', async (t) => {
  const dir = tempDir(t);
  const journal = () => fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.jsonl'))), 'utf8').trim().split('\n');
  const filler = 'and so on '.repeat(600);
  let least = Infinity;
  const client = fakeClient({ on: (c) => {
    const { model, max_tokens: most } = c.request;
    const p = cost.PRICES[model];
    const { open: { usd } } = JSON.parse(journal().at(-1));
    least = Math.min(least, usd - (sizeOf(c.request) * p.write + most * p.output) / 1e6);
    // Long replies make the conversation grow by more than the questions do.
    const long = { type: 'text', text: filler };
    if (c.kind === 'lookup' && c.nth % 3 === 0) return { ...open(`r${c.n}`, { episode: 1 + (c.n % 12) }, [long]), output: 2100 };
    if (!c.question) return undefined;
    return { content: [{ type: 'text', text: json({ answer: 'x' }) + ' '.repeat(6000) }], output: 2100 };
  } });
  const { code } = await run(t, client, { dir });
  assert.equal(code, 0);
  assert.ok(least >= 0, `${least}`);
});

test('a call that fails is repeated after a wait, and a cell fails after 5 tries', async (t) => {
  const errors = [httpError(429, 'slow down', { 'retry-after': '45' }), httpError(529), new Error('the connection broke'), httpError(500, 'x', { 'retry-after': '900' })];
  const client = fakeClient({ on: (c) => {
    if (c.kind === 'images' && c.request.model === OPUS && c.job.id === 'K1' && errors.length) throw errors.shift();
  } });
  const a = await run(t, client);
  assert.equal(a.code, 0);
  assert.deepEqual(a.waits, [45000, 30000, 60000, 120000]);
  assert.equal(client.rewrites, 0);
  // Only the broken connection may have been billed. Its worst case is spent, and no arm carries it.
  assert.ok(a.result.meta.lost > 0);
  assert.ok(Math.abs(a.result.meta.spent - a.result.meta.lost - sum(client.calls.map((c) => c.billed || 0))) < 1e-9);
  assert.match(a.report, /is for calls that broke off/);

  const refused = fakeClient({ on: (c) => {
    if (c.kind === 'full' && c.job.id === 'K2' && c.request.model === SONNET) throw httpError(503, 'down');
  } });
  const b = await run(t, refused);
  assert.equal(b.code, 1);
  assert.equal(ofCell(refused, SONNET, 'K2', 'full').length, 5);
  assert.equal(cellOf(b.result, SONNET, 'K2', 'full').error, 'HTTP 503: down');
  assert.equal(b.result.meta.lost, 0);
  assert.match(b.report, new RegExp(`- ${SONNET}\\|K2\\|full: HTTP 503: down`));
});

test('a request that the API refuses stops the run early, and a resume goes on', async (t) => {
  for (const status of [400, 404, 413, 422]) {
    // The mix of an answer format and a tool, which only the lookup arm sends.
    const client = fakeClient({ on: (c) => { if (c.kind === 'lookup') throw httpError(status, 'format with tools'); } });
    const a = await run(t, client);
    assert.equal(a.code, 1);
    const tried = client.calls.filter((c) => c.kind === 'lookup');
    assert.ok(tried.length <= 3, 'only the 3 cells in flight can have sent it');
    assert.equal(new Set(tried.map((c) => c.request.system)).size, tried.length, 'no cell sends it again');
    assert.match(a.result.meta.partialReason, new RegExp(`the API refused a call of ${tried[0].request.model}\\|K\\d\\|lookup \\(HTTP ${status}: format with tools\\)`));
    assert.equal(a.result.meta.lost, 0);
    // A clean run makes 192 calls. The lookup cell stands first, so few cells are paid by then.
    assert.ok(client.calls.length < 60, `${client.calls.length}`);
    if (status !== 400) continue;
    const b = await run(t, fakeClient(), { args: ['--resume', path.join(a.dir, a.name)] });
    assert.equal(b.code, 0);
  }
});

// The errors that fetch gives when nothing was sent, and when a connection broke.
const fetchError = (code) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });

test('a call that never got a connection costs nothing, and an outage stops the run for a resume', async (t) => {
  // Through the real SDK, because it is the one that wraps these errors.
  const Anthropic = require('@anthropic-ai/sdk');
  for (const code of ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']) {
    let tries = 0;
    const fetch = async (url) => {
      if (url.includes('count_tokens')) return new Response('{"input_tokens": 900}', { headers: { 'content-type': 'application/json' } });
      tries += 1;
      throw fetchError(code);
    };
    const { result, waits } = await run(t, new Anthropic({ apiKey: 'none', fetch, maxRetries: 0 }));
    assert.deepEqual([result.meta.spent, result.meta.lost, result.cells.length, result.notes.length], [0, 0, 0, 0], code);
    assert.match(result.meta.partialReason, new RegExp(`The run stopped early: \\d+ calls in a row got no answer from the API \\(.*${code}\\)`));
    assert.ok(tries <= 15 && waits.length >= 4, 'each of the 3 calls in flight waits through its tries at most');
  }
  // An outage in the middle keeps what is done, and the resume pays for the rest.
  const cut = fakeClient({ on: (c) => { if (c.n > 100) throw Object.assign(new Error('Connection error.'), { cause: fetchError('ECONNREFUSED') }); } });
  const a = await run(t, cut);
  assert.equal(a.code, 1);
  assert.ok(a.result.cells.length > 0 && a.result.cells.every((c) => !c.error));
  assert.equal(a.result.meta.lost, 0);
  assert.ok(Math.abs(a.result.meta.spent - sum(cut.calls.map((c) => c.billed || 0))) < 1e-9);
  const b = await run(t, fakeClient(), { args: ['--resume', path.join(a.dir, a.name)] });
  assert.equal(b.code, 0);
});

test('2 rounds of lost calls in a row stop the run before they eat the cap', async (t) => {
  for (const [stage, most] of [['smoke', 6], ['full', 12]]) {
    const client = fakeClient({ jobs: load(stage), on: (c) => { if (c.n > 40) throw fetchError('ECONNRESET'); } });
    const { code, result } = await run(t, client, stage === 'full' ? fullGate(t) : {});
    assert.equal(code, 1);
    const lost = client.calls.filter((c) => c.billed === undefined).length;
    assert.ok(lost >= most && lost < most + most / 2, `${stage}: ${lost}`);
    assert.ok(result.meta.lost > 0);
    assert.match(result.meta.partialReason, /calls in a row got no answer from the API/);
  }
  // Calls that are lost here and there, with replies between them, do not stop it. The cells of these 2
  // arms make no token count of their own, so only a reply can end the silence.
  const whole = await run(t, fakeClient());
  const part = copy(whole.result);
  part.cells = part.cells.filter((c) => !['full', 'images'].includes(c.arm));
  const file = path.join(tempDir(t), 'x-jobs-smoke.json');
  fs.writeFileSync(file, json(part));
  const client = fakeClient({ on: (c) => { if (c.n % 4 === 0) throw httpError(504); } });
  const now = await run(t, client, { args: ['--resume', file] });
  assert.equal(now.code, 0);
  assert.ok(client.calls.filter((c) => c.billed === undefined).length > 12);
});

test('a bad key stops the run', async (t) => {
  const early = fakeClient({ onCount: () => { throw httpError(401, 'invalid key'); } });
  const a = await run(t, early);
  assert.deepEqual([a.code, a.files, early.calls.length, a.waits], [2, [], 0, []]);
  const late = fakeClient({ on: (c) => { if (c.n === 21) throw httpError(403, 'no access'); } });
  const b = await run(t, late);
  assert.equal(b.code, 1);
  assert.ok(late.calls.length <= 24);
  assert.match(b.result.meta.partialReason, /HTTP 403: no access/);
});

// ---------------------------------------------------------------- stop and resume

const analysisOf = (r) => json(r.result.analysis);

test('a signal keeps what is done, and a resume gives the analysis of 1 run', async (t) => {
  const whole = await run(t, fakeClient());
  const cut = fakeClient({ on: (c) => { if (c.n === 70) process.emit('SIGTERM'); } });
  const a = await run(t, cut);
  assert.equal(a.code, 1);
  // At most the 2 other calls in flight end after the signal.
  assert.ok(cut.calls.length <= 72);
  assert.match(a.report, /This result is partial, so it gives no verdict\.\*\* The run stopped early: the run was cancelled\./);
  assert.ok(a.result.cells.length > 0 && a.result.cells.length < 20 && a.result.notes.length > 0);
  assert.ok(a.result.cells.every((c) => c.questions.length === 6), 'a half-finished cell is thrown away');
  assert.ok(Math.abs(a.result.meta.spent - sum(cut.calls.map((c) => c.billed))) < 1e-9, 'its money is counted');
  assert.equal(process.listenerCount('SIGTERM'), 0);
  const rest = fakeClient();
  const b = await run(t, rest, { args: ['--resume', path.join(a.dir, a.name)] });
  assert.equal(b.code, 0);
  assert.equal(analysisOf(b), analysisOf(whole));
  assert.equal(b.result.meta.resumedFrom, a.name);
  assert.ok(Math.abs(b.result.meta.spent - a.result.meta.spent - sum(rest.calls.map((c) => c.billed))) < 1e-9);
});

test('a call that outlasts the grace time after a signal is broken off and charged', async (t) => {
  const client = fakeClient({ on: (c) => {
    if (c.n !== 30) return undefined;
    process.emit('SIGINT');
    return new Promise((_, reject) => c.signal.addEventListener('abort', () => reject(new Error('Request was aborted.'))));
  } });
  const { code, result } = await run(t, client, { grace: 20 });
  assert.equal(code, 1);
  assert.match(result.meta.partialReason, /cancelled/);
  assert.ok(result.meta.lost > 0);
});

test('a run that was killed resumes from its journal, and pays for the call in flight', async (t) => {
  const whole = await run(t, fakeClient());
  const dir = tempDir(t);
  const saved = path.join(tempDir(t), 'jobs-smoke-1.jsonl');
  const client = fakeClient({ on: (c) => {
    if (c.n !== 90) return;
    const file = fs.readdirSync(dir).find((f) => f.endsWith('.jsonl'));
    fs.writeFileSync(saved, `${fs.readFileSync(path.join(dir, file), 'utf8')}{"call":{"id":`);
  } });
  await run(t, client, { dir });
  const lines = fs.readFileSync(saved, 'utf8').trim().split('\n').slice(0, -1).map((l) => JSON.parse(l));
  const ended = new Set(lines.filter((l) => l.call).map((l) => l.call.id));
  const flying = lines.filter((l) => l.open && !ended.has(l.open.id));
  assert.ok(flying.length >= 1);
  const rest = fakeClient();
  const b = await run(t, rest, { args: ['--resume', saved] });
  assert.equal(b.code, 0);
  assert.equal(analysisOf(b), analysisOf(whole));
  const before = sum(lines.filter((l) => l.call).map((l) => l.call.usd)) + sum(flying.map((l) => l.open.usd));
  assert.ok(Math.abs(b.result.meta.spent - before - sum(rest.calls.map((c) => c.billed))) < 1e-9);
  assert.ok(Math.abs(b.result.meta.lost - sum(flying.map((l) => l.open.usd))) < 1e-9);
  assert.ok(rest.calls.length < client.calls.length);
});

test('a resume refuses another stage or other checksums, and money already spent counts', async (t) => {
  const a = await run(t, fakeClient());
  const file = path.join(a.dir, a.name);
  const write = (change) => {
    const r = copy(a.result);
    change(r);
    const f = path.join(tempDir(t), 'x-jobs-smoke.json');
    fs.writeFileSync(f, json(r));
    return ['--resume', f];
  };
  for (const change of [(r) => { r.meta.stage = 'full'; }, ...['materials', 'plan', 'rules', 'prompts'].map((k) => (r) => { r.meta.checksums[k] = 'x'; })]) {
    const client = fakeClient();
    const r = await run(t, client, { args: write(change) });
    assert.deepEqual([r.code, client.counts.length], [2, 0]);
    assert.match(r.err, /cannot be resumed/);
  }
  const poor = await run(t, fakeClient(), { args: write((r) => { r.cells.pop(); r.meta.spent = 7.99; }) });
  assert.equal(poor.code, 3);
  assert.match(poor.err, /\$7\.99 is spent and/);
  // Nothing is left to run, so a resume of a complete result makes no paid call.
  const client = fakeClient();
  const same = await run(t, client, { args: ['--resume', file] });
  assert.deepEqual([same.code, client.calls.length, analysisOf(same)], [0, 0, analysisOf(a)]);
});

// ---------------------------------------------------------------- gates and the command

const fullGate = (t) => ({ stage: 'full', files: review(t, real.digestOf(FULL)) });

test('the full stage gives a verdict, intervals and every table', async (t) => {
  // Notes miss each code and number, and the compaction misses 1 kind.
  const wrong = { notes: ['code', 'number', 'pair'], compaction: ['code'], lookup: [], images: [], full: [] };
  const client = fakeClient({ jobs: FULL, on: (c) => (c.question && wrong[c.kind].includes(c.question.key) ? { answer: c.kind === 'notes' ? null : 'ffffffffffff' } : undefined) });
  const { code, result, report, dir, name } = await run(t, client, fullGate(t));
  assert.equal(code, 0);
  assert.match(name, /^\d{4}-\d\d-\d\d-\d{6}Z-jobs-full\.json$/);
  const { arms, verdict, lookupMinusNotes } = result.analysis[OPUS];
  assert.deepEqual(h.ARMS.map((a) => arms[a].right), [120, 100, 60, 120, 120]);
  assert.deepEqual([arms.notes.blank, arms.compaction.wrong, arms.compaction.keys.code, arms.notes.kinds.exact], [60, 20, { right: 0, of: 20 }, { right: 0, of: 40 }]);
  assert.deepEqual(arms.notes.diff, { value: -60, low: -60, high: -60 });
  assert.equal(lookupMinusNotes.value, 60);
  assert.deepEqual([arms.notes.kinds.pair, arms.compaction.kinds.pair], [{ right: 0, of: 20 }, { right: 20, of: 20 }]);
  assert.equal(sum(arms.compaction.places.map((p) => p.of)), 120);
  assert.equal(verdict, 'CONTINUE');
  assert.ok(arms.lookup.saved > 0.4 && arms.lookup.savedInterval.low <= arms.lookup.saved && arms.lookup.savedInterval.high >= arms.lookup.saved);
  assert.match(report, /\| claude-opus-5-6 \| \*\*CONTINUE\*\* \| Notes and lookup, Image archive \|/);
  assert.ok(!report.includes('Close result.') && !report.includes('The full history has only') && !report.includes('--model'));
  for (const label of ['Right answers by question', 'Right answers by place', 'Codes and numbers of the job that it holds', 'Image gate and cache', '## Limits']) assert.ok(report.includes(label), label);
  assert.ok(!/undefined|NaN|\u2014|\[object/.test(report));

  // The stored answers give the same analysis again, with no client.
  const out = tempDir(t);
  const said = [];
  assert.equal(await h.main(['--reanalyze', path.join(dir, name), '--out', out], { jobs: load, print: (s) => said.push(s), client: null }), 0);
  const [again] = fs.readdirSync(out).filter((f) => f.endsWith('.json'));
  assert.equal(json(JSON.parse(fs.readFileSync(path.join(out, again), 'utf8')).analysis), json(result.analysis));
  assert.match(said.join('\n'), /No model was called for it/);
});

test('a set on which every arm that ran is near the top is too easy', async (t) => {
  const { code, result, report } = await run(t, fakeClient({ jobs: FULL }), fullGate(t));
  assert.equal(code, 0);
  assert.deepEqual([result.analysis[OPUS].verdict, result.analysis[OPUS].close], ['TOO EASY', null]);
  assert.match(report, /\| claude-opus-5-6 \| \*\*TOO EASY\*\* \| Built-in compaction, Notes, Notes and lookup, Image archive \|/);
  assert.ok(report.includes('at least 114 of 120 right, so this set does not separate them. Publish the result and build nothing from it.'));
});

test('a full history that is mostly wrong gives no verdict', async (t) => {
  // The rule compares the arms with the full history, so it can be met by arms that are all bad.
  const { code, result, report } = await run(t, fakeClient({ jobs: FULL, on: (c) => (c.question && c.question.key !== 'most' ? { answer: null } : undefined) }), fullGate(t));
  assert.equal(code, 0);
  assert.equal(result.analysis[OPUS].verdict, 'NO VERDICT');
  assert.match(report, /claude-opus-5-6: The full history has only 20 of 120 right\./);
});

test('an image archive that saves under 40% is left out, and the verdict stands', async (t) => {
  // The pages are counted as large for 1 model. The notes miss each code, so the set is not too easy.
  const onCount = (r) => (r.model === OPUS && r.messages.some((m) => blocksOf(m).some((b) => b.type === 'image')) ? sizeOf(r) + 1e6 : undefined);
  const client = fakeClient({ jobs: FULL, onCount, on: (c) => (c.kind === 'notes' && c.question.key === 'code' ? { answer: null } : undefined) });
  const { code, result, report, out } = await run(t, client, fullGate(t));
  assert.equal(code, 0);
  assert.deepEqual([result.gate[OPUS].runs, result.gate[SONNET].runs], [false, true]);
  assert.equal(client.calls.filter((c) => c.kind === 'images' && c.request.model === OPUS).length, 0);
  assert.equal(result.cells.length, 180);
  assert.deepEqual(Object.keys(result.analysis[OPUS].arms), ['full', 'compaction', 'notes', 'lookup']);
  assert.equal(result.analysis[OPUS].verdict, 'USE WHAT EXISTS');
  assert.match(out, /under 40%, so the image archive is left out/);
  assert.match(report, /did not run/);
});

// ---------------------------------------------------------------- floor, ceiling and close results

const SAVED = { full: 0, compaction: 0.7, notes: 0.9, lookup: 0.7, images: 0.7 };
const right = (full, compaction, notes, lookup, images) => ({ full, compaction, notes, lookup, ...(images === undefined ? {} : { images }) });

test('the floor comes first, then the ceiling, then the 3 lines', () => {
  const v = (...n) => rules.stage2Outcome(right(...n), SAVED);
  assert.deepEqual([rules.FLOOR, rules.CEILING, rules.CLOSE, rules.ANSWERS], [96, 114, 2, 120]);
  assert.deepEqual([v(95, 95, 50, 95), v(96, 96, 50, 96)], ['NO VERDICT', 'USE WHAT EXISTS']);
  // A full history under the floor gives no verdict when all other arms are near the top.
  assert.equal(v(95, 120, 120, 120, 120), 'NO VERDICT');
  assert.deepEqual([v(114, 114, 114, 114, 114), v(114, 114, 114, 114, 113), v(114, 114, 113, 114, 114), v(113, 120, 120, 120, 120)], ['TOO EASY', 'USE WHAT EXISTS', 'USE WHAT EXISTS', 'USE WHAT EXISTS']);
  // An image archive that did not run has no part in it. One that saves too little has.
  assert.equal(v(114, 114, 114, 114), 'TOO EASY');
  assert.equal(rules.stage2Outcome(right(120, 120, 120, 120, 50), { ...SAVED, images: 0.1 }), 'USE WHAT EXISTS');
  // The 3 lines alone do not know the floor and the ceiling.
  assert.equal(rules.stage2Verdict(right(20, 20, 20, 20), SAVED), 'USE WHAT EXISTS');
});

test('an outcome is close when at most 2 answers in total change it', () => {
  const c = (...n) => rules.stage2Close(right(...n), SAVED);
  const is = (changes, ...outcomes) => ({ changes, outcomes });
  // The floor, from both sides, with nothing else near.
  assert.deepEqual([c(93, 50, 50, 50), c(94, 50, 50, 50), c(95, 50, 50, 50)], [null, is(2, 'STOP'), is(1, 'STOP')]);
  assert.deepEqual([c(96, 50, 50, 50), c(97, 50, 50, 50), c(98, 50, 50, 50)], [is(1, 'NO VERDICT'), is(2, 'NO VERDICT'), null]);
  // The ceiling: 1 arm that is 1, 2 and 3 short of it, and the last arm that is over it by as much.
  assert.deepEqual([c(120, 120, 120, 113), c(120, 120, 120, 112), c(120, 120, 120, 111)], [is(1, 'TOO EASY'), is(2, 'TOO EASY'), null]);
  assert.deepEqual([c(120, 120, 120, 114), c(120, 120, 120, 115), c(120, 120, 120, 116)], [is(1, 'USE WHAT EXISTS'), is(2, 'USE WHAT EXISTS'), null]);
  // 2 arms that are 1 short each need 2 answers together, and 3 arms need 3.
  assert.deepEqual([c(120, 120, 113, 113), c(120, 120, 113, 113, 113)], [is(2, 'TOO EASY'), null]);
  // The mark of 4 fewer.
  assert.deepEqual([c(110, 106, 50, 50), c(110, 107, 50, 50), c(110, 108, 50, 50)], [is(1, 'STOP'), is(2, 'STOP'), null]);
  assert.deepEqual([c(110, 105, 50, 50), c(110, 104, 50, 50), c(110, 103, 50, 50)], [is(1, 'USE WHAT EXISTS'), is(2, 'USE WHAT EXISTS'), null]);
  // The mark of 6 more.
  assert.deepEqual([c(110, 108, 50, 114), c(110, 108, 50, 115), c(110, 108, 50, 116)], [is(1, 'USE WHAT EXISTS'), is(2, 'USE WHAT EXISTS'), null]);
  assert.deepEqual([c(110, 108, 50, 113), c(110, 108, 50, 112), c(110, 108, 50, 111)], [is(1, 'CONTINUE'), is(2, 'CONTINUE'), null]);
  // With a full history of 120, compaction decides alone: at 117 it is 2 answers from not good enough.
  assert.deepEqual([c(120, 117, 50, 120), c(120, 118, 50, 120)], [is(2, 'CONTINUE'), null]);
  // Savings are not varied: an arm that saves too little is never brought in by more answers.
  assert.equal(rules.stage2Close(right(110, 105, 50, 50), { ...SAVED, compaction: 0.39 }), null);
});

test('a close result is found for every count, by another way of counting', () => {
  // Every shift of each arm by -2 to 2, kept when the shifts add up to at most 2.
  const shifts = (k) => (k ? shifts(k - 1).flatMap((s) => [-2, -1, 0, 1, 2].map((d) => [...s, d])) : [[]]).filter((s) => sum(s.map(Math.abs)) <= 2);
  const seen = { null: 0, 1: 0, 2: 0 };
  let x = 7;
  const next = (low, high) => low + ((x = (x * 48271) % 2147483647) % (high - low + 1));
  for (let i = 0; i < 3000; i++) {
    const r = i % 2 ? right(next(92, 120), next(92, 120), next(92, 120), next(92, 120)) : right(next(110, 120), next(108, 120), next(108, 120), next(108, 120), next(108, 120));
    const now = rules.stage2Outcome(r, SAVED);
    const arms = Object.keys(r);
    let least = null;
    for (const s of shifts(arms.length)) {
      const moved = Object.fromEntries(arms.map((a, k) => [a, r[a] + s[k]]));
      const size = sum(s.map(Math.abs));
      if (Object.values(moved).every((n) => n >= 0 && n <= 120) && rules.stage2Outcome(moved, SAVED) !== now && (least === null || size < least)) least = size;
    }
    const got = rules.stage2Close(r, SAVED);
    assert.equal(got && got.changes, least, json(r));
    seen[least] += 1;
  }
  assert.ok(Object.values(seen).every((n) => n > 100), json(seen));
});

test('the report says that a result is close, and what to do', async (t) => {
  // Opus: compaction has 116 of 120, 4 fewer than the full history, so 1 answer decides. The notes miss a lot.
  const missed = (c) => c.question && c.request.model === OPUS && ((c.kind === 'compaction' && c.question.key === 'code' && FULL.indexOf(c.job) < 4) || c.kind === 'notes');
  const { code, result, report, dir, name } = await run(t, fakeClient({ jobs: FULL, on: (c) => (missed(c) ? { answer: null } : undefined) }), fullGate(t));
  assert.equal(code, 0);
  assert.equal(result.analysis[OPUS].arms.compaction.right, 116);
  assert.deepEqual([result.analysis[OPUS].verdict, result.analysis[OPUS].close], ['USE WHAT EXISTS', { changes: 1, outcomes: ['CONTINUE'] }]);
  assert.equal(result.analysis[SONNET].close, null);
  assert.match(report, /\*\*Close result\.\*\* claude-opus-5-6: USE WHAT EXISTS hangs on 1 answer\. A change of that size can give CONTINUE\. Run this model a second time before acting on it, as a fresh run with `--stage full --model claude-opus-5-6`\. The budget for that is asked for separately/);
  assert.equal(report.match(/Close result/g).length, 1);
  assert.ok(report.includes(h.CLOSENESS) && report.includes(h.REPEAT));
  // A resume of the 2 models cannot turn into a run of 1.
  const other = fakeClient({ jobs: FULL });
  const r = await run(t, other, { ...fullGate(t), args: ['--resume', path.join(dir, name), '--model', OPUS] });
  assert.deepEqual([r.code, other.counts.length], [2, 0]);
  assert.match(r.err, /was run with claude-opus-5-6 and claude-sonnet-5-6, and a resume has to run the same models/);
});

test('the report of 1 model alone does not ask for a third run', async (t) => {
  const missed = (c) => c.question && ((c.kind === 'compaction' && c.question.key === 'code' && FULL.indexOf(c.job) < 4) || c.kind === 'notes');
  const { result, report } = await run(t, fakeClient({ jobs: FULL, on: (c) => (missed(c) ? { answer: null } : undefined) }), { ...fullGate(t), args: ['--model', OPUS] });
  assert.equal(result.analysis[OPUS].close.changes, 1);
  assert.match(report, /can give CONTINUE\. If this is the repeat of an earlier run, compare the 2 verdicts and run nothing more\. If it is the first run, run this model a second time before acting on it, as a fresh run with `--stage full --model claude-opus-5-6`\./);
  assert.ok(!report.includes('. Run this model a second time') && report.includes(h.REPEAT));
});

test('1 model can run alone, with its own price, and the report names it', async (t) => {
  const client = fakeClient({ jobs: FULL, on: (c) => { if (c.n === 300) process.emit('SIGTERM'); } });
  const a = await run(t, client, { ...fullGate(t), args: ['--model', SONNET] });
  assert.equal(a.code, 1);
  assert.match(a.out, /1 model \(claude-sonnet-5-6\), 100 cells to run/);
  const priced = 20 * sum(Object.values(cost.stage2(SONNET)).map((r) => r.usd));
  assert.ok(a.out.includes(`Expected about $${priced.toFixed(2)} by`));
  assert.match(a.report, /\*\*Only claude-sonnet-5-6 ran\.\*\*/);
  // A resume without --model would add the other model, so it is refused.
  const both = await run(t, fakeClient({ jobs: FULL }), { ...fullGate(t), args: ['--resume', path.join(a.dir, a.name)] });
  assert.equal(both.code, 2);
  const rest = fakeClient({ jobs: FULL });
  const b = await run(t, rest, { ...fullGate(t), args: ['--resume', path.join(a.dir, a.name), '--model', SONNET] });
  assert.equal(b.code, 0);
  assert.ok([...client.calls, ...client.counts, ...rest.calls, ...rest.counts].every((c) => (c.request || c).model === SONNET));
  assert.deepEqual([b.result.meta.models, Object.keys(b.result.analysis), Object.keys(b.result.gate), b.result.cells.length], [[SONNET], [SONNET], [SONNET], 100]);
  assert.match(b.report, /\*\*Only claude-sonnet-5-6 ran\.\*\* The run was started with `--model`, so this result says nothing about claude-opus-5-6\./);
  assert.ok(b.report.includes(h.REPEAT));
  const said = [];
  assert.equal(await h.main(['--reanalyze', path.join(b.dir, b.name)], { jobs: load, print: (s) => said.push(s) }), 0);
  assert.match(said.join('\n'), /Only claude-sonnet-5-6 ran/);
  // The cap of a run with 1 model is checked against the price of that model.
  const poor = await run(t, fakeClient({ jobs: FULL }), { ...fullGate(t), cap: Math.floor(priced), args: ['--model', SONNET] });
  assert.equal(poor.code, 3);
});

test('the full stage is refused without a review by a person', async (t) => {
  const digest = real.digestOf(FULL);
  const broken = path.join(tempDir(t), 'jobs-review.json');
  fs.writeFileSync(broken, '{');
  for (const [files, reason] of [[{ review: path.join(tempDir(t), 'none.json') }, /does not exist/], [review(t, digest, 'yes'), /does not say/], [review(t, 'abc'), /made for other jobs/], [{ review: broken }, /cannot be read/]]) {
    const client = fakeClient({ jobs: FULL });
    const r = await run(t, client, { stage: 'full', files });
    assert.deepEqual([r.code, client.counts.length, r.files], [3, 0, []]);
    assert.match(r.err, reason);
    const dry = await run(t, null, { stage: 'full', files, args: ['--dry-run'] });
    assert.equal(dry.code, 0);
    assert.match(dry.out, reason);
  }
});

test('a cap under the expected cost is refused, before and after the counts', async (t) => {
  const first = fakeClient();
  const a = await run(t, first, { cap: 1 });
  assert.deepEqual([a.code, first.counts.length], [3, 0]);
  assert.match(a.err, /above the cap of \$1\.00/);
  const large = fakeClient({ onCount: () => 9e6 });
  const b = await run(t, large);
  assert.deepEqual([b.code, large.calls.length, b.files], [3, 0, []]);
});

test('a dry run spends nothing and never touches the client', async (t) => {
  const client = new Proxy({}, { get: (_, k) => { throw new Error(`the client was used: ${String(k)}`); } });
  const said = [];
  const dir = tempDir(t);
  assert.equal(await h.main(['--stage', 'smoke', '--dry-run', '--out', dir], { client, jobs: load, print: (s) => said.push(s) }), 0);
  assert.match(said.join('\n'), /20 cells to run\.\nExpected about \$\d+\.\d\d by evals\/context\/cost\.js\. The cap is \$8\.00/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('the arguments are checked', async () => {
  for (const bad of [[], ['--stage', 'x'], ['--stage', 'smoke'], ['--stage', 'smoke', '--max-usd', '9'], ['--stage', 'full', '--max-usd', '81'], ['--stage', 'smoke', '--max-usd', '0'], ['--stage', 'smoke', '--max-usd', 'x'], ['--what'], ['--out'], ['--reanalyze', 'x', '--dry-run'], ['--reanalyze', 'x', '--model', OPUS], ['--stage', 'smoke', '--max-usd', '8', '--model', OPUS], ['--stage', 'full', '--max-usd', '80', '--model', 'claude-haiku-5-5'], ['--stage', 'full', '--model', SONNET], ['--stage', 'full', '--max-usd', '81', '--model', SONNET]]) assert.throws(() => h.parseArgs(bad), undefined, bad.join(' '));
  assert.equal(h.parseArgs(['--stage', 'full', '--dry-run']).maxUsd, 80);
  assert.deepEqual(h.parseArgs(['--stage', 'full', '--dry-run']).models, h.MODELS);
  assert.deepEqual(h.parseArgs(['--stage', 'full', '--dry-run', '--model', SONNET]).models, [SONNET]);
  assert.match(h.parseArgs(['--stage', 'smoke', '--max-usd', '8']).out, /evals.results$/);
  const said = [];
  assert.equal(await h.main(['--stage', 'smoke'], { jobs: load, printErr: (s) => said.push(s) }), 2);
  assert.match(said[0], /a paid run needs --max-usd\nusage:/);
  assert.equal(await h.main(['--help'], { print: (s) => said.push(s) }), 0);
  assert.equal(await h.main(['--digest'], { jobs: load, print: (s) => said.push(s) }), 0);
  assert.equal(said.at(-1), real.digestOf(FULL));
});

test('the real client is made without retries of its own', async (t) => {
  const id = require.resolve('@anthropic-ai/sdk');
  const before = require.cache[id];
  const made = [];
  const fake = fakeClient();
  require.cache[id] = { id, filename: id, loaded: true, exports: class { constructor(o) { made.push(o); this.beta = fake.beta; } } };
  t.after(() => { if (before) require.cache[id] = before; else delete require.cache[id]; });
  const summary = process.env.GITHUB_STEP_SUMMARY;
  delete process.env.GITHUB_STEP_SUMMARY;
  t.after(() => { if (summary !== undefined) process.env.GITHUB_STEP_SUMMARY = summary; });
  assert.equal((await run(t, null)).code, 0);
  assert.deepEqual(made, [{ maxRetries: 0 }]);
});

test('a run through the real SDK, with no network, sends the same requests and leaves retries to the harness', async (t) => {
  const Anthropic = require('@anthropic-ai/sdk');
  const fake = fakeClient();
  let refused = 0;
  const fetch = async (url, init) => {
    const { stream, ...body } = JSON.parse(init.body);
    const { pathname } = new URL(url);
    assert.ok(!('betas' in body), 'the beta goes in the header');
    const betas = (new Headers(init.headers).get('anthropic-beta') || '').split(',').filter((b) => b.startsWith('compact-'));
    const r = { ...body, ...(betas.length ? { betas } : {}) };
    const reply = (x, status = 200, headers = {}) => new Response(json(x), { status, headers: { 'content-type': 'application/json', ...headers } });
    const o = { signal: new AbortController().signal };
    if (pathname === '/v1/messages/count_tokens') return reply(await fake.beta.messages.countTokens(r, o));
    assert.equal(pathname, '/v1/messages');
    if (!refused++) return reply({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }, 429, { 'retry-after': '50' });
    if (!stream) return reply(await fake.beta.messages.create(r, o));
    const { content, stop_reason, usage } = await fake.beta.messages.stream(r, o).finalMessage();
    const events = [
      { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: r.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } },
      ...content.flatMap((b, index) => [{ type: 'content_block_start', index, content_block: b }, { type: 'content_block_stop', index }]),
      { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage }, { type: 'message_stop' },
    ];
    return new Response(events.map((e) => `event: ${e.type}\ndata: ${json(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  };
  const { code, result, waits } = await run(t, new Anthropic({ apiKey: 'none', fetch, maxRetries: 0 }));
  assert.deepEqual([code, waits, fake.streams, fake.rewrites, fake.broken], [0, [50000], 4, 0, undefined]);
  assert.equal(json(result.analysis), json((await run(t, fakeClient())).result.analysis));
});

test('every unit is planned once, in 1 seeded order that does not depend on what is done', () => {
  const all = h.planUnits(FULL);
  const key = (c) => `${c.model}|${c.job}|${c.arm}`;
  assert.equal(new Set(all.map(key)).size, 200);
  assert.deepEqual(h.planUnits(FULL), all);
  // The 2 arms with an unusual request come first.
  assert.deepEqual(all.slice(0, 2).map((c) => c.arm), ['lookup', 'compaction']);
  assert.deepEqual(h.planUnits(FULL, new Set(all.slice(0, 50).map(key))), all.slice(50));
  for (const arm of h.ARMS) assert.ok(all.slice(0, 100).filter((c) => c.arm === arm).length > 10);
});

test('the smoke stage projects the cost of the full stage and gives no verdict', async (t) => {
  let at = Date.parse('2026-12-27T10:00:00Z');
  const { result, report } = await run(t, fakeClient(), { now: () => new Date(at += 30 * 60000) });
  assert.equal(result.meta.minutes, 30);
  assert.deepEqual([result.analysis[OPUS].verdict, result.analysis[OPUS].arms.notes.diff], [null, undefined]);
  const p = h.projectFull(result);
  assert.ok(Math.abs(p.total - 10 * result.meta.spent) < 1e-9, 'the run made 2 jobs, and the notes count once');
  assert.equal(p.minutes, 150);
  assert.deepEqual([p.measured[OPUS].answerOutput, p.measured[OPUS].compactionTokens, p.measured[OPUS].shortens, p.measured[OPUS].lookups], [60, 500, 0, 0]);
  assert.equal(p.assumed.answerOutput, cost.ASSUMED.answerOutput);
  assert.match(report, /it gives no verdict/);
  assert.match(report, /## The full stage at these figures/);
  assert.ok(!/95% interval|undefined|NaN/.test(report));
  assert.ok(!report.includes('would be refused'));
  const dear = copy(result);
  for (const c of dear.cells) c.usd += 1;
  assert.match(h.render(dear), /This is above the cap of \$80, so the full stage would be refused\./);
  // A partial result projects when each arm of each model has a finished cell.
  const part = copy(result);
  part.cells = part.cells.filter((c) => c.job === 'K1');
  assert.ok(h.projectFull(part).total > 0);
  part.cells.pop();
  assert.equal(h.projectFull(part), null);
});

test('the interval of the saving draws whole jobs in the same way each time', () => {
  const held = [10, 20, 30, 40];
  const full = [100, 100, 100, 100];
  const a = h.savedInterval(held, full);
  assert.deepEqual(a, h.savedInterval(held, full));
  assert.equal(a.value, 0.75);
  assert.ok(a.low < 0.75 && a.high > 0.75 && a.low >= 0.6 && a.high <= 0.9);
});

test('the rule in the report is the rule of the plan', () => {
  const plan = fs.readFileSync(h.FILES.plan, 'utf8');
  for (const line of [...h.BEFORE, ...h.RULE, h.GOOD, h.CLOSENESS, h.REPEAT]) assert.ok(plan.includes(line), line);
});

test('the checksums change with the jobs, the plan and the prompts', () => {
  const a = h.checksumsOf(SMOKE);
  assert.deepEqual(Object.keys(a), ['materials', 'plan', 'rules', 'prompts']);
  assert.deepEqual(a, h.checksumsOf(SMOKE));
  const other = h.checksumsOf([SMOKE[1], SMOKE[0]]);
  assert.ok(other.materials !== a.materials && other.prompts !== a.prompts && other.plan === a.plan);
});

test('the practice jobs of tools/context/jobs.js run through every arm', async (t) => {
  const jobs = real.makeJobs('practice');
  // The tag of a session is made from the run, the model, the job and the arm.
  const tagOf = (...parts) => [...crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 8)].map((x) => String.fromCharCode(97 + parseInt(x, 16))).join('');
  const byTag = new Map(jobs.flatMap((j) => h.MODELS.flatMap((m) => [...h.ARMS, 'note'].map((arm) => [tagOf('run-1', m, j.id, arm), j]))));
  const client = fakeClient({ jobs, jobOf: (r) => byTag.get(TAG.exec(r.system)[1]) });
  const { code, result, report } = await run(t, client, { jobs: () => jobs });
  assert.equal(code, 0, report);
  for (const m of h.MODELS) for (const arm of h.ARMS) assert.equal(result.analysis[m].arms[arm].right, 12, `${m} ${arm}`);
  assert.equal(client.calls.filter((c) => c.kind === 'full' && c.request.messages.length === 121).length, 4);
  const images = client.calls.find((c) => c.kind === 'images').request;
  const pages = blocksOf(images.messages[0]).filter((b) => b.type === 'image').map((b) => Buffer.from(b.source.data, 'base64'));
  assert.ok(pages.length <= 10);
  // The pages that are sent hold every character of the job.
  assert.ok(jobs.some((j) => j.text === page.decode(pages, { layout: 'flow' })));
  assert.ok(result.cells.filter((c) => c.arm === 'images').every((c) => c.questions.filter((q) => 'inList' in q).length === 2));
  assert.match(report, /The image list lacked the value of \d+ of the 4 questions/);
  assert.equal(result.meta.checksums.materials, real.digestOf(jobs));
});
