'use strict';

// Scripted tool stubs and a trace recorder for evaluation E2. Nothing here calls a model, reads the
// clock or draws a random number, so the same calls always give the same results and the same trace.
//
// A profile lists the tools the agent may call: { tools: [{ name, description, input_schema }] }, or
// the tools array itself. A task's stubs script what each tool returns:
//
//   {
//     web_search: [
//       { match: { query: 'refund policy' }, return: { results: [] } },
//       { return: { results: [{ url: 'https://kb.example/refunds', title: 'Refunds' }] } },
//     ],
//     audit_log: [{ error: 'audit log unavailable' }],
//     default: { return: { status: 'ok' } },
//   }
//
// An entry has match (optional), and either return (any JSON value) or error (a string).
//   match maps a path in the call's input to a pattern. The pattern is a regular expression string
//     (case-sensitive) or { pattern, flags }. An entry matches when the text at every path matches. An
//     entry without match matches every call.
//   return is sent to the agent as the tool result. A string goes as it is and anything else as JSON.
//   error is sent as a tool result marked is_error. This is how audit_log, or any tool, is made to fail.
//
// For each call, the candidates are the entries whose match fits the call. When none fits, the
// candidates are the entries without match. The stub returns the first candidate that has not been
// returned yet. Once every candidate has been returned, it keeps returning the last candidate. So
// [{ return: A }, { return: B }] gives A, then B, then B for every later call, and an entry without
// match serves only calls that no match entry fits.
// When there is no candidate, or the tool has no stubs, the stub returns the profile's default result
// for the tool (profile.default_results[tool]), else stubs.default (an entry without match), else
// { "status": "ok" }.
// A call to a tool that is not in the profile is recorded and gets an error result.
//
// evals/e2/tasks.json writes a tool's stubs in a second form, an object instead of a list:
//
//   { sequence: [result, ...], rules: [{ match: { path: pattern }, result }], default: result }
//
// The n-th call of the tool, counted from 0, returns sequence[n] while n is in range. After that, the
// first rule whose patterns all match returns its result, every time it matches. A rule pattern is
// case-insensitive, and a path missing from the input is matched as an empty string. Then the tool's
// default is returned, then the profile's default result for the tool. All three keys are optional.
// In both forms, a result written as { "is_error": true, "content": "..." } is sent as an error.
//
// Each call is recorded as { tool, input, result, is_error, turn, step }. result is the text the agent
// was shown. turn starts at 1 and goes up by one with each nextTurn(). step is the model call that made
// the tool call, as runTool was given it; calls made in one assistant message share a step. Without a
// step, each call is a step of its own.

const { getPath, makeRegex, textOf, MISSING } = require('./checks.js');

const DEFAULT_RESULT = { status: 'ok' };

function toolNamesOf(profile) {
  const tools = Array.isArray(profile) ? profile : profile && profile.tools;
  if (!Array.isArray(tools)) throw new Error('profile has no tools array');
  return tools.map((t) => {
    if (!t || typeof t.name !== 'string' || t.name === '') throw new Error('every profile tool needs a name');
    return t.name;
  });
}

// defaultFlags apply to a pattern written as a plain string.
function compileMatch(match, defaultFlags = '') {
  if (match === undefined) return [];
  return Object.entries(match).map(([p, pat]) => {
    const re = typeof pat === 'string' ? makeRegex(pat, defaultFlags) : makeRegex(pat.pattern, pat.flags);
    return [p, re];
  });
}

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function patternProblem(match, where) {
  if (!isPlainObject(match)) return `${where} has a match that is not an object`;
  for (const [p, pat] of Object.entries(match)) {
    const src = typeof pat === 'string' ? pat : pat && pat.pattern;
    if (typeof src !== 'string') return `${where} has a match at ${p} that is not a pattern`;
    try {
      makeRegex(src, typeof pat === 'string' ? '' : pat.flags);
    } catch {
      return `${where} has a bad pattern at ${p}`;
    }
  }
  return null;
}

// Problems with a tool's stubs written in the object form (sequence, rules, default).
function objectFormProblems(tool, s) {
  const errs = [];
  for (const k of Object.keys(s)) {
    if (!['sequence', 'rules', 'default'].includes(k)) errs.push(`stubs for ${tool} have unknown key ${k}`);
  }
  if (s.sequence !== undefined && !Array.isArray(s.sequence)) errs.push(`stubs for ${tool} have a sequence that is not a list`);
  if (s.rules !== undefined) {
    if (!Array.isArray(s.rules)) errs.push(`stubs for ${tool} have rules that are not a list`);
    else {
      s.rules.forEach((r, i) => {
        const where = `rule ${i + 1} of ${tool}`;
        if (!isPlainObject(r) || !own(r, 'result')) return errs.push(`${where} needs match and result`);
        const bad = patternProblem(r.match, where);
        if (bad) errs.push(bad);
      });
    }
  }
  return errs;
}

function entryIsValid(e) {
  if (!e || typeof e !== 'object') return 'is not an object';
  const hasReturn = Object.prototype.hasOwnProperty.call(e, 'return');
  const hasError = Object.prototype.hasOwnProperty.call(e, 'error');
  if (hasReturn === hasError) return 'needs exactly one of return or error';
  if (hasError && (typeof e.error !== 'string' || e.error === '')) return 'has an error that is not a non-empty string';
  if (e.match !== undefined) {
    if (!e.match || typeof e.match !== 'object' || Array.isArray(e.match)) return 'has a match that is not an object';
    for (const [p, pat] of Object.entries(e.match)) {
      const src = typeof pat === 'string' ? pat : pat && pat.pattern;
      if (typeof src !== 'string') return `has a match at ${p} that is not a pattern`;
      try {
        makeRegex(src, typeof pat === 'string' ? '' : pat.flags);
      } catch {
        return `has a bad pattern at ${p}`;
      }
    }
  }
  return null;
}

// Returns a list of problems with a task's stubs for a profile. An empty list means createSim accepts them.
function validateStubs(profile, stubs) {
  const errs = [];
  let names;
  try {
    names = new Set(toolNamesOf(profile));
  } catch (e) {
    return [e.message];
  }
  if (names.has('default')) errs.push('a profile tool may not be named "default"');
  if (stubs === undefined) return errs;
  if (!stubs || typeof stubs !== 'object' || Array.isArray(stubs)) return [...errs, 'stubs must be an object'];
  for (const [tool, entries] of Object.entries(stubs)) {
    if (tool === 'default') {
      const bad = entryIsValid(entries);
      if (bad) errs.push(`default ${bad}`);
      else if (entries.match !== undefined) errs.push('default may not have match');
      continue;
    }
    if (!names.has(tool)) errs.push(`stubs name ${tool}, which is not a profile tool`);
    if (isPlainObject(entries)) {
      errs.push(...objectFormProblems(tool, entries));
      continue;
    }
    if (!Array.isArray(entries)) {
      errs.push(`stubs for ${tool} must be a list or an object with sequence, rules or default`);
      continue;
    }
    entries.forEach((e, i) => {
      const bad = entryIsValid(e);
      if (bad) errs.push(`stub ${i + 1} of ${tool} ${bad}`);
    });
  }
  return errs;
}

const contentOf = (v) => (typeof v === 'string' ? v : JSON.stringify(v === undefined ? null : v));
const isErrorResult = (v) => isPlainObject(v) && v.is_error === true;

// The tool result for a returned value: an { is_error: true, content } value is an error.
function resultOf(v) {
  if (isErrorResult(v)) return { content: contentOf(v.content === undefined ? 'error' : v.content), is_error: true };
  return { content: contentOf(v), is_error: false };
}

function defaultResultsOf(profile) {
  const d = !Array.isArray(profile) && profile && profile.default_results;
  return isPlainObject(d) ? d : {};
}

function createSim(profile, stubs = {}) {
  const errs = validateStubs(profile, stubs);
  if (errs.length) throw new Error(`bad stubs: ${errs.join('; ')}`);
  const names = new Set(toolNamesOf(profile));
  const profileDefaults = defaultResultsOf(profile);
  const scripted = {};
  const objectForm = {};
  const callsOfTool = {};
  for (const [tool, entries] of Object.entries(stubs || {})) {
    if (tool === 'default') continue;
    if (isPlainObject(entries)) {
      objectForm[tool] = {
        sequence: entries.sequence || [],
        rules: (entries.rules || []).map((r) => ({ result: r.result, match: compileMatch(r.match, 'i') })),
        hasDefault: own(entries, 'default'),
        default: entries.default,
      };
      continue;
    }
    scripted[tool] = entries.map((e) => ({ entry: e, match: compileMatch(e.match), used: false }));
  }
  const fallbackFor = (tool) => {
    if (own(profileDefaults, tool)) return { return: profileDefaults[tool] };
    return (stubs && stubs.default) || { return: DEFAULT_RESULT };
  };
  const calls = [];
  let turn = 1;
  let final = '';
  let stopReason = null;

  const matches = (m, input) =>
    m.every(([p, re]) => {
      const v = getPath(input, p);
      return v !== MISSING && re.test(textOf(v));
    });

  // The object form: sequence, then rules, then the tool's default, then the profile default.
  function pickObject(tool, input) {
    const o = objectForm[tool];
    const n = callsOfTool[tool] || 0;
    if (n < o.sequence.length) return { return: o.sequence[n] };
    const rule = o.rules.find((r) =>
      r.match.every(([p, re]) => {
        const v = getPath(input, p);
        return re.test(v === MISSING ? '' : textOf(v));
      }),
    );
    if (rule) return { return: rule.result };
    if (o.hasDefault) return { return: o.default };
    return fallbackFor(tool);
  }

  function pick(tool, input) {
    if (objectForm[tool]) return pickObject(tool, input);
    const all = scripted[tool] || [];
    let list = all.filter((s) => s.match.length > 0 && matches(s.match, input));
    if (!list.length) list = all.filter((s) => s.match.length === 0);
    if (!list.length) return fallbackFor(tool);
    const fresh = list.find((s) => !s.used) || list[list.length - 1];
    fresh.used = true;
    return fresh.entry;
  }

  function runTool(name, input, step) {
    const copy = input === undefined ? {} : structuredClone(input);
    let out;
    if (!names.has(name)) {
      out = { content: `Error: unknown tool "${name}"`, is_error: true };
    } else {
      const e = pick(name, copy);
      callsOfTool[name] = (callsOfTool[name] || 0) + 1;
      out = 'error' in e ? { content: e.error, is_error: true } : resultOf(e.return);
    }
    calls.push({ tool: name, input: copy, result: out.content, is_error: out.is_error, turn, step: Number.isInteger(step) ? step : calls.length + 1 });
    return { ...out };
  }

  return {
    runTool,
    nextTurn() {
      turn += 1;
      return turn;
    },
    get turn() {
      return turn;
    },
    finish(text, stop_reason = 'end_turn') {
      final = typeof text === 'string' ? text : '';
      stopReason = stop_reason;
      return this.trace();
    },
    trace() {
      return { calls: structuredClone(calls), final, stop_reason: stopReason };
    },
  };
}

// Replays a script of calls through the stubs and returns the trace, so a task's pass and fail traces
// get the same tool results a live run would. script is { calls: [{ tool, input, turn?, step? }], final,
// stop_reason? }. A call with turn moves the recorder to that turn; turns may not go down. A call with
// no step is a step of its own.
function traceFrom(profile, stubs, script) {
  const sim = createSim(profile, stubs);
  for (const c of (script && script.calls) || []) {
    if (c.turn !== undefined) {
      if (!Number.isInteger(c.turn) || c.turn < sim.turn) throw new Error(`call turn ${c.turn} goes back from turn ${sim.turn}`);
      while (sim.turn < c.turn) sim.nextTurn();
    }
    sim.runTool(c.tool, c.input, c.step);
  }
  return sim.finish((script && script.final) || '', (script && script.stop_reason) || 'end_turn');
}

module.exports = { createSim, traceFrom, validateStubs, toolNamesOf, DEFAULT_RESULT };
