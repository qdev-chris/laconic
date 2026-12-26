'use strict';

// Builds the made-up texts and questions of stage 1 of evals/context/PLAN.md from word lists and a
// fixed seed. No model writes any of it.
//
// A text is about a set of named units. Each unit has some attributes: codes (12 hexadecimal
// characters), numbers (4 to 6 digits) and closed facts (1 of 4 words). The rest is filler that says
// nothing about an attribute, so an attribute that is not given is never stated.

const { mulberry32 } = require('../e2/stats.js');

const LENGTHS = [600, 6000, 24000];
const GENRES = ['report', 'log', 'steps'];
const PER_CELL = 4;
const PER_KIND = 3; // questions of each kind for 1 text
const SEEDS = { full: 20261224, practice: 7, worked: 20261226 };

const ADJECTIVES = 'amber brisk cobalt dusty early faint gentle hollow ivory jagged keen lunar mellow narrow olive plain quiet rapid silver tidal umber velvet woven young'.split(' ');
const NOUNS = 'anchor basket canal drawer engine ferry garden harness island jacket kettle ladder magnet needle orchard pocket quarry relay signal tunnel update valley window yard'.split(' ');
const ATTRIBUTES = {
  build: { type: 'code', ask: 'build id' },
  commit: { type: 'code', ask: 'commit id' },
  trace: { type: 'code', ask: 'trace id' },
  rows: { type: 'number', ask: 'row count' },
  timeout: { type: 'number', ask: 'timeout in milliseconds' },
  size: { type: 'number', ask: 'size in kilobytes' },
  region: { type: 'fact', ask: 'region', choices: ['north', 'south', 'east', 'west'] },
  state: { type: 'fact', ask: 'state', choices: ['active', 'paused', 'queued', 'retired'] },
  priority: { type: 'fact', ask: 'priority', choices: ['low', 'normal', 'high', 'urgent'] },
  team: { type: 'fact', ask: 'team', choices: ['Harbor', 'Summit', 'Meadow', 'Canyon'] },
};
const NAMES = Object.keys(ATTRIBUTES);
const SAY = {
  report: {
    build: (u, v) => `The build id of ${u} is ${v}.`,
    commit: (u, v) => `The commit id of ${u} is ${v}.`,
    trace: (u, v) => `The trace id of ${u} is ${v}.`,
    rows: (u, v) => `The row count of ${u} is ${v}.`,
    timeout: (u, v) => `The timeout of ${u} is ${v} milliseconds.`,
    size: (u, v) => `The size of ${u} is ${v} kilobytes.`,
    region: (u, v) => `The region of ${u} is ${v}.`,
    state: (u, v) => `The state of ${u} is ${v}.`,
    priority: (u, v) => `The priority of ${u} is ${v}.`,
    team: (u, v) => `The team for ${u} is ${v}.`,
  },
  log: Object.fromEntries(NAMES.map((a) => [a, (u, v) => {
    const key = { timeout: 'timeout_ms', size: 'size_kb' }[a] || a;
    return `{"unit": "${u}", "${key}": ${ATTRIBUTES[a].type === 'number' ? v : `"${v}"`}}`;
  }])),
  steps: {
    build: (u, v) => `Install ${u} with build id ${v}.`,
    commit: (u, v) => `Check out ${u} at commit id ${v}.`,
    trace: (u, v) => `Start ${u} with trace id ${v}.`,
    rows: (u, v) => `Set the row count of ${u} to ${v}.`,
    timeout: (u, v) => `Set the timeout of ${u} to ${v} milliseconds.`,
    size: (u, v) => `Set the size of ${u} to ${v} kilobytes.`,
    region: (u, v) => `Run ${u} in the ${v} region.`,
    state: (u, v) => `Leave ${u} in the ${v} state.`,
    priority: (u, v) => `Give ${u} ${v} priority.`,
    team: (u, v) => `Hand ${u} to team ${v}.`,
  },
};
// Filler: a subject, what happened, and when. None of it names an attribute or holds a digit.
const DID = ['read its settings file', 'wrote a short summary', 'closed an idle connection', 'kept the old labels', 'skipped an empty folder', 'sorted its open notes', 'cleared a stale lock', 'asked for a fresh copy', 'compared both drafts', 'saved the draft page', 'sent a test message', 'renamed a spare column', 'loaded the shared template', 'checked the spelling'];
const DO = ['Read the settings file of', 'Write a short summary for', 'Close the idle connection of', 'Keep the old labels of', 'Skip the empty folder of', 'Sort the open notes of', 'Clear the stale lock of', 'Ask for a fresh copy of', 'Compare both drafts of', 'Save the draft page of', 'Send a test message to', 'Rename the spare column of', 'Load the shared template for', 'Check the spelling in'];
const WHEN = ['before the first check', 'after the morning review', 'while the others waited', 'during the quiet hour', 'once the queue was empty', 'right after the restart', 'before anyone had asked', 'after a second look', 'between the two meetings', 'near the end of the shift'];
const FILL = {
  report: (u, i, w) => `${u} ${DID[i]} ${w}.`,
  log: (u, i, w) => `{"unit": "${u}", "note": "${DID[i]} ${w}"}`,
  steps: (u, i, w) => `${DO[i]} ${u} ${w.replace('had asked', 'asks').replace('waited', 'wait').replace('was', 'is')}.`,
};

const UNITS = ADJECTIVES.flatMap((a) => NOUNS.map((n) => `${a}-${n}`));

const pick = (rng, xs) => xs[Math.floor(rng() * xs.length)];
function shuffle(rng, xs) {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const exactCount = (chars) => Math.max(3, Math.round(chars / 1000));

function valueOf(rng, attribute, used) {
  const a = ATTRIBUTES[attribute];
  if (a.type === 'fact') return pick(rng, a.choices);
  for (;;) {
    let v;
    if (a.type === 'code') {
      v = Array.from({ length: 12 }, () => pick(rng, [...'0123456789abcdef'])).join('');
      if (!/[a-f]/.test(v) || !/[0-9]/.test(v)) continue;
    } else {
      const digits = 4 + Math.floor(rng() * 3);
      v = String(Math.floor(10 ** (digits - 1) * (1 + 9 * rng())));
    }
    if (used.has(v)) continue;
    used.add(v);
    return v;
  }
}

// Joins the statements in the shape of the genre. Steps are numbered, 5 sentences make a paragraph.
function assemble(genre, parts) {
  if (genre === 'log') return parts.join('\n');
  if (genre === 'steps') return parts.map((p, i) => `${i + 1}. ${p}`).join('\n');
  const paragraphs = [];
  for (let i = 0; i < parts.length; i += 5) paragraphs.push(parts.slice(i, i + 5).join(' '));
  return paragraphs.join('\n');
}

function makeText(rng, { id, genre, chars, worked }) {
  const units = shuffle(rng, UNITS).slice(0, Math.max(4, Math.round(chars / 600)));
  const counts = { code: exactCount(chars), number: exactCount(chars), fact: exactCount(chars) };
  const used = new Set();
  const facts = [];
  for (const [type, n] of Object.entries(counts)) {
    const slots = shuffle(rng, units.flatMap((unit) => NAMES.filter((a) => ATTRIBUTES[a].type === type).map((attribute) => ({ unit, attribute }))));
    for (const s of slots.slice(0, n)) facts.push({ ...s, type, value: valueOf(rng, s.attribute, used) });
  }
  const stated = new Set(facts.map((f) => `${f.unit} ${f.attribute}`));
  const parts = facts.map((f) => SAY[genre][f.attribute](f.unit, f.value));
  // Units with no fact of their own still appear, so a question about them is a fair trap.
  const filler = () => FILL[genre](pick(rng, units), Math.floor(rng() * DID.length), pick(rng, WHEN));
  const seen = new Set();
  // Every statement ends in 1 separator, and step numbers have up to 3 digits, a full stop and a space.
  const lengthOf = (f, n) => f.length + 1 + (genre === 'steps' ? String(n).length + 2 : 0);
  let length = parts.reduce((n, p, i) => n + lengthOf(p, i + 1), -1);
  for (let miss = 0; miss < 200;) {
    const f = filler();
    const more = lengthOf(f, parts.length + 1);
    if (seen.has(f) || length + more > chars) {
      miss += 1;
      continue;
    }
    seen.add(f);
    parts.push(f);
    length += more;
    miss = 0;
  }
  const text = assemble(genre, shuffle(rng, parts));

  const questions = [];
  for (const type of ['code', 'number', 'fact']) {
    for (const f of shuffle(rng, facts.filter((x) => x.type === type)).slice(0, PER_KIND)) questions.push({ kind: type, unit: f.unit, attribute: f.attribute, answer: f.value });
    // 1 question of each type that the text does not answer. Its unit is in the text, and the text
    // gives the same attribute for another unit.
    const traps = facts.filter((x) => x.type === type).flatMap((x) => units.filter((u) => text.includes(u) && !stated.has(`${u} ${x.attribute}`)).map((unit) => ({ unit, attribute: x.attribute })));
    questions.push({ kind: 'never', unit: null, ...pick(rng, traps), answer: null });
  }
  const made = {
    id, genre, chars, text,
    // The codes and numbers of the text in random order, for the arms with a list.
    list: shuffle(rng, facts.filter((f) => f.type !== 'fact').map((f) => f.value)),
    questions: shuffle(rng, questions).map((q, i) => ({ id: i + 1, ...q, ask: askOf(q) })),
  };
  // The worked questions come last and draw from their own seed, so the 12 questions before them, and
  // every later text, are the same with and without them.
  if (worked !== undefined) made.questions.push(...workedOf(mulberry32(worked), facts, new Set(made.questions.map((q) => q.answer))).map((q, i) => ({ id: made.questions.length + i + 1, ...q })));
  return made;
}

// 3 questions that mostly need more than 1 line of the text: a count, a highest or lowest, and a value
// found in 2 steps. In a short text only 1 unit may have the attribute asked, and then 1 line answers
// the highest or lowest. workedShape in tools/eval-read.js counts those texts for the report. Each key
// is worked out from the facts that the text was built from.
function workedOf(rng, facts, asked) {
  // A group of 1 makes a plain lookup, so it is taken only when the text has nothing larger.
  const most = (groups) => pick(rng, groups.some((g) => g.length > 1) ? groups.filter((g) => g.length > 1) : groups);
  const groupsBy = (xs, key) => Object.values(Object.groupBy(xs, key));
  const same = most(groupsBy(facts.filter((f) => f.type === 'fact'), (f) => `${f.attribute} ${f.value}`));
  const count = {
    kind: 'worked', how: 'count', type: 'number', unit: null, attribute: same[0].attribute, find: same[0].value, answer: String(same.length),
    ask: `For how many units does the material give the ${ATTRIBUTES[same[0].attribute].ask} ${same[0].value}? Answer with a number.`,
  };
  const numbers = most(groupsBy(facts.filter((f) => f.type === 'number'), (f) => f.attribute));
  const high = rng() < 0.5;
  const sorted = numbers.slice().sort((a, b) => Number(a.value) - Number(b.value));
  const extreme = {
    kind: 'worked', how: high ? 'highest' : 'lowest', type: 'unit', unit: null, attribute: numbers[0].attribute, find: FIND[numbers[0].attribute], answer: (high ? sorted.at(-1) : sorted[0]).unit,
    ask: `Which unit has the ${high ? 'highest' : 'lowest'} ${ATTRIBUTES[numbers[0].attribute].ask}? Answer with the name of the unit.`,
  };
  // A code leads to its unit, and the unit to another of its attributes. The code is written in the
  // question, so it is never one that another question asks for.
  const choices = (a) => (a.choices ? ` Choices: ${a.choices.join(', ')}.` : '');
  const pairs = facts.filter((c) => c.type === 'code' && !asked.has(c.value)).flatMap((c) => facts.filter((f) => f.unit === c.unit && f.type !== 'code').map((f) => [c, f]));
  let steps;
  if (pairs.length) {
    const [c, f] = pick(rng, pairs);
    const a = ATTRIBUTES[f.attribute];
    steps = {
      kind: 'worked', how: 'steps', type: f.type, unit: f.unit, attribute: f.attribute, find: f.unit, answer: f.value,
      ask: `What is the ${a.ask} of the unit whose ${ATTRIBUTES[c.attribute].ask} is ${c.value}?${choices(a)}`,
    };
  } else {
    // A short text has no code to spare. There the first step finds the unit with the highest or lowest
    // number, which gives nothing away, and the second step is the same.
    const ends = groupsBy(facts.filter((f) => f.type === 'number'), (f) => f.attribute).flatMap((g) => {
      const byValue = g.slice().sort((a, b) => Number(a.value) - Number(b.value));
      return [['lowest', byValue[0]], ['highest', byValue.at(-1)]].map(([end, n]) => ({ end, n, size: g.length }));
    }).filter((x) => x.end !== extreme.how || x.n.attribute !== extreme.attribute);
    const combos = ends.flatMap((x) => facts.filter((f) => f.unit === x.n.unit && f !== x.n).map((f) => ({ ...x, f })));
    const { end, n, f } = pick(rng, combos.some((x) => x.size > 1) ? combos.filter((x) => x.size > 1) : combos);
    const a = ATTRIBUTES[f.attribute];
    steps = {
      kind: 'worked', how: `steps from ${end}`, type: f.type, unit: f.unit, attribute: f.attribute, find: f.unit, answer: f.value,
      ask: `What is the ${a.ask} of the unit with the ${end} ${ATTRIBUTES[n.attribute].ask}?${choices(a)}`,
    };
  }
  return [count, extreme, steps];
}
// A word that is in every line about a number attribute, in all 3 genres, and in no filler.
const FIND = { rows: 'row', timeout: 'timeout', size: 'size' };

function askOf({ unit, attribute }) {
  const a = ATTRIBUTES[attribute];
  return `What is the ${a.ask} of ${unit}?${a.choices ? ` Choices: ${a.choices.join(', ')}.` : ''}`;
}

// The 36 texts of the full stage, or the 3 practice texts of the smoke stage (1 of each length and genre).
// Only the texts of the full stage have worked questions: the practice texts stay as the smoke run saw them.
function makeTexts(stage) {
  const rng = mulberry32(SEEDS[stage]);
  const cells = stage === 'practice'
    ? LENGTHS.map((chars, i) => ({ id: `P${i + 1}`, chars, genre: GENRES[i] }))
    : LENGTHS.flatMap((chars) => GENRES.flatMap((genre) => Array.from({ length: PER_CELL }, () => ({ chars, genre })))).map((c, i) => ({ id: `T${String(i + 1).padStart(2, '0')}`, ...c, worked: SEEDS.worked + i }));
  return cells.map((c) => makeText(rng, c));
}

module.exports = { makeTexts, askOf, ATTRIBUTES, LENGTHS, GENRES, SAY, UNITS, FIND, pick, shuffle, valueOf };
