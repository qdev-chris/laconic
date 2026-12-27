'use strict';
{
const $ = (id) => document.getElementById(id);
const DATA = window.LACONIC_PAIRS;
const lint = window.laconicLint;
const en = $('en'), la = $('la');
const FORM = 'https://github.com/qdev-chris/laconic-prompt-study/issues/new?template=fixture.yml';
let encode = null;
// Special tokens such as <|endoftext|> count as plain text. Without this option encode throws on them.
const count = (s) => encode(s, { disallowedSpecial: new Set() }).length;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Fixture counts are known at build time. Edited text needs the tokenizer (about 1 MB), loaded on request.
function counts() {
  const p = DATA.find((x) => x.english === en.value && x.laconic === la.value);
  if (p) return p.tokens;
  return encode ? [count(en.value), count(la.value)] : null;
}
function show() {
  const c = counts();
  $('go').hidden = !!c;
  $('en-n').textContent = c ? plural(c[0], 'token') : '';
  $('la-n').textContent = c ? plural(c[1], 'token') : '';
  $('out').textContent = !c || !c[0] || !c[1] ? '' : c[1] <= c[0]
    ? `${((1 - c[1] / c[0]) * 100).toFixed(1)}% fewer tokens`
    : `${((c[1] / c[0] - 1) * 100).toFixed(1)}% more tokens`;
  const found = la.value.trim() ? lint(la.value) : [];
  const errors = found.filter((f) => f.severity === 'error').length;
  $('lint-h').textContent = !la.value.trim() ? 'Write some Laconic to check it' : found.length
    ? `${plural(errors, 'error')}, ${plural(found.length - errors, 'warning')}` : 'No rule breaks found';
  $('finds').replaceChildren(...found.map((f) => {
    const li = document.createElement('li'), code = document.createElement('code');
    li.className = f.severity;
    code.textContent = f.match;
    li.append(`Line ${f.line}, ${f.severity}: `, code, ` ${f.message} (${f.rule})`);
    return li;
  }));
  // The examples are already in the repo, so only an edited pair can be offered.
  const own = !!en.value.trim() && !DATA.some((x) => x.english === en.value);
  $('send').hidden = !own; $('send-no').hidden = own; $('send-yes').hidden = !own;
  // An example's Laconic does not belong to the visitor's English.
  const laconic = DATA.some((x) => x.laconic === la.value) ? '' : la.value;
  const url = `${FORM}&${new URLSearchParams({ english: en.value, laconic })}`;
  // GitHub rejects very long links, so a long pair opens the empty form.
  $('send').href = url.length < 7000 ? url : FORM;
}
function load() {
  const p = DATA[$('pair').value];
  en.value = p.english; la.value = p.laconic; show();
}
$('pair').onchange = load;
en.oninput = la.oninput = show;
$('go').onclick = async () => {
  const b = $('go');
  b.disabled = true; b.textContent = 'Loading the tokenizer (about 1 MB)';
  try { ({ encode } = await import('./vendor/gpt-tokenizer/encoding/o200k_base.js')); show(); }
  catch { $('out').textContent = 'The tokenizer did not load. Check your connection and try again.'; }
  b.disabled = false; b.textContent = 'Count tokens';
  if (b.hidden) la.focus();
};
load();
}
