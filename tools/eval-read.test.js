'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const read = require('./eval-read.js');
const image = require('./context/image.js');
const { ATTRIBUTES } = require('./context/texts.js');

const FULL = read.loadTexts('full');
const PRACTICE = read.loadTexts('practice');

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
  for (const t of FULL) {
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
  for (const t of [...FULL, ...PRACTICE]) {
    assert.ok(t.text.length <= t.chars && t.text.length > 0.9 * t.chars, t.id);
    const n = (k) => t.questions.filter((q) => q.kind === k).length;
    assert.deepEqual(['code', 'number', 'fact', 'never'].map(n), [3, 3, 3, 3]);
    assert.equal(new Set(t.questions.map((q) => q.ask)).size, 12);
    for (const q of t.questions) {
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
  const values = new Set(FULL.flatMap((t) => t.list));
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

test('a request holds only the material of its arm, and never the answer key', () => {
  const t = FULL[0];
  for (const arm of Object.keys(read.ARMS)) {
    const parts = read.requestOf('claude-opus-5-6', t, arm).messages[0].content;
    const words = parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
    assert.equal(words.includes(t.text), arm === 'text');
    assert.equal(words.includes('<list>'), arm.includes('list'));
    assert.equal(parts.filter((p) => p.type === 'image').length, read.ARMS[arm].size ? t.pages[read.ARMS[arm].size].length : 0);
    for (const p of parts) if (p.type === 'image') assert.equal(p.transformations.oversized_image, 'error');
    if (arm.endsWith('m') || arm === 'small') for (const v of t.list) assert.ok(!words.includes(v));
    assert.match(parts.at(-1).text, /^Questions:/);
  }
});

// A stand-in for the API that reads the answer key. wrong(params) says how many codes it misreads.
function fakeClient(texts, { wrong = () => 0, output = 100, reply } = {}) {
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
        const answers = t.questions.map((q) => ({ id: q.id, answer: q.kind === 'code' && miss-- > 0 ? '000000000000' : q.answer }));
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
  assert.equal(client.calls.length, 0);
});

test('a full run gives each image setting its verdict and names the cheapest usable one', async () => {
  const dir = tmp();
  const hasList = (p) => p.messages[0].content.some((c) => c.text && c.text.startsWith('<list>'));
  const hasImage = (p) => p.messages[0].content.some((c) => c.type === 'image');
  const client = fakeClient(FULL, { wrong: (p) => (hasImage(p) && !hasList(p) ? 1 : 0) });
  const out = path.join(dir, 'out');
  assert.equal(await read.main(['--stage', 'full', '--out', out], { ...quiet, client, files: reviewed(dir) }), 0);
  assert.equal(client.calls.length, 648);
  const r = result(out);
  for (const m of read.MODELS) {
    const { arms, usable } = r.analysis[m];
    assert.equal(arms.text.exact, 216);
    assert.equal(arms.small.exact, 180);
    assert.equal(arms.small.verdict, 'NOT USABLE');
    assert.equal(arms.small_list.verdict, 'USABLE');
    assert.equal(usable, 'small_list');
    // The fake counts 100 tokens an image, and text at 3 characters a token.
    assert.equal(arms.small.held, 100 * FULL.reduce((n, t) => n + t.pages.small.length, 0));
  }
});

test('unclear settings are reported as unclear, and not as a stop', async () => {
  const dir = tmp();
  const some = new Set(FULL.slice(0, 6).map((t) => t.questions[0].ask));
  const client = fakeClient(FULL, { wrong: (p) => (p.messages[0].content[0].type === 'image' && [...some].some((a) => p.messages[0].content.at(-1).text.includes(`1. ${a}`)) ? 1 : 0) });
  const lines = [];
  assert.equal(await read.main(['--stage', 'full', '--out', path.join(dir, 'out')], { ...quiet, print: (x) => lines.push(x), client, files: reviewed(dir) }), 0);
  const { arms, usable } = result(path.join(dir, 'out')).analysis['claude-opus-5-6'];
  assert.deepEqual([arms.small.exact, arms.small.verdict, usable], [210, 'UNCLEAR', null]);
  assert.match(lines.join('\n'), /No image setting is usable yet\. Unclear: small image, /);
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
