'use strict';

// The expected size and cost of the 2 stages in PLAN.md. It makes no network call.
// Run: node evals/context/cost.js
//
// Prices are from the Claude pricing page, read on 2026-12-24, in dollars per million tokens. The
// numbers charsPerToken, fixedInput and readOutput in ASSUMED were measured by the smoke run of
// 2026-12-24. realImage and realList were counted on the built pages and lists of the 12 real files
// on 2026-12-26, after the mixed layout and the list budget, with no model call.
// tools/context-plan.test.js fails when the built texts move away from them. The others are guesses.

const PRICES = {
  'claude-opus-5-6': { input: 4, write: 5, read: 0.2, output: 20 },
  'claude-sonnet-5-6': { input: 2, write: 2.5, read: 0.1, output: 10 },
  'claude-haiku-5-5': { input: 0.1, write: 0.125, read: 0.01, output: 0.5 },
};
const ASSUMED = {
  charsPerToken: 2.75, // Claude text tokens, for text with codes. The 10 English fixtures have 3.4.
  fixedInput: 900, // input tokens of the instructions, the answer format and the questions of 1 call: the smoke run counted 738 to 773 for 12 questions
  readOutput: { 'claude-opus-5-6': 230, 'claude-sonnet-5-6': 430, 'claude-haiku-5-5': 1590 }, // output tokens for 12 answers, with thinking, over the 5 forms with content
  lineFill: 0.9, // share of each image line that wrapped text fills
  stringTokens: 7, // 1 code or number in the list of exact strings
  proseCharsPerToken: 3.4, // ordinary English prose: the 10 English fixtures of this repo
  realImage: { small: 1.13, medium: 1.19 }, // image tokens of the 12 real files against the formula below: the source files keep 1 line a row, which fills less of a page
  realList: 17, // tokens of the budgeted list of exact strings of a real file, per 1,000 characters
  answerOutput: 700, // output tokens for 1 follow-up answer, with thinking
  noteTokens: 3000, // the notes
  compactionTokens: 16000, // the docs say Opus 5.6 needs a limit of at least this, so it is the high case
  lookups: 4, // episodes opened per task
  lookupOutput: 200, // output tokens to ask for 1 episode
};

// The made-up texts have 15 questions, and the output lengths were measured with 12. The real files
// have 12 questions: 8 files of 6,000 characters and 4 of 24,000.
const STAGE1 = { models: Object.keys(PRICES), lengths: [600, 6000, 24000], textsPerLength: 12, questions: 15, real: { 6000: 8, 24000: 4 } };
// The smoke run of 2026-12-24: 3 practice texts of 30,530 characters in all, as tokens held.
const SMOKE = { chars: 30530, text: 11439, small: 2130, medium: 3524 };
const STAGE2 = { models: ['claude-opus-5-6', 'claude-sonnet-5-6'], tasks: 20, historyChars: 180000, episodes: 12, questions: 6 };
const SIZES = { small: [5, 10], medium: [6, 14] }; // px per character: width, and height with 2 px of row spacing

const PAGE = { width: 1568, height: 728 };
const MIN_SIDE = 224;

// 1 code and 1 number per 1,000 characters, and at least 3 of each in a text.
const listTokens = (chars) => 2 * Math.max(3, Math.round(chars / 1000)) * ASSUMED.stringTokens;
const textTokens = (chars) => Math.ceil(chars / ASSUMED.charsPerToken);

// Tokens of a text drawn as images: about square for a short text, full-width pages for a longer one.
function imageTokens(chars, [w, h]) {
  const area = (chars * w * h) / ASSUMED.lineFill;
  const width = Math.min(PAGE.width, Math.max(MIN_SIDE, Math.ceil(Math.max(Math.sqrt(area), area > PAGE.height ** 2 ? PAGE.width : 0) / 28) * 28));
  let left = area / width;
  let tokens = 0;
  while (left > 0) {
    const height = Math.max(MIN_SIDE, Math.min(left, PAGE.height));
    tokens += (width / 28) * Math.ceil(height / 28);
    left -= height;
  }
  return tokens;
}

function stage1(model, more = 1) {
  const p = PRICES[model];
  let usd = 0;
  let calls = 0;
  // The 6 forms of `texts` texts: text, 2 image sizes, the same 2 with the list, and the list alone.
  const add = (texts, chars, image, list, wrote) => {
    const arms = [textTokens(chars), image('small'), image('medium')];
    arms.push(arms[1] + list, arms[2] + list, list);
    for (const [i, input] of arms.entries()) {
      const output = ASSUMED.readOutput[model] * wrote * (i >= 1 && i <= 4 ? more : 1);
      calls += texts;
      usd += (texts * ((input + ASSUMED.fixedInput) * p.input + output * p.output)) / 1e6;
    }
  };
  for (const chars of STAGE1.lengths) add(STAGE1.textsPerLength, chars, (size) => imageTokens(chars, SIZES[size]), listTokens(chars), STAGE1.questions / 12);
  for (const [chars, texts] of Object.entries(STAGE1.real)) add(texts, Number(chars), (size) => ASSUMED.realImage[size] * imageTokens(Number(chars), SIZES[size]), (ASSUMED.realList * chars) / 1000, 1);
  return { calls, usd };
}

// The saving of an image against ordinary English prose. The made-up texts are full of codes, which
// take more tokens than prose does, so the saving measured on them is larger than prose would show.
function proseSaving(size) {
  const prose = SMOKE.chars / ASSUMED.proseCharsPerToken;
  return { measured: 1 - SMOKE[size] / SMOKE.text, prose: 1 - SMOKE[size] / prose, proseTokens: Math.round(prose) };
}

// 1 task of stage 2 per arm: make the short form, then answer the questions in 1 cached conversation.
function stage2(model) {
  const p = PRICES[model];
  const { questions: q, episodes } = STAGE2;
  const history = textTokens(STAGE2.historyChars);
  const images = imageTokens(STAGE2.historyChars, SIZES.small);
  const answers = q * ASSUMED.answerOutput * p.output;
  const hold = (tokens, calls) => tokens * p.write + tokens * p.read * (calls - 1);
  const make = (tokens) => history * p.input + tokens * p.output;
  const { noteTokens: notes, compactionTokens: compaction } = ASSUMED;
  const opened = ASSUMED.lookups * Math.ceil(history / episodes);
  const list = listTokens(STAGE2.historyChars);
  const arms = {
    'full history': [hold(history, q) + answers, history],
    'built-in compaction': [make(compaction) + hold(compaction, q) + answers, compaction],
    notes: [make(notes) + hold(notes, q) + answers, notes],
    // Without the cost of the notes, which are written once for both arms.
    'notes and lookup': [
      hold(notes, q + ASSUMED.lookups) + hold(opened, q / 2) + answers + ASSUMED.lookups * ASSUMED.lookupOutput * p.output,
      notes + opened / 2,
    ],
    'image archive': [hold(images + list, q) + answers, images + list],
  };
  return Object.fromEntries(Object.entries(arms).map(([k, [usd, window]]) => [k, { usd: usd / 1e6, window: Math.round(window) }]));
}

function main() {
  console.log('Tokens of 1 text');
  for (const c of STAGE1.lengths) {
    const t = textTokens(c);
    console.log(`  ${c} characters: text ${t}, ` + Object.entries(SIZES).map(([k, s]) => `${k} image ${imageTokens(c, s)} (${Math.round(100 * (1 - imageTokens(c, s) / t))}% fewer)`).join(', '));
  }
  console.log('Saving in the smoke run, and the same images against ordinary English prose');
  for (const size of Object.keys(SIZES)) {
    const r = proseSaving(size);
    console.log(`  ${size} image: ${SMOKE[size]} tokens against ${SMOKE.text} as text is ${Math.round(100 * r.measured)}% fewer. ${SMOKE.chars} characters of prose at ${ASSUMED.proseCharsPerToken} a token are ${r.proseTokens} tokens, so ${Math.round(100 * r.prose)}% fewer`);
  }
  let total = 0;
  console.log('Stage 1, with the 12 real files and 15 questions for a made-up text');
  for (const m of STAGE1.models) {
    const r = stage1(m);
    total += r.usd;
    console.log(`  ${m}: ${r.calls} calls, $${r.usd.toFixed(2)}`);
  }
  console.log(`  total $${total.toFixed(2)}`);
  console.log(`  total if the image arms write 5 times as much $${STAGE1.models.reduce((a, m) => a + stage1(m, 5).usd, 0).toFixed(2)}`);
  total = 0;
  console.log('Stage 2');
  for (const m of STAGE2.models) {
    for (const [arm, r] of Object.entries(stage2(m))) {
      total += r.usd * STAGE2.tasks;
      console.log(`  ${m}, ${arm}: $${r.usd.toFixed(3)} a task, about ${r.window} tokens held in the window`);
    }
  }
  console.log(`  total for ${STAGE2.tasks} tasks $${total.toFixed(2)}`);
}

module.exports = { imageTokens, textTokens, stage1, stage2, proseSaving, SIZES, PRICES, ASSUMED, STAGE1 };
if (require.main === module) main();
