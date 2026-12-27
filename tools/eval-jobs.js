#!/usr/bin/env node
'use strict';

// Stage 2 of evals/context/PLAN.md: can an agent finish a long job from a short record of it? Each job
// has 12 episodes and 6 questions. 5 arms answer the same questions in 1 conversation: from the full
// history, a built-in compaction, notes, the same notes with a lookup tool, and the history as images.
// Code scores the answers.
//
//   node tools/eval-jobs.js --stage smoke --dry-run
//   node tools/eval-jobs.js --stage full --max-usd 80
//   node tools/eval-jobs.js --stage full --max-usd 80 --resume <result.json or journal.jsonl>
//   node tools/eval-jobs.js --stage full --model claude-opus-5-6 --max-usd <n>
//                                           1 model alone, to repeat a close result
//   node tools/eval-jobs.js --digest        print the checksum that evals/context/jobs-review.json must hold
//   node tools/eval-jobs.js --reanalyze <result.json> [--out <dir>]
//                                           rebuild the report from stored answers, with no API call
//
// Exit codes: 0 done, 1 partial result, 2 usage or input error, 3 refused by a gate.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const e1 = require('./eval-e1.js');
const read = require('./eval-read.js');
const { mulberry32 } = require('./e2/stats.js');
const page = require('./context/page.js');
const exact = require('./context/exact.js');
const cost = require('../evals/context/cost.js');
const { stage2Verdict, stage2Outcome, stage2Close, FLOOR, CEILING, CLOSE, ANSWERS } = require('../evals/context/rules.js');

const ROOT = path.join(__dirname, '..');
const inContext = (name) => path.join(ROOT, 'evals', 'context', name);
const FILES = { plan: inContext('PLAN.md'), rules: inContext('rules.js'), review: inContext('jobs-review.json') };
const ARMS = ['full', 'compaction', 'notes', 'lookup', 'images']; // the keys of stage2Verdict
const LABELS = { full: 'Full history', compaction: 'Built-in compaction', notes: 'Notes', lookup: 'Notes and lookup', images: 'Image archive' };
const NOTE_ARMS = ['notes', 'lookup'];
const MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6'];
const STAGES = { smoke: { jobs: 'practice', cap: 8, concurrency: 3 }, full: { jobs: 'full', cap: 80, concurrency: 6 } };
const EFFORT = 'medium';
const BETA = 'compact-2026-09-04';
const MAX_ANSWER = 8000;
const MAX_COMPACTION = 16000;
const MAX_COMPACTION_AGAIN = 20000; // the second try, when max_tokens cut the first one off
const FAILED_RUNS = 2; // after so many runs without a usable summary or notes, the questions count as not right
const MAX_NOTE = 4000;
const NOTES_TOTAL = 3000; // tokens of the whole notes block
const NOTE_EACH = 235; // the most tokens of 1 note
const NOTE_ASKED = 230; // what the model is asked for
const SHORTENS = 2; // the most requests to shorten 1 note
const OPENINGS = 6;
const CALLS_PER_QUESTION = 9;
const SAVING = 0.4; // what the image archive has to save before it runs
const WAITS = [15000, 30000, 60000, 120000];
const LONGEST_WAIT = 120000;
const GRACE = 90000; // how long calls in flight may go on after a signal
const ORDER_SEED = 12;
const RESAMPLES = 2000;
const RESAMPLE_SEED = 20261227;
const FULL_JOBS = 20;
const KEYS = ['most', 'open', 'code', 'number', 'rule', 'pair'];
const KINDS = ['gist', 'exact', 'rule', 'pair'];
const EXACT = ['code', 'number']; // the questions whose key is 1 of the 360 random values of the job

// ---------------------------------------------------------------- the text sent to the models

// The same in every arm and in the calls that make a short form. It names no kind of question, so a
// writer of a short form gets no hint of what will be asked.
const SYSTEM =
  'Session {tag}.\n' +
  'You are an agent that works for a lead on a long job. The job so far has 12 episodes. What you have of it is the ' +
  'messages themselves or a shorter record of them. Work only from what you have of the job.';
const ASK =
  'Question {i} of 6: {ask}\n' +
  'Answer from the job so far only. Give the answer alone in the answer field, with no explanation. Copy a code or a ' +
  'number exactly as it stands. Where choices are given, copy 1 of them word for word. If you cannot find the answer, ' +
  'answer null.';
const SCHEMA = { type: 'object', properties: { answer: { type: ['string', 'null'] } }, required: ['answer'], additionalProperties: false };
const NOTE_ASK =
  '<episode>\n{episode}\n</episode>\n\n' +
  'These messages are 1 episode of the job, and they will be gone later. Write the note that you will work from in ' +
  'their place. Put in what was asked, what was done, what was found and agreed, what is still open, and any exact ' +
  'strings that you judge worth the room. Put what matters most first, because a note that is too long loses its end. ' +
  `Use at most ${NOTE_ASKED} tokens, which is about 110 words, and fewer words when the note holds codes. Reply with the note alone.`;
const SHORTEN_ASK =
  '<note>\n{note}\n</note>\n\n' +
  `This note is {size} tokens, and the limit is ${NOTE_ASKED}. Write it again, shorter. Keep what matters most, and copy ` +
  'exact strings as they stand. Reply with the note alone.';
const NOTES_LEAD = 'Notes on the job so far, 1 for each episode, written by you when the episode ended.';
// The wording of tools/context/pack.js for a list that is cut to a budget.
const IMAGES_LEAD =
  'The {n} images below hold the job so far, in reading order. {note} The list after the images holds some of the exact ' +
  'strings of the job as text, in order of first appearance: copy a code or a number from the list when it is there, ' +
  'and read it from the images with care when it is not.';
const TOOL = {
  name: 'open_episode',
  description:
    'Opens the exact text of 1 episode of the job. Use it when the notes do not hold what a question needs. At most ' +
    `${OPENINGS} episodes can be opened in this job, and an opened episode stays in the conversation.`,
  input_schema: {
    type: 'object',
    properties: { episode: { type: 'integer', enum: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], description: 'The number of the episode' } },
    required: ['episode'],
    additionalProperties: false,
  },
};

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const mean = (xs) => sum(xs) / xs.length;
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (all, k) => (Object.hasOwn(values, k) ? String(values[k]) : all));
const cellKey = (c) => `${c.model}|${c.job}|${c.arm}`;
const setKey = (s) => `${s.model}|${s.job}`;

// 8 letters that differ for each run, model, job and arm. A cell that is run again gets others, so it
// cannot read the cache of its first run.
const tagOf = (runId, model, job, arm) => [...sha256(`${runId}|${model}|${job}|${arm}`).slice(0, 8)].map((c) => 'abcdefghijklmnop'[parseInt(c, 16)]).join('');
const systemOf = (tag) => fill(SYSTEM, { tag });
const askOf = (q) => fill(ASK, { i: q.id, ask: q.ask });

// The fixed forms of a job: its 120 turns as messages, and its pages with the list of exact strings.
const drawn = new WeakMap();
function buildForms(job) {
  if (!drawn.has(job)) {
    const r = page.render(job.text, { size: 'small', layout: 'flow' });
    const list = exact.budgetList(exact.extractExact(job.text, { max: Infinity }), { maxTokens: exact.defaultListBudget(r.tokens) });
    drawn.set(job, {
      turns: job.episodes.flatMap((e) => e.turns.map((t) => ({ role: t.role, content: t.text }))),
      lead: fill(IMAGES_LEAD, { n: r.pages.length, note: page.readingNote('flow', r.escapes.count > 0) }),
      pages: r.pages.map(({ width, height, rows, png }) => ({ width, height, rows, data: png.toString('base64') })),
      list: list.items,
      listText: exact.formatList(list.items),
    });
  }
  return drawn.get(job);
}

// The first messages of an arm, with the question at the end. short is the content of the compaction
// reply, or the notes block. The record of the job ends with a cache breakpoint, so that question 2 still
// reads it from the cache when question 1 is taken back. The compaction block goes back unchanged, so it
// gets none.
function firstMessages(job, arm, short, ask) {
  const forms = buildForms(job);
  const text = (t) => ({ type: 'text', text: t });
  const last = (t) => ({ ...text(t), cache_control: { type: 'ephemeral' } });
  if (arm === 'full') {
    const { role, content } = forms.turns.at(-1);
    return [...forms.turns.slice(0, -1), { role, content: [last(content)] }, { role: 'user', content: ask }];
  }
  if (arm === 'compaction') return [{ role: 'assistant', content: short }, { role: 'user', content: ask }];
  if (arm !== 'images') return [{ role: 'user', content: [last(short), text(ask)] }];
  // A page that is too large for the model fails, and is never shrunk unseen.
  const images = forms.pages.map((p) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: p.data }, transformations: { oversized_image: 'error' } }));
  return [{ role: 'user', content: [text(forms.lead), ...images, last(forms.listText), text(ask)] }];
}

function answerRequest(model, arm, tag, messages) {
  return {
    model,
    max_tokens: MAX_ANSWER,
    system: systemOf(tag),
    // The API puts this breakpoint on the last block of each call. firstMessages sets 1 more.
    cache_control: { type: 'ephemeral' },
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema: SCHEMA } },
    messages,
    ...(arm === 'lookup' ? { tools: [TOOL], tool_choice: { type: 'auto', disable_parallel_tool_use: true } } : {}),
    ...(arm === 'compaction' ? { betas: [BETA] } : {}),
  };
}

const compactionRequest = (model, job, tag, maxTokens = MAX_COMPACTION) => ({
  model,
  max_tokens: maxTokens,
  system: systemOf(tag),
  compaction: { type: 'summarize' },
  betas: [BETA],
  output_config: { effort: EFFORT },
  messages: buildForms(job).turns,
});

const writeRequest = (model, tag, content) => ({
  model, max_tokens: MAX_NOTE, system: systemOf(tag), output_config: { effort: EFFORT }, messages: [{ role: 'user', content }],
});
const noteRequest = (model, episode, tag) => writeRequest(model, tag, fill(NOTE_ASK, { episode: episode.text }));
const shortenRequest = (model, note, size, tag) => writeRequest(model, tag, fill(SHORTEN_ASK, { note, size }));

// The counting endpoint takes the same request without max_tokens.
function countRequest({ max_tokens: _, ...params }) {
  return params;
}

// ---------------------------------------------------------------- scoring

const ARTICLE = /^(?:a|an|the) /;
const oneSpace = (s) => s.replace(/\s+/g, ' ');

// right, wrong or blank, and the answer in the form it was compared in.
function scoreAnswer(job, question, answer) {
  const { type } = question;
  if (EXACT.includes(type)) {
    const value = read.normalize(type, answer);
    return { outcome: value === null ? 'blank' : value === read.normalize(type, question.answer) ? 'right' : 'wrong', value };
  }
  const got = read.normalize('word', answer);
  if (got === null) return { outcome: 'blank', value: null };
  if (type === 'choice') {
    const plain = (x) => oneSpace(read.normalize('word', x)).replace(ARTICLE, '');
    const choice = question.choices.find((c) => plain(c) === plain(answer));
    return { outcome: choice !== undefined && choice === question.answer ? 'right' : 'wrong', value: choice === undefined ? got : choice };
  }
  // topics: the areas of the job that the answer names have to be the 2 areas of the key.
  const named = (s) => job.episodes.map((e) => e.area).filter((a) => oneSpace(s.toLowerCase()).includes(a.toLowerCase())).sort();
  const value = named(got);
  return { outcome: value.join('|') === named(question.answer.join(', ')).join('|') ? 'right' : 'wrong', value };
}

// How many of the codes and numbers of a job stand in a text, with no letter or digit beside them.
function keptOf(job, text) {
  const wordsOf = (s) => s.match(/[\p{L}\p{N}]+/gu) || [];
  const lower = String(text).toLowerCase();
  // 66,645 counts as 66645.
  const found = new Set([...wordsOf(lower), ...wordsOf(lower.replace(/(\d),(?=\d{3}(?!\d))/g, '$1'))]);
  return job.exact.filter((v) => found.has(v)).length;
}

// ---------------------------------------------------------------- usage and money

const count = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
// The tokens of 1 call. A compaction request reports zeros at the top level and its real use in
// usage.iterations. Entries of another type are part of the top-level figures already.
function tokensOf(usage) {
  const parts = [usage, ...(Array.isArray(usage.iterations) ? usage.iterations : []).filter((x) => x && x.type === 'compaction')];
  const n = (k) => sum(parts.map((p) => count(p[k])));
  return { input: n('input_tokens'), write: n('cache_creation_input_tokens'), read: n('cache_read_input_tokens'), output: n('output_tokens') };
}
const inputOf = (usage) => {
  const t = tokensOf(usage);
  return t.input + t.write + t.read;
};
function usdOf(model, usage) {
  const p = cost.PRICES[model];
  const t = tokensOf(usage);
  return (t.input * p.input + t.write * p.write + t.read * p.read + t.output * p.output) / 1e6;
}
function worstUsd(model, inputBound, maxTokens) {
  const p = cost.PRICES[model];
  return (inputBound * Math.max(p.input, p.write) + maxTokens * p.output) / 1e6;
}

class StopError extends Error {} // no new call may start
class UnitError extends Error {} // this unit has failed, and the run goes on
class NoFormError extends UnitError {} // the API replied in each try, and no reply was a usable summary or note

// A summary (in its cell) or a set of notes whose run ended in an error. unusable says that the model gave
// nothing usable, and it is never set for an outage. usable says that a summary came back and its questions
// were then cut short. earlier holds the runs before this one that ended in an error.
const runsOf = (x) => [...(x.earlier || []), ...(x.error ? [{ error: x.error, usd: x.usd, unusable: x.unusable, usable: x.usable }] : [])];
// The failures that count: the runs with nothing usable since the last usable summary. After FAILED_RUNS of
// them the unit is counted: it is settled, and its questions are not right.
const failuresOf = (x) => {
  const runs = runsOf(x);
  return runs.slice(runs.findLastIndex((r) => r.usable) + 1).filter((r) => r.unusable);
};
const settled = (x) => !x.error || Boolean(x.counted);
// The runs that a later run has to know of: each that failed, gave a summary or was paid.
const historyOf = (x) => runsOf(x).filter((r) => r.unusable || r.usable || r.usd);
// What a unit cost with its earlier runs.
const paidFor = (x) => x.usd + sum((x.earlier || []).map((r) => r.usd));
function markFailed(x, e) {
  if (!(e instanceof UnitError)) throw e;
  x.error = e.message;
  if (e instanceof NoFormError) x.unusable = true;
  if (x.unusable && failuresOf(x).length >= FAILED_RUNS) x.counted = true;
}

// Keeps what is spent and what the calls in flight could still cost under the cap. A call that does not
// fit waits while another is in flight, because that one may cost less than its worst case.
function makeBudget(maxUsd, before, stop) {
  const state = { spent: before.spent, lost: before.lost, reserved: 0, inFlight: 0 };
  let waiting = [];
  const wake = () => {
    const all = waiting;
    waiting = [];
    for (const go of all) go();
  };
  stop.addEventListener('abort', wake);
  // take() runs in the same step as the check, so 2 calls can never take the same room.
  async function room(price, what, take) {
    for (;;) {
      if (stop.aborted) throw stop.reason;
      const usd = price();
      if (state.spent + state.reserved + usd <= maxUsd) return take(usd);
      if (!state.inFlight) throw new e1.BudgetError(`${what} could cost $${usd.toFixed(2)}, which would pass the cap`);
      await new Promise((go) => waiting.push(go));
    }
  }
  return {
    state,
    // Room for the expected cost of a unit. Nothing is set aside for it.
    admit: (price) => room(price, 'the next unit', () => {}),
    reserve: (usd) => room(() => usd, 'the next call', () => {
      state.reserved += usd;
      state.inFlight += 1;
    }),
    settle(reserved, usd, lost = false) {
      state.inFlight -= 1;
      state.reserved = state.inFlight ? Math.max(0, state.reserved - reserved) : 0;
      state.spent += usd;
      if (lost) state.lost += usd;
      wake();
    },
  };
}

// ---------------------------------------------------------------- calls

const RETRYABLE = (e) => !e.status || e.status === 408 || e.status === 409 || e.status === 429 || e.status >= 500;
// No connection was made, so nothing was sent and nothing is billed. Node puts the code on a cause of the
// SDK's error. SDK 1.23.0 drops the code of a connection that timed out, so that one counts as lost.
const NO_CONNECTION = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'];
const unsent = (e) => Boolean(e) && (NO_CONNECTION.includes(e.code) || unsent(e.cause));
// No answer came back, and the call may be billed all the same.
const LOST = (e) => (e.status ? e.status === 408 || e.status === 504 : !unsent(e));
const say = (e) => `${e.status ? `HTTP ${e.status}: ` : ''}${e.message}`;

// Waits, or returns at once when the run is stopped.
const pause = (ms, signal) => new Promise((resolve) => {
  if (signal && signal.aborted) return resolve();
  const end = () => {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', end);
    resolve();
  };
  const timer = setTimeout(end, ms);
  if (signal) signal.addEventListener('abort', end);
});

function waitOf(e, failures) {
  const header = e.headers && typeof e.headers.get === 'function' ? e.headers.get('retry-after') : (e.headers || {})['retry-after'];
  const asked = 1000 * Number.parseFloat(header);
  return Math.min(LONGEST_WAIT, Math.max(WAITS[failures], Number.isFinite(asked) ? asked : 0));
}

// What to do after a failed call: wait and return, or throw. what names the call, and charged says that
// it was lost and paid for.
async function afterFailure(ctx, e, failures, what, charged = false) {
  if (ctx.stop.aborted) throw ctx.stop.reason;
  // Halts here, so that no other cell starts a call while the error is on its way up.
  const stopRun = (message) => {
    const reason = new StopError(message);
    ctx.halt(reason);
    throw reason;
  };
  if (e.constructor.name === 'CredentialsError') stopRun(say(e));
  // A bad key fails every call, and a request that the API refuses comes back in every cell of its arm.
  if (!RETRYABLE(e)) stopRun(`the API refused ${what} (${say(e)})`);
  // Calls in a row, over all cells, that brought no word from the API. The run stops when 2 rounds of
  // calls were lost and paid for, or when the silence outlasts every try of 1 call.
  if (e.status && !LOST(e)) ctx.silent = { calls: 0, charged: 0 };
  else {
    ctx.silent.calls += 1;
    if (charged) ctx.silent.charged += 1;
  }
  const lastTry = failures >= WAITS.length;
  if (ctx.silent.charged >= 2 * ctx.width || (lastTry && ctx.silent.calls > WAITS.length)) {
    stopRun(`${ctx.silent.calls} calls in a row got no answer from the API (${say(e)})`);
  }
  if (lastTry) throw new UnitError(say(e));
  await ctx.sleep(waitOf(e, failures), ctx.stop);
  if (ctx.stop.aborted) throw ctx.stop.reason;
}

// Token counting is free and has a rate limit of its own.
async function countTokens(ctx, params) {
  for (let failures = 0; ; failures++) {
    if (ctx.stop.aborted) throw ctx.stop.reason;
    try {
      const { input_tokens: n } = await ctx.client.beta.messages.countTokens(countRequest(params), { signal: ctx.stop });
      if (!Number.isFinite(n)) throw new Error('the token count has no number');
      ctx.silent = { calls: 0, charged: 0 };
      return n;
    } catch (e) {
      await afterFailure(ctx, e, failures, 'a token count');
    }
  }
}

// 1 paid call. It reserves its worst case first. Failed tries are repeated with the same request. unit
// names the model, job and arm for the journal. Returns the reply, its usage as stored, and its cost.
async function paidCall(ctx, unit, params, inputBound) {
  const worst = worstUsd(params.model, inputBound, params.max_tokens);
  for (let failures = 0; ; failures++) {
    await ctx.budget.reserve(worst);
    const id = ctx.calls++;
    let msg;
    try {
      // The journal knows of the call before it starts, so a killed run still charges it on resume.
      ctx.journal({ open: { id, usd: worst } });
      const options = { signal: ctx.kill };
      // A summary can take minutes. A stream keeps the connection busy for that time.
      msg = params.compaction ? await ctx.client.beta.messages.stream(params, options).finalMessage() : await ctx.client.beta.messages.create(params, options);
      if (!msg || !msg.usage) throw new Error('the reply holds no usage');
      // A stream that breaks off without an error ends like this. It is a lost call, and no bad summary.
      if (!msg.stop_reason) throw new Error('the reply broke off before its end');
    } catch (e) {
      const lost = LOST(e);
      ctx.budget.settle(worst, lost ? worst : 0, lost);
      ctx.journal({ call: { id, ...unit, usd: lost ? worst : 0, ...(lost ? { lost } : {}), failed: say(e) } });
      await afterFailure(ctx, e, failures, `a call of ${cellKey(unit)}`, lost);
      continue;
    }
    ctx.silent = { calls: 0, charged: 0 };
    const usd = usdOf(params.model, msg.usage);
    ctx.budget.settle(worst, usd);
    const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens, iterations } = msg.usage;
    const usage = { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens, ...(iterations ? { iterations } : {}), stop_reason: msg.stop_reason };
    ctx.journal({ call: { id, ...unit, usd, usage } });
    return { msg, usage, usd };
  }
}

const textOf = (msg) => (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');

// ---------------------------------------------------------------- the short forms

// Asks for the built-in compaction, and once more when no summary came back. The second try gets more
// room when the first one was cut off. making gets the cost.
async function compact(ctx, unit, job, tag, making) {
  let params = compactionRequest(unit.model, job, tag);
  // The count leaves out the prompt that the API adds for the summary.
  const bound = (await countTokens(ctx, params)) * 1.1 + 5000;
  const stops = [];
  for (let tries = 0; tries < 2; tries++) {
    const { msg, usage, usd } = await paidCall(ctx, unit, params, bound);
    making.usage.push(usage);
    making.usd += usd;
    const blocks = msg.stop_reason === 'compaction' ? msg.content.filter((b) => b.type === 'compaction') : [];
    if (blocks.length === 1 && typeof blocks[0].content === 'string' && blocks[0].content.trim()) {
      making.tokens = tokensOf(usage).output;
      making.text = blocks[0].content;
      making.kept = keptOf(job, blocks[0].content);
      return msg.content;
    }
    stops.push(msg.stop_reason);
    if (msg.stop_reason === 'max_tokens') params = compactionRequest(unit.model, job, tag, MAX_COMPACTION_AGAIN);
  }
  throw new NoFormError(`no summary came back in 2 tries (${stops.join(', ')})`);
}

// The size of a text in tokens: a message that holds it, against a message that holds 1 token.
async function sizeOf(ctx, model, text) {
  const ask = (content) => countTokens(ctx, { model, messages: [{ role: 'user', content }] });
  if (!ctx.shell.has(model)) ctx.shell.set(model, await ask('x'));
  return (await ask(text)) - ctx.shell.get(model) + 1;
}

const sentencesOf = (text) => text.match(/[\s\S]+?(?:[.!?](?=\s)\s*|\n\s*|$)/g) || [];
const wordsOf = (text) => text.match(/\S+\s*/g) || [];

// The longest start of a note that fits: whole sentences, or words when 1 sentence is too long, or
// characters when 1 word is.
async function cutToFit(ctx, model, text, limit) {
  for (const pieces of [sentencesOf(text), wordsOf(text), [...text]]) {
    let best = null;
    for (let low = 1, high = pieces.length - 1; low <= high;) {
      const half = Math.floor((low + high) / 2);
      const part = pieces.slice(0, half).join('').trim();
      const tokens = await sizeOf(ctx, model, part);
      if (tokens <= limit) {
        best = { text: part, tokens };
        low = half + 1;
      } else high = half - 1;
    }
    if (best && best.text) return best;
  }
  throw new UnitError('a note could not be cut to its limit');
}

// Without its last sentence, or without its last words when it is 1 sentence.
function withoutEnd(text) {
  const sentences = sentencesOf(text);
  const pieces = sentences.length > 1 ? sentences : wordsOf(text);
  return pieces.slice(0, sentences.length > 1 ? -1 : -Math.ceil(pieces.length / 10)).join('').trim();
}

const blockOf = (job, notes) => `<notes>\n${NOTES_LEAD}\n\n${notes.map((n, i) => `Episode ${n.n}, ${job.episodes[i].topic}:\n${n.text}`).join('\n\n')}\n</notes>`;

// 1 note an episode. The writer of a note sees that episode only.
async function writeNotes(ctx, model, job) {
  const unit = { model, job: job.id, arm: 'note' };
  const tag = tagOf(ctx.runId, model, job.id, 'note');
  const set = { model, job: job.id, notes: [], block: null, tokens: null, kept: null, usd: 0, usage: [], earlier: ctx.earlier.get(setKey(unit)) };
  const call = async (n, step, params, bound) => {
    const { msg, usage, usd } = await paidCall(ctx, unit, params, bound);
    set.usage.push({ n, step, ...usage });
    set.usd += usd;
    return msg.stop_reason === 'end_turn' ? textOf(msg).trim() : '';
  };
  try {
    for (const e of job.episodes) {
      const params = noteRequest(model, e, tag);
      const bound = (await countTokens(ctx, params)) * 1.1 + 1000;
      let tries = 0;
      let text = '';
      while (!text && tries < 2) {
        tries += 1;
        text = await call(e.n, 'write', params, bound);
      }
      if (!text) throw new NoFormError(`episode ${e.n} got no usable note in 2 tries (${set.usage.slice(-2).map((u) => u.stop_reason).join(', ')})`);
      let latest = { text, tokens: await sizeOf(ctx, model, text) };
      let best = latest;
      for (let k = 0; k < SHORTENS && best.tokens > NOTE_EACH; k++) {
        const again = shortenRequest(model, latest.text, latest.tokens, tag);
        tries += 1;
        const shorter = await call(e.n, 'shorten', again, again.system.length + again.messages[0].content.length + 1000);
        if (!shorter) continue;
        latest = { text: shorter, tokens: await sizeOf(ctx, model, shorter) };
        if (latest.tokens < best.tokens) best = latest;
      }
      const cut = best.tokens > NOTE_EACH;
      if (cut) best = await cutToFit(ctx, model, best.text, NOTE_EACH);
      set.notes.push({ n: e.n, text: best.text, tokens: best.tokens, tries, cut });
    }
    // The limit of the plan covers the headings too.
    for (;;) {
      set.block = blockOf(job, set.notes);
      set.tokens = await sizeOf(ctx, model, set.block);
      if (set.tokens <= NOTES_TOTAL) break;
      const largest = set.notes.reduce((a, b) => (b.tokens > a.tokens ? b : a));
      const text = withoutEnd(largest.text);
      if (!text) throw new UnitError(`the notes could not be cut to ${NOTES_TOTAL} tokens`);
      Object.assign(largest, { text, tokens: await sizeOf(ctx, model, text), cut: true });
    }
    set.kept = keptOf(job, set.block);
  } catch (e) {
    markFailed(set, e);
  }
  return set;
}

// The notes of a job and model, written once. The 2 arms with notes share the promise, so they get the
// same bytes.
function notesFor(ctx, model, job) {
  const key = setKey({ model, job: job.id });
  if (!ctx.sets.has(key)) {
    ctx.sets.set(key, writeNotes(ctx, model, job).then((set) => {
      ctx.finished({ notes: set });
      return set;
    }));
  }
  return ctx.sets.get(key);
}

// ---------------------------------------------------------------- the conversation

// The answer of a reply, or the reason why it has none.
function answerOf(msg) {
  if (msg.stop_reason !== 'end_turn') return { problem: `stopped with ${msg.stop_reason}` };
  try {
    const { answer } = JSON.parse(textOf(msg));
    if (answer === null || typeof answer === 'string') return { answer };
    return { problem: 'the reply has no answer field' };
  } catch (e) {
    return { problem: `the reply is not JSON: ${e.message}` };
  }
}

// The result of 1 tool call. opened is the list of the job, and grows by a new episode.
function openEpisode(job, opened, call) {
  const n = call.name === TOOL.name && call.input ? call.input.episode : undefined;
  const result = (content, wrong) => ({ type: 'tool_result', tool_use_id: call.id, content, ...(wrong ? { is_error: true } : {}) });
  const episode = Number.isInteger(n) ? job.episodes.find((e) => e.n === n) : undefined;
  if (!episode) return result(`There is no such episode. The episodes are 1 to ${job.episodes.length}.`, true);
  if (opened.includes(n)) return result(`Episode ${n} is already open earlier in this conversation.`);
  if (opened.length >= OPENINGS) return result(`No episode was opened: ${OPENINGS} of ${OPENINGS} are used. Answer from what you have, or answer null.`, true);
  opened.push(n);
  return result(episode.text);
}

// Asks the 6 questions in 1 conversation. Messages are only ever added. A question without a usable
// reply is taken back whole, with the episodes it opened, and the next one follows.
async function runConversation(ctx, { model, job, arm, short = null, tag, counted }) {
  const unit = { model, job: job.id, arm };
  const forms = buildForms(job);
  const questions = [];
  const opened = [];
  let messages = null; // the conversation up to the last answer, once there is one
  let known = 0; // the most tokens it can take
  let first = counted;
  for (const q of job.questions) {
    const ask = askOf(q);
    const openedBefore = opened.length;
    let now = messages ? [...messages, { role: 'user', content: ask }] : firstMessages(job, arm, short, ask);
    if (!messages && first === undefined) first = await countTokens(ctx, answerRequest(model, arm, tag, now));
    // The first request was counted with question 1. Another question in its place adds its characters.
    let bound = messages ? known + ask.length + 300 : first * 1.1 + 1000 + (q === job.questions[0] ? 0 : ask.length);
    const out = { id: q.id, key: q.key, kind: q.kind, type: q.type, reply: null, outcome: 'none', input: 0, calls: 0, opened: [], usage: [], usd: 0, stop: null };
    if (arm === 'images' && EXACT.includes(q.type)) out.inList = forms.list.includes(q.answer);
    const problems = [];
    while (out.calls < CALLS_PER_QUESTION && problems.length < 2) {
      const { msg, usage, usd } = await paidCall(ctx, unit, answerRequest(model, arm, tag, now), bound);
      out.calls += 1;
      out.usage.push(usage);
      out.usd += usd;
      out.stop = msg.stop_reason;
      out.input = inputOf(usage);
      const uses = arm === 'lookup' && msg.stop_reason === 'tool_use' ? msg.content.filter((b) => b.type === 'tool_use') : [];
      if (uses.length) {
        const results = uses.map((use) => openEpisode(job, opened, use));
        now = [...now, { role: 'assistant', content: msg.content }, { role: 'user', content: results }];
        bound = out.input + tokensOf(usage).output + sum(results.map((r) => r.content.length + 100)) + 300;
        continue;
      }
      const got = answerOf(msg);
      if (got.problem) {
        problems.push(got.problem);
        continue;
      }
      out.reply = got.answer;
      out.outcome = scoreAnswer(job, q, got.answer).outcome;
      messages = [...now, { role: 'assistant', content: msg.content }];
      known = out.input + tokensOf(usage).output;
      break;
    }
    if (out.outcome === 'none') opened.length = openedBefore;
    if (problems.length) out.problems = problems;
    out.opened = opened.slice(openedBefore);
    questions.push(out);
  }
  return { questions, openings: opened };
}

// The 6 questions of a cell whose summary or notes failed in FAILED_RUNS runs. No model saw them.
const notAsked = (job) => job.questions.map((q) => ({ id: q.id, key: q.key, kind: q.kind, type: q.type, reply: null, outcome: 'not asked', input: 0, calls: 0, opened: [], usage: [], usd: 0, stop: null }));

async function runCell(ctx, cell) {
  const { model, arm } = cell;
  const job = ctx.jobs.get(cell.job);
  const tag = tagOf(ctx.runId, model, job.id, arm);
  const out = { model, job: job.id, arm, making: arm === 'compaction' ? { usd: 0, usage: [], tokens: null, kept: null, text: null } : null, questions: [], held: null, largest: null, largestAnswer: null, openings: [], usd: 0, earlier: ctx.earlier.get(cellKey(cell)) };
  let noNotes = false;
  try {
    let short = null;
    if (arm === 'compaction') {
      short = await compact(ctx, { model, job: job.id, arm }, job, tag, out.making);
      // Noted at once, so that a run that stops during the questions still knows that a summary came back.
      out.usable = true;
      ctx.underway({ ...out, usd: out.making.usd, error: 'the run ended before the questions were answered' });
    }
    if (NOTE_ARMS.includes(arm)) {
      const set = await notesFor(ctx, model, job);
      if (set.error) {
        noNotes = Boolean(set.counted);
        throw new UnitError(`the notes failed: ${set.error}`);
      }
      short = set.block;
    }
    Object.assign(out, await runConversation(ctx, { model, job, arm, short, tag, counted: ctx.counts.get(cellKey(cell)) }));
    const inputs = out.questions.flatMap((q) => q.usage.map(inputOf));
    out.held = mean(out.questions.map((q) => q.input));
    out.largestAnswer = Math.max(...inputs);
    out.largest = Math.max(out.largestAnswer, ...(out.making ? out.making.usage.map(inputOf) : []));
  } catch (e) {
    markFailed(out, e);
    if (noNotes) out.counted = true;
    if (out.counted) {
      out.questions = notAsked(job);
      if (out.making) out.largest = Math.max(...out.making.usage.map(inputOf));
    }
  }
  out.usd = (out.making ? out.making.usd : 0) + sum(out.questions.map((q) => q.usd));
  return out;
}

// ---------------------------------------------------------------- the run

// Every cell that is not in done, in 1 seeded order over all models and arms. 1 lookup cell and 1
// compaction cell come first, because their requests are the unusual ones: if the API refuses one, the
// run stops before much is paid.
function planUnits(jobs, done = new Set(), models = MODELS) {
  const rng = mulberry32(ORDER_SEED);
  const cells = jobs.flatMap((j) => models.flatMap((model) => ARMS.map((arm) => ({ model, job: j.id, arm }))));
  for (let i = cells.length - 1; i > 0; i--) {
    const k = Math.floor(rng() * (i + 1));
    [cells[i], cells[k]] = [cells[k], cells[i]];
  }
  for (const arm of ['compaction', 'lookup']) cells.unshift(...cells.splice(cells.findIndex((c) => c.arm === arm), 1));
  return cells.filter((c) => !done.has(cellKey(c)));
}

// Expected dollars of 1 cell. The notes are part of it when nobody has written them yet. counted holds,
// for each model, the counted sizes of the first requests of the full history and of the image archive. A
// cell whose notes have failed makes no call.
function priceOfCell(cell, haveNotes, counted = {}, noNotes = new Set()) {
  if (NOTE_ARMS.includes(cell.arm) && noNotes.has(setKey(cell))) return 0;
  const parts = cost.stage2Parts(cell.model, counted[cell.model]);
  return parts.answers[cell.arm] + (cell.arm === 'compaction' ? parts.compaction : 0) + (NOTE_ARMS.includes(cell.arm) && !haveNotes ? parts.notes : 0);
}
function expectedUsd(cells, sets, counted, noNotes) {
  const have = new Set(sets);
  return sum(cells.map((c) => {
    const usd = priceOfCell(c, have.has(setKey(c)), counted, noNotes);
    if (NOTE_ARMS.includes(c.arm)) have.add(setKey(c));
    return usd;
  }));
}

// Runs xs through f, a few at a time.
async function eachOf(xs, width, f) {
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => {
    while (next < xs.length) await f(xs[next++]);
  }));
}

// Counts the first request of the full history and of the image archive, for all jobs of the stage. The
// image archive runs on a model only when it saves enough there.
async function imageGate(ctx, width) {
  const asks = ctx.models.flatMap((model) => [...ctx.jobs.values()].flatMap((job) => ['full', 'images'].map((arm) => ({ model, job, arm }))));
  await eachOf(asks, width, async ({ model, job, arm }) => {
    const messages = firstMessages(job, arm, null, askOf(job.questions[0]));
    ctx.counts.set(cellKey({ model, job: job.id, arm }), await countTokens(ctx, answerRequest(model, arm, tagOf(ctx.runId, model, job.id, arm), messages)));
  });
  return Object.fromEntries(ctx.models.map((model) => {
    const total = (arm) => sum([...ctx.jobs.keys()].map((job) => ctx.counts.get(cellKey({ model, job, arm }))));
    const [full, images] = [total('full'), total('images')];
    const saving = 1 - images / full;
    return [model, { full, images, saving, runs: saving >= SAVING }];
  }));
}

async function runAll(ctx, todo, width, counted, log) {
  const cells = [];
  let next = 0;
  let stopped = null;
  await Promise.all(Array.from({ length: width }, async () => {
    while (!stopped && next < todo.length) {
      const cell = todo[next++];
      try {
        await ctx.budget.admit(() => priceOfCell(cell, ctx.sets.has(setKey(cell)), counted, ctx.noNotes));
        if (stopped) return; // the run came to its cap while this cell waited
        const out = await runCell(ctx, cell);
        cells.push(out);
        ctx.finished({ cell: out });
        log(`${cellKey(cell)}: ${out.counted ? `failed again, so its questions count as not right: ${out.error}` : out.error ? `failed: ${out.error}` : `${out.questions.filter((q) => q.outcome === 'right').length}/${out.questions.length} right, $${out.usd.toFixed(3)}`}`);
      } catch (e) {
        stopped = stopped || say(e);
        // At the cap, cells that are under way may still finish. After any other failure no call starts.
        if (!(e instanceof e1.BudgetError)) ctx.halt(e);
      }
    }
  }));
  return { cells, stopped };
}

// ---------------------------------------------------------------- the analysis

// The saving of an arm over whole jobs, which are drawn again in the same way each time.
function savedInterval(held, full, seed = RESAMPLE_SEED) {
  const rng = mulberry32(seed);
  const draws = [];
  for (let r = 0; r < RESAMPLES; r++) {
    let a = 0;
    let b = 0;
    for (let i = 0; i < held.length; i++) {
      const k = Math.floor(rng() * held.length);
      a += held[k];
      b += full[k];
    }
    draws.push(1 - a / b);
  }
  draws.sort((x, y) => x - y);
  return { value: 1 - sum(held) / sum(full), low: draws[Math.floor(0.025 * RESAMPLES)], high: draws[Math.ceil(0.975 * RESAMPLES) - 1] };
}

const armsFor = (gate, model) => ARMS.filter((a) => a !== 'images' || !gate || !gate[model] || gate[model].runs);
const rightIn = (cell) => cell.questions.filter((q) => q.outcome === 'right').length;
const share = (qs) => ({ right: qs.filter((q) => q.outcome === 'right').length, of: qs.length });

// The figures of each arm of a complete result. The verdict and the intervals are for the full stage.
// A cell that was counted without answers has 6 questions that are not right, and its cost. It holds no
// tokens, so the tokens held and the saving are taken over the other jobs, against the full history of the
// same jobs. They are null when an arm has no answers at all.
function analyze({ meta, cells, notes, gate }, { verdicts }) {
  const setOf = new Map(notes.map((s) => [setKey(s), s]));
  const ids = [...new Set(cells.map((c) => c.job))].sort();
  const out = {};
  for (const model of meta.models) {
    const by = Object.fromEntries(armsFor(gate, model).map((arm) => [arm, ids.map((job) => {
      const cell = cells.find((c) => c.model === model && c.job === job && c.arm === arm);
      if (!cell || !settled(cell)) throw new Error(`${cellKey({ model, job, arm })} has no answers`);
      return cell;
    })]));
    // The tokens held of an arm and of the full history, over the jobs in which the arm has answers.
    const heldOf = (arm) => {
      const at = by[arm].map((_, i) => i).filter((i) => by[arm][i].held !== null);
      return [arm, 'full'].map((a) => at.map((i) => by[a][i].held));
    };
    const arms = {};
    for (const [arm, mine] of Object.entries(by)) {
      const qs = mine.flatMap((c) => c.questions);
      const sets = NOTE_ARMS.includes(arm) ? mine.map((c) => setOf.get(setKey(c))) : [];
      const n = (outcome) => qs.filter((q) => q.outcome === outcome).length;
      const used = qs.flatMap((q) => q.usage);
      const usd = sum([...mine, ...sets].map(paidFor));
      const [held, full] = heldOf(arm);
      const a = {
        right: n('right'), of: qs.length, held: held.length ? mean(held) : null, saved: held.length ? 1 - sum(held) / sum(full) : null,
        largest: Math.max(...mine.map((c) => c.largest), ...sets.flatMap((s) => s.usage.map(inputOf))),
        largestAnswer: held.length ? Math.max(...mine.map((c) => c.largestAnswer)) : null,
        usd, usdPerRight: n('right') ? usd / n('right') : null, wrong: n('wrong'), blank: n('blank'), none: n('none'), notAsked: n('not asked'),
        cacheRead: used.length ? sum(used.map((u) => tokensOf(u).read)) / sum(used.map(inputOf)) : null,
        keys: Object.fromEntries(KEYS.map((k) => [k, share(qs.filter((q) => q.key === k))])),
        kinds: Object.fromEntries(KINDS.map((k) => [k, share(qs.filter((q) => q.kind === k))])),
        places: [1, 2, 3, 4, 5, 6].map((id) => share(qs.filter((q) => q.id === id))),
      };
      if (verdicts && arm !== 'full') {
        a.diff = read.intervalOf(mine.map((c, i) => rightIn(c) - rightIn(by.full[i])), RESAMPLE_SEED);
        a.savedInterval = held.length ? savedInterval(held, full) : null;
      }
      arms[arm] = a;
    }
    const pick = (k) => Object.fromEntries(Object.entries(arms).map(([arm, a]) => [arm, a[k]]));
    out[model] = {
      arms,
      ...(verdicts ? { lookupMinusNotes: read.intervalOf(by.lookup.map((c, i) => rightIn(c) - rightIn(by.notes[i])), RESAMPLE_SEED) } : {}),
      verdict: verdicts ? stage2Outcome(pick('right'), pick('saved')) : null,
      ...(verdicts ? { close: stage2Close(pick('right'), pick('saved')) } : {}),
    };
  }
  return out;
}

// Is 1 arm good enough on its own? The 3 lines of the rule are asked about it in the place of a simple arm.
// The floor and the ceiling are about a whole model, so they have no part in this.
const goodEnough = (arms, arm) => stage2Verdict({ full: arms.full.right, compaction: arms[arm].right }, { compaction: arms[arm].saved }) !== 'STOP';

// What the full stage would cost at the figures of a smoke run, or null when an arm has no finished
// cell. It also reads a partial result.
function projectFull({ meta, gate, notes, cells }) {
  const done = cells.filter((c) => !c.error);
  const sets = notes.filter((s) => !s.error);
  const models = {};
  const measured = {};
  for (const model of MODELS) {
    const mine = done.filter((c) => c.model === model);
    const written = sets.filter((s) => s.model === model);
    const arms = {};
    for (const arm of armsFor(gate, model)) {
      const of = mine.filter((c) => c.arm === arm);
      if (!of.length) return null;
      arms[arm] = mean(of.map((c) => c.usd));
    }
    if (!written.length) return null;
    const noteUsd = mean(written.map((s) => s.usd));
    models[model] = { arms, notes: noteUsd, total: FULL_JOBS * (sum(Object.values(arms)) + noteUsd) };
    const outputs = (xs) => (xs.length ? mean(xs.map((u) => tokensOf(u).output)) : null);
    const qs = mine.flatMap((c) => c.questions);
    const steps = (step) => written.flatMap((s) => s.usage.filter((u) => u.step === step));
    measured[model] = {
      answerOutput: outputs(qs.filter((q) => q.outcome !== 'none').map((q) => q.usage.at(-1))),
      compactionTokens: mean(mine.filter((c) => c.arm === 'compaction').map((c) => c.making.tokens)),
      noteTokens: mean(written.map((s) => s.tokens)),
      noteOutput: outputs(steps('write')),
      shortenOutput: outputs(steps('shorten')),
      shortens: steps('shorten').length / sum(written.map((s) => s.notes.length)),
      lookups: mean(mine.filter((c) => c.arm === 'lookup').map((c) => c.openings.length)),
      lookupOutput: outputs(qs.flatMap((q) => q.usage).filter((u) => u.stop_reason === 'tool_use')),
    };
  }
  const known = { ...cost.ASSUMED, ...cost.JOBS };
  return {
    models, measured,
    assumed: Object.fromEntries(Object.keys(measured[MODELS[0]]).map((k) => [k, known[k]])),
    total: sum(Object.values(models).map((m) => m.total)),
    // 10 times the jobs, at 6 cells at a time where the smoke run has 3.
    minutes: (meta.minutes * 10 * STAGES.smoke.concurrency) / STAGES.full.concurrency,
  };
}

// ---------------------------------------------------------------- the report

const num = (x) => Math.round(x).toLocaleString('en-US');
const pct = (x) => `${(100 * x).toFixed(0)}%`;
const usd = (x, places = 2) => `$${x.toFixed(places)}`;
const between = (i, f) => `${f(i.value)} (${f(i.low)} to ${f(i.high)})`;
const table = (heads, rows) => [`| ${heads.join(' | ')} |`, `| --- |${' ---: |'.repeat(heads.length - 1)}`, ...rows.map((r) => `| ${r.join(' | ')} |`), ''];
// The rule of PLAN.md section 5. A test compares it with the plan.
const RULE = [
  '**CONTINUE:** notes and lookup, or the image archive, is good enough. If compaction or plain notes is good enough too, it also has at least 6 more right answers than the better of those. Build it as a small open tool, and test it on real agent work next.',
  '**USE WHAT EXISTS:** compaction or plain notes is good enough. Publish that and build nothing.',
  '**STOP:** nothing is good enough. Publish the result.',
];
const GOOD = 'An arm is **good enough** when it has at most 4 fewer right answers than the full history and at least 40% fewer tokens held.';
// What comes before the 3 lines, in the order of stage2Outcome.
const BEFORE = [
  `**NO VERDICT:** the full history has fewer than ${FLOOR} of ${ANSWERS} right. The rule compares each arm with it, so it would say little.`,
  `**TOO EASY:** every arm that ran has at least ${CEILING} of ${ANSWERS} right, so this set does not separate them. Publish the result and build nothing from it.`,
];
const CLOSENESS = `An outcome is close when some change of at most ${CLOSE} answers, in total over the arms of that model, gives another outcome. The tokens held are not varied. This looks at the outcome only, and not at which arm brings it.`;
const REPEAT = 'Act on a close result only if the first run and its repeat give the same verdict. Otherwise the result is unclear, and no third run is asked for. This rule is a choice that this project made while it built the test, before any run.';
const ASKED =
  '`most` asks which problem held up the most episodes, and `open` which 2 pieces of work are still on hold. `code` and `number` ask for 1 exact value. ' +
  '`rule` needs a rule that the lead set early, and `pair` needs 2 episodes together: 1 names the unit that took over, and the other says who depends on it. The kind gist is `most` and `open`, and the kind exact is `code` and `number`.';
const LIMITS = [
  `**Size.** Compaction may use up to ${num(MAX_COMPACTION)} tokens, or ${num(MAX_COMPACTION_AGAIN)} on a second try after a summary that was cut off, and the notes ${num(NOTES_TOTAL)}. A long summary may be able to copy every code and number of a job. That is a fair result for a user. It is an unequal test of the 2 methods.`,
  '**A third of the score is exact values.** 40 of the 120 answers need 1 of the 360 codes and numbers of a job, and nothing tells the writer of a note which. By an offline estimate, notes that keep the gist in nearly the words of the job get about 98 to 109 of 120 right, and notes with the same facts in a shorter form about 100 to 113. A real writer can do better or worse. Next to a full history with 120, 116 are needed. So plain notes are probably good enough only when the full history misses some answers too. Much of the gap between lookup and notes shows that opening the text works, and compaction is the simple arm that decides most often.',
  '**A tie at the top.** A new method has to have 6 more right answers than a simple one that is good enough. When compaction has 115 or more of 120, no arm can.',
  '**Easy questions.** The gist, rule and pair questions, 4 of the 6, may be near the top in every arm that keeps a short record of each episode. The tables by question show which questions separate the arms.',
  '**2 chances.** Lookup and the image archive can each bring a CONTINUE. In a simulation with compaction and full history both at 95%, it comes up 13% of the time with both and 9% with lookup alone.',
  '**The harness knows the episodes.** The notes get the borders and topics of the episodes, and the questions name the topic. A real agent has to work out both. This helps the notes, and most of all lookup.',
  '**Different instructions.** Compaction uses the default prompt of the API. The notes use a prompt of this test, which names no kind of question.',
  '**1 episode at a time.** The writer of a note does not see later episodes, so a note cannot say that later news changed it.',
  '**Cold cache.** Each cell starts with an empty cache. Compaction pays the full input price for the history here, where a live agent would have most of it cached.',
  '**Thinking** stays in the conversation and counts in the tokens held, by the same rule in every arm. It adds more to an arm that thinks more.',
  '**The image list drops the end.** Its budget holds most of the codes and numbers. The ones left out come from the last episode.',
  '**Made-up jobs.** A script wrote the turns of the agent too, and about 90% of the text is plain filler. Real histories are messier, and these may be easier to shorten.',
  '**Guessing.** A blind guess is right 1 time in 6 on the `most` question, 1 time in 7 on `rule` and 1 time in 5 on `pair`.',
  '**1 trial per cell.** The intervals show how far a figure could move with other jobs of the same kind. They do not separate that from chance within a job.',
  `**Refusals.** A refused answer counts as not right. A summary or a note that is refused, cut off or malformed in both tries leaves the run without a verdict until a resume. When it fails in ${FAILED_RUNS} runs, its questions count as not right. An outage of the API never counts as a wrong answer.`,
];

const orNone = (x, f) => (x === null ? 'none' : f(x));

function renderModel(L, model, { arms, lookupMinusNotes }, { notes, cells }, verdicts) {
  const each = (f) => Object.entries(arms).map(([arm, a]) => [LABELS[arm], ...f(a, arm)]);
  const part = (p) => `${p.right} of ${p.of}`;
  L.push(`## ${model}`, '');
  L.push(...table(
    ['Arm', 'Right', ...(verdicts ? ['Difference from full history (95% interval)'] : []), 'Tokens held', `Fewer than full history${verdicts ? ' (95% interval)' : ''}`, 'Largest input of any call', 'Largest input of an answer', 'Cost', 'Cost per right answer', 'Wrong', 'Blank', 'No usable reply', 'Not asked'],
    each((a, arm) => [part(a), ...(verdicts ? [arm === 'full' ? '' : between(a.diff, String)] : []), orNone(a.held, num), arm === 'full' ? '' : verdicts ? orNone(a.savedInterval, (i) => between(i, pct)) : orNone(a.saved, pct), num(a.largest), orNone(a.largestAnswer, num), usd(a.usd), a.usdPerRight === null ? 'none' : usd(a.usdPerRight, 3), a.wrong, a.blank, a.none, a.notAsked]),
  ));
  L.push('Right answers by question, and by kind of question:', '', ...table(['Arm', ...KEYS.map((k) => `\`${k}\``), ...KINDS.map((k) => `All ${k} questions`)], each((a) => [...KEYS.map((k) => part(a.keys[k])), ...KINDS.map((k) => part(a.kinds[k]))])));
  L.push(ASKED, '');
  L.push('Right answers by place in the conversation:', '', ...table(['Arm', 1, 2, 3, 4, 5, 6], each((a) => a.places.map(part))));
  if (Object.values(arms).some((a) => a.notAsked)) {
    L.push('An arm with questions that were not asked has no tokens held in those jobs. Its tokens held, and how many fewer they are, are taken over the jobs that have answers, against the full history of the same jobs. Its cost holds what every run paid for its summaries and notes.', '');
  }
  const mine = cells.filter((c) => c.model === model && !c.error);
  const made = mine.filter((c) => c.arm === 'compaction').map((c) => c.making);
  const sets = notes.filter((s) => s.model === model && !s.error);
  const range = (xs) => (!xs.length ? 'none' : `${num(mean(xs))} (${num(Math.min(...xs))} to ${num(Math.max(...xs))})`);
  L.push('The short forms, as the mean of a job with the lowest and highest:', '', ...table(['Short form', 'Tokens', 'Codes and numbers of the job that it holds, of 360'], [
    ['Summary of the compaction', range(made.map((m) => m.tokens)), range(made.map((m) => m.kept))],
    ['Notes', range(sets.map((s) => s.tokens)), range(sets.map((s) => s.kept))],
  ]));
  const all = sets.flatMap((s) => s.notes);
  const opened = mine.filter((c) => c.arm === 'lookup').map((c) => c.openings.length);
  L.push(`- The tokens of a summary are the output of the call that wrote it, with any thinking. Code cut ${all.filter((n) => n.cut).length} of ${all.length} notes to the limit.`);
  if (opened.length) L.push(`- Lookup opened ${mean(opened).toFixed(1)} episodes a job, from ${Math.min(...opened)} to ${Math.max(...opened)}.${lookupMinusNotes ? ` It has ${between(lookupMinusNotes, String)} more right answers than the same notes without it.` : ''}`);
  if (arms.images) {
    const asked = mine.filter((c) => c.arm === 'images').flatMap((c) => c.questions).filter((q) => q.inList !== undefined);
    const missing = asked.filter((q) => !q.inList);
    L.push(`- The image list lacked the value of ${missing.length} of the ${asked.length} questions that ask for a code or a number. ${share(missing).right} of those ${missing.length} answers were right.`);
  }
  L.push('');
}

// An unsettled error, with the failures of earlier runs that still count.
function errorOf(x) {
  const before = failuresOf(x).slice(0, x.unusable ? -1 : undefined);
  return `${x.error}${before.length ? `. Failed in an earlier run: ${before.map((r) => r.error).join('. ')}` : ''}`;
}

// The summaries and the notes that failed in FAILED_RUNS runs, and the ones that a later run repaired.
function renderFailures(L, { notes, cells }) {
  const units = [...cells.filter((c) => c.making).map((c) => [`${cellKey(c)}, the summary`, c, 'Its 6 questions']), ...notes.map((s) => [`${setKey(s)}, the notes`, s, 'The 6 questions of notes and the 6 of notes and lookup'])];
  const counted = units.filter(([, x]) => x.counted);
  const repaired = units.filter(([, x]) => !x.error && x.earlier);
  if (counted.length) {
    L.push('## Counted as not right', '', `These gave no usable summary or notes in ${FAILED_RUNS} runs, so their questions were never asked and count as not right. An outage of the API does not count as such a failure.`, '');
    L.push(...counted.map(([name, x, what]) => `- ${name}: ${failuresOf(x).map((f) => f.error).join('. Again: ')}. ${what} count as not right. Paid: ${usd(paidFor(x), 3)}.`), '');
  }
  if (repaired.length) L.push('These ended in an error in an earlier run and came back in a later one. Their cost holds what every run paid for the summary or the notes:', '', ...repaired.map(([name, x]) => `- ${name}: ${x.earlier.map((r) => r.error).join('. ')}.`), '');
}

function render({ meta, gate, notes, cells, analysis }) {
  const verdicts = meta.stage === 'full';
  const { models } = meta;
  const L = [`# Long jobs from a short record, ${meta.stage} stage, ${meta.date}`, ''];
  L.push(`${meta.runBy}. ${meta.jobs} made-up jobs with ${meta.questions} questions each, ${ARMS.length} arms, effort ${meta.effort}, ${meta.models.join(' and ')}. Spent: ${usd(meta.spent)} of the ${usd(meta.maxUsd)} cap, in ${num(meta.minutes)} minutes.${meta.lost ? ` ${usd(meta.lost)} of it is for calls that broke off. They are charged at the most they could cost.` : ''}`, '');
  L.push('The rule is in section 5 of [evals/context/PLAN.md](https://github.com/qdev-chris/laconic-prompt-study/blob/main/evals/context/PLAN.md).', '');
  const absent = MODELS.filter((m) => !models.includes(m));
  if (absent.length) L.push(`**Only ${models.join(' and ')} ran.** The run was started with \`--model\`, so this result says nothing about ${absent.join(' and ')}.`, '');
  if (meta.reanalyzedFrom) L.push(`This report was rebuilt from the stored answers in \`${meta.reanalyzedFrom}\`. No model was called for it.`, '');
  if (meta.rulesChanged) L.push('The file of the rule has changed since the run. This report uses the file as it is now.', '');
  if (meta.partialReason) {
    L.push(`**This result is partial, so it gives no verdict.** ${meta.partialReason}`, '');
    L.push('Finished cells of each arm:', '', ...table(['Model', ...ARMS.map((a) => LABELS[a])], models.map((m) => [m, ...ARMS.map((arm) => cells.filter((c) => c.model === m && c.arm === arm && settled(c)).length)])));
    const failed = [...notes.filter((s) => !settled(s)).map((s) => `${setKey(s)}, the notes: ${errorOf(s)}`), ...cells.filter((c) => !settled(c)).map((c) => `${cellKey(c)}: ${errorOf(c)}`)];
    if (failed.length) L.push('Failed:', '', ...failed.map((f) => `- ${f}`), '');
    if ([...notes, ...cells].some((x) => !settled(x) && failuresOf(x).length)) L.push('A resume tries these again. When a summary or a set of notes has already failed without an outage and fails that way again, its questions count as not right.', '');
  } else if (!verdicts) L.push('This is a trial on practice jobs. It checks the harness and measures cost, and it gives no verdict.', '');
  renderFailures(L, { notes, cells });
  if (analysis && verdicts) {
    L.push('## Verdict', '', ...table(['Model', 'Verdict', 'Good enough'], models.map((m) => {
      const { arms, verdict } = analysis[m];
      return [m, `**${verdict}**`, Object.keys(arms).filter((a) => a !== 'full' && goodEnough(arms, a)).map((a) => LABELS[a]).join(', ') || 'none'];
    })));
    L.push(`${GOOD} The first line that fits decides:`, '', ...[...BEFORE, ...RULE].map((r, i) => `${i + 1}. ${r}`), '');
    for (const m of models) {
      const { arms, verdict, close } = analysis[m];
      if (verdict === 'NO VERDICT') L.push(`${m}: The full history has only ${arms.full.right} of ${arms.full.of} right.`, '');
      if (!close) continue;
      const again = `un this model a second time before acting on it, as a fresh run with \`--stage full --model ${m}\`. The budget for that is asked for separately, and nothing repeats on its own.`;
      // A run of 1 model can be the repeat itself, and the file does not say which it is.
      L.push(`**Close result.** ${m}: ${verdict} hangs on ${close.changes} answer${close.changes > 1 ? 's' : ''}. A change of that size can give ${close.outcomes.join(' or ')}. ${absent.length ? `If this is the repeat of an earlier run, compare the 2 verdicts and run nothing more. If it is the first run, r${again}` : `R${again}`}`, '');
    }
    L.push(CLOSENESS, '');
    if (absent.length || models.some((m) => analysis[m].close)) L.push(REPEAT, '');
  }
  if (analysis) for (const m of models) renderModel(L, m, analysis[m], { notes, cells }, verdicts);
  if (gate) {
    L.push('## Image gate and cache', '', `The image archive runs on a model when its first requests are at least ${pct(SAVING)} smaller than those of the full history, by the token-counting endpoint.`, '');
    L.push(...table(['Model', 'Full history', 'Image archive', 'Fewer', 'Runs'], models.map((m) => [m, num(gate[m].full), num(gate[m].images), pct(gate[m].saving), gate[m].runs ? 'yes' : 'no'])));
  }
  if (analysis) {
    L.push('Share of the answer input that was read from the cache:', '', ...table(['Model', ...ARMS.map((a) => LABELS[a])], models.map((m) => [m, ...ARMS.map((a) => (analysis[m].arms[a] ? orNone(analysis[m].arms[a].cacheRead, pct) : 'did not run'))])));
    L.push('Tokens held are the mean input of the 6 calls that gave the final answers, cached tokens included. Each arm with notes carries the full cost of the notes, which was paid once.', '');
  }
  const next = verdicts ? null : projectFull({ meta, gate, notes, cells });
  if (next) {
    L.push('## The full stage at these figures', '', ...table(['Model', ...ARMS.map((a) => `${LABELS[a]}, a job`), 'The notes, a job', `${FULL_JOBS} jobs`], MODELS.map((m) => {
      const p = next.models[m];
      return [m, ...ARMS.map((a) => (p.arms[a] === undefined ? '' : usd(p.arms[a], 3))), usd(p.notes, 3), usd(p.total)];
    })));
    L.push(`Together about ${usd(next.total)}, and roughly ${num(next.minutes)} minutes. The workflow stops a run at 330 minutes.`, '');
    if (next.total > STAGES.full.cap) L.push(`This is above the cap of $${STAGES.full.cap}, so the full stage would be refused.`, '');
    const show = (x) => (x === null ? '' : x < 20 ? x.toFixed(1) : num(x));
    L.push('Measured means next to the guesses of evals/context/cost.js:', '', ...table(['Figure', 'cost.js', ...MODELS], Object.keys(next.assumed).map((k) => [`\`${k}\``, show(next.assumed[k]), ...MODELS.map((m) => show(next.measured[m][k]))])));
  }
  if (analysis) L.push('## Limits', '', ...LIMITS.map((l) => `- ${l}`), '');
  return `${L.join('\n').trimEnd()}\n`;
}

// ---------------------------------------------------------------- the command

// The checksums that have to match for a resume: the jobs, the plan, the rule, and all that is sent.
function checksumsOf(jobs, files = FILES) {
  const h = crypto.createHash('sha256');
  h.update(JSON.stringify([SYSTEM, ASK, NOTE_ASK, SHORTEN_ASK, NOTES_LEAD, IMAGES_LEAD, TOOL, SCHEMA]));
  h.update(JSON.stringify({ MODELS, EFFORT, BETA, MAX_ANSWER, MAX_COMPACTION, MAX_COMPACTION_AGAIN, FAILED_RUNS, MAX_NOTE, NOTES_TOTAL, NOTE_EACH, NOTE_ASKED, SHORTENS, OPENINGS, CALLS_PER_QUESTION, SAVING }));
  for (const job of jobs) {
    const forms = buildForms(job);
    // The rows of a page fix its pixels for a given font. The PNG bytes can differ between Node versions.
    h.update(job.id).update(forms.lead);
    for (const p of forms.pages) h.update(`${p.width}x${p.height}`).update(JSON.stringify(p.rows));
    h.update(forms.listText);
  }
  return { materials: jobsFile().digestOf(jobs), plan: sha256(fs.readFileSync(files.plan)), rules: sha256(fs.readFileSync(files.rules)), prompts: h.digest('hex') };
}

const jobsFile = () => require('./context/jobs.js');

function reviewProblem(file, digest) {
  if (!fs.existsSync(file)) return 'evals/context/jobs-review.json does not exist: a person has to read the sample first';
  let r;
  try {
    r = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return `evals/context/jobs-review.json cannot be read: ${e.message}`;
  }
  if (!r || r.approved !== true) return 'evals/context/jobs-review.json does not say that the sample was approved';
  return r.digest === digest ? null : `evals/context/jobs-review.json was made for other jobs (${digest} is the current checksum)`;
}

const usage = () => 'usage: node tools/eval-jobs.js --stage smoke|full --max-usd <n> [--model <name>] [--dry-run] [--resume <file>] [--out <dir>]\n       node tools/eval-jobs.js --digest\n       node tools/eval-jobs.js --reanalyze <result.json> [--out <dir>]\nThe cap is at most $8 for smoke and $80 for full. A dry run needs no --max-usd. --model runs 1 of the 2 models in the full stage, to repeat a close result. See evals/context/PLAN.md.';

function parseArgs(argv) {
  const o = { stage: null, model: null, maxUsd: null, dryRun: false, resume: null, reanalyze: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') o.dryRun = true;
    else if (a === '--digest') o.digest = true;
    else if (a === '-h' || a === '--help') o.help = true;
    else if (['--stage', '--model', '--max-usd', '--resume', '--out', '--reanalyze'].includes(a)) {
      const v = argv[++i];
      if (!v) throw new e1.EvalError(`${a} needs a value`);
      if (a === '--max-usd') o.maxUsd = Number(v);
      else o[a.slice(2)] = v;
    } else throw new e1.EvalError(`unknown argument ${a}`);
  }
  if (o.help || o.digest) return o;
  if (o.reanalyze) {
    if (o.stage || o.model || o.resume || o.dryRun || o.maxUsd !== null) throw new e1.EvalError('--reanalyze goes with --out only: it makes no call and reads the stage from the file');
    return o;
  }
  o.out = o.out || path.join(ROOT, 'evals', 'results');
  if (!Object.hasOwn(STAGES, o.stage || '')) throw new e1.EvalError('--stage must be smoke or full');
  if (o.model && o.stage !== 'full') throw new e1.EvalError('--model goes with the full stage only: the smoke stage has to try both models');
  if (o.model && !MODELS.includes(o.model)) throw new e1.EvalError(`--model must be ${MODELS.join(' or ')}`);
  o.models = o.model ? [o.model] : MODELS;
  const { cap } = STAGES[o.stage];
  if (o.maxUsd === null) {
    if (!o.dryRun) throw new e1.EvalError('a paid run needs --max-usd');
    o.maxUsd = cap;
  }
  if (!(o.maxUsd > 0 && o.maxUsd <= cap)) throw new e1.EvalError(`--max-usd must be above 0 and at most ${cap} for the ${o.stage} stage`);
  return o;
}

// A result, or the journal of a run that did not get to write one.
function readPrevious(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (!file.endsWith('.jsonl')) {
    const r = JSON.parse(text);
    if (!r.meta || !r.meta.checksums || !Array.isArray(r.meta.models) || !Array.isArray(r.cells) || !Array.isArray(r.notes)) throw new e1.EvalError(`${file} is not a result of this test`);
    return r;
  }
  const lines = text.split('\n').filter(Boolean).flatMap((line, i, all) => {
    try {
      return [JSON.parse(line)];
    } catch (e) {
      // A run that was killed can leave half a line at the end.
      if (i === all.length - 1) return [];
      throw e;
    }
  });
  const meta = lines[0] && lines[0].meta;
  if (!meta || !meta.checksums || !Array.isArray(meta.models)) throw new e1.EvalError(`${file} is not a journal of this test`);
  const calls = lines.filter((l) => l.call).map((l) => l.call);
  const ended = new Set(calls.map((c) => c.id));
  // A call that started and never ended may be billed, so it counts at its worst case.
  const cutOff = sum(lines.filter((l) => l.open && !ended.has(l.open.id)).map((l) => l.open.usd));
  const units = (kind) => [...new Map(lines.filter((l) => l.unit && l.unit[kind]).map((l) => [(kind === 'cell' ? cellKey : setKey)(l.unit[kind]), l.unit[kind]])).values()];
  return {
    meta: { ...meta, spent: meta.spent + sum(calls.map((c) => c.usd)) + cutOff, lost: meta.lost + sum(calls.filter((c) => c.lost).map((c) => c.usd)) + cutOff },
    cells: units('cell'), notes: units('notes'),
  };
}

// Rebuilds the analysis and the report of a stored result. It reads the stored outcomes and does not
// score again, and it never makes a client.
function reanalyze(o, files, load, print) {
  const stored = readPrevious(o.reanalyze);
  const { stage } = stored.meta;
  if (o.reanalyze.endsWith('.jsonl') || !Object.hasOwn(STAGES, stage || '')) throw new e1.EvalError(`${o.reanalyze} is not a result of this test`);
  const jobs = load(STAGES[stage].jobs);
  if (stored.meta.checksums.materials !== jobsFile().digestOf(jobs)) throw new e1.EvalError(`${o.reanalyze} was run with other jobs than this version holds`);
  const done = new Set(stored.cells.filter(settled).map(cellKey));
  const missing = planUnits(jobs, done, stored.meta.models).filter((c) => armsFor(stored.gate, c.model).includes(c.arm)).length;
  const partialReason = stored.meta.partialReason || (missing ? `${missing} cell(s) have no stored answers.` : undefined);
  const { analysisError: _, ...before } = stored.meta;
  const rulesChanged = stored.meta.checksums.rules !== sha256(fs.readFileSync(files.rules)) || undefined;
  const result = { ...stored, meta: { ...before, partialReason, rulesChanged, reanalyzedFrom: path.basename(o.reanalyze) }, analysis: null };
  if (!partialReason) result.analysis = analyze(stored, { verdicts: stage === 'full' });
  const report = render(result);
  if (o.out) {
    const written = e1.writeResults(o.out, `${path.basename(o.reanalyze, '.json')}-reanalyzed`, report, `${JSON.stringify(result, null, 2)}\n`);
    print(`Wrote ${path.join(o.out, written)}.md and .json\n`);
  }
  print(report);
  return partialReason ? 1 : 0;
}

// A file for the lines of this run, which no other run has.
function openJournal(dir, stage) {
  fs.mkdirSync(dir, { recursive: true });
  for (let n = 1; ; n++) {
    const file = path.join(dir, `jobs-${stage}-${process.pid}${n > 1 ? `-${n}` : ''}.jsonl`);
    try {
      fs.writeFileSync(file, '', { flag: 'wx' });
      return file;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}

async function main(argv = process.argv.slice(2), env = {}) {
  const print = env.print || console.log;
  const printErr = env.printErr || console.error;
  const files = { ...FILES, ...(env.files || {}) };
  const load = env.jobs || ((which) => jobsFile().makeJobs(which));
  const now = env.now || (() => new Date());
  let o;
  let jobs;
  let checksums;
  let previous = null;
  try {
    o = parseArgs(argv);
    if (o.help) {
      print(usage());
      return 0;
    }
    if (o.digest) {
      print(jobsFile().digestOf(load('full')));
      return 0;
    }
    if (o.reanalyze) return reanalyze(o, files, load, print);
    jobs = load(STAGES[o.stage].jobs);
    checksums = checksumsOf(jobs, files);
    if (o.resume) {
      previous = readPrevious(o.resume);
      if (previous.meta.stage !== o.stage || Object.keys(checksums).some((k) => previous.meta.checksums[k] !== checksums[k])) throw new e1.EvalError(`${o.resume} was run with another stage, plan, rule, set of jobs or prompts, so it cannot be resumed`);
      if (previous.meta.models.join() !== o.models.join()) throw new e1.EvalError(`${o.resume} was run with ${previous.meta.models.join(' and ')}, and a resume has to run the same models`);
    }
  } catch (e) {
    printErr(`${e.message}\n${usage()}`);
    return 2;
  }
  const before = { spent: 0, lost: 0, minutes: 0, runIds: [], ...(previous ? previous.meta : {}) };
  const keptCells = (previous ? previous.cells : []).filter(settled);
  const keptSets = (previous ? previous.notes : []).filter(settled);
  // Summaries and notes that are tried again. They stay in the journal and in the result until their new try
  // ends, so that a run that stops before it forgets no failure and no cost.
  const again = (xs) => xs.filter((x) => !settled(x) && historyOf(x).length);
  const failedCells = again((previous ? previous.cells : []).filter((c) => c.making));
  const failedSets = again(previous ? previous.notes : []);
  const noNotes = new Set(keptSets.filter((s) => s.counted).map(setKey));
  const haveSets = keptSets.map(setKey);
  let todo = planUnits(jobs, new Set(keptCells.map(cellKey)), o.models);
  const { concurrency } = STAGES[o.stage];
  // Refuses a run that would stop part way.
  const tooDear = (expected) => {
    if (before.spent + expected <= o.maxUsd) return false;
    printErr(`Refused: ${before.spent ? `$${before.spent.toFixed(2)} is spent and ` : ''}$${expected.toFixed(2)} more is expected, which is above the cap of $${o.maxUsd.toFixed(2)}, so the run would stop part way.`);
    return true;
  };
  const expected = expectedUsd(todo, haveSets, undefined, noNotes);
  print(`Long jobs, ${o.stage} stage: ${jobs.length} jobs, ${ARMS.length} arms, ${o.models.length} model${o.models.length > 1 ? 's' : ''} (${o.models.join(' and ')}), ${todo.length} cells to run.`);
  print(`Expected about $${expected.toFixed(2)} by evals/context/cost.js.${before.spent ? ` $${before.spent.toFixed(2)} is already spent.` : ''} The cap is $${o.maxUsd.toFixed(2)}, and the run stops before it.`);
  if (o.stage === 'full') {
    const problem = reviewProblem(files.review, checksums.materials);
    if (problem && !o.dryRun) {
      printErr(`Refused: ${problem}.`);
      return 3;
    }
    if (problem) print(`A paid run would be refused now: ${problem}.`);
  }
  if (tooDear(expected)) return 3;
  if (o.dryRun) return 0;

  let client;
  try {
    // The SDK must not try again on its own: a second call that nobody sees could pass the cap.
    client = env.client || new (require('@anthropic-ai/sdk'))({ maxRetries: 0 });
  } catch (e) {
    printErr(`No client could be made, so nothing was run: ${e.message}`);
    return 2;
  }
  const started = now().getTime();
  // stop ends every wait and lets no call start. kill breaks off the calls in flight.
  const stop = new AbortController();
  const kill = new AbortController();
  const halt = (reason) => stop.abort(reason);
  let grace = null;
  let signalled = 0;
  const onSignal = () => {
    if (!grace) {
      signalled = Date.now();
      grace = setTimeout(() => kill.abort(), env.grace === undefined ? GRACE : env.grace);
      halt(new StopError('the run was cancelled'));
    } else if (Date.now() - signalled > 2000) {
      // A later signal asks for a quick end. timeout(1) can send 1 signal twice at the same moment.
      kill.abort();
    }
  };
  const runId = env.runId || crypto.randomBytes(8).toString('hex');
  const ctx = {
    client, runId, halt, stop: stop.signal, kill: kill.signal, sleep: env.sleep || pause, budget: makeBudget(o.maxUsd, before, stop.signal),
    jobs: new Map(jobs.map((j) => [j.id, j])), counts: new Map(), shell: new Map(), sets: new Map(keptSets.map((s) => [setKey(s), Promise.resolve(s)])),
    calls: 0, width: concurrency, silent: { calls: 0, charged: 0 }, models: o.models, noNotes, journal: () => {}, finished: () => {}, underway: () => {},
    earlier: new Map([...failedCells.map((c) => [cellKey(c), historyOf(c)]), ...failedSets.map((s) => [setKey(s), historyOf(s)])]),
    notes: new Map([...failedSets, ...keptSets].map((s) => [setKey(s), s])),
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  let gate;
  let run;
  let journal;
  const underway = []; // cells whose summary came back and whose questions had not ended
  try {
    try {
      gate = await imageGate(ctx, concurrency);
    } catch (e) {
      printErr(`Token counting failed, so nothing was run: ${e.message}`);
      return 2;
    }
    for (const m of o.models) print(`Image gate, ${m}: ${num(gate[m].full)} tokens as text, ${num(gate[m].images)} as images, ${pct(gate[m].saving)} fewer. ${gate[m].runs ? 'The image archive runs.' : `This is under ${pct(SAVING)}, so the image archive is left out.`}`);
    const runs = (c) => armsFor(gate, c.model).includes(c.arm);
    todo = todo.filter(runs);
    const counted = Object.fromEntries(o.models.map((m) => [m, { full: gate[m].full / jobs.length, images: gate[m].images / jobs.length }]));
    const nowExpected = expectedUsd(todo, haveSets, counted, noNotes);
    print(`With these counts, expected about $${nowExpected.toFixed(2)}.`);
    if (tooDear(nowExpected)) return 3;
    // Every call and every finished unit is written at once, so a crash loses no paid answer and no
    // figure of what was spent. The file goes when the result is written.
    journal = openJournal(o.out, o.stage);
    ctx.journal = (line) => fs.appendFileSync(journal, `${JSON.stringify(line)}\n`);
    ctx.finished = (unit) => {
      if (unit.notes) {
        ctx.notes.set(setKey(unit.notes), unit.notes);
        if (unit.notes.error) noNotes.add(setKey(unit.notes));
      }
      ctx.journal({ unit });
    };
    ctx.underway = (cell) => {
      underway.push(cell);
      ctx.journal({ unit: { cell } });
    };
    ctx.journal({ meta: { stage: o.stage, models: o.models, checksums, spent: before.spent, lost: before.lost, minutes: before.minutes, runIds: [...before.runIds, runId] } });
    for (const s of [...failedSets, ...keptSets]) ctx.journal({ unit: { notes: s } });
    for (const c of [...failedCells, ...keptCells]) ctx.journal({ unit: { cell: c } });
    run = await runAll(ctx, todo, concurrency, counted, print);
  } finally {
    clearTimeout(grace);
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }
  const byKey = new Map([...failedCells, ...keptCells, ...underway, ...run.cells].map((c) => [cellKey(c), c]));
  const cells = planUnits(jobs, undefined, o.models).filter((c) => armsFor(gate, c.model).includes(c.arm)).map((c) => byKey.get(cellKey(c))).filter(Boolean);
  const notes = jobs.flatMap((j) => o.models.map((m) => ctx.notes.get(setKey({ model: m, job: j.id })))).filter(Boolean);
  const errors = cells.filter((c) => !settled(c)).length;
  const badSets = notes.filter((s) => !settled(s)).length;
  const partialReason = [run.stopped && `The run stopped early: ${run.stopped}.`, badSets && `${badSets} set(s) of notes failed.`, errors && `${errors} cell(s) failed.`].filter(Boolean).join(' ') || undefined;
  const end = now();
  const at = end.toISOString();
  const meta = {
    date: at.slice(0, 10), stage: o.stage, models: o.models, jobs: jobs.length, questions: 6, effort: EFFORT, maxTokens: { answer: MAX_ANSWER, compaction: MAX_COMPACTION, compactionAgain: MAX_COMPACTION_AGAIN, note: MAX_NOTE },
    betas: [BETA], runIds: [...before.runIds, runId], maxUsd: o.maxUsd, spent: ctx.budget.state.spent, lost: ctx.budget.state.lost, minutes: before.minutes + (end.getTime() - started) / 60000,
    checksums, partialReason, resumedFrom: o.resume ? path.basename(o.resume) : undefined,
    runBy: process.env.GITHUB_ACTIONS ? `GitHub Actions run ${process.env.GITHUB_RUN_ID} at commit ${String(process.env.GITHUB_SHA).slice(0, 7)}` : 'Local run',
  };
  const result = { meta, gate, notes, cells, analysis: null };
  let report;
  // A failed analysis must not lose the paid answers.
  try {
    if (!partialReason) result.analysis = analyze(result, { verdicts: o.stage === 'full' });
    report = render(result);
  } catch (e) {
    meta.analysisError = e.message;
    report = `# Long jobs: the analysis failed\n\n${e.message}\n\nThe answers are kept in the JSON file.\n`;
    printErr(e.stack);
  }
  const name = `${meta.date}-${at.slice(11, 19).replace(/:/g, '')}Z-jobs-${o.stage}${partialReason ? '-partial' : ''}`;
  const written = e1.writeResults(o.out, name, report, `${JSON.stringify(result, null, 2)}\n`);
  fs.rmSync(journal, { force: true });
  print(`\nWrote ${path.join(o.out, written)}.md and .json\n`);
  print(report);
  if (process.env.GITHUB_STEP_SUMMARY && !env.client) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  return partialReason || meta.analysisError ? 1 : 0;
}

module.exports = {
  main, parseArgs, scoreAnswer, planUnits, buildForms, answerRequest, compactionRequest, noteRequest, shortenRequest,
  runConversation, usdOf, keptOf, analyze, render, projectFull, savedInterval, checksumsOf,
  ARMS, MODELS, STAGES, LIMITS, SYSTEM, ASK, NOTE_ASK, SHORTEN_ASK, NOTES_LEAD, IMAGES_LEAD, TOOL, FILES, RULE, GOOD, BEFORE, CLOSENESS, REPEAT,
};

if (require.main === module) {
  main().then((code) => {
    process.exitCode = code;
  }, (e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
