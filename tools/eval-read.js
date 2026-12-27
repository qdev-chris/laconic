#!/usr/bin/env node
'use strict';

// Stage 1 of evals/context/PLAN.md: do Claude models read dense text drawn as images as reliably as
// the text? Each call gives a model 1 text in 1 of 6 forms and asks its questions: 12 for a practice
// text or a real file, 15 for a made-up text of the full stage. Code scores the answers.
//
//   node tools/eval-read.js --stage smoke --max-usd 2 --dry-run
//   node tools/eval-read.js --stage full --max-usd 18
//   node tools/eval-read.js --stage full --max-usd 18 --resume <result.json>
//   node tools/eval-read.js --digest        print the checksum that evals/context/review.json must hold
//   node tools/eval-read.js --reanalyze <result.json> [--out <dir>]
//                                           rebuild the report from stored answers, with no API call
//
// Exit codes: 0 done, 1 partial result, 2 usage or input error, 3 refused by a gate.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const e1 = require('./eval-e1.js');
const { mulberry32 } = require('./e2/stats.js');
const { makeTexts, ATTRIBUTES, LENGTHS, GENRES, FIND } = require('./context/texts.js');
const image = require('./context/image.js');
const page = require('./context/page.js');
const exact = require('./context/exact.js');
const { makeRealTexts } = require('./context/real.js');
const { PRICES, ASSUMED, textTokens } = require('../evals/context/cost.js');
const { stage1Verdict, stage1Overall, marksFor } = require('../evals/context/rules.js');

const ROOT = path.join(__dirname, '..');
const FILES = { plan: path.join(ROOT, 'evals', 'context', 'PLAN.md'), review: path.join(ROOT, 'evals', 'context', 'review.json') };
const MODELS = Object.keys(PRICES);
const STAGES = { smoke: { texts: 'practice', cap: 2 }, full: { texts: 'full', cap: 18 } };
const EFFORT = 'medium';
const MAX_TOKENS = 16000;
const CONCURRENCY = 6;
const ORDER_SEED = 11;
// The interval of a difference: whole texts are drawn again, always in the same way.
const RESAMPLES = 2000;
const RESAMPLE_SEED = 20261226;
const GENRE_NAMES = { report: 'Status reports', log: 'JSON logs', steps: 'Numbered steps', prose: 'Prose', code: 'Source code', data: 'Structured data', commits: 'Commit log' };
// Above this expected cost the dry run says so, because the plan expected less.
const WARN_USD = 10;
const ARMS = {
  text: { name: 'Text' },
  small: { name: 'Small image', size: 'small' },
  medium: { name: 'Medium image', size: 'medium' },
  small_list: { name: 'Small image and list', size: 'small', list: true },
  medium_list: { name: 'Medium image and list', size: 'medium', list: true },
  list: { name: 'List only', list: true },
};
const IMAGE_ARMS = Object.keys(ARMS).filter((a) => ARMS[a].size);

// The same instructions go to every arm of a text. SYSTEM is for the made-up texts, and SYSTEM_REAL
// for the real files, whose images carry other marks and whose list a script finds.
const SYSTEM =
  'You get some material and 12 questions about it. The material comes as text, as one or more images of text ' +
  'in reading order, as a list of codes and numbers, or as images with such a list. In an image, the sign | marks a ' +
  'line break. The list holds every code and number of the material in random order and does not say what each one ' +
  'belongs to. Answer from the material only. Copy codes and numbers exactly, and give a number without its unit. ' +
  'When a question has choices, answer with one of them. When the material does not say, or you cannot read it, ' +
  'answer null. Give 1 answer for each question id.';
const SYSTEM_REAL =
  'You get some material and 12 questions about it. The material is part of a real file, with some lines added. It ' +
  'comes as text, as one or more images of text in reading order, as a list of exact strings, or as images with ' +
  'such a list. A note before the images says how they are drawn. The list holds exact strings that a script found ' +
  'in the material, such as codes, numbers, names and paths, in the order they first appear. It does not say what ' +
  'each one belongs to, and it can miss some. Answer from the material only. Copy codes, numbers and other values ' +
  'exactly, and give a number without its unit. When the material does not say, or you cannot read it, answer null. ' +
  'Give 1 answer for each question id.';
// A made-up text of the full stage has 15 questions, and only that number differs.
const systemOf = (text) => (text.set === 'real' ? SYSTEM_REAL : SYSTEM.replace('12 questions', `${text.questions.length} questions`));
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
    // How a real file is drawn, in the same place for every image arm.
    if (text.notes) parts.push({ type: 'text', text: text.notes[a.size] });
    for (const p of text.pages[a.size]) {
      parts.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: p.png.toString('base64') }, transformations: { oversized_image: 'error' } });
    }
  }
  if (a.list) parts.push({ type: 'text', text: exact.formatList(text.list) });
  return parts;
}
const questionsOf = (text) => ({ type: 'text', text: `Questions:\n${text.questions.map((q) => `${q.id}. ${q.ask}`).join('\n')}` });

function requestOf(model, text, arm) {
  return {
    model,
    max_tokens: MAX_TOKENS,
    system: systemOf(text),
    messages: [{ role: 'user', content: [...(arm ? materialOf(text, arm) : []), questionsOf(text)] }],
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema: SCHEMA } },
  };
}

// A real file as the pages of page.js, in the layout it chooses, with the note that explains its marks.
function drawReal(t) {
  const drawn = Object.fromEntries(Object.keys(image.SIZES).map((s) => [s, page.render(t.text, { size: s, layout: 'auto' })]));
  const each = (f) => Object.fromEntries(Object.entries(drawn).map(([s, r]) => [s, f(r)]));
  return { ...t, pages: each((r) => r.pages), layouts: each((r) => r.layout), notes: each((r) => page.readingNote(r.layout, r.escapes.count > 0)) };
}

// The practice texts of the smoke stage, or the 36 made-up and 12 real texts of the full stage.
const loaded = new Map();
function loadTexts(which) {
  if (!loaded.has(which)) {
    const made = makeTexts(which).map((t) => ({ ...t, set: 'made', pages: Object.fromEntries(Object.keys(image.SIZES).map((s) => [s, image.render(t.text, s)])) }));
    loaded.set(which, which === 'full' ? [...made, ...makeRealTexts().map(drawReal)] : made);
  }
  return loaded.get(which);
}

// A checksum of everything a model sees in the full stage, and of the answer key. The pixels are
// hashed and not the PNG bytes, because the compression can differ between Node versions.
function digestOf(texts) {
  const h = crypto.createHash('sha256');
  h.update(JSON.stringify({ SYSTEM, SCHEMA, EFFORT, MAX_TOKENS }));
  // The instructions of the other sets. The practice texts have none, so their checksum is as it was.
  const others = [...new Set(texts.map(systemOf))].filter((x) => x !== SYSTEM);
  if (others.length) h.update(JSON.stringify(others));
  for (const t of texts) {
    h.update(JSON.stringify([t.id, t.text, t.list, t.questions]));
    for (const s of Object.keys(t.pages)) {
      // A page of a real file is hashed by the rows it draws, which fix its pixels for a given font.
      if (t.notes) h.update(t.notes[s]);
      for (const p of t.pages[s]) h.update(`${s} ${p.width}x${p.height}`).update(p.pixels || JSON.stringify(p.rows));
    }
  }
  return h.digest('hex');
}

// ---------------------------------------------------------------- scoring

// Replies that say in words what null says: a fixed word, a lone dash or question mark, or a phrase
// that starts as one of these does, such as "not stated in the material", "cannot read it" or "the
// material does not say". The instructions name "you cannot read it" as a reason for null, and that
// reason arises in the image forms only, so it must count the same in words. No code, number, unit,
// choice or copied value of any set starts like this, and the tests check that.
const NO_ANSWER = new RegExp(`^(?:${[
  'null|none|n/a|unknown|unreadable|illegible|[-?]+',
  '(?:(?:it|this|that) is )?not (?:stated|specified|given|mentioned|provided|found|available|readable|legible|shown|present|said|in the (?:material|text|images?|file|list))\\b.*',
  "(?:(?:i|we) )?(?:cannot|can not|can[’']t|could not|couldn[’']t|(?:am |are )?unable to) (?:read|tell|determine|find|see|say|make out)\\b.*",
  "(?:(?:the|this) )?(?:material|text|images?|file|list|document|it) (?:does not|doesn[’']t|do not|don[’']t) (?:say|state|give|mention|specify|show)\\b.*",
].join('|')})$`);

function normalize(kind, answer) {
  if (answer === null || answer === undefined) return null;
  // A copied expression may keep the ";" that ends its line in the source.
  const s = String(answer).trim().replace(kind === 'text' ? /^["'`]+|["'`.;]+$/g : /^["'`]+|["'`.]+$/g, '').toLowerCase();
  if (s === '' || NO_ANSWER.test(s)) return null;
  if (kind === 'number') return s.replace(/[,\s]/g, '').replace(/(\d)[a-z]+$/, '$1');
  // text is a value copied from a real file, such as an address or an expression.
  return kind === 'code' || kind === 'text' ? s.replace(/\s/g, '') : s;
}

// right, wrong or blank for a question that the text answers, and ok or invented for one it does not.
function outcomeOf(q, answer) {
  // The first 12 questions of a made-up text name an attribute. The others say what their answer is.
  const type = q.type || ATTRIBUTES[q.attribute].type;
  const got = normalize(type, answer);
  if (q.kind === 'never') return got === null ? 'ok' : 'invented';
  if (got === null) return 'blank';
  return got === normalize(q.type || q.kind, q.answer) ? 'right' : 'wrong';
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
  const chars = systemOf(text).length + JSON.stringify(SCHEMA).length + questionsOf(text).text.length + 1000 + (arm === 'text' ? text.text.length : 0) + (a.list ? text.list.join('\n').length : 0)
    + (a.size && text.notes ? text.notes[a.size].length : 0);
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
// no answers, which counts as blanks. An API failure leaves the cell an error, to be run again.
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
        log(`${cellKey(cell)}: ${out.error ? `failed: ${out.error}` : `${out.items.filter((x) => x.outcome === 'right' || x.outcome === 'ok').length}/${out.items.length} right${out.no_answer ? ', no usable reply' : ''}`}`);
      } catch (e) {
        stopped = stopped || `${e.status ? `HTTP ${e.status}: ` : ''}${e.message}`;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { cells: plan.map((c) => done.get(cellKey(c))).filter(Boolean), stopped };
}

// ---------------------------------------------------------------- the analysis

const FACTS = ['fact', 'lookup'];
function tally(cells) {
  const items = cells.flatMap((c) => c.items);
  const n = (kinds, outcome) => items.filter((x) => kinds.includes(x.kind) && x.outcome === outcome).length;
  const exact = ['code', 'number'];
  return {
    exact: n(exact, 'right'), exactOf: items.filter((x) => exact.includes(x.kind)).length, exactWrong: n(exact, 'wrong'), exactBlank: n(exact, 'blank'),
    code: n(['code'], 'right'), number: n(['number'], 'right'),
    // A lookup in a real file stands where a fact of a made-up text stands.
    facts: n(FACTS, 'right'), factsOf: items.filter((x) => FACTS.includes(x.kind)).length,
    worked: n(['worked'], 'right'), workedOf: items.filter((x) => x.kind === 'worked').length,
    invented: n(['never'], 'invented'), inventedOf: items.filter((x) => x.kind === 'never').length,
    noAnswer: cells.filter((c) => c.no_answer).length,
    refused: cells.filter((c) => c.no_answer && c.usage.at(-1).stop_reason === 'refusal').length,
    output: sum(cells.flatMap((c) => c.usage.map((u) => u.output_tokens || 0))) / cells.length,
    usd: sum(cells.map((c) => c.usd || 0)),
  };
}

const EXACT = ['code', 'number'];

// The fewest single characters to add, drop or swap to turn a into b.
function charsApart(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// What the wrong codes and numbers look like: how many characters each is from the right answer, and
// how many a list check would catch. The check runs against every exact string of the text: the
// codes and numbers of a made-up text, and for a real file all that the script finds (listFound),
// which is what verifyAnswer of tools/context/pack.js checks against. It misses an answer that is
// another value of the same text. The list sent with a real file is cut to a budget, so a check
// against that list alone would also flag right answers. flaggedRight counts them.
function wrongDetail(cells, byId) {
  const chars = [];
  let caught = 0;
  let flaggedRight = 0;
  const forms = (xs) => new Set(xs.map((v) => normalize('code', v)));
  for (const c of cells) {
    const t = byId.get(c.text);
    const found = forms(t.listFound || t.list);
    const sent = forms(t.list);
    for (const x of c.items) {
      if (!EXACT.includes(x.kind)) continue;
      const got = normalize(x.kind, x.answer);
      if (x.outcome === 'right' && !sent.has(got)) flaggedRight += 1;
      if (x.outcome !== 'wrong') continue;
      chars.push(charsApart(got, normalize(x.kind, x.expected)));
      if (!found.has(got)) caught += 1;
    }
  }
  return { wrongChars: chars.sort((a, b) => a - b), caught, flaggedRight };
}

// Codes and numbers right of the questions of a real file whose asked value is, or is not, in the
// list that is sent. In a form with a list the first are read with the list and the others without.
function byListOf(cells, byId, inList) {
  const items = cells.flatMap((c) => {
    const asked = new Map(byId.get(c.text).questions.map((q) => [q.id, q]));
    return c.items.filter((x) => EXACT.includes(x.kind) && asked.get(x.id).inList === inList);
  });
  return { right: items.filter((x) => x.outcome === 'right').length, of: items.length };
}

// How easy the worked questions of the made-up texts are, counted from the texts: for each length,
// in how many texts only 1 unit has the attribute of the highest-or-lowest question, so that 1 line
// answers it, in how many the 2-step question starts from such a line, and in how many the count is 1.
function workedShape(texts) {
  const out = {};
  for (const t of texts.filter((x) => x.questions.some((q) => q.kind === 'worked'))) {
    const o = (out[t.chars] = out[t.chars] || { texts: 0, oneCandidate: 0, stepsFromOne: 0, countOfOne: 0 });
    const candidates = (attribute) => (t.text.match(new RegExp(`\\b${FIND[attribute]}`, 'g')) || []).length;
    const worked = t.questions.filter((q) => q.kind === 'worked');
    const end = worked.find((q) => q.how === 'highest' || q.how === 'lowest');
    const from = worked.find((q) => q.how.startsWith('steps from'));
    const first = from && Object.keys(FIND).find((a) => from.ask.includes(`${from.how.slice(11)} ${ATTRIBUTES[a].ask}?`));
    o.texts += 1;
    if (candidates(end.attribute) === 1) o.oneCandidate += 1;
    if (from && candidates(first) === 1) o.stepsFromOne += 1;
    if (worked.find((q) => q.how === 'count').answer === '1') o.countOfOne += 1;
  }
  return out;
}
// The same as 1 or 2 sentences, for the report and for PLAN.md.
function workedNote(texts) {
  const shape = workedShape(texts);
  const all = Object.values(shape);
  const n = (k) => sum(all.map((o) => o[k]));
  const short = Object.entries(shape).filter(([, o]) => o.oneCandidate);
  if (!all.length) return '';
  return `${short.map(([chars, o]) => `In ${o.oneCandidate} of the ${o.texts} texts of ${Number(chars).toLocaleString('en-US')} characters only 1 unit has the attribute of the highest-or-lowest question, so 1 line answers it${o.stepsFromOne ? `, and in ${o.stepsFromOne} of them the 2-step question starts from such a line` : ''}.`).join(' ')}${short.length ? ' ' : ''}The count is 1 in ${n('countOfOne')} of the ${n('texts')} texts.`;
}

// A 95% interval for the sum of diffs, 1 value for each text. Texts are drawn again as a whole,
// because the misses of a form cluster in a text. Every call draws the same texts.
function intervalOf(diffs, seed = RESAMPLE_SEED) {
  const rng = mulberry32(seed);
  const sums = [];
  for (let r = 0; r < RESAMPLES; r++) {
    let s = 0;
    for (let i = 0; i < diffs.length; i++) s += diffs[Math.floor(rng() * diffs.length)];
    sums.push(s);
  }
  sums.sort((a, b) => a - b);
  return { value: sum(diffs), low: sums[Math.floor(0.025 * RESAMPLES)], high: sums[Math.ceil(0.975 * RESAMPLES) - 1] };
}

const exactRight = (cell) => cell.items.filter((x) => EXACT.includes(x.kind) && x.outcome === 'right').length;

// The forms of 1 model on 1 set of texts. base[text] is the input of the same request without the
// material, so what is left is the material itself. A retry sends the same input, so the first call is
// the one measured.
function armsOf(cells, texts, base, verdicts) {
  const arms = {};
  const byId = new Map(texts.map((t) => [t.id, t]));
  const held = (part) => sum(part.map((c) => c.usage[0].input_tokens - base[c.text]));
  const distinct = (key) => [...new Set(texts.map(key))];
  for (const arm of Object.keys(ARMS)) {
    const mine = cells.filter((c) => c.arm === arm && byId.has(c.text));
    const t = { ...tally(mine), held: held(mine) };
    const partOf = (keep) => {
      const part = mine.filter((c) => keep(byId.get(c.text)));
      return { ...tally(part), held: held(part) };
    };
    t.byLength = Object.fromEntries(distinct((x) => x.chars).sort((a, b) => a - b).map((l) => [l, partOf((x) => x.chars === l)]));
    t.byGenre = Object.fromEntries(distinct((x) => x.genre).map((g) => [g, partOf((x) => x.genre === g)]));
    Object.assign(t, wrongDetail(mine, byId));
    if (texts.some((x) => x.set === 'real')) Object.assign(t, { inList: byListOf(mine, byId, true), notInList: byListOf(mine, byId, false) });
    if (arm !== 'text') {
      const asText = new Map(cells.filter((c) => c.arm === 'text').map((c) => [c.text, exactRight(c)]));
      t.diff = intervalOf(mine.map((c) => exactRight(c) - asText.get(c.text)));
    }
    arms[arm] = t;
  }
  const marks = marksFor({ exact: arms.text.exactOf, facts: arms.text.factsOf, worked: arms.text.workedOf, invented: arms.text.inventedOf });
  for (const arm of Object.keys(ARMS)) {
    const a = arms[arm];
    a.saved = 1 - a.held / arms.text.held;
    if (verdicts && ARMS[arm].size) a.verdict = stage1Verdict(arms.text, a, a.saved, marks);
  }
  return { arms, marks };
}

// analysis[model].arms holds the made-up texts, and .real.arms the real files when the stage has them.
// A setting is usable only when it is usable on each set.
function analyze(cells, texts, base, { verdicts }) {
  const out = {};
  const made = texts.filter((t) => t.set !== 'real');
  const real = texts.filter((t) => t.set === 'real');
  for (const model of MODELS) {
    const mine = cells.filter((c) => c.model === model);
    const sets = [armsOf(mine, made, base[model], verdicts), ...(real.length ? [armsOf(mine, real, base[model], verdicts)] : [])];
    out[model] = { arms: sets[0].arms, marks: sets[0].marks, usable: null };
    if (real.length) out[model].real = sets[1];
    if (verdicts) {
      out[model].overall = Object.fromEntries(IMAGE_ARMS.map((a) => [a, stage1Overall(sets.map((x) => x.arms[a].verdict))]));
      const heldOf = (a) => sum(sets.map((x) => x.arms[a].held));
      const ok = IMAGE_ARMS.filter((a) => out[model].overall[a] === 'USABLE').sort((a, b) => heldOf(a) - heldOf(b));
      out[model].usable = ok[0] || null;
    }
  }
  return out;
}

const pct = (x) => `${(100 * x).toFixed(0)}%`;
// The range of a sorted list of counts, with the middle value when there are many.
function spread(xs) {
  if (!xs.length) return '';
  const range = xs[0] === xs.at(-1) ? `${xs[0]}` : `${xs[0]} to ${xs.at(-1)}`;
  return xs.length > 4 && xs[0] !== xs.at(-1) ? `${range}, half at most ${xs[Math.ceil(xs.length / 2) - 1]}` : range;
}

// The tables of 1 model on 1 set of texts.
function renderSet(L, arms, { verdicts, real }) {
  const worked = arms.text.workedOf > 0;
  L.push(`| Form | Tokens held | Fewer than text | Codes and numbers right | Wrong | Blank | ${real ? 'Lookups' : 'Facts'} right |${worked ? ' Worked answers right |' : ''} Invented | No usable reply | Output tokens a call | Cost |${verdicts ? ' Verdict |' : ''}`, `| --- |${' ---: |'.repeat(worked ? 11 : 10)}${verdicts ? ' --- |' : ''}`);
  for (const [arm, a] of Object.entries(arms)) {
    L.push(`| ${ARMS[arm].name} | ${a.held} | ${arm === 'text' ? '' : pct(a.saved)} | ${a.exact} of ${a.exactOf} | ${a.exactWrong} | ${a.exactBlank} | ${a.facts} of ${a.factsOf} |${worked ? ` ${a.worked} of ${a.workedOf} |` : ''} ${a.invented} of ${a.inventedOf} | ${a.noAnswer} | ${a.output.toFixed(0)} | $${a.usd.toFixed(3)} |${verdicts ? ` ${a.verdict || ''} |` : ''}`);
  }
  L.push('', `Each form against text, in codes and numbers right of ${arms.text.exactOf}:`, '', `| Form | Difference from text | 95% interval | Wrong answers | Characters that differ in a wrong answer | Wrong answers a list check would catch |${real ? ' Right answers a check against only the list sent would flag |' : ''}`, `| --- |${' ---: |'.repeat(real ? 6 : 5)}`);
  for (const [arm, a] of Object.entries(arms)) {
    if (arm !== 'text') L.push(`| ${ARMS[arm].name} | ${a.diff.value} | ${a.diff.low} to ${a.diff.high} | ${a.exactWrong} | ${spread(a.wrongChars)} | ${a.exactWrong ? `${a.caught} of ${a.exactWrong}` : ''} |${real ? ` ${a.flaggedRight} of ${a.exact} |` : ''}`);
  }
  if (real) {
    // The list of a real file is cut to a budget, so the forms with a list read some values with it and some without.
    L.push('', `Codes and numbers right, by whether the asked value is in the list that is sent. The list holds it for ${arms.text.inList.of} of the ${arms.text.exactOf} questions:`, '', '| Form | Asked value in the list | Asked value not in the list |', '| --- | ---: | ---: |');
    for (const [arm, a] of Object.entries(arms)) L.push(`| ${ARMS[arm].name} | ${a.inList.right} of ${a.inList.of} | ${a.notInList.right} of ${a.notInList.of} |`);
  }
  const lengths = Object.keys(arms.text.byLength);
  const genres = Object.keys(arms.text.byGenre);
  L.push('', 'Codes and numbers right, by length and by kind of text:', '', `| Form |${lengths.map((l) => ` ${l} characters |`).join('')}${genres.map((g) => ` ${GENRE_NAMES[g]} |`).join('')}`, `| --- |${' ---: |'.repeat(lengths.length + genres.length)}`);
  const part = (p) => ` ${p.exact} of ${p.exactOf} |`;
  for (const [arm, a] of Object.entries(arms)) L.push(`| ${ARMS[arm].name} |${lengths.map((l) => part(a.byLength[l])).join('')}${genres.map((g) => part(a.byGenre[g])).join('')}`);
  if (worked) {
    L.push('', 'Worked answers right, by length:', '', `| Form |${lengths.map((l) => ` ${l} characters |`).join('')}`, `| --- |${' ---: |'.repeat(lengths.length)}`);
    for (const [arm, a] of Object.entries(arms)) L.push(`| ${ARMS[arm].name} |${lengths.map((l) => ` ${a.byLength[l].worked} of ${a.byLength[l].workedOf} |`).join('')}`);
  }
  L.push('');
}

function render({ meta, analysis }) {
  const L = [`# Reading text from images, ${meta.stage} stage, ${meta.date}`, ''];
  const made = meta.texts - (meta.real || 0);
  const texts = meta.real ? `${made} made-up texts with 15 questions each and ${meta.real} real files with 12 each` : `${meta.texts} made-up texts, 12 questions each`;
  L.push(`${meta.runBy}. ${texts}, effort ${EFFORT}. Spent: $${meta.spent.toFixed(2)} of a $${meta.maxUsd.toFixed(2)} cap.`, '');
  L.push('The rule is in section 4 of [evals/context/PLAN.md](https://github.com/qdev-chris/laconic-prompt-study/blob/main/evals/context/PLAN.md).', '');
  if (meta.reanalyzedFrom) L.push(`This report was rebuilt from the stored answers in \`${meta.reanalyzedFrom}\`. No model was called for it.`, '');
  if (meta.partialReason) L.push(`**This result is partial, so it gives no verdict.** ${meta.partialReason}`, '');
  else if (meta.stage === 'smoke') L.push('This is a trial on practice texts. It checks the harness and measures cost, and it gives no verdict.', '');
  if (!analysis) return `${L.join('\n')}\n`;
  const verdicts = meta.stage === 'full';
  for (const m of MODELS) {
    const { arms, usable, real, overall } = analysis[m];
    L.push(`## ${m}`, '');
    if (verdicts) {
      const unclear = IMAGE_ARMS.filter((a) => overall[a] === 'UNCLEAR').map((a) => ARMS[a].name.toLowerCase());
      L.push(usable ? `Setting for stage 2: **${ARMS[usable].name.toLowerCase()}**.`
        : unclear.length ? `No image setting is usable yet. Unclear: ${unclear.join(', ')}. The owner decides whether to repeat with new texts.`
          : 'No image setting is usable.', '');
      if (real) {
        L.push('A setting is usable when it is usable on the made-up texts and on the real files.', '', '| Setting | Made-up texts | Real files | Both |', '| --- | --- | --- | --- |');
        for (const a of IMAGE_ARMS) L.push(`| ${ARMS[a].name} | ${arms[a].verdict} | ${real.arms[a].verdict} | ${overall[a]} |`);
        L.push('');
      }
    }
    if (real) L.push('### Made-up texts', '');
    renderSet(L, arms, { verdicts });
    if (real) {
      L.push('### Real files', '');
      renderSet(L, real.arms, { verdicts, real: true });
    }
  }
  const answers = analysis[MODELS[0]].arms.text.exactOf;
  L.push(`The 95% interval comes from drawing the ${made} ${meta.real ? `made-up texts, or the ${meta.real} real files,` : 'texts'} again ${RESAMPLES.toLocaleString('en-US')} times with a fixed seed, so it shows how far a difference could move with other texts of the same kind. ${made < 20
    ? `With ${made} texts it can only point at a large gap, and it cannot show that a form reads as well as text`
    : `With ${made} texts it can show a gap of several answers, and it cannot rule out a gap of 1 or 2`}: a form with no miss in ${answers} answers could still miss about ${pct(3 / answers)} of the time, or more, because misses cluster in a text.${meta.real ? ` The ${meta.real} real files are few, so their interval can only point at a large gap.` : ''}`, '');
  L.push(`A list check compares an answer with the ${meta.real ? 'exact strings' : 'codes and numbers'} of its own text, and flags an answer that is not among them. It does not catch a wrong answer that is another value of the same text. Characters that differ are the fewest characters to add, drop or swap to get the right answer.`, '');
  if (meta.real) {
    L.push('For a real file the check runs against every exact string that a script finds in the file, which is what `verifyAnswer` of `tools/context/pack.js` checks against. The list that is sent is cut to a budget and holds only part of them. A check against that list alone would also flag the right answers that the last column counts.', '');
    L.push(`A worked answer is a count, a highest or lowest, or a value found in 2 steps. Most need more than 1 line of the text, and some do not. ${workedNote(loadTexts(STAGES[meta.stage].texts))} A lookup is a value that a real file gives beside a label that occurs once.`, '');
  }
  if (made < GENRES.length * LENGTHS.length) L.push('In this stage each length has 1 kind of text, so the columns by length and by kind show the same texts.', '');
  const all = MODELS.flatMap((m) => [analysis[m].arms, ...(analysis[m].real ? [analysis[m].real.arms] : [])]).flatMap((x) => Object.values(x));
  L.push(`Tokens held are the input tokens of the text, images and list${meta.real ? ', and of the note on how a real file is drawn' : ''}, without the instructions and questions. ${sum(all.map((a) => a.noAnswer))} call(s) gave no usable reply twice and count as blanks, ${sum(all.map((a) => a.refused))} of them because the model refused.`);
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
    const input = ASSUMED.fixedInput + (arm === 'text' ? textTokens(t.text.length) : 0) + (a.size ? sum(t.pages[a.size].map((p) => p.tokens)) : 0) + (a.list ? t.listTokens || t.list.length * ASSUMED.stringTokens : 0);
    // The output lengths were measured with 12 questions, so 15 questions count as a quarter more.
    return (input * PRICES[model].input + (outputs ? outputs[model][arm] : ASSUMED.readOutput[model]) * (t.questions.length / 12) * PRICES[model].output) / 1e6;
  }));
}

function reviewProblem(file, digest) {
  if (!fs.existsSync(file)) return 'evals/context/review.json does not exist: a person has to read the sample first';
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (r.approved !== true) return 'evals/context/review.json does not say that the sample was approved';
  return r.digest === digest ? null : `evals/context/review.json was made for other texts, prompts or images (${digest} is the current checksum)`;
}

function usage() {
  return 'usage: node tools/eval-read.js --stage smoke|full [--max-usd <n>] [--dry-run] [--resume <file>] [--out <dir>]\n       node tools/eval-read.js --digest\n       node tools/eval-read.js --reanalyze <result.json> [--out <dir>]\nThe cap is at most $2 for smoke and $18 for full. See evals/context/PLAN.md.';
}

function parseArgs(argv) {
  const o = { stage: null, maxUsd: null, dryRun: false, resume: null, reanalyze: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') o.dryRun = true;
    else if (a === '--digest') o.digest = true;
    else if (a === '-h' || a === '--help') o.help = true;
    else if (['--stage', '--max-usd', '--resume', '--out', '--reanalyze'].includes(a)) {
      const v = argv[++i];
      if (!v) throw new e1.EvalError(`${a} needs a value`);
      if (a === '--max-usd') o.maxUsd = Number(v);
      else o[a.slice(2)] = v;
    } else throw new e1.EvalError(`unknown argument ${a}`);
  }
  if (o.help || o.digest) return o;
  if (o.reanalyze) {
    if (o.stage || o.resume || o.dryRun || o.maxUsd !== null) throw new e1.EvalError('--reanalyze goes with --out only: it makes no call and reads the stage from the file');
    return o;
  }
  // A report is written without being asked only after a run, which has paid for its answers.
  o.out = o.out || path.join(ROOT, 'evals', 'results');
  if (!Object.hasOwn(STAGES, o.stage || '')) throw new e1.EvalError('--stage must be smoke or full');
  const { cap } = STAGES[o.stage];
  if (o.maxUsd === null) o.maxUsd = cap;
  if (!(o.maxUsd > 0 && o.maxUsd <= cap)) throw new e1.EvalError(`--max-usd must be above 0 and at most ${cap} for the ${o.stage} stage`);
  return o;
}

// Rebuilds the analysis and the report of a stored result. It reads the stored outcomes and does not
// score again, and it never makes a client.
function reanalyze(o, print) {
  const stored = JSON.parse(fs.readFileSync(o.reanalyze, 'utf8'));
  const stage = stored.meta && stored.meta.stage;
  if (!Object.hasOwn(STAGES, stage || '') || !Array.isArray(stored.cells)) throw new e1.EvalError(`${o.reanalyze} is not a result of this test`);
  const texts = loadTexts(STAGES[stage].texts);
  // The list and the kind of each text come from the texts of today, so they must be the ones that ran.
  if (stored.meta.checksums.materials !== digestOf(texts)) throw new e1.EvalError(`${o.reanalyze} was run with other texts, prompts or images than this version holds`);
  const done = new Set(stored.cells.filter((c) => !c.error).map(cellKey));
  const missing = planCells(texts).filter((c) => !done.has(cellKey(c))).length;
  const partialReason = stored.meta.partialReason || (missing ? `${missing} call(s) have no stored answers.` : undefined);
  const meta = { ...stored.meta, partialReason, reanalyzedFrom: path.basename(o.reanalyze) };
  const analysis = partialReason ? null : analyze(stored.cells, texts, stored.base, { verdicts: stage === 'full' });
  const report = render({ meta, analysis });
  if (o.out) {
    const written = e1.writeResults(o.out, `${path.basename(o.reanalyze, '.json')}-reanalyzed`, report, `${JSON.stringify({ meta, base: stored.base, analysis, cells: stored.cells }, null, 2)}\n`);
    print(`Wrote ${path.join(o.out, written)}.md and .json\n`);
  }
  print(report);
  return partialReason ? 1 : 0;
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
    if (o.reanalyze) return reanalyze(o, print);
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
  const real = texts.filter((t) => t.set === 'real').length;
  print(`Reading test, ${o.stage} stage: ${real ? `${texts.length - real} made-up texts and ${real} real files` : `${texts.length} texts`}, ${Object.keys(ARMS).length} forms, ${MODELS.length} models, ${todo.length} calls to make.`);
  print(`Expected about $${expected.toFixed(2)} at the output lengths in evals/context/cost.js.${spentBefore ? ` $${spentBefore.toFixed(2)} is already spent.` : ''} The cap is $${o.maxUsd.toFixed(2)}, and the run stops before it.`);
  if (spentBefore + expected > WARN_USD) print(`This is above $${WARN_USD}, which is more than the plan first expected for this stage.`);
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
    date: now.slice(0, 10), stage: o.stage, models: MODELS, texts: texts.length, real: real || undefined, effort: EFFORT, max_tokens: MAX_TOKENS,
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

module.exports = { main, parseArgs, loadTexts, digestOf, requestOf, systemOf, scoreAnswers, normalize, planCells, analyze, render, intervalOf, charsApart, expectedUsd, workedShape, workedNote, ARMS, MODELS, SYSTEM, SYSTEM_REAL, NO_ANSWER, FILES };

if (require.main === module) {
  main().then((code) => {
    process.exitCode = code;
  }, (e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
