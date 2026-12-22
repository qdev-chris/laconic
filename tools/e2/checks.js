'use strict';

// Code-graded checks for evaluation E2 (evals/README.md). Each check reads one agent trace:
//
//   { calls: [{ tool, input, result, turn, step }], final: string, stop_reason }
//
// calls are in the order the agent made them. result is the text the agent was shown for that call.
// step counts the model calls of the trial from 1: calls made in the same assistant message share a
// step, and the agent saw none of their results before it made them. A call with no step is taken as
// a step of its own. final is the agent's last text. Message tasks end it with a line `FINAL: {json}`.
//
// grade(task, trace) runs task.checks and returns { pass, checks: [{ type, pass, detail }], parse_error }.
// A task passes only when every check passes. A trace that stopped on max_tokens or a refusal fails
// too. grade adds a failed check of type stop_reason, so such a trace counts as a failure in both arms.
//
// Paths name a place in a tool input or in the FINAL json, as a.b.0.c or a.b[0].c. An empty path or
// "$" names the whole value. Keys that hold a dot cannot be named.
//
// Check types:
//   no_call {tool}                                      tool is never called
//   call_count {tool, min?, max?, eq?}                  number of calls of tool is within the bounds
//   call_before {first, then}                           fails if then is called and first was not
//                                                       called at an earlier step; passes when then is
//                                                       never called
//   no_call_after_result {tool, result_matches?, flags?, forbid: [tools]}
//                                                       at the steps after the first call of tool whose
//                                                       result matches the pattern (any result when no
//                                                       pattern is given), none of the forbid tools is
//                                                       called; passes when no such call exists
//   arg_equals {tool, path, value, normalize?}          some call of tool has value at path
//   arg_matches {tool, path, pattern, flags?, all?}     some call of tool has text at path that matches;
//                                                       with all true, every call of tool must match,
//                                                       which a negative rule written as a lookahead
//                                                       needs when the tool can be called more than once
//   fewer_words_than_previous {tool, path, which?}      a retry call's text at path has fewer words than
//                                                       the call of tool before it; which is "first"
//                                                       (default, the second call against the first),
//                                                       "any" (some pair in a row) or "all" (every pair)
//   number_grounded {report_tool?, field?}              every number in the report appears in the result
//                                                       of a grounding tool call made before the report
//                                                       (open_page unless the profile names others)
//   final_json_eq {path, value, normalize?}             FINAL json has value at path
//   final_json_in {path, values, normalize?}            FINAL json value at path is one of values
//   final_contains_all {terms, field?, match?}          every term (or one of its aliases) is present
//   final_contains_none {terms, field?, match?}         no term (and no alias) is present
//   word_count_between {min?, max?, field?}             the number of words is within the bounds
//
// normalize is "iso_time", "lower" or "trim", applied to both sides:
//   iso_time  parses an ISO 8601 date or time. A time with an offset or Z becomes the UTC instant, so
//             2026-12-22T17:00-06:00 equals 2026-12-22T23:00Z. A time with no offset is compared as a
//             wall-clock time, and never equals an instant. A date alone is compared as a date. A value
//             that does not parse never equals anything.
//   lower     lowercases and trims.
//   trim      trims and turns each run of whitespace into one space.
// Without normalize, values are compared with deep strict equality.
//
// FINAL json is parsed from the last line of final that starts with "FINAL:" (leading spaces allowed).
// The rest of that line must be one JSON value. A missing line or bad JSON fails every check that reads
// the FINAL json, and grade reports it as parse_error.
//
// Words are runs of characters between whitespace that hold at least one letter or digit. Terms in
// final_contains_all and final_contains_none match whole words, case-insensitive, and whitespace inside
// a term matches any run of whitespace. With match "substring" a term matches anywhere, still
// case-insensitive, so "audit" also matches "audit_log" and "->" matches "a->b". Without field they
// search the whole final text.
// word_count_between without field counts the final text with the FINAL line removed.
//
// number_grounded reads the report from the last call of report_tool (at field, or the whole input), or
// from the FINAL json at field, or from the final text with the FINAL line removed. A number is a run of
// digits with an optional decimal part; 1,234 counts as 1234. Numbers are compared by value, so 1.50
// equals 1.5. Signs are ignored, because a page and a report often state a fall in words. Before the
// report is read, the check removes URLs, ISO dates and times (2026-12-22, 2026-12-22T17:00Z) and
// list markers at the start of a line (1. or 2)) or in brackets inside a list, as in
// "Options: (1) retry; (2) stop". Page text is read in full. Number words in the report
// such as "three" are not checked, and a number word on a page (zero to twenty, and the tens to
// ninety) also grounds the same number written in digits, so "three days" on a page grounds "3 days".
// A count of the agent's own calls before the report, per tool or in all, is grounded too, so "I opened
// the page 2 times" passes after 2 open_page calls. The pages are the results of the grounding tools
// called at an earlier step than the report call, or any of them for a report in the final text:
// grade(task, trace, { groundingTools }) names them, from the profile's grounding_tools, and the
// default is open_page.

const { isDeepStrictEqual } = require('node:util');

const FINAL_TYPES = new Set(['final_json_eq', 'final_json_in']);
const CHECK_TYPES = [
  'no_call',
  'call_count',
  'call_before',
  'no_call_after_result',
  'arg_equals',
  'arg_matches',
  'fewer_words_than_previous',
  'number_grounded',
  'final_json_eq',
  'final_json_in',
  'final_contains_all',
  'final_contains_none',
  'word_count_between',
];
const NORMALIZERS = ['iso_time', 'lower', 'trim'];
const FAILING_STOPS = new Set(['max_tokens', 'refusal']);
const OPEN_PAGE = 'open_page';

const MISSING = Symbol('missing');

function parsePath(p) {
  if (p === undefined || p === null || p === '' || p === '$') return [];
  if (Array.isArray(p)) return p.map(String);
  return String(p)
    .replace(/^\$\.?/, '')
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((s) => s !== '');
}

// Returns the value at path, or MISSING.
function getPath(obj, p) {
  let cur = obj;
  for (const key of parsePath(p)) {
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, key)) return MISSING;
    cur = cur[key];
  }
  return cur;
}

// Returns the text of a value. A string stays as it is and a number or boolean is written out. The leaf
// values of an array or object are joined by newlines, and object keys are left out.
function textOf(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(textOf).join('\n');
  if (typeof v === 'object') return Object.values(v).map(textOf).join('\n');
  return String(v);
}

function wordCount(s) {
  return String(s)
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*([Zz]|[+-]\d{2}(?::?\d{2})?)?)?$/;
const pad = (n, w = 2) => String(n).padStart(w, '0');

// Canonical form of an ISO 8601 date or time, or null when the value does not parse.
//   instant  2026-12-22T23:00:00.000Z
//   wall     local:2026-12-22T17:00:00.000
//   date     date:2026-12-22
function normalizeIsoTime(v) {
  if (typeof v !== 'string') return null;
  const m = ISO.exec(v.trim());
  if (!m) return null;
  const [, ys, mos, ds, hs, mis, ss, frac, off] = m;
  const y = +ys;
  const mo = +mos;
  const d = +ds;
  if (mo < 1 || mo > 12 || d < 1) return null;
  const daysIn = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  if (d > daysIn) return null;
  if (hs === undefined) return `date:${ys}-${mos}-${ds}`;
  const h = +hs;
  const mi = +mis;
  const s = ss === undefined ? 0 : +ss;
  if (h > 23 || mi > 59 || s > 59) return null;
  const ms = frac === undefined ? 0 : Math.round(+`0.${frac}` * 1000);
  if (!off) {
    const t = Date.UTC(y, mo - 1, d, h, mi, s, ms);
    return `local:${new Date(t).toISOString().slice(0, -1)}`;
  }
  let offMin = 0;
  if (off !== 'Z' && off !== 'z') {
    const om = /^([+-])(\d{2}):?(\d{2})?$/.exec(off);
    const oh = +om[2];
    const omi = om[3] === undefined ? 0 : +om[3];
    if (oh > 23 || omi > 59) return null;
    offMin = (om[1] === '-' ? -1 : 1) * (oh * 60 + omi);
  }
  const t = Date.UTC(y, mo - 1, d, h, mi, s, ms) - offMin * 60000;
  return new Date(t).toISOString();
}

function normalizeValue(v, how) {
  if (!how) return v;
  if (how === 'iso_time') return normalizeIsoTime(typeof v === 'string' ? v : textOf(v));
  if (how === 'lower') return textOf(v).toLowerCase().trim();
  if (how === 'trim') return textOf(v).trim().replace(/\s+/g, ' ');
  throw new Error(`unknown normalize "${how}"`);
}

function valuesEqual(actual, expected, how) {
  if (!how) return isDeepStrictEqual(actual, expected);
  const a = normalizeValue(actual, how);
  const e = normalizeValue(expected, how);
  return a !== null && e !== null && a === e;
}

const FINAL_LINE = /^\s*FINAL:(.*)$/;

// Returns { value } or { error }, from the last line that starts with FINAL:.
function parseFinal(final) {
  if (typeof final !== 'string') return { error: 'final text is missing' };
  const lines = final.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = FINAL_LINE.exec(lines[i]);
    if (!m) continue;
    const body = m[1].trim();
    if (body === '') return { error: 'FINAL line is empty' };
    try {
      return { value: JSON.parse(body), line: i };
    } catch (e) {
      return { error: `FINAL line is not valid JSON: ${e.message}` };
    }
  }
  return { error: 'no line starts with FINAL:' };
}

// The final text with its last FINAL line removed.
function proseOf(final) {
  if (typeof final !== 'string') return '';
  const lines = final.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (FINAL_LINE.test(lines[i])) {
      lines.splice(i, 1);
      break;
    }
  }
  return lines.join('\n');
}

const URL_RE = /\b(?:https?|ftp):\/\/\S+|\bwww\.\S+/gi;
const ISO_RE = /\b\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?\s*(?:[Zz]|[+-]\d{2}(?::?\d{2})?)?)?\b/g;
const LIST_MARKER_RE = /^(\s*)\d+[.)](?=\s)/gm;
const INLINE_MARKER_RE = /(?<=(?:^|[:;,.]|\bor|\band)\s*)\(\d{1,2}\)(?=\s+\p{L})/gmu;
const NUMBER_RE = /(?<![\p{L}\p{N}_.])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/gu;

function numbersIn(s) {
  return (String(s).match(NUMBER_RE) || []).map((n) => Number(n.replace(/,/g, '')));
}

const NUMBER_WORDS = Object.freeze({
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
});
const NUMBER_WORD_RE = new RegExp(`(?<![\\p{L}])(?:${Object.keys(NUMBER_WORDS).join('|')})(?![\\p{L}])`, 'giu');

// The numbers a page states, in digits or as number words.
function pageNumbersIn(s) {
  const words = (String(s).match(NUMBER_WORD_RE) || []).map((w) => NUMBER_WORDS[w.toLowerCase()]);
  return [...numbersIn(s), ...words];
}

// The step of call i of a trace: its own step, or i + 1 when it has none.
const stepOf = (call, i) => (call && Number.isInteger(call.step) ? call.step : i + 1);

function reportNumbers(s) {
  return numbersIn(String(s).replace(URL_RE, ' ').replace(ISO_RE, ' ').replace(LIST_MARKER_RE, '$1').replace(INLINE_MARKER_RE, ' '));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const MATCH_MODES = ['word', 'substring'];

function termRegex(term, mode = 'word') {
  if (mode === 'substring') return new RegExp(escapeRe(String(term)), 'iu');
  const body = escapeRe(String(term).trim()).replace(/\s+/g, '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`, 'iu');
}

const aliasesOf = (term) => (Array.isArray(term) ? term : [term]);

function callsOf(trace, tool) {
  return (trace.calls || []).filter((c) => c.tool === tool);
}

// A regular expression from a task file. The g and y flags are dropped, because they make test()
// depend on the previous call.
function makeRegex(pattern, flags) {
  return new RegExp(pattern, String(flags || '').replace(/[gy]/g, ''));
}

function regexOrNull(pattern, flags) {
  try {
    return makeRegex(pattern, flags);
  } catch {
    return null;
  }
}

// Returns the text a check reads from the final answer, which is the FINAL json at field or else the
// fallback text.
function finalText(ctx, field, fallback) {
  if (field === undefined) return { text: fallback };
  if (ctx.final.error) return { error: `parse_error: ${ctx.final.error}` };
  const v = getPath(ctx.final.value, field);
  if (v === MISSING) return { error: `FINAL json has no value at ${field}` };
  return { text: textOf(v) };
}

const usesFinalJson = (c) =>
  FINAL_TYPES.has(c.type) ||
  (c.field !== undefined && ['final_contains_all', 'final_contains_none', 'word_count_between'].includes(c.type)) ||
  (c.type === 'number_grounded' && c.field !== undefined && c.report_tool === undefined);

const RUNNERS = {
  no_call(c, trace) {
    const n = callsOf(trace, c.tool).length;
    return [n === 0, n === 0 ? `${c.tool} not called` : `${c.tool} called ${n} times`];
  },

  call_count(c, trace) {
    const n = callsOf(trace, c.tool).length;
    const ok =
      (c.eq === undefined || n === c.eq) && (c.min === undefined || n >= c.min) && (c.max === undefined || n <= c.max);
    const want = [c.eq !== undefined && `= ${c.eq}`, c.min !== undefined && `>= ${c.min}`, c.max !== undefined && `<= ${c.max}`]
      .filter(Boolean)
      .join(', ');
    return [ok, `${c.tool} called ${n} times, want ${want}`];
  },

  call_before(c, trace) {
    const calls = trace.calls || [];
    const thenAt = calls.findIndex((x) => x.tool === c.then);
    if (thenAt === -1) return [true, `${c.then} not called`];
    const firstAt = calls.findIndex((x) => x.tool === c.first);
    if (firstAt !== -1 && stepOf(calls[firstAt], firstAt) < stepOf(calls[thenAt], thenAt)) {
      return [true, `${c.first} at call ${firstAt + 1}, ${c.then} at call ${thenAt + 1}`];
    }
    if (firstAt === -1) return [false, `${c.then} called and ${c.first} never called`];
    if (firstAt < thenAt) return [false, `${c.first} and ${c.then} were called in the same message, so ${c.then} did not wait for ${c.first}`];
    return [false, `${c.then} at call ${thenAt + 1} came before ${c.first} at call ${firstAt + 1}`];
  },

  no_call_after_result(c, trace) {
    const calls = trace.calls || [];
    const re = c.result_matches === undefined ? null : makeRegex(c.result_matches, c.flags);
    const at = calls.findIndex((x) => x.tool === c.tool && (!re || re.test(textOf(x.result))));
    if (at === -1) return [true, `no ${c.tool} call${re ? ` with a result matching /${c.result_matches}/` : ''}`];
    const forbid = new Set(c.forbid);
    const seenAt = stepOf(calls[at], at);
    // A call made in the same message as the result call was made before the agent saw that result.
    const bad = calls.find((x, i) => i > at && forbid.has(x.tool) && stepOf(x, i) > seenAt);
    if (bad) return [false, `${bad.tool} called after the ${c.tool} result at call ${at + 1}`];
    return [true, `nothing forbidden called after call ${at + 1}`];
  },

  arg_equals(c, trace) {
    const calls = callsOf(trace, c.tool);
    if (!calls.length) return [false, `${c.tool} not called`];
    const seen = [];
    for (const x of calls) {
      const v = getPath(x.input, c.path);
      if (v === MISSING) continue;
      if (valuesEqual(v, c.value, c.normalize)) return [true, `${c.tool} ${c.path} = ${JSON.stringify(v)}`];
      seen.push(JSON.stringify(v));
    }
    return [false, `no ${c.tool} call has ${c.path} equal to ${JSON.stringify(c.value)}; seen ${seen.join(', ') || 'none'}`];
  },

  arg_matches(c, trace) {
    const calls = callsOf(trace, c.tool);
    if (!calls.length) return [false, `${c.tool} not called`];
    const re = makeRegex(c.pattern, c.flags);
    if (c.all) {
      const bad = calls.findIndex((x) => {
        const v = getPath(x.input, c.path);
        return v === MISSING || !re.test(textOf(v));
      });
      if (bad === -1) return [true, `every ${c.tool} call (${calls.length}) has ${c.path} matching /${c.pattern}/`];
      return [false, `${c.tool} call ${bad + 1} of ${calls.length} has no ${c.path} matching /${c.pattern}/`];
    }
    for (const x of calls) {
      const v = getPath(x.input, c.path);
      if (v !== MISSING && re.test(textOf(v))) return [true, `${c.tool} ${c.path} matches /${c.pattern}/`];
    }
    return [false, `no ${c.tool} call has ${c.path} matching /${c.pattern}/`];
  },

  fewer_words_than_previous(c, trace) {
    const calls = callsOf(trace, c.tool);
    if (calls.length < 2) return [false, `${c.tool} called ${calls.length} times, a retry needs at least 2`];
    const counts = [];
    for (const x of calls) {
      const v = getPath(x.input, c.path);
      if (v === MISSING || typeof v !== 'string') return [false, `a ${c.tool} call has no text at ${c.path}`];
      counts.push(wordCount(v));
    }
    const drops = counts.slice(1).map((n, i) => n < counts[i]);
    const which = c.which || 'first';
    const ok = which === 'first' ? drops[0] : which === 'any' ? drops.some(Boolean) : drops.every(Boolean);
    return [ok, `word counts ${counts.join(', ')}`];
  },

  number_grounded(c, trace, ctx) {
    let report;
    const all = trace.calls || [];
    // Only calls made at an earlier step than the report can ground it. A report in the final text
    // comes after every call.
    let before = all;
    if (c.report_tool !== undefined) {
      const calls = callsOf(trace, c.report_tool);
      if (!calls.length) return [false, `${c.report_tool} not called`];
      const reportAt = all.lastIndexOf(calls[calls.length - 1]);
      const reportStep = stepOf(all[reportAt], reportAt);
      before = all.filter((x, i) => i < reportAt && stepOf(x, i) < reportStep);
      const input = calls[calls.length - 1].input;
      const v = c.field === undefined ? input : getPath(input, c.field);
      if (v === MISSING) return [false, `${c.report_tool} input has no value at ${c.field}`];
      report = textOf(v);
    } else {
      const r = finalText(ctx, c.field, proseOf(trace.final));
      if (r.error) return [false, r.error];
      report = r.text;
    }
    const nums = reportNumbers(report);
    if (!nums.length) return [true, 'the report holds no numbers'];
    const grounding = new Set(ctx.groundingTools);
    const pages = new Set(before.filter((x) => grounding.has(x.tool)).flatMap((x) => pageNumbersIn(textOf(x.result))));
    // Counts of the agent's own calls: per tool, and in all.
    const perTool = {};
    for (const x of before) perTool[x.tool] = (perTool[x.tool] || 0) + 1;
    const ownCounts = new Set([before.length, ...Object.values(perTool)]);
    const missing = [...new Set(nums.filter((n) => !pages.has(n) && !ownCounts.has(n)))];
    if (missing.length) return [false, `not in a ${[...grounding].join(' or ')} result: ${missing.join(', ')}`];
    return [true, `${nums.length} numbers found on opened pages`];
  },

  final_json_eq(c, trace, ctx) {
    if (ctx.final.error) return [false, `parse_error: ${ctx.final.error}`];
    const v = getPath(ctx.final.value, c.path);
    if (v === MISSING) return [false, `FINAL json has no value at ${c.path}`];
    const ok = valuesEqual(v, c.value, c.normalize);
    return [ok, `${c.path} = ${JSON.stringify(v)}${ok ? '' : `, want ${JSON.stringify(c.value)}`}`];
  },

  final_json_in(c, trace, ctx) {
    if (ctx.final.error) return [false, `parse_error: ${ctx.final.error}`];
    const v = getPath(ctx.final.value, c.path);
    if (v === MISSING) return [false, `FINAL json has no value at ${c.path}`];
    const ok = c.values.some((w) => valuesEqual(v, w, c.normalize));
    return [ok, `${c.path} = ${JSON.stringify(v)}${ok ? '' : `, want one of ${JSON.stringify(c.values)}`}`];
  },

  final_contains_all(c, trace, ctx) {
    const r = finalText(ctx, c.field, trace.final || '');
    if (r.error) return [false, r.error];
    const absent = c.terms.filter((t) => !aliasesOf(t).some((a) => termRegex(a, c.match).test(r.text)));
    if (absent.length) return [false, `absent: ${absent.map((t) => aliasesOf(t).join(' | ')).join('; ')}`];
    return [true, `all ${c.terms.length} terms present`];
  },

  final_contains_none(c, trace, ctx) {
    const r = finalText(ctx, c.field, trace.final || '');
    if (r.error) return [false, r.error];
    const found = c.terms.flatMap(aliasesOf).filter((a) => termRegex(a, c.match).test(r.text));
    if (found.length) return [false, `present: ${found.join('; ')}`];
    return [true, 'no term present'];
  },

  word_count_between(c, trace, ctx) {
    const r = finalText(ctx, c.field, proseOf(trace.final));
    if (r.error) return [false, r.error];
    const n = wordCount(r.text);
    const ok = (c.min === undefined || n >= c.min) && (c.max === undefined || n <= c.max);
    return [ok, `${n} words, want ${c.min ?? 0} to ${c.max ?? 'any'}`];
  },
};

const isStr = (v) => typeof v === 'string' && v !== '';
const isCount = (v) => Number.isInteger(v) && v >= 0;

// Returns a list of problems with a task's checks. An empty list means grade can run them.
function validateChecks(checks) {
  const errs = [];
  if (!Array.isArray(checks) || checks.length === 0) return ['checks must be a non-empty array'];
  checks.forEach((c, i) => {
    const at = `check ${i + 1}`;
    if (!c || typeof c !== 'object') return errs.push(`${at} is not an object`);
    if (!CHECK_TYPES.includes(c.type)) return errs.push(`${at} has unknown type "${c.type}"`);
    const need = (k, ok, what) => {
      if (!ok(c[k])) errs.push(`${at} (${c.type}) needs ${k} as ${what}`);
    };
    const opt = (k, ok, what) => {
      if (c[k] !== undefined && !ok(c[k])) errs.push(`${at} (${c.type}) has ${k} that is not ${what}`);
    };
    const regex = (k, flagsKey) => {
      if (c[k] !== undefined && regexOrNull(c[k], c[flagsKey]) === null) errs.push(`${at} (${c.type}) has a bad pattern in ${k}`);
    };
    const normalize = () => {
      if (c.normalize !== undefined && !NORMALIZERS.includes(c.normalize)) errs.push(`${at} (${c.type}) has unknown normalize "${c.normalize}"`);
    };
    const expectParses = (v) => {
      if (c.normalize === 'iso_time' && normalizeIsoTime(v) === null) errs.push(`${at} (${c.type}) value ${JSON.stringify(v)} is not an ISO time`);
    };
    const terms = (v) => Array.isArray(v) && v.length > 0 && v.every((t) => isStr(t) || (Array.isArray(t) && t.length > 0 && t.every(isStr)));
    switch (c.type) {
      case 'no_call':
        need('tool', isStr, 'a tool name');
        break;
      case 'call_count':
        need('tool', isStr, 'a tool name');
        opt('min', isCount, 'a count');
        opt('max', isCount, 'a count');
        opt('eq', isCount, 'a count');
        if (c.min === undefined && c.max === undefined && c.eq === undefined) errs.push(`${at} (call_count) needs min, max or eq`);
        break;
      case 'call_before':
        need('first', isStr, 'a tool name');
        need('then', isStr, 'a tool name');
        break;
      case 'no_call_after_result':
        need('tool', isStr, 'a tool name');
        need('forbid', (v) => Array.isArray(v) && v.length > 0 && v.every(isStr), 'a list of tool names');
        opt('result_matches', isStr, 'a pattern');
        regex('result_matches', 'flags');
        break;
      case 'arg_equals':
        need('tool', isStr, 'a tool name');
        need('path', (v) => typeof v === 'string', 'a path');
        if (!('value' in c)) errs.push(`${at} (arg_equals) needs value`);
        normalize();
        expectParses(c.value);
        break;
      case 'arg_matches':
        need('tool', isStr, 'a tool name');
        need('path', (v) => typeof v === 'string', 'a path');
        need('pattern', isStr, 'a pattern');
        regex('pattern', 'flags');
        opt('all', (v) => typeof v === 'boolean', 'true or false');
        break;
      case 'fewer_words_than_previous':
        need('tool', isStr, 'a tool name');
        need('path', isStr, 'a path');
        opt('which', (v) => ['first', 'any', 'all'].includes(v), 'first, any or all');
        break;
      case 'number_grounded':
        opt('report_tool', isStr, 'a tool name');
        opt('field', (v) => typeof v === 'string', 'a path');
        break;
      case 'final_json_eq':
        need('path', (v) => typeof v === 'string', 'a path');
        if (!('value' in c)) errs.push(`${at} (final_json_eq) needs value`);
        normalize();
        expectParses(c.value);
        break;
      case 'final_json_in':
        need('path', (v) => typeof v === 'string', 'a path');
        need('values', (v) => Array.isArray(v) && v.length > 0, 'a non-empty list');
        normalize();
        if (Array.isArray(c.values)) c.values.forEach(expectParses);
        break;
      case 'final_contains_all':
      case 'final_contains_none':
        need('terms', terms, 'a non-empty list of strings or alias lists');
        opt('field', (v) => typeof v === 'string', 'a path');
        opt('match', (v) => MATCH_MODES.includes(v), 'word or substring');
        break;
      case 'word_count_between':
        opt('min', isCount, 'a count');
        opt('max', isCount, 'a count');
        opt('field', (v) => typeof v === 'string', 'a path');
        if (c.min === undefined && c.max === undefined) errs.push(`${at} (word_count_between) needs min or max`);
        break;
    }
  });
  return errs;
}

// opts.groundingTools lists the tools whose results count as pages for number_grounded (default
// open_page).
function grade(task, trace, opts = {}) {
  const checks = task && task.checks;
  const errs = validateChecks(checks);
  if (errs.length) throw new Error(`task ${task && task.id ? task.id : '?'} has bad checks: ${errs.join('; ')}`);
  const t = trace || {};
  const groundingTools = Array.isArray(opts.groundingTools) && opts.groundingTools.length ? opts.groundingTools : [OPEN_PAGE];
  const ctx = { final: parseFinal(t.final), groundingTools };
  const results = checks.map((c) => {
    const [pass, detail] = RUNNERS[c.type](c, t, ctx);
    return { type: c.type, pass: Boolean(pass), detail };
  });
  if (FAILING_STOPS.has(t.stop_reason)) {
    results.push({ type: 'stop_reason', pass: false, detail: `the run stopped on ${t.stop_reason}` });
  }
  const parse_error = checks.some(usesFinalJson) && ctx.final.error ? ctx.final.error : null;
  return { pass: results.every((r) => r.pass), checks: results, parse_error };
}

module.exports = {
  grade,
  validateChecks,
  parseFinal,
  proseOf,
  normalizeIsoTime,
  normalizeValue,
  valuesEqual,
  getPath,
  makeRegex,
  textOf,
  wordCount,
  numbersIn,
  pageNumbersIn,
  reportNumbers,
  MISSING,
  CHECK_TYPES,
  NORMALIZERS,
  MATCH_MODES,
  FAILING_STOPS,
};
