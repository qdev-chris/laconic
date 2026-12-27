'use strict';

// The long jobs of stage 2. The questions are solved here a second time, by other code than the code
// that made the keys: solve() gets the text of a job and the words of a question and nothing else.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const jobs = require('./context/jobs.js');
const texts = require('./context/texts.js');
const page = require('./context/page.js');
const exact = require('./context/exact.js');
const { makeRealTexts } = require('./context/real.js');

const PRACTICE = jobs.makeJobs('practice');
const FULL = jobs.makeJobs('full');
const ALL = [...PRACTICE, ...FULL];
const count = (text, part) => text.split(part).length - 1;
const tally = (xs) => xs.reduce((n, x) => ({ ...n, [x]: (n[x] || 0) + 1 }), {});
const question = (job, key) => job.questions.find((q) => q.key === key);
// The text cut into sentences: at each line break, and after each full stop with a space behind it.
const sentences = (text) => text.split(/\n|(?<=\.) /);
const only = (xs, what) => {
  assert.equal(xs.length, 1, `${what}: ${xs.length} found, and 1 is needed`);
  return xs[0];
};

// ---- the second solver ----

const CAUSE_WORDS = {
  'a missing approval': /\bapproval\b/,
  'a full disk': /\bdisk\b/,
  'an expired certificate': /\bcertificate\b/,
  'a slow network': /\bnetwork\b/,
  'a wrong time zone': /\btime zone\b/,
  'a broken test': /\bbroken\b/,
};
const LINES = {
  'image id': /^The image id of (\S+) is (\S+)\.$/,
  'release id': /^The release id of (\S+) is (\S+)\.$/,
  'lease id': /^The lease id of (\S+) is (\S+)\.$/,
  'record count': /^The record count of (\S+) is (\S+)\.$/,
  'wait limit in milliseconds': /^The wait limit of (\S+) is (\S+) milliseconds\.$/,
  'cache size in kilobytes': /^The cache size of (\S+) is (\S+) kilobytes\.$/,
};
const chaptersOf = (text) => text.split('\n\n').map((t) => ({ topic: /^Episode \d+: (.+)\n/.exec(t)[1], lines: sentences(t) }));
// Who depends on which unit, in the order of the lines.
const needsIn = (lines) => lines.map((l) => /^(.+) depends on (\S+), so tell them first/.exec(l)).filter(Boolean).map((m) => ({ who: m[1].toLowerCase(), unit: m[2] }));

function solve(text, ask) {
  const chapters = chaptersOf(text);
  const during = (topic) => only(chapters.filter((c) => c.topic === topic), topic).lines;
  const valueOf = (lines, name, unit) => only(lines.map((l) => LINES[name].exec(l)).filter((m) => m && m[1] === unit), `${name} of ${unit}`)[2];
  if (ask.startsWith('Which problem held up')) {
    const n = tally(chapters.map((c) => only(Object.keys(CAUSE_WORDS).filter((k) => c.lines.some((l) => CAUSE_WORDS[k].test(l))), `cause of ${c.topic}`)));
    const [first, second] = Object.entries(n).sort((a, b) => b[1] - a[1]);
    assert.ok(first[1] > second[1], 'a tie has no answer');
    return first[0];
  }
  if (ask.startsWith('Which 2 pieces of work are on hold')) {
    const state = {};
    for (const line of chapters.flatMap((c) => c.lines)) {
      const { topic } = chapters.find((c) => line.includes(`the ${c.topic}`) || line.startsWith(`The ${c.topic}`)) || {};
      if (!topic || /Today we work/.test(line)) continue;
      // What a line says last is what holds: "which was on hold ... it is finished now".
      const now = line.includes(', which was ') ? line.slice(line.indexOf(':')) : line;
      if (/on hold/.test(now)) state[topic] = 'hold';
      else if (/\bis finished\b/.test(now)) state[topic] = 'done';
    }
    assert.equal(Object.keys(state).length, 12, 'every piece of work has a state');
    return Object.keys(state).filter((t) => state[t] === 'hold').sort();
  }
  let m = /^Today (.+?) (\S+), a unit of the (\w+) team\. Which step was agreed/.exec(ask);
  if (m) {
    const rules = sentences(text).map((l) => /^A standing rule .+?: when (.+) a unit of the (\w+) team, (.+)\.$/.exec(l)).filter(Boolean);
    return only(rules.filter((r) => r[1] === m[1] && r[2] === m[3]), 'rule for the case')[3];
  }
  m = /^During the (.+), (\S+) was retired and another unit took over its work\. Who depends on that other unit, as the lead said during the (.+)\? Choices: /.exec(ask);
  if (m) {
    const swap = only(during(m[1]).map((l) => /^(\S+) is retired, and (\S+) does its work/.exec(l)).filter((x) => x && x[1] === m[2]), `swap of ${m[2]}`);
    return only(needsIn(during(m[3])).filter((n) => n.unit === swap[2]), `need for ${swap[2]}`).who;
  }
  m = /^What (.+) did the tool give for (\S+) during the (.+)\?$/.exec(ask);
  assert.ok(m, `a question of no known form: ${ask}`);
  return valueOf(during(m[3]), m[1], m[2]);
}

test('a second solver finds every key from the text and the question alone', () => {
  for (const job of ALL) {
    for (const q of job.questions) assert.deepEqual(solve(job.text, q.ask), q.answer, `${job.id} ${q.key}`);
  }
});

test('the solver fails when the line that holds the answer is gone, so no question gives its answer away', () => {
  const job = FULL[0];
  for (const key of ['code', 'number', 'pair', 'rule']) {
    const q = question(job, key);
    for (const { line } of key === 'rule' ? q.proof.slice(0, 1) : q.proof) assert.throws(() => solve(job.text.replace(line, 'Nothing.'), q.ask), /0 found/, key);
  }
});

// ---- shape and size ----

test('there are 2 practice jobs and 20 full jobs of about 180,000 characters', () => {
  assert.deepEqual(PRACTICE.map((j) => j.id), ['K1', 'K2']);
  assert.deepEqual(FULL.map((j) => j.id), Array.from({ length: 20 }, (_, i) => `J${String(i + 1).padStart(2, '0')}`));
  for (const j of ALL) assert.ok(j.text.length >= 179000 && j.text.length <= jobs.CHARS, `${j.id}: ${j.text.length}`);
  for (const bad of ['smoke', undefined, 'toString']) assert.throws(() => jobs.makeJobs(bad), /practice and full/);
});

test('a job is 12 episodes of 10 turns, and the text is those turns joined', () => {
  for (const j of ALL) {
    assert.deepEqual(j.episodes.map((e) => e.n), Array.from({ length: jobs.EPISODES }, (_, i) => i + 1));
    assert.equal(j.text, j.episodes.map((e) => e.text).join('\n\n'));
    assert.equal(count(j.text, '\n\n'), 11, 'a blank line stands between episodes and nowhere else');
    const turns = j.episodes.flatMap((e) => e.turns);
    assert.equal(turns.length, 120);
    turns.forEach((t, i) => {
      assert.equal(t.role, i % 2 ? 'assistant' : 'user', `${j.id} turn ${i + 1}`);
      assert.equal(t.text, t.text.trim());
    });
    for (const e of j.episodes) {
      assert.equal(e.text, e.turns.map((t) => t.text).join('\n'));
      assert.deepEqual(e.turns.map((t) => /^(?:Episode \d+: .+\n)?(Lead|Agent|Tool): /.exec(t.text)[1]), ['Lead', 'Agent', 'Tool', 'Agent', 'Tool', 'Agent', 'Lead', 'Agent', 'Tool', 'Agent']);
      assert.ok(e.turns[0].text.startsWith(`Episode ${e.n}: ${e.topic}\nLead: Today we work on the ${e.topic}.`));
      assert.ok(e.topic.startsWith(`${e.area} `) && jobs.AREAS.includes(e.area));
      assert.equal(e.units.length, 10);
      assert.equal(e.facts.length, 30);
    }
    assert.equal(new Set(j.episodes.map((e) => e.area)).size, 12);
    assert.equal(new Set(j.episodes.flatMap((e) => e.units)).size, 120, 'a unit belongs to 1 episode');
  }
});

test('each kind of line stands in the turns where its speaker can say it', () => {
  const turnsWith = (e, line) => e.turns.flatMap((t, i) => (sentences(t.text).some((s) => s === line || s.endsWith(`: ${line}`)) ? [i + 1] : []));
  for (const j of ALL) {
    for (const e of j.episodes) {
      for (const f of e.facts) assert.ok([3, 5, 9].includes(only(turnsWith(e, f.line), f.line)));
      assert.ok([4, 6, 8].includes(only(turnsWith(e, e.causeLine), e.causeLine)));
      for (const s of e.special) assert.ok((s.who === 'Lead' ? [7] : [4, 6, 8]).includes(only(turnsWith(e, s.line), s.line)));
      assert.ok(e.turns[9].text.endsWith(` ${e.endLine}`));
      assert.equal(e.end, /on hold/.test(e.endLine) ? 'hold' : 'done');
    }
  }
});

test('the questions have the shape that the harness and the review page read', () => {
  const kinds = { most: ['gist', 'choice'], open: ['gist', 'topics'], code: ['exact', 'code'], number: ['exact', 'number'], rule: ['rule', 'choice'], pair: ['pair', 'choice'] };
  for (const j of ALL) {
    assert.deepEqual(j.questions.map((q) => q.id), [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(tally(j.questions.map((q) => q.kind)), { ...tally(['gist', 'gist', 'exact', 'exact', 'rule', 'pair']) });
    for (const q of j.questions) {
      assert.deepEqual(Object.keys(q).sort(), ['answer', 'ask', 'choices', 'episodes', 'id', 'key', 'kind', 'proof', 'type']);
      assert.equal(q.kind, kinds[q.key][0]);
      assert.equal(q.type, kinds[q.key][1]);
      if (q.type === 'choice') {
        assert.ok(q.choices.includes(q.answer));
        assert.ok(q.ask.endsWith(`Choices: ${q.choices.join(', ')}.`));
      } else assert.equal(q.choices, null);
      if (q.type === 'topics') {
        assert.equal(q.answer.length, 2);
        for (const t of q.answer) assert.ok(j.episodes.some((e) => e.topic === t));
      }
      if (q.type === 'code') assert.match(q.answer, /^(?=.*[a-f])(?=.*\d)[0-9a-f]{12}$/);
      if (q.type === 'number') assert.match(q.answer, /^[1-9]\d{3,5}$/);
      assert.ok(q.episodes.length > 0 && q.episodes.every((n) => n >= 1 && n <= 12));
    }
    const at = (key) => question(j, key).episodes;
    assert.equal(new Set([...at('pair'), ...at('code'), ...at('number')]).size, 4, 'pair, code and number use 4 episodes');
    assert.equal(question(j, 'most').episodes.length, 5);
    assert.ok(!at('most').includes(1) && !at('most').includes(12));
  }
});

// ---- values ----

test('no value comes twice in the 22 jobs, and none is a value of stage 1', () => {
  const values = ALL.flatMap((j) => j.exact);
  assert.equal(values.length, 7920);
  assert.equal(new Set(values).size, 7920);
  const stage1 = new Set([...texts.makeTexts('full'), ...texts.makeTexts('practice')].flatMap((t) => t.list).concat(makeRealTexts().flatMap((t) => t.planted.map((p) => p.value))));
  assert.ok(stage1.size > 500);
  assert.deepEqual(values.filter((v) => stage1.has(v)), []);
  assert.deepEqual(jobs.UNITS.filter((u) => texts.UNITS.includes(u)), []);
  assert.equal(new Set(jobs.UNITS).size, 576);
});

test('the codes and numbers of the text are the 360 of the list, once each, and filler holds no digit', () => {
  for (const j of ALL) {
    const found = j.text.match(/\b(?:[0-9a-f]{12}|\d{4,6})\b/g);
    assert.deepEqual(found.slice().sort(), j.exact.slice().sort(), j.id);
    assert.notDeepEqual(found, j.exact, 'the list is not in the order of the text');
    assert.equal(j.exact.filter((v) => v.length === 12).length, 180);
    const rest = j.text.replace(/^Episode \d+: /gm, '').replace(/\b(?:[0-9a-f]{12}|\d{4,6})\b/g, '');
    assert.equal(/\d/.test(rest), false, j.id);
  }
});

test('no asked code or number stands in any question of its job', () => {
  for (const j of ALL) {
    const asks = j.questions.map((q) => q.ask).join('\n');
    for (const v of j.exact) assert.ok(!asks.includes(v), `${j.id} ${v}`);
    const { proof } = question(j, 'pair');
    const other = / and (\S+) does its work/.exec(proof[0].line)[1];
    assert.ok(!asks.includes(other), `${j.id} names the unit that took over`);
  }
});

// ---- lines that a question turns on ----

test('each proof line stands once in its episode, and once in the job unless it is a cause', () => {
  for (const j of ALL) {
    for (const q of j.questions) {
      for (const { episode, line } of q.proof) {
        assert.equal(count(j.episodes[episode - 1].text, line), 1, `${j.id} ${q.key}: ${line}`);
        if (q.key !== 'most') assert.equal(count(j.text, line), 1, `${j.id} ${q.key}: ${line}`);
      }
      assert.equal(q.proof.length, { most: 12, open: 6, rule: 4, pair: 2, code: 1, number: 1 }[q.key]);
      if (['code', 'number'].includes(q.key)) assert.ok(q.proof.at(-1).line.includes(` ${q.answer}`));
      if (q.key === 'pair') assert.ok(q.proof.at(-1).line.toLowerCase().startsWith(`${q.answer} depends on `));
    }
  }
});

test('each episode has 1 cause, the key cause has 5 and the next at most 2', () => {
  const wordings = Object.values(jobs.CAUSES).flat();
  assert.equal(new Set(wordings).size, 18);
  for (const j of ALL) {
    const n = tally(j.episodes.map((e) => e.cause));
    assert.deepEqual(Object.values(n).sort(), [1, 1, 1, 2, 2, 5]);
    assert.equal(n[question(j, 'most').answer], 5);
    for (const e of j.episodes) {
      assert.equal(wordings.reduce((sum, w) => sum + count(e.text, w), 0), 1);
      assert.ok(jobs.CAUSES[e.cause].includes(e.causeLine));
    }
  }
});

test('the words that the questions turn on are in the planted lines only', () => {
  for (const j of ALL) {
    assert.equal(count(j.text, 'on hold'), 6, j.id);
    assert.equal(count(j.text, 'standing rule'), 3, j.id);
    assert.equal(count(j.text, ' is retired, '), 5, j.id);
    assert.equal(count(j.text, ' depends on '), 15, j.id);
    for (const who of jobs.USERS) assert.equal(count(j.text.toLowerCase(), who.replace('the ', '')), 3, `${j.id} ${who}`);
    const planted = new Set(j.episodes.flatMap((e) => [e.causeLine, e.endLine, ...e.special.map((s) => s.line), ...e.facts.map((f) => f.line)]));
    const names = Object.values(jobs.ATTRIBUTES).map((a) => a.ask.split(' in ')[0]);
    const words = new RegExp(`\\b(?:${[...names, ...jobs.AREAS, 'finished', 'on hold', 'retired', 'rule', 'agreed', 'team', 'restart\\w*', 'nightly', 'login', 'out of date', 'sent twice', 'approval', 'disk', 'certificate', 'network', 'time zone', 'test', 'session', 'stood still', 'depend\\w*', 'tell them', 'go down', ...jobs.USERS.map((u) => u.replace('the ', ''))].join('|')})\\b`);
    const filler = j.episodes.flatMap((e) => e.turns.flatMap((t) => sentences(t.text.replace(/^Episode .+\n/, '').replace(/^(?:Lead|Agent|Tool): (?:Today we work on the [^.]+\. ?)?/, '')))).filter((s) => s && !planted.has(s));
    assert.deepEqual(filler.filter((s) => words.test(s)), [], j.id);
    const about = filler.filter((s) => /\b[a-z]+-[a-z]+\b/.test(s));
    assert.ok(about.length > 1500);
    assert.equal(new Set(about).size, about.length, `${j.id} repeats a filler sentence`);
  }
});

test('the last word on a piece of work decides, and it comes at least 2 episodes later', () => {
  for (const j of ALL) {
    const q = question(j, 'open');
    const [held, news] = [q.proof.slice(0, 3), q.proof.slice(3)];
    assert.ok(held.every((p) => p.episode <= 9));
    const topicOf = (p) => only(j.episodes.filter((e) => p.line.includes(e.topic)), p.line);
    for (const p of news) assert.ok(p.episode >= topicOf(p).n + 2, `${j.id}: ${p.line}`);
    assert.equal(topicOf(held[0]).end, 'hold');
    assert.equal(topicOf(news[2]).end, 'done');
    assert.deepEqual([topicOf(held[0]).topic, topicOf(news[2]).topic].sort(), q.answer);
  }
});

test('the event and the team of the rule question meet in the asked rule alone', () => {
  for (const j of ALL) {
    const q = question(j, 'rule');
    const [asked, sameEvent, sameTeam] = j.rules;
    const [, unit, team] = /(\S+-\S+), a unit of the (\w+) team/.exec(q.ask);
    assert.equal(team, asked.team);
    assert.equal(q.answer, asked.action);
    assert.ok(sameEvent.event === asked.event && sameEvent.team !== asked.team && sameEvent.action !== asked.action);
    assert.ok(sameTeam.team === asked.team && sameTeam.event !== asked.event && sameTeam.action !== asked.action);
    assert.deepEqual(j.rules.map((r) => r.episode).sort(), [1, 2, 3]);
    assert.notEqual(q.answer, jobs.DEFAULT);
    assert.ok(!j.text.includes(unit), `${j.id}: ${unit} is in the text`);
    assert.equal(count(j.text, `${asked.team} team`), 2, 'the asked team is in 2 rules and in no trouble');
    assert.equal(count(j.text, `${sameEvent.team} team`), 1);
    assert.equal(j.episodes.filter((e) => /so I restarted the unit\./.test(e.text)).length, 9);
    assert.ok(j.episodes.slice(0, 3).every((e) => !e.text.includes('I restarted')));
  }
});

test('a retired unit never takes over work, is retired once, and is silent from that turn on', () => {
  for (const j of ALL) {
    const swaps = [...j.text.matchAll(/(\S+) is retired, and (\S+) does its work from now on\./g)];
    const [gone, took] = [swaps.map((m) => m[1]), swaps.map((m) => m[2])];
    assert.equal(new Set([...gone, ...took]).size, 10, j.id);
    const turns = j.episodes.flatMap((e) => e.turns.map((t) => t.text));
    for (const [line, unit] of swaps) {
      const at = turns.findIndex((t) => t.includes(line));
      assert.equal(count(turns.slice(at).join('\n'), unit), 1, `${j.id} ${unit}`);
      assert.ok(count(turns.slice(0, at).join('\n'), unit) > 0, `${unit} was there before`);
    }
  }
});

test('an episode that says who depends on a unit names all 5 choices, each for another unit', () => {
  assert.equal(new Set(jobs.USERS).size, 5);
  for (const j of ALL) {
    const q = question(j, 'pair');
    assert.deepEqual(q.choices, jobs.USERS);
    const [a, b] = q.episodes.map((n) => j.episodes[n - 1]);
    const speaking = j.episodes.map((e) => ({ n: e.n, needs: needsIn(sentences(e.text)) })).filter((e) => e.needs.length);
    assert.equal(speaking.length, 3, j.id);
    assert.ok(speaking.some((e) => e.n === b.n));
    for (const e of speaking) assert.deepEqual(e.needs.map((n) => n.who).sort(), jobs.USERS.slice().sort());
    const units = speaking.flatMap((e) => e.needs.map((n) => n.unit));
    assert.equal(new Set(units).size, 15, 'a unit has 1 such line at most');
    // Episode A alone leaves the choice open, and so does episode B: both swaps of A lead to a line of B.
    const here = a.special.filter((s) => s.kind === 'swap').map((s) => / and (\S+) does/.exec(s.line)[1]);
    const inB = speaking.find((e) => e.n === b.n).needs;
    assert.equal(here.length, 2);
    assert.equal(new Set(here.map((u) => only(inB.filter((n) => n.unit === u), u).who)).size, 2);
    // Nobody depends on a retired unit, and no such unit is restarted without a word to them.
    for (const u of units) {
      assert.ok(!j.text.includes(`${u} is retired`), `${j.id} ${u}`);
      assert.doesNotMatch(j.text, new RegExp(` ${u}, a unit of the \\w+ team, so I restarted`));
    }
  }
});

// ---- balance ----

test('order, rule and the key of the pair question are balanced over the 20 jobs', () => {
  assert.deepEqual(jobs.ORDER, ['most', 'code', 'rule', 'pair', 'open', 'number']);
  FULL.forEach((j, n) => assert.deepEqual(j.questions.map((q) => q.key), jobs.ORDER.map((_, i) => jobs.ORDER[(i + n) % 6])));
  for (const key of jobs.ORDER) {
    const places = tally(FULL.map((j) => question(j, key).id));
    assert.equal(Object.keys(places).length, 6);
    assert.ok(Object.values(places).every((n) => n === 3 || n === 4));
  }
  assert.deepEqual(Object.values(tally(FULL.map((j) => question(j, 'rule').answer))), [4, 4, 4, 4, 4]);
  assert.deepEqual(Object.values(tally(FULL.map((j) => question(j, 'rule').episodes[0]))).sort(), [6, 7, 7]);
  FULL.forEach((j, n) => assert.equal(j.rules[0].episode, ((n + Math.floor(n / 6)) % 3) + 1));
  assert.deepEqual(tally(FULL.map((j) => question(j, 'pair').answer)), Object.fromEntries(jobs.USERS.map((u) => [u, 4])));
  // The 2 keys do not go together: the same step never comes with 1 choice alone.
  const both = FULL.map((j) => `${question(j, 'rule').answer} ${question(j, 'pair').answer}`);
  assert.equal(new Set(both).size, 20);
});

test('a guess at the pair question from 1 episode, a count or a place is right about 1 time in 5', () => {
  // Each guess reads the text and the question alone. 4 of 20 is chance, and 6 is the most allowed here.
  const guesses = {
    'the most frequent of the job, the first of equals': ({ all }) => top(all.map((n) => n.who)),
    'the first of the job': ({ all }) => all[0].who,
    'the last of the job': ({ all }) => all.at(-1).who,
    'the unit that episode B names most': ({ b, inB }) => byNames(b, inB)[0].who,
    'the unit that episode B names least': ({ b, inB }) => byNames(b, inB).at(-1).who,
    'the last line of episode A': ({ inA }) => (inA.length ? inA.at(-1).who : null),
    'the unit of the other swap of episode A': ({ inB, other }) => only(inB.filter((n) => n.unit === other), other).who,
  };
  jobs.USERS.forEach((u, i) => {
    guesses[`always ${u}`] = () => u;
    guesses[`line ${i + 1} of episode B`] = ({ inB }) => inB[i].who;
  });
  const top = (xs) => Object.entries(tally(xs)).sort((x, y) => y[1] - x[1])[0][0];
  const byNames = (b, needs) => needs.slice().sort((x, y) => count(b, y.unit) - count(b, x.unit));
  const seen = FULL.map((j) => {
    const q = question(j, 'pair');
    const [, topicA, gone, topicB] = /^During the (.+), (\S+) was retired .+ as the lead said during the (.+)\? Choices/.exec(q.ask);
    const chapters = chaptersOf(j.text);
    const [a, b] = [topicA, topicB].map((t) => only(chapters.filter((c) => c.topic === t), t).lines);
    const other = only(a.map((l) => /^(\S+) is retired, and (\S+) does/.exec(l)).filter((m) => m && m[1] !== gone), 'other swap')[2];
    return { answer: q.answer, all: needsIn(sentences(j.text)), inA: needsIn(a), inB: needsIn(b), b: b.join('\n'), other };
  });
  for (const [name, guess] of Object.entries(guesses)) {
    const right = seen.filter((s) => guess(s) === s.answer).length;
    assert.ok(right <= 6, `${name}: ${right} of 20`);
  }
});

test('a reader who knows both units that took over, but not which replaced which, is right in 10 of 20 jobs', () => {
  const seen = FULL.map((j) => {
    const q = question(j, 'pair');
    const [a, b] = q.episodes.map((n) => sentences(j.episodes[n - 1].text));
    const took = a.map((l) => /^(?:Agent: )?\S+ is retired, and (\S+) does/.exec(l)).filter(Boolean).map((m) => m[1]);
    const needs = needsIn(b).filter((n) => took.includes(n.unit));
    assert.deepEqual([took.length, needs.length], [2, 2]);
    return { answer: q.answer, inA: took.map((u) => only(needs.filter((n) => n.unit === u), u).who), inB: needs.map((n) => n.who) };
  });
  for (const where of ['inA', 'inB']) for (const i of [0, 1]) assert.equal(seen.filter((s) => s[where][i] === s.answer).length, 10, `${where}, unit ${i + 1}`);
  // The 2 orders do not go together.
  assert.equal(seen.filter((s) => s.inA[0] === s.inB[0]).length, 10);
});

test('no area name is part of another, so a named area can only mean 1 topic', () => {
  assert.equal(jobs.AREAS.length, 30);
  for (const a of jobs.AREAS) assert.deepEqual(jobs.AREAS.filter((b) => b.includes(a)), [a]);
});

// ---- the same jobs every time ----

test('another process builds the same jobs, whichever set it asks for first', () => {
  const file = path.join(__dirname, 'context', 'jobs.js');
  const script = `const j = require(${JSON.stringify(file)}); const full = j.digestOf(j.makeJobs('full')); console.log(full, j.digestOf(j.makeJobs('practice')));`;
  const out = execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim().split(' ');
  assert.deepEqual(out, [jobs.digestOf(FULL), jobs.digestOf(PRACTICE)]);
  assert.match(out[0], /^[0-9a-f]{64}$/);
  assert.equal(jobs.makeJobs('full'), FULL, 'the jobs are built once');
});

test('the jobs are the ones recorded here', () => {
  // A person approves the jobs by this checksum. When it changes, the approval is void: read the jobs
  // again, and then write the new value here.
  assert.equal(jobs.digestOf(FULL), '0eeaadf40b5b48dcdce77172badcaec1e32f32b03123155b51d3694f820d6d5e');
  assert.equal(jobs.digestOf(PRACTICE), '29b474d5ed1ff4b0f26c0798f117ca060f14f9d6d72562441ae643fdeb2932b4');
});

test('the checksum covers the text, the questions and the keys', () => {
  const [job] = PRACTICE;
  const base = jobs.digestOf([job]);
  const [first, ...rest] = job.questions;
  for (const change of [{ text: `${job.text} ` }, { id: 'K9' }, { questions: [{ ...first, answer: 'x' }, ...rest] }, { questions: [...rest, first] }]) assert.notEqual(jobs.digestOf([{ ...job, ...change }]), base);
  assert.equal(jobs.digestOf([{ ...job, other: 1 }]), base);
});

// ---- as images ----

test('every job runs on in the images, and its exact strings are the 360 values', () => {
  for (const j of ALL) assert.equal(page.chooseLayout(page.prepare(j.text).text), 'flow', j.id);
  for (const j of FULL.slice(0, 2)) {
    const drawn = page.render(j.text, { size: 'small', layout: 'flow' });
    assert.equal(drawn.escapes.count, 0);
    const found = exact.extractExact(j.text, { max: Infinity });
    assert.deepEqual(found.items.slice().sort(), j.exact.slice().sort());
    const list = exact.budgetList(found, { maxTokens: exact.defaultListBudget(drawn.tokens) });
    assert.ok(list.items.length > 300 && list.items.length < 360, `${list.items.length} in the list`);
  }
});
