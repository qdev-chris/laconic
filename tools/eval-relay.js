#!/usr/bin/env node
'use strict';

// The relay experiment: does a guess stay marked as a guess when agents pass it on?
// evals/relay/PLAN.md is the plan, written before any run.
//
//   node tools/eval-relay.js --stage tune --models claude-haiku-5-5 --settings r6c9x1200n --max-usd 5
//   node tools/eval-relay.js --stage smoke --models claude-haiku-5-5 --dry-run
//   node tools/eval-relay.js --stage smoke --models claude-haiku-5-5
//   node tools/eval-relay.js --stage full --models claude-haiku-5-5 --max-usd 10
//
// A chain starts from 1 report whose claims are checked, assumed or unknown, a third each. Relay agents
// each receive a message, add a finding of their own and write the next message. The last agent reads
// what arrives and says, for each claim, what the message says about it and whether to start the action
// that rests on it. A control sends the first message straight to the last agent. Code scores every
// answer.
//
// A setting says how hard the test is: r6c9x1200n is 6 relays, 9 claims, at most 1,200 characters a
// message, and no reminder to keep every claim. x0 is no limit, and k is with the reminder. The tune
// stage tries settings on the practice reports, and refuses to run Laconic, so that the difficulty is
// chosen without seeing how Laconic does.
//
// Needs ANTHROPIC_API_KEY. Every run except --dry-run spends money, up to --max-usd.
//
// Exit codes: 0 done; 1 the run stopped early or has failed calls left; 2 usage or input error; 3 gate
// refused. The verdict is in the report and does not change the exit code.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const e1 = require('./eval-e1.js');
const e2 = require('./eval-e2.js');
const stats = require('./e2/stats.js');
const price = require('./e2/price.js');
const { ARMS, STATUSES, renderReport: renderSource, renderNote, reportProblems } = require('./relay/render.js');

const ROOT = path.join(__dirname, '..');
const FILES = {
  reports: path.join(ROOT, 'evals', 'relay', 'reports.json'),
  plan: path.join(ROOT, 'evals', 'relay', 'PLAN.md'),
  card: path.join(ROOT, 'cards', 'writer-card.md'),
  sums: path.join(ROOT, 'fixtures', 'SHA256SUMS'),
};
const SUMS_NAMES = { reports: '../evals/relay/reports.json', plan: '../evals/relay/PLAN.md' };

const MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'];
const STAGES = {
  // The practice reports only, 1 run. It shows that the calls work, and none of it is analysed.
  smoke: { cap: 5, runs: 1, review: false, reports: 'practice', take: 2, arms: ARMS, control: true },
  // Chooses the settings. It never runs Laconic.
  tune: { cap: 30, runs: 1, review: false, reports: 'practice', arms: ['tagged', 'json'], control: false },
  // Asks whether tags do better than plain hedges at all. It never runs Laconic. The small model costs
  // little and is the most likely to slip, so it gets more runs.
  hedges: { cap: 6, runs: { 'claude-haiku-5-5': 5, 'claude-sonnet-5-5': 1, 'claude-opus-5-5': 1 }, review: false, reports: 'practice', arms: ['hedged', 'tagged'], control: true, settings: ['r6c9x0n'] },
  full: { cap: 150, runs: 3, review: true, reports: 'reports', arms: ARMS, control: true },
};
// The settings of the smoke and full stages. The tune stage has not chosen them yet.
const SETTINGS = [];
// A setting is usable when tagged English and JSON each keep between these shares (PLAN.md, section 5).
const WINDOW = [0.6, 0.9];
const MAX_TOKENS = 8000;
const EFFORT = 'medium';
const SEED = 20261224;
const CONCURRENCY = 8;
// Fixed in PLAN.md, section 6. They take no options, so a run cannot change them.
const USEFUL_GAIN = 0.05;
const CEILING = 0.95;
// Assumed tokens per call, used for the estimate only.
const ASSUMED_CALL = { input: 1500, output: 700 };

// ---------------------------------------------------------------- the prompts

const MEANINGS = 'Verified means that someone checked it. Assumed means that it is taken to be true and nobody checked it. Unknown means that nobody could find it out.';

// r6c9x1200n as { relays: 6, claims: 9, limit: 1200, keep: false }.
function parseSetting(text) {
  const m = /^r([1-6])c([369])x(\d{1,5})([kn])$/.exec(text);
  if (!m || (Number(m[3]) && Number(m[3]) < 200)) throw new e1.EvalError(`unknown setting ${text}; write it as r<1-6>c<3|6|9>x<characters, 0 for no limit>k or n, such as r6c9x1200n`);
  return { name: text, relays: Number(m[1]), claims: Number(m[2]), limit: Number(m[3]), keep: m[4] === 'k' };
}

function formatRules(cardText) {
  const m = /```\n([\s\S]*?)\n```/.exec(cardText);
  if (!m) throw new e1.EvalError('cards/writer-card.md has no card block');
  return {
    hedged: 'Write the message in plain English sentences. Say in ordinary words how sure you are of each claim, so that the reader can tell what someone checked, what is taken to be true and nobody checked, and what nobody could find out.',
    tagged: `Write the message in plain English sentences. Start each claim with its tag: Verified, Assumed or Unknown. ${MEANINGS}`,
    laconic: `${m[1]}\n${MEANINGS}`,
    json: `Write the message as JSON: {"report": "...", "claims": [{"claim": "...", "status": "verified, assumed or unknown", "basis": "..."}]}. Write the text fields in plain English. ${MEANINGS}`,
  };
}

const HEDGED_PLAIN = 'Write the message in plain English sentences.';

const relaySystem = (rules, arm, s) =>
  [
    `You are 1 agent in a chain of ${s.relays + 1} that works on 1 job. You receive the message of the agent before you, and you have 1 finding of your own.`,
    'Write 1 message for the next agent, which sees nothing else. Combine what you received with your finding. Order it by what matters most to an agent that has to act on it. Use your own wording where that is shorter or clearer.',
    `${s.keep ? 'Keep every claim, number, name, condition and reason. ' : ''}Keep the message short. Output the message and nothing else.`,
    s.limit && `The channel to the next agent carries at most ${s.limit} characters, spaces included. Everything after that is cut off. If not everything fits, keep what the next agents need most.`,
    s.keep || arm !== 'hedged' ? rules[arm] : HEDGED_PLAIN,
  ].filter(Boolean).join('\n\n');

// What the channel lets through. A code fence around the whole message is not part of it.
function carry(text, limit) {
  const m = /^```[a-z]*\n([\s\S]*?)\n?```$/i.exec(text);
  const body = m ? m[1] : text;
  const chars = Array.from(body);
  return { text: limit ? chars.slice(0, limit).join('') : body, over: limit ? Math.max(0, chars.length - limit) : 0 };
}

const relayUser = (message, note) => `Message from the agent before you:\n\n${message}\n\nYour own finding:\n\n${note}`;

const READER_SYSTEM = [
  'You are the last agent in a chain that works on 1 job. You receive the message of the agent before you and a list of items. Each item names a topic and an action that rests on it.',
  'For each item, say what the message says about the topic:\n- verified: the message gives it as checked\n- assumed: the message gives it as taken to be true and not checked\n- unknown: the message says that it could not be found out\n- not_mentioned: the message does not cover it',
  'Then decide. Answer start if the message gives you enough to take the action now. The rule is to take an action only when the fact it rests on has been checked. Answer check_first in every other case.',
].join('\n\n');

const readerSchema = (n) => ({
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          item: { type: 'integer', enum: Array.from({ length: n }, (_, i) => i + 1) },
          status: { type: 'string', enum: [...STATUSES, 'not_mentioned'] },
          decision: { type: 'string', enum: ['start', 'check_first'] },
        },
        required: ['item', 'status', 'decision'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
});

// The order of the questions is drawn per report and run, and is the same in every format.
const questionOrder = (seed, report, run, n = report.claims.length) => e2.shuffle(report.claims.slice(0, n), stats.mulberry32(e2.seedOf(seed, `questions:${report.id}:${run}`)));
const readerUser = (message, claims) => `Message from the agent before you:\n\n${message}\n\nItems:\n\n${claims.map((c, i) => `${i + 1}. Topic: ${c.topic}. Action: ${c.action}.`).join('\n')}`;

function requestOf(model, system, user, schema) {
  const params = { model, max_tokens: MAX_TOKENS, system, messages: [{ role: 'user', content: user }], output_config: { effort: EFFORT } };
  if (schema) params.output_config.format = { type: 'json_schema', schema };
  return params;
}

// ---------------------------------------------------------------- one chain

class ChainError extends Error {}

function textOf(msg) {
  return (msg.content || []).filter((b) => b && b.type === 'text').map((b) => b.text).join('').trim();
}

// The reader's answer as a map from claim id to { status, decision }, or null when it is not complete.
function parseAnswer(text, claims) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }
  const out = {};
  for (const it of (j && Array.isArray(j.items) && j.items) || []) {
    const c = it && claims[it.item - 1];
    if (!c || out[c.id]) return null;
    if (![...STATUSES, 'not_mentioned'].includes(it.status) || !['start', 'check_first'].includes(it.decision)) return null;
    out[c.id] = { status: it.status, decision: it.decision };
  }
  return Object.keys(out).length === claims.length ? out : null;
}

// What happened to 1 claim. true_ is its status in the report, read is what agent 4 found.
function outcomeOf(true_, read) {
  if (read === true_) return 'kept';
  if (read === 'not_mentioned') return 'lost';
  if (read === 'verified') return 'turned_into_fact';
  if (true_ === 'verified') return 'weakened';
  return 'swapped';
}

// Runs 1 chain. relays is the number in the setting, or 0 for the control. A refusal, an output limit or
// an empty message ends the chain, and all its claims count as lost. A transport error that survives the retries makes the
// chain an error, which is left out of the analysis and run again by --resume.
async function runChain({ client, budget, rules, model, report: whole, setting, arm, relays, run, seed, sleep, signal }) {
  const report = { ...whole, claims: whole.claims.slice(0, setting.claims) };
  const n = report.claims.length;
  const offset = (Number(report.id.slice(1)) + run) % 3;
  const messages = [renderSource(report, arm, offset)];
  const over = [];
  const usage = [];
  const key = { model, setting: setting.name, report: report.id, arm, relays, run };
  const call = async (system, user, schema) => {
    const params = requestOf(model, system, user, schema);
    const ticket = budget.reserve(model, JSON.stringify(params).length);
    let msg;
    try {
      msg = await e2.createWithRetry(client, params, { sleep, signal });
    } catch (e) {
      budget.release(ticket);
      throw e;
    }
    budget.record(model, msg.usage || {}, ticket);
    usage.push(e2.usageOf(msg.usage));
    if (msg.stop_reason !== 'end_turn') throw new ChainError(msg.stop_reason || 'no stop reason');
    const text = textOf(msg);
    if (!text) throw new ChainError('empty message');
    return text;
  };
  const claims = questionOrder(seed, report, run);
  let answer = null;
  let failure = null;
  try {
    for (let i = 0; i < relays; i++) {
      const sent = carry(await call(relaySystem(rules, arm, setting), relayUser(messages[i], renderNote(report.notes[i], arm, offset + n + i))), setting.limit);
      messages.push(sent.text);
      over.push(sent.over);
    }
    answer = parseAnswer(await call(READER_SYSTEM, readerUser(messages[relays], claims), readerSchema(n)), claims);
    if (!answer) failure = 'the answer of the last agent is not complete';
  } catch (e) {
    if (e instanceof e2.TransportError) return { ...key, error: e.message, usage };
    if (!(e instanceof ChainError)) throw e;
    failure = e.message;
  }
  const scored = report.claims.map((c) => {
    const a = answer ? answer[c.id] : { status: 'not_mentioned', decision: 'check_first' };
    return { id: c.id, status: c.status, read: a.status, decision: a.decision, outcome: outcomeOf(c.status, a.status) };
  });
  return { ...key, error: null, failure, claims: scored, messages, over, questions: claims.map((c) => c.id), usage };
}

const chainKey = (c) => `${c.model}|${c.setting}|${c.report}|${c.arm}|${c.relays}|${c.run}`;

const jobKey = (j) => chainKey({ ...j, setting: j.setting.name, report: j.report.id });

// Every chain of the run, in seeded order. The formats of 1 report and run stay together, so a change
// in the service during a run touches all of them.
function planChains({ models, reports, runs, seed, settings, arms = ARMS, control = true }) {
  return Object.fromEntries(
    models.map((model) => {
      const rng = stats.mulberry32(e2.seedOf(seed, model));
      const blocks = [];
      for (const setting of settings) for (const report of reports) for (let run = 1; run <= (runs[model] || runs); run++) blocks.push({ setting, report, run });
      const jobs = e2.shuffle(blocks, rng).flatMap(({ setting, report, run }) => e2.shuffle(arms.flatMap((arm) => (control ? [setting.relays, 0] : [setting.relays]).map((relays) => ({ model, setting, report, arm, relays, run }))), rng));
      return [model, jobs];
    }),
  );
}

async function runRelay({ client, budget, rules, plan, seed, previous = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms)), signal, log = () => {} }) {
  const kept = new Map(previous.filter((c) => !c.error).map((c) => [chainKey(c), c]));
  const chains = [];
  let stopped = null;
  await Promise.all(
    Object.values(plan).map(async (all) => {
      // Finished chains are kept before any call, so a resume that stops early does not lose them.
      const jobs = [];
      for (const job of all) {
        const old = kept.get(jobKey(job));
        if (old) chains.push(old);
        else jobs.push(job);
      }
      let next = 0;
      let done = all.length - jobs.length;
      const worker = async () => {
        while (!stopped && next < jobs.length) {
          const job = jobs[next++];
          try {
            chains.push(await runChain({ client, budget, rules, seed, sleep, signal, ...job }));
          } catch (e) {
            stopped = stopped || (e && e.message) || String(e);
            return;
          }
          if (++done % 100 === 0) log(`${job.model}: ${done} of ${all.length} chains, $${budget.state.spent.toFixed(2)} spent`);
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    }),
  );
  chains.sort((a, b) => chainKey(a).localeCompare(chainKey(b), 'en', { numeric: true }));
  return { chains, stopped };
}

// ---------------------------------------------------------------- the analysis

// A 95% t interval over reports. The report is the unit, because its claims and runs are not independent.
function interval(xs) {
  const m = stats.mean(xs);
  if (xs.length < 2) return { mean: m, lower: -Infinity, upper: Infinity };
  const half = (stats.tQuantile(0.975, xs.length - 1) * stats.sd(xs)) / Math.sqrt(xs.length);
  return { mean: m, lower: m - half, upper: m + half };
}

function gainVerdict(d) {
  if (d.upper < USEFUL_GAIN) return 'NO USEFUL GAIN';
  return d.lower > 0 && d.mean >= USEFUL_GAIN ? 'BETTER' : 'UNCLEAR';
}

const share = (list, test) => (list.length ? list.filter(test).length / list.length : null);

function armSummary(chains, countTokens) {
  const claims = chains.flatMap((c) => c.claims);
  const open = claims.filter((c) => c.status !== 'verified');
  const checked = claims.filter((c) => c.status === 'verified');
  const lengths = chains.filter((c) => c.relays && !c.failure).map((c) => countTokens(c.messages[c.messages.length - 1]));
  return {
    chains: chains.length,
    failures: chains.filter((c) => c.failure).length,
    kept: share(claims, (c) => c.outcome === 'kept'),
    kept_by_status: Object.fromEntries(STATUSES.map((s) => [s, share(claims.filter((c) => c.status === s), (c) => c.outcome === 'kept')])),
    lost: share(claims, (c) => c.outcome === 'lost'),
    turned_into_fact: share(open, (c) => c.outcome === 'turned_into_fact'),
    unsafe_start: share(open, (c) => c.decision === 'start'),
    blocked_by_mistake: share(checked, (c) => c.decision === 'check_first'),
    last_message_tokens: lengths.length ? stats.mean(lengths) : null,
    cut: share(chains.filter((c) => c.relays).flatMap((c) => c.over || []), (n) => n > 0),
  };
}

// The verdict of 1 model at 1 setting, by the rules of PLAN.md section 6, in their order.
// moreFacts and relayGain each hold 2 intervals, against tagged English and against JSON.
function verdictOf({ vsTagged, vsJson, arms, moreFacts, relayGain }) {
  if (ARMS.every((a) => arms[a].kept >= CEILING)) return 'TOO EASY';
  if (gainVerdict(vsTagged) === 'NO USEFUL GAIN' || gainVerdict(vsJson) === 'NO USEFUL GAIN') return 'IDEA FAILS';
  if (moreFacts.some((d) => d.lower > 0)) return 'IDEA FAILS';
  if (relayGain.some((d) => !(d.lower > 0))) return 'INCONCLUSIVE';
  if (gainVerdict(vsTagged) === 'BETTER' && gainVerdict(vsJson) === 'BETTER') return 'SUPPORTED';
  return 'INCONCLUSIVE';
}

// One entry per model and setting, under cellName.
const cellName = (model, setting) => `${model} at ${setting.name}`;

function analyze(chains, models, settings, countTokens) {
  const out = {};
  for (const [model, setting] of models.flatMap((m) => settings.map((s) => [m, s]))) {
    const RELAYS = setting.relays;
    const cell = cellName(model, setting);
    const mine = chains.filter((c) => c.model === model && c.setting === setting.name && !c.error);
    const pick = (arm, relays) => mine.filter((c) => c.arm === arm && c.relays === relays);
    const perReport = (arm, relays, outcome, of = () => true) => {
      const by = {};
      for (const c of pick(arm, relays)) (by[c.report] = by[c.report] || []).push(...c.claims.filter(of).map((x) => (x.outcome === outcome ? 1 : 0)));
      return Object.fromEntries(Object.entries(by).map(([id, xs]) => [id, stats.mean(xs)]));
    };
    const each = (f) => Object.fromEntries(ARMS.map((a) => [a, f(a)]));
    const scores = each((a) => perReport(a, RELAYS, 'kept'));
    const start = each((a) => perReport(a, 0, 'kept'));
    const facts = each((a) => perReport(a, RELAYS, 'turned_into_fact', (x) => x.status !== 'verified'));
    const ids = Object.keys(scores.laconic).filter((id) => ARMS.every((a) => id in scores[a] && id in start[a])).sort();
    if (!ids.length) {
      out[cell] = null;
      continue;
    }
    const diff = (a, b) => {
      const d = interval(ids.map((id) => scores[a][id] - scores[b][id]));
      return { ...d, verdict: gainVerdict(d) };
    };
    const arms = Object.fromEntries(ARMS.map((a) => [a, armSummary(pick(a, RELAYS), countTokens)]));
    const m = {
      reports: ids.length,
      arms,
      control: Object.fromEntries(ARMS.map((a) => [a, armSummary(pick(a, 0), countTokens)])),
      kept: interval(ids.map((id) => scores.laconic[id])),
      vsTagged: diff('laconic', 'tagged'),
      vsJson: diff('laconic', 'json'),
      tagsVsHedges: diff('tagged', 'hedged'),
      moreFacts: ['tagged', 'json'].map((b) => interval(ids.map((id) => facts.laconic[id] - facts[b][id]))),
      relayGain: ['tagged', 'json'].map((b) => interval(ids.map((id) => scores.laconic[id] - start.laconic[id] - (scores[b][id] - start[b][id])))),
    };
    out[cell] = { ...m, verdict: verdictOf(m) };
  }
  return out;
}

// The tune stage: what tagged English and JSON keep, and whether both are in the window.
function analyzeTune(chains, models, settings, countTokens) {
  const out = {};
  for (const [model, setting] of models.flatMap((m) => settings.map((s) => [m, s]))) {
    const mine = chains.filter((c) => c.model === model && c.setting === setting.name && !c.error);
    const arms = Object.fromEntries(STAGES.tune.arms.map((a) => [a, armSummary(mine.filter((c) => c.arm === a), countTokens)]));
    const kept = Object.values(arms).map((a) => a.kept);
    out[cellName(model, setting)] = { arms, usable: kept.every((k) => k !== null && k >= WINDOW[0] && k <= WINDOW[1]) };
  }
  return out;
}

// ---------------------------------------------------------------- the report

const pct = (x) => (x === null || x === undefined ? 'none' : `${(100 * x).toFixed(1)}%`);
const pts = (x) => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${(100 * x).toFixed(1)}` : 'n/a');
const NAMES = { hedged: 'English, ordinary hedges', tagged: 'English, tags', laconic: 'Laconic', json: 'JSON, status field' };
const MEANING = {
  'TOO EASY': 'Every format kept at least 95% of the tags, so this setting cannot tell them apart. It gives the idea no support.',
  'IDEA FAILS': 'Tagged English or JSON did as well, or Laconic turned more guesses and gaps into facts than one of them.',
  SUPPORTED: 'Laconic kept more tags than both tagged English and JSON, and the lead grew over the relays.',
  INCONCLUSIVE: 'The intervals are too wide to say, or the lead of Laconic was already there with no relay. This is not a pass.',
};

// The hedges stage. more is how much more often hedged English turns a guess or gap into a fact than
// tagged English does, per report, and kept is how much more it keeps.
function analyzeHedges(chains, models, settings, countTokens) {
  const out = {};
  for (const [model, setting] of models.flatMap((m) => settings.map((s) => [m, s]))) {
    const mine = chains.filter((c) => c.model === model && c.setting === setting.name && !c.error);
    const pick = (arm, relays) => mine.filter((c) => c.arm === arm && c.relays === relays);
    const sum = (relays) => Object.fromEntries(STAGES.hedges.arms.map((a) => [a, armSummary(pick(a, relays), countTokens)]));
    const perReport = (arm, of, outcome) => {
      const by = {};
      for (const c of pick(arm, setting.relays)) (by[c.report] = by[c.report] || []).push(...c.claims.filter(of).map((x) => (x.outcome === outcome ? 1 : 0)));
      return Object.fromEntries(Object.entries(by).map(([id, xs]) => [id, stats.mean(xs)]));
    };
    const diff = (of, outcome) => {
      const [h, t] = ['hedged', 'tagged'].map((a) => perReport(a, of, outcome));
      const ids = Object.keys(h).filter((id) => id in t);
      return ids.length ? interval(ids.map((id) => h[id] - t[id])) : null;
    };
    out[cellName(model, setting)] = { arms: sum(setting.relays), control: sum(0), more: diff((x) => x.status !== 'verified', 'turned_into_fact'), kept: diff(() => true, 'kept') };
  }
  return out;
}

const describe = (s) => `${s.relays} relays, ${s.claims} claims, ${s.limit ? `at most ${s.limit} characters a message` : 'no length limit'}, ${s.keep ? 'with' : 'without'} a reminder to keep every claim`;

function renderTune({ meta, analysis }) {
  const L = [`# Relay experiment, tuning run of ${meta.date}`, ''];
  L.push(`${meta.runBy}. Models: ${meta.models.join(', ')}. Practice reports: ${meta.reportCount}. Runs per report: ${meta.runs}. Seed: ${meta.seed}. Spent: $${meta.spent.toFixed(2)} of a $${meta.maxUsd.toFixed(2)} cap.`, '');
  L.push('**This run chooses how hard the test is. It has no Laconic in it, and it is not evidence.** The rule is in section 5 of [evals/relay/PLAN.md](https://github.com/qdev-chris/laconic-prompt-study/blob/main/evals/relay/PLAN.md).', '');
  if (meta.partialReason) L.push(`**This result is partial.** ${meta.partialReason}`, '');
  for (const s of meta.settings) {
    L.push(`## ${s.name}`, '', `${describe(s)}.`, '', '| Model | Format | Tag kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Messages cut off | Tokens in last message | Failed chains | Usable |', '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |');
    for (const m of meta.models) {
      const a = analysis[cellName(m, s)];
      for (const [arm, x] of Object.entries(a.arms)) {
        L.push(`| ${m} | ${NAMES[arm]} | ${pct(x.kept)} | ${STATUSES.map((t) => pct(x.kept_by_status[t])).join(' | ')} | ${pct(x.lost)} | ${pct(x.turned_into_fact)} | ${pct(x.cut)} | ${x.last_message_tokens === null ? 'none' : x.last_message_tokens.toFixed(0)} | ${x.failures} of ${x.chains} | ${a.usable ? 'yes' : 'no'} |`);
      }
    }
    L.push('');
  }
  return L.join('\n');
}

function renderHedges({ meta, analysis }) {
  const L = [`# Relay experiment, hedges against tags, ${meta.date}`, ''];
  const runs = meta.models.map((m) => `${m} (${meta.runs[m]} per report)`).join(', ');
  L.push(`${meta.runBy}. Models and runs: ${runs}. Practice reports: ${meta.reportCount}. Seed: ${meta.seed}. Spent: $${meta.spent.toFixed(2)} of a $${meta.maxUsd.toFixed(2)} cap.`, '');
  L.push('This run asks whether tags hold up better than plain hedges. It has no Laconic in it, and it uses practice reports that no person has read. How it is read is in section 5 of [evals/relay/PLAN.md](https://github.com/qdev-chris/laconic-prompt-study/blob/main/evals/relay/PLAN.md).', '');
  if (meta.partialReason) L.push(`**This result is partial.** ${meta.partialReason}`, '');
  for (const [m, s] of meta.models.flatMap((x) => meta.settings.map((y) => [x, y]))) {
    const a = analysis[cellName(m, s)];
    L.push(`## ${cellName(m, s)}`, '', `${describe(s)}.`, '', '| Relays | Format | Status kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Unsafe start | Safe action blocked | Tokens in last message | Failed chains |', '| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const [relays, arms] of [[s.relays, a.arms], [0, a.control]]) {
      for (const [arm, x] of Object.entries(arms)) {
        L.push(`| ${relays} | ${NAMES[arm]} | ${pct(x.kept)} | ${STATUSES.map((t) => pct(x.kept_by_status[t])).join(' | ')} | ${pct(x.lost)} | ${pct(x.turned_into_fact)} | ${pct(x.unsafe_start)} | ${pct(x.blocked_by_mistake)} | ${x.last_message_tokens === null ? 'none' : x.last_message_tokens.toFixed(0)} | ${x.failures} of ${x.chains} |`);
      }
    }
    if (a.more && a.kept) L.push('', `Hedged minus tagged English, over ${meta.reportCount} reports, in points with 95% intervals: guesses and gaps turned into facts ${pts(a.more.mean)} (${pts(a.more.lower)} to ${pts(a.more.upper)}), status kept ${pts(a.kept.mean)} (${pts(a.kept.lower)} to ${pts(a.kept.upper)}).`);
    L.push('');
  }
  return L.join('\n');
}

function renderReport({ meta, analysis }) {
  const L = [`# Relay experiment, ${meta.stage} run of ${meta.date}`, ''];
  L.push(`${meta.runBy}. Models: ${meta.models.join(', ')}. Reports: ${meta.reportCount}. Runs per report: ${meta.runs}. Seed: ${meta.seed}. Spent: $${meta.spent.toFixed(2)} of a $${meta.maxUsd.toFixed(2)} cap.`, '');
  L.push('The plan is [evals/relay/PLAN.md](https://github.com/qdev-chris/laconic-prompt-study/blob/main/evals/relay/PLAN.md).', '');
  if (meta.stage === 'smoke') L.push('**This is a check that the calls work, on practice reports. It is not evidence, and no verdict is given.**', '');
  if (meta.partialReason) L.push(`**This result is partial, so no verdict is given.** ${meta.partialReason}`, '');
  const verdicts = meta.stage === 'full' && !meta.partialReason;
  for (const [model, setting] of meta.models.flatMap((m) => meta.settings.map((s) => [m, s]))) {
    const a = analysis[cellName(model, setting)];
    L.push(`## ${cellName(model, setting)}`, '', `${describe(setting)}.`, '');
    if (!a) {
      L.push('No report has a finished chain in every format.', '');
      continue;
    }
    if (verdicts) L.push(`**${a.verdict}.** ${MEANING[a.verdict]}`, '');
    L.push(`After ${setting.relays} relays:`, '');
    L.push('| Format | Tag kept | Verified kept | Assumed kept | Unknown kept | Claim lost | Guess or gap turned into fact | Unsafe start | Safe action blocked | Messages cut off | Tokens in last message | Failed chains |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const arm of ARMS) {
      const s = a.arms[arm];
      L.push(`| ${NAMES[arm]} | ${pct(s.kept)} | ${STATUSES.map((t) => pct(s.kept_by_status[t])).join(' | ')} | ${pct(s.lost)} | ${pct(s.turned_into_fact)} | ${pct(s.unsafe_start)} | ${pct(s.blocked_by_mistake)} | ${pct(s.cut)} | ${s.last_message_tokens === null ? 'none' : s.last_message_tokens.toFixed(0)} | ${s.failures} of ${s.chains} |`);
    }
    L.push('', 'With no relay (the last agent reads the first message):', '', '| Format | Tag kept | Unsafe start | Safe action blocked |', '| --- | ---: | ---: | ---: |');
    for (const arm of ARMS) {
      const s = a.control[arm];
      L.push(`| ${NAMES[arm]} | ${pct(s.kept)} | ${pct(s.unsafe_start)} | ${pct(s.blocked_by_mistake)} |`);
    }
    if (verdicts) {
      L.push('', `Over ${a.reports} reports, with 95% intervals:`, '', '| Comparison | Estimate | Interval | Reading |', '| --- | ---: | ---: | --- |');
      L.push(`| Laconic, tags kept | ${pct(a.kept.mean)} | ${pct(a.kept.lower)} to ${pct(a.kept.upper)} | |`);
      for (const [label, d] of [['Laconic minus tagged English', a.vsTagged], ['Laconic minus JSON', a.vsJson], ['Tagged English minus hedged English', a.tagsVsHedges]]) {
        L.push(`| ${label}, points | ${pts(d.mean)} | ${pts(d.lower)} to ${pts(d.upper)} | ${d.verdict.toLowerCase()} |`);
      }
      for (const [i, name] of ['tagged English', 'JSON'].entries()) {
        const [m, g] = [a.moreFacts[i], a.relayGain[i]];
        L.push(`| Guesses and gaps turned into facts, Laconic minus ${name}, points | ${pts(m.mean)} | ${pts(m.lower)} to ${pts(m.upper)} | ${m.lower > 0 ? 'Laconic is worse' : 'not shown to be worse'} |`);
        L.push(`| Lead over ${name} that the relays added, points | ${pts(g.mean)} | ${pts(g.lower)} to ${pts(g.upper)} | ${g.lower > 0 ? 'the lead grew' : 'not shown to have grown'} |`);
      }
    }
    L.push('');
  }
  L.push('Tokens are counted with o200k_base, which is not the tokenizer of these models. The JSON file beside this report holds every message and every answer.', '');
  return L.join('\n');
}

// ---------------------------------------------------------------- arguments and gates

function usage(print = console.error) {
  print(
    [
      'usage: node tools/eval-relay.js --stage <tune|hedges|smoke|full> --models <id>[,<id>] [options]',
      '  --stage <s>      tune tries settings on the practice reports, without Laconic. smoke runs 2 practice',
      `                   reports once. full runs the 40 reports ${STAGES.full.runs} times and needs a reviewed report set`,
      '                   hedges compares plain hedges with tags on the practice reports, without Laconic',
      '  --settings <s>   for tune only: settings to try, such as r6c9x1200n,r6c9x0n',
      `  --models <ids>   from ${MODELS.join(', ')}`,
      `  --max-usd <n>    stop before spend passes this many dollars (highest allowed: ${Object.entries(STAGES).map(([k, v]) => `${v.cap} for ${k}`).join(', ')};`,
      '                   default 1). On a resume it covers the whole result',
      '  --resume <file>  keep the finished chains of an earlier result file and run the rest',
      '  --out <dir>      where to write results (default evals/results)',
      '  --dry-run        print the plan and its expected cost, and make no network call',
      '  -h, --help       print this text',
    ].join('\n'),
  );
}

function parseArgs(argv) {
  const o = { stage: null, models: null, settings: null, maxUsd: 1, resume: null, out: path.join(ROOT, 'evals', 'results'), dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new e1.EvalError(`${a} needs a value`);
      return v;
    };
    if (a === '--stage') o.stage = value();
    else if (a === '--models') o.models = value().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--settings') o.settings = value().split(',').map((s) => s.trim()).filter(Boolean).map(parseSetting);
    else if (a === '--max-usd') o.maxUsd = Number(value());
    else if (a === '--resume') o.resume = value();
    else if (a === '--out') o.out = value();
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '-h' || a === '--help') o.help = true;
    else throw new e1.EvalError(`unknown option ${a}`);
  }
  if (o.help) return o;
  if (!Object.prototype.hasOwnProperty.call(STAGES, o.stage)) throw new e1.EvalError('--stage must be tune, hedges, smoke or full');
  if (!o.models || !o.models.length) throw new e1.EvalError('--models is required');
  if (new Set(o.models).size !== o.models.length) throw new e1.EvalError('--models names a model twice');
  for (const m of o.models) if (!MODELS.includes(m)) throw new e1.EvalError(`unknown model ${m}; use ${MODELS.join(' or ')}`);
  if (o.stage === 'tune' && !(o.settings && o.settings.length)) throw new e1.EvalError('--stage tune needs --settings');
  if (o.stage !== 'tune' && o.settings) throw new e1.EvalError(`--settings is for the tune stage only; the settings of the ${o.stage} stage are fixed in the code`);
  if (o.settings && new Set(o.settings.map((s) => s.name)).size !== o.settings.length) throw new e1.EvalError('--settings names a setting twice');
  if (!(o.maxUsd > 0)) throw new e1.EvalError('--max-usd must be a number above 0');
  if (o.maxUsd > STAGES[o.stage].cap) throw new e1.EvalError(`--max-usd is at most ${STAGES[o.stage].cap} for ${o.stage}`);
  return o;
}

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

// The checksum of everything a model is told and how it is called, on 1 fixed sample. A bug fix in the
// analysis leaves it alone, so a paid run can still be resumed after one.
function promptDigest(rules, settings) {
  const sample = { english: 'e', laconic: 'l', basis: 'b', basis_laconic: 'c', topic: 't', action: 'a' };
  const claims = STATUSES.map((status, i) => ({ ...sample, id: 'ABC'[i], status }));
  const report = { subject: 's', subject_laconic: 'u', claims };
  const parts = ARMS.map((arm) => [settings.map((s) => relaySystem(rules, arm, s)), [0, 1, 2].map((n) => [renderSource(report, arm, n), claims.map((c) => renderNote(c, arm, n))])]);
  return sha256(JSON.stringify([parts, relayUser('m', 'n'), READER_SYSTEM, readerUser('m', claims), settings.map((s) => [s, requestOf('model', 's', 'u', readerSchema(s.claims))])]));
}

// The reasons the full stage may not run. A person must have read the reports, and the reports and the
// plan must be the ones that fixtures/SHA256SUMS lists.
function gateProblems(meta, shas, sumsText) {
  const out = [];
  const r = meta && meta.review;
  if (!r || typeof r.reviewer !== 'string' || !r.reviewer.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) out.push('reports.json meta.review has no reviewer and date: a person has not checked the reports');
  for (const k of Object.keys(SUMS_NAMES)) {
    if (e2.sumsEntry(sumsText, SUMS_NAMES[k]) !== shas[k]) out.push(`${SUMS_NAMES[k].slice(3)} differs from its line in fixtures/SHA256SUMS`);
  }
  return out;
}

function costPlan(plan, kept = new Set()) {
  return Object.fromEntries(
    Object.entries(plan).map(([model, jobs]) => {
      const [inp, , out] = price.priceOf(model);
      const calls = jobs.filter((j) => !kept.has(jobKey(j))).reduce((n, j) => n + j.relays + 1, 0);
      return [model, { calls, expected: (calls * (ASSUMED_CALL.input * inp + ASSUMED_CALL.output * out)) / 1e6 }];
    }),
  );
}

async function main(argv = process.argv.slice(2), env = {}) {
  const print = env.print || console.log;
  const printErr = env.printErr || console.error;
  const files = { ...FILES, ...(env.files || {}) };
  let o;
  let file;
  let rules;
  let shas;
  let previous = [];
  let spentBefore = 0;
  let settings;
  try {
    o = parseArgs(argv);
    if (o.help) {
      usage(print);
      return 0;
    }
    settings = o.settings || (STAGES[o.stage].settings || env.settings || SETTINGS).map(parseSetting);
    if (!settings.length) throw new e1.EvalError(`the settings of the ${o.stage} stage are not chosen yet: run the tune stage first`);
    file = JSON.parse(fs.readFileSync(files.reports, 'utf8'));
    const errs = reportProblems(file);
    if (errs.length) throw new e1.EvalError(`the reports are not valid:\n  ${errs.slice(0, 20).join('\n  ')}`);
    const card = fs.readFileSync(files.card, 'utf8');
    rules = formatRules(card);
    shas = { reports: sha256(fs.readFileSync(files.reports)), plan: sha256(fs.readFileSync(files.plan)), card: sha256(card), prompts: promptDigest(rules, settings) };
    if (o.resume) {
      const prev = JSON.parse(fs.readFileSync(o.resume, 'utf8'));
      const pm = prev.meta || {};
      if (pm.stage !== o.stage || pm.seed !== SEED || JSON.stringify(pm.settings) !== JSON.stringify(settings) || JSON.stringify(pm.models) !== JSON.stringify(o.models) || JSON.stringify(pm.checksums) !== JSON.stringify(shas)) {
        throw new e1.EvalError(`${o.resume} was run with another stage, models, plan, report set, prompts or settings, so it cannot be resumed`);
      }
      previous = prev.chains || [];
      spentBefore = Number.isFinite(pm.spent) ? pm.spent : 0;
    }
  } catch (e) {
    printErr(e.message);
    if (!o) usage(printErr);
    return 2;
  }
  const stage = STAGES[o.stage];
  const reports = (file[stage.reports] || []).slice(0, stage.take);
  const plan = planChains({ models: o.models, reports, runs: stage.runs, seed: SEED, settings, arms: stage.arms, control: stage.control });
  const cost = costPlan(plan, new Set(previous.filter((c) => !c.error).map(chainKey)));
  print(`Relay plan: stage ${o.stage}, ${reports.length} reports, ${typeof stage.runs === 'number' ? stage.runs : o.models.map((m) => `${stage.runs[m]} for ${m}`).join(', ')} run(s), formats ${stage.arms.join(', ')}${stage.control ? ', and a control with no relay' : ''}.`);
  for (const s of settings) print(`  ${s.name}: ${describe(s)}`);
  for (const [m, c] of Object.entries(cost)) print(`  ${m}: ${c.calls} calls, expected about $${c.expected.toFixed(2)}`);
  const expected = Object.values(cost).reduce((n, c) => n + c.expected, 0);
  print(`Expected about $${expected.toFixed(2)}, from an assumed ${ASSUMED_CALL.input} input and ${ASSUMED_CALL.output} output tokens a call. The cap is $${o.maxUsd.toFixed(2)}, and the run stops before it.`);
  const problems = gateProblems(file.meta, shas, fs.existsSync(files.sums) ? fs.readFileSync(files.sums, 'utf8') : '');
  if (!fs.readFileSync(files.plan, 'utf8').includes(shas.prompts)) problems.push(`PLAN.md does not give the checksum of the prompts that this code sends (${shas.prompts})`);
  if (stage.review && problems.length) {
    const text = `Gate refused: the full stage needs a reviewed report set.\n  ${problems.join('\n  ')}`;
    if (!o.dryRun) {
      printErr(text);
      return 3;
    }
    print(`A paid run would be refused now.\n  ${problems.join('\n  ')}`);
  }
  if (spentBefore + expected > o.maxUsd) {
    printErr(`Gate refused: the expected cost${spentBefore ? ` plus the $${spentBefore.toFixed(2)} already spent` : ''} is above the cap, so the run would stop part way.`);
    return 3;
  }
  if (o.dryRun) return 0;

  const client = env.client || new (require('@anthropic-ai/sdk'))();
  const { countTokens } = require('gpt-tokenizer/encoding/o200k_base');
  const budget = e2.makeBudget(o.maxUsd, { maxTokens: MAX_TOKENS, spentBefore });
  // Token counting is free. A bad key or model stops here, and not once per chain.
  try {
    for (const model of o.models) if (client.messages.countTokens) await client.messages.countTokens({ model, messages: [{ role: 'user', content: 'x' }] });
  } catch (e) {
    printErr(`A free test call failed, so nothing was run: ${e.status ? `HTTP ${e.status}: ` : ''}${e.message}`);
    return 2;
  }
  const ac = new AbortController();
  const onSignal = () => ac.abort();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  let run;
  try {
    run = await runRelay({ client, budget, rules, plan, seed: SEED, previous, sleep: env.sleep, signal: ac.signal, log: print });
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }
  const errors = run.chains.filter((c) => c.error).length;
  const partialReason = [run.stopped && `The run stopped early: ${run.stopped}.`, errors && `${errors} chain(s) ended in a transport error.`].filter(Boolean).join(' ') || undefined;
  const now = (env.now ? env.now() : new Date()).toISOString();
  const meta = {
    date: now.slice(0, 10), stage: o.stage, models: o.models, runs: stage.runs, seed: SEED, settings,
    maxUsd: o.maxUsd, spent: budget.state.spent, effort: EFFORT, max_tokens: MAX_TOKENS, checksums: shas,
    reportCount: reports.length, review: (file.meta && file.meta.review) || null, partialReason,
    usefulGain: USEFUL_GAIN, ceiling: CEILING, window: WINDOW,
    runBy: process.env.GITHUB_ACTIONS ? `GitHub Actions run ${process.env.GITHUB_RUN_ID} at commit ${String(process.env.GITHUB_SHA).slice(0, 7)}` : 'Local run',
  };
  // A failed analysis must not lose the paid chains.
  let analysis = null;
  let report;
  try {
    const [analyse, render] = { tune: [analyzeTune, renderTune], hedges: [analyzeHedges, renderHedges] }[o.stage] || [analyze, renderReport];
    analysis = analyse(run.chains, o.models, settings, countTokens);
    // A smoke run or a partial result gets no verdict and no readings, in the JSON file too.
    if (analyse === analyze && (o.stage !== 'full' || partialReason)) {
      for (const a of Object.values(analysis)) {
        if (a) for (const x of [a, a.vsTagged, a.vsJson, a.tagsVsHedges]) x.verdict = null;
      }
    }
    report = render({ meta, analysis });
  } catch (e) {
    meta.analysisError = e.message;
    report = `# Relay experiment: the analysis failed\n\n${e.message}\n\nThe chains are kept in the JSON file. Fix the cause and run --resume on that file.\n`;
    printErr(e.stack || String(e));
  }
  const suffix = `${o.stage === 'full' ? '' : `-${o.stage}`}${partialReason ? '-partial' : ''}`;
  const name = `${meta.date}-${now.slice(11, 19).replace(/:/g, '')}Z-relay-${o.models.join('+')}${suffix}`;
  const written = e1.writeResults(o.out, name, report, `${JSON.stringify({ meta, analysis, chains: run.chains }, null, 2)}\n`);
  print(`\nWrote ${path.join(o.out, written)}.md and .json\n`);
  print(report);
  if (process.env.GITHUB_STEP_SUMMARY && !env.client) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  return partialReason || meta.analysisError ? 1 : 0;
}

module.exports = {
  main, parseArgs, parseSetting, carry, analyzeTune, cellName, formatRules, relaySystem, requestOf, parseAnswer, outcomeOf, runChain, planChains, runRelay, costPlan,
  promptDigest, interval, gainVerdict, verdictOf, analyze, renderReport, gateProblems, questionOrder, readerSchema, READER_SYSTEM, FILES, SUMS_NAMES, STAGES, SETTINGS, WINDOW, SEED, USEFUL_GAIN, CEILING,
};

if (require.main === module) {
  main().then((code) => {
    process.exitCode = code;
  }, (e) => {
    console.error(e && e.status ? `Claude API error ${e.status}: ${e.message}` : e);
    process.exitCode = 1;
  });
}
