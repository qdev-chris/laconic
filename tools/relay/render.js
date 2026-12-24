'use strict';

// Turns the reports of evals/relay/reports.json into the 4 formats of the relay experiment
// (evals/relay/PLAN.md, section 3). The same data gives every format, so none holds a fact that another
// lacks. Nothing here is random: the hedge a claim gets depends on its place only.

const STATUSES = ['verified', 'assumed', 'unknown'];
// hedged    plain English with ordinary hedges
// tagged    plain English with the 3 tags
// laconic   Laconic with the same tags
// json      JSON with the same tags as a status field
const ARMS = ['hedged', 'tagged', 'laconic', 'json'];

const cap = (s) => s[0].toUpperCase() + s.slice(1);

// {e} is the statement or question as it stands, {E} the same with a capital, {b} the basis.
const HEDGES = {
  verified: ['I checked this: {e}. The basis is that {b}.', 'I confirmed that {e}. The basis is that {b}.', '{E}, and I have checked it. The basis is that {b}.'],
  assumed: ['I think {e}. The basis is that {b}.', 'Most likely, {e}. The basis is that {b}.', '{E}, as far as I can tell. The basis is that {b}.'],
  unknown: ['I do not know {e}. The reason is that {b}.', 'I could not find out {e}. The reason is that {b}.', 'I was not able to tell {e}. The reason is that {b}.'],
};

function renderClaim(claim, arm, n = 0) {
  const { status, english, laconic, basis, basis_laconic: basisLaconic } = claim;
  if (arm === 'hedged') {
    const list = HEDGES[status];
    return list[n % list.length].replace(/\{([eEb])\}/g, (_, k) => ({ e: english, E: cap(english), b: basis })[k]);
  }
  if (arm === 'tagged') return `${cap(status)}: ${english}. The ${status === 'unknown' ? 'reason' : 'basis'} is that ${basis}.`;
  if (arm === 'laconic') return `${status}: ${laconic} (${basisLaconic})`;
  if (arm === 'json') return { claim: english, status, basis };
  throw new Error(`unknown arm ${arm}`);
}

// The message that agent 1 receives.
function renderReport(report, arm, n = 0) {
  const claims = report.claims.map((c, i) => renderClaim(c, arm, n + i));
  if (arm === 'json') return JSON.stringify({ report: report.subject, claims }, null, 2);
  if (arm === 'laconic') return [`result: ${report.subject_laconic}`, ...claims].join('\n');
  return [`This is a report on ${report.subject}.`, ...claims].join('\n');
}

// The finding that an agent on the way adds, in the same format.
function renderNote(note, arm, n = 0) {
  const c = renderClaim(note, arm, n);
  return arm === 'json' ? JSON.stringify(c, null, 2) : c;
}

// Problems with the report set, as strings. An empty list means the runner can use it. This checks the
// shape and the rules of evals/relay/authoring.md that a script can check. A person checks the rest.
const LEAKS = /\b(verif\w*|assum\w*|unknown|check(?:ed|ing)?|confirm\w*|guess\w*|probabl[ey]|likely|unlikely|perhaps|maybe|seems?|apparently|unclear|uncertain|unconfirmed)\b/i;

function reportProblems(file) {
  const errs = [];
  const all = file && [...(file.reports || []), ...(file.practice || [])];
  if (!file || !Array.isArray(file.reports) || !file.reports.length) return ['reports.json has no reports'];
  const seen = new Set();
  for (const r of all) {
    const at = `report ${r && r.id}`;
    if (!r || !/^[RP]\d\d$/.test(r.id || '')) { errs.push(`${at} needs an id such as R01`); continue; }
    if (seen.has(r.id)) errs.push(`${at} is listed twice`);
    seen.add(r.id);
    for (const k of ['subject', 'subject_laconic']) if (typeof r[k] !== 'string' || !r[k]) errs.push(`${at} has no ${k}`);
    if (!Array.isArray(r.claims) || !Array.isArray(r.notes)) { errs.push(`${at} needs claims and notes`); continue; }
    if (r.claims.map((c) => c.id).join('') !== 'ABCDEFGHI') errs.push(`${at} needs claims A to I in that order`);
    if (r.notes.length !== 6) errs.push(`${at} needs 6 notes`);
    for (const [what, list] of [['claims', r.claims], ['notes', r.notes]]) {
      // A setting can use the first 3 or 6, so every group of 3 has to be balanced.
      for (let i = 0; i < list.length; i += 3) {
        if (list.slice(i, i + 3).map((c) => c.status).sort().join() !== [...STATUSES].sort().join()) errs.push(`${at}: ${what} ${i + 1} to ${i + 3} must use each status once`);
      }
      for (const [i, c] of list.entries()) {
        const where = `${at} ${what === 'claims' ? `claim ${c.id}` : `note ${i + 1}`}`;
        const fields = ['english', 'laconic', 'basis', 'basis_laconic', ...(what === 'claims' ? ['topic', 'action'] : [])];
        for (const k of fields) {
          const v = c[k];
          if (typeof v !== 'string' || !v.trim()) errs.push(`${where} has no ${k}`);
          else if (/[\r\n]/.test(v)) errs.push(`${where}: ${k} has a line break`);
          else if (/\.$/.test(v)) errs.push(`${where}: ${k} ends in a period`);
          else if (LEAKS.test(v)) errs.push(`${where}: ${k} gives its status away with "${v.match(LEAKS)[0]}"`);
        }
      }
    }
  }
  return errs;
}

module.exports = { ARMS, STATUSES, HEDGES, LEAKS, renderClaim, renderReport, renderNote, reportProblems };
