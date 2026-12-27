'use strict';

// Draws real documents as dense PNG pages and reads them back. image.js beside this file draws only the
// made-up texts of evals/context/PLAN.md and throws on anything else. This file takes any text, and
// decode() proves that the pages hold all of it: decode(render(x).pages) equals prepare(x).text.
// It shares the fonts, the page limits, the PNG writer and the price formula with image.js.

const zlib = require('node:zlib');
const { loadFont, tokensOf, draw, png, SIZES, PAGE, MIN_SIDE, PATCH, MARGIN } = require('./image.js');

// The marks. The small font draws only ASCII, box lines, a few shapes and Braille, so the choice is small.
// ASCII signs such as | and > are common in tables, code and quotes, and box lines occur in directory trees.
// These 2 shapes are solid in both fonts, look like no letter or digit, and are rare in real text.
// BREAK sits in the middle of the row and CONT in its top right corner, so the 2 do not look alike.
const BREAK = '\u25c6'; // a solid diamond: a line break of the source, where lines run on
const CONT = '\u25e5'; // a solid corner at the end of a row: the next row goes on with nothing between
// flow: lines run on. lines: 1 source line per row. mixed: as flow, but every line of code and every
// table row starts a new row of the page, so its indentation is where the eye expects it.
const LAYOUTS = ['flow', 'lines', 'mixed'];
// Before the rule of CONTINUED below, a row of the lines layout held at least 100 characters, or the
// longest line. render(text, { layout: 'lines', columns: LINE_COLUMNS }) still draws those pages.
const LINE_COLUMNS = 100;
// The width of a page that gives lines of code a row each. A narrow page costs less and cuts more lines,
// and a cut line is harder to read. So the page is the cheapest one that cuts at most this share of the
// lines that are not empty. Measured on 2026-12-26, small size, in image tokens. "text" is characters / 3.4,
// "100 col" is the former rule, and the last 3 columns are for the share of 15%.
//
//   file                 lines   text  flow  100 col    5%   10%   15%   20%   30%  100%  columns  cut  saved
//   tools/lint.js          185   2664   650    1560   1560  1462  1376  1305  1209   984       88   26    48%
//   context/image.js       130   1604   390    1140   1140  1080   900   793   670   608       82   18    44%
//   corpus/count.js        251   3364   800    1919   1919  1836  1680  1596  1476  1224       82   34    50%
//   corpus/eval-relay.js   680  12782  2989    6080   6080  6080  6080  6080  5600  4160      104  121    52%
//   tools/cli.js            81   1004   252     646    646   646   576   494   440   384       88   11    43%
//   tools/eval-read.js     678  11611  2703    5757   5757  5757  5757  5440  4886  3848      104   93    50%
//   README.md (mixed)      301   9239  2142       -   2759  2520  2520  2464  2464  2440      110    -    73%
//   SPEC.md (mixed)        150   3898   900       -   1032   992   990   979   979   979       82    -    75%
//
// 15% is the smallest of these shares at which every file of code saves 40% against its text: at 10%
// image.js saves 33% and cli.js 36%. The 2 largest files have many lines of 100 to 120 characters, so
// they keep the page of the former rule until 20% or 30%.
const CONTINUED = 0.15;
// In the mixed layout, a unit that ends the row. It stands where the space after BREAK would be, and
// decode reads the end of a row as that space.
const HARD = '\n';
const ESCAPE = /\\u\{([0-9a-f]{1,6})\}/g;
const escapeOf = (ch) => `\\u{${ch.codePointAt(0).toString(16)}}`;

// What prepare() changes, in this order. Each rule swaps a character that no font here draws, or that
// has no width, for its plain form.
const RULES = [
  { re: /^\ufeff/, to: '' },
  { re: /[\u200b\u200c\u200d\u2060\ufeff]/g, to: '' },
  { re: /\r\n/g, to: '\n' },
  { re: /\r/g, to: '\n' },
  { re: /\t/g, to: '    ' },
  { re: /\u00a0/g, to: ' ' },
  { re: /[\u2018\u2019]/g, to: "'" },
  { re: /[\u201c\u201d]/g, to: '"' },
  { re: /[\u2013\u2014]/g, to: '-' },
  { re: /\u2026/g, to: '...' },
];

// The text as it will be drawn, and every change made to it: { from, to, count }.
function prepare(text) {
  const changes = [];
  let out = String(text);
  for (const { re, to } of RULES) {
    const seen = new Map();
    out = out.replace(re, (m) => {
      seen.set(m, (seen.get(m) || 0) + 1);
      return to;
    });
    for (const [from, count] of seen) changes.push({ from, to, count });
  }
  return { text: out, changes };
}

const FENCE = /^\s*(`{3,}|~{3,})/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s/;
const pipesOf = (line) => [...line.trimEnd()].flatMap((ch, i) => (ch === '|' ? [i] : [])).join();
const aligned = (rows) => rows.every((row) => pipesOf(row) === pipesOf(rows[0]));
const indentOf = (line) => line.length - line.trimStart().length;

// Which source lines of a text start a row of their own in the mixed layout, as 1 word per line: "fence"
// for the lines of a fenced code block with its fences, "table" for a markdown table of 2 or more rows
// with its | signs at the same places in every row, "indent" for a run of code indented by 4 or more
// spaces after an empty line, and "" for prose. A table whose columns do not line up in the source runs
// on as prose does: its rows are long, and a row each would add about a quarter to the cost of a README.
// When more than half of a text is indented, the indent is its margin, and no line counts as "indent".
function lineRows(prepared) {
  const lines = prepared.split('\n');
  const own = lines.map(() => '');
  for (let i = 0; i < lines.length; i++) {
    const fence = FENCE.exec(lines[i]);
    if (fence) {
      // A fence ends at a line with the same sign, at least as many of them and nothing else, or at the end.
      const close = new RegExp(`^\\s*${fence[1][0]}{${fence[1].length},}\\s*$`);
      let j = i + 1;
      while (j < lines.length && !close.test(lines[j])) j++;
      for (let k = i; k <= Math.min(j, lines.length - 1); k++) own[k] = 'fence';
      i = j;
    } else if (TABLE_ROW.test(lines[i])) {
      let j = i;
      while (j + 1 < lines.length && TABLE_ROW.test(lines[j + 1])) j++;
      if (j > i && aligned(lines.slice(i, j + 1))) for (let k = i; k <= j; k++) own[k] = 'table';
      i = j;
    } else if (indentOf(lines[i]) >= 4 && lines[i].trim() && (i === 0 || !lines[i - 1].trim()) && !LIST_ITEM.test(lines[i])) {
      let j = i;
      for (let k = i + 1; k < lines.length && (!lines[k].trim() || indentOf(lines[k]) >= 4); k++) if (lines[k].trim()) j = k;
      for (let k = i; k <= j; k++) own[k] = 'indent';
      i = j;
    }
  }
  const indented = own.filter((kind, i) => kind === 'indent' && lines[i].trim()).length;
  if (indented * 2 > lines.filter((l) => l.trim()).length) return own.map((kind) => (kind === 'indent' ? '' : kind));
  return own;
}

const DATA_LINE = /^\s*("[^"]*"\s*:.*|[{}[\]]+,?|("[^"]*"|-?\d[\d.eE+-]*|true|false|null),?)\s*$/;
const RECORD_LINE = /^\s*[{[].*[}\]],?\s*$/;
const LOG_LINE = /^\[|^\d{4}-\d{2}-\d{2}|^\d{1,2}:\d{2}(:\d{2})?\b|^[0-9a-f]{7,40}\s|^\d+\s+\d+\s+\S|^(TRACE|DEBUG|INFO|NOTICE|WARN|WARNING|ERROR|FATAL)\b|^\w{3} +\d{1,2} \d{2}:\d{2}/;
const CODE_START = /^\s*(\/\/|\/\*|\*\/|\* |#!|#include\b|(import|from|export|const|let|var|def|class|function|return|package|using|public|private|static|fn|func|if|for|while|else|elif|try|catch|switch|case)\b)/;
const CODE_END = /([{};)[\]]|=>)\s*$/;
const KEY_LINE = /^\s*(- )?[\w.-]+:(\s|$)/;
const signed = (line) => CODE_START.test(line) || CODE_END.test(line) || KEY_LINE.test(line);
const codeLike = (line) => signed(line) || (indentOf(line) >= 2 && !LIST_ITEM.test(line));

// The layout for a text, by these rules in this order. A text of 1 line is always flow.
//   1. data in braces (JSON, 1 JSON record per line, or mostly lines such as "name": value) -> flow
//   2. a log (most lines start with a date, a time, a level, a tag in brackets or a commit hash) -> flow
//   3. source code and settings files (of the lines outside fenced blocks and tables, at least half are
//      indented or carry a sign of code and at least 1 in 5 carries such a sign: a keyword or a comment
//      at the start, a bracket or a semicolon at the end, or "name:" at the start; and those lines are at
//      least half of the text) -> lines
//   4. prose with a fenced block, a table or a run of indented code -> mixed
//   5. anything else -> flow
// The flow layout keeps the spaces at the start of a line and marks every line break, so data and logs
// lose nothing in it. Only the code of rule 3 needs its indentation where the eye expects it.
function chooseLayout(prepared) {
  const all = prepared.split('\n');
  const lines = all.filter((l) => l.trim());
  if (lines.length < 2) return 'flow';
  const share = (list, test) => (list.length ? list.filter(test).length / list.length : 0);
  if (share(lines, (l) => DATA_LINE.test(l)) >= 0.8 || share(lines, (l) => RECORD_LINE.test(l)) > 0.5) return 'flow';
  try {
    if (/^\s*[{[]/.test(prepared) && JSON.parse(prepared)) return 'flow';
  } catch { /* not JSON */ }
  if (share(lines, (l) => LOG_LINE.test(l)) >= 0.6) return 'flow';
  const own = lineRows(prepared);
  const outside = all.filter((l, i) => l.trim() && own[i] !== 'fence' && own[i] !== 'table');
  if (outside.length * 2 >= lines.length && share(outside, codeLike) >= 0.5 && share(outside, signed) >= 0.2) return 'lines';
  return own.some(Boolean) ? 'mixed' : 'flow';
}

// The characters a font can draw, and the character of each glyph. Two characters with the same glyph
// cannot be told apart in the pixels, so only the first of them counts as drawable.
const tables = new Map();
function tableOf(size) {
  if (tables.has(size)) return tables.get(size);
  const byGlyph = new Map();
  const glyphs = loadFont(size);
  for (const cp of [...glyphs.keys()].sort((a, b) => a - b)) {
    const key = glyphs.get(cp).join(',');
    if (glyphs.get(cp).some((b) => b !== 0) && !byGlyph.has(key)) byGlyph.set(key, String.fromCodePoint(cp));
  }
  const table = { byGlyph, drawable: new Set(byGlyph.values()) };
  tables.set(size, table);
  return table;
}

// Counts the escapes of 1 render.
function tally() {
  const chars = new Set();
  const t = { count: 0, chars };
  t.escape = (ch) => {
    t.count++;
    chars.add(ch);
    return escapeOf(ch);
  };
  return t;
}

// The text as units: 1 unit is 1 character, or the escape of 1 character. A row is never broken inside a
// unit. Escaped are the characters that the font cannot draw, the 2 marks, and a backslash
// that starts "\u{" in the source, so every "\u{...}" in a page is an escape.
function unitsOf(prepared, size, t) {
  const { drawable } = tableOf(size);
  const chars = Array.from(prepared);
  return chars.map((ch, i) => {
    if (ch === '\n' || ch === ' ') return ch;
    if (ch === '\\') return chars[i + 1] === 'u' && chars[i + 2] === '{' ? t.escape(ch) : ch;
    return ch === BREAK || ch === CONT || !drawable.has(ch) ? t.escape(ch) : ch;
  });
}

// The right end of a row is blank paper, so a space there could not be read back. It is escaped.
function endVisibly(units, t) {
  if (units[units.length - 1] === ' ') units[units.length - 1] = t.escape(' ');
  return units;
}

// Flow: a line break becomes " BREAK ", and the text is 1 stream. In the mixed layout the break before
// and the break after a line with a word in `own` end the row: " BREAK" and then HARD.
function flowUnits(units, t, own = []) {
  let line = 0;
  return endVisibly(units, t).flatMap((u) => {
    if (u !== '\n') return [u];
    line++;
    return [' ', BREAK, own[line - 1] || own[line] ? HARD : ' '];
  });
}

// Lines: 1 list of units per source line. Empty lines at the end of the text would be blank rows that
// look like the unused rest of the page, so those line breaks are escaped at the end of the last line.
function lineUnits(units, t) {
  const lines = [[]];
  for (const u of units) {
    if (u === '\n') lines.push([]);
    else lines[lines.length - 1].push(u);
  }
  const kept = lines.length - lines.slice().reverse().findIndex((l) => l.length);
  const last = lines[kept - 1].concat(lines.slice(kept).map(() => t.escape('\n')));
  lines.splice(kept - 1, lines.length, last);
  return lines.map((l) => endVisibly(l, t));
}

// Rows for the flow and mixed layouts. A row ends at a space when it can: that 1 space is left out, and
// decode puts it back. No row ends in a space, so further spaces start the next row. A word or a run of
// spaces longer than a row is cut, with CONT at the cut. A row ends at HARD too, which decode reads as
// the space that it left out.
function wrapFlow(units, columns) {
  const rows = [];
  let i = 0;
  while (i < units.length) {
    let width = 0;
    let j = i;
    let space = -1;
    while (j < units.length && units[j] !== HARD && width + units[j].length <= columns) {
      width += units[j++].length;
      if (units[j] === ' ' && units[j - 1] !== ' ') space = j;
    }
    if (j === units.length || units[j] === HARD) space = -1;
    else if (space < 0) while (width + 1 > columns) width -= units[--j].length;
    const end = space < 0 ? j : space;
    rows.push(units.slice(i, end).join('') + (space < 0 && j < units.length && units[j] !== HARD ? CONT : ''));
    i = space < 0 && units[j] !== HARD ? j : end + 1;
  }
  return rows;
}

// Rows for the lines layout: every source line starts a row, and a long line is cut with CONT.
// Returns the rows and how many source lines were cut.
function wrapLines(lines, columns) {
  const rows = [];
  let cut = 0;
  for (const units of lines) {
    let i = 0;
    do {
      let width = 0;
      let j = i;
      while (j < units.length && width + units[j].length <= columns) width += units[j++].length;
      if (j < units.length) while (width + 1 > columns) width -= units[--j].length;
      rows.push(units.slice(i, j).join('') + (j < units.length ? CONT : ''));
      if (i === 0 && j < units.length) cut++;
      i = j;
    } while (i < units.length);
  }
  return { rows, cut };
}

const columnsOf = (size, width) => Math.floor((width - 2 * MARGIN) / SIZES[size].width);
const rowsOf = (size, height) => Math.floor((height - 2 * MARGIN) / (SIZES[size].height + SIZES[size].gap));

// Every page but the last is full, so decode knows that a blank row inside the text is an empty line.
function pagesAt(rows, size, width) {
  const row = SIZES[size].height + SIZES[size].gap;
  const perPage = rowsOf(size, PAGE.height);
  const pages = [];
  for (let i = 0; i < rows.length; i += perPage) {
    const lines = rows.slice(i, i + perPage);
    // The height is rounded up to whole patches, which costs nothing.
    const height = Math.max(MIN_SIDE, Math.min(PAGE.height, Math.ceil((lines.length * row + 2 * MARGIN) / PATCH) * PATCH));
    pages.push({ width, height, lines });
  }
  return pages;
}

// The page width that costs the fewest tokens. wrapAt(columns) gives { rows, cut }, with cut the number
// of source lines that a row could not hold. A width counts when ok(columns, cut, fewest) says so, with
// fewest the fewest lines that any width cuts. Among equals, fewer pages win, then the squarest.
function cheapest(wrapAt, size, ok) {
  const tried = [];
  for (let width = MIN_SIDE; width <= PAGE.width; width += PATCH) {
    const columns = columnsOf(size, width);
    const { rows, cut } = wrapAt(columns);
    const pages = pagesAt(rows, size, width);
    tried.push({ cut, columns, pages, key: [pages.reduce((n, p) => n + tokensOf(p), 0), pages.length, Math.abs(width - pages[0].height)] });
  }
  const fewest = Math.min(...tried.map((x) => x.cut));
  let best = null;
  for (const x of tried) {
    if (!ok(x.columns, x.cut, fewest)) continue;
    const d = best ? x.key.map((k, i) => k - best.key[i]).find((v) => v !== 0) || 0 : -1;
    if (d < 0) best = x;
  }
  return best.pages;
}

// Draws a text. Returns { pages: [{ png, width, height, tokens, rows }], prepared, layout, changes,
// escapes: { count, chars }, tokens }. A text with nothing to see in it gives no pages.
// `layout` is "auto" (chooseLayout decides), "flow", "lines" or "mixed".
// `continued` is the share of lines that a page may cut (CONTINUED above): all lines in the lines layout,
// the lines of code in the mixed layout. `columns` is for the lines layout: a number is the fewest
// characters that a row holds, with no limit on cut lines, and LINE_COLUMNS gives the pages of the
// former rule. The flow layout ignores both.
function render(text, { size = 'small', layout = 'auto', columns, continued = CONTINUED } = {}) {
  if (!Object.hasOwn(SIZES, size)) throw new Error(`size is "small" or "medium", not "${size}"`);
  if (layout !== 'auto' && !LAYOUTS.includes(layout)) throw new Error(`layout is "auto", "flow", "lines" or "mixed", not "${layout}"`);
  const { text: prepared, changes } = prepare(text);
  const chosen = layout === 'auto' ? chooseLayout(prepared) : layout;
  const t = tally();
  let pages = [];
  if (prepared.trim()) {
    const units = unitsOf(prepared, size, t);
    const widest = columnsOf(size, PAGE.width);
    if (chosen === 'lines') {
      const lines = lineUnits(units, t);
      const longest = lines.reduce((n, l) => Math.max(n, l.join('').length), 0);
      const fixed = typeof columns === 'number';
      const wide = Math.min(fixed ? columns : LINE_COLUMNS, longest, widest);
      const most = Math.floor(continued * lines.filter((l) => l.length).length);
      // The widths of the former rule stay allowed, so the new rule never costs more than it did.
      pages = cheapest((n) => wrapLines(lines, n), size, (n, cut, fewest) => n >= wide || (!fixed && cut <= Math.max(most, fewest)));
    } else {
      const own = chosen === 'mixed' ? lineRows(prepared) : [];
      const stream = flowUnits(units, t, own);
      // A line of code is cut when it does not fit in a row with the " BREAK" after it.
      const code = prepared.split('\n').filter((l, i) => l.trim() && (own[i] === 'fence' || own[i] === 'indent')).map((l) => l.length + 2).sort((a, b) => a - b);
      const cutAt = (n) => code.length - code.findLastIndex((length) => length <= n) - 1;
      const most = Math.floor(continued * code.length);
      pages = cheapest((n) => ({ rows: wrapFlow(stream, n), cut: cutAt(n) }), size, (n, cut, fewest) => cut <= Math.max(most, fewest));
    }
    pages = pages.map((p) => ({
      png: png(draw(p, size), p.width, p.height), width: p.width, height: p.height, tokens: tokensOf(p), rows: p.lines,
    }));
  }
  return {
    pages, prepared, layout: chosen, changes,
    escapes: { count: t.count, chars: [...t.chars].sort() },
    tokens: pages.reduce((n, p) => n + p.tokens, 0),
  };
}

// The pixels of a PNG that png() in image.js wrote: 8-bit gray, no filter.
function readPng(buf) {
  let width = 0;
  let height = 0;
  const data = [];
  for (let at = 8; at < buf.length;) {
    const length = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    const body = buf.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
      if (body[8] !== 8 || body[9] !== 0 || body[12] !== 0) throw new Error('decode reads 8-bit gray PNG pages only');
    } else if (type === 'IDAT') data.push(body);
    at += length + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const pixels = Buffer.alloc(width * height);
  for (let y = 0; y < height; y++) {
    if (raw[y * (width + 1)] !== 0) throw new Error('decode reads PNG rows without a filter only');
    raw.copy(pixels, y * width, y * (width + 1) + 1, (y + 1) * (width + 1));
  }
  return { width, height, pixels };
}

// The rows of 1 page, read cell by cell. A cell that matches no glyph exactly is an error.
function readRows(buf, size) {
  const { width, height, pixels } = readPng(buf);
  const s = SIZES[size];
  const { byGlyph } = tableOf(size);
  const blank = Array(s.height).fill(0).join(',');
  const rows = [];
  for (let r = 0; r < rowsOf(size, height); r++) {
    let row = '';
    for (let c = 0; c < columnsOf(size, width); c++) {
      const bits = [];
      for (let y = 0; y < s.height; y++) {
        let b = 0;
        const from = (MARGIN + r * (s.height + s.gap) + y) * width + MARGIN + c * s.width;
        for (let x = 0; x < s.width; x++) if (pixels[from + x] === 0) b |= 0x80 >> x;
        bits.push(b);
      }
      const key = bits.join(',');
      const ch = key === blank ? ' ' : byGlyph.get(key);
      if (!ch) throw new Error(`row ${r + 1}, column ${c + 1}: the pixels match no glyph of the ${size} font`);
      row += ch;
    }
    rows.push(row.trimEnd());
  }
  return rows;
}

// Reads pages back into the prepared text: the glyphs first, then the layout undone, then the escapes.
// The pages are those of render(), or their PNG buffers, in order, with the same size and layout.
// The mixed layout reads back as the flow layout does: a row that ends early ends in BREAK.
function decode(pages, { size = 'small', layout } = {}) {
  if (!Object.hasOwn(SIZES, size)) throw new Error(`size is "small" or "medium", not "${size}"`);
  if (!LAYOUTS.includes(layout)) throw new Error(`layout is "flow", "lines" or "mixed", not "${layout}"`);
  const flow = layout !== 'lines';
  let rows = pages.flatMap((p) => readRows(Buffer.isBuffer(p) ? p : p.png, size));
  if (flow) rows = rows.filter(Boolean);
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  const between = flow ? ' ' : '\n';
  let text = rows.map((row, i) => (row.endsWith(CONT) ? row.slice(0, -1) : row + (i < rows.length - 1 ? between : ''))).join('');
  // The space after a line break at the very end was blank paper.
  if (flow) text = (text.endsWith(BREAK) ? `${text} ` : text).replaceAll(` ${BREAK} `, '\n');
  return text.replace(ESCAPE, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

// What to tell a model that gets the pages, in 2 or 3 sentences.
function readingNote(layout, escapesUsed) {
  if (!LAYOUTS.includes(layout)) throw new Error(`layout is "flow", "lines" or "mixed", not "${layout}"`);
  const notes = {
    flow: [`In the images the lines of the text run on, and the solid diamond ${BREAK} marks each line break.`,
      `The solid corner ${CONT} at the end of a row means that the word goes on in the next row with nothing between.`],
    lines: ['In the images each row is 1 line of the text, and the spaces at its start are part of the line.',
      `The solid corner ${CONT} at the end of a row means that the line goes on in the next row.`],
    mixed: [`In the images the solid diamond ${BREAK} marks each line break: prose runs on, and a line of code or of a table with lined-up columns starts a new row, with the spaces at its start kept.`,
      `The solid corner ${CONT} at the end of a row means that the word goes on in the next row with nothing between.`],
  };
  const note = notes[layout].slice();
  if (escapesUsed) note.push('A sequence such as \\u{e9} stands for the 1 character with that hexadecimal code point.');
  return note.join(' ');
}

module.exports = { prepare, chooseLayout, lineRows, render, decode, readingNote, BREAK, CONT, LAYOUTS, LINE_COLUMNS, CONTINUED };
