'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const read = require('./eval-read.js');
const image = require('./context/image.js');
const { ATTRIBUTES, UNITS } = require('./context/texts.js');

const FULL = read.loadTexts('full');
const PRACTICE = read.loadTexts('practice');
// The full stage holds the 36 made-up texts and the 12 real files. tools/context-real.test.js checks
// the real files and the worked questions.
const MADE = FULL.filter((t) => t.set === 'made');
const REAL = FULL.filter((t) => t.set === 'real');

// Reads a page back from its pixels, by matching each cell with the font.
function ocr(page, size) {
  const s = image.SIZES[size];
  const glyphs = new Map([...image.loadFont(size)].filter(([c]) => c >= 32 && c < 127).map(([c, g]) => [g.join(), String.fromCharCode(c)]));
  const lines = [];
  for (let y = 4; y + s.height <= page.height - 4; y += s.height + s.gap) {
    let line = '';
    for (let x = 4; x + s.width <= page.width - 4; x += s.width) {
      const rows = Array.from({ length: s.height }, (_, r) => Array.from({ length: s.width }, (_, c) => (page.pixels[(y + r) * page.width + x + c] === 0 ? 0x80 >> c : 0)).reduce((a, b) => a | b, 0));
      line += glyphs.get(rows.join()) || '?';
    }
    lines.push(line.trimEnd());
  }
  return lines.filter(Boolean).join(' ');
}

test('every image shows exactly its text, within the page limits', () => {
  for (const t of MADE) {
    for (const size of Object.keys(image.SIZES)) {
      const pages = t.pages[size];
      assert.equal(pages.map((p) => ocr(p, size)).join(' '), t.text.replace(/\n/g, ` ${image.BREAK} `), `${t.id} ${size}`);
      for (const p of pages) assert.ok(p.width >= 224 && p.height >= 224 && p.width <= 1568 && p.height <= 728 && p.width % 28 === 0);
    }
    assert.ok(!t.text.includes(image.BREAK));
  }
});

test('the PNG bytes hold the pixels that were drawn', () => {
  const p = PRACTICE[2].pages.small[0];
  const at = p.png.indexOf('IDAT');
  const raw = zlib.inflateSync(p.png.subarray(at + 4, at + 4 + p.png.readUInt32BE(at - 4)));
  assert.equal(p.png.readUInt32BE(16), p.width);
  for (let y = 0; y < p.height; y++) assert.equal(Buffer.compare(raw.subarray(y * (p.width + 1) + 1, (y + 1) * (p.width + 1)), p.pixels.subarray(y * p.width, (y + 1) * p.width)), 0);
});

test('every question has 1 answer in the text, or none where it should have none', () => {
  // The words each genre uses for an attribute, written here a second time so that a slip in the generator shows.
  const says = (t, q) => t.text.split(/\n|(?<=\.) /).filter((line) => line.includes(q.unit) && {
    build: /build/, commit: /commit/, trace: /trace/, rows: /row count|"rows"/, timeout: /timeout/, size: /size/,
    region: /region/, state: / state|"state"/, priority: /priority/, team: / team|"team"/,
  }[q.attribute].test(line));
  for (const t of [...MADE, ...PRACTICE]) {
    assert.ok(t.text.length <= t.chars && t.text.length > 0.9 * t.chars, t.id);
    const n = (k) => t.questions.filter((q) => q.kind === k).length;
    // Only the made-up texts of the full stage have worked questions, and they come after the 12.
    const worked = MADE.includes(t) ? 3 : 0;
    assert.deepEqual(['code', 'number', 'fact', 'never', 'worked'].map(n), [3, 3, 3, 3, worked]);
    assert.deepEqual(t.questions.slice(12).map((q) => q.kind), Array(worked).fill('worked'));
    assert.deepEqual(t.questions.map((q) => q.id), t.questions.map((q, i) => i + 1));
    assert.equal(new Set(t.questions.map((q) => q.ask)).size, 12 + worked);
    for (const q of t.questions.slice(0, 12)) {
      const lines = says(t, q);
      if (q.kind === 'never') {
        assert.equal(lines.length, 0, `${t.id}: ${q.ask}`);
        assert.ok(t.text.includes(q.unit));
      } else {
        assert.equal(lines.length, 1, `${t.id}: ${q.ask}`);
        assert.ok(lines[0].includes(q.answer));
      }
    }
    assert.deepEqual((t.text.match(/\b(?:[0-9a-f]{12}|\d{4,6})\b/g) || []).sort(), t.list.slice().sort());
  }
});

test('no practice text or value is in the full set', () => {
  const values = new Set(FULL.flatMap((t) => [...t.list, ...(t.planted || []).map((f) => f.value)]));
  for (const t of PRACTICE) for (const v of t.list) assert.ok(!values.has(v));
});

test('answers are scored with loose formatting and strict values', () => {
  const t = PRACTICE[0];
  const outcome = (kind, f) => {
    const q = t.questions.find((x) => x.kind === kind);
    return read.scoreAnswers(t, [{ id: q.id, answer: f(q.answer) }]).find((x) => x.id === q.id).outcome;
  };
  assert.equal(outcome('code', (a) => ` "${a.toUpperCase()}" `), 'right');
  assert.equal(outcome('code', (a) => `${a.slice(0, 11)}${a[11] === '0' ? '1' : '0'}`), 'wrong');
  assert.equal(outcome('number', (a) => `${a.slice(0, -3)},${a.slice(-3)}`), 'right');
  assert.equal(outcome('number', (a) => `${a} kilobytes`), 'right');
  assert.equal(outcome('number', (a) => `${a}0`), 'wrong');
  assert.equal(outcome('fact', (a) => a.toLowerCase()), 'right');
  assert.equal(outcome('fact', () => null), 'blank');
  assert.equal(outcome('never', () => null), 'ok');
  assert.equal(outcome('never', () => 'null'), 'ok');
  assert.equal(outcome('never', () => 'Not stated.'), 'ok');
  assert.equal(outcome('number', () => 'unknown'), 'blank');
  assert.equal(outcome('never', () => 'x'), 'invented');
  assert.equal(read.normalize('number', 'abc'), 'abc');
});

test('a reply that says in words that the material gives no answer counts as null', () => {
  const t = PRACTICE[0];
  const never = t.questions.find((x) => x.kind === 'never');
  const code = t.questions.find((x) => x.kind === 'code');
  const outcome = (q, answer) => read.scoreAnswers(t, [{ id: q.id, answer }]).find((x) => x.id === q.id).outcome;
  // "You cannot read it" is a reason for null that only an image form gives, so it must not count as invented.
  const none = ['not stated in the material', 'Not stated in the text.', 'cannot read', 'Cannot read it.', "I can't read this value", 'I can’t tell', 'unable to determine', 'I am unable to read it', 'could not find it',
    'The material does not say', 'the text doesn\'t say.', 'It does not say', 'The image does not show it', 'not in the material', 'It is not given', '-', '--', '?', '"?"', 'not legible', 'N/A', 'None', ' null '];
  for (const a of none) {
    assert.equal(outcome(never, a), 'ok', a);
    assert.equal(outcome(code, a), 'blank', a);
    assert.equal(read.normalize('text', a), null, a);
  }
  // An answer that only looks like one of these is still an answer.
  for (const a of ['x', '-5', '0', 'notable', 'none-such', 'cannot', 'not', 'unknown-relay', 'north?', 'a-b', 'nullable', 'does not', 'not 5']) assert.equal(outcome(never, a), 'invented', a);
});

test('no code, number, unit, choice or copied value of any set reads as no answer', () => {
  const values = new Set([...UNITS, ...Object.values(ATTRIBUTES).flatMap((a) => a.choices || [])]);
  for (const t of [...FULL, ...PRACTICE]) {
    // The list of a made-up text is its codes and numbers. The list of a real file holds other strings too.
    for (const v of [...(t.set === 'real' ? [] : t.list), ...(t.planted || []).flatMap((f) => [f.value, f.unit])]) values.add(v);
    for (const q of t.questions) {
      if (q.answer === null) continue;
      values.add(q.answer);
      // The key itself, as it is scored.
      assert.notEqual(read.normalize(q.type || (q.attribute ? ATTRIBUTES[q.attribute].type : q.kind), q.answer), null, `${t.id}: ${q.ask}`);
    }
  }
  assert.ok(values.size > 1500, `${values.size}`);
  for (const v of values) {
    for (const kind of ['code', 'number', 'fact', 'unit', 'text']) assert.notEqual(read.normalize(kind, v), null, v);
    // Also with what a model may put around it.
    assert.doesNotMatch(String(v).toLowerCase(), read.NO_ANSWER, v);
    assert.doesNotMatch(`${v}.`.toLowerCase(), read.NO_ANSWER, v);
  }
});

test('a copied expression is right with or without the ";" of its line, and other values keep theirs', () => {
  const stub = (kind, type, answer) => ({ questions: [{ id: 1, kind, type, answer }] });
  const outcome = (key, answer, kind = 'lookup', type = 'text') => read.scoreAnswers(stub(kind, type, key), [{ id: 1, answer }])[0].outcome;
  const key = "(m) => ' '.repeat(m.length)";
  assert.equal(outcome(key, `${key};`), 'right');
  assert.equal(outcome(key, "(m)=>' '.repeat(m.length) ;"), 'right');
  assert.equal(outcome(key, `\`${key};\``), 'right');
  assert.equal(outcome("path.join(ROOT, 'cards')", "path.join(ROOT, 'cards');"), 'right');
  // The quote marks of the source are part of the copy.
  assert.equal(outcome("path.join(ROOT, 'cards')", 'path.join(ROOT, "cards")'), 'wrong');
  assert.equal(outcome(key, `${key}; x`), 'wrong');
  assert.equal(outcome('3.43.3', '3.43.3;'), 'right');
  // A code, a number or a choice does not lose a ";".
  assert.equal(outcome('9ecb292387d3', '9ecb292387d3;', 'code', 'code'), 'wrong');
  assert.equal(outcome('4724', '4724;', 'number', 'number'), 'wrong');
  assert.equal(outcome('queued', 'queued;', 'fact', 'fact'), 'wrong');
});

test('a request holds only the material of its arm, and never the answer key', () => {
  for (const t of [MADE[0], MADE[35], PRACTICE[2]]) {
    for (const arm of Object.keys(read.ARMS)) {
      const parts = read.requestOf('claude-opus-5-6', t, arm).messages[0].content;
      const words = parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
      assert.equal(words.includes(t.text), arm === 'text');
      assert.equal(words.includes('<list>'), arm.includes('list'));
      assert.equal(parts.filter((p) => p.type === 'image').length, read.ARMS[arm].size ? t.pages[read.ARMS[arm].size].length : 0);
      for (const p of parts) if (p.type === 'image') assert.equal(p.transformations.oversized_image, 'error');
      // A question may name 1 code to find a unit by. It is never a code that a question asks for.
      const named = t.list.filter((v) => parts.at(-1).text.includes(v));
      assert.ok(named.length <= 1 && named.every((v) => t.questions.every((q) => q.answer !== v)), t.id);
      if (arm.endsWith('m') || arm === 'small') for (const v of t.list) assert.equal(words.includes(v), named.includes(v));
      assert.match(parts.at(-1).text, /^Questions:/);
    }
  }
});

test('the practice texts, and the first 12 questions and the images of the made-up texts, are as they were on 2026-12-24', () => {
  // Recorded from the generator before the worked questions and the real files were added.
  const crypto = require('node:crypto');
  const sumOf = (texts) => {
    const h = crypto.createHash('sha256');
    for (const t of texts) h.update(JSON.stringify([t.id, t.genre, t.chars, t.text, t.list, t.questions.slice(0, 12)]));
    return h.digest('hex');
  };
  assert.equal(sumOf(MADE), '74949fc43f8df3bfa9ff5e0ec634699e85e9d7fe1f99e47ffe0ae57cd65fd8d9');
  assert.equal(sumOf(PRACTICE), '1533ae7f4e5e5af7bcd321f4edf04782e8995674727c679f240b8e953c05c5b0');
  const h = crypto.createHash('sha256');
  for (const t of MADE) for (const s of ['small', 'medium']) for (const p of t.pages[s]) h.update(`${s}${p.width}x${p.height}`).update(p.pixels);
  assert.equal(h.digest('hex'), 'd9da5359f5a13a7e6a1fc1eec9fa755f5c6acf1659a60213e1ad3cda8e124181');
  // The checksum of the smoke stage is the one that the stored smoke result holds.
  assert.equal(read.digestOf(PRACTICE), '2548b593efd6528af28404aba213d2a21911c98b996856153fdf785725706298');
  assert.equal(read.digestOf(PRACTICE), JSON.parse(fs.readFileSync(SMOKE, 'utf8')).meta.checksums.materials);
  for (const t of PRACTICE) assert.equal(read.systemOf(t), read.SYSTEM);
  assert.equal(read.systemOf(MADE[0]), read.SYSTEM.replace('12 questions', '15 questions'));
  assert.notEqual(read.digestOf(FULL), '62e4ccc59db886acde24517a673102b3995828edc8854f93aace0e7750921686');
});

test('a dry run shows the calls and the expected cost of each stage, and the full stage is under $10', async () => {
  const run = async (stage) => {
    const lines = [];
    assert.equal(await read.main(['--stage', stage, '--dry-run'], { print: (x) => lines.push(x), printErr: (x) => lines.push(x), files: { review: path.join(tmp(), 'none.json') } }), 0);
    return lines.join('\n');
  };
  assert.match(await run('smoke'), /smoke stage: 3 texts, 6 forms, 3 models, 54 calls to make\.\nExpected about \$0\.42 /);
  const full = await run('full');
  assert.match(full, /full stage: 36 made-up texts and 12 real files, 6 forms, 3 models, 864 calls to make\./);
  const usd = Number(/Expected about \$([\d.]+)/.exec(full)[1]);
  assert.ok(usd > 6 && usd < 10, `${usd}`);
  assert.doesNotMatch(full, /This is above \$10/);
  assert.match(full, /A paid run would be refused now: evals\/context\/review\.json does not exist/);
});

// A stand-in for the API that reads the answer key. wrong(params) says how many codes it misreads, and
// alter(text, question, params) can give another answer to 1 question.
function fakeClient(texts, { wrong = () => 0, output = 100, reply, alter } = {}) {
  const calls = [];
  const inputOf = (p) => 500 + p.messages[0].content.slice(0, -1).reduce((n, c) => n + (c.type === 'image' ? 100 : Math.ceil(c.text.length / 3)), 0);
  return {
    calls,
    messages: {
      countTokens: async (p) => ({ input_tokens: inputOf(p) }),
      create: async (p) => {
        calls.push(p);
        const special = reply && reply(p, calls.length);
        if (special) return special;
        const t = texts.find((x) => p.messages[0].content.at(-1).text.includes(x.questions[0].ask) && p.messages[0].content.at(-1).text.includes(x.questions[1].ask));
        let miss = wrong(p);
        const answers = t.questions.map((q) => ({ id: q.id, answer: alter && alter(t, q, p) !== undefined ? alter(t, q, p) : q.kind === 'code' && miss-- > 0 ? '000000000000' : q.answer }));
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ answers }) }], usage: { input_tokens: inputOf(p), output_tokens: output } };
      },
    },
  };
}
const quiet = { print: () => {}, printErr: () => {}, sleep: async () => {} };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'read-'));
const result = (dir) => JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().at(-1)), 'utf8'));
function reviewed(dir, digest = read.digestOf(FULL)) {
  const review = path.join(dir, 'review.json');
  fs.writeFileSync(review, JSON.stringify({ approved: true, digest }));
  return { review };
}

test('the full stage is refused without a review of these exact texts', async () => {
  const dir = tmp();
  const client = fakeClient(FULL);
  assert.equal(await read.main(['--stage', 'full'], { ...quiet, client, files: { review: path.join(dir, 'none.json') } }), 3);
  assert.equal(await read.main(['--stage', 'full'], { ...quiet, client, files: reviewed(dir, 'other') }), 3);
  // A review of the texts as they were before 2026-12-26 does not open the new ones.
  const lines = [];
  assert.equal(await read.main(['--stage', 'full'], { ...quiet, printErr: (x) => lines.push(x), client, files: reviewed(dir, '62e4ccc59db886acde24517a673102b3995828edc8854f93aace0e7750921686') }), 3);
  assert.match(lines.join('\n'), new RegExp(`was made for other texts, prompts or images \\(${read.digestOf(FULL)} is the current checksum\\)`));
  assert.equal(client.calls.length, 0);
});

test('a full run gives each image setting its verdict and names the cheapest usable one', async () => {
  const dir = tmp();
  const hasList = (p) => p.messages[0].content.some((c) => c.text && c.text.startsWith('<list>'));
  const hasImage = (p) => p.messages[0].content.some((c) => c.type === 'image');
  const client = fakeClient(FULL, { wrong: (p) => (hasImage(p) && !hasList(p) ? 1 : 0) });
  const out = path.join(dir, 'out');
  assert.equal(await read.main(['--stage', 'full', '--out', out], { ...quiet, client, files: reviewed(dir) }), 0);
  assert.equal(client.calls.length, 864);
  const r = result(out);
  assert.equal(r.meta.real, REAL.length);
  for (const m of read.MODELS) {
    const { arms, usable, real, overall, marks } = r.analysis[m];
    assert.equal(arms.text.exact, 216);
    assert.deepEqual([arms.text.worked, arms.text.workedOf, arms.small.worked], [108, 108, 108]);
    assert.equal(arms.small.exact, 180);
    assert.equal(arms.small.verdict, 'NOT USABLE');
    assert.equal(arms.small_list.verdict, 'USABLE');
    assert.deepEqual(marks, { exact: 4, facts: 4, worked: 4, invented: 4 });
    // The real files are a set of their own, with their own marks and verdicts.
    assert.deepEqual([real.arms.text.exact, real.arms.text.exactOf, real.arms.text.facts, real.arms.text.factsOf, real.arms.text.workedOf, real.arms.text.inventedOf], [72, 72, 36, 36, 0, 36]);
    assert.deepEqual(real.marks, { exact: 3, facts: 3, invented: 3 });
    assert.equal(real.arms.small.exact, 60);
    assert.equal(real.arms.small.verdict, 'NOT USABLE');
    assert.equal(real.arms.small_list.verdict, 'USABLE');
    assert.deepEqual(overall, { small: 'NOT USABLE', medium: 'NOT USABLE', small_list: 'USABLE', medium_list: real.arms.medium_list.verdict });
    assert.equal(usable, 'small_list');
    assert.deepEqual(Object.keys(real.arms.text.byLength), ['6000', '24000']);
    assert.deepEqual(Object.keys(real.arms.text.byGenre), ['prose', 'code', 'data', 'commits']);
    assert.equal(real.arms.small.diff.value, -12);
    // The fake counts 100 tokens an image, and text at 3 characters a token.
    assert.equal(arms.small.held, 100 * MADE.reduce((n, t) => n + t.pages.small.length, 0));
  }
  const report = fs.readFileSync(path.join(out, fs.readdirSync(out).find((f) => f.endsWith('.md'))), 'utf8');
  assert.match(report, /36 made-up texts with 15 questions each and 12 real files with 12 each/);
  assert.match(report, /\| Small image and list \| USABLE \| USABLE \| USABLE \|/);
  assert.match(report, /### Made-up texts\n\n\| Form \| Tokens held .* Facts right \| Worked answers right \| Invented /);
  assert.match(report, /### Real files\n\n\| Form \| Tokens held .* Lookups right \| Invented /);
  assert.match(report, /Prose \| Source code \| Structured data \| Commit log \|/);

  // The list of a real file is cut to a budget. The report counts apart the questions whose asked
  // value the list holds, and says how many right answers a check against only that list would flag.
  const exactOf = (keep) => REAL.reduce((n, t) => n + t.questions.filter((q) => ['code', 'number'].includes(q.kind) && keep(q)).length, 0);
  const [held, cut] = [exactOf((q) => q.inList), exactOf((q) => !q.inList)];
  assert.equal(held + cut, 72);
  assert.ok(held > 0 && cut > 0);
  const codesCut = REAL.reduce((n, t) => n + (t.questions.filter((q) => q.kind === 'code')[0].inList ? 0 : 1), 0);
  for (const m of read.MODELS) {
    const { arms, real } = r.analysis[m];
    for (const a of Object.values(real.arms)) assert.deepEqual([a.inList.of, a.notInList.of, a.inList.right + a.notInList.right], [held, cut, a.exact]);
    // The fake misreads the first code of each real file in an image form without the list.
    assert.deepEqual([real.arms.small_list.inList.right, real.arms.small_list.notInList.right], [held, cut]);
    assert.equal(real.arms.small.notInList.right, cut - codesCut);
    // Every right answer whose value the list lacks would be flagged by a check against the sent list.
    assert.equal(real.arms.small_list.flaggedRight, cut);
    assert.equal(real.arms.small.flaggedRight, cut - codesCut);
    for (const a of Object.values(arms)) {
      assert.equal(a.flaggedRight, 0);
      assert.equal(a.inList, undefined);
    }
    // 000000000000 is in no document, so the check against every string found catches all 12.
    assert.deepEqual([real.arms.small.exactWrong, real.arms.small.caught], [12, 12]);
  }
  assert.match(report, /\| Wrong answers a list check would catch \| Right answers a check against only the list sent would flag \|\n/);
  assert.match(report, new RegExp(`\\| Small image \\| -12 \\| [^|]+ \\| 12 \\| [^|]+ \\| 12 of 12 \\| ${cut - codesCut} of 60 \\|`));
  assert.match(report, new RegExp(`\\| Small image and list \\| 0 \\| 0 to 0 \\| 0 \\|  \\|  \\| ${cut} of 72 \\|`));
  assert.match(report, new RegExp(`The list holds it for ${held} of the 72 questions:\\n\\n\\| Form \\| Asked value in the list \\| Asked value not in the list \\|\\n\\| --- \\| ---: \\| ---: \\|\\n\\| Text \\| ${held} of ${held} \\| ${cut} of ${cut} \\|`));
  assert.match(report, new RegExp(`\\| Small image and list \\| ${held} of ${held} \\| ${cut} of ${cut} \\|`));
  // The made-up texts have no such tables: their list holds every code and number.
  assert.equal(report.split('Asked value in the list').length - 1, read.MODELS.length);
  assert.match(report, /which is what `verifyAnswer` of `tools\/context\/pack\.js` checks against/);
  // Worked answers by length, and how many of them 1 line answers.
  assert.match(report, /Worked answers right, by length:\n\n\| Form \| 600 characters \| 6000 characters \| 24000 characters \|\n\| --- \| ---: \| ---: \| ---: \|\n\| Text \| 36 of 36 \| 36 of 36 \| 36 of 36 \|/);
  assert.equal(report.split('Worked answers right, by length').length - 1, read.MODELS.length);
  assert.ok(report.includes(read.workedNote(FULL)));
  assert.match(read.workedNote(FULL), /^In \d+ of the 12 texts of 600 characters only 1 unit has the attribute of the highest-or-lowest question, so 1 line answers it(, and in \d+ of them the 2-step question starts from such a line)?\. The count is 1 in \d+ of the 36 texts\.$/);

  // The stored result of a full stage is analyzed again with the same outcome, with no call.
  const lines = [];
  assert.equal(await read.main(['--reanalyze', path.join(out, fs.readdirSync(out).find((f) => f.endsWith('.json')))], { print: (x) => lines.push(x), printErr: (x) => lines.push(x) }), 0);
  assert.equal(lines.join('\n').slice(lines.join('\n').indexOf('## ')).trimEnd(), report.slice(report.indexOf('## ')).trimEnd());
});

test('how many worked questions 1 line answers is counted from the texts', () => {
  const shape = read.workedShape(FULL);
  assert.deepEqual(Object.keys(shape), ['600', '6000', '24000']);
  let ones = 0;
  for (const t of MADE) {
    const [many, end, steps] = t.questions.slice(12);
    // Counted here a second way: the units that have the attribute, from the questions' own words.
    const word = { rows: /row count|"rows"/, timeout: /timeout/, size: /size/ }[end.attribute];
    const lines = t.text.split(/\n|(?<=\.) /).filter((l) => word.test(l));
    assert.ok(lines.length >= 1 && lines.some((l) => l.includes(end.answer)), t.id);
    if (lines.length === 1) {
      ones += 1;
      assert.equal(t.chars, 600, t.id);
      assert.match(steps.how, /^steps from/);
    }
    assert.ok(Number(many.answer) >= 1);
  }
  assert.equal(shape['600'].oneCandidate, ones);
  assert.ok(ones > 0 && ones < 12);
  assert.deepEqual([shape['6000'].oneCandidate, shape['24000'].oneCandidate], [0, 0]);
  assert.equal(Object.values(shape).reduce((n, o) => n + o.countOfOne, 0), MADE.filter((t) => t.questions[12].answer === '1').length);
  assert.equal(read.workedNote(PRACTICE), '');
});

test('a wrong answer that is another string of the same real file is not caught, sent in the list or not', async () => {
  const dir = tmp();
  // 1 real file whose list was cut. Its first code is answered with a string the script found and the list lacks.
  const t = REAL.find((x) => x.listCut > 0 && x.listFound.some((s) => !x.list.includes(s) && /^[0-9a-f]{7,}$/.test(s) && !x.questions.some((q) => q.answer === s)));
  const other = t.listFound.find((s) => !t.list.includes(s) && /^[0-9a-f]{7,}$/.test(s) && !t.questions.some((q) => q.answer === s));
  const first = t.questions.find((q) => q.kind === 'code');
  const client = fakeClient(FULL, { alter: (x, q, p) => (x === t && q === first && p.messages[0].content.some((c) => c.type === 'image') ? other : undefined) });
  assert.equal(await read.main(['--stage', 'full', '--out', path.join(dir, 'out')], { ...quiet, client, files: reviewed(dir) }), 0);
  const { real } = result(path.join(dir, 'out')).analysis['claude-opus-5-6'];
  // A check against the list that was sent would call this a catch. The document holds the string, so it is none.
  assert.deepEqual([real.arms.small_list.exactWrong, real.arms.small_list.caught], [1, 0]);
  assert.deepEqual([real.arms.text.exactWrong, real.arms.text.caught], [0, 0]);
});

test('a setting that fails only on the real files is not usable', async () => {
  const dir = tmp();
  const isReal = (p) => p.system === read.SYSTEM_REAL;
  const client = fakeClient(FULL, { wrong: (p) => (isReal(p) && p.messages[0].content.some((c) => c.type === 'image') ? 3 : 0) });
  assert.equal(await read.main(['--stage', 'full', '--out', path.join(dir, 'out')], { ...quiet, client, files: reviewed(dir) }), 0);
  const { arms, real, overall, usable } = result(path.join(dir, 'out')).analysis['claude-sonnet-5-6'];
  assert.deepEqual([arms.small.verdict, real.arms.small.verdict, overall.small, usable], ['USABLE', 'NOT USABLE', 'NOT USABLE', null]);
  assert.equal(real.arms.small.exact, 36);
});

test('unclear settings are reported as unclear, and not as a stop', async () => {
  const dir = tmp();
  const some = new Set(MADE.slice(0, 6).map((t) => t.questions[0].ask));
  const client = fakeClient(FULL, { wrong: (p) => (p.messages[0].content[0].type === 'image' && [...some].some((a) => p.messages[0].content.at(-1).text.includes(`1. ${a}`)) ? 1 : 0) });
  const lines = [];
  assert.equal(await read.main(['--stage', 'full', '--out', path.join(dir, 'out')], { ...quiet, print: (x) => lines.push(x), client, files: reviewed(dir) }), 0);
  const { arms, usable } = result(path.join(dir, 'out')).analysis['claude-opus-5-6'];
  assert.deepEqual([arms.small.exact, arms.small.verdict, usable], [210, 'UNCLEAR', null]);
  assert.match(lines.join('\n'), /No image setting is usable yet\. Unclear: small image, /);
  assert.match(lines.join('\n'), /\| Small image \| UNCLEAR \| USABLE \| UNCLEAR \|/);
  assert.doesNotMatch(lines.join('\n'), /No image setting is usable\.\n/);
});

test('a broken connection is charged at the expected cost', async () => {
  const dir = tmp();
  const client = fakeClient(PRACTICE, { reply: (p) => { if (p.model === 'claude-opus-5-6') throw new Error('socket closed'); } });
  assert.equal(await read.main(['--stage', 'smoke', '--out', dir], { ...quiet, client }), 1);
  const { meta, cells } = result(dir);
  assert.ok(meta.spent > 0.5 && meta.spent <= 2);
  assert.ok(cells.filter((c) => c.error).every((c) => c.usd > 0));
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')), []);
});

test('a smoke run gives no verdict and projects the full cost', async () => {
  const dir = tmp();
  assert.equal(await read.main(['--stage', 'smoke', '--out', dir], { ...quiet, client: fakeClient(PRACTICE) }), 0);
  const r = result(dir);
  assert.equal(r.analysis['claude-opus-5-6'].arms.small.verdict, undefined);
  assert.ok(r.meta.projected > 0 && r.meta.projected < 12);
  assert.equal(r.meta.partialReason, undefined);
});

test('2 unusable replies count as blanks, and both are paid for', async () => {
  const dir = tmp();
  let first;
  const client = fakeClient(PRACTICE, {
    reply: (p) => {
      const key = p.model + JSON.stringify(p.messages);
      first = first || key;
      return key === first ? { stop_reason: 'max_tokens', content: [], usage: { input_tokens: 600, output_tokens: 1000 } } : null;
    },
  });
  assert.equal(await read.main(['--stage', 'smoke', '--out', dir], { ...quiet, client }), 0);
  const [cell] = result(dir).cells.filter((c) => c.no_answer);
  assert.equal(client.calls.length, 55);
  assert.equal(cell.usage.length, 2);
  assert.ok(cell.items.every((x) => x.outcome === (x.kind === 'never' ? 'ok' : 'blank')));
});

test('an API failure makes a partial result, which can be resumed under the same cap', async () => {
  const dir = tmp();
  const down = fakeClient(PRACTICE, { reply: (p) => { if (p.model === 'claude-haiku-5-5') throw Object.assign(new Error('overloaded'), { status: 529 }); } });
  assert.equal(await read.main(['--stage', 'smoke', '--out', dir], { ...quiet, client: down }), 1);
  const file = path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.json')));
  const before = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(before.analysis, null);
  assert.equal(before.cells.filter((c) => c.error).length, 18);
  const out = tmp();
  const up = fakeClient(PRACTICE);
  assert.equal(await read.main(['--stage', 'smoke', '--resume', file, '--out', out], { ...quiet, client: up }), 0);
  assert.equal(up.calls.length, 18);
  assert.ok(result(out).meta.spent > before.meta.spent);
});

test('a rejected request stops the run at once', async () => {
  const dir = tmp();
  const client = fakeClient(PRACTICE, { reply: () => { throw Object.assign(new Error('bad request'), { status: 400 }); } });
  assert.equal(await read.main(['--stage', 'smoke', '--out', dir], { ...quiet, client }), 1);
  assert.ok(client.calls.length <= 6);
});

test('the run never passes its cap', async () => {
  const dir = tmp();
  const client = fakeClient(PRACTICE, { output: 16000 });
  assert.equal(await read.main(['--stage', 'smoke', '--out', dir], { ...quiet, client }), 1);
  const { meta } = result(dir);
  assert.ok(meta.spent <= 2 && meta.spent > 1);
  assert.match(meta.partialReason, /cap/);
});

test('the command line keeps each stage under its cap', () => {
  assert.throws(() => read.parseArgs(['--stage', 'smoke', '--max-usd', '3']));
  assert.throws(() => read.parseArgs(['--stage', 'full', '--max-usd', '19']));
  assert.throws(() => read.parseArgs(['--stage', 'other']));
  assert.equal(read.parseArgs(['--stage', 'full']).maxUsd, 18);
});

test('every attribute that is a closed fact has 4 choices', () => {
  for (const a of Object.values(ATTRIBUTES)) assert.equal(a.type === 'fact' ? a.choices.length : 4, 4);
});

// ---------------------------------------------------------------- reading a stored result again

const SMOKE = path.join(__dirname, '..', 'evals', 'results', '2026-12-24-210334Z-read-smoke.json');
const sdkLoaded = () => Object.keys(require.cache).some((k) => k.includes('@anthropic-ai'));
async function reanalyzed(args = []) {
  const lines = [];
  // No client is passed, so a run that reached the API would have to load the SDK.
  const code = await read.main(['--reanalyze', SMOKE, ...args], { print: (x) => lines.push(x), printErr: (x) => lines.push(x) });
  return { code, report: lines.join('\n') };
}

test('a stored smoke result is analyzed again with the same counts, and no client is made', async () => {
  const dir = tmp();
  const { code, report } = await reanalyzed(['--out', dir]);
  assert.equal(code, 0);
  assert.equal(sdkLoaded(), false);
  const { analysis, meta, cells } = result(dir);
  const opus = analysis['claude-opus-5-6'].arms.small;
  const sonnet = analysis['claude-sonnet-5-6'].arms.small;
  assert.deepEqual([opus.exact, opus.exactOf, opus.exactWrong, opus.exactBlank], [18, 18, 0, 0]);
  assert.deepEqual([sonnet.exact, sonnet.exactOf, sonnet.exactWrong, sonnet.exactBlank], [15, 18, 3, 0]);
  // All 3 of the wrong codes are absent from the list of their text.
  assert.equal(sonnet.caught, 3);
  assert.deepEqual(sonnet.wrongChars, [1, 1, 5]);
  assert.equal(sonnet.diff.value, -3);
  assert.ok(sonnet.diff.low <= -3 && sonnet.diff.high >= -3 && sonnet.diff.high <= 0);
  assert.deepEqual(opus.diff, { value: 0, low: 0, high: 0 });
  assert.deepEqual([sonnet.byGenre.report.exact, sonnet.byGenre.log.exact, sonnet.byGenre.steps.exact], [6, 4, 5]);
  // The stored counts are kept for every model and form.
  const stored = JSON.parse(fs.readFileSync(SMOKE, 'utf8'));
  assert.deepEqual(cells, stored.cells);
  for (const m of read.MODELS) {
    for (const [arm, a] of Object.entries(stored.analysis[m].arms)) {
      for (const k of ['exact', 'exactWrong', 'exactBlank', 'facts', 'invented', 'held']) assert.equal(analysis[m].arms[arm][k], a[k], `${m} ${arm} ${k}`);
    }
  }
  assert.equal(meta.reanalyzedFrom, path.basename(SMOKE));
  assert.match(report, /\| Small image \| -3 \| -\d+ to 0 \| 3 \| 1 to 5 \| 3 of 3 \|/);
  assert.match(report, /With 3 texts it can only point at a large gap/);
  assert.match(report, /Status reports \| JSON logs \| Numbered steps/);
  assert.equal(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.md'))), 'utf8').trim(), report.slice(report.indexOf('# ')).trim());
});

test('reading a result again writes nothing without --out and gives the same report twice', async () => {
  const before = fs.readdirSync(path.dirname(SMOKE)).sort();
  const a = await reanalyzed();
  const b = await reanalyzed();
  assert.equal(a.code, 0);
  assert.equal(a.report, b.report);
  assert.match(a.report, /^# Reading text from images, smoke stage/);
  assert.deepEqual(fs.readdirSync(path.dirname(SMOKE)).sort(), before);
  assert.equal(sdkLoaded(), false);
  assert.deepEqual(read.intervalOf([0, -2, -1]), read.intervalOf([0, -2, -1]));
});

test('reading a result again refuses a file of other texts, and gives no analysis for a partial one', async () => {
  const dir = tmp();
  const stored = JSON.parse(fs.readFileSync(SMOKE, 'utf8'));
  const other = path.join(dir, 'other.json');
  fs.writeFileSync(other, JSON.stringify({ ...stored, meta: { ...stored.meta, checksums: { materials: 'x' } } }));
  assert.equal(await read.main(['--reanalyze', other], quiet), 2);
  const part = path.join(dir, 'part.json');
  fs.writeFileSync(part, JSON.stringify({ ...stored, cells: stored.cells.slice(1) }));
  const lines = [];
  assert.equal(await read.main(['--reanalyze', part], { ...quiet, print: (x) => lines.push(x) }), 1);
  assert.match(lines.join('\n'), /partial, so it gives no verdict\.\*\* 1 call\(s\) have no stored answers/);
  assert.equal(await read.main(['--reanalyze', path.join(dir, 'none.json')], quiet), 2);
  assert.throws(() => read.parseArgs(['--reanalyze', SMOKE, '--stage', 'smoke']));
  assert.throws(() => read.parseArgs(['--reanalyze']));
});

test('the characters between 2 answers are counted as the fewest changes', () => {
  assert.equal(read.charsApart('d43bd1984813', 'd43bd1904813'), 1);
  assert.equal(read.charsApart('39913', '399134'), 1);
  assert.equal(read.charsApart('abc', 'abc'), 0);
});
