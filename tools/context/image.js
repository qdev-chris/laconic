'use strict';

// Draws text as dense black-on-white PNG pages with a bitmap font, for evals/context/PLAN.md.
// Pure Node: a BDF font reader, a layout and a PNG writer. Lines run on, and BREAK marks each line
// break of the text, because a short line would leave most of a wide page empty.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const FONTS = path.join(__dirname, '..', '..', 'evals', 'context', 'fonts');
const SIZES = {
  small: { font: 'spleen-5x8.bdf', width: 5, height: 8, gap: 2 },
  medium: { font: 'spleen-6x12.bdf', width: 6, height: 12, gap: 2 },
};
const PAGE = { width: 1568, height: 728 };
const MIN_SIDE = 224;
const PATCH = 28; // an image costs ceil(width / 28) * ceil(height / 28) tokens
const MARGIN = 4;
const BREAK = '|';

const fonts = new Map();
function loadFont(size) {
  if (fonts.has(size)) return fonts.get(size);
  const { font, width, height } = SIZES[size];
  const glyphs = new Map();
  const text = fs.readFileSync(path.join(FONTS, font), 'utf8');
  for (const m of text.matchAll(/^ENCODING (\d+)$[\s\S]*?^BBX (\d+) (\d+) \S+ \S+$[\s\S]*?^BITMAP\n([\s\S]*?)^ENDCHAR$/gm)) {
    const rows = m[4].trim().split('\n');
    if (Number(m[2]) !== width || Number(m[3]) !== height || rows.length !== height) throw new Error(`${font}: glyph ${m[1]} is not ${width}x${height}`);
    glyphs.set(Number(m[1]), rows.map((r) => parseInt(r, 16) << (8 - 4 * r.length)));
  }
  fonts.set(size, glyphs);
  return glyphs;
}

// Wraps at spaces, so a code or a number is never split. A word longer than a line is an error.
function wrap(text, columns) {
  const words = text.replace(/\n/g, ` ${BREAK} `).split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    if (w.length > columns) throw new Error(`"${w}" is longer than a line of ${columns} characters`);
    if (!line) line = w;
    else if (line.length + 1 + w.length <= columns) line += ` ${w}`;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const tokensOf = ({ width, height }) => Math.ceil(width / PATCH) * Math.ceil(height / PATCH);

function pagesAt(text, size, width) {
  const s = SIZES[size];
  const row = s.height + s.gap;
  const lines = wrap(text, Math.floor((width - 2 * MARGIN) / s.width));
  const perPage = Math.floor((PAGE.height - 2 * MARGIN) / row);
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) {
    const part = lines.slice(i, i + perPage);
    // The height is rounded up to whole patches, which costs nothing.
    const height = Math.max(MIN_SIDE, Math.min(PAGE.height, Math.ceil((part.length * row + 2 * MARGIN) / PATCH) * PATCH));
    pages.push({ width, height, lines: part });
  }
  return pages;
}

// The page width that costs the fewest tokens. Among equals, fewer pages win, then the squarest.
function layout(text, size) {
  let best = null;
  for (let width = MIN_SIDE; width <= PAGE.width; width += PATCH) {
    const pages = pagesAt(text, size, width);
    const key = [pages.reduce((n, p) => n + tokensOf(p), 0), pages.length, Math.abs(width - pages[0].height)];
    const d = best ? key.map((k, i) => k - best.key[i]).find((x) => x !== 0) || 0 : -1;
    if (d < 0) best = { key, pages };
  }
  return best.pages;
}

function draw(page, size) {
  const glyphs = loadFont(size);
  const s = SIZES[size];
  const pixels = Buffer.alloc(page.width * page.height, 255);
  page.lines.forEach((line, r) => {
    [...line].forEach((ch, c) => {
      const g = glyphs.get(ch.codePointAt(0));
      if (!g || (ch !== ' ' && g.every((b) => b === 0))) throw new Error(`the font has no "${ch}"`);
      for (let y = 0; y < s.height; y++) {
        for (let x = 0; x < s.width; x++) {
          if (g[y] & (0x80 >> x)) pixels[(MARGIN + r * (s.height + s.gap) + y) * page.width + MARGIN + c * s.width + x] = 0;
        }
      }
    });
  });
  return pixels;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// An 8-bit grayscale PNG.
function png(pixels, width, height) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) pixels.copy(raw, y * (width + 1) + 1, y * width, (y + 1) * width);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// The pages of a text: { width, height, tokens, pixels, png }.
function render(text, size) {
  return layout(text, size).map((p) => {
    const pixels = draw(p, size);
    return { width: p.width, height: p.height, lines: p.lines, tokens: tokensOf(p), pixels, png: png(pixels, p.width, p.height) };
  });
}

module.exports = { render, layout, wrap, loadFont, tokensOf, draw, png, SIZES, PAGE, MIN_SIDE, PATCH, MARGIN, BREAK };
