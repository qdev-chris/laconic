'use strict';

// Turns a document into Claude message content: dense image pages with a list of its exact strings,
// or the plain text when images are not worth it. pack() also says which of the 2 it chose and why.
// The defaults and refusals come from evals/context/evidence.json, which names the result behind
// each of them. This file calls no model and loads no network client.
//
//   const { pack } = require('./tools/context/pack.js');
//   const { content, report } = pack(text, { model: 'claude-opus-5-6' });
//
// Limits: the token count of text is an estimate, the evidence is 1 run of the reading test, and the saving
// holds only while an image costs ceil(width / 28) * ceil(height / 28) tokens.

const fs = require('node:fs');
const path = require('node:path');
const page = require('./page.js');
const { SIZES, MIN_SIDE, PATCH } = require('./image.js');
const { extractExact, budgetList, defaultListBudget, countTiers, formatList, checkAgainstList, TIERS } = require('./exact.js');
const { PRICES, ASSUMED } = require('../../evals/context/cost.js');

const EVIDENCE_FILE = path.join(__dirname, '..', '..', 'evals', 'context', 'evidence.json');
const GOALS = ['room', 'cost'];
// Characters per text token. Both are estimates: plain English in this repo's fixtures has 3.4, and
// text with many codes has about 2.75 (evals/context/cost.js). No tokenizer runs here.
const CHARS_PER_TOKEN = { low: 3.4, high: ASSUMED.charsPerToken };
// The smallest image the reading test allows is 224 x 224 px, which costs 64 tokens.
const SMALLEST_IMAGE = Math.ceil(MIN_SIDE / PATCH) ** 2;

let stored = null;
const loadEvidence = () => (stored ||= JSON.parse(fs.readFileSync(EVIDENCE_FILE, 'utf8')));

// A model id may carry a date after the name the tables use.
const keyFor = (table, model) => Object.keys(table).find((k) => model === k || model.startsWith(`${k}-`));

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// A table that pack() can read, or an error that names the part that is wrong.
function checkEvidence(evidence) {
  const bad = (what) => new Error(`the evidence table is not in the form of evals/context/evidence.json: ${what}`);
  if (!isObject(evidence)) throw bad('it is not an object');
  if (!isObject(evidence.marks)) throw bad('marks is missing');
  for (const k of ['minSavedPercent', 'maxEscapePercent', 'manyPages']) if (typeof evidence.marks[k] !== 'number') throw bad(`marks.${k} is not a number`);
  if (!isObject(evidence.models)) throw bad('models is missing');
  if (!isObject(evidence.unknown)) throw bad('unknown is missing');
  if (evidence.sources !== undefined && !isObject(evidence.sources)) throw bad('sources is not an object');
  if (evidence.defaultModel !== undefined && (typeof evidence.defaultModel !== 'string' || !evidence.defaultModel)) throw bad('defaultModel is not the id of a model');
  for (const [name, entry] of [...Object.entries(evidence.models).map(([k, v]) => [`models.${k}`, v]), ['unknown', evidence.unknown]]) {
    if (!isObject(entry)) throw bad(`${name} is not an object`);
    if (typeof entry.use !== 'boolean') throw bad(`${name}.use is not true or false`);
    if (!Object.hasOwn(SIZES, entry.size)) throw bad(`${name}.size is not "small" or "medium"`);
    if (typeof entry.list !== 'boolean') throw bad(`${name}.list is not true or false`);
    if (typeof entry.why !== 'string') throw bad(`${name}.why is not a string`);
    if (entry.forms !== undefined && !isObject(entry.forms)) throw bad(`${name}.forms is not an object`);
    for (const [form, f] of Object.entries(entry.forms || {})) if (isObject(f) && f.sets !== undefined && !isObject(f.sets)) throw bad(`${name}.forms.${form}.sets is not an object`);
  }
}

// What the evidence says about a model: whether to use images, the default print size and list, the
// measured results of each form, and the source they come from.
function evidenceFor(model, evidence) {
  const key = keyFor(evidence.models, model);
  const entry = key ? evidence.models[key] : evidence.unknown;
  const sources = evidence.sources || {};
  const source = typeof entry.source === 'string' && Object.hasOwn(sources, entry.source) ? sources[entry.source] : null;
  return { ...entry, known: Boolean(key), forms: entry.forms || {}, source };
}

// The figures of 1 form of a model, or null when the table has none.
const formOf = (ev, form) => (Object.hasOwn(ev.forms, form) && isObject(ev.forms[form]) ? ev.forms[form] : null);

// The counts of a row as words. A row of a run with more than 1 set of texts names each set after the sum.
function readOf(f) {
  const sets = isObject(f.sets) ? Object.entries(f.sets).filter(([, s]) => isObject(s) && typeof s.right === 'number' && typeof s.of === 'number') : [];
  return `${f.right} of ${f.of} codes and numbers${sets.length > 1 ? ` (${sets.map(([name, s]) => `${s.right} of ${s.of} in ${name}`).join(', ')})` : ''}`;
}

const round = (x, places) => Number(x.toFixed(places));
const both = (f) => ({ low: f('low'), high: f('high') });
const percent = (saved, of) => (of > 0 ? Math.round((100 * saved) / of) : 0);

// Dollars for the text and for the image form, at 1 price per million tokens.
function costs(sent, text, price) {
  const usd = (tokens) => round((tokens * price) / 1e6, 6);
  return { image: usd(sent), text: both((k) => usd(text[k])), saved: both((k) => usd(text[k] - sent)) };
}

// With a cache, the document is written once and read on every later call.
function overCalls(sent, text, p, calls, cached) {
  const usd = (tokens) => (cached ? tokens * p.write + tokens * p.read * (calls - 1) : tokens * p.input * calls) / 1e6;
  return { calls, cached, image: round(usd(sent), 6), text: both((k) => round(usd(text[k]), 6)), saved: both((k) => round(usd(text[k]) - usd(sent), 6)) };
}

// The money side of the choice. breakEvenExtraOutputTokens is how many more output tokens a call may
// write before the input saving of that call is spent. measuredExtraOutputTokens is what the model
// wrote more than from text in the trial, per call of 12 or 15 short answers.
function moneyOf(model, sent, text, { calls, cached }, measured) {
  const p = PRICES[keyFor(PRICES, model)];
  if (!p) return null;
  const perToken = cached ? p.read : p.input;
  return {
    perCallUncached: costs(sent, text, p.input),
    perCallCached: costs(sent, text, p.read),
    overCalls: overCalls(sent, text, p, calls, cached),
    breakEvenExtraOutputTokens: both((k) => Math.max(0, Math.floor(((text[k] - sent) * perToken) / p.output))),
    measuredExtraOutputTokens: measured,
  };
}

// The note that goes before the images. A model has no other way to know what the marks mean.
function noteOf(pages, layout, escapesUsed, withList, whole) {
  const note = [`The ${pages} image${pages === 1 ? '' : 's'} below hold${pages === 1 ? 's' : ''} 1 document, in reading order.`, page.readingNote(layout, escapesUsed)];
  if (withList && whole) note.push('The list after the images holds the exact strings of the document as text, in order of first appearance: copy a code, number, name or address from the list.');
  if (withList && !whole) note.push('The list after the images holds some of the exact strings of the document as text, in order of first appearance: copy a code, number, name or address from the list when it is there, and read it from the images with care when it is not.');
  return note.join(' ');
}

const imageBlock = (png) => ({
  type: 'image',
  source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') },
  // The same setting as tools/eval-read.js: a page that is too large fails, and is never shrunk unseen.
  transformations: { oversized_image: 'error' },
});

function checkOptions(o) {
  if (o.model !== undefined && (typeof o.model !== 'string' || !o.model)) throw new Error('model is the id of a model, such as "claude-opus-5-6"');
  if (o.size !== undefined && !Object.hasOwn(SIZES, o.size)) throw new Error(`size is "small" or "medium", not "${o.size}"`);
  if (o.list !== undefined && typeof o.list !== 'boolean') throw new Error('list is true or false');
  if (o.listBudget !== undefined && o.listBudget !== 'all' && !(Number.isInteger(o.listBudget) && o.listBudget >= 0)) throw new Error('listBudget is a whole number of tokens of 0 or more, or "all"');
  if (o.layout !== 'auto' && !page.LAYOUTS.includes(o.layout)) throw new Error(`layout is "auto", "flow", "lines" or "mixed", not "${o.layout}"`);
  if (!GOALS.includes(o.goal)) throw new Error(`goal is "room" or "cost", not "${o.goal}"`);
  if (!Number.isInteger(o.calls) || o.calls < 1) throw new Error('calls is a whole number of 1 or more');
}

// The pages of a text and whether they read back to it. A failure here is never sent as an image.
function draw(text, size, layout) {
  try {
    const r = page.render(text, { size, layout });
    const roundTrip = r.pages.length > 0 && page.decode(r.pages, { size, layout: r.layout }) === r.prepared;
    return { ...r, roundTrip, problem: r.pages.length === 0 ? 'the text has nothing to draw' : roundTrip ? null : 'the pages do not read back to the text' };
  } catch (e) {
    const prepared = page.prepare(text);
    return { pages: [], prepared: prepared.text, layout: layout === 'auto' ? page.chooseLayout(prepared.text) : layout, changes: prepared.changes, escapes: { count: 0, chars: [] }, tokens: 0, roundTrip: false, problem: `the text could not be drawn (${e.message})` };
  }
}

// Message content for a document, and a report on the choice.
//   model    the model that will read it. Default: defaultModel of evidence.json.
//   size     "small" or "medium" print. Default: what the evidence gives for the model.
//   list     send the exact strings as text after the images. Default: what the evidence gives.
//   listBudget  the most tokens the list may take, or "all" for every string found. Default: a fifth
//            of the image tokens, and 40 at least. The strings that 1 wrong character would spoil
//            unseen go in first (the tiers of tools/context/exact.js). A string that holds a list
//            tag is left out at any budget, so that no text of the document closes the list block.
//   layout   "auto", "flow", "lines" or "mixed" (tools/context/page.js).
//   goal     "room" for space in the context window, "cost" for money.
//   cached   the document sits in a cached prompt prefix.
//   calls    how many calls will read the document, for money.overCalls.
//   force    send images even when the report says DO NOT USE. Pages that do not read back are never sent.
//   evidence another table in the form of evals/context/evidence.json.
// Returns { content, report }. content is an array of Messages API content blocks.
// The verdict is USE WITH LIST when a list goes out, USE when images go out alone, DO NOT USE otherwise.
function pack(text, options = {}) {
  const o = { layout: 'auto', goal: 'room', cached: false, calls: 1, force: false, ...options };
  checkOptions(o);
  const source = String(text);
  const evidence = o.evidence || loadEvidence();
  checkEvidence(evidence);
  const model = o.model || evidence.defaultModel;
  if (!model) throw new Error('model is missing, and the evidence table names no defaultModel');
  const ev = evidenceFor(model, evidence);
  const size = o.size || ev.size;
  const wantList = o.list === undefined ? ev.list : o.list;
  const marks = evidence.marks;

  const drawn = draw(source, size, o.layout);
  // Every exact string is found and kept for checking answers. The list holds what its budget allows.
  const exact = extractExact(drawn.prepared, { max: Infinity });
  const listBudget = o.listBudget === undefined ? defaultListBudget(drawn.tokens) : o.listBudget;
  const sent = budgetList(exact, { maxTokens: listBudget });
  const found = countTiers(exact.tiers);
  const cut = exact.items.length - sent.items.length;
  const withList = wantList && sent.items.length > 0;
  const listBlock = formatList(sent.items);
  const note = noteOf(drawn.pages.length, drawn.layout, drawn.escapes.count > 0, withList, cut === 0);
  const perTier = (counts, of) => TIERS.map((t) => `${counts[t]}${of ? ` of ${of[t]}` : ''} of tier ${t}`).join(', ');
  const listSummary = `${exact.items.length} exact strings found (${perTier(found)}). ${wantList ? 'The list holds' : 'A list would hold'} ${sent.items.length} of them (${perTier(sent.sent, found)}), about ${sent.tokens} tokens of ${listBudget === 'all' ? 'no set budget' : `a budget of ${listBudget}`}.`;

  // Estimates, at the rate for text with codes so that they do not flatter the image form.
  const estimate = (s) => Math.ceil(s.length / CHARS_PER_TOKEN.high);
  const noteTokens = estimate(note);
  const listTokens = withList ? sent.tokens : 0;
  const sentTokens = drawn.tokens + listTokens + noteTokens;
  const textTokens = both((k) => Math.ceil(source.length / CHARS_PER_TOKEN[k]));
  const savedPercent = both((k) => percent(textTokens[k] - sentTokens, textTokens[k]));
  const form = `${size}${withList ? '+list' : ''}`;
  // What the trial gave for the form that goes out, with or without the list.
  const tested = formOf(ev, form);
  const fromText = formOf(ev, 'text');
  const measured = tested && fromText && typeof tested.output === 'number' && typeof fromText.output === 'number' ? tested.output - fromText.output : null;
  const money = moneyOf(model, sentTokens, textTokens, o, measured);
  const caveat = ev.source ? ev.source.caveat : null;
  const noted = caveat ? ` (${caveat})` : '';
  const escapePercent = source.length ? (100 * drawn.escapes.count) / source.length : 0;

  // Every reason to send the text, in the order a reader would check them. The first is the reason.
  const refusals = [];
  const warnings = [];
  if (!ev.use) refusals.push(`${model} is refused: ${ev.known ? `in the trial it ${ev.why}` : ev.why}${noted}`);
  if (drawn.pages.length) {
    const least = SMALLEST_IMAGE + noteTokens;
    if (percent(textTokens.high - least, textTokens.high) < marks.minSavedPercent) {
      refusals.push(`the text is too short to save: 1 image costs at least ${SMALLEST_IMAGE} tokens and its note about ${noteTokens}, against about ${textTokens.high} for the text`);
    } else if (savedPercent.high < marks.minSavedPercent) {
      refusals.push(`the saving is ${savedPercent.low}% to ${savedPercent.high}% of the input tokens, under the mark of ${marks.minSavedPercent}%`);
      // The lines layout costs 2 to 3 times the flow layout, so say what the other choice would give.
      if (o.layout === 'auto' && drawn.layout === 'lines') {
        const flow = draw(source, size, 'flow').tokens;
        warnings.push(`The lines layout was chosen because the text has code, tables or indented lines. The flow layout would take ${flow} image tokens against ${drawn.tokens}, and its rows do not line up as in the source.`);
      }
    } else if (savedPercent.low < marks.minSavedPercent) {
      warnings.push(`The saving passes the mark of ${marks.minSavedPercent}% only at the high estimate of the text's tokens.`);
    }
    if (escapePercent > marks.maxEscapePercent) {
      refusals.push(`${drawn.escapes.count} of ${source.length} characters are not in the ${size} font and would be drawn as escapes, above the mark of ${marks.maxEscapePercent}%`);
    }
    if (o.cached && money && measured !== null && money.breakEvenExtraOutputTokens.high < measured) {
      const said = `with a cached prompt, ${money.breakEvenExtraOutputTokens.high} more output tokens a call spend the saving, and ${model} wrote ${measured} more in the trial`;
      if (o.goal === 'cost') refusals.push(`${said}${noted}`);
      else warnings.push(`Images may cost more money here: ${said}. They still save room in the window.`);
    }
  }
  // A form that the rule of the trial rated NOT USABLE is refused when the text has exact strings, which
  // are what that form misread. A text without them is still sent, and a warning names the rating.
  // A form that missed an answer in the trial says so, and so does one that the rule left unclear.
  const failed = tested && typeof tested.verdict === 'string' && tested.verdict !== 'USABLE' ? tested.verdict : null;
  const rated = failed === 'NOT USABLE' && exact.items.length > 0;
  if (rated) refusals.push(`in the trial ${model} read ${readOf(tested)} at ${size} print ${withList ? 'with the list' : 'without a list'}, and the rule of the trial rated that form NOT USABLE${noted}`);
  else if (tested && (tested.right < tested.of || failed)) warnings.push(`In the trial ${model} read ${readOf(tested)} in this form${failed ? `, and the rule of the trial rated the form ${failed}` : ''}.${failed === 'NOT USABLE' ? ' It is still sent, because no exact string was found in this text.' : ''}`);
  if (wantList === false && exact.items.length) warnings.push(`The list is off, and the text has ${exact.items.length} exact strings that the model must then read from pixels.`);
  const overBudget = cut - sent.tagged;
  if (wantList && sent.cut[1]) warnings.push(`${sent.cut[1]} of the ${found[1]} strings in which 1 wrong character cannot be noticed (hashes, ids, keys, long numbers) are not in the list, so the model has to read them from the images. To send them, raise the list budget above ${listBudget} tokens or set it to "all": --list-budget on the command, listBudget in code.`);
  if (wantList && overBudget) warnings.push(`The list holds ${sent.items.length} of the ${exact.items.length} exact strings found (${perTier(sent.sent, found)}), to stay within ${listBudget} tokens. ${cut === 1 ? 'The other 1 is' : `The other ${cut} are`} in the images only (--list-budget on the command, listBudget in code, sets the budget). Check an answer with verifyAnswer() against report.json, which has all ${exact.items.length}, and never against list.txt.`);
  if (wantList && sent.tagged) warnings.push(`${sent.tagged} exact string${sent.tagged === 1 ? ' holds' : 's hold'} a list tag (<list> or </list>) and ${sent.tagged === 1 ? 'is' : 'are'} left out of the list at any budget, so that no text of the document closes the list block.`);
  if (wantList && exact.items.length && !withList && !overBudget) warnings.push('No list is sent, because none of the exact strings found can go into it.');
  if (drawn.pages.length > marks.manyPages) warnings.push(`${drawn.pages.length} images go in 1 request. The limits on images per request were not verified.`);

  const sendImages = !drawn.problem && (refusals.length === 0 || o.force);
  if (sendImages && refusals.length) warnings.push('Forced: the images are sent against the verdict.');
  const verdict = drawn.problem || refusals.length ? 'DO NOT USE' : withList ? 'USE WITH LIST' : 'USE';
  // The reason to use images quotes the trial for the form that goes out. The why of the table speaks
  // of the model's default form, so it serves only when the table has no figures for this form.
  const extra = measured === null ? '' : measured > 0 ? `, and wrote ${measured} more output tokens a call than from text` : ', and wrote no more output than from text';
  // Only a trial whose lists were whole differs here from a list that is cut.
  const partial = withList && cut && ev.source && ev.source.listWhole === true ? ` There the list held every code and number, and here it holds ${sent.items.length} of the ${exact.items.length} exact strings found.` : '';
  const trial = tested && typeof tested.right === 'number' && typeof tested.of === 'number'
    ? `read ${readOf(tested)} at ${size} print ${withList ? 'with the list' : 'without a list'}${extra}`
    : ev.why;
  const reason = drawn.problem || refusals[0]
    || `in the trial ${model} ${trial}${noted}.${partial} The images hold the text in ${savedPercent.low}% to ${savedPercent.high}% fewer input tokens`;

  const content = sendImages
    ? [{ type: 'text', text: note }, ...drawn.pages.map((p) => imageBlock(p.png)), ...(withList ? [{ type: 'text', text: listBlock }] : [])]
    : [{ type: 'text', text: source }];

  const report = {
    form: sendImages ? 'image' : 'text',
    verdict,
    reason,
    reasons: drawn.problem ? [drawn.problem, ...refusals] : refusals,
    warnings,
    forced: sendImages && refusals.length > 0,
    model,
    size,
    layout: drawn.layout,
    goal: o.goal,
    cached: o.cached,
    pages: drawn.pages.length,
    characters: source.length,
    imageTokens: drawn.tokens, // exact, by the pricing formula
    listTokens, // an estimate
    noteTokens, // an estimate
    sentTokens, // the 3 above together
    textTokens, // estimates: characters / 3.4 and characters / 2.75
    savedPercent,
    windowRoom: both((k) => (sentTokens ? round(textTokens[k] / sentTokens, 1) : 0)),
    money,
    changes: drawn.changes,
    escapes: drawn.escapes,
    list: withList,
    listItems: sent.items, // what the list holds, or would hold when it is off
    listTiers: sent.tiers, // the tier of each of them
    listBudget, // tokens, or "all"
    listCut: cut, // found and not in the list
    listFound: found, // strings per tier: { 1: n, 2: n, 3: n }
    listSent: sent.sent,
    listCutByTier: sent.cut,
    listSummary, // the 3 above in plain words
    exactItems: exact.items, // every exact string found, for verifyAnswer()
    exactTiers: exact.tiers,
    roundTrip: drawn.roundTrip,
    evidence: {
      caveat,
      file: ev.source ? ev.source.file : null,
      date: ev.source ? ev.source.date : null,
      gap: ev.source ? ev.source.gap || null : null,
      line: ev.source
        ? `Evidence: ${ev.source.caveat} (${ev.source.file}, ${ev.source.date})${ev.known ? '' : `. It has no result for ${model}`}.${ev.source.gap ? ` ${ev.source.gap}` : ''}`
        : `Evidence: none for ${model}.`,
    },
  };
  return { content, report };
}

// The items of a report of pack(), of a list of strings, or of a list block as formatList() writes it.
// A report gives every string that was found in the document, also those that its list left out.
function itemsOf(reportOrList) {
  if (Array.isArray(reportOrList)) return reportOrList;
  if (typeof reportOrList === 'string') return reportOrList.split('\n').map((l) => l.trim()).filter((l) => l && l !== '<list>' && l !== '</list>');
  if (reportOrList && Array.isArray(reportOrList.exactItems)) return reportOrList.exactItems;
  if (reportOrList && Array.isArray(reportOrList.listItems)) return reportOrList.listItems;
  throw new Error('verifyAnswer needs a report of pack(), an array of strings or a list block');
}

// Is a code or number that the model reported one of the document's exact strings? Returns
// { found, near }: near is the item it matches, or the closest item within 2 edits, or null.
// found: false means the value is not in the document as written, so treat it as misread or made up.
// It says nothing about whether the value answers the question.
const verifyAnswer = (value, reportOrList) => checkAgainstList(value, itemsOf(reportOrList));

module.exports = { pack, verifyAnswer, evidenceFor, loadEvidence, EVIDENCE_FILE, GOALS, CHARS_PER_TOKEN, SMALLEST_IMAGE };
