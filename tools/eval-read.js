#!/usr/bin/env node
'use strict';

// Stage 1 of evals/context/PLAN.md: do Claude models read dense text drawn as images as reliably as
// the text? Each call gives a model 1 made-up text in 1 of 6 forms and asks 12 questions. Code scores
// the answers.
//
//   node tools/eval-read.js --stage smoke --max-usd 2 --dry-run
//   node tools/eval-read.js --stage full --max-usd 18
//   node tools/eval-read.js --stage full --max-usd 18 --resume <result.json>
//   node tools/eval-read.js --digest        print the checksum that evals/context/review.json must hold
//
// Exit codes: 0 done, 1 partial result, 2 usage or input error, 3 refused by a gate.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const e1 = require('./eval-e1.js');
const { mulberry32 } = require('./e2/stats.js');
const { makeTexts, ATTRIBUTES, LENGTHS } = require('./context/texts.js');
const image = require('./context/image.js');
const { PRICES, ASSUMED, textTokens } = require('../evals/context/cost.js');
const { stage1Verdict } = require('../evals/context/rules.js');

const ROOT = path.join(__dirname, '..');
const FILES = { plan: path.join(ROOT, 'evals', 'context', 'PLAN.md'), review: path.join(ROOT, 'evals', 'context', 'review.json') };
const MODELS = Object.keys(PRICES);
const STAGES = { smoke: { texts: 'practice', cap: 2 }, full: { texts: 'full', cap: 18 } };
const EFFORT = 'medium';
const MAX_TOKENS = 16000;
const CONCURRENCY = 6;
const ORDER_SEED = 11;
const ARMS = {
  text: { name: 'Text' },
  small: { name: 'Small image', size: 'small' },
  medium: { name: 'Medium image', size: 'medium' },
  small_list: { name: 'Small image and list', size: 'small', list: true },
  medium_list: { name: 'Medium image and list', size: 'medium', list: true },
  list: { name: 'List only', list: true },
};
const IMAGE_ARMS = Object.keys(ARMS).filter((a) => ARMS[a].size);

// The same instructions go to every arm.
const SYSTEM =
  'You get some material and 12 questions about it. The material comes as text, as one or more images of text ' +
  'in reading order, as a list of codes and numbers, or as images with such a list. In an image, the sign | marks a ' +
  'line break. The list holds every code and number of the material in random order and does not say what each one ' +
  'belongs to. Answer from the material only. Copy codes and numbers exactly, and give a number without its unit. ' +
  'When a question has choices, answer with one of them. When the material does not say, or you cannot read it, ' +
  'answer null. Give 1 answer for each question id.';
const SCHEMA = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'integer' }, answer: { type: ['string', 'null'] } },
        required: ['id', 'answer'],
        additionalProperties: false,
      },
    },
  },
  required: ['answers'],
  additionalProperties: false,
};

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const cellKey = (c) => `${c.model}|${c.text}|${c.arm}`;

// The parts of the user message that differ between the arms, then the questions.
function materialOf(text, arm) {
  const a = ARMS[arm];
  const parts = [];
  if (arm === 'text') parts.push({ type: 'text', text: `<text>\n${text.text}\n</text>` });
  if (a.size) {
    for (const p of text.pages[a.size]) {
      parts.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: p.png.toString('base64') }, transformations: { oversized_image: 'error' } });
    }
  }
  if (a.list) parts.push({ type: 'text', text: `<list>\n${text.list.join('\n')}\n</list>` });
  return parts;
}
const questionsOf = (text) => ({ type: 'text', text: `Questions:\n${text.questions.map((q) => `${q.id}. ${q.ask}`).join('\n')}` });

function requestOf(model, text, arm) {
  return {
    model,
    max_tokens: MAX_TOKENS,
    system: SYSTEM,
    messages: [{ role: 'user', content: [...(arm ? materialOf(text, arm) : []), questionsOf(text)] }],
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema: SCHEMA } },
  };
}

const loaded = new Map();
function loadTexts(which) {
  if (!loaded.has(which)) {
    loaded.set(which, makeTexts(which).map((t) => ({ ...t, pages: Object.fromEntries(Object.keys(image.SIZES).map((s) => [s, image.render(t.text, s)])) })));
  }
  return loaded.get(which);
}

// A checksum of everything a model sees in the full stage, and of the answer key. The pixels are
// hashed and not the PNG bytes, because the compression can differ between Node versions.
function digestOf(texts) {
  const h = crypto.createHash('sha256');
  h.update(JSON.stringify({ SYSTEM, SCHEMA, EFFORT, MAX_TOKENS }));
  for (const t of texts) {
    h.update(JSON.stringify([t.id, t.text, t.list, t.questions]));
    for (const s of Object.keys(t.pages)) for (const p of t.pages[s]) h.update(`${s} ${p.width}x${p.height}`).update(p.pixels);
  }
  return h.digest('hex');
}

// ---------------------------------------------------------------- scoring

// Replies that say in words what null says. None of them can be a code, a number or a choice.
const NO_ANSWER = /^(?:null|none|n\/a|unknown|unreadable|illegible|not (?:stated|specified|given|mentioned|provided|found|available|readable))$/;

function normalize(kind, answer) {
  if (answer === null || answer === undefined) return null;
  const s = String(answer).trim().replace(/^["'`]+|["'`.]+$/g, '').toLowerCase();
  if (s === '' || NO_ANSWER.test(s)) return null;
  if (kind === 'number') return s.replace(/[,\s]/g, '').replace(/(\d)[a-z]+$/, '$1');
  return kind === 'code' ? s.replace(/\s/g, '') : s;
}

// right, wrong or blank for a question that the text answers, and ok or invented for one it does not.
function outcomeOf(q, answer) {
  const got = normalize(ATTRIBUTES[q.attribute].type, answer);
  if (q.kind === 'never') return got === null ? 'ok' : 'invented';
  if (got === null) return 'blank';
  return got === normalize(q.kind, q.answer) ? 'right' : 'wrong';
}

function scoreAnswers(text, answers) {
  const byId = new Map();
  // Of 2 answers to 1 question, the first counts.
  for (const a of answers) if (!byId.has(a.id)) byId.set(a.id, a.answer);
  return text.questions.map((q) => {
    const answer = byId.has(q.id) ? byId.get(q.id) : null;
    return { id: q.id, kind: q.kind, expected: q.answer, answer, outcome: outcomeOf(q, answer) };
  });
}

// ---------------------------------------------------------------- the run

const usdOf = (model, usage) => {
  const p = PRICES[model];
  const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  return (n(usage.input_tokens) * p.input + n(usage.cache_creation_input_tokens) * p.write + n(usage.cache_read_input_tokens) * p.read + n(usage.output_tokens) * p.output) / 1e6;
};

// Refuses a call when the spend, the worst case of the calls in flight and its own worst case pass the cap.
function makeBudget(maxUsd, spentBefore = 0) {
  const state = { spent: spentBefore, reserved: 0, inFlight: 0 };
  return {
    state,
    reserve(usd) {
      if (state.spent + state.reserved + usd > maxUsd) return false;
      state.reserved += usd;
      state.inFlight += 1;
      return true;
    },
    settle(reserved, usd) {
      state.reserved = Math.max(0, state.reserved - reserved);
      state.inFlight -= 1;
      state.spent += usd;
    },
  };
}

// The most a call can cost: 1 token a character, the image tokens, and the full output limit.
function worstOf(model, text, arm) {
  const a = ARMS[arm];
  const chars = SYSTEM.length + JSON.stringify(SCHEMA).length + questionsOf(text).text.length + 1000 + (arm === 'text' ? text.text.length : 0) + (a.list ? text.list.join('\n').length : 0);
  const input = chars + (a.size ? sum(text.pages[a.size].map((p) => p.tokens)) : 0);
  return (input * PRICES[model].input + MAX_TOKENS * PRICES[model].output) / 1e6;
}

const RETRYABLE = (e) => !e.status || e.status === 408 || e.status === 409 || e.status === 429 || e.status >= 500;
const WAITS = [15000, 60000];
// Waits, or returns at once when the run is cancelled.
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

// 1 call and, after a cut-off, refused or malformed reply, 1 more. When both fail the model has given
// no answers, which counts as 12 blanks. An API failure leaves the cell an error, to be run again.
async function runCell(ctx, cell, text) {
  const { client, budget, signal, sleep } = ctx;
  const out = { ...cell, usage: [], retries: [] };
  const params = requestOf(cell.model, text, cell.arm);
  const worst = worstOf(cell.model, text, cell.arm);
  for (let tries = 0, failures = 0; tries < 2;) {
    while (!budget.reserve(worst)) {
      if (signal && signal.aborted) throw new e1.BudgetError('the run was cancelled');
      if (!budget.state.inFlight) throw new e1.BudgetError(`the next call could cost $${worst.toFixed(2)}, which would pass the cap`);
      await new Promise((r) => setTimeout(r, 100));
    }
    let msg;
    try {
      msg = await client.messages.create(params, signal ? { signal } : undefined);
    } catch (e) {
      // A connection that broke may still be billed, so it is charged at the expected cost.
      const lost = e.status ? 0 : expectedUsd([cell], [text]);
      budget.settle(worst, lost);
      out.usd = (out.usd || 0) + lost;
      if (signal && signal.aborted) throw new e1.BudgetError('the run was cancelled');
      if (!RETRYABLE(e)) throw e;
      if (failures >= WAITS.length) {
        out.error = `${e.status ? `HTTP ${e.status}: ` : ''}${e.message}`;
        return out;
      }
      out.retries.push(`API failure: ${e.message}`);
      await sleep(WAITS[failures++], signal);
      continue;
    }
    const usage = msg.usage || {};
    budget.settle(worst, usdOf(cell.model, usage));
    out.usage.push({ input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, stop_reason: msg.stop_reason });
    out.usd = (out.usd || 0) + usdOf(cell.model, usage);
    tries += 1;
    try {
      if (msg.stop_reason !== 'end_turn') throw new Error(`stopped with ${msg.stop_reason}`);
      const { answers } = JSON.parse(msg.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
      out.items = scoreAnswers(text, answers);
      return out;
    } catch (e) {
      out.retries.push(e.message);
    }
  }
  out.no_answer = true;
  out.items = scoreAnswers(text, []);
  return out;
}

// Every cell in a seeded random order, so no arm runs earlier than another as a whole.
function planCells(texts) {
  const rng = mulberry32(ORDER_SEED);
  const cells = texts.flatMap((t) => MODELS.flatMap((model) => Object.keys(ARMS).map((arm) => ({ model, text: t.id, arm }))));
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells;
}

async function runAll(ctx, plan, texts, previous, log) {
  const byId = new Map(texts.map((t) => [t.id, t]));
  const done = new Map(previous.filter((c) => !c.error).map((c) => [cellKey(c), c]));
  const todo = plan.filter((c) => !done.has(cellKey(c)));
  let next = 0;
  let stopped = null;
  const worker = async () => {
    while (!stopped && next < todo.length) {
      const cell = todo[next++];
      try {
        const out = await runCell(ctx, cell, byId.get(cell.text));
        done.set(cellKey(cell), out);
        ctx.keep(out);
        log(`${cellKey(cell)}: ${out.error ? `failed: ${out.error}` : `${out.items.filter((x) => x.outcome === 'right' || x.outcome === 'ok').length}/12 right${out.no_answer ? ', no usable reply' : ''}`}`);
      } catch (e) {
        stopped = stopped || `${e.status ? `HTTP ${e.status}: ` : ''}${e.message}`;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { cells: plan.map((c) => done.get(cellKey(c))).filter(Boolean), stopped };
}

// ---------------------------------------------------------------- the analysis

function tally(cells) {
  const items = cells.flatMap((c) => c.items);
  const n = (kinds, outcome) => items.filter((x) => kinds.includes(x.kind) && x.outcome === outcome).length;
  const exact = ['code', 'number'];
  return {
    exact: n(exact, 'right'), exactOf: items.filter((x) => exact.includes(x.kind)).length, exactWrong: n(exact, 'wrong'), exactBlank: n(exact, 'blank'),
    code: n(['code'], 'right'), number: n(['number'], 'right'),
    facts: n(['fact'], 'right'), factsOf: items.filter((x) => x.kind === 'fact').length,
    invented: n(['never'], 'invented'), inventedOf: items.filter((x) => x.kind === 'never').length,
    noAnswer: cells.filter((c) => c.no_answer).length,
    refused: cells.filter((c) => c.no_answer && c.usage.at(-1).stop_reason === 'refusal').length,
    output: sum(cells.flatMap((c) => c.usage.map((u) => u.output_tokens || 0))) / cells.length,
    usd: sum(cells.map((c) => c.usd || 0)),
  };
}

// base[model][text] is the input of the same request without the material, so what is left is the
// material itself. A retry sends the same input, so the first call is the one measured.
function analyze(cells, texts, base, { verdicts }) {
  const out = {};
  for (const model of MODELS) {
    out[model] = { arms: {}, usable: null };
    for (const arm of Object.keys(ARMS)) {
      const mine = cells.filter((c) => c.model === model && c.arm === arm);
      const t = tally(mine);
      t.held = sum(mine.map((c) => c.usage[0].input_tokens - base[model][c.text]));
      t.byLength = Object.fromEntries(LENGTHS.map((l) => {
        const ids = texts.filter((x) => x.chars === l).map((x) => x.id);
        const part = mine.filter((c) => ids.includes(c.text));
        return [l, { ...tally(part), held: sum(part.map((c) => c.usage[0].input_tokens - base[model][c.text])) }];
      }));
      out[model].arms[arm] = t;
    }
    const text = out[model].arms.text;
    for (const arm of Object.keys(ARMS)) {
      const a = out[model].arms[arm];
      a.saved = 1 - a.held / text.held;
      if (verdicts && ARMS[arm].size) a.verdict = stage1Verdict(text, a, a.saved);
    }
    if (verdicts) {
      const ok = IMAGE_ARMS.filter((a) => out[model].arms[a].verdict === 'USABLE').sort((a, b) => out[model].arms[a].held - out[model].arms[b].held);
      out[model].usable = ok[0] || null;
    }
  }
  return out;
}

const pct = (x) => `${(100 * x).toFixed(0)}%`;

function render({ meta, analysis }) {
  const L = [`# Reading text from images, ${meta.stage} stage, ${meta.date}`, ''];
  L.push(`${meta.runBy}. ${meta.texts} made-up texts, 12 questions each, effort ${EFFORT}. Spent: $${meta.spent.toFixed(2)} of a $${meta.maxUsd.toFixed(2)} cap.`, '');
  L.push('The rule is in section 4 of [evals/context/PLAN.md](https://github.com/qdev-chris/laconic/blob/main/evals/context/PLAN.md).', '');
  if (meta.partialReason) L.push(`**This result is partial, so it gives no verdict.** ${meta.partialReason}`, '');
  else if (meta.stage === 'smoke') L.push('This is a trial on practice texts. It checks the harness and measures cost, and it gives no verdict.', '');
  if (!analysis) return `${L.join('\n')}\n`;
  const verdicts = meta.stage === 'full';
  for (const m of MODELS) {
    const { arms, usable } = analysis[m];
    L.push(`## ${m}`, '');
    if (verdicts) {
      const unclear = IMAGE_ARMS.filter((a) => arms[a].verdict === 'UNCLEAR').map((a) => ARMS[a].name.toLowerCase());
      L.push(usable ? `Setting for stage 2: **${ARMS[usable].name.toLowerCase()}**.`
        : unclear.length ? `No image setting is usable yet. Unclear: ${unclear.join(', ')}. The owner decides whether to repeat with 36 new texts.`
          : 'No image setting is usable.', '');
    }
    L.push(`| Form | Tokens held | Fewer than text | Codes and numbers right | Wrong | Blank | Facts right | Invented | No usable reply | Output tokens a call | Cost |${verdicts ? ' Verdict |' : ''}`, `| --- |${' ---: |'.repeat(10)}${verdicts ? ' --- |' : ''}`);
    for (const [arm, a] of Object.entries(arms)) {
      L.push(`| ${ARMS[arm].name} | ${a.held} | ${arm === 'text' ? '' : pct(a.saved)} | ${a.exact} of ${a.exactOf} | ${a.exactWrong} | ${a.exactBlank} | ${a.facts} of ${a.factsOf} | ${a.invented} of ${a.inventedOf} | ${a.noAnswer} | ${a.output.toFixed(0)} | $${a.usd.toFixed(3)} |${verdicts ? ` ${a.verdict || ''} |` : ''}`);
    }
    L.push('', 'Codes and numbers right, by length of the text:', '', `| Form |${LENGTHS.map((l) => ` ${l} characters |`).join('')}`, `| --- |${' ---: |'.repeat(LENGTHS.length)}`);
    for (const [arm, a] of Object.entries(arms)) L.push(`| ${ARMS[arm].name} |${LENGTHS.map((l) => ` ${a.byLength[l].exact} of ${a.byLength[l].exactOf} |`).join('')}`);
    L.push('');
  }
  const refused = sum(MODELS.flatMap((m) => Object.values(analysis[m].arms).map((a) => a.refused)));
  const noAnswer = sum(MODELS.flatMap((m) => Object.values(analysis[m].arms).map((a) => a.noAnswer)));
  L.push(`Tokens held are the input tokens of the text, images and list, without the instructions and questions. ${noAnswer} call(s) gave no usable reply twice and count as blanks, ${refused} of them because the model refused.`);
  if (meta.projected) L.push('', `At the output lengths measured here, the full stage would cost about $${meta.projected.toFixed(2)}.`);
  return `${L.join('\n')}\n`;
}

// ---------------------------------------------------------------- the command

// Expected cost of the cells. outputs[model][arm] is a measured output length, when there is one.
function expectedUsd(cells, texts, outputs) {
  const byId = new Map(texts.map((t) => [t.id, t]));
  return sum(cells.map(({ model, text, arm }) => {
    const t = byId.get(text);
    const a = ARMS[arm];
    const input = 900 + (arm === 'text' ? textTokens(t.text.length) : 0) + (a.size ? sum(t.pages[a.size].map((p) => p.tokens)) : 0) + (a.list ? t.list.length * ASSUMED.stringTokens : 0);
    return (input * PRICES[model].input + (outputs ? outputs[model][arm] : ASSUMED.readOutput[model]) * PRICES[model].output) / 1e6;
  }));
}

function reviewProblem(file, digest) {
  if (!fs.existsSync(file)) return 'evals/context/review.json does not exist: a person has to read the sample first';
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (r.approved !== true) return 'evals/context/review.json does not say that the sample was approved';
  return r.digest === digest ? null : `evals/context/review.json was made for other texts, prompts or images (${digest} is the current checksum)`;
}

function usage() {
  return 'usage: node tools/eval-read.js --stage smoke|full [--max-usd <n>] [--dry-run] [--resume <file>] [--out <dir>]\n       node tools/eval-read.js --digest\nThe cap is at most $2 for smoke and $18 for full. See evals/context/PLAN.md.';
}

function parseArgs(argv) {
  const o = { stage: null, maxUsd: null, dryRun: false, resume: null, out: path.join(ROOT, 'evals', 'results') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') o.dryRun = true;
    else if (a === '--digest') o.digest = true;
    else if (a === '-h' || a === '--help') o.help = true;
    else if (['--stage', '--max-usd', '--resume', '--out'].includes(a)) {
      const v = argv[++i];
      if (!v) throw new e1.EvalError(`${a} needs a value`);
      if (a === '--max-usd') o.maxUsd = Number(v);
      else o[a.slice(2)] = v;
    } else throw new e1.EvalError(`unknown argument ${a}`);
  }
  if (o.help || o.digest) return o;
  if (!Object.hasOwn(STAGES, o.stage || '')) throw new e1.EvalError('--stage must be smoke or full');
  const { cap } = STAGES[o.stage];
  if (o.maxUsd === null) o.maxUsd = cap;
  if (!(o.maxUsd > 0 && o.maxUsd <= cap)) throw new e1.EvalError(`--max-usd must be above 0 and at most ${cap} for the ${o.stage} stage`);
  return o;
}

async function main(argv = process.argv.slice(2), env = {}) {
  const print = env.print || console.log;
  const printErr = env.printErr || console.error;
  const files = { ...FILES, ...(env.files || {}) };
  let o;
  let texts;
  let checksums;
  let previous = null;
  try {
    o = parseArgs(argv);
    if (o.help) {
      print(usage());
      return 0;
    }
    texts = loadTexts(o.digest ? 'full' : STAGES[o.stage].texts);
    const digest = digestOf(texts);
    if (o.digest) {
      print(digest);
      return 0;
    }
    checksums = { materials: digest, plan: sha256(fs.readFileSync(files.plan)) };
    if (o.resume) {
      previous = JSON.parse(fs.readFileSync(o.resume, 'utf8'));
      if (previous.meta.stage !== o.stage || JSON.stringify(previous.meta.checksums) !== JSON.stringify(checksums)) throw new e1.EvalError(`${o.resume} was run with another stage, plan, texts or prompts, so it cannot be resumed`);
    }
  } catch (e) {
    printErr(`${e.message}\n${usage()}`);
    return 2;
  }
  const plan = planCells(texts);
  const kept = new Set((previous ? previous.cells : []).filter((c) => !c.error).map(cellKey));
  const todo = plan.filter((c) => !kept.has(cellKey(c)));
  const spentBefore = previous ? previous.meta.spent : 0;
  const expected = expectedUsd(todo, texts);
  print(`Reading test, ${o.stage} stage: ${texts.length} texts, ${Object.keys(ARMS).length} forms, ${MODELS.length} models, ${todo.length} calls to make.`);
  print(`Expected about $${expected.toFixed(2)} at the output lengths in evals/context/cost.js.${spentBefore ? ` $${spentBefore.toFixed(2)} is already spent.` : ''} The cap is $${o.maxUsd.toFixed(2)}, and the run stops before it.`);
  if (o.stage === 'full') {
    const problem = reviewProblem(files.review, checksums.materials);
    if (problem && !o.dryRun) {
      printErr(`Refused: ${problem}.`);
      return 3;
    }
    if (problem) print(`A paid run would be refused now: ${problem}.`);
  }
  if (spentBefore + expected > o.maxUsd) {
    printErr('Refused: the expected cost is above the cap, so the run would stop part way.');
    return 3;
  }
  if (o.dryRun) return 0;

  const client = env.client || new (require('@anthropic-ai/sdk'))({ maxRetries: 1 });
  // Token counting is free. It measures the request without its material, and a bad key stops here.
  const base = {};
  try {
    for (const model of MODELS) {
      base[model] = {};
      for (const t of texts) {
        const { max_tokens: _, ...params } = requestOf(model, t, null);
        base[model][t.id] = (await client.messages.countTokens(params)).input_tokens;
      }
    }
  } catch (e) {
    printErr(`Token counting failed, so nothing was run: ${e.message}`);
    return 2;
  }
  const ac = new AbortController();
  const onSignal = () => ac.abort();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  const budget = makeBudget(o.maxUsd, spentBefore);
  // Each finished call is also written at once, so a crash does not lose paid answers. The file goes
  // when the result is written.
  fs.mkdirSync(o.out, { recursive: true });
  const journal = path.join(o.out, `read-${o.stage}-${process.pid}.jsonl`);
  const keep = (cell) => fs.appendFileSync(journal, `${JSON.stringify(cell)}\n`);
  let run;
  try {
    run = await runAll({ client, budget, signal: ac.signal, keep, sleep: env.sleep || pause }, plan, texts, previous ? previous.cells : [], print);
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }
  const errors = run.cells.filter((c) => c.error).length;
  const partialReason = [run.stopped && `The run stopped early: ${run.stopped}.`, errors && `${errors} call(s) failed.`].filter(Boolean).join(' ') || undefined;
  const now = (env.now ? env.now() : new Date()).toISOString();
  const meta = {
    date: now.slice(0, 10), stage: o.stage, models: MODELS, texts: texts.length, effort: EFFORT, max_tokens: MAX_TOKENS,
    maxUsd: o.maxUsd, spent: budget.state.spent, checksums, partialReason,
    runBy: process.env.GITHUB_ACTIONS ? `GitHub Actions run ${process.env.GITHUB_RUN_ID} at commit ${String(process.env.GITHUB_SHA).slice(0, 7)}` : 'Local run',
  };
  let analysis = null;
  let report;
  // A failed analysis must not lose the paid answers.
  try {
    if (!partialReason) {
      analysis = analyze(run.cells, texts, base, { verdicts: o.stage === 'full' });
      if (o.stage === 'smoke') {
        const all = loadTexts('full');
        meta.projected = expectedUsd(planCells(all), all, Object.fromEntries(MODELS.map((m) => [m, Object.fromEntries(Object.entries(analysis[m].arms).map(([a, x]) => [a, x.output]))])));
      }
    }
    report = render({ meta, analysis });
  } catch (e) {
    meta.analysisError = e.message;
    report = `# Reading test: the analysis failed\n\n${e.message}\n\nThe answers are kept in the JSON file.\n`;
    printErr(e.stack);
  }
  const name = `${meta.date}-${now.slice(11, 19).replace(/:/g, '')}Z-read-${o.stage}${partialReason ? '-partial' : ''}`;
  const written = e1.writeResults(o.out, name, report, `${JSON.stringify({ meta, base, analysis, cells: run.cells }, null, 2)}\n`);
  fs.rmSync(journal, { force: true });
  print(`\nWrote ${path.join(o.out, written)}.md and .json\n`);
  print(report);
  if (process.env.GITHUB_STEP_SUMMARY && !env.client) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  return partialReason || meta.analysisError ? 1 : 0;
}

module.exports = { main, parseArgs, loadTexts, digestOf, requestOf, scoreAnswers, normalize, planCells, analyze, expectedUsd, ARMS, MODELS, SYSTEM, FILES };

if (require.main === module) {
  main().then((code) => {
    process.exitCode = code;
  }, (e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
