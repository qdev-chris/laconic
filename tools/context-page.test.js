'use strict';

// Tests for tools/context/page.js: every page is read back from its pixels and compared with the input.
// The checksum of the pixels that image.js draws is tested in tools/eval-read.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mulberry32 } = require('./e2/stats.js');
const { tokensOf, PAGE, MIN_SIDE } = require('./context/image.js');
const page = require('./context/page.js');

const ROOT = path.join(__dirname, '..');
const SIZES = ['small', 'medium'];
const FILES = ['README.md', 'SPEC.md', 'evals/context/PLAN.md', 'tools/context/image.js', 'package.json', 'evals/results/2026-12-24-210334Z-read-smoke.md'];

// Renders, checks the pages against the limits and the price, and returns the render with the text read back.
function roundTrip(text, size, layout) {
  const r = page.render(text, { size, layout });
  for (const p of r.pages) {
    assert.ok(p.width >= MIN_SIDE && p.width <= PAGE.width, `width ${p.width}`);
    assert.ok(p.height >= MIN_SIDE && p.height <= PAGE.height, `height ${p.height}`);
    assert.deepEqual([p.png.readUInt32BE(16), p.png.readUInt32BE(20)], [p.width, p.height]);
    assert.equal(p.tokens, Math.ceil(p.width / 28) * Math.ceil(p.height / 28));
    assert.equal(p.tokens, tokensOf(p));
  }
  assert.equal(r.tokens, r.pages.reduce((n, p) => n + p.tokens, 0));
  assert.equal(r.prepared, page.prepare(text).text);
  return { ...r, back: page.decode(r.pages, { size, layout: r.layout }) };
}
function same(text, size, layout) {
  const r = roundTrip(text, size, layout);
  assert.equal(r.back, r.prepared, `${size} ${layout}: ${JSON.stringify(text.slice(0, 60))}`);
  return r;
}
const everyWay = (text) => SIZES.flatMap((size) => page.LAYOUTS.map((layout) => same(text, size, layout)));

test('prepare lists every change and alters nothing else', () => {
  const { text, changes } = page.prepare('\ufeffa\r\nb\rc\td\u00a0e\u200bf \u2018g\u2019 \u201ch\u201d i\u2013j\u2014k\u2026 \u00e9 \\u{41}  x');
  assert.equal(text, 'a\nb\nc    d ef \'g\' "h" i-j-k... \u00e9 \\u{41}  x');
  assert.deepEqual(changes, [
    { from: '\ufeff', to: '', count: 1 },
    { from: '\u200b', to: '', count: 1 },
    { from: '\r\n', to: '\n', count: 1 },
    { from: '\r', to: '\n', count: 1 },
    { from: '\t', to: '    ', count: 1 },
    { from: '\u00a0', to: ' ', count: 1 },
    { from: '\u2018', to: "'", count: 1 },
    { from: '\u2019', to: "'", count: 1 },
    { from: '\u201c', to: '"', count: 1 },
    { from: '\u201d', to: '"', count: 1 },
    { from: '\u2013', to: '-', count: 1 },
    { from: '\u2014', to: '-', count: 1 },
    { from: '\u2026', to: '...', count: 1 },
  ]);
  assert.deepEqual(page.prepare('plain  text\n'), { text: 'plain  text\n', changes: [] });
  assert.deepEqual(page.prepare('a\t\tb').changes, [{ from: '\t', to: '    ', count: 2 }]);
});

test('chooseLayout follows its rules in order', async (t) => {
  const pick = (text) => page.chooseLayout(page.prepare(text).text);
  const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
  await t.test('data in braces is flow', () => {
    assert.equal(pick('{"a":1}\n{"a":2}\n{"a":3}'), 'flow');
    assert.equal(pick('{\n"a": [1, 2]\n}'), 'flow');
    assert.equal(pick('[\n  {\n    "name": "x",\n    "list": [\n      1,\n      2\n    ]\n  }\n]'), 'flow');
    // Cut off in the middle, so it does not parse.
    assert.equal(pick(read('package-lock.json').slice(0, 2000)), 'flow');
    assert.equal(pick(read('package.json')), 'flow');
  });
  await t.test('a log is flow', () => {
    assert.equal(pick('2026-12-24 10:00:01 INFO start\n2026-12-24 10:00:02 WARN slow\n    at step 2\n2026-12-24 10:00:03 INFO done'), 'flow');
    assert.equal(pick('[info] one\n[warn] two\n[info] three'), 'flow');
    assert.equal(pick(read('evals/context/corpus/commits.txt')), 'flow');
  });
  await t.test('source code and settings files are lines', () => {
    assert.equal(pick('def f(x):\n    return x\n\nprint(f(1))'), 'lines');
    assert.equal(pick('name: ci\non:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest'), 'lines');
    for (const file of ['tools/lint.js', 'tools/context/image.js', 'evals/context/corpus/count.js', 'site/style.css']) assert.equal(pick(read(file)), 'lines', file);
    // A fence inside a string does not make code into prose.
    assert.equal(pick('const a = `\n```\nx\n```\n`;\nfunction f() {\n  return a;\n}\nmodule.exports = f;'), 'lines');
  });
  await t.test('prose with code or a table with lined-up columns is mixed', () => {
    assert.equal(pick('Text\n```\ncode\n```\nmore'), 'mixed');
    assert.equal(pick('Intro.\n\n| a   | b   |\n| --- | --- |\n| 1   | 2   |\n\nEnd.'), 'mixed');
    assert.equal(pick('| a   | b   |\n| --- | --- |\n| 1   | 2   |'), 'mixed');
    assert.equal(pick('Run this:\n\n    npm test\n    npm run lint\n\nThen read the output. It is short.'), 'mixed');
    for (const file of ['README.md', 'SPEC.md', 'evals/README.md']) assert.equal(pick(read(file)), 'mixed', file);
  });
  await t.test('anything else is flow', () => {
    assert.equal(pick('One line of prose.\nAnother line.\n\nA third.'), 'flow');
    assert.equal(pick('a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n  k'), 'flow');
    assert.equal(pick(''), 'flow');
    // 1 line has no columns to keep.
    assert.equal(pick('a | b, see {this}'), 'flow');
    assert.equal(pick('const f = (x) => x;'), 'flow');
    // The columns of this table do not line up, so a row each would show nothing more.
    assert.equal(pick('Intro.\n\n| a | b |\n| --- | --- |\n| a long cell | 2 |\n\nEnd.'), 'flow');
    assert.equal(pick('| a | b |\n| --- | --- |\n| 1 | 2 |'), 'flow');
    // A list with nested items, and a text with a margin all the way down.
    assert.equal(pick('- one\n  - two\n    - three\n- four\n\nEnd of the list.'), 'flow');
    assert.equal(pick('    A notice.\n\n    It has a margin of 4 spaces\n    on every line.\n\n    The end.'), 'flow');
    assert.equal(pick(read('CHANGELOG.md')), 'flow');
  });
});

test('lineRows names the lines that start a row of their own', () => {
  const text = 'Prose.\n\n```js\nlet a;\n\n```\n\n| a  | b |\n| -- | - |\n\n    x = 1\n\n    y = 2\nMore prose.\n| a | b |\n| long | b |\n~~~\nopen to the end';
  assert.deepEqual(page.lineRows(text), ['', '', 'fence', 'fence', 'fence', 'fence', '', 'table', 'table', '', 'indent', 'indent', 'indent', '', '', '', 'fence', 'fence']);
});

for (const file of FILES) {
  test(`${file} is read back whole, in both sizes and every layout`, () => {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const r of everyWay(text)) assert.ok(r.pages.length >= 1);
    const auto = page.render(text);
    assert.equal(auto.layout, page.chooseLayout(auto.prepared));
  });
}

test('the lines layout keeps indentation and columns', () => {
  const python = 'def total(items):\n    n = 0\n    for item in items:\n        if item.ok:\n            n += item.price  *  2\n    return n\n';
  const table = '| Form         | Tokens | Right    |\n| ------------ | -----: | -------- |\n| Text         |  11439 | 18 of 18 |\n| Small image  |   2130 | 15 of 18 |';
  for (const size of SIZES) {
    const p = same(python, size, 'lines');
    assert.deepEqual(p.pages[0].rows, ['def total(items):', '    n = 0', '    for item in items:', '        if item.ok:', '            n += item.price  *  2', '    return n\\u{a}']);
    const t = same(table, size, 'lines');
    assert.deepEqual(t.pages[0].rows, table.split('\n'));
    assert.equal(t.escapes.count, 0);
    assert.equal(page.render(python, { size }).layout, 'lines');
    assert.equal(page.render(table, { size }).layout, 'mixed');
  }
});

test('the flow layout runs lines on and keeps blank lines and repeated spaces', () => {
  const r = same('First line.\nSecond   line.\n\nAfter a blank line.', 'small', 'flow');
  assert.equal(r.pages.length, 1);
  assert.deepEqual(r.pages[0].rows, [`First line. ${page.BREAK} Second   line. ${page.BREAK}  ${page.BREAK} After a`, 'blank line.']);
  everyWay('  two spaces lead, two trail  ');
  everyWay('\n\nstarts and ends with blank lines\n\n\n');
  everyWay(`a${' '.repeat(120)}b\n${' '.repeat(50)}\nc`);
});

test('the mixed layout runs prose on and gives code and lined-up tables a row per line', () => {
  const lines = [
    '# Title', '', 'Some prose that runs on', 'over 2 lines.', '',
    '```python', 'def total(items):', '    n = 0', '', '    return n  ', '```', '',
    '| Form  | Tokens |', '| ----- | -----: |', '| Text  |  11439 |', '',
    `Marks: ${page.BREAK} and ${page.CONT} and \\u{41}.`, '',
    '    indented code', '    more', '',
    '| ragged | b |', '| a much longer cell | d |', '',
  ];
  const text = lines.join('\n');
  const B = page.BREAK;
  const r = same(text, 'small', 'auto');
  assert.equal(r.layout, 'mixed');
  assert.deepEqual(r.pages[0].rows, [
    `# Title ${B}  ${B} Some prose that runs on ${B} over`,
    `2 lines. ${B}  ${B}`,
    `\`\`\`python ${B}`,
    `def total(items): ${B}`,
    `    n = 0 ${B}`,
    ` ${B}`,
    `    return n   ${B}`,
    `\`\`\` ${B}`,
    ` ${B}`,
    `| Form  | Tokens | ${B}`,
    `| ----- | -----: | ${B}`,
    `| Text  |  11439 | ${B}`,
    ` ${B} Marks: \\u{25c6} and \\u{25e5} and`,
    `\\u{5c}u{41}. ${B}  ${B}`,
    `    indented code ${B}`,
    `    more ${B}`,
    ` ${B} | ragged | b | ${B} | a much longer cell |`,
    `d | ${B} `,
  ]);
  assert.deepEqual(r.escapes, { count: 3, chars: ['\\', page.BREAK, page.CONT] });
  for (const size of SIZES) {
    for (const layout of ['auto', ...page.LAYOUTS]) same(text, size, layout);
    // The pages of the mixed layout read back as flow pages do.
    const m = page.render(text, { size, layout: 'mixed' });
    assert.equal(page.decode(m.pages, { size, layout: 'flow' }), m.prepared);
  }
  // Without code or a lined-up table, the mixed layout draws the pages of the flow layout.
  const prose = 'One line.\nAnother line.\n\n| a | b |\n| long cell | c |\n';
  assert.deepEqual(page.render(prose, { layout: 'mixed' }).pages.map((p) => p.rows), page.render(prose, { layout: 'flow' }).pages.map((p) => p.rows));
  // Odd places for a block: the start, the end, an open fence, 2 blocks with nothing between.
  for (const odd of ['```\na\n```', '\n```\na\n```\n\n\n', '```\n  a  \n', 'x\n~~~\n```\n~~~\n```\n  b\n```\ny', '    a\n\n    b\n\ntext  \n\n    c\n', '|a|\n|b|', '```\n```\n```', `\`\`\`\n${'long '.repeat(80)}\n${'x'.repeat(400)}\n\`\`\`\nend`]) everyWay(odd);
});

test('the real markdown files cost little more in the mixed layout than in the flow layout', () => {
  for (const [file, most] of [['README.md', 1.25], ['SPEC.md', 1.25], ['evals/context/PLAN.md', 1.25]]) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const mixed = same(text, 'small', 'mixed');
    const flow = page.render(text, { layout: 'flow' });
    const lines = page.render(text, { layout: 'lines' });
    assert.ok(mixed.tokens >= flow.tokens && mixed.tokens <= flow.tokens * most, `${file}: ${mixed.tokens} mixed, ${flow.tokens} flow`);
    assert.ok(mixed.tokens < lines.tokens, `${file}: ${mixed.tokens} mixed, ${lines.tokens} lines`);
    // Every line of a fenced block starts a row.
    const starts = new Set(mixed.pages.flatMap((p) => p.rows).map((row) => row.replace(/ \S$/, '')));
    const own = page.lineRows(mixed.prepared);
    const fenced = mixed.prepared.split('\n').filter((l, i) => own[i] === 'fence' && l.length > 0 && l.length < 40 && /^[\x20-\x7e]*$/.test(l) && !l.includes('\\u{'));
    for (const l of fenced) assert.ok(starts.has(l), `${file}: ${JSON.stringify(l)}`);
  }
});

test('a long line of the lines layout goes on with the mark', () => {
  const line = Array.from({ length: 70 }, (_, i) => `w${i}`).join(' ');
  const r = same(`${line}\n  short`, 'small', 'lines');
  assert.ok(r.pages[0].rows[0].endsWith(page.CONT));
  // A page of 532 px holds 104 characters of the small font in a row, the first width with 100 or more.
  assert.deepEqual([r.pages[0].width, r.pages[0].rows[0].length], [532, 104]);
  assert.equal(r.pages[0].rows.at(-1), '  short');
  const narrow = page.render(`${line}\n  short`, { layout: 'lines', columns: 0 });
  assert.equal(narrow.pages[0].width, MIN_SIDE);
  assert.equal(page.decode(narrow.pages, { layout: 'lines' }), narrow.prepared);
  assert.ok(narrow.tokens <= r.tokens);
});

test('the page of the lines layout is the cheapest that cuts at most 15% of the lines', () => {
  const cutLines = (r) => {
    const columns = Math.floor((r.pages[0].width - 8) / 5);
    return r.prepared.split('\n').filter((l) => l.length > columns).length;
  };
  for (const file of ['tools/lint.js', 'tools/context/image.js', 'evals/context/corpus/count.js']) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const r = same(text, 'small', 'auto');
    assert.equal(r.layout, 'lines');
    const full = r.prepared.split('\n').filter(Boolean).length;
    assert.ok(cutLines(r) <= page.CONTINUED * full, `${file}: ${cutLines(r)} of ${full} lines cut`);
    // The rule before this one: at least 100 characters in a row.
    const former = page.render(text, { layout: 'lines', columns: page.LINE_COLUMNS });
    assert.ok(former.pages[0].width >= 508 && r.pages[0].width < former.pages[0].width);
    assert.ok(r.tokens < former.tokens * 0.9, `${file}: ${r.tokens} against ${former.tokens}`);
    // A stricter share gives a page at least as wide, a looser one a page at most as wide.
    const none = page.render(text, { layout: 'lines', continued: 0 });
    const all = page.render(text, { layout: 'lines', continued: 1 });
    assert.ok(all.tokens <= r.tokens && r.tokens <= none.tokens && none.tokens <= former.tokens);
    assert.equal(all.pages[0].width, MIN_SIDE);
    assert.equal(page.decode(all.pages, { layout: 'lines' }), all.prepared);
  }
  // Short lines: nothing is cut, and the page is as narrow as it goes.
  const short = same('if (a) {\n  b();\n}\n'.repeat(30), 'small', 'lines');
  assert.deepEqual([short.pages[0].width, cutLines(short)], [MIN_SIDE, 0]);
});

test('each former crash has a defined result', async (t) => {
  await t.test('tab', () => {
    for (const r of everyWay('a\tb\n\tc')) assert.equal(r.prepared, 'a    b\n    c');
  });
  await t.test('CRLF', () => {
    for (const r of everyWay('a\r\nb\r\n')) assert.equal(r.prepared, 'a\nb\n');
  });
  await t.test('curly quote', () => {
    for (const r of everyWay('\u201cit\u2019s\u201d')) assert.deepEqual([r.prepared, r.escapes.count], ['"it\'s"', 0]);
  });
  await t.test('em dash', () => {
    for (const r of everyWay('a \u2014 b')) assert.deepEqual([r.prepared, r.escapes.count], ['a - b', 0]);
  });
  await t.test('400-character word', () => {
    const word = Array.from({ length: 400 }, (_, i) => 'abcdefghij'[i % 10]).join('');
    for (const r of everyWay(`see ${word} end`)) assert.ok(r.pages[0].rows.some((row) => row.endsWith(page.CONT)));
  });
  await t.test('300-character URL', () => {
    const url = `https://example.com/${'path/segment-01/'.repeat(17)}?q=1`.padEnd(300, 'x');
    assert.equal(url.length, 300);
    everyWay(`Open ${url} now.`);
    everyWay(url);
  });
  await t.test('empty and whitespace-only text', () => {
    for (const text of ['', ' ', '\n\n', ' \t\r\n ']) {
      for (const size of SIZES) {
        for (const layout of ['auto', ...page.LAYOUTS]) {
          const r = page.render(text, { size, layout });
          assert.deepEqual([r.pages, r.tokens, r.escapes], [[], 0, { count: 0, chars: [] }]);
          assert.equal(r.prepared, page.prepare(text).text);
        }
      }
    }
    assert.equal(page.decode([], { size: 'small', layout: 'flow' }), '');
  });
  await t.test('emoji', () => {
    for (const r of everyWay('ship it \u{1f680} now \u{1f44d}')) {
      assert.deepEqual(r.escapes, { count: 2, chars: ['\u{1f44d}', '\u{1f680}'] });
      assert.ok(r.pages[0].rows.join('').includes('\\u{1f680}'));
    }
  });
  await t.test('accented letters', () => {
    const text = 'Coup\u00e9 na\u00efve 3\u00d74';
    assert.deepEqual(same(text, 'small', 'flow').escapes, { count: 3, chars: ['\u00d7', '\u00e9', '\u00ef'] });
    assert.deepEqual(same(text, 'small', 'flow').pages[0].rows, ['Coup\\u{e9} na\\u{ef}ve 3\\u{d7}4']);
    // The medium font draws them.
    assert.deepEqual(same(text, 'medium', 'flow').escapes, { count: 0, chars: [] });
    assert.deepEqual(same(text, 'medium', 'flow').pages[0].rows, [text]);
    everyWay(text);
  });
  await t.test('the marks and the escape syntax in the source', () => {
    const text = `a ${page.BREAK} b${page.CONT}\n${page.CONT}${page.BREAK} | \\u{e9} \\u{5c}u{41} \\\\u{a} \\u \\n \\ u{1}\\`;
    for (const r of everyWay(text)) {
      assert.deepEqual(r.escapes.chars.filter((c) => c !== '\n'), ['\\', page.BREAK, page.CONT]);
      assert.equal(r.escapes.count, 7);
    }
    // Characters with the same glyph as another one are escaped too: U+2666 looks like the break mark.
    everyWay('\u2666 \u2502 \u0410\u0411 \u00c5\u00c2');
  });
});

test('wrong options are refused', () => {
  assert.throws(() => page.render('a', { size: 'large' }), /size/);
  // A name that every object has is no size.
  for (const size of ['constructor', 'toString', '__proto__']) {
    assert.throws(() => page.render('a', { size }), /size is "small" or "medium"/, size);
    assert.throws(() => page.decode([], { size, layout: 'flow' }), /size is "small" or "medium"/, size);
  }
  assert.throws(() => page.render('a', { layout: 'grid' }), /layout/);
  assert.throws(() => page.decode([], { size: 'small' }), /layout/);
  assert.throws(() => page.readingNote('auto', false), /layout/);
});

test('a page that was changed does not decode', () => {
  const r = page.render('some text', { layout: 'flow' });
  assert.throws(() => page.decode([Buffer.from('not a png at all, just bytes')], { layout: 'flow' }));
  const other = page.render('some text', { size: 'medium', layout: 'flow' });
  assert.throws(() => page.decode(other.pages, { size: 'small', layout: 'flow' }), /match no glyph/);
  assert.equal(page.decode(r.pages.map((p) => p.png), { layout: 'flow' }), 'some text');
});

test('the cheapest width is chosen, within the limits', () => {
  const text = fs.readFileSync(path.join(ROOT, 'SPEC.md'), 'utf8');
  const r = roundTrip(text, 'small', 'flow');
  // One page as wide as it goes is never cheaper.
  const cells = r.pages.reduce((n, p) => n + p.rows.join('').length, 0);
  assert.ok(r.tokens <= Math.ceil((cells * 5 * 10) / (28 * 28)) * 1.25, `${r.tokens} tokens for ${cells} characters`);
  const long = roundTrip(text.repeat(8), 'medium', 'flow');
  assert.ok(long.pages.length > 2);
  for (const p of long.pages.slice(0, -1)) assert.equal(p.height, PAGE.height);
  assert.equal(long.back, long.prepared);
});

test('readingNote explains the marks in 1 to 3 sentences', () => {
  for (const layout of page.LAYOUTS) {
    for (const used of [false, true]) {
      const note = page.readingNote(layout, used);
      const sentences = note.split(/(?<=\.) /);
      assert.equal(sentences.length, used ? 3 : 2);
      assert.ok(note.includes(page.CONT));
      assert.equal(note.includes(page.BREAK), layout !== 'lines');
      assert.ok(sentences.every((x) => x.length <= 200), note);
      assert.equal(note.includes('\\u{e9}'), used);
      assert.ok(!note.includes('\u2014'));
    }
  }
});

test('300 random short texts are read back', () => {
  const rand = mulberry32(20261226);
  const pick = (s) => s[Math.floor(rand() * s.length)];
  const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
  const kinds = [ascii, ascii, ascii, 'abcdefghij', '    \n\n', '\\u{}0a9', `${page.BREAK}${page.CONT}|`, '\u00e9\u00d7\u00fc\u0416\u4e2d\u{1f600}\u2502\u2666\u00a7\u007f\u0001', ['```\n', '~~~\n', '| a |\n', '    x\n', '\n\n']];
  for (let i = 0; i < 300; i++) {
    const length = 1 + Math.floor(rand() * 300);
    let text = '';
    while (text.length < length) {
      const kind = pick(kinds);
      text += pick(typeof kind === 'string' ? Array.from(kind) : kind);
    }
    if (!text.trim()) text += 'x';
    same(text, SIZES[i % 2], page.LAYOUTS[(i >> 1) % 3]);
  }
});
