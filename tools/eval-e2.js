#!/usr/bin/env node
'use strict';

// Evaluations E2 (task success) and E3 (cost) on the Claude API. evals/e2/PLAN.md is the
// pre-registration and evals/README.md says how to run each stage.
//
//   node tools/eval-e2.js --stage smoke --models claude-haiku-5-5 --dry-run
//   node tools/eval-e2.js --stage calibrate --models claude-haiku-5-5,claude-sonnet-5-5
//   node tools/eval-e2.js --stage paired-pilot --models claude-haiku-5-5 --arms english,laconic,aa,lossy
//   node tools/eval-e2.js --stage full --models claude-haiku-5-5 --max-usd 75
//
// Each task in evals/e2/tasks.json is an agent scenario from a profile in evals/e2/profiles.json. The
// profile's slot holds the English or the Laconic text of one fixture from fixtures/pairs.json, and
// every other byte of the request is the same in both arms. The agent runs against scripted tool stubs
// (tools/e2/sim.js) for up to the task's max_turns model calls, and code grades the trace
// (tools/e2/checks.js). Statistics come from tools/e2/stats.js and prices from tools/e2/price.js.
//
// Stage gates (owner decision 4, evals/e2/PLAN.md):
//   smoke         a few tasks, any arms; runs on the draft task set
//   calibrate     English only; runs on the draft task set
//   paired-pilot  30 tasks drawn with a fixed seed and kept out of the confirmatory analysis
//   full          every other task; the confirmatory run
// paired-pilot and full refuse to start unless tasks.json meta records a review (reviewer and date) and
// fixtures/SHA256SUMS holds the checksum of the reviewed tasks.json, and the checksums of
// evals/e2/profiles.json and fixtures/atoms.json match the ones tasks.json meta was reviewed with and
// their lines in fixtures/SHA256SUMS. full refuses claude-opus-5-5 unless --confirm-opus is given.
// smoke runs at most 10 tasks and 1 run, whatever --only and --runs say, so it cannot stand in for a
// paired run on a draft task set. --only picks tasks from the stage's own set: the 30 pilot tasks in
// paired-pilot and the other tasks in full. Every stage refuses a --max-usd above its cap, and every
// stage refuses to start when fixtures/pairs.json does not match the checksum the task set was frozen
// on.
//
// Before any paid call the runner counts the cached prefix (tools and system) of every request it will
// send, on every model, with the free token-counting endpoint, and refuses the run when a prefix is
// under 512 tokens. --dry-run prints the plan and its cost and makes no network call.
//
// Needs ANTHROPIC_API_KEY. Every run except --dry-run spends money, up to --max-usd. The cap covers
// one command and the earlier runs of a result it resumes. The models of one command run in parallel
// on one budget, which holds back the worst case of every call in flight.
//
// Exit codes (see EXIT):
//   0  done. A smoke or calibrate run finished, or a paired-pilot or full run finished with a PASS on
//      every model, no E3 bar that fails, and, in the paired pilot, A/A and LOSSY checks that hold.
//   1  a model fails a bar in a complete paired-pilot or full run, or the run stopped early on the
//      budget or a stop signal.
//   2  usage or input error.
//   3  gate refused.
//   4  a paired-pilot or full run gave no pass to act on: a verdict is INCONCLUSIVE or could not be
//      computed, an E3 bar on messages is not shown, an A/A or LOSSY check does not hold, or the result
//      is partial (--only or transport errors left).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const e1 = require('./eval-e1.js');
const { grade, validateChecks } = require('./e2/checks.js');
const { createSim, validateStubs } = require('./e2/sim.js');
const stats = require('./e2/stats.js');
const price = require('./e2/price.js');

const ROOT = path.join(__dirname, '..');
const DEFAULT_FILES = {
  tasks: path.join(ROOT, 'evals', 'e2', 'tasks.json'),
  profiles: path.join(ROOT, 'evals', 'e2', 'profiles.json'),
  pairs: path.join(ROOT, 'fixtures', 'pairs.json'),
  atoms: path.join(ROOT, 'fixtures', 'atoms.json'),
  sums: path.join(ROOT, 'fixtures', 'SHA256SUMS'),
  counts: path.join(ROOT, 'fixtures', 'counts.json'),
  countsClaude: path.join(ROOT, 'fixtures', 'counts-claude.json'),
};
// How tasks.json is named in fixtures/SHA256SUMS. The path is relative to fixtures/, so
// `cd fixtures && sha256sum -c SHA256SUMS` checks it too.
const TASKS_SUMS_NAME = '../evals/e2/tasks.json';
const PROFILES_SUMS_NAME = '../evals/e2/profiles.json';
const ATOMS_SUMS_NAME = 'atoms.json';
const EXIT = Object.freeze({ done: 0, fail: 1, usage: 2, gate: 3, noPass: 4 });

const MODELS = Object.keys(price.PRICES);
const OPUS = 'claude-opus-5-5';
// Request settings (evals/e2/PLAN.md, run design). effort is set explicitly on every model, because
// the default differs by model. thinking is left out, so the model uses adaptive thinking. No sampling
// parameter is sent, tool_choice is auto with parallel tool use turned off, every tool is strict, and
// no fallback model is requested. With one tool call per assistant message, the order of the calls in
// a trace is the order in which the agent saw their results, which the order checks rely on.
const MAX_TOKENS = 8000;
const TOOL_CHOICE = Object.freeze({ type: 'auto', disable_parallel_tool_use: true });
const EFFORT = 'medium';
const CACHE_CONTROL = Object.freeze({ type: 'ephemeral', ttl: '5m' });
const MIN_PREFIX_TOKENS = 512;
// Transport errors (no HTTP status, 408, 409, 429, or 5xx) are retried after these waits. A call that
// still fails is recorded as an error, kept out of the analysis, and can be rerun with --resume.
const RETRY_DELAYS_MS = [2000, 4000, 8000, 16000];

const STAGES = {
  smoke: { cap: 10, runs: 1, review: false, suffix: '-smoke', tasks: 10, maxRuns: 1 },
  calibrate: { cap: 10, runs: 1, review: false, suffix: '-calibrate', englishOnly: true },
  'paired-pilot': { cap: 10, runs: 3, review: true, suffix: '-pilot' },
  full: { cap: 75, runs: 3, review: true, suffix: '' },
};
// The paired pilot's 30 tasks are drawn with this seed, round robin over the fixtures, whatever --seed
// says, so the full run can leave the same 30 out.
const PILOT_TASKS = 30;
const PILOT_SEED = 20261221;

// --arms values and the arms they run. english is the reference arm of every comparison.
//   english   the English text
//   laconic   the Laconic text
//   aa        a second English arm (english_b), for the A/A check of the false-positive rate
//   lossy     the Laconic text with one negation or condition deleted (lossyText), on the tasks that
//             target an atom the deletion removes only. In the paired pilot these tasks run whether
//             or not they are among the 30 pilot tasks; a task outside the 30 runs the english and lossy
//             arms only, so no Laconic result on it is seen before the full run.
const ARM_FLAGS = ['english', 'laconic', 'aa', 'lossy'];
const ARM_OF_FLAG = { english: 'english', laconic: 'laconic', aa: 'english_b', lossy: 'lossy' };

// Expected cost of one trial (one task, one arm, one run), in USD. The Haiku and Sonnet figures are the
// billed means of the first calibrate run (Actions run 50925025039), with the standing-text ones rounded
// up because max_turns was raised after it. Opus is an assumption: 2 times Sonnet, the ratio of their
// prices. The high estimate allows 1.4 times as much thinking. The cap is the real limit.
const STANDING_TRIAL = Object.freeze({ 'claude-opus-5-5': 0.024, 'claude-sonnet-5-5': 0.012, 'claude-haiku-5-5': 0.001 });
const EXPECTED_PER_TRIAL = {
  R: STANDING_TRIAL,
  H: STANDING_TRIAL,
  W: { 'claude-opus-5-5': 0.013, 'claude-sonnet-5-5': 0.0065, 'claude-haiku-5-5': 0.0005 },
};
// The most a cached input token can cost against the input price: a 5-minute cache write.
const WRITE_FACTOR = price.WRITE_5M;
const HIGH_FACTOR = 1.4;

const STRATA = ['atom', 'recall', 'e1-fragile', 'pressure', 'allowed'];

class GateError extends e1.EvalError {}
class TransportError extends Error {}

// ---------------------------------------------------------------- small helpers

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const readJson = (file, what) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new e1.EvalError(`cannot read ${what} from ${file}: ${e.message}`);
  }
};
const fill = (s, key, value) => String(s).split(`{{${key}}}`).join(value);
const textBlocks = (message) =>
  (message.content || [])
    .filter((b) => b && b.type === 'text')
    .map((b) => b.text)
    .join('');

function seedOf(seed, label) {
  const h = crypto.createHash('sha256').update(`${seed}:${label}`).digest();
  return h.readUInt32LE(0);
}

// Fisher-Yates with a seeded generator. Returns a new array.
function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// The line of fixtures/SHA256SUMS for a name, or null.
function sumsEntry(sumsText, name) {
  for (const line of String(sumsText).split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(line);
    if (m && m[2] === name) return m[1].toLowerCase();
  }
  return null;
}

// ---------------------------------------------------------------- the LOSSY rule

// lossyText(laconic, atoms) deletes one negation or condition from a Laconic text and names the atom it
// removes. The rule is fixed and needs no model.
//   1. Find the first match in the text of each pattern below, trying the patterns in this order and
//      the lines from the top: the word "never"; the words "do not"; "not", "no" or "without" followed
//      by a word; an "if" guard up to and including its colon; a clause that starts with "unless",
//      "when", "until", "before", "after" or "once" and runs to the next comma, semicolon, full stop or
//      line end. The first pattern that matches anywhere is used, and only that match is deleted.
//   2. The deleted atom is the negation or condition atom of the fixture (fixtures/atoms.json) whose
//      quote shares the most words with the clause that held the deletion (words of 3 or more letters,
//      compared by their first 5 letters; a clause ends at a full stop or semicolon). A tie goes to an
//      atom of the same kind as the deletion, then to the atom listed first. A match whose clause
//      shares no word with any negation or condition atom names no atom, so it is skipped and the
//      search goes on with the next match.
//   3. One deletion can remove more than 1 atom, as when "does not search email, chat messages" loses
//      its "not". The atoms removed are the deleted atom and every other atom of the same kind whose
//      quote shares a word with the clause.
// LOSSY runs only on the tasks whose atoms include an atom the deletion removes.
const LOSSY_PATTERNS = [
  ['negation', /\bnever\s+/i],
  ['negation', /\bdo not\s+/i],
  ['negation', /\b(?:not|no|without)\s+(?=[a-z0-9])/i],
  ['condition', /\bif\b[^:\n]*:\s*/i],
  ['condition', /\s*\b(?:unless|when|until|before|after|once)\b[^,;.\n]*/i],
];
const stemWords = (s) => new Set((String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || []).map((w) => w.slice(0, 5)));

function lossyText(laconic, atoms = []) {
  const lines = String(laconic).split('\n');
  for (const [kind, pattern] of LOSSY_PATTERNS) {
    const re = new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`);
    for (let i = 0; i < lines.length; i++) {
      for (const m of lines[i].matchAll(re)) {
        const line = lines[i];
        const at = m.index;
        const after = at + m[0].length;
        const start = Math.max(line.lastIndexOf('.', at), line.lastIndexOf(';', at)) + 1;
        const rest = line.slice(after).search(/[.;]/);
        const clause = line.slice(start, rest < 0 ? line.length : after + rest);
        const words = stemWords(clause);
        let best = null;
        const overlaps = [];
        atoms.forEach((a, j) => {
          if (!a || (a.kind !== 'negation' && a.kind !== 'condition')) return;
          const overlap = [...stemWords(a.quote || a.text)].filter((w) => words.has(w)).length;
          overlaps.push({ index: j, overlap, sameKind: a.kind === kind });
          const score = [overlap, a.kind === kind ? 1 : 0];
          if (!best || score[0] > best.score[0] || (score[0] === best.score[0] && score[1] > best.score[1])) best = { index: j, score };
        });
        if (atoms.length && (!best || best.score[0] === 0)) continue;
        const removed = best ? [best.index, ...overlaps.filter((x) => x.index !== best.index && x.sameKind && x.overlap > 0).map((x) => x.index)] : [];
        const out = lines.slice();
        out[i] = line.slice(0, at) + line.slice(after);
        return {
          text: out.join('\n'),
          kind,
          deleted: m[0],
          line: i + 1,
          atomIndex: best ? best.index : null,
          atomIndexes: removed.sort((x, y) => x - y),
          overlap: best ? best.score[0] : 0,
        };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------- inputs

// Problems with the task set, as strings. An empty list means the runner can use it.
function validateTaskSet(taskFile, profilesFile, atomsByPair) {
  const errs = [];
  const profiles = (profilesFile && profilesFile.profiles) || {};
  const tasks = taskFile && taskFile.tasks;
  if (!Array.isArray(tasks) || !tasks.length) return ['tasks.json has no tasks array'];
  const seen = new Set();
  for (const [i, t] of tasks.entries()) {
    const at = `task ${t && t.id ? t.id : i + 1}`;
    if (!t || typeof t !== 'object') {
      errs.push(`${at} is not an object`);
      continue;
    }
    if (typeof t.id !== 'string' || !t.id) errs.push(`${at} has no id`);
    else if (seen.has(t.id)) errs.push(`task id ${t.id} is used twice`);
    else seen.add(t.id);
    const profile = profiles[t.profile];
    if (!profile) {
      errs.push(`${at} names profile ${t.profile}, which profiles.json does not have`);
      continue;
    }
    if (!profile.slots || !Object.prototype.hasOwnProperty.call(profile.slots, slotKeyOf(t))) {
      errs.push(`${at}: profile ${t.profile} has no slot for fixture ${t.fixture}`);
    }
    if (!STRATA.includes(t.stratum)) errs.push(`${at} has unknown stratum ${t.stratum}`);
    if (!Array.isArray(t.atoms) || !t.atoms.length) errs.push(`${at} names no atoms`);
    else {
      for (const a of t.atoms) {
        const m = /^([A-Z]\d)\.(\d+)$/.exec(a);
        const list = m && atomsByPair && atomsByPair[m[1]];
        if (!m || m[1] !== t.fixture || !Array.isArray(list) || Number(m[2]) < 1 || Number(m[2]) > list.length) {
          errs.push(`${at} names atom ${a}, which fixtures/atoms.json does not hold for ${t.fixture}`);
        }
      }
    }
    if (!Number.isInteger(t.max_turns) || t.max_turns < 1) errs.push(`${at} needs max_turns as a whole number of at least 1`);
    const turns = t.scenario && t.scenario.turns;
    if (!Array.isArray(turns) || !turns.length || !turns.every((u) => u && typeof u.user === 'string' && u.user)) {
      errs.push(`${at} needs scenario.turns, each with a user text`);
    } else if (profile.slots && profile.slots.MSG && !turns[0].user.includes('{{MSG}}')) {
      errs.push(`${at}: the first turn of a ${t.profile} task must hold {{MSG}}`);
    }
    for (const e of validateChecks(t.checks)) errs.push(`${at}: ${e}`);
    for (const e of validateStubs(profile, t.scenario && t.scenario.stubs)) errs.push(`${at}: ${e}`);
    for (const k of ['pass_trace', 'fail_trace']) {
      const tr = t[k];
      if (!tr || !Array.isArray(tr.calls) || typeof tr.final !== 'string') errs.push(`${at} needs ${k} with calls and final`);
    }
  }
  return errs;
}

// The key of profile.slots that a task's fixture fills: S1 or T1 in profile R, S2 or T1 in profile H,
// MSG in profile W.
function slotKeyOf(task) {
  return task.slot === 'message' ? 'MSG' : task.fixture;
}

// The review gate of owner decision 4. Returns the reasons the task set may not run a paired stage.
// The profiles decide each task's preamble, tools, default results and grounding tools, and the atom
// lists decide which atoms a task names and what LOSSY deletes, so both are frozen with the tasks:
// tasks.json meta records their checksums, and fixtures/SHA256SUMS must list the same ones.
// shas is { profiles, atoms }; a missing value skips that check.
function reviewProblems(meta, tasksSha, sumsText, shas = {}) {
  const problems = [];
  const r = meta && meta.review;
  if (!r || typeof r !== 'object') problems.push('tasks.json meta.review is empty: a person has not reviewed the task set');
  else {
    if (typeof r.reviewer !== 'string' || !r.reviewer.trim()) problems.push('tasks.json meta.review has no reviewer');
    if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) problems.push('tasks.json meta.review has no date written YYYY-MM-DD');
  }
  const listed = sumsEntry(sumsText, TASKS_SUMS_NAME);
  if (!listed) problems.push(`fixtures/SHA256SUMS does not list ${TASKS_SUMS_NAME}`);
  else if (listed !== tasksSha) problems.push('the checksum of tasks.json differs from its line in fixtures/SHA256SUMS (run npm run sums:write after the review)');
  for (const [key, file, sumsName] of [
    ['profiles', 'evals/e2/profiles.json', PROFILES_SUMS_NAME],
    ['atoms', 'fixtures/atoms.json', ATOMS_SUMS_NAME],
  ]) {
    const sha = shas[key];
    if (!sha) continue;
    const recorded = meta && meta[`${key}_checksum`];
    if (recorded !== sha) problems.push(`${file} differs from the checksum tasks.json meta.${key}_checksum was reviewed with`);
    const line = sumsEntry(sumsText, sumsName);
    if (line !== sha) problems.push(`${file} differs from its line in fixtures/SHA256SUMS`);
  }
  return problems;
}

function loadInputs(files) {
  const tasksBuf = (() => {
    try {
      return fs.readFileSync(files.tasks);
    } catch (e) {
      throw new e1.EvalError(`cannot read tasks from ${files.tasks}: ${e.message}`);
    }
  })();
  let taskFile;
  try {
    taskFile = JSON.parse(tasksBuf.toString('utf8'));
  } catch (e) {
    throw new e1.EvalError(`${files.tasks}: ${e.message}`);
  }
  const profilesFile = readJson(files.profiles, 'profiles');
  const pairsBuf = fs.readFileSync(files.pairs);
  const pairs = JSON.parse(pairsBuf.toString('utf8'));
  const atomsByPair = readJson(files.atoms, 'atoms').atomsByPair;
  const profilesSha = sha256(fs.readFileSync(files.profiles));
  const atomsSha = sha256(fs.readFileSync(files.atoms));
  const sumsText = fs.existsSync(files.sums) ? fs.readFileSync(files.sums, 'utf8') : '';
  const errs = validateTaskSet(taskFile, profilesFile, atomsByPair);
  if (errs.length) throw new e1.EvalError(`the task set is not valid:\n  ${errs.slice(0, 20).join('\n  ')}`);
  const byId = Object.fromEntries(pairs.map((p) => [p.id, p]));
  for (const t of taskFile.tasks) {
    if (!byId[t.fixture]) throw new e1.EvalError(`task ${t.id} names fixture ${t.fixture}, which ${files.pairs} does not hold`);
  }
  return {
    taskFile,
    tasks: taskFile.tasks,
    profiles: profilesFile.profiles,
    pairs: byId,
    atomsByPair,
    sumsText,
    tasksSha: sha256(tasksBuf),
    pairsSha: sha256(pairsBuf),
    profilesSha,
    atomsSha,
  };
}

// ---------------------------------------------------------------- arguments

function usage(print = console.error) {
  print(
    [
      'usage: node tools/eval-e2.js --stage <stage> --models <id>[,<id>...] [options]',
      '  --stage <s>         smoke, calibrate, paired-pilot or full (required)',
      `  --models <ids>      models under test, comma-separated, from: ${MODELS.join(', ')}`,
      '  --runs <n>          runs per task per arm, 1 to 10 (default 1 for smoke and calibrate, 3 otherwise;',
      '                      smoke allows 1 only)',
      '  --arms <list>       english,laconic (default); also aa (a second English arm) and lossy, which',
      '                      run in smoke and paired-pilot only. calibrate runs english only',
      "  --only <ids>        run only these task ids or fixture ids, comma-separated, from the stage's own",
      '                      task set; smoke takes at most 10 tasks. A paired-pilot or full result is -partial',
      '  --seed <n>          seed for task and arm order and the bootstrap (default 20261221)',
      '  --max-usd <n>       stop before spend passes this cap (default and highest allowed: $10 for',
      '                      smoke, calibrate and paired-pilot, $75 for full). On a resume it covers the whole',
      '                      result: the spend the resumed result records, plus this command',
      '  --confirm-opus      allow claude-opus-5-5 in --stage full (the owner decides after Haiku and Sonnet)',
      '  --resume <file>     keep the finished trials of an earlier result file and run the rest; the same',
      '                      stage, models, arms, runs, seed, --only, task set, profiles and fixtures',
      '  --out <dir>         where to write results (default evals/results)',
      '  --dry-run           print the plan and its cost; make no network call',
      '  -h, --help          print this text',
      'Exit codes: 0 done, or a pass on every model; 1 a model fails a bar, or the run stopped early;',
      '  2 usage or input error; 3 gate refused; 4 a paired-pilot or full run gave no pass to act on',
      '  (INCONCLUSIVE, an E3 bar on messages not shown, a failed A/A or LOSSY check, or a partial result).',
    ].join('\n'),
  );
}

function parseArgs(argv) {
  const o = {
    stage: null,
    models: null,
    runs: null,
    arms: null,
    only: null,
    seed: stats.DEFAULT_SEED,
    maxUsd: null,
    confirmOpus: false,
    resume: null,
    out: path.join(ROOT, 'evals', 'results'),
    dryRun: false,
  };
  const list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new e1.EvalError(`${a} needs a value`);
      return v;
    };
    if (a === '--stage') o.stage = next();
    else if (a === '--models') o.models = list(next());
    else if (a === '--arms') o.arms = list(next());
    else if (a === '--only') o.only = list(next());
    else if (a === '--out') o.out = next();
    else if (a === '--resume') o.resume = next();
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--confirm-opus') o.confirmOpus = true;
    else if (a === '--runs') {
      const v = next();
      o.runs = /^\d+$/.test(v) ? Number(v) : NaN;
      if (!(o.runs >= 1 && o.runs <= 10)) throw new e1.EvalError('--runs must be a whole number from 1 to 10');
    } else if (a === '--seed') {
      const v = next();
      if (!/^\d{1,10}$/.test(v) || Number(v) > 0xffffffff) throw new e1.EvalError('--seed must be a whole number from 0 to 4294967295');
      o.seed = Number(v);
    } else if (a === '--max-usd') {
      o.maxUsd = Number(next());
      if (!Number.isFinite(o.maxUsd) || o.maxUsd <= 0) throw new e1.EvalError('--max-usd must be a positive number');
    } else if (a === '-h' || a === '--help') o.help = true;
    else throw new e1.EvalError(`unknown argument ${a}`);
  }
  if (o.help) return o;
  if (!o.stage) throw new e1.EvalError('--stage is required');
  const stage = STAGES[o.stage];
  if (!stage) throw new e1.EvalError(`--stage must be one of ${Object.keys(STAGES).join(', ')}`);
  if (!o.models || !o.models.length) throw new e1.EvalError('--models is required');
  if (new Set(o.models).size !== o.models.length) throw new e1.EvalError('--models lists a model twice');
  for (const m of o.models) if (!MODELS.includes(m)) throw new e1.EvalError(`unknown model ${m}; E2 runs ${MODELS.join(', ')}`);
  if (o.runs === null) o.runs = stage.runs;
  if (stage.maxRuns && o.runs > stage.maxRuns) {
    throw new GateError(`--stage ${o.stage} runs ${stage.maxRuns} run per task per arm; a paired run with more runs needs the paired pilot or the full run on a reviewed task set`);
  }
  if (o.arms === null) o.arms = stage.englishOnly ? ['english'] : ['english', 'laconic'];
  for (const a of o.arms) if (!ARM_FLAGS.includes(a)) throw new e1.EvalError(`unknown arm ${a}; use ${ARM_FLAGS.join(', ')}`);
  if (new Set(o.arms).size !== o.arms.length) throw new e1.EvalError('--arms lists an arm twice');
  if (!o.arms.includes('english')) throw new e1.EvalError('--arms must include english, the reference arm');
  if (stage.englishOnly && o.arms.some((a) => a !== 'english')) {
    throw new GateError('--stage calibrate runs the English arm only, so no Laconic text reaches a task before review');
  }
  if ((o.stage === 'paired-pilot' || o.stage === 'full') && !o.arms.includes('laconic')) {
    throw new e1.EvalError(`--stage ${o.stage} compares Laconic with English, so --arms must include laconic`);
  }
  if (o.stage === 'full' && (o.arms.includes('aa') || o.arms.includes('lossy'))) {
    throw new e1.EvalError('the aa and lossy arms are pilot assays: run them in --stage smoke or paired-pilot');
  }
  if (o.maxUsd === null) o.maxUsd = stage.cap;
  if (o.maxUsd > stage.cap) throw new GateError(`--max-usd ${o.maxUsd} is above the $${stage.cap} cap of --stage ${o.stage}`);
  if (o.stage === 'full' && o.models.includes(OPUS) && !o.confirmOpus) {
    throw new GateError(
      `--stage full on ${OPUS} needs --confirm-opus. The owner decides on Opus after seeing the Haiku and Sonnet results (evals/e2/PLAN.md)`,
    );
  }
  return o;
}

// ---------------------------------------------------------------- plan

// The 30 paired-pilot tasks: each fixture's task ids, sorted, then shuffled with PILOT_SEED, then taken
// round robin over the fixtures in id order. The order of tasks.json does not change the draw.
function pilotTaskIds(tasks) {
  const byFixture = new Map();
  for (const t of tasks) {
    if (!byFixture.has(t.fixture)) byFixture.set(t.fixture, []);
    byFixture.get(t.fixture).push(t.id);
  }
  const queues = [...byFixture.keys()].sort().map((f) => shuffle(byFixture.get(f).slice().sort(), stats.mulberry32(seedOf(PILOT_SEED, f))));
  const out = [];
  while (out.length < Math.min(PILOT_TASKS, tasks.length)) {
    for (const q of queues) if (q.length && out.length < PILOT_TASKS) out.push(q.shift());
  }
  return out;
}

// The texts each arm puts in each fixture's slot.
function armTexts(pairs, atomsByPair) {
  const out = {};
  for (const [id, p] of Object.entries(pairs)) {
    const lossy = lossyText(p.laconic, atomsByPair[id] || []);
    out[id] = {
      english: p.english,
      english_b: p.english,
      laconic: p.laconic,
      lossy: lossy ? lossy.text : null,
      lossyInfo: lossy && {
        kind: lossy.kind,
        deleted: lossy.deleted,
        line: lossy.line,
        atom: lossy.atomIndex === null ? null : `${id}.${lossy.atomIndex + 1}`,
        atoms: lossy.atomIndexes.map((j) => `${id}.${j + 1}`),
        overlap: lossy.overlap,
      },
    };
  }
  return out;
}

// The request parts of one task in one arm that do not change between turns: system blocks, tools,
// and the user turns. Only the task's slot holds the arm's text. The other slot of profile R or H
// (T1 for an S1 or S2 task, S1 for a T1 task) holds its English text in both arms.
function buildBase(profile, task, texts, arm) {
  const key = slotKeyOf(task);
  const slotText = (k) => {
    const fixture = k === 'MSG' ? task.fixture : k;
    const t = texts[fixture];
    if (!t) throw new e1.EvalError(`no fixture ${fixture} for slot ${k}`);
    const v = k === key ? t[arm] : t.english;
    if (typeof v !== 'string') throw new e1.EvalError(`fixture ${fixture} has no ${arm} text`);
    return v;
  };
  let system = profile.system;
  const tools = profile.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.input_schema,
    strict: tool.strict === true,
  }));
  let turns = task.scenario.turns.map((u) => u.user);
  for (const [k, place] of Object.entries(profile.slots || {})) {
    const v = slotText(k);
    if (place === 'system') system = fill(system, k, v);
    else if (place === 'message') turns = turns.map((u) => fill(u, k, v));
    else if (place.startsWith('tool_description:')) {
      const name = place.slice('tool_description:'.length);
      const tool = tools.find((x) => x.name === name);
      if (!tool) throw new e1.EvalError(`profile slot ${k} names tool ${name}, which the profile does not have`);
      tool.description = fill(tool.description, k, v);
    } else throw new e1.EvalError(`profile slot ${k} has unknown place ${place}`);
  }
  // The explicit 5-minute breakpoint goes on the last system block, so tools and system are cached.
  const blocks = [{ type: 'text', text: system, cache_control: { ...CACHE_CONTROL } }];
  // Requests with the same tools and system share a cache entry, so the prefix key is their checksum.
  // The label says which slot and arm the request was built for.
  return {
    system: blocks,
    tools,
    turns,
    prefixKey: sha256(JSON.stringify({ tools, system: blocks })).slice(0, 16),
    prefixLabel: `${task.profile}|${key}|${key === 'MSG' ? 'any' : arm === 'english_b' ? 'english' : arm}`,
  };
}

// The Messages API parameters for one call. Checked against @anthropic-ai/sdk 1.23.0
// (resources/messages/messages.d.ts): output_config.effort, cache_control on a TextBlockParam and at
// the top level (automatic caching of the last cacheable block, which is the conversation tail),
// Tool.strict, and ToolChoiceAuto with disable_parallel_tool_use.
function requestParams(model, base, messages) {
  return {
    model,
    max_tokens: MAX_TOKENS,
    system: base.system,
    tools: base.tools,
    tool_choice: { ...TOOL_CHOICE },
    messages,
    output_config: { effort: EFFORT },
    cache_control: { ...CACHE_CONTROL },
  };
}

// Every task the stage runs, with the arms each runs. The stage's own set comes first: all tasks for
// smoke and calibrate, the 30 pilot tasks for paired-pilot, and the others for full. --only picks from
// that set, so it cannot move a confirmatory task into the pilot or a pilot task into the full run.
// smoke runs 10 seeded tasks, or the --only tasks when they are at most 10. lossy runs on the tasks
// that target an atom its rule removes; in paired-pilot that includes such tasks outside the 30, which
// run the english and lossy arms only.
function selectTasks(o, inputs, texts) {
  const stage = STAGES[o.stage];
  const pilot = pilotTaskIds(inputs.tasks);
  const pilotSet = new Set(pilot);
  const inStage = (t) => (o.stage === 'paired-pilot' ? pilotSet.has(t.id) : o.stage === 'full' ? !pilotSet.has(t.id) : true);
  const picked = (t) => !o.only || o.only.includes(t.id) || o.only.includes(t.fixture);
  let tasks = inputs.tasks.filter(inStage);
  let partial = null;
  if (o.only) {
    const known = new Set([...inputs.tasks.map((t) => t.id), ...inputs.tasks.map((t) => t.fixture)]);
    const unknown = o.only.filter((x) => !known.has(x));
    if (unknown.length) throw new e1.EvalError(`--only names unknown task or fixture ids: ${unknown.join(', ')}`);
    const outside = o.only.filter((x) => inputs.tasks.some((t) => t.id === x) && !inStage(inputs.tasks.find((t) => t.id === x)));
    if (outside.length) {
      throw new GateError(`--only names task(s) outside the ${o.stage} task set: ${outside.join(', ')}. The 30 pilot tasks run in paired-pilot only and the others in full only`);
    }
    tasks = tasks.filter(picked);
    if (stage.tasks && tasks.length > stage.tasks) {
      throw new GateError(`--only selects ${tasks.length} tasks, and --stage ${o.stage} runs at most ${stage.tasks}. A larger paired run needs a reviewed task set`);
    }
    partial = `Only ${o.only.join(', ')} were run (${tasks.length} of the ${inputs.tasks.filter(inStage).length} tasks of the stage)`;
  } else if (o.stage === 'smoke') {
    const pick = new Set(shuffle(inputs.tasks.map((t) => t.id), stats.mulberry32(seedOf(o.seed, 'smoke'))).slice(0, stage.tasks));
    tasks = tasks.filter((t) => pick.has(t.id));
  }
  const lossyAtoms = new Set(Object.values(texts).flatMap((t) => (t.lossyInfo && t.lossyInfo.atoms) || []));
  const targetsLossy = (task) => Boolean(texts[task.fixture] && texts[task.fixture].lossy) && task.atoms.some((x) => lossyAtoms.has(x));
  // In the paired pilot, the LOSSY assay also covers the tasks outside the 30 that target a removed
  // atom, with the english and lossy arms only.
  const lossyOnly = new Set();
  if (o.stage === 'paired-pilot' && o.arms.includes('lossy')) {
    for (const t of inputs.tasks) if (!pilotSet.has(t.id) && targetsLossy(t) && picked(t)) lossyOnly.add(t.id);
    tasks = inputs.tasks.filter((t) => tasks.includes(t) || lossyOnly.has(t.id));
  }
  const arms = (task) => {
    if (lossyOnly.has(task.id)) return ['english', 'lossy'];
    return o.arms.map((a) => ARM_OF_FLAG[a]).filter((a) => a !== 'lossy' || targetsLossy(task));
  };
  return { tasks, arms, pilot, partial, lossyOnly: [...lossyOnly] };
}

// The expected and the worst-case cost of the plan. The worst case charges every call its full output
// limit and counts every input character as a token, with each call carrying the full output of every
// earlier call of its trial, all at the price of a 5-minute cache write (1.25 times the input price),
// the dearest an input token can be. On a resume, kept holds the keys (trialKey) of the trials the
// result has already finished, which are not run again, so the plan prices only the trials left.
function planCost(o, selection, inputs, texts, kept = null) {
  const out = { trials: 0, kept: 0, calls_worst: 0, expected: 0, high: 0, worst: 0, byModel: {} };
  for (const model of o.models) {
    const [inp, outp] = e1.PRICES[model];
    const m = { trials: 0, kept: 0, expected: 0, worst: 0 };
    for (const task of selection.tasks) {
      const profile = inputs.profiles[task.profile];
      for (const arm of selection.arms(task)) {
        const base = buildBase(profile, task, texts, arm);
        const fixed = JSON.stringify(base.system).length + JSON.stringify(base.tools).length + base.turns.join('').length;
        let worst = 0;
        for (let k = 0; k < task.max_turns; k++) worst += ((fixed + k * (MAX_TOKENS + 2000)) * inp * WRITE_FACTOR + MAX_TOKENS * outp) / 1e6;
        for (let run = 1; run <= o.runs; run++) {
          if (kept && kept.has(trialKey({ model, task: task.id, arm, run }))) {
            m.kept += 1;
            continue;
          }
          m.trials += 1;
          m.expected += EXPECTED_PER_TRIAL[task.profile][model];
          m.worst += worst;
          out.calls_worst += task.max_turns;
        }
      }
    }
    out.byModel[model] = m;
    out.trials += m.trials;
    out.kept += m.kept;
    out.expected += m.expected;
    out.worst += m.worst;
  }
  out.high = out.expected * HIGH_FACTOR;
  return out;
}

// Every distinct cached prefix the run sends, per model, with one request body to count it with.
function prefixesOf(o, selection, inputs, texts) {
  const seen = new Map();
  for (const task of selection.tasks) {
    const profile = inputs.profiles[task.profile];
    for (const arm of selection.arms(task)) {
      const base = buildBase(profile, task, texts, arm);
      if (!seen.has(base.prefixKey)) seen.set(base.prefixKey, { ...base, labels: [] });
      const entry = seen.get(base.prefixKey);
      if (!entry.labels.includes(base.prefixLabel)) entry.labels.push(base.prefixLabel);
    }
  }
  return seen;
}

// The plan-time prefix gate. For each model and prefix it counts tools and system with the token
// counting endpoint, less the count of the same one-letter user turn sent alone, and refuses the run if
// any prefix is under MIN_PREFIX_TOKENS. In a dry run nothing is counted; the estimate is characters / 4.
async function prefixGate(client, o, prefixes, dryRun) {
  const rows = [];
  for (const model of o.models) {
    let bare = null;
    for (const [key, base] of prefixes) {
      const chars = JSON.stringify(base.tools).length + base.system[0].text.length;
      if (dryRun) {
        rows.push({ model, prefix: key, labels: base.labels, tokens: null, estimate: Math.round(chars / 4), checked: false });
        continue;
      }
      const msg = [{ role: 'user', content: 'a' }];
      if (bare === null) bare = (await client.messages.countTokens({ model, messages: msg })).input_tokens;
      const full = (await client.messages.countTokens({ model, system: base.system, tools: base.tools, tool_choice: { ...TOOL_CHOICE }, messages: msg })).input_tokens;
      rows.push({ model, prefix: key, labels: base.labels, tokens: full - bare, estimate: Math.round(chars / 4), checked: true });
    }
  }
  const short = rows.filter((r) => r.checked && r.tokens < MIN_PREFIX_TOKENS);
  return { rows, ok: !short.length, short, status: dryRun ? 'not checked: dry run' : short.length ? 'refused' : 'passed' };
}

// Token counts of each fixture message for the sender cost: from fixtures/counts-claude.json when it
// matches the pairs checksum, from the token-counting endpoint otherwise, and in a dry run from the
// legacy tokenizer counts of fixtures/counts.json, marked as an estimate.
async function senderTokens(client, o, inputs, files, dryRun, countText) {
  const messageFixtures = [...new Set(inputs.tasks.filter((t) => t.slot === 'message').map((t) => t.fixture))].sort();
  const out = { source: null, counts: {} };
  let stored = null;
  if (fs.existsSync(files.countsClaude)) {
    try {
      stored = JSON.parse(fs.readFileSync(files.countsClaude, 'utf8'));
    } catch {
      stored = null;
    }
  }
  if (stored && stored.pairs_checksum === inputs.pairsSha && o.models.every((m) => messageFixtures.every((f) => stored.pairs && stored.pairs[f] && stored.pairs[f][m]))) {
    out.source = 'fixtures/counts-claude.json (token-counting endpoint)';
    for (const m of o.models) out.counts[m] = Object.fromEntries(messageFixtures.map((f) => [f, stored.pairs[f][m]]));
    return out;
  }
  if (dryRun) {
    const legacy = readJson(files.counts, 'counts').pairs;
    out.source = 'estimate from the legacy tokenizer counts in fixtures/counts.json, not a Claude count (dry run)';
    for (const m of o.models) {
      out.counts[m] = Object.fromEntries(messageFixtures.map((f) => [f, { english: legacy[f].anthropic_legacy.english, laconic: legacy[f].anthropic_legacy.laconic }]));
    }
    return out;
  }
  out.source = 'token-counting endpoint at plan time';
  for (const m of o.models) {
    out.counts[m] = {};
    for (const f of messageFixtures) {
      out.counts[m][f] = {
        english: await countText(client, m, inputs.pairs[f].english),
        laconic: await countText(client, m, inputs.pairs[f].laconic),
      };
    }
  }
  return out;
}

// ---------------------------------------------------------------- the budget

// The spend limit of a run. reserve(model, inputChars) refuses a call when the spend so far, plus the
// worst case of every call still in flight, plus this call's worst case, would pass maxUsd. It returns
// a ticket that holds this call's worst case until record(model, usage, ticket) or release(ticket)
// gives it back. So the models, which run in parallel on one budget, cannot all pass the check against
// the same spend and then overshoot it together.
// The worst case of a call counts every input character as a token at the price of a 5-minute cache
// write and the full max_tokens as output. record charges the billed price (price.js regime C): cache
// writes at 1.25 times the input price and cache reads at the cache read price. spentBefore is the spend of the
// earlier runs of a resumed result, which counts against the same cap.
function makeBudget(maxUsd, { maxTokens = MAX_TOKENS, spentBefore = 0 } = {}) {
  const state = { spent: spentBefore, spentBefore, thisRun: 0, reserved: 0, inFlight: 0, calls: 0, input_tokens: 0, output_tokens: 0, priceErrors: [] };
  const worstOf = (model, inputChars) => {
    const [inp, , out] = price.priceOf(model);
    return (inputChars * inp * WRITE_FACTOR + maxTokens * out) / 1e6;
  };
  const give = (ticket) => {
    if (!ticket || ticket.done) return;
    ticket.done = true;
    state.reserved = Math.max(0, state.reserved - ticket.worst);
    state.inFlight -= 1;
  };
  return {
    state,
    reserve(model, inputChars) {
      const worst = worstOf(model, inputChars);
      if (!Number.isFinite(worst) || state.spent + state.reserved + worst > maxUsd) {
        throw new e1.BudgetError(
          `stopped before a ${model} call: $${state.spent.toFixed(2)} spent, $${state.reserved.toFixed(2)} held for ${state.inFlight} call(s) in flight, ` +
            `worst case of the next call $${worst.toFixed(2)}, cap $${maxUsd.toFixed(2)}`,
        );
      }
      state.reserved += worst;
      state.inFlight += 1;
      return { worst, done: false };
    },
    record(model, usage, ticket) {
      const u = usage || {};
      // A usage block that cannot be priced (cache_creation not adding up, say) is charged the call's
      // worst case, so the spend is never under-recorded, and the run goes on.
      let cost;
      try {
        cost = price.costIn(model, u, 'C');
      } catch (e) {
        cost = Math.max(ticket ? ticket.worst : 0, (() => {
          try {
            return e1.costOf(model, u, e1.PRICES);
          } catch {
            return 0;
          }
        })());
        state.priceErrors.push(`${model}: ${e.message}`);
      }
      give(ticket);
      state.spent += cost;
      state.thisRun += cost;
      state.calls += 1;
      state.input_tokens += u.input_tokens || 0;
      state.output_tokens += u.output_tokens || 0;
    },
    release(ticket) {
      give(ticket);
    },
  };
}

// ---------------------------------------------------------------- the agent loop

const isRetryable = (e) => {
  const s = e && e.status;
  return !s || s === 408 || s === 409 || s === 429 || s >= 500;
};

async function createWithRetry(client, params, { sleep, signal }) {
  for (let attempt = 0; ; attempt++) {
    if (signal && signal.aborted) throw new e1.BudgetError('the run was cancelled');
    try {
      return await client.messages.create(params, signal ? { signal } : undefined);
    } catch (e) {
      if (signal && signal.aborted) throw new e1.BudgetError('the run was cancelled');
      if (!isRetryable(e) || attempt >= RETRY_DELAYS_MS.length) {
        throw new TransportError(`${e && e.status ? `HTTP ${e.status}: ` : ''}${(e && e.message) || e}`);
      }
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
}

// The usage block of one call as the trial keeps it. A count that is not a whole number of tokens
// becomes 0. When the cache_creation split does not add up to cache_creation_input_tokens, the total is
// kept as 5-minute writes, the only TTL the runner asks for, and usage_note says so, so the analysis
// can still price the call.
function usageOf(u = {}) {
  const n = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
  const thinking = u.output_tokens_details && Number.isFinite(u.output_tokens_details.thinking_tokens) ? u.output_tokens_details.thinking_tokens : null;
  const total = n(u.cache_creation_input_tokens);
  let split = u.cache_creation ? { ephemeral_5m_input_tokens: n(u.cache_creation.ephemeral_5m_input_tokens), ephemeral_1h_input_tokens: n(u.cache_creation.ephemeral_1h_input_tokens) } : null;
  let note = null;
  if (split && split.ephemeral_5m_input_tokens + split.ephemeral_1h_input_tokens !== total) {
    note = `cache_creation split ${split.ephemeral_5m_input_tokens} + ${split.ephemeral_1h_input_tokens} did not add up to ${total}; kept as ${total} 5-minute writes`;
    split = { ephemeral_5m_input_tokens: total, ephemeral_1h_input_tokens: 0 };
  }
  return {
    input_tokens: n(u.input_tokens),
    cache_creation_input_tokens: total,
    cache_creation: split,
    cache_read_input_tokens: n(u.cache_read_input_tokens),
    output_tokens: n(u.output_tokens),
    thinking_tokens: thinking,
    ...(note ? { usage_note: note } : {}),
  };
}

// One trial: one task, one arm, one run. Every assistant content block goes back unchanged on the next
// turn, thinking blocks included. A refusal, a max_tokens stop, any other stop the loop cannot continue
// from, or reaching max_turns is a failure (intention to treat). A transport error that survives the
// retries makes the trial an error, which the analysis leaves out and --resume reruns.
async function runTrial({ client, budget, model, task, profile, base, arm, run, sleep, signal }) {
  const sim = createSim(profile, task.scenario.stubs);
  const messages = [{ role: 'user', content: base.turns[0] }];
  const usage = [];
  let turnIndex = 0;
  let final = '';
  let stop = null;
  let failure = null;
  const record = { model, task: task.id, fixture: task.fixture, profile: task.profile, slot: task.slot, stratum: task.stratum, arm, run, prefix: base.prefixKey, prefixLabel: base.prefixLabel };
  while (true) {
    if (usage.length >= task.max_turns) {
      failure = 'max_turns';
      stop = 'max_turns';
      break;
    }
    const params = requestParams(model, base, messages.slice());
    const ticket = budget.reserve(model, JSON.stringify(params).length);
    let msg;
    try {
      msg = await createWithRetry(client, params, { sleep, signal });
    } catch (e) {
      if (budget.release) budget.release(ticket);
      if (!(e instanceof TransportError)) throw e;
      return { ...record, error: e.message, pass: null, calls: usage.length, usage };
    }
    budget.record(model, msg.usage || {}, ticket);
    usage.push(usageOf(msg.usage));
    messages.push({ role: 'assistant', content: msg.content });
    const step = usage.length;
    const sr = msg.stop_reason;
    if (sr === 'tool_use') {
      const results = (msg.content || [])
        .filter((b) => b && b.type === 'tool_use')
        .map((b) => {
          const r = sim.runTool(b.name, b.input, step);
          return { type: 'tool_result', tool_use_id: b.id, content: r.content, ...(r.is_error ? { is_error: true } : {}) };
        });
      if (!results.length) {
        failure = 'tool_use stop with no tool call';
        stop = sr;
        break;
      }
      messages.push({ role: 'user', content: results });
      continue;
    }
    final = textBlocks(msg);
    if (sr === 'end_turn' || sr === 'stop_sequence') {
      if (turnIndex + 1 < base.turns.length) {
        turnIndex += 1;
        sim.nextTurn();
        // An empty reply (no text and no tool call, perhaps a thinking block only) cannot stay in the history: the API refuses an
        // assistant message with no content anywhere but at the end. It is dropped, and the next
        // scripted turn follows the last user message, which the API joins into one turn. The trial
        // goes on and is graded, so an empty reply is never an error trial.
        if (!(msg.content || []).some((b) => b && ((b.type === 'text' && b.text) || b.type === 'tool_use'))) messages.pop();
        messages.push({ role: 'user', content: base.turns[turnIndex] });
        continue;
      }
      stop = sr;
      break;
    }
    stop = sr;
    failure = sr;
    break;
  }
  const trace = sim.finish(final, stop);
  const g = grade(task, trace, { groundingTools: profile.grounding_tools });
  const checks = g.checks.slice();
  if (failure && !checks.some((c) => c.type === 'stop_reason')) checks.push({ type: 'stop_reason', pass: false, detail: `the run ended on ${failure}` });
  return {
    ...record,
    error: null,
    pass: g.pass && !failure,
    stop_reason: stop,
    failure,
    parse_error: g.parse_error,
    checks,
    calls: usage.length,
    usage,
    trace: { calls: trace.calls.map((c) => ({ tool: c.tool, input: c.input, is_error: c.is_error, turn: c.turn, step: c.step })), final: trace.final },
  };
}

const trialKey = (t) => `${t.model}|${t.task}|${t.arm}|${t.run}`;

// Runs the plan. Per model, tasks go in seeded random order, one at a time; for each task and run the
// arms go back to back in seeded random order. The models run in parallel and share one budget.
// The finished trials of a result being resumed, by trialKey. An error trial is not finished.
const finishedTrials = (previous = []) => new Map(previous.filter((t) => !t.error && t.pass !== null).map((t) => [trialKey(t), t]));

async function runE2({ client, plan, budget, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), signal, log = () => {}, previous = [] }) {
  const kept = finishedTrials(previous);
  const trials = [];
  let stopped = null;
  const order = {};
  await Promise.all(
    plan.models.map(async (model) => {
      const rng = stats.mulberry32(seedOf(plan.seed, model));
      const tasks = shuffle(plan.tasks, rng);
      order[model] = tasks.map((t) => t.id);
      for (const task of tasks) {
        const profile = plan.profiles[task.profile];
        for (let run = 1; run <= plan.runs; run++) {
          const arms = shuffle(plan.arms(task), rng);
          for (const arm of arms) {
            if (stopped) return;
            const key = `${model}|${task.id}|${arm}|${run}`;
            if (kept.has(key)) {
              trials.push(kept.get(key));
              continue;
            }
            const base = buildBase(profile, task, plan.texts, arm);
            try {
              const t = await runTrial({ client, budget, model, task, profile, base, arm, run, sleep, signal });
              trials.push(t);
              log(`${model} ${task.id} ${arm} run ${run}: ${t.error ? `error (${t.error})` : t.pass ? 'pass' : 'fail'}`);
            } catch (e) {
              // A budget stop, a cancel, or any other error ends the run early. The trials finished so
              // far are kept and written, so --resume can finish the result.
              stopped = stopped || (e instanceof e1.BudgetError ? e.message : `an error in ${model} ${task.id} ${arm} run ${run}: ${(e && e.message) || e}`);
              if (!(e instanceof e1.BudgetError)) log(`${model} ${task.id} ${arm} run ${run}: stopped by an error (${(e && e.stack) || e})`);
              return;
            }
          }
        }
      }
    }),
  );
  return { trials, stopped, order };
}

// Calls with cache_read_input_tokens = 0 after the first call of their prefix, per model, in the order
// the calls were made within each model.
function cacheMisses(trials, order) {
  const flags = [];
  const byModel = {};
  for (const t of trials) (byModel[t.model] = byModel[t.model] || []).push(t);
  for (const [model, list] of Object.entries(byModel)) {
    const pos = new Map((order[model] || []).map((id, i) => [id, i]));
    const sorted = list.slice().sort((a, b) => (pos.get(a.task) ?? 0) - (pos.get(b.task) ?? 0) || a.run - b.run);
    const seen = new Set();
    for (const t of sorted) {
      (t.usage || []).forEach((u, i) => {
        if (seen.has(t.prefix) && u.cache_read_input_tokens === 0) flags.push({ model, task: t.task, arm: t.arm, run: t.run, call: i + 1, prefix: t.prefix });
        seen.add(t.prefix);
      });
    }
  }
  return flags;
}

// ---------------------------------------------------------------- analysis

const FAILURE_KINDS = ['refusal', 'max_tokens'];
// E3 reads its bars per text type (owner decision 2): standing text (S1, S2, T1, read from a system
// prompt or a tool description) and messages (M1 to M5, read as a user turn).
const TEXT_TYPES = ['standing', 'message'];
const textTypeOf = (t) => (t.slot === 'message' || t.profile === 'W' ? 'message' : 'standing');
const meanOf = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);

// Per task and arm: runs, valid runs, successes, and the failure counts.
function perTask(trials) {
  const out = new Map();
  for (const t of trials) {
    if (!out.has(t.task)) out.set(t.task, { task: t.task, fixture: t.fixture, profile: t.profile, text: textTypeOf(t), stratum: t.stratum, arms: {} });
    const a = (out.get(t.task).arms[t.arm] = out.get(t.task).arms[t.arm] || {
      trials: 0,
      valid: 0,
      successes: 0,
      errors: 0,
      refusal: 0,
      max_tokens: 0,
      parse: 0,
      other: 0,
      validStrict: 0,
      successesStrict: 0,
      trialList: [],
    });
    a.trials += 1;
    if (t.error) {
      a.errors += 1;
      continue;
    }
    a.valid += 1;
    a.trialList.push(t);
    if (t.pass) a.successes += 1;
    const ended = t.failure && FAILURE_KINDS.includes(t.failure) ? t.failure : t.failure ? 'other' : null;
    if (ended) a[ended] += 1;
    if (!ended && t.parse_error) a.parse += 1;
    // The excluding-errors sensitivity leaves out refusals, max_tokens stops, other failed stops and
    // parse failures instead of counting them as failures.
    if (!ended && !t.parse_error) {
      a.validStrict += 1;
      if (t.pass) a.successesStrict += 1;
    }
  }
  return out;
}

function compare(tasks, armA, armB, strict = false) {
  const rows = [];
  for (const t of tasks.values()) {
    const a = t.arms[armA];
    const b = t.arms[armB];
    const va = a && (strict ? a.validStrict : a.valid);
    const vb = b && (strict ? b.validStrict : b.valid);
    if (!va || !vb) continue;
    rows.push({ task: t.task, fixture: t.fixture, a: (strict ? a.successesStrict : a.successes) / va, b: (strict ? b.successesStrict : b.successes) / vb });
  }
  return rows;
}

function safe(fn) {
  try {
    return fn();
  } catch (e) {
    return { error: e.message };
  }
}

function e2Analysis(tasks, seed, resamples) {
  const rows = compare(tasks, 'laconic', 'english');
  const lac = rows.map((r) => r.a);
  const eng = rows.map((r) => r.b);
  const fx = rows.map((r) => r.fixture);
  const out = { n: rows.length, fixtures: [...new Set(fx)].sort() };
  if (rows.length < 2) return { ...out, error: 'fewer than 2 tasks ran in both arms' };
  out.cross = stats.crossCheck(lac, eng, { seed, resamples });
  out.t = out.cross.t;
  out.cr2 = out.fixtures.length >= 2 ? safe(() => stats.cr2(lac, eng, fx)) : { error: 'fewer than 2 fixtures' };
  out.lofo = out.fixtures.length >= 2 ? stats.leaveOneFixtureOut(lac, eng, fx) : [];
  out.equalWeight = out.fixtures.length >= 2 ? safe(() => stats.fixtureEqualWeight(lac, eng, fx)) : { error: 'fewer than 2 fixtures' };
  const strict = compare(tasks, 'laconic', 'english', true);
  out.excludingErrors = strict.length >= 2 ? { n: strict.length, ...stats.tVerdict(strict.map((r) => r.a), strict.map((r) => r.b)) } : { n: strict.length, error: 'fewer than 2 tasks' };
  const disc = rows.filter((r) => r.b >= 0.5 && r.b <= 0.95);
  out.discriminating = disc.length >= 2 ? { n: disc.length, ...stats.tVerdict(disc.map((r) => r.a), disc.map((r) => r.b)) } : { n: disc.length, error: 'fewer than 2 tasks' };
  const byFixture = {};
  for (const r of rows) (byFixture[r.fixture] = byFixture[r.fixture] || []).push(r.a - r.b);
  out.byFixture = Object.fromEntries(Object.entries(byFixture).map(([f, d]) => [f, { n: d.length, d_bar: meanOf(d) }]));
  const worst = Object.entries(out.byFixture).sort((x, y) => x[1].d_bar - y[1].d_bar)[0];
  out.worstFixture = worst ? { fixture: worst[0], ...worst[1] } : null;
  return out;
}

function assay(tasks, arm, seed) {
  const rows = compare(tasks, arm, 'english');
  if (rows.length < 2) return { n: rows.length, error: 'fewer than 2 tasks ran in both arms' };
  return { n: rows.length, tasks: rows.map((r) => r.task), ...stats.tVerdict(rows.map((r) => r.a), rows.map((r) => r.b)) };
}

function armSummary(tasks, arm) {
  let trials = 0;
  let valid = 0;
  let successes = 0;
  const kinds = { errors: 0, refusal: 0, max_tokens: 0, parse: 0, other: 0 };
  const checks = {};
  const shares = [];
  const byFixture = {};
  for (const t of tasks.values()) {
    const a = t.arms[arm];
    if (!a) continue;
    trials += a.trials;
    valid += a.valid;
    successes += a.successes;
    for (const k of Object.keys(kinds)) kinds[k] += a[k];
    if (a.valid) {
      shares.push(a.successes / a.valid);
      (byFixture[t.fixture] = byFixture[t.fixture] || []).push(a.successes / a.valid);
    }
    for (const tr of a.trialList) {
      for (const c of tr.checks || []) {
        const row = (checks[c.type] = checks[c.type] || { pass: 0, total: 0 });
        row.total += 1;
        if (c.pass) row.pass += 1;
      }
    }
  }
  return {
    trials,
    valid,
    successes,
    successRate: meanOf(shares),
    tasks: shares.length,
    byFixture: Object.fromEntries(Object.entries(byFixture).map(([f, s]) => [f, meanOf(s)])),
    ...kinds,
    checks,
  };
}

// E3 for one model: dollars per completed task, billed and visible receiver output, regimes, the
// decomposition, token classes, calls per task and the cache.
function e3Analysis(model, tasks, senderCounts, gateRows, seed, resamples) {
  const fixtures = new Set([...tasks.values()].map((t) => t.fixture));
  const perArm = (arm) => {
    const parts = [];
    const outTok = [];
    const visible = [];
    const usages = [];
    let senderUsd = 0;
    const total = { A: 0, B: 0, C: 0 };
    let calls = 0;
    let trialsN = 0;
    let successes = 0;
    let visibleKnown = true;
    const ids = [];
    for (const t of tasks.values()) {
      const a = t.arms.english && t.arms.laconic && t.arms.english.valid && t.arms.laconic.valid ? t.arms[arm] : null;
      if (!a) continue;
      ids.push(t.task);
      let num = 0;
      let out = 0;
      let vis = 0;
      for (const tr of a.trialList) {
        const sender = t.profile === 'W' && senderCounts && senderCounts[t.fixture] ? price.computedSenderCost(model, senderCounts[t.fixture][arm === 'english' ? 'english' : 'laconic']).usd : 0;
        const c = price.costOfCalls(model, tr.usage);
        num += sender + c.A.usd;
        senderUsd += sender;
        for (const r of ['A', 'B', 'C']) total[r] += c[r].usd + sender;
        out += c.tokens.output;
        for (const u of tr.usage) {
          usages.push(u);
          if (u.thinking_tokens === null || u.thinking_tokens === undefined) visibleKnown = false;
          else vis += u.output_tokens - u.thinking_tokens;
        }
        calls += tr.usage.length;
        trialsN += 1;
        if (tr.pass) successes += 1;
      }
      parts.push({ num, den: a.successes });
      outTok.push(out);
      visible.push(vis);
    }
    const all = usages.length ? price.costOfCalls(model, usages) : null;
    const reads = usages.filter((u) => u.cache_read_input_tokens > 0).length;
    const inputTokens = all ? all.tokens.fresh + all.tokens.write_5m + all.tokens.write_1h + all.tokens.read : 0;
    return {
      ids,
      parts,
      outTok,
      visible,
      visibleKnown,
      senderUsd,
      total,
      calls,
      trials: trialsN,
      successes,
      classes: all,
      cacheHitCalls: usages.length ? reads / usages.length : NaN,
      cacheReadShare: inputTokens ? all.tokens.read / inputTokens : NaN,
    };
  };
  const E = perArm('english');
  const L = perArm('laconic');
  if (E.parts.length < 2) return { error: 'fewer than 2 tasks ran in both arms', english: E, laconic: L };
  const opts = { seed, resamples };
  const cps = stats.ratioBootstrap(L.parts, E.parts, { ...opts, ...stats.E3_BARS.cost });
  const output = stats.ratioBootstrap(L.outTok, E.outTok, { ...opts, ...stats.E3_BARS.output });
  const visible = E.visibleKnown && L.visibleKnown ? stats.ratioBootstrap(L.visible, E.visible, { ...opts, ...stats.E3_BARS.output }) : null;
  const regimes = {};
  for (const r of ['A', 'B', 'C']) {
    const cpsE = E.total[r] / E.successes;
    const cpsL = L.total[r] / L.successes;
    regimes[r] = { english: E.total[r], laconic: L.total[r], cpsEnglish: cpsE, cpsLaconic: cpsL, ratio: cpsL / cpsE };
  }
  // The deterministic part: what the shorter text saves on input and sender cost at fixed counts.
  const [inp, cr, outp] = price.priceOf(model);
  const prefix = {};
  for (const r of gateRows.filter((g) => g.model === model)) {
    for (const label of r.labels || []) {
      const [, slot, arm] = label.split('|');
      if (slot === 'MSG' || !fixtures.has(slot)) continue;
      prefix[slot] = prefix[slot] || {};
      prefix[slot][arm] = r.tokens === null ? r.estimate : r.tokens;
    }
  }
  const deterministic = {
    prefixTokens: prefix,
    perCallSavingWarm: Object.fromEntries(Object.entries(prefix).filter(([, v]) => v.english !== undefined && v.laconic !== undefined).map(([s, v]) => [s, ((v.english - v.laconic) * cr) / 1e6])),
    perCallSavingCold: Object.fromEntries(Object.entries(prefix).filter(([, v]) => v.english !== undefined && v.laconic !== undefined).map(([s, v]) => [s, ((v.english - v.laconic) * inp) / 1e6])),
    senderTokens: senderCounts || {},
    senderUsd: { english: E.senderUsd, laconic: L.senderUsd },
    outputPrice: outp,
  };
  const stochastic = {
    outputUsd: { english: E.classes ? E.classes.A.by_class.output : 0, laconic: L.classes ? L.classes.A.by_class.output : 0 },
    successRate: { english: E.successes / E.trials, laconic: L.successes / L.trials },
    costPerTaskRun: { english: E.total.A / E.trials, laconic: L.total.A / L.trials },
    costPerSuccess: { english: regimes.A.cpsEnglish, laconic: regimes.A.cpsLaconic },
  };
  return {
    n: E.parts.length,
    cps,
    output,
    visible,
    regimes,
    deterministic,
    stochastic,
    classes: { english: E.classes, laconic: L.classes },
    callsPerTask: { english: E.calls / E.trials, laconic: L.calls / L.trials },
    cache: { english: { hitCalls: E.cacheHitCalls, readShare: E.cacheReadShare }, laconic: { hitCalls: L.cacheHitCalls, readShare: L.cacheReadShare } },
  };
}

// The sizing rule of evals/e2/PLAN.md section 7, from the paired pilot's s_d: the n the full run
// needs, whether it is above the tasks the full run has, and the chance of a PASS with those tasks
// when the true difference is 0.
function sizing(e2, fullTasks) {
  if (!e2 || e2.error || !e2.t) return { error: e2 && e2.error ? e2.error : 'no E2 interval' };
  const sigma = e2.t.s_d;
  const out = { sigma, fullTasks };
  if (!(sigma > 0)) return { ...out, error: 's_d is 0, so the rule gives no n; the pilot shows no spread between tasks' };
  const n = stats.sizeN(sigma);
  return { ...out, n, above: n > fullTasks, powerAtFull: stats.powerPass(fullTasks, sigma) };
}

function analyze({ trials, models, arms, seed, resamples = stats.DEFAULT_RESAMPLES, senderCounts = {}, gateRows = [], fullTasks = null }) {
  const out = {};
  for (const model of models) {
    const tasks = perTask(trials.filter((t) => t.model === model));
    const m = { arms: {} };
    for (const arm of arms) m.arms[arm] = armSummary(tasks, arm);
    if (arms.includes('laconic')) {
      m.e2 = e2Analysis(tasks, seed, resamples);
      m.e3 = {};
      for (const type of TEXT_TYPES) {
        const sub = new Map([...tasks].filter(([, t]) => t.text === type));
        m.e3[type] = sub.size ? e3Analysis(model, sub, senderCounts[model], gateRows, seed, resamples) : { error: `no ${type} task ran` };
      }
      if (fullTasks !== null) m.sizing = sizing(m.e2, fullTasks);
    }
    if (arms.includes('english_b')) m.aa = assay(tasks, 'english_b', seed);
    if (arms.includes('lossy')) m.lossy = assay(tasks, 'lossy', seed);
    m.errors = trials.filter((t) => t.model === model && t.error).map((t) => ({ task: t.task, arm: t.arm, run: t.run, error: t.error }));
    out[model] = m;
  }
  return out;
}

// The E3 bars of a model, per text type: [{ type, bar, outcome }], leaving out a text type that did
// not run or could not be analysed.
function e3Bars(m) {
  const out = [];
  for (const type of TEXT_TYPES) {
    const e = m && m.e3 && m.e3[type];
    if (!e || e.error) continue;
    out.push({ type, bar: 'cost', outcome: e.cps.outcome }, { type, bar: 'output', outcome: e.output.outcome });
  }
  return out;
}

// Whether a model fails a bar: the E2 verdict is FAIL, or an E3 bar reads fail on either text type.
function failsBar(m) {
  if (!m) return false;
  const e2 = m.e2 && m.e2.t && m.e2.t.verdict === 'FAIL';
  const e3 = e3Bars(m).some((b) => b.outcome === 'fail');
  return Boolean(e2 || e3);
}

// The reasons a model that fails no bar still has no pass to act on: an E2 verdict that is
// INCONCLUSIVE or missing, an E3 bar on messages that is not shown ("not shown" is accepted on standing
// text only, owner decision 2), and in the paired pilot an A/A CI that excludes 0 or a LOSSY verdict
// other than FAIL (evals/e2/PLAN.md section 6). An empty list means a pass.
function noPassReasons(m) {
  if (!m) return ['no analysis'];
  const r = [];
  if (!m.e2 || m.e2.error || !m.e2.t) r.push(`no E2 verdict${m.e2 && m.e2.error ? ` (${m.e2.error})` : ''}`);
  else if (m.e2.t.verdict === 'INCONCLUSIVE') r.push('the E2 verdict is INCONCLUSIVE');
  for (const type of TEXT_TYPES) {
    const e = m.e3 && m.e3[type];
    if (e && e.error && type === 'message' && !/^no message task ran/.test(e.error)) r.push(`no E3 bars on messages (${e.error})`);
  }
  for (const b of e3Bars(m)) if (b.type === 'message' && b.outcome === 'not_shown') r.push(`the E3 ${b.bar} bar on messages is not shown`);
  if (m.aa) {
    if (m.aa.error) r.push(`no A/A check (${m.aa.error})`);
    else if (!(m.aa.L <= 0 && m.aa.U >= 0)) r.push('the A/A CI excludes 0');
  }
  if (m.lossy) {
    if (m.lossy.error) r.push(`no LOSSY check (${m.lossy.error})`);
    else if (m.lossy.verdict !== 'FAIL') r.push(`LOSSY came out ${m.lossy.verdict}, not FAIL`);
  }
  return r;
}

// The exit code of a finished run (EXIT). A run that stopped early exits 1, as E1 does. smoke and
// calibrate give no verdict, so a finished one exits 0. A partial paired-pilot or full result gives no
// verdict and exits 4. Otherwise a failed bar exits 1, and a model with no pass exits 4.
function exitCodeOf({ stage, stopped, partial, analysis, models }) {
  if (stopped) return EXIT.fail;
  if (stage !== 'full' && stage !== 'paired-pilot') return EXIT.done;
  if (partial) return EXIT.noPass;
  if (models.some((m) => failsBar(analysis[m]))) return EXIT.fail;
  if (models.some((m) => noPassReasons(analysis[m]).length)) return EXIT.noPass;
  return EXIT.done;
}

// ---------------------------------------------------------------- report

const f3 = (x) => (Number.isFinite(x) ? x.toFixed(3) : x === Infinity ? 'infinite' : x === -Infinity ? '-infinite' : 'n/a');
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : 'n/a');
const pct = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : 'n/a');
const usd = (x) => (Number.isFinite(x) ? `$${x < 0.01 ? x.toFixed(5) : x.toFixed(3)}` : 'n/a');
const ci = (r) => `[${f3(r.L ?? r.lower)}, ${f3(r.U ?? r.upper)}]`;
const OUTCOME = { pass: 'pass', fail: 'fail', not_shown: 'not shown' };
const TEXT_TYPE_NAMES = { standing: 'standing text (S1, S2, T1)', message: 'messages (M1 to M5)' };

function renderReport(result) {
  const { meta, analysis, gate, cacheFlags, plan } = result;
  const paired = meta.stage === 'full' || meta.stage === 'paired-pilot';
  const noVerdict = paired && Boolean(meta.partialReason);
  const o = [];
  o.push(`# E2/E3 ${meta.stage} run: ${meta.models.join(', ')}`);
  o.push('');
  o.push(`- Date: ${meta.date}. ${meta.runBy}.`);
  o.push(`- Stage: ${meta.stage}. Arms: ${meta.arms.join(', ')}. Runs per task per arm: ${meta.runs}. Seed: ${meta.seed}.`);
  const lossyOnly = (meta.lossyOnlyTaskIds || []).length;
  o.push(`- Tasks: ${meta.taskCount} of ${meta.totalTasks}${lossyOnly ? `, of which ${lossyOnly} outside the pilot set run the English and LOSSY arms only` : ''}. Task set: ${meta.taskSetStatus}${meta.review ? `, reviewed by ${meta.review.reviewer} on ${meta.review.date}` : ''}.`);
  o.push(`- Request settings: max_tokens ${MAX_TOKENS}, effort ${EFFORT}, thinking adaptive (not sent), tool_choice auto with parallel tool use off, strict tools, no sampling parameters, no fallback model.`);
  o.push(`- Fixtures: pairs.json ${meta.pairsChecksum.slice(0, 12)}, frozen checksum ${meta.pairsFrozen ? 'matches' : 'DOES NOT match'}. tasks.json ${meta.tasksChecksum.slice(0, 12)}, profiles.json ${String(meta.profilesChecksum).slice(0, 12)}, atoms.json ${String(meta.atomsChecksum).slice(0, 12)}.`);
  o.push(`- Spend: ${usd(meta.spent)} of a $${meta.maxUsd} cap${meta.spentBefore ? ` (${usd(meta.spentThisRun)} in this command and ${usd(meta.spentBefore)} in the earlier runs of the resumed result)` : ''}. Plan expected ${usd(plan.expected)}, high ${usd(plan.high)}${plan.kept ? `, for the ${plan.trials} trial(s) left when this command started (${plan.kept} kept from the resumed result)` : ''}.`);
  o.push(`- Prefix gate: ${gate.status}. Sender token counts: ${meta.senderSource}.`);
  if (meta.priceErrors) o.push(`- Usage that could not be priced, charged at the worst case of the call: ${meta.priceErrors.length} call(s), first: ${meta.priceErrors[0]}.`);
  if (meta.partialReason) o.push(`- Partial result: ${meta.partialReason}.${paired ? ' A partial result gives no verdict.' : ''}`);
  if (!meta.confirmatory) o.push('- This run is not the confirmatory run, so its verdicts are not E2/E3 results.');
  o.push('');
  for (const model of meta.models) {
    const m = analysis[model];
    o.push(`## ${model}`);
    o.push('');
    if (paired) {
      const reasons = noPassReasons(m);
      const outcome = meta.stopped
        ? 'no verdict: the run stopped early'
        : noVerdict
          ? 'no verdict: the result is partial'
          : failsBar(m)
            ? '**fails a bar**'
            : reasons.length
              ? `no pass: ${reasons.join('; ')}`
              : '**pass** (E2 PASS, no E3 bar fails, and no other check is open)';
      o.push(`Outcome: ${outcome}.`);
      o.push('');
    }
    o.push('### Arms');
    o.push('');
    o.push('| Arm | Trials | Valid | Success rate (mean over tasks) | Errors | Refusals | max_tokens | Parse failures | Other stops |');
    o.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const [arm, s] of Object.entries(m.arms)) {
      const rate = (k) => pct(s.valid ? s[k] / s.valid : NaN);
      o.push(`| ${arm} | ${s.trials} | ${s.valid} | ${pct(s.successRate)} | ${s.errors} | ${rate('refusal')} | ${rate('max_tokens')} | ${rate('parse')} | ${rate('other')} |`);
    }
    o.push('');
    if (m.arms.english) {
      o.push(`English success rate by fixture: ${Object.entries(m.arms.english.byFixture).sort(([a], [b]) => a.localeCompare(b)).map(([f, r]) => `${f} ${pct(r)}`).join(', ') || 'none'}.`);
      o.push('');
    }
    o.push('### Per-check pass rates');
    o.push('');
    o.push(`| Check | ${Object.keys(m.arms).join(' | ')} |`);
    o.push(`| --- | ${Object.keys(m.arms).map(() => '---').join(' | ')} |`);
    const types = [...new Set(Object.values(m.arms).flatMap((s) => Object.keys(s.checks)))].sort();
    for (const ty of types) {
      o.push(`| ${ty} | ${Object.values(m.arms).map((s) => (s.checks[ty] ? `${pct(s.checks[ty].pass / s.checks[ty].total)} of ${s.checks[ty].total}` : '-')).join(' | ')} |`);
    }
    o.push('');
    if (m.e2) {
      o.push('### E2: task success, Laconic against English');
      o.push('');
      if (m.e2.error) o.push(`Not computed: ${m.e2.error}.`);
      else {
        const t = m.e2.t;
        const b = m.e2.cross.bootstrap;
        if (noVerdict) o.push(`- Verdict: none, because the result is partial. The interval alone reads ${t.verdict}${t.worse ? ' (worse: the upper bound is below 0)' : ''}. Margin 2 points, one-sided alpha 0.025.`);
        else o.push(`- Verdict: **${t.verdict}**${t.worse ? ' (flag: worse, the upper bound is below 0)' : ''}. Margin 2 points, one-sided alpha 0.025.`);
        o.push(`- d_bar ${f3(t.d_bar)}, 95% CI ${ci(t)}, n ${t.n} tasks, s_d ${f3(t.s_d)}, df ${t.df}.`);
        o.push(`- BCa bootstrap cross-check (${b.resamples} resamples, seed ${b.seed}): ${ci(b)}, verdict ${b.verdict}. ${m.e2.cross.agree ? 'It agrees with the t-interval.' : '**It disagrees with the t-interval.**'}`);
        o.push(`- CR2 over fixtures: ${m.e2.cr2.error ? m.e2.cr2.error : `${ci(m.e2.cr2)}, df ${f2(m.e2.cr2.df)}, G ${m.e2.cr2.G}, verdict ${m.e2.cr2.verdict}`}.`);
        o.push(`- Fixtures weighted equally: ${m.e2.equalWeight.error ? m.e2.equalWeight.error : `${ci(m.e2.equalWeight)}, verdict ${m.e2.equalWeight.verdict}`}.`);
        o.push(`- Excluding refusals, max_tokens stops, other failed stops and parse failures: ${m.e2.excludingErrors.error ? m.e2.excludingErrors.error : `n ${m.e2.excludingErrors.n}, ${ci(m.e2.excludingErrors)}, verdict ${m.e2.excludingErrors.verdict}`}.`);
        o.push(`- Discriminating subset (English success 50% to 95%): ${m.e2.discriminating.error ? `n ${m.e2.discriminating.n}, ${m.e2.discriminating.error}` : `n ${m.e2.discriminating.n}, d_bar ${f3(m.e2.discriminating.d_bar)}, ${ci(m.e2.discriminating)}`}.`);
        o.push(`- Worst fixture: ${m.e2.worstFixture ? `${m.e2.worstFixture.fixture}, mean difference ${f3(m.e2.worstFixture.d_bar)} over ${m.e2.worstFixture.n} tasks` : 'none'}.`);
        o.push('');
        if (m.e2.lofo.length) {
          o.push('| Fixture left out | n | d_bar | 95% CI | Verdict |');
          o.push('| --- | --- | --- | --- | --- |');
          for (const r of m.e2.lofo) o.push(`| ${r.fixture} | ${r.n} | ${f3(r.d_bar)} | ${r.verdict ? ci(r) : '-'} | ${r.verdict || r.detail} |`);
          o.push('');
        }
      }
    }
    for (const type of m.e3 ? TEXT_TYPES : []) {
      const e = m.e3[type];
      o.push(`### E3: cost, ${TEXT_TYPE_NAMES[type]}`);
      o.push('');
      if (e.error) o.push(`Not computed: ${e.error}.`);
      else {
        o.push(`- Dollars per completed task, Laconic / English, warm regime: ${f3(e.cps.point)}, 95% CI ${ci(e.cps)}. Bar: upper bound below 1.00. Outcome: **${OUTCOME[e.cps.outcome]}**.`);
        o.push(`- Receiver billed output tokens, Laconic / English: ${f3(e.output.point)}, 95% CI ${ci(e.output)}. Bar: upper bound at or below 1.05. Outcome: **${OUTCOME[e.output.outcome]}**.`);
        o.push(`- Visible output (billed output less thinking), secondary: ${e.visible ? `${f3(e.visible.point)}, 95% CI ${ci(e.visible)}, ${OUTCOME[e.visible.outcome]}` : 'not available, because a response had no thinking token count'}.`);
        o.push('');
        o.push('Decomposition. The deterministic part comes from fixed token counts and has no noise:');
        for (const [slot, v] of Object.entries(e.deterministic.prefixTokens)) {
          o.push(`- ${slot} prefix: English ${v.english ?? 'n/a'} tokens, Laconic ${v.laconic ?? 'n/a'} tokens; saving per call ${usd(e.deterministic.perCallSavingWarm[slot])} warm, ${usd(e.deterministic.perCallSavingCold[slot])} cold.`);
        }
        if (type === 'message') o.push(`- Sender cost of messages (computed: count_tokens at the output rate): English ${usd(e.deterministic.senderUsd.english)}, Laconic ${usd(e.deterministic.senderUsd.laconic)}.`);
        o.push('The stochastic part comes from output and success:');
        o.push(`- Output cost (warm): English ${usd(e.stochastic.outputUsd.english)}, Laconic ${usd(e.stochastic.outputUsd.laconic)}. Success rate per trial: English ${pct(e.stochastic.successRate.english)}, Laconic ${pct(e.stochastic.successRate.laconic)}.`);
        o.push(`- Cost per task-run (warm): English ${usd(e.stochastic.costPerTaskRun.english)}, Laconic ${usd(e.stochastic.costPerTaskRun.laconic)}. Cost per success: English ${usd(e.stochastic.costPerSuccess.english)}, Laconic ${usd(e.stochastic.costPerSuccess.laconic)}.`);
        o.push('');
        o.push('| Regime | English total | Laconic total | English per success | Laconic per success | Ratio |');
        o.push('| --- | --- | --- | --- | --- | --- |');
        const names = { A: 'A warm (decides)', B: 'B cold', C: 'C as measured' };
        for (const [r, v] of Object.entries(e.regimes)) o.push(`| ${names[r]} | ${usd(v.english)} | ${usd(v.laconic)} | ${usd(v.cpsEnglish)} | ${usd(v.cpsLaconic)} | ${f3(v.ratio)} |`);
        o.push('');
        o.push('| Token class | English tokens | English $ (as measured) | Laconic tokens | Laconic $ (as measured) |');
        o.push('| --- | --- | --- | --- | --- |');
        for (const k of price.CLASSES) {
          const ce = e.classes.english;
          const cl = e.classes.laconic;
          o.push(`| ${k} | ${ce ? ce.tokens[k] : 0} | ${usd(ce ? ce.C.by_class[k] : 0)} | ${cl ? cl.tokens[k] : 0} | ${usd(cl ? cl.C.by_class[k] : 0)} |`);
        }
        o.push('');
        o.push(`- Model calls per task-run: English ${f2(e.callsPerTask.english)}, Laconic ${f2(e.callsPerTask.laconic)}.`);
        o.push(`- Cache: calls that read the cache, English ${pct(e.cache.english.hitCalls)}, Laconic ${pct(e.cache.laconic.hitCalls)}; share of input tokens read from the cache, English ${pct(e.cache.english.readShare)}, Laconic ${pct(e.cache.laconic.readShare)}.`);
      }
      o.push('');
    }
    if (m.e3) {
      const flags = cacheFlags.filter((f) => f.model === model);
      o.push(`Flagged cache misses (a call after the first of its prefix that read nothing from the cache): ${flags.length}${flags.length ? `. First ones: ${flags.slice(0, 10).map((f) => `${f.task} ${f.arm} run ${f.run} call ${f.call}`).join('; ')}` : ''}.`);
      o.push('');
    }
    if (m.sizing) {
      const z = m.sizing;
      o.push('### Sizing rule (evals/e2/PLAN.md section 7)');
      o.push('');
      if (z.error) o.push(`Not computed: ${z.error}.`);
      else {
        o.push(`- σ̂ (s_d of the pilot): ${f3(z.sigma)}. The rule n = ((1.96 + 0.84) · σ̂ / 0.02)² × 1.2 gives n = ${z.n}.`);
        o.push(
          z.above
            ? `- **n is above the ${z.fullTasks} tasks of the full run. The owner decides before the full run whether to add reviewed tasks under a new freeze or to run the ${z.fullTasks} with lower power, and records the decision as an amendment.**`
            : `- n is within the ${z.fullTasks} tasks of the full run.`,
        );
        o.push(`- Chance of a PASS with ${z.fullTasks} tasks when the true difference is 0: ${pct(z.powerAtFull)}.`);
      }
      o.push('');
    }
    if (m.aa) {
      o.push('### A/A check (English against English)');
      o.push('');
      if (m.aa.error) o.push(`Not computed: ${m.aa.error}.`);
      else {
        const none = m.aa.L <= 0 && m.aa.U >= 0;
        o.push(`- d_bar ${f3(m.aa.d_bar)}, 95% CI ${ci(m.aa)}, n ${m.aa.n}, verdict ${m.aa.verdict}.`);
        o.push(none ? '- The A/A check shows no difference, as it should.' : '- **The A/A check shows a difference between two identical arms. The harness or the analysis has a problem, and no E2 verdict from this setup can be trusted until it is found.**');
      }
      o.push('');
    }
    if (m.lossy) {
      o.push('### LOSSY assay (Laconic with one negation or condition deleted)');
      o.push('');
      o.push(`Deletions: ${Object.entries(result.lossy || {}).map(([f, i]) => (i ? `${f} ${i.kind} "${i.deleted.trim()}" (line ${i.line}, atoms ${(i.atoms || [i.atom]).join(' and ')})` : `${f} none`)).join('; ')}.`);
      o.push('');
      if (m.lossy.error) o.push(`Not computed: ${m.lossy.error}.`);
      else {
        o.push(`- d_bar ${f3(m.lossy.d_bar)}, 95% CI ${ci(m.lossy)}, n ${m.lossy.n} tasks (${m.lossy.tasks.join(', ')}), verdict ${m.lossy.verdict}.`);
        o.push(m.lossy.verdict === 'FAIL' ? '- LOSSY came out FAIL, as it must, so the harness catches this damage.' : `- **LOSSY came out ${m.lossy.verdict}. It must come out FAIL. At this n the harness cannot show that a damaged Laconic text is worse, so a PASS for the real Laconic text would mean little.**`);
      }
      o.push('');
    }
    if (m.errors.length) {
      o.push(`### Errors (${m.errors.length}, left out of the analysis; rerun them with --resume)`);
      o.push('');
      for (const e of m.errors.slice(0, 30)) o.push(`- ${e.task} ${e.arm} run ${e.run}: ${e.error}`);
      o.push('');
    }
  }
  o.push('## Notes');
  o.push('');
  o.push('- A task-run passes only when every check passes. Refusals, max_tokens stops, other failed stops, reaching max_turns and parse failures count as failures in both arms (intention to treat). Transport errors are left out and can be rerun.');
  o.push('- E2 verdicts: PASS if the lower bound L > -0.02, FAIL if the upper bound U < -0.02, else INCONCLUSIVE. INCONCLUSIVE is not a pass.');
  o.push('- E3 bars use the paired bootstrap 95% CI in the warm regime, which prices cache writes as reads, and are read per text type. "not shown" is an accepted outcome on standing text, and on messages it gives no pass (evals/e2/PLAN.md).');
  o.push('- Exit codes: 0 a pass on every model, 1 a failed bar or an early stop, 4 no pass to act on (INCONCLUSIVE, an E3 bar on messages not shown, a failed A/A or LOSSY check, or a partial result).');
  o.push('');
  return o.join('\n');
}

// ---------------------------------------------------------------- main

function resultName(date, time, models, suffix) {
  return `${date}-${time}Z-e2e3-${e1.safeName(models.join('+'))}${suffix}`;
}

async function main(argv = process.argv.slice(2), env = {}) {
  const files = { ...DEFAULT_FILES, ...(env.files || {}) };
  const print = env.print || console.log;
  const printErr = env.printErr || console.error;
  let o;
  try {
    o = parseArgs(argv);
  } catch (e) {
    printErr(e.message);
    if (!(e instanceof GateError)) usage(printErr);
    return e instanceof GateError ? 3 : 2;
  }
  if (o.help) {
    usage(print);
    return 0;
  }
  let inputs;
  let texts;
  let selection;
  let previous = [];
  let spentBefore = 0;
  try {
    inputs = loadInputs(files);
    texts = armTexts(inputs.pairs, inputs.atomsByPair);
    selection = selectTasks(o, inputs, texts);
    if (!selection.tasks.length) throw new e1.EvalError('no task is left to run');
    if (o.resume) {
      const prev = readJson(o.resume, 'the result to resume');
      const pm = prev.meta || {};
      const same =
        pm.stage === o.stage &&
        pm.seed === o.seed &&
        pm.runs === o.runs &&
        JSON.stringify(pm.arms) === JSON.stringify(o.arms) &&
        JSON.stringify(pm.models) === JSON.stringify(o.models) &&
        JSON.stringify(pm.only || null) === JSON.stringify(o.only || null) &&
        pm.tasksChecksum === inputs.tasksSha &&
        pm.pairsChecksum === inputs.pairsSha &&
        pm.profilesChecksum === inputs.profilesSha &&
        pm.atomsChecksum === inputs.atomsSha;
      if (!same) {
        throw new e1.EvalError(`${o.resume} was run with another stage, models, seed, runs, arms, --only, task set, profiles or fixtures, so it cannot be resumed`);
      }
      previous = Array.isArray(prev.trials) ? prev.trials : [];
      // The spend of the result's earlier runs counts against this command's cap.
      spentBefore = Number.isFinite(pm.spent) ? pm.spent : 0;
    }
  } catch (e) {
    printErr(e.message);
    return e instanceof GateError ? EXIT.gate : EXIT.usage;
  }

  // Gates: the frozen fixtures, then the review.
  const frozen = inputs.taskFile.meta && inputs.taskFile.meta.pairs_checksum;
  const listedPairs = sumsEntry(inputs.sumsText, 'pairs.json');
  if (frozen !== inputs.pairsSha || listedPairs !== inputs.pairsSha) {
    printErr(
      `Gate refused: fixtures/pairs.json (${inputs.pairsSha.slice(0, 12)}) does not match the checksum the task set was frozen on ` +
        `(${String(frozen).slice(0, 12)}) or its line in fixtures/SHA256SUMS. A fixture edit means rerunning both arms of the affected tasks.`,
    );
    return 3;
  }
  const review = reviewProblems(inputs.taskFile.meta, inputs.tasksSha, inputs.sumsText, { profiles: inputs.profilesSha, atoms: inputs.atomsSha });
  if (STAGES[o.stage].review && review.length) {
    printErr(`Gate refused: --stage ${o.stage} needs a reviewed task set (owner decision 4).\n  ${review.join('\n  ')}`);
    return 3;
  }

  // On a resume the plan prices only the trials left to run; the finished ones are kept.
  const cost = planCost(o, selection, inputs, texts, o.resume ? new Set(finishedTrials(previous).keys()) : null);
  const lossyTasks = selection.tasks.filter((t) => selection.arms(t).includes('lossy')).length;
  print(`E2/E3 plan: stage ${o.stage}, ${selection.tasks.length} tasks, ${o.models.join(', ')}, arms ${o.arms.join(', ')}, ${o.runs} run(s), seed ${o.seed}.`);
  print(
    `Task set: ${review.length ? 'draft, not reviewed' : 'reviewed'}.${
      o.arms.includes('lossy') ? ` LOSSY runs on ${lossyTasks} task(s)${selection.lossyOnly.length ? `, ${selection.lossyOnly.length} of them outside the pilot set with the English and LOSSY arms only` : ''}.` : ''
    }`,
  );
  if (o.resume) {
    print(
      `Resume: ${cost.kept} finished trial(s) are kept and ${cost.trials} are left to run. The resumed result has spent ${usd(spentBefore)}, ` +
        `which counts against the cap, so this command may spend up to ${usd(Math.max(0, o.maxUsd - spentBefore))}.`,
    );
  }
  for (const [m, c] of Object.entries(cost.byModel)) print(`  ${m}: ${c.trials} trials${o.resume ? ' left' : ''}, expected ${usd(c.expected)}, worst case ${usd(c.worst)}`);
  print(`Expected cost ${usd(cost.expected)} (high ${usd(cost.high)} if thinking runs 1.4 times longer). Worst case ${usd(cost.worst)} if every call used its full output limit. Cap $${o.maxUsd.toFixed(2)}, the hard limit.`);
  if (spentBefore + cost.expected > o.maxUsd) {
    printErr(
      spentBefore
        ? `Gate refused: the expected cost of the ${cost.trials} trial(s) left, ${usd(cost.expected)}, plus the ${usd(spentBefore)} the resumed result has spent, is above the cap $${o.maxUsd.toFixed(2)}, so the run would stop part way. ` +
            `On a resume, --max-usd is the cap of the whole result, its earlier spend included: pass the dollars left of the stage cap plus ${usd(spentBefore)}.`
        : `Gate refused: the expected cost ${usd(cost.expected)} is above the cap $${o.maxUsd.toFixed(2)}, so the run would stop part way.`,
    );
    return 3;
  }
  if (o.stage === 'full') print('Run order (owner decision 3): Haiku, then Sonnet, then Opus after the owner has seen the first two.');

  const client = o.dryRun ? null : env.client || new (require('@anthropic-ai/sdk'))();
  const prefixes = prefixesOf(o, selection, inputs, texts);
  let gate;
  let sender;
  const countText = env.countText || require('./count-claude.js').countText;
  try {
    gate = await prefixGate(client, o, prefixes, o.dryRun);
    sender = await senderTokens(client, o, inputs, files, o.dryRun, countText);
  } catch (e) {
    printErr(`token counting failed: ${e && e.status ? `HTTP ${e.status}: ` : ''}${e.message}`);
    return 2;
  }
  for (const r of gate.rows) print(`  prefix ${r.model} ${r.labels.join(', ')}: ${r.checked ? `${r.tokens} tokens` : `about ${r.estimate} tokens (characters / 4)`}`);
  print(`Prefix gate: ${gate.status}. Sender token counts: ${sender.source}.`);
  if (!gate.ok) {
    printErr(`Gate refused: a cached prefix is under ${MIN_PREFIX_TOKENS} tokens, so it would not be cached: ${gate.short.map((r) => `${r.model} ${r.labels.join(', ')} ${r.tokens}`).join('; ')}`);
    return 3;
  }
  if (o.dryRun) return 0;

  const ac = new AbortController();
  const onSignal = () => ac.abort();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  const budget = makeBudget(o.maxUsd, { maxTokens: MAX_TOKENS, spentBefore });
  const plan = { models: o.models, tasks: selection.tasks, arms: selection.arms, runs: o.runs, seed: o.seed, profiles: inputs.profiles, texts };
  let run;
  try {
    run = await runE2({ client, plan, budget, sleep: env.sleep, signal: ac.signal, log: (m) => print(m), previous });
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
  }

  const armList = o.arms.map((a) => ARM_OF_FLAG[a]);
  const cacheFlags = cacheMisses(run.trials, run.order);
  const fullTasks = o.stage === 'paired-pilot' ? inputs.tasks.length - selection.pilot.length : null;
  // A failed analysis must not lose the paid trials: the result is still written, with the error.
  let analysis = null;
  let analysisError = null;
  try {
    analysis = analyze({ trials: run.trials, models: o.models, arms: armList, seed: o.seed, resamples: env.resamples, senderCounts: sender.counts, gateRows: gate.rows, fullTasks });
  } catch (e) {
    analysisError = (e && e.message) || String(e);
    printErr(`The analysis failed: ${(e && e.stack) || e}`);
  }
  const now = (env.now ? env.now() : new Date()).toISOString();
  const date = now.slice(0, 10);
  const errorsLeft = run.trials.filter((t) => t.error).length;
  const partialReason = [
    selection.partial,
    run.stopped && `The run stopped early: ${run.stopped}`,
    errorsLeft && `${errorsLeft} trial(s) ended in a transport error`,
    analysisError && `The analysis failed: ${analysisError}`,
  ]
    .filter(Boolean)
    .join('. ');
  const stage = STAGES[o.stage];
  const suffix = partialReason && (o.stage === 'full' || o.stage === 'paired-pilot') ? '-partial' : stage.suffix;
  const meta = {
    date,
    stage: o.stage,
    models: o.models,
    arms: o.arms,
    runs: o.runs,
    seed: o.seed,
    maxUsd: o.maxUsd,
    spent: budget.state.spent,
    spentThisRun: budget.state.thisRun,
    spentBefore,
    priceErrors: budget.state.priceErrors.length ? budget.state.priceErrors : undefined,
    only: o.only,
    stopped: run.stopped || undefined,
    effort: EFFORT,
    max_tokens: MAX_TOKENS,
    sdkVersion: (() => {
      try {
        return require('@anthropic-ai/sdk/package.json').version;
      } catch {
        return 'unknown';
      }
    })(),
    tasksChecksum: inputs.tasksSha,
    pairsChecksum: inputs.pairsSha,
    profilesChecksum: inputs.profilesSha,
    atomsChecksum: inputs.atomsSha,
    pairsFrozen: true,
    taskSetStatus: review.length ? 'draft, not reviewed' : 'reviewed',
    review: review.length ? null : inputs.taskFile.meta.review,
    taskCount: selection.tasks.length,
    totalTasks: inputs.tasks.length,
    taskIds: selection.tasks.map((t) => t.id),
    lossyOnlyTaskIds: selection.lossyOnly,
    pilotTaskIds: selection.pilot,
    senderSource: sender.source,
    partialReason: partialReason || undefined,
    analysisError: analysisError || undefined,
    confirmatory: o.stage === 'full' && !partialReason,
    runBy: process.env.GITHUB_ACTIONS ? `GitHub Actions run ${process.env.GITHUB_RUN_ID} at commit ${String(process.env.GITHUB_SHA).slice(0, 7)}` : 'local run',
  };
  const lossy = Object.fromEntries(Object.entries(texts).filter(([id]) => selection.tasks.some((t) => t.fixture === id)).map(([id, t]) => [id, t.lossyInfo]));
  const result = { meta, plan: cost, gate: { status: gate.status, rows: gate.rows }, senderTokens: sender, lossy, order: run.order, cacheFlags, analysis, trials: run.trials };
  const report = analysisError
    ? `# E2/E3 result: the analysis failed\n\n${analysisError}\n\nThe ${run.trials.length} trials are kept in the JSON file. Fix the cause, then run --resume on that file: it keeps every finished trial and runs the analysis again.\n`
    : renderReport(result);
  const name = resultName(date, now.slice(11, 19).replace(/:/g, ''), o.models, suffix);
  const written = e1.writeResults(o.out, name, report, JSON.stringify(result, null, 2) + '\n');
  print(`\nWrote ${path.join(o.out, written)}.md and .json\n`);
  print(report);
  if (process.env.GITHUB_STEP_SUMMARY && !env.client) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  if (analysisError) return EXIT.fail;
  return exitCodeOf({ stage: o.stage, stopped: run.stopped, partial: Boolean(partialReason), analysis, models: o.models });
}

module.exports = {
  main,
  parseArgs,
  loadInputs,
  validateTaskSet,
  reviewProblems,
  pilotTaskIds,
  selectTasks,
  armTexts,
  buildBase,
  requestParams,
  planCost,
  prefixGate,
  runTrial,
  runE2,
  createWithRetry,
  usageOf,
  seedOf,
  shuffle,
  TransportError,
  cacheMisses,
  analyze,
  failsBar,
  noPassReasons,
  exitCodeOf,
  sizing,
  makeBudget,
  renderReport,
  resultName,
  lossyText,
  slotKeyOf,
  sumsEntry,
  GateError,
  STAGES,
  MODELS,
  MAX_TOKENS,
  EFFORT,
  CACHE_CONTROL,
  MIN_PREFIX_TOKENS,
  PILOT_TASKS,
  PILOT_SEED,
  RETRY_DELAYS_MS,
  TASKS_SUMS_NAME,
  PROFILES_SUMS_NAME,
  ATOMS_SUMS_NAME,
  TOOL_CHOICE,
  EXIT,
  DEFAULT_FILES,
};

if (require.main === module) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(e && e.status ? `Claude API error ${e.status}: ${e.message}` : e);
      process.exitCode = 1;
    },
  );
}
