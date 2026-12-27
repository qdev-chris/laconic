#!/usr/bin/env node
'use strict';

// The list of exact strings of a text: the codes, numbers, names and addresses that a reader must
// copy character for character. Stage 1 of evals/context/PLAN.md sends such a list beside the images
// of a text, and there the generator knows what it planted. This file finds the strings in any text
// with rules alone. It calls no model and no network.
//
//   node tools/context/exact.js <file>      print the list of a file, in the form the reading test uses
//
// Each string has a tier, which says how much it needs the list:
//   1  no redundancy, so 1 wrong character cannot be noticed: hex of 7 or more characters, UUIDs,
//      base64-like strings, hashes, numbers of 4 or more digits, long digit groups, keys and tokens
//   2  versions, dates and times, IP addresses, email addresses, URLs
//   3  file paths, identifiers with digits, underscores or inner capitals, back-quoted literals
// budgetList() fills a list of a given size from tier 1 down.
//
// A string that holds a list tag (<list> or </list>, as a back-quoted literal of a document about
// this format would) never goes into the list block: there it would close the block early, and the
// strings after it would stand in the message as bare text. It stays among the strings found, so an
// answer can still be checked against it, and it counts as cut.
//
// Limits: the rules are patterns, so they miss exact strings that look like plain words (a name such
// as Harbor, a bare domain without a scheme, a number of 3 digits or fewer) and they keep some words
// that only look exact (a brand name with an inner capital).

const fs = require('node:fs');
const { ASSUMED, textTokens } = require('../../evals/context/cost.js');

const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const EXTENSIONS = 'js|cjs|mjs|ts|tsx|jsx|json|md|txt|py|rb|go|rs|c|h|cpp|java|sh|yml|yaml|toml|ini|cfg|conf|env|lock|log|csv|tsv|xml|html|css|svg|png|jpg|jpeg|gif|pdf|sql|zip|gz|tar';
const W = '[\\p{L}\\p{N}_]';

// 1 pattern per kind of string, tried in this order at each place in the text. The order matters: a
// URL holds a path, a date holds numbers, and the first pattern that matches takes the whole string.
const KINDS = [
  ['quoted', '(?<!`)`([^`\\n]{1,80})`(?!`)'],
  // A bracket ends a URL unless it closes one opened inside it, so the 2 addresses of [![a](b)](c) stay apart.
  ['url', '\\b[a-z][a-z0-9+.-]*://[^\\s<>"\'`()\\[\\]]+(?:\\([^\\s<>"\'`()]*\\)[^\\s<>"\'`()\\[\\]]*)*'],
  ['email', `[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+`],
  ['uuid', '\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\b'],
  ['date', [
    '\\b\\d{4}-\\d{2}-\\d{2}(?:[T ]\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?(?:Z|[+-]\\d{2}:?\\d{2})?)?(?![\\w-])',
    '\\b\\d{1,2}/\\d{1,2}/\\d{2,4}\\b',
    `\\b\\d{1,2} ${MONTH} \\d{4}\\b`,
    `\\b${MONTH} \\d{1,2}, \\d{4}\\b`,
    '\\b\\d{1,2}:\\d{2}(?::\\d{2}(?:\\.\\d+)?)?(?: ?[AaPp][Mm]\\b)?(?![\\w:])',
  ].join('|')],
  // Letters, digits and the signs of base64, with no full stop, so a file name ends the match. The run
  // is taken whole or not at all: it never stops before a hyphen in the middle of a file name.
  ['base64', '(?<![\\w+/=-])[A-Za-z0-9+/_-]{20,}={0,2}(?![\\w+/=-]|\\.\\w)'],
  ['path', `(?<![\\w/.~-])(?:[A-Za-z]:\\\\[\\w.\\\\-]+|(?:~|\\.{1,2})?/?[\\w.-]+(?:/[\\w.-]+)+/?|[\\w-]+(?:\\.[\\w-]+)*\\.(?:${EXTENSIONS})\\b)`],
  // Any other run of word characters, joined by a hyphen, a full stop or a thousands comma.
  ['word', `${W}+(?:(?:[-.](?=${W})|,(?=\\d{3}(?!\\d)))${W}+)*%?`],
];
const patternOf = (kind) => KINDS.find(([k]) => k === kind)[1];
const PATH = new RegExp(`^(?:${patternOf('path')})$`);
const WORDS = new RegExp(patternOf('word'), 'gu');
const SCAN = new RegExp(KINDS.map(([k, p]) => `(?<${k}>${p})`).join('|'), 'gu');

const digitsIn = (s) => (s.match(/\d/g) || []).length;
// A full stop, comma or bracket after a URL or a path belongs to the sentence.
const trimEnd = (s) => s.replace(/[.,;:!?)\]}'"]+$/, '');

// A string of base64 has a sign of its own, or all 3 of capitals, small letters and digits.
const isBase64 = (s) => /[+=]/.test(s) || (/[A-Z]/.test(s) && /[a-z]/.test(s) && /\d/.test(s));

// and/or is a pair of words. A path starts at a root, has 3 or more parts, ends in a file name, or
// holds a digit or an underscore.
function isPath(s) {
  if (/^(?:[A-Za-z]:\\|~?\/|\.{1,2}\/)/.test(s)) return /[\w]/.test(s);
  if (!s.includes('/')) return true; // a bare file name, which the pattern only takes with a known ending
  return s.split('/').length > 2 || /\.[A-Za-z][A-Za-z0-9]{0,4}$/.test(s) || /[\d_]/.test(s);
}

// The exact string in a run of word characters, or null for an ordinary word.
function exactWord(s) {
  if (/^\d/.test(s)) {
    if (/^\d+(?:\.\d+){2,}(?:-[\w.]+)?$/.test(s)) return s; // a version such as 0.1.0 or 1.23.0-beta.1
    // 24-hour and 1200-row: the words after the number are prose.
    const core = s.replace(/(?:-\p{L}+)+$/u, '');
    if (/^\d[\d,]*(?:\.\d+)?[A-Za-z]*%?$/.test(core)) return digitsIn(core) >= 4 ? core : null;
    // A digit, then letters, then more: a code such as 4f2a91c. A range such as 5-6 is not one.
    return /\p{L}/u.test(core) || digitsIn(s) >= 4 ? s : null;
  }
  if (/^v\d+(?:\.\d+)*(?:-[\w.]+)?$/i.test(s)) return s;
  // 8 or more letters of a to f in 1 case. English has words of 7 such letters (defaced) and none longer in common use.
  if (/^(?:[a-f]{8,}|[A-F]{8,})$/.test(s)) return s;
  return /[\d_]/.test(s) && /\p{L}/u.test(s) || /\p{Ll}\p{Lu}/u.test(s) ? s : null;
}

// The tier of each kind that has 1 tier. A word and a back-quoted literal get theirs from their content.
const KIND_TIER = { url: 2, email: 2, uuid: 1, date: 2, base64: 1, path: 3 };
const TIERS = [1, 2, 3];

// 3 or more digits among letters, where letters and digits change places 3 times or more, as in
// a8f3k2m9, or 1 unbroken run of 16 or more letters and digits: a key or a token, and no name that a
// person chose.
function keyLike(s) {
  const plain = s.replace(/[^\p{L}\p{N}]/gu, '');
  if (plain.length < 8 || !/\d/.test(plain) || !/\p{L}/u.test(plain)) return false;
  const switches = (plain.match(/\d(?=\p{L})|\p{L}(?=\d)/gu) || []).length;
  return (switches >= 3 && digitsIn(plain) >= 3) || (plain.length >= 16 && plain === s);
}

// A part between slashes of 4 or more small letters, in a run without the = that ends base64. Base64
// has no such part but by rare chance.
const hasFolder = (s) => !s.includes('=') && s.includes('/') && s.split('/').some((part) => /^[a-z]{4,}$/.test(part));

// The tier of a string that exactWord() kept.
function wordTier(s) {
  // A version or an IP address: 0.1.0, v2, 1.23.0-beta.1, 192.168.1.20.
  if (/^v?\d+(?:\.\d+){2,}(?:-[\w.]+)?$/i.test(s) || /^v\d+(?:\.\d+)*(?:-[\w.]+)?$/i.test(s)) return 2;
  // A number of 4 or more digits, with its commas, decimals and unit, or a run of 4 digits in a longer string.
  if (/^\d[\d,]*(?:\.\d+)?[A-Za-z]*%?$/.test(s) ? digitsIn(s) >= 4 : /\d{4}/.test(s)) return 1;
  if (/^[0-9a-f]{7,}$/i.test(s) && (/\d/.test(s) || s.length >= 8)) return 1; // hex
  return keyLike(s) ? 1 : 3;
}

// The tier of 1 match. A back-quoted literal is tier 3 unless it holds a string of a higher tier, so
// that `git checkout 4f2a91c` counts as the commit id it carries.
function tierOf(groups, item) {
  if (groups.quoted !== undefined) return Math.min(3, ...scan(item).map(([, tier]) => tier));
  if (groups.word !== undefined) return wordTier(item);
  // A long run that is a path after all is a path: evals/context/fonts/ has no mix of base64, and
  // evals/results/2026-12-24-210334Z-read-smoke has the mix and also a folder name in plain letters.
  if (groups.base64 !== undefined) return isBase64(item) && !hasFolder(item) ? KIND_TIER.base64 : KIND_TIER.path;
  return KIND_TIER[Object.keys(KIND_TIER).find((k) => groups[k] !== undefined)];
}

// Every exact string of a text with its tier, in order, repeats included.
function scan(source) {
  const out = [];
  const re = new RegExp(SCAN.source, SCAN.flags);
  for (let m = re.exec(source); m; m = re.exec(source)) {
    const item = itemOf(m.groups);
    if (item === undefined) for (const w of wordsOf(m[0])) out.push([w, wordTier(w)]);
    else if (item) out.push([item, tierOf(m.groups, item)]);
  }
  return out;
}

// The item of 1 match: a string, null for an ordinary word, or undefined when a long run or a pair
// of words failed its test and has to be read again as plain words.
function itemOf(groups) {
  if (groups.quoted !== undefined) return groups.quoted.slice(1, -1).trim() || null;
  if (groups.url !== undefined) return groups.url.replace(/[.,;:!?]+$/, ''); // its brackets are in pairs
  if (groups.email !== undefined) return trimEnd(groups.email);
  if (groups.uuid !== undefined) return groups.uuid;
  if (groups.date !== undefined) return groups.date;
  if (groups.word !== undefined) return exactWord(groups.word);
  const run = groups.base64 !== undefined ? groups.base64 : trimEnd(groups.path);
  if (groups.base64 !== undefined && isBase64(run)) return run;
  // A long path in small letters has the signs of base64 and none of its mix.
  return PATH.test(run) && isPath(run) ? run : undefined;
}

// The size of the list as input tokens. This is an estimate: cost.js assumes 7 tokens for 1 code or
// number of the made-up texts, and a longer string counts by its length at the rate cost.js assumes
// for text with codes. No tokenizer runs here.
const tokensOfItem = (s) => Math.max(ASSUMED.stringTokens, textTokens(s.length + 1));
const tokensOf = (items) => items.reduce((n, s) => n + tokensOfItem(s), 0);

// An item of a list is a string, or an object with the string in text.
const textOf = (item) => (typeof item === 'string' ? item : item.text);

// The exact strings of a text, each once, in order of first appearance. At most max are kept, and
// cut counts the ones dropped. tiers holds the tier of each item, in the same order. A string that
// occurs in 2 tiers, once as a number and once between back quotes, keeps the higher one.
function extractExact(text, { max = 400 } = {}) {
  const seen = new Map();
  for (const [s, tier] of scan(String(text))) seen.set(s, Math.min(tier, seen.get(s) || 3));
  const all = [...seen.keys()];
  const items = all.slice(0, Math.max(0, max));
  return { items, tiers: items.map((s) => seen.get(s)), cut: all.length - items.length, tokens: tokensOf(items) };
}

const wordsOf = (s) => (s.match(WORDS) || []).map(exactWord).filter(Boolean);

// The tier of a string on its own: the tier it gets as a text of 1 string, or tier 3 for a string
// that the rules would not have found.
function tierOfString(s) {
  const found = scan(String(s));
  const whole = found.find(([item]) => item === s);
  return whole ? whole[1] : Math.min(3, ...found.map(([, tier]) => tier));
}

// How many strings each tier holds: { 1: n, 2: n, 3: n }.
const countTiers = (tiers) => Object.fromEntries(TIERS.map((t) => [t, tiers.filter((x) => x === t).length]));

// The list budget of a document whose pages cost imageTokens: a fifth of them, and 40 tokens at least.
// The tool and the reading test both use this rule.
const LIST_SHARE = 0.2;
const LIST_FLOOR = 40;
const defaultListBudget = (imageTokens) => Math.max(LIST_FLOOR, Math.round(LIST_SHARE * imageTokens));
// A string that costs more than this many tokens is long: 1 of them takes the room of 3 or more codes.
const LONG_ITEM = 2 * ASSUMED.stringTokens;

// Can a string stand in the list block? No, when it holds the start of a list tag in any case, with
// or without spaces inside: "<list>", "</LIST>", "< /list".
const LIST_TAG = /<\s*\/?\s*list(?![\p{L}\p{N}_-])/iu;
const listable = (s) => !LIST_TAG.test(s) && !/[\n\r]/.test(s);

// The part of a list that fits in maxTokens. found is a result of extractExact(), an array of strings
// (their tiers are worked out here) or an array of { text, tier }. The list is filled tier by tier,
// in order of first appearance within a tier. A string that no longer fits is passed over, and a
// shorter one after it may still get in. When a tier does not fit as a whole, its long strings wait
// until the short ones are in, if that way more strings get in: 1 integrity hash of 90 characters
// costs as much as 5 commit ids. maxTokens "all" or Infinity keeps everything that listable() allows.
// Returns { items, tiers, cut, sent, tokens, tagged }: the kept strings in order of first appearance,
// their tiers, what was left out and what was kept per tier, as { 1: n, 2: n, 3: n }, and how many
// of the strings left out hold a list tag. Those are left out at any budget and are part of cut.
function budgetList(found, { maxTokens = Infinity } = {}) {
  const limit = maxTokens === 'all' ? Infinity : maxTokens;
  if (typeof limit !== 'number' || Number.isNaN(limit) || limit < 0) throw new Error('maxTokens is a number of tokens of 0 or more, or "all"');
  const list = Array.isArray(found) ? found : found.items;
  const entries = list.map((item, i) => {
    const text = textOf(item);
    const tier = typeof item === 'object' ? item.tier : found.tiers ? found.tiers[i] : tierOfString(text);
    return { text, tier, i, cost: tokensOfItem(text), ok: listable(text) };
  });
  const keep = new Set();
  let left = limit;
  // Takes each entry that still fits, in the order given, and returns the ones taken.
  const fill = (order, room) => order.filter((e) => e.cost <= room && ((room -= e.cost), true));
  for (const tier of TIERS) {
    const mine = entries.filter((e) => e.tier === tier && e.ok);
    const inOrder = fill(mine, left);
    const shortFirst = fill([...mine.filter((e) => e.cost <= LONG_ITEM), ...mine.filter((e) => e.cost > LONG_ITEM)], left);
    const taken = shortFirst.length > inOrder.length ? shortFirst : inOrder;
    for (const e of taken) keep.add(e.i);
    left -= taken.reduce((n, e) => n + e.cost, 0);
  }
  const kept = entries.filter((e) => keep.has(e.i));
  const tiers = kept.map((e) => e.tier);
  const sent = countTiers(tiers);
  const all = countTiers(entries.map((e) => e.tier));
  return { items: kept.map((e) => e.text), tiers, cut: Object.fromEntries(TIERS.map((t) => [t, all[t] - sent[t]])), sent, tokens: kept.reduce((n, e) => n + e.cost, 0), tagged: entries.filter((e) => !e.ok).length };
}

// The same block the reading test sends in its arms with a list, so a model sees 1 format. The block
// has 1 opening and 1 closing tag whatever the items are: an item that listable() refuses is left out.
const formatList = (items) => `<list>\n${items.map(textOf).filter(listable).join('\n')}\n</list>`;

// The 2 forms the reading test compares answers in (normalize in tools/eval-read.js): a code without
// quotes, capitals and spaces, and a number also without thousands commas and a unit stuck to its end.
const codeForm = (v) => String(v).trim().replace(/^["'`]+|["'`.]+$/g, '').toLowerCase().replace(/\s/g, '');
const numberForm = (v) => codeForm(v).replace(/,/g, '').replace(/(\d)[a-z]+$/, '$1');

// checkAgainstList() is stricter than that scoring. It sets aside capitals, spaces, outer quotes and
// thousands commas, and nothing else: the letters at the end of a value are part of the string, so
// 512GB is not 512MB, 48213x is not 48213z and 1500 is not 1500ms. A model that misreads the last
// character of a code has to be caught, and a code may end in any letter.
// Digits with commas and full stops, then letters or nothing.
const NUMBER = /^(\d[\d,.]*)([a-z]*)$/;
const thousands = (digits) => digits.replace(/,(?=\d{3}(?!\d))/g, '');
// The forms in which a value may equal an item: its code form, the same without thousands commas,
// and, for a number with a space before its unit ("1500 ms"), the number alone. The last one is
// there because extractExact() takes 1500 from "1500 ms" and 1500ms from "1500ms".
function formsOf(value) {
  const form = codeForm(value);
  const forms = [form];
  const m = NUMBER.exec(form);
  if (m) forms.push(thousands(m[1]) + m[2]);
  const apart = /^(\d[\d,.]*)\s+\p{L}+$/u.exec(String(value).trim().replace(/^["'`]+|["'`.]+$/g, ''));
  if (apart) forms.push(thousands(apart[1]));
  return forms;
}
// The digits of a number without its commas and its unit, or null. Only near uses it.
const digitsOf = (form) => (NUMBER.test(form) ? thousands(NUMBER.exec(form)[1]) : null);

// The fewest single-character edits from a to b, or limit + 1 when there are more than limit.
function editDistance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...next) > limit) return limit + 1;
    row = next;
  }
  return row[b.length];
}

// Is a value that a model read in the list? found says yes or no. near is the item it matches, or
// the closest item within 2 edits, or an item with the same number and another unit, or null. A
// value that is not found is suspect, and near is the likely original. For a short value, 2 edits is
// a wide net: 1234 is near 1299.
function checkAgainstList(value, items) {
  if (value === null || value === undefined) return { found: false, near: null };
  const form = codeForm(value);
  if (form === '') return { found: false, near: null };
  const forms = formsOf(value);
  const digits = digitsOf(form);
  let near = null;
  let best = 3;
  let sameNumber = null;
  for (const entry of items) {
    const item = textOf(entry);
    const other = codeForm(item);
    const m = NUMBER.exec(other);
    if (forms.includes(other) || (m && forms.includes(thousands(m[1]) + m[2]))) return { found: true, near: item };
    const d = editDistance(form, other, 2);
    if (d < best) [best, near] = [d, item];
    if (sameNumber === null && digits !== null && digitsOf(other) === digits) sameNumber = item;
  }
  return { found: false, near: near === null ? sameNumber : near };
}

function main(argv) {
  if (argv.length !== 1 || argv[0].startsWith('-')) {
    console.error('usage: node tools/context/exact.js <file>');
    return 2;
  }
  let text;
  try {
    text = fs.readFileSync(argv[0], 'utf8');
  } catch (e) {
    console.error(`cannot read ${argv[0]}: ${e.message}`);
    return 2;
  }
  const found = extractExact(text);
  const { items, tiers, cut, tokens } = budgetList(found); // all of them, less those with a list tag
  console.log(formatList(items));
  const per = countTiers(tiers);
  console.error(`${items.length} strings (${TIERS.map((t) => `${per[t]} of tier ${t}`).join(', ')}), ${found.cut + TIERS.reduce((n, t) => n + cut[t], 0)} cut, about ${tokens} tokens (an estimate)`);
  return 0;
}

module.exports = { extractExact, budgetList, defaultListBudget, tierOfString, countTiers, formatList, listable, checkAgainstList, codeForm, numberForm, TIERS, LIST_SHARE, LIST_FLOOR };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
