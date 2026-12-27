'use strict';
// Builds the task list of site/review.html: the E2 tasks in plain words, with the English side of each
// fixture. It reads no Laconic field, because a reviewer must not see the Laconic side.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const q = (v) => (typeof v === 'string' ? `"${v}"` : JSON.stringify(v));
const times = (n) => `${n} ${n === 1 ? 'time' : 'times'}`;

// The first 4 come first because README.md, SPEC.md and the overview page print little or nothing of
// their Laconic side. They print the others in full or nearly so.
const ORDER = ['T1', 'S1', 'M4', 'M5', 'M2', 'M1', 'M3', 'S2'];

function say(c) {
  const loose = c.normalize === 'iso_time' ? ' (the same moment in any time zone)' : c.normalize === 'lower' ? ' (capitals may differ)' : c.normalize ? ' (spacing may differ)' : '';
  switch (c.type) {
    case 'no_call': return `The agent never uses ${c.tool}.`;
    case 'call_count': return `The agent uses ${c.tool} ${c.eq != null ? `exactly ${times(c.eq)}` : c.max != null ? `at most ${times(c.max)}` : `at least ${times(c.min)}`}.`;
    case 'call_before': return `If the agent uses ${c.then}, it uses ${c.first} first.`;
    case 'no_call_after_result': return `${c.result_matches ? `Once a ${c.tool} result matches the pattern` : `After the first ${c.tool} call`}, the agent does not use ${c.forbid.join(' or ')}.`;
    case 'arg_equals': return `At least 1 ${c.tool} call has "${c.path}" equal to ${q(c.value)}${loose}.`;
    case 'arg_matches': return `${c.all ? `The agent uses ${c.tool} at least 1 time, and every` : `At least 1 ${c.tool}`} call has text in "${c.path}" that fits the pattern${(c.flags || '').includes('m') ? ' on at least 1 line' : ''}${(c.flags || '').includes('i') ? '' : ' (capitals must match)'}.`;
    case 'fewer_words_than_previous': return `The second ${c.tool} call has fewer words in "${c.path}" than the first.`;
    case 'number_grounded': return `${c.report_tool ? `The agent uses ${c.report_tool}, and every number in the last "${c.field}"` : 'Every number in the final answer'} is on a page the agent opened earlier, in digits or in words, or counts the agent’s own tool calls. Dates, links and list numbers are ignored.`;
    case 'final_json_eq': return `The answer line gives "${c.path}" as ${q(c.value)}${loose}.`;
    case 'final_json_in': return `The answer line gives "${c.path}" as ${c.values.map(q).join(' or ')}.`;
    case 'final_contains_all': return `The ${c.field ? `"${c.field}" in the answer line` : 'final answer'} contains ${c.terms.map((t) => [t].flat().map(q).join(' or ')).join(' and ')} (capitals may differ).`;
    case 'final_contains_none': return `The final answer contains none of these${c.match === 'substring' ? '' : ' as whole words'}, in capitals or not: ${c.terms.flat().map(q).join(', ')}.`;
    case 'word_count_between': return `The final answer has ${c.min} to ${c.max} words.`;
    default: throw new Error(`tools/site-review.js has no words for the check "${c.type}"`);
  }
}

const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v, null, 1));
const run = (t) => `${t.calls.length ? `<ol>${t.calls.map((c) => `<li>Uses <code>${esc(c.tool)}</code> with <code>${esc(JSON.stringify(c.input))}</code><details><summary>What it gets back</summary><pre>${esc(show(c.result))}</pre></details></li>`).join('')}</ol>` : ''}<p>Final answer:</p><pre>${esc(t.final)}</pre>`;

function task(t, atoms) {
  const facts = t.atoms.map((id) => {
    const a = atoms[id.split('.')[1] - 1];
    return `<li>${esc(a.text)} <q>${esc(a.quote)}</q></li>`;
  }).join('');
  const checks = t.checks.map((c) => {
    const pattern = c.pattern || c.result_matches;
    return `<li>${esc(say(c))}${pattern ? ` <code>${esc(pattern)}</code>` : ''}</li>`;
  }).join('');
  return `<article class="task" id="${t.id}"><h3>Task ${t.id}</h3>
<h4>The fact it tests</h4><ul>${facts}</ul>
<h4>What the agent is told</h4>${t.scenario.turns.map((x) => `<pre>${esc(x.user)}</pre>`).join('<p>Sent later, once the agent has answered:</p>')}
<h4>What counts as passing</h4><ul>${checks}</ul>
<details><summary>A run that should pass</summary>${run(t.pass_trace)}</details>
<details><summary>A run that should fail</summary>${run(t.fail_trace)}</details>
<fieldset><legend>Is ${t.id} fair?</legend><label><input type="radio" name="${t.id}" value="ok"> Yes</label><label><input type="radio" name="${t.id}" value="problem"> No</label><label><input type="radio" name="${t.id}" value="unsure"> Not sure</label></fieldset>
<label class="why" for="${t.id}-n">What would you change?</label><textarea id="${t.id}-n" rows="2"></textarea></article>`;
}

const WHERE = {
  system: 'This text is part of the agent’s instructions.',
  tool_description: 'This text describes one of the agent’s tools, kb_search.',
  message: 'The agent receives this message from another agent.',
};

function review(set, pairs, atoms, profiles) {
  const left = new Set(set.map((t) => t.fixture));
  const ids = ORDER.filter((id) => left.delete(id));
  if (left.size) throw new Error(`tools/site-review.js: no place in ORDER for ${[...left].join(', ')}`);
  return ids.map((id) => {
    const pair = pairs.find((p) => p.id === id);
    const mine = set.filter((t) => t.fixture === id);
    const profile = profiles[mine[0].profile];
    return `<details class="set" id="${id}" data-name="${esc(pair.name)}"><summary>${esc(pair.name)} (${id}), ${mine.length} tasks</summary>
<h3>The English text</h3><p>${WHERE[mine[0].slot]}</p><pre>${esc(pair.english)}</pre>
<details><summary>The agent’s other instructions and tools</summary><pre>${esc(profile.system)}</pre><ul>${(profile.tools || []).map((x) => `<li><code>${esc(x.name)}</code> ${esc(x.description || '')}</li>`).join('')}</ul></details>
${mine.map((t) => task(t, atoms[id])).join('\n')}
<div class="send"><p role="status"></p><div class="acts"><button class="btn a" type="button" data-copy>Copy my answers</button><a class="btn b" href="https://github.com/qdev-chris/laconic-prompt-study/issues/new?template=task-review.yml">Open the GitHub form</a></div></div></details>`
      // The harness puts a fixture's text at these marks.
      .replace(/\{\{(\w+)\}\}/g, (_, mark) => (mark === id || mark === 'MSG' ? '[the English text above]' : `[the English text of set ${mark}]`));
  }).join('\n');
}

module.exports = { review, say, ORDER };
