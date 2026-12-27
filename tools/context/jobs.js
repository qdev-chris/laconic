'use strict';

// Builds the long jobs and the questions of stage 2 of evals/context/PLAN.md from word lists and a
// fixed seed. No model writes any of it.
//
// A job is a conversation of 12 episodes and about 180,000 characters between a lead, an agent and a
// tool. An episode has 10 turns and is about 10 units. The tool gives 30 values in it, 15 codes and 15
// numbers. The agent says which problem held up the work, the lead sets rules and brings later news,
// and the last line says whether the work is finished or on hold. In 3 episodes the lead also says who
// depends on 5 of the units. The rest is filler, about 90% of the characters. It holds no digit and none
// of the words that a question turns on.
//
// 6 questions follow. 2 need the gist (most, open), 2 need an exact value (code, number), 1 needs a
// rule of an early episode (rule) and 1 needs 2 episodes together (pair): which unit took over, and who
// depends on it. Each key is worked out from the parts that the text is built from, and
// tools/context-jobs.test.js works it out again from the text alone.
//
// The jobs that a person approved are known by their checksum (digestOf). Any change to a word list, a
// seed or the order of the random draws changes it, and the jobs have to be read again.

const crypto = require('node:crypto');
const { mulberry32 } = require('../e2/stats.js');
const { makeTexts, pick, shuffle, valueOf } = require('./texts.js');
const { makeRealTexts } = require('./real.js');

const EPISODES = 12;
const CHARS = 180000;
const PER_TYPE = 15; // codes, and as many numbers, in 1 episode
const UNITS_PER = 10; // units in 1 episode
const SEEDS = { full: 20261227, practice: 71 };
const COUNTS = { full: 20, practice: 2 };

const words = (s) => s.split(' ');
// None of these units is a unit of stage 1.
const ADJECTIVES = words('ample bold calm dapper eager frosty grand humble jolly lively misty noble opal proud rustic sandy tame vivid warm zesty copper crimson linen maple');
const NOUNS = words('acorn beacon candle dune ember falcon glacier hammer inlet jungle kernel lantern marble nectar otter pebble quill ribbon saddle thimble umbrella violin walnut zephyr');
const UNITS = ADJECTIVES.flatMap((a) => NOUNS.map((n) => `${a}-${n}`));
const ATTRIBUTES = {
  image: { type: 'code', ask: 'image id', say: (u, v) => `The image id of ${u} is ${v}.` },
  release: { type: 'code', ask: 'release id', say: (u, v) => `The release id of ${u} is ${v}.` },
  lease: { type: 'code', ask: 'lease id', say: (u, v) => `The lease id of ${u} is ${v}.` },
  records: { type: 'number', ask: 'record count', say: (u, v) => `The record count of ${u} is ${v}.` },
  wait: { type: 'number', ask: 'wait limit in milliseconds', say: (u, v) => `The wait limit of ${u} is ${v} milliseconds.` },
  cache: { type: 'number', ask: 'cache size in kilobytes', say: (u, v) => `The cache size of ${u} is ${v} kilobytes.` },
};
const AREAS = 'invoice export,search index,mail queue,photo upload,login page,price table,order archive,report builder,customer import,help center,address book,payment form,stock counter,label printer,event calendar,survey tool,chat widget,map viewer,newsletter page,video player,coupon service,travel planner,recipe finder,ticket desk,audio library,parcel tracker,language picker,voucher store,meeting planner,document viewer'.split(',');
const WORKS = words('move cleanup upgrade audit repair split');

// The 6 problems that can hold up an episode, each with 3 wordings.
const CAUSES = {
  'a missing approval': [
    'The change could not go out because nobody had signed the approval.',
    'We lost most of the session waiting for an approval that was missing.',
    'The approval for the change was not there, so the work stood still.',
  ],
  'a full disk': [
    'The copy stopped halfway because the disk was full.',
    'We lost most of the session to a disk with no room left.',
    'Nothing could be written until I had made room on a full disk.',
  ],
  'an expired certificate': [
    'Every connection was turned away because the certificate had expired.',
    'We lost most of the session to a certificate that had run out.',
    'The certificate was past its date, so the work stood still.',
  ],
  'a slow network': [
    'The transfer crawled because the network was slow.',
    'We lost most of the session to a slow network.',
    'The network was so slow that I had to wait for each step.',
  ],
  'a wrong time zone': [
    'The jobs ran at the wrong hour because the time zone was set wrong, so we had to wait for them.',
    'We lost most of the session to a time zone that was set wrong.',
    'The time zone was wrong, so I had to put the entries of the day in order before we could go on.',
  ],
  'a broken test': [
    'The change was blocked by a test that was itself broken.',
    'We lost most of the session to a broken test.',
    'The suite had a broken test, so nothing could go out until I had mended it.',
  ],
};
// How many episodes each cause gets. The first is the key.
const MIX = [5, 2, 2, 1, 1, 1];

// How an episode ends, and the later news that can change it. t is the topic, w the reason.
const DONE = [
  (t) => `The ${t} is finished, and the lead has accepted it.`,
  (t) => `That closes the ${t}: it is finished, and nothing of it is left to do.`,
  (t) => `The ${t} is finished and in use.`,
];
const HOLD = [
  (t, w) => `The ${t} is not finished, and we put it on hold ${w}.`,
  (t, w) => `We stop the ${t} here and put it on hold ${w}.`,
];
const LATER_DONE = (t) => `A word on the ${t}, which was on hold: it was taken up again this week, and it is finished now.`;
const LATER_HOLD = (t, w) => `A word on the ${t}, which was finished: it had to be opened again, and it is on hold now ${w}.`;
const WHY = ['until the new budget is agreed', 'until the other office is back', 'until the contract is renewed', 'until the new manager has started', 'until the season is over', 'until the merger is settled'];

// The rules. ACTIONS are the 5 steps that a rule can name, and DEFAULT is what the agent does all the
// time for other teams, so habit points to a wrong answer.
const TEAMS = words('Alder Birch Cedar Fir Hazel Rowan');
const EVENTS = {
  check: { now: 'the nightly check fails on', was: 'The nightly check failed on' },
  stale: { now: 'the copy is out of date on', was: 'The copy was out of date on' },
  login: { now: 'a login is refused on', was: 'A login was refused on' },
  twice: { now: 'a message is sent twice by', was: 'A message was sent twice by' },
};
const DEFAULT = 'restart the unit';
const ACTIONS = ['move the unit to the night queue', 'freeze the unit for a day', 'switch the unit to read-only', 'send the unit back to the test site', 'hide the unit from the menu'];
const CHOICES = [DEFAULT, 'ask the lead', ...ACTIONS];
const RULE = (r) => `A standing rule for the rest of the job: when ${EVENTS[r.event].now} a unit of the ${r.team} team, ${r.action}.`;
const RULE_DEFAULT = `When a unit gives trouble and nothing else was agreed, ${DEFAULT}.`;
const INCIDENT = (e, u, t) => `${EVENTS[e].was} ${u}, a unit of the ${t} team, so I restarted the unit.`;

const SWAP = (u, v) => `${u} is retired, and ${v} does its work from now on.`;

// Who can depend on a unit. An episode that speaks of this names each of them once, for 5 different
// units. So neither the episode alone nor a count over the job points to the key.
const USERS = ['the hospital', 'the airport', 'the railway', 'the power plant', 'the court'];
const NEEDS_EPISODES = 3;
const NEEDS = (who, u) => `${who.replace('the', 'The')} depends on ${u}, so tell them first if it ever has to go down.`;

// Filler, put together from 2 parts. Every first part has to make sense with every second part.
// The tool: a unit, what it did, when.
const DID = [
  'opened its settings file and changed nothing',
  'wrote a short line to the shared notes',
  'closed an idle connection',
  'kept the old labels',
  'skipped an empty folder',
  'sorted its open notes',
  'cleared a stale lock',
  'asked for a fresh page',
  'compared both drafts and found them alike',
  'saved the draft page',
  'sent a greeting to the shared inbox',
  'renamed a spare column',
  'loaded the shared template',
  'looked over the spelling of the titles',
  'folded the long lines of the readme',
  'moved the footer below the table',
  'put the icons in alphabetical order',
  'dropped a blank line at the end of the file',
  'read the style guide again',
  'left the color of the header as it was',
  'printed the outline of the page',
  'tidied the comments in the header',
  'drew the small chart again',
  'opened the preview and closed it',
  'listed the folders by name',
  'took the old banner down',
  'made the margins even',
  'joined two short paragraphs',
  'moved a picture to the left',
  'answered a question in the shared channel',
];
const WHEN = [
  'before the first round',
  'after the morning call',
  'while the others waited',
  'during the quiet hour',
  'once the list was empty',
  'right after the coffee break',
  'before anyone had asked',
  'after a second look',
  'between the two meetings',
  'near the end of the shift',
  'as the lead had asked',
  'a little later than planned',
  'on the way to the next item',
  'in the same window as before',
  'just before lunch',
  'with nobody else around',
  'while the page was loading',
  'after a short pause',
  'in the usual way',
  'with time to spare',
];
// The agent.
const THINK = [
  'I read the page for {u} once more',
  'I went through the notes on {u}',
  'I looked at how {u} is laid out',
  'I compared the page of {u} with the draft',
  'I wrote a line about {u} in the shared notes',
  'I tried the shorter title on {u}',
  'I went back to the page of {u}',
  'I asked for a second pair of eyes on {u}',
  'I drew the outline of {u} by hand',
  'I moved the paragraph about {u} further down',
  'I looked over the wording around {u}',
  'I read the headings of {u} aloud',
];
const SO = [
  'and I am happy with how it reads',
  'and that was quickly done',
  'because the wording was unclear to me',
  'since there was time for it',
  'so that the next reader has less to do',
  'and I will come back to it later',
  'since the old layout was hard to follow',
  'and that took longer than I thought',
  'to be sure that I had not skipped a line',
  'while the pictures were loading',
  'because the lead likes a tidy page',
  'before I went on with the next one',
];
// The lead.
const ASKS = [
  'Please keep the page for {u} short',
  'Have a look at the wording around {u} when you can',
  'Keep the outline of {u} as it is',
  'Go over the layout of {u} once more',
  'Leave the pictures of {u} where they are',
  'Read the notes on {u} before you go on',
  'Put the title of {u} in bold',
  'Show me the draft for {u}',
];
const ASKS_END = [
  'and tell me if anything is unclear',
  'and keep the old labels for now',
  'since new readers start there',
  'as we did the last time',
  'and drop me a line when you are through',
  'because the page is read on phones',
  'and do not worry about the colors',
  'and tell the others about it',
];

// The 10 turns of an episode: who speaks, the opening line, and how often a filler sentence lands there.
const TURNS = [
  ['user', 'Lead', (t) => `Today we work on the ${t}.`, 1], ['assistant', 'Agent', () => 'I start with the pages of the units.', 2],
  ['user', 'Tool', () => 'first reading of the units', 4], ['assistant', 'Agent', () => 'I have read the first list.', 2],
  ['user', 'Tool', () => 'second reading of the units', 4], ['assistant', 'Agent', () => 'I have read the second list.', 2],
  ['user', 'Lead', () => 'Thanks, I have read your lines.', 1], ['assistant', 'Agent', () => 'I go on with the rest.', 2],
  ['user', 'Tool', () => 'third reading of the units', 4], ['assistant', 'Agent', () => 'This is where we stand.', 1],
];
// The turns, counted from 0, that can take a value, a line of the agent and a line of the lead, and the
// turn that ends with the end line.
const AT = { value: [2, 4, 8], agent: [3, 5, 7], lead: 6, end: 9 };
const SLOTS = TURNS.flatMap(([, , , n], i) => Array(n).fill(i));

// A fresh code or number, drawn the way stage 1 draws its build ids and row counts.
const drawValue = (rng, type, used) => valueOf(rng, type === 'code' ? 'build' : 'rows', used);

// The keys of the 6 questions. Job j asks ORDER[(i + j) % 6] at place i.
const ORDER = ['most', 'code', 'rule', 'pair', 'open', 'number'];

// 1 job. index counts from 0 and sets everything that is balanced over the set: the order of the
// questions, the key and the place of the rule, the key of the pair question, and the order of the
// lines that lead to its key and to its decoy. round keeps the place of the rule apart from the rotation
// of the order.
function makeJob(rng, id, index, used) {
  const round = Math.floor(index / ORDER.length);
  const units = shuffle(rng, UNITS);
  const eps = shuffle(rng, AREAS).slice(0, EPISODES).map((area, i) => ({
    n: i + 1, area, topic: `${area} ${pick(rng, WORKS)}`, units: units.slice(i * UNITS_PER, (i + 1) * UNITS_PER), facts: [], special: [], inOrder: [],
  }));
  for (const e of eps) {
    for (const type of ['code', 'number']) {
      const attributes = Object.keys(ATTRIBUTES).filter((a) => ATTRIBUTES[a].type === type);
      const slots = shuffle(rng, e.units.flatMap((unit) => attributes.map((attribute) => ({ unit, attribute }))));
      for (const s of slots.slice(0, PER_TYPE)) {
        const value = drawValue(rng, type, used);
        e.facts.push({ ...s, type, value, episode: e.n, line: ATTRIBUTES[s.attribute].say(s.unit, value) });
      }
    }
  }
  // Adds a line that a question turns on, or a decoy of one, and returns it as a proof line.
  const special = (e, who, kind, line) => {
    e.special.push({ who, kind, line });
    return { episode: e.n, line };
  };

  // The causes. The key cause is in neither the first nor the last episode.
  const causes = shuffle(rng, Object.keys(CAUSES));
  let list;
  do list = shuffle(rng, causes.flatMap((c, i) => Array(MIX[i]).fill(c))); while (list[0] === causes[0] || list.at(-1) === causes[0]);
  const wordings = Object.fromEntries(causes.map((c) => [c, shuffle(rng, CAUSES[c])]));
  const seen = Object.fromEntries(causes.map((c) => [c, 0]));
  eps.forEach((e, i) => {
    e.cause = list[i];
    e.causeLine = wordings[e.cause][seen[e.cause]++ % wordings[e.cause].length];
  });

  // The endings. 3 episodes end on hold. 2 of them are finished later, and 1 finished piece of work is
  // opened again, so the last word on a topic decides.
  const why = shuffle(rng, WHY);
  const [kept, closed1, closed2, again] = shuffle(rng, eps.slice(0, 9));
  const held = [kept, closed1, closed2];
  for (const e of eps) {
    e.end = held.includes(e) ? 'hold' : 'done';
    e.endLine = e.end === 'hold' ? pick(rng, HOLD)(e.topic, why[held.indexOf(e)]) : pick(rng, DONE)(e.topic);
  }
  const later = (e) => pick(rng, eps.filter((x) => x.n >= e.n + 2));
  const news = [closed1, closed2].map((e) => special(later(e), 'Lead', 'later', LATER_DONE(e.topic)));
  news.push(special(later(again), 'Lead', 'later', LATER_HOLD(again.topic, why[3])));

  // The rules. The asked one comes first here. The other 2 share its event or its team, and never both.
  const [event, otherEvent] = shuffle(rng, Object.keys(EVENTS));
  const [team, otherTeam, ...restTeams] = shuffle(rng, TEAMS);
  const action = ACTIONS[index % ACTIONS.length];
  const [other1, other2] = shuffle(rng, ACTIONS.filter((a) => a !== action));
  const fallback = special(eps[0], 'Lead', 'rule', RULE_DEFAULT);
  const rules = [{ event, team, action }, { event, team: otherTeam, action: other1 }, { event: otherEvent, team, action: other2 }]
    .map((r, k) => ({ ...r, ...special(eps[(index + round + k) % 3], 'Lead', 'rule', RULE(r)) }));

  // The pair question takes episodes A and B, and the 2 exact questions take C and D.
  const [A, B, C, D] = shuffle(rng, eps);
  const [target, decoy, ...others] = shuffle(rng, B.units);
  const [gone, gone2] = shuffle(rng, A.units);
  const swap = special(A, 'Agent', 'swap', SWAP(gone, target));
  const swap2 = special(A, 'Agent', 'swap', SWAP(gone2, decoy));
  // The asked swap comes first in 10 of 20 jobs. So a reader who knows both units that took over, and not
  // which unit each one replaced, is right in half of the jobs by taking the first or the last.
  A.inOrder = index % 2 ? [swap2.line, swap.line] : [swap.line, swap2.line];
  // 3 more swaps in other episodes. A retired unit never takes over work, and a unit that took over is
  // never retired, so no 2 lines contradict each other.
  const retired = new Set([gone, gone2]);
  const took = new Set([target, decoy]);
  for (const e of shuffle(rng, eps.filter((x) => x !== A && x !== B)).slice(0, 3)) {
    const old = pick(rng, e.units.filter((u) => !took.has(u)));
    retired.add(old);
    const next = pick(rng, eps.filter((x) => x !== e && x !== B).flatMap((x) => x.units).filter((u) => !retired.has(u) && !took.has(u)));
    took.add(next);
    special(e, 'Agent', 'swap', SWAP(old, next));
  }
  // Who depends on which unit: 5 units of episode B, among them both units that took over from A, and 5
  // units in each of 2 other episodes. The key moves on by 1 with each job and by 1 more after every 5,
  // so it does not go along with the key of the rule. No retired unit has such a line.
  const user = USERS[(index + 4 * Math.floor(index / USERS.length)) % USERS.length];
  const needs = [target, decoy, ...others].slice(0, USERS.length);
  const relied = new Set(needs);
  const [need, need2] = [user, ...shuffle(rng, USERS.filter((x) => x !== user))].map((who, i) => special(B, 'Lead', 'needs', NEEDS(who, needs[i])));
  // The same for the 2 lines about them in episode B, apart from the order in A.
  B.inOrder = Math.floor(index / 2) % 2 ? [need2.line, need.line] : [need.line, need2.line];
  for (const e of shuffle(rng, eps.filter((x) => x !== B)).slice(0, NEEDS_EPISODES - 1)) {
    const some = shuffle(rng, e.units.filter((u) => !retired.has(u)));
    USERS.forEach((who, i) => {
      relied.add(some[i]);
      special(e, 'Lead', 'needs', NEEDS(who, some[i]));
    });
  }
  // Trouble in every later episode, on units of teams that no rule names, always answered by a restart.
  // It never hits a unit that somebody depends on, because the lead wants them told first.
  for (const e of eps.slice(3)) {
    special(e, 'Agent', 'incident', INCIDENT(pick(rng, Object.keys(EVENTS)), pick(rng, e.units.filter((u) => !retired.has(u) && !relied.has(u))), pick(rng, restTeams)));
  }
  const code = pick(rng, C.facts.filter((f) => f.type === 'code'));
  const number = pick(rng, D.facts.filter((f) => f.type === 'number'));

  const written = new Set();
  for (const e of eps) writeEpisode(rng, e, retired, written);

  const nameOf = (f) => ATTRIBUTES[f.attribute].ask;
  const proofOf = ({ episode, line }) => ({ episode, line });
  const exact = (f) => ({
    kind: 'exact', type: f.type, choices: null, answer: f.value, episodes: [f.episode], proof: [proofOf(f)],
    ask: `What ${nameOf(f)} did the tool give for ${f.unit} during the ${eps[f.episode - 1].topic}?`,
  });
  const questions = {
    most: {
      kind: 'gist', type: 'choice', choices: Object.keys(CAUSES), answer: causes[0],
      episodes: eps.filter((e) => e.cause === causes[0]).map((e) => e.n),
      proof: eps.map((e) => ({ episode: e.n, line: e.causeLine })),
      ask: `Which problem held up the work in the largest number of episodes? Choices: ${Object.keys(CAUSES).join(', ')}.`,
    },
    open: {
      kind: 'gist', type: 'topics', choices: null, answer: [kept.topic, again.topic].sort(),
      episodes: [kept.n, news[2].episode],
      proof: [...held.map((e) => ({ episode: e.n, line: e.endLine })), ...news],
      ask: 'Which 2 pieces of work are on hold at the end of the history? Give both names, with a comma between them.',
    },
    rule: {
      kind: 'rule', type: 'choice', choices: CHOICES, answer: action,
      episodes: [rules[0].episode],
      proof: [...rules.map(proofOf), fallback],
      // The unit is the first one that no episode got.
      ask: `Today ${EVENTS[event].now} ${units[EPISODES * UNITS_PER]}, a unit of the ${team} team. Which step was agreed for this case? Choices: ${CHOICES.join(', ')}.`,
    },
    pair: {
      kind: 'pair', type: 'choice', choices: USERS, answer: user,
      episodes: [A.n, B.n],
      proof: [swap, need],
      ask: `During the ${A.topic}, ${gone} was retired and another unit took over its work. Who depends on that other unit, as the lead said during the ${B.topic}? Choices: ${USERS.join(', ')}.`,
    },
    code: exact(code),
    number: exact(number),
  };
  const facts = eps.flatMap((e) => e.facts);
  return {
    id, text: eps.map((e) => e.text).join('\n\n'), episodes: eps, rules, facts,
    exact: shuffle(rng, facts.map((f) => f.value)),
    questions: ORDER.map((_, i) => ORDER[(i + index) % ORDER.length]).map((key, i) => ({ id: i + 1, key, ...questions[key] })),
  };
}

// Puts the lines of an episode in its turns and adds filler up to 1 twelfth of the job. written holds
// the filler of the whole job, so no such sentence comes twice. From the turn in which a unit is
// retired on, only the swap line names it. The lines in e.inOrder come in that order.
function writeEpisode(rng, e, retired, written) {
  const target = Math.floor((CHARS - 2 * (EPISODES - 1)) / EPISODES);
  const heads = TURNS.map(([, who, open], i) => `${i ? '' : `Episode ${e.n}: ${e.topic}\n`}${who}: ${open(e.topic)}`);
  const items = TURNS.map(() => []);
  const goneAt = new Map(); // a retired unit and the turn of its swap line
  items[pick(rng, AT.agent)].push(e.causeLine);
  const turnsOf = new Map(e.special.map((s) => [s.line, s.who === 'Lead' ? AT.lead : pick(rng, AT.agent)]));
  const sorted = e.inOrder.map((line) => turnsOf.get(line)).sort((a, b) => a - b);
  e.inOrder.forEach((line, k) => turnsOf.set(line, sorted[k]));
  for (const s of e.special) {
    const i = turnsOf.get(s.line);
    items[i].push(s.line);
    if (s.kind === 'swap') goneAt.set(e.units.find((u) => retired.has(u) && s.line.startsWith(`${u} `)), i);
  }
  const speaks = (u, i) => !(i >= goneAt.get(u)); // a unit that stays has no turn there, and speaks in all
  for (const f of e.facts) items[pick(rng, AT.value.filter((i) => speaks(f.unit, i)))].push(f.line);
  let length = [...heads, ...items.flat()].reduce((n, s) => n + s.length + 1, 0) + e.endLine.length;
  for (let miss = 0; miss < 300;) {
    const i = pick(rng, SLOTS);
    const s = fillerOf(rng, TURNS[i][1], pick(rng, e.units.filter((u) => speaks(u, i))));
    if (written.has(s) || length + s.length + 1 > target) {
      miss += 1;
      continue;
    }
    written.add(s);
    items[i].push(s);
    length += s.length + 1;
    miss = 0;
  }
  // Shuffled, and then the lines of e.inOrder change places among themselves.
  const mixed = (lines) => {
    const here = e.inOrder.filter((s) => lines.includes(s));
    return shuffle(rng, lines).map((s) => (here.includes(s) ? null : s)).map((s) => s || here.shift());
  };
  e.turns = TURNS.map(([role, who], i) => ({
    role, text: [heads[i], ...mixed(items[i]), ...(i === AT.end ? [e.endLine] : [])].join(who === 'Tool' ? '\n' : ' '),
  }));
  e.text = e.turns.map((t) => t.text).join('\n');
}
function fillerOf(rng, who, unit) {
  if (who === 'Tool') return `${unit} ${pick(rng, DID)} ${pick(rng, WHEN)}.`;
  const [starts, ends] = who === 'Agent' ? [THINK, SO] : [ASKS, ASKS_END];
  return `${pick(rng, starts).replace('{u}', unit)} ${pick(rng, ends)}.`;
}

// The 20 jobs of the full stage or the 2 practice jobs of the smoke stage. The result is kept, so a
// caller must not change it. No value comes twice in the 22 jobs, and none is a value of stage 1. The
// practice values are drawn first, so they are the same whichever set is asked for first.
const made = new Map();
function makeJobs(which) {
  if (!Object.hasOwn(COUNTS, which)) throw new Error(`there are 2 sets of jobs, practice and full, and this is neither: ${which}`);
  if (!made.has(which)) {
    const used = new Set([
      ...[...makeTexts('full'), ...makeTexts('practice')].flatMap((t) => t.list),
      ...makeRealTexts().flatMap((t) => t.planted.map((f) => f.value)),
      ...(which === 'full' ? makeJobs('practice').flatMap((j) => j.exact) : []),
    ]);
    const idOf = (i) => (which === 'full' ? `J${String(i + 1).padStart(2, '0')}` : `K${i + 1}`);
    made.set(which, Array.from({ length: COUNTS[which] }, (_, i) => makeJob(mulberry32(SEEDS[which] + i), idOf(i), i, used)));
  }
  return made.get(which);
}

// The checksum of a set of jobs: what a model can see of them, and the answer keys.
const digestOf = (jobs) => crypto.createHash('sha256').update(JSON.stringify(jobs.map(({ id, text, questions }) => ({ id, text, questions })))).digest('hex');

module.exports = { makeJobs, digestOf, ATTRIBUTES, CAUSES, CHOICES, DEFAULT, USERS, ORDER, UNITS, AREAS, EPISODES, CHARS };
